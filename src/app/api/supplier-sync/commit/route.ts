import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import slugify from "slugify";
import connectDB from "@/config/db";
import Product from "@/models/Product";
import Category from "@/models/Category";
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
  extractDomain,
  generateNextProductCode,
  uploadRemoteImageToCloudinary,
} from "@/lib/supplierSync";
import { generateArgentineBarcode } from "@/lib/barcodeUtils";

connectDB();

interface CommitItemInput {
  action: "restock" | "create" | "future" | "skip";
  productId?: string; // required when action === "restock"
  name: string;
  quantity: number;
  unitCost: number;
  // For new products (action === "create") or updating sellPrice
  sellPrice?: number;
  marginPercentage?: number;
  category?: string;
  brand?: string;
  description?: string;
  imageUrl?: string;
  published?: boolean;
  // Supplier mapping fields
  sku?: string;
  variantId?: string;
  productUrl?: string;
  supplierDomain?: string;
  // Options on restock
  updateBuyPrice?: boolean;
}

/** Ensures a category exists in the user's store when creating new products. */
async function ensureCategoryName(
  userId: string,
  storeId: string,
  requestedName?: string
): Promise<string> {
  const clean = (requestedName || "").trim() || "General";
  const existing = await Category.findOne({
    user: userId,
    store: storeId,
    name: { $regex: new RegExp(`^${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
  }).select("name");

  if (existing) return existing.name;

  const created = await Category.create({
    name: clean,
    description: "",
    color: "#3B82F6",
    icon: "📦",
    user: userId,
    store: storeId,
    isActive: true,
  });

  return created.name;
}

/**
 * POST /api/supplier-sync/commit
 * Atomically executes a supplier cart sync or mixed purchase:
 * - Restocks matched catalog products and saves their supplier mapping
 * - Creates new catalog products (uploading external images to Cloudinary + generating code & EAN-13)
 * - Optionally saves selected items into FutureProduct
 * - Records the complete MerchandisePurchase expense in /expenses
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
      const itemDomain = extractDomain(cleanUrl) || extractDomain(item.supplierDomain) || supplierDomain;
      const cleanSku = (item.sku || "").trim();
      const cleanVariant = (item.variantId || "").trim();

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
        });

        if (!existing) {
          return NextResponse.json(
            {
              success: false,
              error: `No encontré "${item.name}" en tu tienda para reponer.`,
            },
            { status: 404 }
          );
        }

        const updateSet: Record<string, unknown> = {
          lastSupplierPrice: toMoneyString(unitCost),
        };

        const shouldUpdateBuyPrice =
          item.updateBuyPrice !== undefined
            ? Boolean(item.updateBuyPrice)
            : defaultUpdateBuyPrice;
        if (shouldUpdateBuyPrice && unitCost > 0) {
          updateSet.buyPrice = toMoneyString(unitCost);
        }

        if (item.sellPrice !== undefined && parseMoney(item.sellPrice) > 0) {
          updateSet.sellPrice = toMoneyString(item.sellPrice);
        }

        if (supplierName) updateSet.supplierName = supplierName;
        if (itemDomain) updateSet.supplierDomain = itemDomain;
        if (cleanUrl) updateSet.supplierProductUrl = cleanUrl;
        if (cleanSku) updateSet.supplierSku = cleanSku;
        if (cleanVariant) updateSet.supplierVariantId = cleanVariant;

        const updated = await Product.findOneAndUpdate(
          { _id: existing._id, user: _id, store: storeId },
          {
            $inc: { stock: qty },
            $set: updateSet,
          },
          { new: true }
        ).select("_id name code stock buyPrice sellPrice");

        const lineSubtotal = qty * unitCost;
        merchandiseSubtotal += lineSubtotal;

        purchaseItems.push({
          productId: String(updated!._id),
          productName: updated!.name,
          productCode: updated!.code || "",
          quantity: qty,
          unitCost: toMoneyString(unitCost),
          subtotal: toMoneyString(lineSubtotal),
        });

        restockedProducts.push({
          _id: String(updated!._id),
          name: updated!.name,
          code: updated!.code,
          addedQty: qty,
          newStock: updated!.stock,
        });
        continue;
      }

      if (item.action === "create") {
        const productName = (item.name || "").trim();
        if (!productName) {
          return NextResponse.json(
            { success: false, error: "Cada producto nuevo debe tener nombre." },
            { status: 400 }
          );
        }

        const categoryName = await ensureCategoryName(_id, storeId, item.category);
        const marginPct = Number.isFinite(Number(item.marginPercentage))
          ? Math.max(0, Number(item.marginPercentage))
          : 80;

        const computedSellPrice =
          item.sellPrice !== undefined && parseMoney(item.sellPrice) > 0
            ? parseMoney(item.sellPrice)
            : round2(unitCost * (1 + marginPct / 100));

        const uploadedImage = await uploadRemoteImageToCloudinary(item.imageUrl);
        const code = await generateNextProductCode();
        const barcode = generateArgentineBarcode("EAN13");
        const brand = (item.brand || "").trim();

        const created = await Product.create({
          name: productName,
          description: (item.description || "").trim(),
          brand,
          brandSlug: brand ? slugify(brand, { lower: true, strict: true }) : "",
          category: categoryName,
          buyPrice: toMoneyString(unitCost),
          sellPrice: toMoneyString(computedSellPrice),
          wholesalePrice: toMoneyString(computedSellPrice),
          discountedPrice: toMoneyString(computedSellPrice),
          stock: qty,
          code,
          barcode,
          image: uploadedImage || undefined,
          images: uploadedImage ? [uploadedImage] : [],
          attributes: {},
          sections: [],
          user: _id,
          store: storeId,
          published: item.published ?? true,
          supplierName,
          supplierDomain: itemDomain,
          supplierProductUrl: cleanUrl,
          supplierSku: cleanSku,
          supplierVariantId: cleanVariant,
          lastSupplierPrice: toMoneyString(unitCost),
        });

        const lineSubtotal = qty * unitCost;
        merchandiseSubtotal += lineSubtotal;

        purchaseItems.push({
          productId: String(created._id),
          productName: created.name,
          productCode: created.code,
          quantity: qty,
          unitCost: toMoneyString(unitCost),
          subtotal: toMoneyString(lineSubtotal),
        });

        createdProducts.push({
          _id: String(created._id),
          name: created.name,
          code: created.code,
          category: created.category,
          stock: created.stock,
          buyPrice: created.buyPrice,
          sellPrice: created.sellPrice,
          image: created.image || null,
        });
      }
    }

    let createdPurchase: any = null;
    if (createPurchaseRecord && purchaseItems.length > 0) {
      const totalCostNum =
        merchandiseSubtotal + shippingCostNum + commissionCostNum + otherCostsNum;

      createdPurchase = await MerchandisePurchase.create({
        user: _id,
        store: storeId,
        purchaseDate,
        supplier: supplierName,
        items: purchaseItems,
        merchandiseSubtotal: toMoneyString(merchandiseSubtotal),
        shippingCost: toMoneyString(shippingCostNum),
        commissionCost: toMoneyString(commissionCostNum),
        otherCosts: toMoneyString(otherCostsNum),
        otherCostsDetail,
        totalCost: toMoneyString(totalCostNum),
        stockUpdated: true,
        notes:
          notes ||
          `Sincronizado desde carrito${supplierDomain ? ` (${supplierDomain})` : ""}`,
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: "Sincronización completada con éxito.",
        summary: {
          restockedCount: restockedProducts.length,
          createdCount: createdProducts.length,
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
