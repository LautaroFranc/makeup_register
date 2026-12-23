import { NextRequest, NextResponse } from "next/server";
import connectDB from "@/config/db";
import Product from "@/models/Product";
import Category from "@/models/Category";
import { authMiddleware } from "../../middleware";
import { parseMoney, resolveUserStore } from "@/lib/expensesHelpers";
import { canonicalizeProductUrl, extractDomain } from "@/lib/supplierSync";
import { rankProductsBySearch } from "@/lib/smartSearch";
import { recordSupplierPriceEntry } from "@/lib/supplierPriceHistory";

connectDB();

interface IncomingCartItem {
  name?: string;
  quantity?: number | string;
  unitCost?: number | string;
  sku?: string;
  variantId?: string;
  productUrl?: string;
  imageUrl?: string;
  description?: string;
  brand?: string;
}

/**
 * POST /api/supplier-sync/match
 * Receives items read from the supplier's cart (or a captured product page)
 * and matches them against the user's catalog by SKU, canonical URL, or smart name match.
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const { _id } = (await authCheck.json()).user;

    const body = await req.json();
    const store = await resolveUserStore(_id, body?.storeId);
    if (!store) {
      return NextResponse.json(
        { success: false, error: "Tienda no encontrada" },
        { status: 404 }
      );
    }

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (!rawItems.length) {
      return NextResponse.json(
        { success: false, error: "No llegaron productos para analizar." },
        { status: 400 }
      );
    }

    const supplierDomain = extractDomain(body?.supplierDomain);
    const supplierName = (body?.supplierName || supplierDomain || "").trim();

    const [catalogProducts, categories] = await Promise.all([
      Product.find({ user: _id, store: String(store._id) })
        .select(
          "_id name brand category code barcode stock buyPrice sellPrice lastSupplierPrice image images supplierName supplierDomain supplierProductUrl supplierSku supplierVariantId"
        )
        .lean(),
      Category.find({ user: _id, store: String(store._id), isActive: true })
        .select("_id name slug")
        .sort({ orden: 1, name: 1 })
        .lean(),
    ]);

    const bySku = new Map<string, any>();
    const byUrl = new Map<string, any>();

    for (const p of catalogProducts as any[]) {
      const skuKey = (p.supplierSku || "").trim().toLowerCase();
      if (skuKey) {
        const varKey = (p.supplierVariantId || "").trim().toLowerCase();
        bySku.set(varKey ? `${skuKey}::${varKey}` : skuKey, p);
        if (!bySku.has(skuKey)) bySku.set(skuKey, p);
      }

      const urlKey = canonicalizeProductUrl(p.supplierProductUrl);
      if (urlKey) {
        byUrl.set(urlKey, p);
      }
    }

    const matchedItems = (rawItems as IncomingCartItem[]).map((raw, idx) => {
      const cleanName = (raw?.name || "").trim();
      const quantity = Math.max(1, Math.floor(Number(raw?.quantity) || 1));
      const unitCost = parseMoney(raw?.unitCost);
      const sku = (raw?.sku || "").trim();
      const variantId = (raw?.variantId || "").trim();
      const productUrl = canonicalizeProductUrl(raw?.productUrl);
      const itemDomain = extractDomain(productUrl) || supplierDomain;

      let matchedProduct: any = null;
      let matchConfidence: "exact_sku" | "exact_url" | "fuzzy_name" | "none" = "none";
      let candidates: any[] = [];

      if (sku) {
        const compositeKey = variantId
          ? `${sku.toLowerCase()}::${variantId.toLowerCase()}`
          : sku.toLowerCase();
        matchedProduct = bySku.get(compositeKey) || bySku.get(sku.toLowerCase()) || null;
        if (matchedProduct) matchConfidence = "exact_sku";
      }

      if (!matchedProduct && productUrl) {
        matchedProduct = byUrl.get(productUrl) || null;
        if (matchedProduct) matchConfidence = "exact_url";
      }

      if (cleanName) {
        const ranked = rankProductsBySearch(catalogProducts as any[], cleanName).slice(0, 4);
        candidates = ranked.map((r) => ({
          _id: String(r.item._id),
          name: r.item.name,
          code: r.item.code || "",
          stock: r.item.stock,
          buyPrice: parseMoney(r.item.buyPrice),
          sellPrice: parseMoney(r.item.sellPrice),
          category: r.item.category || "",
          score: r.score,
        }));

        if (!matchedProduct && ranked.length > 0 && ranked[0].score >= 2.2) {
          matchedProduct = ranked[0].item;
          matchConfidence = "fuzzy_name";
        }
      }

      return {
        tempId: `item-${idx}-${Date.now()}`,
        incoming: {
          name: cleanName || `Producto ${idx + 1}`,
          quantity,
          unitCost,
          sku,
          variantId,
          productUrl,
          supplierDomain: itemDomain,
          supplierName: supplierName || itemDomain,
          imageUrl: (raw?.imageUrl || "").trim(),
          description: (raw?.description || "").trim(),
          brand: (raw?.brand || "").trim(),
        },
        status: matchedProduct ? ("matched" as const) : ("new" as const),
        matchConfidence,
        matchedProduct: matchedProduct
          ? {
              _id: String(matchedProduct._id),
              name: matchedProduct.name,
              code: matchedProduct.code || "",
              category: matchedProduct.category || "",
              brand: matchedProduct.brand || "",
              stock: Number(matchedProduct.stock) || 0,
              buyPrice: parseMoney(matchedProduct.buyPrice),
              sellPrice: parseMoney(matchedProduct.sellPrice),
              lastSupplierPrice: parseMoney(matchedProduct.lastSupplierPrice),
              image: matchedProduct.images?.[0] || matchedProduct.image || null,
            }
          : null,
        candidates,
      };
    });

    // Registrar observaciones de cambio de precio en historial (sin duplicar si no cambió)
    try {
      for (const m of matchedItems) {
        if (!m.matchedProduct || !(m.incoming.unitCost > 0)) continue;
        await recordSupplierPriceEntry({
          userId: String(_id),
          storeId: String(store._id),
          productId: m.matchedProduct._id,
          productName: m.matchedProduct.name,
          productCode: m.matchedProduct.code,
          supplierName: m.incoming.supplierName || supplierName,
          supplierDomain: m.incoming.supplierDomain || supplierDomain,
          supplierProductUrl: m.incoming.productUrl,
          supplierSku: m.incoming.sku,
          unitCost: m.incoming.unitCost,
          source: "carrito_web",
          onlyIfChanged: true,
        });
      }
    } catch (histErr) {
      console.warn("No se pudo guardar historial de precios en match:", histErr);
    }

    const categoryNames = (categories as any[]).map((c) => c.name);

    return NextResponse.json({
      success: true,
      store: { _id: String(store._id), name: store.storeName || store.name },
      categories: categoryNames,
      catalogOptions: (catalogProducts as any[])
        .map((p) => ({
          _id: String(p._id),
          name: p.name,
          code: p.code || "",
          stock: Number(p.stock) || 0,
          buyPrice: parseMoney(p.buyPrice),
          sellPrice: parseMoney(p.sellPrice),
          category: p.category || "",
          image: p.images?.[0] || p.image || "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "es")),
      items: matchedItems,
    });
  } catch (error: any) {
    console.error("Error matching supplier cart items:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al analizar el carrito" },
      { status: 500 }
    );
  }
}
