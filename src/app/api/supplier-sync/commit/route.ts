import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import Product from "@/models/Product";
import MerchandisePurchase, { IMerchandiseItem } from "@/models/MerchandisePurchase";
import FutureProduct from "@/models/FutureProduct";
import { authMiddleware } from "../../middleware";
import {
  parseMoney,
  resolveUserStore,
  round2,
  toMoneyString,
} from "@/lib/expensesHelpers";
import {
  canonicalizeProductUrl,
  executeInventoryItem,
  extractDomain,
  uploadRemoteImageToCloudinary,
} from "@/lib/supplierSync";
import {
  recordPurchasePriceHistory,
  recordSupplierPriceEntry,
} from "@/lib/supplierPriceHistory";

connectDB();

interface CommitItemInput {
  action: "restock" | "create" | "future" | "skip";
  productId?: string;
  name: string;
  quantity: number;
  unitCost: number;
  sellPrice?: number;
  marginPercentage?: number;
  category?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  published?: boolean;
  sku?: string;
  variantId?: string;
  productUrl?: string;
  supplierDomain?: string;
  updateBuyPrice?: boolean;
}

/**
 * POST /api/supplier-sync/commit
 * Supports two modes:
 * - "pending" (default): saves the order in MerchandisePurchase with status="pendiente"
 *   WITHOUT incrementing stock or creating new products yet. Once the physical order
 *   arrives, POST /api/supplier-sync/receive applies stock & product creation.
 * - "immediate": executes restock / product creation immediately.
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
        { success: false, error: "Tienda no encontrada o no pertenece al usuario" },
        { status: 400 }
      );
    }

    const storeId = String(store._id);
    const rawItems: CommitItemInput[] = Array.isArray(body?.items) ? body.items : [];
    const activeItems = rawItems.filter((it) => it && it.action !== "skip");

    if (!activeItems.length) {
      return NextResponse.json(
        { success: false, error: "No hay productos seleccionados para procesar." },
        { status: 400 }
      );
    }

    const mode: "pending" | "immediate" =
      body?.mode === "immediate" ? "immediate" : "pending";

    const supplierDomain = extractDomain(body?.supplierDomain);
    const supplierName = (body?.supplierName || supplierDomain || "Proveedor").trim();
    const purchaseDate = body?.purchaseDate ? new Date(body.purchaseDate) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) {
      return NextResponse.json(
        { success: false, error: "Fecha de compra inválida" },
        { status: 400 }
      );
    }

    const shippingCostNum = parseMoney(body?.shippingCost);
    const commissionCostNum = parseMoney(body?.commissionCost);
    const otherCostsNum = parseMoney(body?.otherCosts);
    const otherCostsDetail = (body?.otherCostsDetail || "").trim();
    const notes = (body?.notes || "").trim();
    const createPurchaseRecord = body?.createPurchaseRecord !== false;
    const defaultUpdateBuyPrice = body?.updateBuyPrice !== false;

    const restockedProducts: any[] = [];
    const createdProducts: any[] = [];
    const futureProductsSaved: any[] = [];
    const purchaseItems: IMerchandiseItem[] = [];
    let merchandiseSubtotal = 0;

    for (const item of activeItems) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const unitCost = parseMoney(item.unitCost);
      const cleanUrl = canonicalizeProductUrl(item.productUrl);
      const itemDomain =
        extractDomain(cleanUrl) ||
        extractDomain(item.supplierDomain) ||
        supplierDomain;

      if (item.action === "future") {
        const marginPct = Number.isFinite(Number(item.marginPercentage))
          ? Number(item.marginPercentage)
          : 80;
        const suggestedSell =
          item.sellPrice && parseMoney(item.sellPrice) > 0
            ? parseMoney(item.sellPrice)
            : round2(unitCost * (1 + marginPct / 100));

        const fp = await FutureProduct.create({
          user: _id,
          store: storeId,
          name: (item.name || "Producto sin nombre").trim(),
          description: (item.description || "").trim(),
          category: (item.category || "").trim(),
          supplier: supplierName,
          productUrl: cleanUrl || undefined,
          productCost: unitCost,
          shippingCost: 0,
          otherCosts: 0,
          totalCost: unitCost,
          suggestedSellPrice: suggestedSell,
          estimatedMargin: marginPct,
          status: "planificado",
          priority: "media",
        });

        futureProductsSaved.push({ _id: String(fp._id), name: fp.name });
        continue;
      }

      if (mode === "pending") {
        if (item.action === "restock") {
          if (!item.productId || !mongoose.isValidObjectId(item.productId)) {
            return NextResponse.json(
              {
                success: false,
                error: `El producto "${item.name}" no tiene un ID válido del catálogo para reponer.`,
              },
              { status: 400 }
            );
          }

          const existing = await Product.findOne({
            _id: item.productId,
            user: _id,
            store: storeId,
          }).select("_id name code image images");

          if (!existing) {
            return NextResponse.json(
              {
                success: false,
                error: `No encontré "${item.name}" en tu tienda.`,
              },
              { status: 404 }
            );
          }

          const lineSubtotal = qty * unitCost;
          merchandiseSubtotal += lineSubtotal;

          purchaseItems.push({
            productId: String(existing._id),
            productName: existing.name,
            productCode: existing.code || "",
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "restock",
            imageUrl:
              (item.imageUrl || "").trim() ||
              existing.images?.[0] ||
              existing.image ||
              undefined,
            sellPrice:
              item.sellPrice !== undefined && parseMoney(item.sellPrice) > 0
                ? toMoneyString(item.sellPrice)
                : undefined,
            supplierSku: (item.sku || "").trim(),
            supplierVariantId: (item.variantId || "").trim(),
            supplierProductUrl: cleanUrl,
            supplierDomain: itemDomain,
            updateBuyPrice:
              item.updateBuyPrice !== undefined
                ? Boolean(item.updateBuyPrice)
                : defaultUpdateBuyPrice,
          });
        } else if (item.action === "create") {
          const productName = (item.name || "").trim();
          if (!productName) {
            return NextResponse.json(
              { success: false, error: "Cada producto nuevo debe tener nombre." },
              { status: 400 }
            );
          }

          const marginPct = Number.isFinite(Number(item.marginPercentage))
            ? Math.max(0, Number(item.marginPercentage))
            : 80;
          const computedSellPrice =
            item.sellPrice !== undefined && parseMoney(item.sellPrice) > 0
              ? parseMoney(item.sellPrice)
              : round2(unitCost * (1 + marginPct / 100));

          const lineSubtotal = qty * unitCost;
          merchandiseSubtotal += lineSubtotal;

          purchaseItems.push({
            productName,
            productCode: (item.sku || "").trim(),
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "create",
            sellPrice: toMoneyString(computedSellPrice),
            marginPercentage: marginPct,
            category: (item.category || "General").trim() || "General",
            brand: (item.brand || "").trim(),
            description: (item.description || "").trim(),
            imageUrl: (item.imageUrl || "").trim(),
            supplierSku: (item.sku || "").trim(),
            supplierVariantId: (item.variantId || "").trim(),
            supplierProductUrl: cleanUrl,
            supplierDomain: itemDomain,
            published: item.published ?? true,
          });
        }
        continue;
      }

      // mode === "immediate"
      const executed = await executeInventoryItem({
        userId: _id,
        storeId,
        supplierName,
        defaultSupplierDomain: supplierDomain,
        defaultUpdateBuyPrice,
        item: {
          action: item.action === "create" ? "create" : "restock",
          productId: item.productId,
          name: item.name,
          quantity: qty,
          unitCost,
          sellPrice: item.sellPrice,
          marginPercentage: item.marginPercentage,
          category: item.category,
          brand: item.brand,
          description: item.description,
          imageUrl: item.imageUrl,
          published: item.published,
          sku: item.sku,
          variantId: item.variantId,
          productUrl: cleanUrl,
          supplierDomain: itemDomain,
          updateBuyPrice: item.updateBuyPrice,
        },
      });

      merchandiseSubtotal += parseMoney(executed.purchaseItem.subtotal);
      purchaseItems.push(executed.purchaseItem);

      if (executed.kind === "restock") {
        restockedProducts.push(executed.summaryRecord);
      } else {
        createdProducts.push(executed.summaryRecord);
      }
    }

    let createdPurchase: any = null;
    if ((mode === "pending" || createPurchaseRecord) && purchaseItems.length > 0) {
      if (mode === "pending") {
        // Subimos imágenes de productos nuevos en paralelo para evitar timeouts
        await Promise.all(
          purchaseItems.map(async (pi) => {
            if (pi.pendingAction === "create" && pi.imageUrl) {
              const uploaded = await uploadRemoteImageToCloudinary(pi.imageUrl);
              if (uploaded) pi.imageUrl = uploaded;
            }
          })
        );
      }

      const totalCostNum =
        merchandiseSubtotal + shippingCostNum + commissionCostNum + otherCostsNum;

      createdPurchase = await MerchandisePurchase.create({
        user: _id,
        store: storeId,
        purchaseDate,
        receivedAt: mode === "immediate" ? new Date() : null,
        status: mode === "pending" ? "pendiente" : "recibido",
        supplier: supplierName,
        items: purchaseItems,
        merchandiseSubtotal: toMoneyString(merchandiseSubtotal),
        shippingCost: toMoneyString(shippingCostNum),
        commissionCost: toMoneyString(commissionCostNum),
        otherCosts: toMoneyString(otherCostsNum),
        otherCostsDetail,
        totalCost: toMoneyString(totalCostNum),
        stockUpdated: mode === "immediate",
        notes:
          notes ||
          `Sincronizado desde carrito${supplierDomain ? ` (${supplierDomain})` : ""}`,
      });

      if (mode === "immediate" && createdPurchase) {
        await recordPurchasePriceHistory(createdPurchase);
      }
    } else if (mode === "immediate" && purchaseItems.length > 0) {
      for (const pi of purchaseItems) {
        const cost = parseMoney(pi.unitCost);
        if (!(cost > 0) || !pi.productId) continue;
        await recordSupplierPriceEntry({
          userId: String(_id),
          storeId,
          productId: String(pi.productId),
          productName: pi.productName,
          productCode: pi.productCode || "",
          supplierName,
          supplierDomain: pi.supplierDomain || supplierDomain,
          supplierProductUrl: pi.supplierProductUrl || "",
          supplierSku: pi.supplierSku || "",
          unitCost: cost,
          source: "compra",
          recordedAt: purchaseDate,
          onlyIfChanged: false,
        });
      }
    }

    const pendingRestockCount =
      mode === "pending"
        ? purchaseItems.filter((it) => it.pendingAction === "restock").length
        : 0;
    const pendingCreateCount =
      mode === "pending"
        ? purchaseItems.filter((it) => it.pendingAction === "create").length
        : 0;

    return NextResponse.json(
      {
        success: true,
        mode,
        message:
          mode === "pending"
            ? "Pedido guardado como pendiente de recepción. Cuando llegue, confirmalo en Gastos para sumar stock y crear los productos."
            : "Sincronización completada con éxito.",
        summary: {
          mode,
          status: mode === "pending" ? "pendiente" : "recibido",
          restockedCount: restockedProducts.length,
          createdCount: createdProducts.length,
          pendingRestockCount,
          pendingCreateCount,
          futureCount: futureProductsSaved.length,
          purchaseRecorded: Boolean(createdPurchase),
          purchaseTotal: createdPurchase ? createdPurchase.totalCost : "0.00",
        },
        restockedProducts,
        createdProducts,
        futureProductsSaved,
        purchase: createdPurchase,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error committing supplier sync:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al guardar la sincronización",
      },
      { status: 500 }
    );
  }
}
