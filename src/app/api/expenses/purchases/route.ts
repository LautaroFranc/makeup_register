import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import MerchandisePurchase, { IMerchandiseItem } from "@/models/MerchandisePurchase";
import Product from "@/models/Product";
import SupplierPriceHistory from "@/models/SupplierPriceHistory";
import { recordPurchasePriceHistory } from "@/lib/supplierPriceHistory";
import { authMiddleware } from "../../middleware";
import {
  parseDateWindow,
  parseMoney,
  resolveUserStore,
  toMoneyString,
} from "@/lib/expensesHelpers";

connectDB();

interface RawItemInput {
  productId?: string;
  productName?: string;
  productCode?: string;
  quantity?: number | string;
  unitCost?: number | string;
  pendingAction?: "restock" | "create";
  sellPrice?: number | string;
  marginPercentage?: number;
  category?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  supplierSku?: string;
  supplierVariantId?: string;
  supplierProductUrl?: string;
  supplierDomain?: string;
  published?: boolean;
  updateBuyPrice?: boolean;
}

/** Validates and normalizes purchase items, verifying any linked catalog products belong to the user's store. */
async function normalizePurchaseItems(
  rawItems: unknown,
  userId: string,
  storeId: string
): Promise<{ items: IMerchandiseItem[]; merchandiseSubtotal: number } | { error: string }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: "Debés incluir al menos un producto comprado." };
  }

  const productIds = rawItems
    .map((item: RawItemInput) => item?.productId)
    .filter((id): id is string => Boolean(id && mongoose.isValidObjectId(id)));

  const catalogProducts = productIds.length
    ? await Product.find({
        _id: { $in: productIds },
        user: userId,
        store: storeId,
      }).select(
        "_id name code image images supplierSku supplierVariantId supplierProductUrl supplierDomain"
      )
    : [];
  const productMap = new Map(
    catalogProducts.map((p) => [String(p._id), p])
  );

  const items: IMerchandiseItem[] = [];
  let merchandiseSubtotal = 0;

  for (const raw of rawItems as RawItemInput[]) {
    const qty = Math.floor(Number(raw?.quantity));
    if (!Number.isFinite(qty) || qty < 1) {
      return { error: "Cada producto debe tener una cantidad mayor o igual a 1." };
    }

    const unitCostNum = parseMoney(raw?.unitCost);
    const subtotalNum = qty * unitCostNum;
    merchandiseSubtotal += subtotalNum;

    const linkedProduct =
      raw?.productId && productMap.get(String(raw.productId))
        ? productMap.get(String(raw.productId))
        : null;

    const productName = (linkedProduct?.name || raw?.productName || "").trim();
    if (!productName) {
      return { error: "Cada producto debe tener un nombre." };
    }

    items.push({
      productId: linkedProduct ? String(linkedProduct._id) : undefined,
      productName,
      productCode: (linkedProduct?.code || raw?.productCode || "").trim(),
      quantity: qty,
      unitCost: toMoneyString(unitCostNum),
      subtotal: toMoneyString(subtotalNum),
      ...(raw?.pendingAction ? { pendingAction: raw.pendingAction } : {}),
      ...(raw?.sellPrice !== undefined && parseMoney(raw.sellPrice) > 0
        ? { sellPrice: toMoneyString(raw.sellPrice) }
        : {}),
      ...(raw?.marginPercentage !== undefined
        ? { marginPercentage: Number(raw.marginPercentage) }
        : {}),
      ...(raw?.category ? { category: String(raw.category).trim() } : {}),
      ...(raw?.brand ? { brand: String(raw.brand).trim() } : {}),
      ...(raw?.description
        ? { description: String(raw.description).trim() }
        : {}),
      imageUrl:
        (raw?.imageUrl || "").trim() ||
        linkedProduct?.images?.[0] ||
        linkedProduct?.image ||
        undefined,
      supplierSku:
        (raw?.supplierSku || linkedProduct?.supplierSku || "").trim() ||
        undefined,
      supplierVariantId:
        (
          raw?.supplierVariantId ||
          linkedProduct?.supplierVariantId ||
          ""
        ).trim() || undefined,
      supplierProductUrl:
        (
          raw?.supplierProductUrl ||
          linkedProduct?.supplierProductUrl ||
          ""
        ).trim() || undefined,
      supplierDomain:
        (raw?.supplierDomain || linkedProduct?.supplierDomain || "").trim() ||
        undefined,
      ...(raw?.published !== undefined
        ? { published: Boolean(raw.published) }
        : {}),
      ...(raw?.updateBuyPrice !== undefined
        ? { updateBuyPrice: Boolean(raw.updateBuyPrice) }
        : {}),
    });
  }

  return { items, merchandiseSubtotal };
}

/** Sums quantity per productId for clean stock delta calculations. */
function aggregateQtyByProduct(items: IMerchandiseItem[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of items) {
    if (!item.productId) continue;
    map.set(item.productId, (map.get(item.productId) || 0) + item.quantity);
  }
  return map;
}

/** Applies stock delta and optional buyPrice update to catalog products in the store. */
async function syncCatalogProducts(
  userId: string,
  storeId: string,
  stockDeltaByProduct: Map<string, number>,
  updateBuyPrice: boolean,
  items: IMerchandiseItem[]
) {
  for (const [productId, delta] of stockDeltaByProduct.entries()) {
    if (delta === 0) continue;
    if (delta > 0) {
      await Product.updateOne(
        { _id: productId, user: userId, store: storeId },
        { $inc: { stock: delta } }
      );
    } else {
      const product = await Product.findOne({
        _id: productId,
        user: userId,
        store: storeId,
      }).select("stock");
      if (product) {
        product.stock = Math.max(0, product.stock + delta);
        await product.save();
      }
    }
  }

  if (updateBuyPrice) {
    for (const item of items) {
      if (!item.productId) continue;
      await Product.updateOne(
        { _id: item.productId, user: userId, store: storeId },
        {
          $set: {
            buyPrice: item.unitCost,
            ...(parseMoney(item.unitCost) > 0
              ? { lastSupplierPrice: item.unitCost }
              : {}),
          },
        }
      );
    }
  } else {
    for (const item of items) {
      if (!item.productId || !(parseMoney(item.unitCost) > 0)) continue;
      await Product.updateOne(
        { _id: item.productId, user: userId, store: storeId },
        { $set: { lastSupplierPrice: item.unitCost } }
      );
    }
  }
}

export async function GET(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get("storeId");
    const search = (searchParams.get("search") || "").trim();

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró una tienda para el usuario" },
        { status: 404 }
      );
    }

    const { from, to } = parseDateWindow(searchParams);
    const query: Record<string, unknown> = {
      user: _id,
      store: store._id,
    };

    if (from) {
      query.purchaseDate = { $gte: from, $lte: to };
    } else {
      query.purchaseDate = { $lte: to };
    }

    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [
        { supplier: regex },
        { notes: regex },
        { otherCostsDetail: regex },
        { "items.productName": regex },
        { "items.productCode": regex },
      ];
    }

    const purchases = await MerchandisePurchase.find(query)
      .sort({ purchaseDate: -1, createdAt: -1 })
      .lean();

    const productIds = Array.from(
      new Set(
        (purchases as any[]).flatMap((p) =>
          (p.items || [])
            .map((it: any) => it.productId)
            .filter((id: any) => id && mongoose.isValidObjectId(id))
            .map((id: any) => String(id))
        )
      )
    );

    const catalogMap = new Map<string, any>();
    if (productIds.length > 0) {
      const catalogProducts = await Product.find({
        _id: { $in: productIds },
        user: _id,
        store: String(store._id),
      })
        .select(
          "_id image images supplierName supplierDomain supplierProductUrl supplierSku supplierVariantId"
        )
        .lean();

      for (const prod of catalogProducts as any[]) {
        catalogMap.set(String(prod._id), prod);
      }
    }

    const enrichedPurchases = (purchases as any[]).map((p) => ({
      ...p,
      items: (p.items || []).map((it: any) => {
        const prod = it.productId ? catalogMap.get(String(it.productId)) : null;
        return {
          ...it,
          imageUrl:
            it.imageUrl || prod?.images?.[0] || prod?.image || "",
          supplierDomain: it.supplierDomain || prod?.supplierDomain || "",
          supplierProductUrl:
            it.supplierProductUrl || prod?.supplierProductUrl || "",
          supplierSku: it.supplierSku || prod?.supplierSku || "",
          supplierVariantId:
            it.supplierVariantId || prod?.supplierVariantId || "",
        };
      }),
    }));

    return NextResponse.json({
      success: true,
      store: { _id: store._id, name: store.name },
      purchases: enrichedPurchases,
      total: enrichedPurchases.length,
    });
  } catch (error: any) {
    console.error("Error fetching merchandise purchases:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al obtener compras" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const store = await resolveUserStore(_id, body.storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "La tienda especificada no existe o no pertenece al usuario" },
        { status: 400 }
      );
    }

    const normalized = await normalizePurchaseItems(
      body.items,
      _id,
      String(store._id)
    );
    if ("error" in normalized) {
      return NextResponse.json(
        { success: false, error: normalized.error },
        { status: 400 }
      );
    }

    const shippingNum = parseMoney(body.shippingCost);
    const commissionNum = parseMoney(body.commissionCost);
    const otherNum = parseMoney(body.otherCosts);
    const totalNum =
      normalized.merchandiseSubtotal + shippingNum + commissionNum + otherNum;

    const purchaseDate = body.purchaseDate
      ? new Date(body.purchaseDate)
      : new Date();
    if (Number.isNaN(purchaseDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Fecha de compra inválida" },
        { status: 400 }
      );
    }

    const updateStock = Boolean(body.updateStock);
    const updateBuyPrice = Boolean(body.updateBuyPrice);

    const purchase = await MerchandisePurchase.create({
      user: _id,
      store: store._id,
      purchaseDate,
      supplier: (body.supplier || "").trim(),
      items: normalized.items,
      merchandiseSubtotal: toMoneyString(normalized.merchandiseSubtotal),
      shippingCost: toMoneyString(shippingNum),
      commissionCost: toMoneyString(commissionNum),
      otherCosts: toMoneyString(otherNum),
      otherCostsDetail: (body.otherCostsDetail || "").trim(),
      totalCost: toMoneyString(totalNum),
      stockUpdated: updateStock,
      notes: (body.notes || "").trim(),
    });

    if (updateStock || updateBuyPrice) {
      const deltaMap = updateStock
        ? aggregateQtyByProduct(normalized.items)
        : new Map<string, number>();
      await syncCatalogProducts(
        _id,
        String(store._id),
        deltaMap,
        updateBuyPrice,
        normalized.items
      );
    }

    await recordPurchasePriceHistory(purchase);

    return NextResponse.json(
      {
        success: true,
        purchase,
        message: "Compra de mercadería registrada correctamente",
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error creating merchandise purchase:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al registrar compra" },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const { id, storeId } = body;

    if (!id || !mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { success: false, error: "ID de compra inválido" },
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

    const existing = await MerchandisePurchase.findOne({
      _id: id,
      user: _id,
      store: store._id,
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Compra no encontrada" },
        { status: 404 }
      );
    }

    const normalized = await normalizePurchaseItems(
      body.items,
      _id,
      String(store._id)
    );
    if ("error" in normalized) {
      return NextResponse.json(
        { success: false, error: normalized.error },
        { status: 400 }
      );
    }

    const shippingNum = parseMoney(body.shippingCost);
    const commissionNum = parseMoney(body.commissionCost);
    const otherNum = parseMoney(body.otherCosts);
    const totalNum =
      normalized.merchandiseSubtotal + shippingNum + commissionNum + otherNum;

    const purchaseDate = body.purchaseDate
      ? new Date(body.purchaseDate)
      : existing.purchaseDate;
    if (Number.isNaN(purchaseDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Fecha de compra inválida" },
        { status: 400 }
      );
    }

    const shouldHaveStock =
      body.updateStock !== undefined
        ? Boolean(body.updateStock)
        : existing.stockUpdated;

    // Calculate stock delta between previous saved state and new saved state
    const oldMap = existing.stockUpdated
      ? aggregateQtyByProduct(existing.items)
      : new Map<string, number>();
    const newMap = shouldHaveStock
      ? aggregateQtyByProduct(normalized.items)
      : new Map<string, number>();

    const deltaMap = new Map<string, number>();
    const allProductIds = new Set([...oldMap.keys(), ...newMap.keys()]);
    for (const pid of allProductIds) {
      const diff = (newMap.get(pid) || 0) - (oldMap.get(pid) || 0);
      if (diff !== 0) deltaMap.set(pid, diff);
    }

    existing.purchaseDate = purchaseDate;
    existing.supplier = (body.supplier || "").trim();
    existing.items = normalized.items;
    existing.merchandiseSubtotal = toMoneyString(normalized.merchandiseSubtotal);
    existing.shippingCost = toMoneyString(shippingNum);
    existing.commissionCost = toMoneyString(commissionNum);
    existing.otherCosts = toMoneyString(otherNum);
    existing.otherCostsDetail = (body.otherCostsDetail || "").trim();
    existing.totalCost = toMoneyString(totalNum);
    existing.stockUpdated = shouldHaveStock;
    existing.notes = (body.notes || "").trim();

    await existing.save();

    const updateBuyPrice = Boolean(body.updateBuyPrice);
    if (deltaMap.size > 0 || updateBuyPrice) {
      await syncCatalogProducts(
        _id,
        String(store._id),
        deltaMap,
        updateBuyPrice,
        normalized.items
      );
    }

    await recordPurchasePriceHistory(existing);

    return NextResponse.json({
      success: true,
      purchase: existing,
      message: "Compra actualizada correctamente",
    });
  } catch (error: any) {
    console.error("Error updating merchandise purchase:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al actualizar compra" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const storeId = searchParams.get("storeId");
    const revertStock = searchParams.get("revertStock") === "true";

    if (!id || !mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { success: false, error: "ID de compra inválido" },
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

    const deleted = await MerchandisePurchase.findOneAndDelete({
      _id: id,
      user: _id,
      store: store._id,
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Compra no encontrada" },
        { status: 404 }
      );
    }

    if (revertStock && deleted.stockUpdated) {
      const oldMap = aggregateQtyByProduct(deleted.items);
      const revertMap = new Map<string, number>();
      for (const [pid, qty] of oldMap.entries()) {
        revertMap.set(pid, -qty);
      }
      await syncCatalogProducts(_id, String(store._id), revertMap, false, []);
    }

    await SupplierPriceHistory.deleteMany({
      user: String(_id),
      store: String(store._id),
      purchaseId: String(deleted._id),
    });

    return NextResponse.json({
      success: true,
      message: "Compra eliminada correctamente",
    });
  } catch (error: any) {
    console.error("Error deleting merchandise purchase:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al eliminar compra" },
      { status: 500 }
    );
  }
}
