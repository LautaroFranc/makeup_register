import mongoose, { Schema, Document, Model } from "mongoose";

export type ExpenseCategory =
  | "envio"
  | "comision"
  | "embalaje"
  | "publicidad"
  | "impuestos"
  | "alquiler"
  | "servicios"
  | "otro";

export type ExpenseCostType = "variable" | "fijo";

export interface IBusinessExpense extends Document {
  _id: string;
  user: mongoose.Types.ObjectId | string;
  store: mongoose.Types.ObjectId | string;
  date: Date;
  concept: string;
  category: ExpenseCategory;
  costType: ExpenseCostType;
  amount: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const BusinessExpenseSchema: Schema<IBusinessExpense> = new Schema(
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
    date: {
      type: Date,
      required: true,
      default: Date.now,
    },
    concept: {
      type: String,
      required: [true, "El concepto del gasto es requerido"],
      trim: true,
    },
    category: {
      type: String,
      enum: [
        "envio",
        "comision",
        "embalaje",
        "publicidad",
        "impuestos",
        "alquiler",
        "servicios",
        "otro",
      ],
      default: "otro",
    },
    costType: {
      type: String,
      enum: ["variable", "fijo"],
      required: true,
      default: "fijo",
    },
    amount: {
      type: String,
      required: [true, "El monto es requerido"],
      default: "0.00",
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

BusinessExpenseSchema.index({ user: 1, store: 1, date: -1 });

const BusinessExpense: Model<IBusinessExpense> =
  mongoose.models.BusinessExpense ||
  mongoose.model<IBusinessExpense>("BusinessExpense", BusinessExpenseSchema);

export default BusinessExpense;
