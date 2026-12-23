import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/config/db";
import Product from "@/models/Product";
import SaleProduct from "@/models/SaleProduct";
import MerchandisePurchase from "@/models/MerchandisePurchase";
import BusinessExpense from "@/models/BusinessExpense";
import { authMiddleware } from "../../middleware";
import {
  parseDateWindow,
  parseMoney,
  resolveUserStore,
  round2,
} from "@/lib/expensesHelpers";

connectDB();

const MONTH_NAMES = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
];

function isInWindow(dateValue: Date | string, from: Date | null, to: Date): boolean {
  const t = new Date(dateValue).getTime();
  if (Number.isNaN(t)) return false;
  if (t > to.getTime()) return false;
  if (from && t < from.getTime()) return false;
  return true;
}

function getBucketKey(dateValue: Date | string, byMonth: boolean): string {
  const d = new Date(dateValue);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  if (byMonth) return `${y}-${m}`;
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatBucketLabel(key: string, byMonth: boolean): string {
  const parts = key.split("-");
  const monthIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  if (byMonth) {
    return `${MONTH_NAMES[monthIdx]} ${parts[0].slice(2)}`;
  }
  return `${parts[2]} ${MONTH_NAMES[monthIdx]}`;
}

interface TimelineBucket {
  dateKey: string;
  label: string;
  ingresos: number;
  cmv: number;
  gastosMercaderia: number;
  gastosOperativos: number;
  margenBruto: number;
  margenNeto: number;
}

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
        { success: false, error: "No se encontró una tienda para el usuario" },
        { status: 404 }
      );
    }

    const { from, to, label: periodLabel } = parseDateWindow(searchParams);

    const storeProducts = await Product.find({
      user: _id,
      store: String(store._id),
    })
      .select("_id name code image images category buyPrice sellPrice stock")
      .lean();

    const productById = new Map(
      storeProducts.map((p: any) => [String(p._id), p])
    );
    const storeProductIds = storeProducts.map((p: any) => String(p._id));

    const [allSales, allPurchases, allOperating] = await Promise.all([
      storeProductIds.length
        ? SaleProduct.find({
            user: _id,
            idProduct: { $in: storeProductIds },
          })
            .select("idProduct sellPrice stock isPublicSale createdAt")
            .lean()
        : Promise.resolve([]),
      MerchandisePurchase.find({ user: _id, store: store._id })
        .sort({ purchaseDate: 1, createdAt: 1 })
        .lean(),
      BusinessExpense.find({ user: _id, store: store._id })
        .sort({ date: 1, createdAt: 1 })
        .lean(),
    ]);

    // Filter to selected period (pending arrivals don't impact received margins/cashflow until confirmed)
    const periodSales = (allSales as any[]).filter((s) =>
      isInWindow(s.createdAt, from, to)
    );
    const receivedPurchasesAll = (allPurchases as any[]).filter(
      (p) => p.status !== "pendiente"
    );
    const pendingPurchasesAll = (allPurchases as any[]).filter(
      (p) => p.status === "pendiente"
    );
    const periodPurchases = receivedPurchasesAll.filter((p) =>
      isInWindow(p.purchaseDate, from, to)
    );
    const periodOperating = (allOperating as any[]).filter((e) =>
      isInWindow(e.date, from, to)
    );

    // 1. Margin calculations for the period
    let revenue = 0;
    let cogs = 0;
    let unitsSold = 0;
    let salesWithZeroCost = 0;

    for (const sale of periodSales) {
      const qty = Number(sale.stock) || 0;
      const salePrice = parseMoney(sale.sellPrice);
      const product: any = productById.get(String(sale.idProduct));
      const unitBuy = product ? parseMoney(product.buyPrice) : 0;

      if (unitBuy <= 0 && qty > 0) salesWithZeroCost += 1;

      revenue += salePrice * qty;
      cogs += unitBuy * qty;
      unitsSold += qty;
    }

    let merchandisePurchasedSubtotal = 0;
    let purchaseShipping = 0;
    let purchaseCommissions = 0;
    let purchaseOther = 0;
    let totalPurchasesSpent = 0;
    let totalUnitsPurchased = 0;

    for (const purchase of periodPurchases) {
      merchandisePurchasedSubtotal += parseMoney(purchase.merchandiseSubtotal);
      purchaseShipping += parseMoney(purchase.shippingCost);
      purchaseCommissions += parseMoney(purchase.commissionCost);
      purchaseOther += parseMoney(purchase.otherCosts);
      totalPurchasesSpent += parseMoney(purchase.totalCost);
      for (const item of purchase.items || []) {
        totalUnitsPurchased += Number(item.quantity) || 0;
      }
    }

    let operatingVariable = 0;
    let fixedCosts = 0;
    for (const exp of periodOperating) {
      const amt = parseMoney(exp.amount);
      if (exp.costType === "variable") operatingVariable += amt;
      else fixedCosts += amt;
    }

    const grossMargin = revenue - cogs;
    const totalVariableCosts =
      purchaseShipping + purchaseCommissions + purchaseOther + operatingVariable;
    const contributionMargin = grossMargin - totalVariableCosts;
    const netMargin = contributionMargin - fixedCosts;

    const totalAllExpenses =
      totalPurchasesSpent + operatingVariable + fixedCosts;
    const cashflowBalance = revenue - totalAllExpenses;

    const pct = (part: number) =>
      revenue > 0 ? round2((part / revenue) * 100) : 0;

    // 2. Timeline series for charts
    const spanDays = from
      ? Math.ceil((to.getTime() - from.getTime()) / 86400000)
      : 365;
    const byMonth = spanDays > 45;
    const bucketMap = new Map<string, TimelineBucket>();

    const ensureBucket = (dateValue: Date | string): TimelineBucket => {
      const dateKey = getBucketKey(dateValue, byMonth);
      let b = bucketMap.get(dateKey);
      if (!b) {
        b = {
          dateKey,
          label: formatBucketLabel(dateKey, byMonth),
          ingresos: 0,
          cmv: 0,
          gastosMercaderia: 0,
          gastosOperativos: 0,
          margenBruto: 0,
          margenNeto: 0,
        };
        bucketMap.set(dateKey, b);
      }
      return b;
    };

    for (const sale of periodSales) {
      const b = ensureBucket(sale.createdAt);
      const qty = Number(sale.stock) || 0;
      const product: any = productById.get(String(sale.idProduct));
      b.ingresos += parseMoney(sale.sellPrice) * qty;
      b.cmv += (product ? parseMoney(product.buyPrice) : 0) * qty;
    }

    for (const purchase of periodPurchases) {
      const b = ensureBucket(purchase.purchaseDate);
      b.gastosMercaderia += parseMoney(purchase.totalCost);
      // Extra variable costs inside purchase affect contribution/net margin in timeline
      b.gastosOperativos +=
        parseMoney(purchase.shippingCost) +
        parseMoney(purchase.commissionCost) +
        parseMoney(purchase.otherCosts);
    }

    for (const exp of periodOperating) {
      const b = ensureBucket(exp.date);
      b.gastosOperativos += parseMoney(exp.amount);
    }

    const timeline = Array.from(bucketMap.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map((b) => {
        const margenBruto = b.ingresos - b.cmv;
        const margenNeto = margenBruto - b.gastosOperativos;
        return {
          ...b,
          ingresos: round2(b.ingresos),
          cmv: round2(b.cmv),
          gastosMercaderia: round2(b.gastosMercaderia),
          gastosOperativos: round2(b.gastosOperativos),
          margenBruto: round2(margenBruto),
          margenNeto: round2(margenNeto),
        };
      });

    // 3. Cost breakdown for Donut / Bar chart
    const costBreakdown = [
      { name: "Costo Mercadería (CMV)", value: round2(cogs), color: "#3b82f6" },
      { name: "Envíos", value: round2(purchaseShipping), color: "#f59e0b" },
      { name: "Comisiones", value: round2(purchaseCommissions), color: "#8b5cf6" },
      {
        name: "Otros Variables",
        value: round2(purchaseOther + operatingVariable),
        color: "#ec4899",
      },
      { name: "Gastos Fijos", value: round2(fixedCosts), color: "#64748b" },
      {
        name: "Ganancia Neta",
        value: round2(Math.max(0, netMargin)),
        color: "#10b981",
      },
    ].filter((entry) => entry.value > 0);

    // 4. Restock counter vs Sales per product
    interface ProductAgg {
      key: string;
      productId: string | null;
      productName: string;
      productCode: string;
      image: string | null;
      category: string;
      currentStock: number;
      buyPrice: number;
      sellPrice: number;
      restockCount: number;
      periodRestockCount: number;
      totalUnitsPurchased: number;
      periodUnitsPurchased: number;
      totalMerchandiseSpent: number;
      lastUnitCost: number;
      firstPurchaseTime: number | null;
      lastPurchaseTime: number | null;
      unitsSold: number;
      allTimeUnitsSold: number;
      salesRevenue: number;
      periodCogs: number;
    }

    const aggMap = new Map<string, ProductAgg>();

    const ensureProductAgg = (
      productId: string | null,
      fallbackName: string,
      fallbackCode = ""
    ): ProductAgg => {
      const catalogProduct: any =
        productId && productById.get(productId)
          ? productById.get(productId)
          : null;
      const key = catalogProduct
        ? String(catalogProduct._id)
        : `custom:${fallbackName.toLowerCase()}`;

      let entry = aggMap.get(key);
      if (!entry) {
        const img =
          catalogProduct?.images?.[0] || catalogProduct?.image || null;
        entry = {
          key,
          productId: catalogProduct ? String(catalogProduct._id) : null,
          productName: catalogProduct?.name || fallbackName,
          productCode: catalogProduct?.code || fallbackCode || "",
          image: img,
          category: catalogProduct?.category || "Sin categoría",
          currentStock: catalogProduct ? Number(catalogProduct.stock) || 0 : 0,
          buyPrice: catalogProduct ? parseMoney(catalogProduct.buyPrice) : 0,
          sellPrice: catalogProduct ? parseMoney(catalogProduct.sellPrice) : 0,
          restockCount: 0,
          periodRestockCount: 0,
          totalUnitsPurchased: 0,
          periodUnitsPurchased: 0,
          totalMerchandiseSpent: 0,
          lastUnitCost: 0,
          firstPurchaseTime: null,
          lastPurchaseTime: null,
          unitsSold: 0,
          allTimeUnitsSold: 0,
          salesRevenue: 0,
          periodCogs: 0,
        };
        aggMap.set(key, entry);
      }
      return entry;
    };

    for (const purchase of receivedPurchasesAll) {
      const pTime = new Date(purchase.purchaseDate).getTime();
      const inPeriod = isInWindow(purchase.purchaseDate, from, to);
      const seenKeysInPurchase = new Set<string>();

      for (const item of purchase.items || []) {
        const agg = ensureProductAgg(
          item.productId || null,
          item.productName,
          item.productCode
        );

        if (!seenKeysInPurchase.has(agg.key)) {
          agg.restockCount += 1;
          if (inPeriod) agg.periodRestockCount += 1;
          seenKeysInPurchase.add(agg.key);
        }

        const qty = Number(item.quantity) || 0;
        const unitCost = parseMoney(item.unitCost);
        const subtotal = parseMoney(item.subtotal) || qty * unitCost;

        agg.totalUnitsPurchased += qty;
        agg.totalMerchandiseSpent += subtotal;
        if (inPeriod) agg.periodUnitsPurchased += qty;

        agg.lastUnitCost = unitCost;
        if (!Number.isNaN(pTime)) {
          if (agg.firstPurchaseTime === null || pTime < agg.firstPurchaseTime) {
            agg.firstPurchaseTime = pTime;
          }
          if (agg.lastPurchaseTime === null || pTime >= agg.lastPurchaseTime) {
            agg.lastPurchaseTime = pTime;
          }
        }
      }
    }

    for (const sale of allSales as any[]) {
      const product: any = productById.get(String(sale.idProduct));
      if (!product) continue;

      const agg = ensureProductAgg(String(product._id), product.name, product.code);
      const qty = Number(sale.stock) || 0;
      agg.allTimeUnitsSold += qty;

      if (isInWindow(sale.createdAt, from, to)) {
        agg.unitsSold += qty;
        agg.salesRevenue += parseMoney(sale.sellPrice) * qty;
        agg.periodCogs += parseMoney(product.buyPrice) * qty;
      }
    }

    const restockVsSales = Array.from(aggMap.values())
      .map((item) => {
        const avgUnitCost =
          item.totalUnitsPurchased > 0
            ? round2(item.totalMerchandiseSpent / item.totalUnitsPurchased)
            : round2(item.buyPrice);

        let avgDaysBetweenRestocks: number | null = null;
        if (
          item.restockCount >= 2 &&
          item.firstPurchaseTime !== null &&
          item.lastPurchaseTime !== null
        ) {
          avgDaysBetweenRestocks = Math.max(
            1,
            Math.round(
              (item.lastPurchaseTime - item.firstPurchaseTime) /
                86400000 /
                (item.restockCount - 1)
            )
          );
        }

        const grossProfit = item.salesRevenue - item.periodCogs;
        const marginPct =
          item.salesRevenue > 0
            ? round2((grossProfit / item.salesRevenue) * 100)
            : 0;
        const sellThroughPct =
          item.totalUnitsPurchased > 0
            ? round2((item.allTimeUnitsSold / item.totalUnitsPurchased) * 100)
            : null;

        return {
          key: item.key,
          productId: item.productId,
          productName: item.productName,
          productCode: item.productCode,
          image: item.image,
          category: item.category,
          currentStock: item.currentStock,
          buyPrice: round2(item.buyPrice),
          sellPrice: round2(item.sellPrice),
          restockCount: item.restockCount,
          periodRestockCount: item.periodRestockCount,
          totalUnitsPurchased: item.totalUnitsPurchased,
          periodUnitsPurchased: item.periodUnitsPurchased,
          totalMerchandiseSpent: round2(item.totalMerchandiseSpent),
          avgUnitCost,
          lastUnitCost: round2(item.lastUnitCost),
          lastPurchaseDate:
            item.lastPurchaseTime !== null
              ? new Date(item.lastPurchaseTime).toISOString()
              : null,
          avgDaysBetweenRestocks,
          unitsSold: item.unitsSold,
          allTimeUnitsSold: item.allTimeUnitsSold,
          salesRevenue: round2(item.salesRevenue),
          grossProfit: round2(grossProfit),
          marginPct,
          sellThroughPct,
        };
      })
      .sort(
        (a, b) =>
          b.restockCount - a.restockCount ||
          b.allTimeUnitsSold - a.allTimeUnitsSold ||
          b.totalUnitsPurchased - a.totalUnitsPurchased
      );

    return NextResponse.json({
      success: true,
      store: { _id: store._id, name: store.name },
      period: {
        label: periodLabel,
        from: from ? from.toISOString() : null,
        to: to.toISOString(),
      },
      margins: {
        revenue: round2(revenue),
        unitsSold,
        salesCount: periodSales.length,
        salesWithZeroCost,
        cogs: round2(cogs),
        grossMargin: round2(grossMargin),
        grossMarginPct: pct(grossMargin),
        variableCosts: {
          purchaseShipping: round2(purchaseShipping),
          purchaseCommissions: round2(purchaseCommissions),
          purchaseOther: round2(purchaseOther),
          operatingVariable: round2(operatingVariable),
          total: round2(totalVariableCosts),
        },
        contributionMargin: round2(contributionMargin),
        contributionMarginPct: pct(contributionMargin),
        fixedCosts: round2(fixedCosts),
        netMargin: round2(netMargin),
        netMarginPct: pct(netMargin),
      },
      cashflow: {
        merchandisePurchasedSubtotal: round2(merchandisePurchasedSubtotal),
        totalPurchasesSpent: round2(totalPurchasesSpent),
        purchasesCount: periodPurchases.length,
        totalUnitsPurchased,
        operatingVariable: round2(operatingVariable),
        fixedCosts: round2(fixedCosts),
        totalAllExpenses: round2(totalAllExpenses),
        cashflowBalance: round2(cashflowBalance),
        pendingPurchasesCount: pendingPurchasesAll.length,
        pendingPurchasesAmount: round2(
          pendingPurchasesAll.reduce(
            (sum, p) => sum + parseMoney(p.totalCost),
            0
          )
        ),
      },
      charts: {
        timeline,
        costBreakdown,
      },
      restockVsSales,
      catalogProducts: [...storeProducts]
        .sort((a: any, b: any) =>
          String(a.name || "").localeCompare(String(b.name || ""), "es")
        )
        .map((p: any) => ({
          _id: String(p._id),
          name: p.name || "",
          code: p.code || "",
          buyPrice: p.buyPrice || "0",
          sellPrice: p.sellPrice || "0",
          stock: Number(p.stock) || 0,
          image: p.images?.[0] || p.image || null,
        })),
    });
  } catch (error: any) {
    console.error("Error computing expenses & margins summary:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al calcular resumen" },
      { status: 500 }
    );
  }
}
