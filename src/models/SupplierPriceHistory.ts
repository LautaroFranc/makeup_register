import mongoose, { Schema, Document, Model } from "mongoose";

export type PriceHistorySource = "compra" | "carrito_web" | "manual";

export interface ISupplierPriceHistory extends Document {
  _id: string;
  user: string;
  store: string;
  productId?: string;
  productName: string;
  productCode: string;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
  supplierSku: string;
  unitCost: string;
  previousCost: string;
  changeAmount: string;
  changePercent: number;
  source: PriceHistorySource;
  purchaseId?: string;
  notes: string;
  recordedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SupplierPriceHistorySchema: Schema<ISupplierPriceHistory> = new Schema(
  {
    user: {
      type: String,
      required: true,
    },
    store: {
      type: String,
      required: true,
    },
    productId: {
      type: String,
      trim: true,
      default: "",
    },
    productName: {
      type: String,
      required: true,
      trim: true,
    },
    productCode: {
      type: String,
      trim: true,
      default: "",
    },
    supplierName: {
      type: String,
      trim: true,
      default: "",
    },
    supplierDomain: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    supplierProductUrl: {
      type: String,
      trim: true,
      default: "",
    },
    supplierSku: {
      type: String,
      trim: true,
      default: "",
    },
    unitCost: {
      type: String,
      required: true,
    },
    previousCost: {
      type: String,
      default: "",
    },
    changeAmount: {
      type: String,
      default: "0.00",
    },
    changePercent: {
      type: Number,
      default: 0,
    },
    source: {
      type: String,
      enum: ["compra", "carrito_web", "manual"],
      default: "compra",
    },
    purchaseId: {
      type: String,
      trim: true,
      default: "",
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
    recordedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { timestamps: true }
);

SupplierPriceHistorySchema.index({
  user: 1,
  store: 1,
  productId: 1,
  recordedAt: -1,
});
SupplierPriceHistorySchema.index({ user: 1, store: 1, recordedAt: -1 });
SupplierPriceHistorySchema.index({
  user: 1,
  store: 1,
  purchaseId: 1,
  productId: 1,
});

const SupplierPriceHistory: Model<ISupplierPriceHistory> =
  mongoose.models.SupplierPriceHistory ||
  mongoose.model<ISupplierPriceHistory>(
    "SupplierPriceHistory",
    SupplierPriceHistorySchema
  );

export default SupplierPriceHistory;
