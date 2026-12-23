import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import MerchandisePurchase, { IMerchandiseItem } from "@/models/MerchandisePurchase";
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
import { recordPurchasePriceHistory } from "@/lib/supplierPriceHistory";
import Product from "@/models/Product";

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

    const productIdsToEnrich = Array.from(
      new Set(
        (pending as any[]).flatMap((p) =>
          (p.items || [])
            .filter(
              (it: any) =>
                it.productId && mongoose.isValidObjectId(it.productId)
            )
            .map((it: any) => String(it.productId))
        )
      )
    );

    const productMetaMap = new Map<string, any>();
    if (productIdsToEnrich.length > 0) {
      const prods = await Product.find({
        _id: { $in: productIdsToEnrich },
        user: _id,
        store: String(store._id),
      })
        .select(
          "_id image images supplierDomain supplierProductUrl supplierSku supplierVariantId"
        )
        .lean();

      for (const prod of prods as any[]) {
        productMetaMap.set(String(prod._id), prod);
      }
    }

    const enrichedPending = (pending as any[]).map((p) => ({
      ...p,
      items: (p.items || []).map((it: any) => {
        const prod = it.productId ? productMetaMap.get(String(it.productId)) : null;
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
      store: { _id: String(store._id), name: store.storeName || store.name },
      purchases: enrichedPending,
      total: enrichedPending.length,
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
    const appendedOverrides: ReceiveItemOverride[] = [];
    overrides.forEach((ov, i) => {
      const idx = typeof ov.index === "number" ? ov.index : i;
      if (idx >= 0 && idx < purchase.items.length) {
        overrideByIndex.set(idx, ov);
      } else if (ov && ov.action !== "skip") {
        appendedOverrides.push(ov);
      }
    });

    const supplierName = (body?.supplier ?? purchase.supplier ?? "Proveedor").trim();
    const defaultDomain = extractDomain(supplierName);
    const defaultUpdateBuyPrice = body?.updateBuyPrice !== false;

    const finalPurchaseItems: IMerchandiseItem[] = [];
    const restockedProducts: any[] = [];
    const createdProducts: any[] = [];
    let merchandiseSubtotal = 0;

    const preUploadedImages = new Map<string, string>();
    const urlsToUpload = new Set<string>();
    for (let idx = 0; idx < purchase.items.length; idx++) {
      const saved = purchase.items[idx];
      const ov = overrideByIndex.get(idx);
      if (ov?.action === "skip") continue;
      const resolvedAction: "restock" | "create" =
        ov?.action === "create" || ov?.action === "restock"
          ? ov.action
          : saved.pendingAction || (saved.productId ? "restock" : "create");
      if (resolvedAction !== "create") continue;
      const rawImg = String(
        ov?.imageUrl !== undefined ? ov.imageUrl : saved.imageUrl || ""
      ).trim();
      if (rawImg && !rawImg.includes("res.cloudinary.com")) {
        urlsToUpload.add(rawImg);
      }
    }
    for (const ov of appendedOverrides) {
      const resolvedAction: "restock" | "create" =
        ov.action === "restock" || ov.productId ? "restock" : "create";
      if (resolvedAction !== "create") continue;
      const rawImg = String(ov.imageUrl || "").trim();
      if (rawImg && !rawImg.includes("res.cloudinary.com")) {
        urlsToUpload.add(rawImg);
      }
    }
    if (urlsToUpload.size > 0) {
      await Promise.all(
        Array.from(urlsToUpload).map(async (url) => {
          const uploaded = await uploadRemoteImageToCloudinary(url);
          if (uploaded) {
            preUploadedImages.set(url, uploaded);
          }
        })
      );
    }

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
          imageUrl: (() => {
            const rawImg = String(
              ov?.imageUrl !== undefined ? ov.imageUrl : saved.imageUrl || ""
            ).trim();
            return preUploadedImages.get(rawImg) || rawImg;
          })(),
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

    for (const ov of appendedOverrides) {
      const resolvedAction: "restock" | "create" =
        ov.action === "create" || ov.action === "restock"
          ? ov.action
          : ov.productId
          ? "restock"
          : "create";
      const qty = Math.max(1, Math.floor(Number(ov.quantity) || 1));
      const unitCost = parseMoney(ov.unitCost);
      const rawImg = String(ov.imageUrl || "").trim();
      const cleanUrl = canonicalizeProductUrl(ov.productUrl);

      const executed = await executeInventoryItem({
        userId: _id,
        storeId: String(store._id),
        supplierName,
        defaultSupplierDomain:
          extractDomain(ov.supplierDomain) || extractDomain(cleanUrl) || defaultDomain,
        defaultUpdateBuyPrice,
        item: {
          action: resolvedAction,
          productId: ov.productId,
          name: (ov.name || "").trim(),
          quantity: qty,
          unitCost,
          sellPrice: ov.sellPrice !== undefined ? parseMoney(ov.sellPrice) : undefined,
          marginPercentage: ov.marginPercentage ?? 80,
          category: ov.category || "General",
          brand: ov.brand || "",
          description: ov.description || "",
          imageUrl: preUploadedImages.get(rawImg) || rawImg,
          published: ov.published ?? true,
          sku: ov.sku || "",
          variantId: ov.variantId || "",
          productUrl: cleanUrl,
          supplierDomain: extractDomain(ov.supplierDomain) || defaultDomain,
          updateBuyPrice: ov.updateBuyPrice,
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
    await recordPurchasePriceHistory(purchase);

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

/**
 * PATCH /api/supplier-sync/receive
 * Updates a pending purchase WITHOUT changing its status or touching catalog stock.
 * Uploads any new image URL / base64 for new products to Cloudinary immediately.
 */
export async function PATCH(req: NextRequest) {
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
          error: "Solo podés editar pedidos que estén en estado pendiente.",
        },
        { status: 400 }
      );
    }

    const overrides: ReceiveItemOverride[] = Array.isArray(body?.items)
      ? body.items
      : [];

    const nextItems: IMerchandiseItem[] = [];
    let merchandiseSubtotal = 0;

    if (overrides.length > 0) {
      const overrideByIndex = new Map<number, ReceiveItemOverride>();
      const appendedOverrides: ReceiveItemOverride[] = [];
      overrides.forEach((ov, i) => {
        const idx = typeof ov.index === "number" ? ov.index : i;
        if (idx >= 0 && idx < purchase.items.length) {
          overrideByIndex.set(idx, ov);
        } else if (ov && ov.action !== "skip") {
          appendedOverrides.push(ov);
        }
      });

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

        const qty = Math.max(
          1,
          Math.floor(Number(ov?.quantity ?? saved.quantity) || 1)
        );
        const unitCost =
          ov?.unitCost !== undefined
            ? parseMoney(ov.unitCost)
            : parseMoney(saved.unitCost);
        const lineSubtotal = qty * unitCost;
        merchandiseSubtotal += lineSubtotal;

        if (resolvedAction === "restock") {
          const targetProductId = ov?.productId || saved.productId;
          let resolvedName = (ov?.name || saved.productName || "").trim();
          let resolvedCode = saved.productCode || "";
          let resolvedImage = saved.imageUrl || "";

          if (targetProductId && mongoose.isValidObjectId(targetProductId)) {
            const prod = await Product.findOne({
              _id: targetProductId,
              user: _id,
              store: String(store._id),
            }).select("_id name code image images");
            if (prod) {
              resolvedName = prod.name;
              resolvedCode = prod.code || "";
              const prodImg = prod.images?.[0] || prod.image || "";
              if (!resolvedImage || (ov?.productId && ov.productId !== saved.productId)) {
                resolvedImage = prodImg || resolvedImage;
              }
            }
          }

          nextItems.push({
            productId: targetProductId,
            productName: resolvedName || "Producto",
            productCode: resolvedCode,
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "restock",
            imageUrl:
              (ov?.imageUrl !== undefined ? ov.imageUrl : resolvedImage) ||
              undefined,
            sellPrice:
              ov?.sellPrice !== undefined && parseMoney(ov.sellPrice) > 0
                ? toMoneyString(ov.sellPrice)
                : saved.sellPrice,
            supplierSku: saved.supplierSku,
            supplierVariantId: saved.supplierVariantId,
            supplierProductUrl: saved.supplierProductUrl,
            supplierDomain: saved.supplierDomain,
            updateBuyPrice: ov?.updateBuyPrice ?? saved.updateBuyPrice ?? true,
          });
        } else {
          const marginPct = Number.isFinite(
            Number(ov?.marginPercentage ?? saved.marginPercentage)
          )
            ? Math.max(0, Number(ov?.marginPercentage ?? saved.marginPercentage))
            : 80;
          const rawSell =
            ov?.sellPrice !== undefined
              ? parseMoney(ov.sellPrice)
              : saved.sellPrice
              ? parseMoney(saved.sellPrice)
              : round2(unitCost * (1 + marginPct / 100));

          const rawImg =
            ov?.imageUrl !== undefined ? ov.imageUrl : saved.imageUrl || "";

          nextItems.push({
            productName: (ov?.name || saved.productName || "Producto nuevo").trim(),
            productCode: saved.productCode || "",
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "create",
            sellPrice: toMoneyString(rawSell),
            marginPercentage: marginPct,
            category: (ov?.category || saved.category || "General").trim() || "General",
            brand: (ov?.brand ?? saved.brand ?? "").trim(),
            description: saved.description || "",
            imageUrl: rawImg || "",
            supplierSku: saved.supplierSku,
            supplierVariantId: saved.supplierVariantId,
            supplierProductUrl: saved.supplierProductUrl,
            supplierDomain: saved.supplierDomain,
            published: saved.published ?? true,
          });
        }
      }

      for (const ov of appendedOverrides) {
        const resolvedAction: "restock" | "create" =
          ov.action === "create" || ov.action === "restock"
            ? ov.action
            : ov.productId
            ? "restock"
            : "create";
        const qty = Math.max(1, Math.floor(Number(ov.quantity) || 1));
        const unitCost = parseMoney(ov.unitCost);
        const lineSubtotal = qty * unitCost;
        merchandiseSubtotal += lineSubtotal;

        const cleanUrl = canonicalizeProductUrl(ov.productUrl);
        const itemDomain =
          extractDomain(cleanUrl) ||
          extractDomain(ov.supplierDomain) ||
          extractDomain(body?.supplier ?? purchase.supplier);

        if (resolvedAction === "restock") {
          const targetProductId = ov.productId;
          let resolvedName = (ov.name || "").trim();
          let resolvedCode = "";
          let resolvedImage = String(ov.imageUrl || "").trim();

          if (targetProductId && mongoose.isValidObjectId(targetProductId)) {
            const prod = await Product.findOne({
              _id: targetProductId,
              user: _id,
              store: String(store._id),
            }).select("_id name code image images");
            if (prod) {
              resolvedName = prod.name;
              resolvedCode = prod.code || "";
              if (!resolvedImage) {
                resolvedImage = prod.images?.[0] || prod.image || "";
              }
            }
          }

          nextItems.push({
            productId: targetProductId,
            productName: resolvedName || "Producto",
            productCode: resolvedCode,
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "restock",
            imageUrl: resolvedImage || undefined,
            sellPrice:
              ov.sellPrice !== undefined && parseMoney(ov.sellPrice) > 0
                ? toMoneyString(ov.sellPrice)
                : undefined,
            supplierSku: (ov.sku || "").trim() || undefined,
            supplierVariantId: (ov.variantId || "").trim() || undefined,
            supplierProductUrl: cleanUrl || undefined,
            supplierDomain: itemDomain || undefined,
            updateBuyPrice: ov.updateBuyPrice ?? true,
          });
        } else {
          const marginPct = Number.isFinite(Number(ov.marginPercentage))
            ? Math.max(0, Number(ov.marginPercentage))
            : 80;
          const rawSell =
            ov.sellPrice !== undefined && parseMoney(ov.sellPrice) > 0
              ? parseMoney(ov.sellPrice)
              : round2(unitCost * (1 + marginPct / 100));

          nextItems.push({
            productName: (ov.name || "Producto nuevo").trim(),
            productCode: "",
            quantity: qty,
            unitCost: toMoneyString(unitCost),
            subtotal: toMoneyString(lineSubtotal),
            pendingAction: "create",
            sellPrice: toMoneyString(rawSell),
            marginPercentage: marginPct,
            category: (ov.category || "General").trim() || "General",
            brand: (ov.brand || "").trim(),
            description: (ov.description || "").trim(),
            imageUrl: String(ov.imageUrl || "").trim(),
            supplierSku: (ov.sku || "").trim() || undefined,
            supplierVariantId: (ov.variantId || "").trim() || undefined,
            supplierProductUrl: cleanUrl || undefined,
            supplierDomain: itemDomain || undefined,
            published: ov.published ?? true,
          });
        }
      }
    } else {
      for (const saved of purchase.items) {
        nextItems.push(saved);
        merchandiseSubtotal += parseMoney(saved.subtotal);
      }
    }

    if (nextItems.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "El pedido debe conservar al menos un producto.",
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

    if (body?.supplier !== undefined) {
      purchase.supplier = String(body.supplier).trim();
    }
    if (body?.notes !== undefined) {
      purchase.notes = String(body.notes).trim();
    }
    if (body?.purchaseDate) {
      const parsedDate = new Date(body.purchaseDate);
      if (!Number.isNaN(parsedDate.getTime())) {
        purchase.purchaseDate = parsedDate;
      }
    }

    await Promise.all(
      nextItems.map(async (item) => {
        if (
          item.pendingAction === "create" &&
          item.imageUrl &&
          !item.imageUrl.includes("res.cloudinary.com")
        ) {
          const uploaded = await uploadRemoteImageToCloudinary(item.imageUrl);
          if (uploaded) {
            item.imageUrl = uploaded;
          }
        }
      })
    );

    purchase.items = nextItems;
    purchase.merchandiseSubtotal = toMoneyString(merchandiseSubtotal);
    purchase.shippingCost = toMoneyString(shippingCostNum);
    purchase.commissionCost = toMoneyString(commissionCostNum);
    purchase.otherCosts = toMoneyString(otherCostsNum);
    purchase.totalCost = toMoneyString(totalCostNum);

    await purchase.save();
    await recordPurchasePriceHistory(purchase);

    return NextResponse.json({
      success: true,
      message: "Pedido pendiente actualizado (sin modificar stock todavía).",
      purchase,
    });
  } catch (error: any) {
    console.error("Error updating pending purchase:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al actualizar el pedido pendiente",
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/supplier-sync/receive?purchaseId=...
 * Cancels/deletes a pending purchase (stock was never touched).
 */
export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const purchaseId = searchParams.get("purchaseId");
    const storeId = searchParams.get("storeId");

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

    const deleted = await MerchandisePurchase.findOneAndDelete({
      _id: purchaseId,
      user: _id,
      store: store._id,
      status: "pendiente",
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Pedido pendiente no encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Pedido pendiente eliminado.",
    });
  } catch (error: any) {
    console.error("Error deleting pending purchase:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al eliminar pendiente" },
      { status: 500 }
    );
  }
}
