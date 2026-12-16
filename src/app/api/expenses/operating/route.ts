import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import BusinessExpense from "@/models/BusinessExpense";
import { authMiddleware } from "../../middleware";
import {
  parseDateWindow,
  parseMoney,
  resolveUserStore,
  toMoneyString,
} from "@/lib/expensesHelpers";

connectDB();

const VALID_CATEGORIES = new Set([
  "envio",
  "comision",
  "embalaje",
  "publicidad",
  "impuestos",
  "alquiler",
  "servicios",
  "otro",
]);

const VALID_COST_TYPES = new Set(["variable", "fijo"]);

export async function GET(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get("storeId");
    const costType = searchParams.get("costType");

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró una tienda para el usuario" },
        { status: 404 }
      );
    }

    const { from, to } = parseDateWindow(searchParams);
    const query: Record<string, unknown> = {
      user: _id,
      store: store._id,
      date: from ? { $gte: from, $lte: to } : { $lte: to },
    };

    if (costType && VALID_COST_TYPES.has(costType)) {
      query.costType = costType;
    }

    const expenses = await BusinessExpense.find(query)
      .sort({ date: -1, createdAt: -1 })
      .lean();

    return NextResponse.json({
      success: true,
      expenses,
      total: expenses.length,
    });
  } catch (error: any) {
    console.error("Error fetching operating expenses:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al obtener gastos" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const store = await resolveUserStore(_id, body.storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "La tienda especificada no existe o no pertenece al usuario" },
        { status: 400 }
      );
    }

    const concept = (body.concept || "").trim();
    if (!concept) {
      return NextResponse.json(
        { success: false, error: "El concepto del gasto es requerido" },
        { status: 400 }
      );
    }

    const amountNum = parseMoney(body.amount);
    if (amountNum <= 0) {
      return NextResponse.json(
        { success: false, error: "El monto debe ser mayor a 0" },
        { status: 400 }
      );
    }

    const date = body.date ? new Date(body.date) : new Date();
    if (Number.isNaN(date.getTime())) {
      return NextResponse.json(
        { success: false, error: "Fecha inválida" },
        { status: 400 }
      );
    }

    const category = VALID_CATEGORIES.has(body.category)
      ? body.category
      : "otro";
    const costType = VALID_COST_TYPES.has(body.costType)
      ? body.costType
      : "fijo";

    const expense = await BusinessExpense.create({
      user: _id,
      store: store._id,
      date,
      concept,
      category,
      costType,
      amount: toMoneyString(amountNum),
      notes: (body.notes || "").trim(),
    });

    return NextResponse.json(
      {
        success: true,
        expense,
        message: "Gasto registrado correctamente",
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error creating operating expense:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al registrar gasto" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const storeId = searchParams.get("storeId");

    if (!id || !mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { success: false, error: "ID de gasto inválido" },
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

    const deleted = await BusinessExpense.findOneAndDelete({
      _id: id,
      user: _id,
      store: store._id,
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Gasto no encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Gasto eliminado correctamente",
    });
  } catch (error: any) {
    console.error("Error deleting operating expense:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al eliminar gasto" },
      { status: 500 }
    );
  }
}
