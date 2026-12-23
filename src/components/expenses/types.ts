export interface StoreOption {
  _id: string;
  name: string;
  slug?: string;
}

export interface CatalogProductOption {
  _id: string;
  name: string;
  code?: string;
  buyPrice: string;
  sellPrice: string;
  stock: number;
  image?: string | null;
}

export interface MerchandisePurchaseItem {
  productId?: string;
  productName: string;
  productCode?: string;
  quantity: number;
  unitCost: string;
  subtotal: string;
  pendingAction?: "restock" | "create";
  sellPrice?: string;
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

export interface MerchandisePurchaseRecord {
  _id: string;
  purchaseDate: string;
  receivedAt?: string | null;
  status?: "pendiente" | "recibido";
  supplier: string;
  items: MerchandisePurchaseItem[];
  merchandiseSubtotal: string;
  shippingCost: string;
  commissionCost: string;
  otherCosts: string;
  otherCostsDetail: string;
  totalCost: string;
  stockUpdated: boolean;
  notes: string;
  createdAt: string;
}

export interface BusinessExpenseRecord {
  _id: string;
  date: string;
  concept: string;
  category:
    | "envio"
    | "comision"
    | "embalaje"
    | "publicidad"
    | "impuestos"
    | "alquiler"
    | "servicios"
    | "otro";
  costType: "variable" | "fijo";
  amount: string;
  notes: string;
  createdAt: string;
}

export interface TimelinePoint {
  dateKey: string;
  label: string;
  ingresos: number;
  cmv: number;
  gastosMercaderia: number;
  gastosOperativos: number;
  margenBruto: number;
  margenNeto: number;
}

export interface CostBreakdownSlice {
  name: string;
  value: number;
  color: string;
}

export interface RestockVsSalesRow {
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
  avgUnitCost: number;
  lastUnitCost: number;
  lastPurchaseDate: string | null;
  avgDaysBetweenRestocks: number | null;
  unitsSold: number;
  allTimeUnitsSold: number;
  salesRevenue: number;
  grossProfit: number;
  marginPct: number;
  sellThroughPct: number | null;
}

export interface ExpensesSummaryResponse {
  success: boolean;
  store: { _id: string; name: string };
  period: {
    label: string;
    from: string | null;
    to: string;
  };
  margins: {
    revenue: number;
    unitsSold: number;
    salesCount: number;
    salesWithZeroCost: number;
    cogs: number;
    grossMargin: number;
    grossMarginPct: number;
    variableCosts: {
      purchaseShipping: number;
      purchaseCommissions: number;
      purchaseOther: number;
      operatingVariable: number;
      total: number;
    };
    contributionMargin: number;
    contributionMarginPct: number;
    fixedCosts: number;
    netMargin: number;
    netMarginPct: number;
  };
  cashflow: {
    merchandisePurchasedSubtotal: number;
    totalPurchasesSpent: number;
    purchasesCount: number;
    totalUnitsPurchased: number;
    operatingVariable: number;
    fixedCosts: number;
    totalAllExpenses: number;
    cashflowBalance: number;
    pendingPurchasesCount?: number;
    pendingPurchasesAmount?: number;
  };
  charts: {
    timeline: TimelinePoint[];
    costBreakdown: CostBreakdownSlice[];
  };
  restockVsSales: RestockVsSalesRow[];
  catalogProducts: CatalogProductOption[];
}
