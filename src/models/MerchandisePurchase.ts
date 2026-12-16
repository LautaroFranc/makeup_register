import mongoose, { Schema, Document, Model } from "mongoose";

export interface IMerchandiseItem {
  productId?: string;
  productName: string;
  productCode?: string;
  quantity: number;
  unitCost: string;
  subtotal: string;
}

export interface IMerchandisePurchase extends Document {
  _id: string;
  user: mongoose.Types.ObjectId | string;
  store: mongoose.Types.ObjectId | string;
  purchaseDate: Date;
  supplier: string;
  items: IMerchandiseItem[];
  merchandiseSubtotal: string;
  shippingCost: string;
  commissionCost: string;
  otherCosts: string;
  otherCostsDetail: string;
  totalCost: string;
  stockUpdated: boolean;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const MerchandiseItemSchema = new Schema<IMerchandiseItem>(
  {
    productId: {
      type: String,
      trim: true,
    },
    productName: {
      type: String,
      required: [true, "El nombre del producto es requerido"],
      trim: true,
    },
    productCode: {
      type: String,
      trim: true,
      default: "",
    },
    quantity: {
      type: Number,
      required: [true, "La cantidad es requerida"],
      min: [1, "La cantidad debe ser al menos 1"],
    },
    unitCost: {
      type: String,
      required: [true, "El costo unitario es requerido"],
    },
    subtotal: {
      type: String,
      required: true,
    },
  },
  { _id: false }
);

const MerchandisePurchaseSchema: Schema<IMerchandisePurchase> = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "Users",
      required: true,
    },
    store: {
      type: Schema.Types.ObjectId,
      ref: "Store",
      required: true,
    },
    purchaseDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    supplier: {
      type: String,
      trim: true,
      default: "",
    },
    items: {
      type: [MerchandiseItemSchema],
      validate: {
        validator: (arr: IMerchandiseItem[]) => Array.isArray(arr) && arr.length > 0,
        message: "Debe incluir al menos un producto comprado",
      },
    },
    merchandiseSubtotal: {
      type: String,
      required: true,
      default: "0.00",
    },
    shippingCost: {
      type: String,
      default: "0.00",
    },
    commissionCost: {
      type: String,
      default: "0.00",
    },
    otherCosts: {
      type: String,
      default: "0.00",
    },
    otherCostsDetail: {
      type: String,
      trim: true,
      default: "",
    },
    totalCost: {
      type: String,
      required: true,
      default: "0.00",
    },
    stockUpdated: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

MerchandisePurchaseSchema.index({ user: 1, store: 1, purchaseDate: -1 });
MerchandisePurchaseSchema.index({ user: 1, store: 1, "items.productId": 1 });

const MerchandisePurchase: Model<IMerchandisePurchase> =
  mongoose.models.MerchandisePurchase ||
  mongoose.model<IMerchandisePurchase>(
    "MerchandisePurchase",
    MerchandisePurchaseSchema
  );

export default MerchandisePurchase;
