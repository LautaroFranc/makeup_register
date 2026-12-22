import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import Category from "@/models/Category";
import Product from "@/models/Product";
import { authMiddleware } from "../../middleware";
import { resolveUserStore } from "@/lib/expensesHelpers";
import {
  canonicalizeProductUrl,
  computeRestockSuggestions,
  extractDomain,
} from "@/lib/supplierSync";

connectDB();

/**
 * GET /api/supplier-sync/restock-suggestions
 * Calculates restock priority and suggested quantities for the store,
 * along with supplier links/SKUs for auto-adding to supplier carts.
 */
export async function GET(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const { searchParams } = new URL(req.url);
    const storeId = searchParams.get("storeId");
    const lookbackDays = parseInt(searchParams.get("lookbackDays") || "30", 10);
    const targetDays = parseInt(searchParams.get("targetDays") || "30", 10);
    const threshold = parseInt(searchParams.get("threshold") || "5", 10);
    const domain = searchParams.get("domain") || "";
    const onlyNeedsRestock = searchParams.get("onlyLow") === "true";

    const store = await resolveUserStore(_id, storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "No se encontró una tienda para el usuario" },
        { status: 404 }
      );
    }

    const [allSuggestions, categories] = await Promise.all([
      computeRestockSuggestions({
        userId: _id,
        storeId: String(store._id),
        lookbackDays: Number.isFinite(lookbackDays) ? lookbackDays : 30,
        targetCoverageDays: Number.isFinite(targetDays) ? targetDays : 30,
        lowStockThreshold: Number.isFinite(threshold) ? threshold : 5,
        domainFilter: domain,
      }),
      Category.find({ user: _id, store: String(store._id), isActive: true })
        .select("_id name slug")
        .sort({ orden: 1, name: 1 })
        .lean(),
    ]);

    const suggestions = onlyNeedsRestock
      ? allSuggestions.filter((s) => s.needsRestock)
      : allSuggestions;

    const needsRestockCount = allSuggestions.filter((s) => s.needsRestock).length;
    const estimatedTotalCost = suggestions.reduce(
      (sum, item) => sum + (item.needsRestock ? item.estimatedLineCost : 0),
      0
    );

    return NextResponse.json({
      success: true,
      store: { _id: String(store._id), name: store.storeName || store.name },
      summary: {
        totalCatalog: allSuggestions.length,
        needsRestockCount,
        linkedWithSupplier: allSuggestions.filter(
          (s) => Boolean(s.supplierProductUrl || s.supplierSku)
        ).length,
        estimatedTotalCost: Number(estimatedTotalCost.toFixed(2)),
      },
      categories: (categories as any[]).map((c) => ({
        _id: String(c._id),
        name: c.name,
        slug: c.slug,
      })),
      suggestions,
    });
  } catch (error: any) {
    console.error("Error computing restock suggestions:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Error al calcular sugerencias de reposición",
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/supplier-sync/restock-suggestions
 * Saves or updates supplier mapping (URL, SKU, variantId, supplier name) on a product.
 */
export async function PATCH(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const {
      storeId,
      productId,
      supplierName,
      supplierProductUrl,
      supplierSku,
      supplierVariantId,
    } = body;

    if (!productId || !mongoose.isValidObjectId(productId)) {
      return NextResponse.json(
        { success: false, error: "ID de producto inválido" },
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

    const cleanUrl = canonicalizeProductUrl(supplierProductUrl);
    const cleanDomain =
      extractDomain(cleanUrl) || extractDomain(body.supplierDomain);

    const updated = await Product.findOneAndUpdate(
      { _id: productId, user: _id, store: String(store._id) },
      {
        $set: {
          supplierName: (supplierName || cleanDomain || "").trim(),
          supplierDomain: cleanDomain,
          supplierProductUrl: cleanUrl,
          supplierSku: (supplierSku || "").trim(),
          supplierVariantId: (supplierVariantId || "").trim(),
        },
      },
      { new: true }
    ).select(
      "_id name supplierName supplierDomain supplierProductUrl supplierSku supplierVariantId"
    );

    if (!updated) {
      return NextResponse.json(
        { success: false, error: "Producto no encontrado en esta tienda" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      product: updated,
      message: "Vínculo con proveedor guardado.",
    });
  } catch (error: any) {
    console.error("Error updating supplier mapping:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al guardar vínculo" },
      { status: 500 }
    );
  }
}
