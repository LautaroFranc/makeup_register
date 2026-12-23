import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import MerchandisePurchase, { IMerchandiseItem } from "@/models/MerchandisePurchase";
import { authMiddleware } from "../../middleware";
import {
  parseMoney,
  resolveUserStore,
  toMoneyString,
} from "@/lib/expensesHelpers";
import { executeInventoryItem, extractDomain } from "@/lib/supplierSync";

connectDB();

interface ReceiveItemOverride {
  index?: number;
  productId?: string;
  action?: "restock" | "create" | "skip";
  name?: string;
  quantity?: number;
  unitCost?: number;
  sellPrice?: number;
  marginPercentage?: number;
  category?: string;
  brand?: string;
  updateBuyPrice?: boolean;
}

/**
 * GET /api/supplier-sync/receive
 * Lists all pending-arrival purchases ("pendiente") for the store.
 */
export async function GET(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get("storeId");

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró una tienda activa" },
        { status: 404 }
      );
    }

    const pending = await MerchandisePurchase.find({
      user: _id,
      store: store._id,
      status: "pendiente",
    })
      .sort({ purchaseDate: -1, createdAt: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      store: { _id: String(store._id), name: store.storeName || store.name },
      purchases: pending,
      total: pending.length,
    });
  } catch (error: any) {
    console.error("Error listing pending purchases:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al cargar pendientes" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/supplier-sync/receive
 * Confirms physical arrival of a pending purchase:
 * - Increments stock on restock items and saves supplier links
 * - Creates new products (Cloudinary image upload + code + EAN-13)
 * - Marks purchase status="recibido" and stockUpdated=true
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const { purchaseId, storeId } = body;

    if (!purchaseId || !mongoose.isValidObjectId(purchaseId)) {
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

    const purchase = await MerchandisePurchase.findOne({
      _id: purchaseId,
      user: _id,
      store: store._id,
    });

    if (!purchase) {
      return NextResponse.json(
        { success: false, error: "Compra no encontrada" },
        { status: 404 }
      );
    }

    if (purchase.status !== "pendiente") {
      return NextResponse.json(
        {
          success: false,
          error: "Esta compra ya fue recibida y aplicada al stock.",
        },
        { status: 400 }
      );
    }

    const overrides: ReceiveItemOverride[] = Array.isArray(body?.items)
      ? body.items
      : [];
    const overrideByIndex = new Map<number, ReceiveItemOverride>();
    overrides.forEach((ov, i) => {
      overrideByIndex.set(
        typeof ov.index === "number" ? ov.index : i,
        ov
      );
    });

    const supplierName = (body?.supplier ?? purchase.supplier ?? "Proveedor").trim();
    const defaultDomain = extractDomain(supplierName);
    const defaultUpdateBuyPrice = body?.updateBuyPrice !== false;

    const finalPurchaseItems: IMerchandiseItem[] = [];
    const restockedProducts: any[] = [];
    const createdProducts: any[] = [];
    let merchandiseSubtotal = 0;

    for (let idx = 0; idx < purchase.items.length; idx++) {
      const saved = purchase.items[idx];
      const ov = overrideByIndex.get(idx);

      if (ov?.action === "skip") {
        continue;
      }

      const resolvedAction: "restock" | "create" =
        ov?.action === "create" || ov?.action === "restock"
          ? ov.action
          : saved.pendingAction || (saved.productId ? "restock" : "create");

      const resolvedProductId = ov?.productId || saved.productId;
      const qty = Math.max(
        1,
        Math.floor(Number(ov?.quantity ?? saved.quantity) || 1)
      );
      const unitCost =
        ov?.unitCost !== undefined
          ? parseMoney(ov.unitCost)
          : parseMoney(saved.unitCost);

      const executed = await executeInventoryItem({
        userId: _id,
        storeId: String(store._id),
        supplierName,
        defaultSupplierDomain: saved.supplierDomain || defaultDomain,
        defaultUpdateBuyPrice:
          saved.updateBuyPrice !== undefined
            ? Boolean(saved.updateBuyPrice)
            : defaultUpdateBuyPrice,
        item: {
          action: resolvedAction,
          productId: resolvedProductId,
          name: (ov?.name || saved.productName || "").trim(),
          quantity: qty,
          unitCost,
          sellPrice:
            ov?.sellPrice !== undefined
              ? parseMoney(ov.sellPrice)
              : saved.sellPrice
              ? parseMoney(saved.sellPrice)
              : undefined,
          marginPercentage:
            ov?.marginPercentage ?? saved.marginPercentage ?? 80,
          category: ov?.category || saved.category || "General",
          brand: ov?.brand ?? saved.brand ?? "",
          description: saved.description || "",
          imageUrl: saved.imageUrl || "",
          published: saved.published ?? true,
          sku: saved.supplierSku || saved.productCode || "",
          variantId: saved.supplierVariantId || "",
          productUrl: saved.supplierProductUrl || "",
          supplierDomain: saved.supplierDomain || defaultDomain,
          updateBuyPrice: ov?.updateBuyPrice ?? saved.updateBuyPrice,
        },
      });

      finalPurchaseItems.push(executed.purchaseItem);
      merchandiseSubtotal += parseMoney(executed.purchaseItem.subtotal);

      if (executed.kind === "restock") {
        restockedProducts.push(executed.summaryRecord);
      } else {
        createdProducts.push(executed.summaryRecord);
      }
    }

    if (finalPurchaseItems.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Debés confirmar al menos un producto para recibir el pedido.",
        },
        { status: 400 }
      );
    }

    const shippingCostNum =
      body?.shippingCost !== undefined
        ? parseMoney(body.shippingCost)
        : parseMoney(purchase.shippingCost);
    const commissionCostNum =
      body?.commissionCost !== undefined
        ? parseMoney(body.commissionCost)
        : parseMoney(purchase.commissionCost);
    const otherCostsNum =
      body?.otherCosts !== undefined
        ? parseMoney(body.otherCosts)
        : parseMoney(purchase.otherCosts);
    const totalCostNum =
      merchandiseSubtotal + shippingCostNum + commissionCostNum + otherCostsNum;

    purchase.supplier = supplierName;
    purchase.items = finalPurchaseItems;
    purchase.merchandiseSubtotal = toMoneyString(merchandiseSubtotal);
    purchase.shippingCost = toMoneyString(shippingCostNum);
    purchase.commissionCost = toMoneyString(commissionCostNum);
    purchase.otherCosts = toMoneyString(otherCostsNum);
    purchase.totalCost = toMoneyString(totalCostNum);
    if (body?.notes !== undefined) purchase.notes = String(body.notes).trim();
    purchase.status = "recibido";
    purchase.stockUpdated = true;
    purchase.receivedAt = new Date();

    await purchase.save();

    return NextResponse.json({
      success: true,
      message: "Recepción confirmada: se sumó el stock y se agregaron los productos nuevos.",
      summary: {
        restockedCount: restockedProducts.length,
        createdCount: createdProducts.length,
        totalCost: purchase.totalCost,
      },
      restockedProducts,
      createdProducts,
      purchase,
    });
  } catch (error: any) {
    console.error("Error confirming pending purchase reception:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al confirmar la llegada del pedido",
      },
      { status: 500 }
    );
  }
}
