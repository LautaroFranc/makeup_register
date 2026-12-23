import mongoose from "mongoose";
import SupplierPriceHistory, {
  PriceHistorySource,
} from "@/models/SupplierPriceHistory";
import Product from "@/models/Product";
import MerchandisePurchase, {
  IMerchandisePurchase,
} from "@/models/MerchandisePurchase";
import { parseMoney, round2, toMoneyString } from "@/lib/expensesHelpers";
import { canonicalizeProductUrl, extractDomain } from "@/lib/supplierSync";

export interface RecordSupplierPriceInput {
  userId: string;
  storeId: string;
  productId?: string;
  productName: string;
  productCode?: string;
  supplierName?: string;
  supplierDomain?: string;
  supplierProductUrl?: string;
  supplierSku?: string;
  unitCost: number;
  source?: PriceHistorySource;
  purchaseId?: string;
  notes?: string;
  recordedAt?: Date;
  onlyIfChanged?: boolean;
  skipProductFallback?: boolean;
}

function computeDelta(prevCost: number, nextCost: number) {
  if (!(prevCost > 0)) {
    return {
      previousCostStr: "",
      changeAmountStr: "0.00",
      changePercent: 0,
    };
  }
  const diff = round2(nextCost - prevCost);
  const pct = round2((diff / prevCost) * 100);
  return {
    previousCostStr: toMoneyString(prevCost),
    changeAmountStr: toMoneyString(diff),
    changePercent: pct,
  };
}

/**
 * Records a supplier price point for a catalog product.
 * When `onlyIfChanged` is true (e.g., scanning a supplier cart), avoids inserting
 * duplicate entries if the latest recorded price matches `unitCost`.
 */
export async function recordSupplierPriceEntry(
  input: RecordSupplierPriceInput
) {
  const unitCost = round2(parseMoney(input.unitCost));
  if (!(unitCost > 0)) return null;

  const userId = String(input.userId);
  const storeId = String(input.storeId);
  const productId = (input.productId || "").trim();
  const cleanUrl = canonicalizeProductUrl(input.supplierProductUrl);
  const supplierDomain =
    extractDomain(cleanUrl) || extractDomain(input.supplierDomain);
  const supplierName = (input.supplierName || supplierDomain || "").trim();
  const source: PriceHistorySource = input.source || "compra";
  const recordedAt = input.recordedAt || new Date();
  const purchaseId = (input.purchaseId || "").trim();

  if (purchaseId && productId) {
    const existingForPurchase = await SupplierPriceHistory.findOne({
      user: userId,
      store: storeId,
      purchaseId,
      productId,
    });
    if (existingForPurchase) {
      const prevCostNum = parseMoney(existingForPurchase.previousCost);
      const { previousCostStr, changeAmountStr, changePercent } = computeDelta(
        prevCostNum,
        unitCost
      );
      existingForPurchase.unitCost = toMoneyString(unitCost);
      existingForPurchase.previousCost = previousCostStr;
      existingForPurchase.changeAmount = changeAmountStr;
      existingForPurchase.changePercent = changePercent;
      existingForPurchase.supplierName =
        supplierName || existingForPurchase.supplierName;
      existingForPurchase.supplierDomain =
        supplierDomain || existingForPurchase.supplierDomain;
      if (cleanUrl) existingForPurchase.supplierProductUrl = cleanUrl;
      if (input.supplierSku) {
        existingForPurchase.supplierSku = input.supplierSku.trim();
      }
      existingForPurchase.recordedAt = recordedAt;
      await existingForPurchase.save();
      return existingForPurchase;
    }
  }

  let latestEntry: any = null;
  if (productId) {
    latestEntry = await SupplierPriceHistory.findOne({
      user: userId,
      store: storeId,
      productId,
    })
      .sort({ recordedAt: -1, createdAt: -1 })
      .lean();
  }

  let prevCostNum = latestEntry ? parseMoney(latestEntry.unitCost) : 0;

  if (
    !latestEntry &&
    !input.skipProductFallback &&
    productId &&
    mongoose.isValidObjectId(productId)
  ) {
    const prod = await Product.findOne({
      _id: productId,
      user: userId,
      store: storeId,
    })
      .select("lastSupplierPrice buyPrice")
      .lean();
    if (prod) {
      prevCostNum =
        parseMoney((prod as any).lastSupplierPrice) ||
        parseMoney((prod as any).buyPrice);
    }
  }

  if (
    input.onlyIfChanged &&
    prevCostNum > 0 &&
    Math.abs(unitCost - prevCostNum) < 0.01
  ) {
    return null;
  }

  // If scanning cart detects a new price, also refresh Product.lastSupplierPrice
  // so future comparisons and restock estimates stay up to date.
  if (
    source === "carrito_web" &&
    productId &&
    mongoose.isValidObjectId(productId)
  ) {
    const prodUpdate: Record<string, string> = {
      lastSupplierPrice: toMoneyString(unitCost),
    };
    if (supplierName) prodUpdate.supplierName = supplierName;
    if (supplierDomain) prodUpdate.supplierDomain = supplierDomain;
    await Product.updateOne(
      { _id: productId, user: userId, store: storeId },
      { $set: prodUpdate }
    );
  }

  const { previousCostStr, changeAmountStr, changePercent } = computeDelta(
    prevCostNum,
    unitCost
  );

  const created = await SupplierPriceHistory.create({
    user: userId,
    store: storeId,
    productId,
    productName: (input.productName || "Producto").trim(),
    productCode: (input.productCode || "").trim(),
    supplierName,
    supplierDomain,
    supplierProductUrl: cleanUrl,
    supplierSku: (input.supplierSku || "").trim(),
    unitCost: toMoneyString(unitCost),
    previousCost: previousCostStr,
    changeAmount: changeAmountStr,
    changePercent,
    source,
    purchaseId,
    notes: (input.notes || "").trim(),
    recordedAt,
  });

  return created;
}

/**
 * Records all items from a confirmed MerchandisePurchase into SupplierPriceHistory.
 */
export async function recordPurchasePriceHistory(
  purchase: Pick<
    IMerchandisePurchase,
    "_id" | "user" | "store" | "purchaseDate" | "receivedAt" | "supplier" | "items" | "status"
  >,
  options?: { skipProductFallback?: boolean }
) {
  if (!purchase || purchase.status === "pendiente") return;

  const userId = String(purchase.user);
  const storeId = String(purchase.store);
  const purchaseId = String(purchase._id);
  const recordedAt = purchase.receivedAt || purchase.purchaseDate || new Date();

  for (const item of purchase.items || []) {
    const unitCost = parseMoney(item.unitCost);
    if (!(unitCost > 0) || !item.productId) continue;

    await recordSupplierPriceEntry({
      userId,
      storeId,
      productId: String(item.productId),
      productName: item.productName,
      productCode: item.productCode || "",
      supplierName: purchase.supplier || item.supplierDomain || "",
      supplierDomain: item.supplierDomain || "",
      supplierProductUrl: item.supplierProductUrl || "",
      supplierSku: item.supplierSku || "",
      unitCost,
      source: "compra",
      purchaseId,
      recordedAt,
      onlyIfChanged: false,
      skipProductFallback: Boolean(options?.skipProductFallback),
    });
  }
}

/**
 * Ensures historical received MerchandisePurchase rows exist in SupplierPriceHistory
 * so past purchases appear automatically without manual migrations.
 */
export async function syncHistoryFromPurchases(userId: string, storeId: string) {
  const [purchases, existingPurchaseIds] = await Promise.all([
    MerchandisePurchase.find({
      user: userId,
      store: storeId,
      status: { $ne: "pendiente" },
    })
      .sort({ purchaseDate: 1, createdAt: 1 })
      .select("_id user store purchaseDate receivedAt supplier items status")
      .lean(),
    SupplierPriceHistory.distinct("purchaseId", {
      user: userId,
      store: storeId,
      purchaseId: { $nin: ["", null] },
    }),
  ]);

  const recordedSet = new Set(existingPurchaseIds.map((id) => String(id)));
  const missing = (purchases as any[]).filter(
    (p) => !recordedSet.has(String(p._id))
  );

  for (const purchase of missing) {
    await recordPurchasePriceHistory(purchase, { skipProductFallback: true });
  }
}
