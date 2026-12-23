import mongoose from "mongoose";
import slugify from "slugify";
import cloudinary from "@/config/cloudinary";
import Category from "@/models/Category";
import Product from "@/models/Product";
import SaleProduct from "@/models/SaleProduct";
import MerchandisePurchase, { IMerchandiseItem } from "@/models/MerchandisePurchase";
import { parseMoney, round2, toMoneyString } from "@/lib/expensesHelpers";
import { generateArgentineBarcode } from "@/lib/barcodeUtils";

/** Extracts normalized hostname without www. */
export function extractDomain(rawUrl?: string): string {
  const input = (rawUrl || "").trim();
  if (!input) return "";
  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    return u.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return input
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0]
      .toLowerCase();
  }
}

/** Strips query/hash noise so product URLs match cleanly across visits. */
export function canonicalizeProductUrl(rawUrl?: string): string {
  const input = (rawUrl || "").trim();
  if (!input) return "";
  try {
    const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const u = new URL(withProto);
    const cleanPath = u.pathname.replace(/\/+$/, "");
    return `${u.protocol}//${u.hostname.replace(/^www\./i, "").toLowerCase()}${cleanPath}`;
  } catch {
    return input.split("?")[0].split("#")[0].replace(/\/+$/, "").toLowerCase();
  }
}

/** Generates next sequential product code (same prefix logic as /api/products). */
export async function generateNextProductCode(prefix = "P"): Promise<string> {
  const recent = await Product.find({
    code: { $regex: new RegExp(`^${prefix}\\d+$`, "i") },
  })
    .select("code")
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  let maxNum = 99;
  for (const row of recent as any[]) {
    const parsed = parseInt(String(row.code || "").replace(new RegExp(`^${prefix}`, "i"), ""), 10);
    if (Number.isFinite(parsed) && parsed > maxNum) {
      maxNum = parsed;
    }
  }

  let candidate = `${prefix}${maxNum + 1}`;
  while (await Product.exists({ code: candidate })) {
    maxNum += 1;
    candidate = `${prefix}${maxNum + 1}`;
  }
  return candidate;
}

/**
 * Uploads an external image URL or base64 data URI to Cloudinary so catalog thumbnails
 * stay stored safely even while the purchase is still pending arrival.
 */
export async function uploadRemoteImageToCloudinary(
  imageInput?: string
): Promise<string | null> {
  const clean = (imageInput || "").trim();
  if (!clean) return null;

  const isHttp = /^https?:\/\//i.test(clean);
  const isDataUri = /^data:image\/[a-z0-9.+-]+;base64,/i.test(clean);
  if (!isHttp && !isDataUri) return null;

  if (isHttp && clean.includes("res.cloudinary.com")) {
    return clean;
  }

  try {
    if (
      process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
    ) {
      const uploadPromise = cloudinary.uploader.upload(clean, {
        folder: "products",
        resource_type: "auto",
        timeout: 4500,
      });
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 5000)
      );
      const uploaded: any = await Promise.race([uploadPromise, timeoutPromise]);
      if (uploaded?.secure_url) return uploaded.secure_url;
    }
  } catch (err) {
    console.warn("[supplierSync] Cloudinary upload failed:", err);
  }

  return isHttp ? clean : null;
}

export interface RestockSuggestion {
  productId: string;
  name: string;
  code: string;
  brand: string;
  category: string;
  image: string | null;
  currentStock: number;
  buyPrice: number;
  sellPrice: number;
  unitsSoldLookback: number;
  dailyVelocity: number;
  daysOfCoverage: number | null;
  suggestedQty: number;
  estimatedLineCost: number;
  priority: "critico" | "alto" | "medio" | "ok";
  needsRestock: boolean;
  restockCount: number;
  lastPurchaseDate: string | null;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
  supplierSku: string;
  supplierVariantId: string;
  lastSupplierPrice: number;
}

export interface ComputeRestockOptions {
  userId: string;
  storeId: string;
  lookbackDays?: number;
  targetCoverageDays?: number;
  lowStockThreshold?: number;
  domainFilter?: string;
}

/**
 * Computes restock priority and suggested purchase quantities by combining
 * recent sales velocity, current stock, and historical purchase frequency.
 */
export async function computeRestockSuggestions({
  userId,
  storeId,
  lookbackDays = 30,
  targetCoverageDays = 30,
  lowStockThreshold = 5,
  domainFilter = "",
}: ComputeRestockOptions): Promise<RestockSuggestion[]> {
  const safeLookback = Math.max(7, Math.min(365, lookbackDays));
  const safeTarget = Math.max(7, Math.min(180, targetCoverageDays));
  const fromDate = new Date(Date.now() - safeLookback * 86400000);

  const productFilter: Record<string, unknown> = {
    user: userId,
    store: storeId,
  };
  const cleanDomain = extractDomain(domainFilter);
  if (cleanDomain) {
    productFilter.supplierDomain = cleanDomain;
  }

  const products = await Product.find(productFilter)
    .select(
      "_id name code brand category image images stock buyPrice sellPrice supplierName supplierDomain supplierProductUrl supplierSku supplierVariantId lastSupplierPrice"
    )
    .lean();

  if (!products.length) return [];

  const productIds = products.map((p: any) => String(p._id));

  const [recentSales, purchases] = await Promise.all([
    SaleProduct.find({
      user: userId,
      idProduct: { $in: productIds },
      createdAt: { $gte: fromDate },
    })
      .select("idProduct stock")
      .lean(),
    MerchandisePurchase.find({
      user: userId,
      store: storeId,
      status: { $ne: "pendiente" },
      "items.productId": { $in: productIds },
    })
      .select("purchaseDate items.productId")
      .sort({ purchaseDate: -1 })
      .lean(),
  ]);

  const soldByProduct = new Map<string, number>();
  for (const s of recentSales as any[]) {
    const pid = String(s.idProduct);
    soldByProduct.set(pid, (soldByProduct.get(pid) || 0) + (Number(s.stock) || 0));
  }

  const purchaseStats = new Map<
    string,
    { count: number; lastDate: string | null }
  >();
  for (const pur of purchases as any[]) {
    const pDate = pur.purchaseDate ? new Date(pur.purchaseDate).toISOString() : null;
    const seen = new Set<string>();
    for (const it of pur.items || []) {
      const pid = it.productId ? String(it.productId) : "";
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const prev = purchaseStats.get(pid) || { count: 0, lastDate: null };
      purchaseStats.set(pid, {
        count: prev.count + 1,
        lastDate: prev.lastDate || pDate,
      });
    }
  }

  const suggestions: RestockSuggestion[] = (products as any[]).map((p) => {
    const pid = String(p._id);
    const currentStock = Number(p.stock) || 0;
    const unitsSoldLookback = soldByProduct.get(pid) || 0;
    const dailyVelocity = round2(unitsSoldLookback / safeLookback);
    const daysOfCoverage =
      dailyVelocity > 0 ? round2(currentStock / dailyVelocity) : null;

    // Desired units to cover target days, or minimum buffer for slow-movers at low stock
    const demandBasedQty =
      dailyVelocity > 0
        ? Math.ceil(dailyVelocity * safeTarget - currentStock)
        : 0;
    const floorBufferQty =
      currentStock <= lowStockThreshold
        ? Math.max(0, lowStockThreshold * 2 - currentStock)
        : 0;
    const suggestedQty = Math.max(0, demandBasedQty, floorBufferQty);

    let priority: RestockSuggestion["priority"] = "ok";
    if (
      (currentStock === 0 && (unitsSoldLookback > 0 || (purchaseStats.get(pid)?.count || 0) > 0)) ||
      (daysOfCoverage !== null && daysOfCoverage <= 5)
    ) {
      priority = "critico";
    } else if (
      currentStock <= lowStockThreshold ||
      (daysOfCoverage !== null && daysOfCoverage <= 12)
    ) {
      priority = "alto";
    } else if (daysOfCoverage !== null && daysOfCoverage <= 21) {
      priority = "medio";
    }

    const buyPrice = parseMoney(p.buyPrice);
    const lastSupplierPrice = parseMoney(p.lastSupplierPrice) || buyPrice;
    const stats = purchaseStats.get(pid) || { count: 0, lastDate: null };

    return {
      productId: pid,
      name: p.name || "",
      code: p.code || "",
      brand: p.brand || "",
      category: p.category || "",
      image: p.images?.[0] || p.image || null,
      currentStock,
      buyPrice: round2(buyPrice),
      sellPrice: round2(parseMoney(p.sellPrice)),
      unitsSoldLookback,
      dailyVelocity,
      daysOfCoverage,
      suggestedQty,
      estimatedLineCost: round2(suggestedQty * lastSupplierPrice),
      priority,
      needsRestock: priority !== "ok" && suggestedQty > 0,
      restockCount: stats.count,
      lastPurchaseDate: stats.lastDate,
      supplierName: p.supplierName || "",
      supplierDomain: p.supplierDomain || "",
      supplierProductUrl: p.supplierProductUrl || "",
      supplierSku: p.supplierSku || "",
      supplierVariantId: p.supplierVariantId || "",
      lastSupplierPrice: round2(lastSupplierPrice),
    };
  });

  const priorityRank: Record<RestockSuggestion["priority"], number> = {
    critico: 0,
    alto: 1,
    medio: 2,
    ok: 3,
  };

  return suggestions.sort((a, b) => {
    const diff = priorityRank[a.priority] - priorityRank[b.priority];
    if (diff !== 0) return diff;
    if (b.dailyVelocity !== a.dailyVelocity) return b.dailyVelocity - a.dailyVelocity;
    return a.currentStock - b.currentStock;
  });
}

export interface SyncExecutionInput {
  action: "restock" | "create";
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

/** Ensures a category exists in the user's store when creating new products. */
export async function ensureCategoryName(
  userId: string,
  storeId: string,
  requestedName?: string
): Promise<string> {
  const clean = (requestedName || "").trim() || "General";
  const existing = await Category.findOne({
    user: userId,
    store: storeId,
    name: {
      $regex: new RegExp(
        `^${clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        "i"
      ),
    },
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

/** Applies a confirmed restock or new product creation to the catalog. */
export async function executeInventoryItem(params: {
  userId: string;
  storeId: string;
  supplierName: string;
  defaultSupplierDomain: string;
  defaultUpdateBuyPrice: boolean;
  item: SyncExecutionInput;
}): Promise<{
  kind: "restock" | "create";
  purchaseItem: IMerchandiseItem;
  summaryRecord: Record<string, unknown>;
}> {
  const {
    userId,
    storeId,
    supplierName,
    defaultSupplierDomain,
    defaultUpdateBuyPrice,
    item,
  } = params;

  const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
  const unitCost = parseMoney(item.unitCost);
  const cleanUrl = canonicalizeProductUrl(item.productUrl);
  const itemDomain =
    extractDomain(cleanUrl) ||
    extractDomain(item.supplierDomain) ||
    defaultSupplierDomain;
  const cleanSku = (item.sku || "").trim();
  const cleanVariant = (item.variantId || "").trim();

  if (item.action === "restock") {
    if (!item.productId || !mongoose.isValidObjectId(item.productId)) {
      throw new Error(
        `El producto "${item.name}" no tiene un ID válido del catálogo para reponer.`
      );
    }

    const existing = await Product.findOne({
      _id: item.productId,
      user: userId,
      store: storeId,
    }).select("_id");

    if (!existing) {
      throw new Error(
        `No encontré "${item.name}" en tu tienda para reponer.`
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
      { _id: existing._id, user: userId, store: storeId },
      { $inc: { stock: qty }, $set: updateSet },
      { new: true }
    ).select("_id name code stock buyPrice sellPrice");

    const lineSubtotal = qty * unitCost;
    return {
      kind: "restock",
      purchaseItem: {
        productId: String(updated!._id),
        productName: updated!.name,
        productCode: updated!.code || "",
        quantity: qty,
        unitCost: toMoneyString(unitCost),
        subtotal: toMoneyString(lineSubtotal),
        supplierSku: cleanSku || undefined,
        supplierVariantId: cleanVariant || undefined,
        supplierProductUrl: cleanUrl || undefined,
        supplierDomain: itemDomain || undefined,
      },
      summaryRecord: {
        _id: String(updated!._id),
        name: updated!.name,
        code: updated!.code,
        addedQty: qty,
        newStock: updated!.stock,
      },
    };
  }

  const productName = (item.name || "").trim();
  if (!productName) {
    throw new Error("Cada producto nuevo debe tener nombre.");
  }

  const categoryName = await ensureCategoryName(userId, storeId, item.category);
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
    user: userId,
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
  return {
    kind: "create",
    purchaseItem: {
      productId: String(created._id),
      productName: created.name,
      productCode: created.code,
      quantity: qty,
      unitCost: toMoneyString(unitCost),
      subtotal: toMoneyString(lineSubtotal),
      supplierSku: cleanSku || undefined,
      supplierVariantId: cleanVariant || undefined,
      supplierProductUrl: cleanUrl || undefined,
      supplierDomain: itemDomain || undefined,
    },
    summaryRecord: {
      _id: String(created._id),
      name: created.name,
      code: created.code,
      category: created.category,
      stock: created.stock,
      buyPrice: created.buyPrice,
      sellPrice: created.sellPrice,
      image: created.image || null,
    },
  };
}
