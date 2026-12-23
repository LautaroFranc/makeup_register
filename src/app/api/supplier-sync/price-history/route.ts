import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import SupplierPriceHistory, {
  PriceHistorySource,
} from "@/models/SupplierPriceHistory";
import Product from "@/models/Product";
import { authMiddleware } from "../../middleware";
import { parseMoney, resolveUserStore, round2 } from "@/lib/expensesHelpers";
import {
  recordSupplierPriceEntry,
  syncHistoryFromPurchases,
} from "@/lib/supplierPriceHistory";

connectDB();

/**
 * GET /api/supplier-sync/price-history
 * - With `productId`: returns full chronological timeline & stats for that product.
 * - Without `productId`: returns product-level price change summaries for the store.
 */
export async function GET(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get("storeId");
    const productId = (searchParams.get("productId") || "").trim();
    const supplierFilter = (searchParams.get("supplier") || "").trim().toLowerCase();
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const direction = searchParams.get("direction") || "all"; // all | up | down
    const daysParam = searchParams.get("days");

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró una tienda activa" },
        { status: 404 }
      );
    }

    const userIdStr = String(_id);
    const storeIdStr = String(store._id);

    // Backfill idempotente desde MerchandisePurchase recibidas
    await syncHistoryFromPurchases(userIdStr, storeIdStr);

    const dateQuery: Record<string, unknown> = {};
    if (daysParam && daysParam !== "all") {
      const days = Math.max(1, parseInt(daysParam, 10) || 90);
      const from = new Date(Date.now() - days * 86400000);
      dateQuery.recordedAt = { $gte: from };
    }

    // Vista detallada para un producto puntual
    if (productId) {
      const [product, entries] = await Promise.all([
        mongoose.isValidObjectId(productId)
          ? Product.findOne({
              _id: productId,
              user: userIdStr,
              store: storeIdStr,
            })
              .select(
                "_id name code brand category image images buyPrice sellPrice lastSupplierPrice supplierName supplierDomain supplierProductUrl supplierSku"
              )
              .lean()
          : null,
        SupplierPriceHistory.find({
          user: userIdStr,
          store: storeIdStr,
          productId,
          ...dateQuery,
        })
          .sort({ recordedAt: -1, createdAt: -1 })
          .lean(),
      ]);

      const costs = (entries as any[]).map((e) => parseMoney(e.unitCost));
      const minCost = costs.length ? Math.min(...costs) : 0;
      const maxCost = costs.length ? Math.max(...costs) : 0;
      const avgCost = costs.length
        ? round2(costs.reduce((s, v) => s + v, 0) / costs.length)
        : 0;

      const latestEntry = (entries as any[])[0] || null;
      const oldestEntry =
        entries.length > 0 ? (entries as any[])[entries.length - 1] : null;
      const firstCost = oldestEntry ? parseMoney(oldestEntry.unitCost) : 0;
      const latestCost = latestEntry ? parseMoney(latestEntry.unitCost) : 0;
      const totalChangePercent =
        firstCost > 0
          ? round2(((latestCost - firstCost) / firstCost) * 100)
          : 0;

      const increasesCount = (entries as any[]).filter(
        (e) => Number(e.changePercent) > 0
      ).length;
      const decreasesCount = (entries as any[]).filter(
        (e) => Number(e.changePercent) < 0
      ).length;

      return NextResponse.json({
        success: true,
        store: { _id: storeIdStr, name: store.storeName || store.name },
        product: product
          ? {
              _id: String((product as any)._id),
              name: (product as any).name,
              code: (product as any).code || "",
              brand: (product as any).brand || "",
              category: (product as any).category || "",
              image:
                (product as any).images?.[0] || (product as any).image || null,
              buyPrice: round2(parseMoney((product as any).buyPrice)),
              sellPrice: round2(parseMoney((product as any).sellPrice)),
              lastSupplierPrice: round2(
                parseMoney((product as any).lastSupplierPrice) ||
                  parseMoney((product as any).buyPrice)
              ),
              supplierName: (product as any).supplierName || "",
              supplierDomain: (product as any).supplierDomain || "",
              supplierProductUrl: (product as any).supplierProductUrl || "",
              supplierSku: (product as any).supplierSku || "",
            }
          : null,
        entries: (entries as any[]).map((e) => ({
          _id: String(e._id),
          productId: e.productId || "",
          productName: e.productName,
          productCode: e.productCode || "",
          supplierName: e.supplierName || "",
          supplierDomain: e.supplierDomain || "",
          supplierProductUrl: e.supplierProductUrl || "",
          supplierSku: e.supplierSku || "",
          unitCost: round2(parseMoney(e.unitCost)),
          previousCost: e.previousCost ? round2(parseMoney(e.previousCost)) : null,
          changeAmount: round2(parseMoney(e.changeAmount)),
          changePercent: Number(e.changePercent) || 0,
          source: e.source || "compra",
          purchaseId: e.purchaseId || "",
          notes: e.notes || "",
          recordedAt: e.recordedAt,
        })),
        stats: {
          count: entries.length,
          minCost: round2(minCost),
          maxCost: round2(maxCost),
          avgCost,
          firstCost: round2(firstCost),
          latestCost: round2(latestCost),
          totalChangePercent,
          increasesCount,
          decreasesCount,
        },
      });
    }

    // Vista general de toda la tienda
    const [allEntries, catalogProducts] = await Promise.all([
      SupplierPriceHistory.find({
        user: userIdStr,
        store: storeIdStr,
        ...dateQuery,
      })
        .sort({ recordedAt: -1, createdAt: -1 })
        .lean(),
      Product.find({ user: userIdStr, store: storeIdStr })
        .select(
          "_id name code brand category image images buyPrice sellPrice lastSupplierPrice supplierName supplierDomain supplierProductUrl"
        )
        .lean(),
    ]);

    const productMap = new Map<string, any>();
    for (const p of catalogProducts as any[]) {
      productMap.set(String(p._id), p);
    }

    const grouped = new Map<string, any[]>();
    const supplierSet = new Set<string>();

    for (const e of allEntries as any[]) {
      const key = e.productId || `name:${e.productName.toLowerCase()}`;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(e);

      const sup = (e.supplierName || e.supplierDomain || "").trim();
      if (sup) supplierSet.add(sup);
    }

    let summaries: any[] = [];
    for (const [key, list] of grouped.entries()) {
      // list viene ordenada desc (más nuevo primero)
      const latest = list[0];
      const previous = list[1] || null;
      const prod = latest.productId ? productMap.get(String(latest.productId)) : null;

      const latestCost = round2(parseMoney(latest.unitCost));
      const prevCost = previous
        ? round2(parseMoney(previous.unitCost))
        : latest.previousCost
        ? round2(parseMoney(latest.previousCost))
        : null;

      const changeAmount =
        prevCost !== null ? round2(latestCost - prevCost) : 0;
      const changePercent =
        prevCost !== null && prevCost > 0
          ? round2((changeAmount / prevCost) * 100)
          : Number(latest.changePercent) || 0;

      const costs = list.map((it) => parseMoney(it.unitCost));
      const minCost = round2(Math.min(...costs));
      const maxCost = round2(Math.max(...costs));

      const sellPrice = prod ? round2(parseMoney(prod.sellPrice)) : 0;
      const buyPrice = prod ? round2(parseMoney(prod.buyPrice)) : latestCost;
      const currentMarginPercent =
        sellPrice > 0 && latestCost > 0
          ? round2(((sellPrice - latestCost) / sellPrice) * 100)
          : null;

      const supplierName =
        latest.supplierName ||
        latest.supplierDomain ||
        prod?.supplierName ||
        prod?.supplierDomain ||
        "";

      summaries.push({
        key,
        productId: latest.productId || "",
        productName: prod?.name || latest.productName,
        productCode: prod?.code || latest.productCode || "",
        brand: prod?.brand || "",
        category: prod?.category || "",
        image: prod?.images?.[0] || prod?.image || null,
        supplierName,
        supplierDomain: latest.supplierDomain || prod?.supplierDomain || "",
        supplierProductUrl:
          latest.supplierProductUrl || prod?.supplierProductUrl || "",
        currentBuyPrice: buyPrice,
        currentSellPrice: sellPrice,
        lastSupplierPrice: latestCost,
        previousSupplierPrice: prevCost,
        changeAmount,
        changePercent,
        currentMarginPercent,
        minCost,
        maxCost,
        entriesCount: list.length,
        lastRecordedAt: latest.recordedAt,
        lastSource: latest.source || "compra",
        recentPoints: list
          .slice(0, 6)
          .reverse()
          .map((it) => ({
            unitCost: round2(parseMoney(it.unitCost)),
            recordedAt: it.recordedAt,
          })),
      });
    }

    // Filtros
    if (supplierFilter) {
      summaries = summaries.filter(
        (s) =>
          s.supplierName.toLowerCase().includes(supplierFilter) ||
          s.supplierDomain.toLowerCase().includes(supplierFilter)
      );
    }

    if (search) {
      summaries = summaries.filter(
        (s) =>
          s.productName.toLowerCase().includes(search) ||
          s.productCode.toLowerCase().includes(search) ||
          s.brand.toLowerCase().includes(search) ||
          s.supplierName.toLowerCase().includes(search)
      );
    }

    if (direction === "up") {
      summaries = summaries.filter((s) => s.changePercent > 0);
    } else if (direction === "down") {
      summaries = summaries.filter((s) => s.changePercent < 0);
    }

    summaries.sort(
      (a, b) =>
        new Date(b.lastRecordedAt).getTime() -
        new Date(a.lastRecordedAt).getTime()
    );

    const increasedItems = summaries.filter((s) => s.changePercent > 0);
    const decreasedItems = summaries.filter((s) => s.changePercent < 0);
    const maxIncreaseItem = increasedItems.reduce<any>(
      (best, cur) =>
        !best || cur.changePercent > best.changePercent ? cur : best,
      null
    );

    return NextResponse.json({
      success: true,
      store: { _id: storeIdStr, name: store.storeName || store.name },
      summaries,
      suppliers: Array.from(supplierSet).sort((a, b) =>
        a.localeCompare(b, "es")
      ),
      kpis: {
        totalProducts: summaries.length,
        totalRecords: allEntries.length,
        increasesCount: increasedItems.length,
        decreasesCount: decreasedItems.length,
        maxIncreasePercent: maxIncreaseItem
          ? maxIncreaseItem.changePercent
          : 0,
        maxIncreaseProduct: maxIncreaseItem
          ? maxIncreaseItem.productName
          : "",
      },
    });
  } catch (error: any) {
    console.error("Error loading supplier price history:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al cargar el historial de precios",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/supplier-sync/price-history
 * Registers a manual supplier price observation for a catalog product.
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const store = await resolveUserStore(_id, body?.storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "Tienda no encontrada" },
        { status: 404 }
      );
    }

    const { productId, unitCost, supplierName, notes, recordedAt, source } = body;
    const costNum = round2(parseMoney(unitCost));
    if (!(costNum > 0)) {
      return NextResponse.json(
        { success: false, error: "El costo debe ser mayor a 0." },
        { status: 400 }
      );
    }

    if (!productId || !mongoose.isValidObjectId(productId)) {
      return NextResponse.json(
        { success: false, error: "Producto inválido." },
        { status: 400 }
      );
    }

    const prod = await Product.findOne({
      _id: productId,
      user: String(_id),
      store: String(store._id),
    }).select(
      "_id name code supplierName supplierDomain supplierProductUrl supplierSku"
    );

    if (!prod) {
      return NextResponse.json(
        { success: false, error: "Producto no encontrado en tu tienda." },
        { status: 404 }
      );
    }

    const parsedDate = recordedAt ? new Date(recordedAt) : new Date();
    const validSource: PriceHistorySource =
      source === "carrito_web" || source === "compra" ? source : "manual";

    const entry = await recordSupplierPriceEntry({
      userId: String(_id),
      storeId: String(store._id),
      productId: String(prod._id),
      productName: prod.name,
      productCode: prod.code || "",
      supplierName: (supplierName || prod.supplierName || "").trim(),
      supplierDomain: prod.supplierDomain || "",
      supplierProductUrl: prod.supplierProductUrl || "",
      supplierSku: prod.supplierSku || "",
      unitCost: costNum,
      source: validSource,
      notes: (notes || "").trim(),
      recordedAt: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      onlyIfChanged: false,
    });

    await Product.updateOne(
      { _id: prod._id, user: String(_id), store: String(store._id) },
      {
        $set: {
          lastSupplierPrice: costNum.toFixed(2),
          ...(supplierName ? { supplierName: String(supplierName).trim() } : {}),
        },
      }
    );

    return NextResponse.json(
      {
        success: true,
        entry,
        message: "Precio del proveedor registrado en el historial.",
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error creating supplier price entry:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al registrar el precio",
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/supplier-sync/price-history?id=...&storeId=...
 * Deletes a single price history entry.
 */
export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const storeId = searchParams.get("storeId");

    if (!id || !mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { success: false, error: "ID de registro inválido" },
        { status: 400 }
      );
    }

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "Tienda no encontrada" },
        { status: 404 }
      );
    }

    const deleted = await SupplierPriceHistory.findOneAndDelete({
      _id: id,
      user: String(_id),
      store: String(store._id),
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Registro no encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Registro eliminado del historial.",
    });
  } catch (error: any) {
    console.error("Error deleting supplier price entry:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al eliminar el registro",
      },
      { status: 500 }
    );
  }
}
