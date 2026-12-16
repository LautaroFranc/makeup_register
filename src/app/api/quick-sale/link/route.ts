import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/config/db";
import Store from "@/models/Store";
import { authMiddleware } from "../../middleware";
import { resolveUserStore } from "@/lib/expensesHelpers";

connectDB();

function generateQuickSaleToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

/**
 * GET /api/quick-sale/link
 * Devuelve el código único de venta rápida de la tienda (lo genera si todavía no existe).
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

    let token = store.settings?.quickSaleToken?.trim() || "";
    if (!token) {
      token = generateQuickSaleToken();
      await Store.updateOne(
        { _id: store._id, user: _id },
        { $set: { "settings.quickSaleToken": token } }
      );
    }

    return NextResponse.json({
      success: true,
      token,
      storeId: String(store._id),
      storeName: store.storeName || store.name,
      storeSlug: store.slug,
    });
  } catch (error: any) {
    console.error("Error getting quick sale link:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al obtener el link" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/quick-sale/link
 * Regenera el código secreto (invalida el link anterior compartido por WhatsApp).
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json().catch(() => ({}));
    const store = await resolveUserStore(_id, body?.storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró la tienda" },
        { status: 404 }
      );
    }

    const token = generateQuickSaleToken();
    await Store.updateOne(
      { _id: store._id, user: _id },
      { $set: { "settings.quickSaleToken": token } }
    );

    return NextResponse.json({
      success: true,
      token,
      storeId: String(store._id),
      storeName: store.storeName || store.name,
      message: "Código regenerado. El link anterior dejó de funcionar.",
    });
  } catch (error: any) {
    console.error("Error regenerating quick sale link:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al regenerar el link" },
      { status: 500 }
    );
  }
}
