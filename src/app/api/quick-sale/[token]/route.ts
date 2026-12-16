import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/config/db";
import Store from "@/models/Store";
import Product from "@/models/Product";
import SaleProduct from "@/models/SaleProduct";

connectDB();

async function findStoreByToken(token: string) {
  const clean = (token || "").trim();
  if (clean.length < 16) return null;
  return Store.findOne({
    "settings.quickSaleToken": clean,
    isActive: true,
  }).select("_id user name storeName slug theme.logoUrl theme.primaryColor");
}

function resolveSuggestedPrice(product: any): string {
  const base = parseFloat(product.sellPrice || "0") || 0;
  if (product.hasDiscount && (product.discountPercentage || 0) > 0) {
    const discounted = parseFloat(product.discountedPrice || "0");
    if (Number.isFinite(discounted) && discounted > 0) {
      return discounted.toFixed(2);
    }
    return (base * (1 - product.discountPercentage / 100)).toFixed(2);
  }
  return base.toFixed(2);
}

/**
 * GET /api/quick-sale/[token]?search=...
 * Devuelve info de la tienda y productos del catálogo para vender sin login.
 * Nunca expone buyPrice ni wholesalePrice.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const store = await findStoreByToken(token);

    if (!store) {
      return NextResponse.json(
        {
          success: false,
          error: "Link de venta inválido o desactivado. Pedí uno nuevo.",
        },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim();

    const query: Record<string, unknown> = {
      user: String(store.user),
      store: String(store._id),
    };

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      query.$or = [
        { name: regex },
        { code: regex },
        { barcode: regex },
        { brand: regex },
        { category: regex },
      ];
    }

    const rawProducts = await Product.find(query)
      .select(
        "_id name brand category code barcode stock sellPrice hasDiscount discountPercentage discountedPrice image images"
      )
      .sort({ stock: -1, name: 1 })
      .limit(200)
      .lean();

    const products = (rawProducts as any[]).map((p) => ({
      _id: String(p._id),
      name: p.name || "",
      brand: p.brand || "",
      category: p.category || "",
      code: p.code || "",
      barcode: p.barcode || "",
      stock: Number(p.stock) || 0,
      sellPrice: resolveSuggestedPrice(p),
      basePrice: (parseFloat(p.sellPrice || "0") || 0).toFixed(2),
      hasDiscount: Boolean(p.hasDiscount),
      discountPercentage: Number(p.discountPercentage) || 0,
      image: p.images?.[0] || p.image || null,
    }));

    return NextResponse.json({
      success: true,
      store: {
        name: store.storeName || store.name,
        logoUrl: store.theme?.logoUrl || "",
        primaryColor: store.theme?.primaryColor || "#2563eb",
      },
      products,
    });
  } catch (error: any) {
    console.error("Error in quick-sale GET:", error);
    return NextResponse.json(
      { success: false, error: "Error al cargar los productos." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/quick-sale/[token]
 * Registra una venta rápida con el precio indicado/modificado y descuenta stock atómicamente.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    const store = await findStoreByToken(token);

    if (!store) {
      return NextResponse.json(
        {
          success: false,
          error: "Link de venta inválido o desactivado.",
        },
        { status: 404 }
      );
    }

    const body = await req.json();
    const { productId, quantity, sellPrice } = body;

    if (!productId || !mongoose.isValidObjectId(productId)) {
      return NextResponse.json(
        { success: false, error: "Producto inválido." },
        { status: 400 }
      );
    }

    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty < 1) {
      return NextResponse.json(
        { success: false, error: "La cantidad debe ser al menos 1." },
        { status: 400 }
      );
    }

    const parsedPrice = parseFloat(String(sellPrice ?? ""));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return NextResponse.json(
        { success: false, error: "Ingresá un precio de venta válido." },
        { status: 400 }
      );
    }

    // Descontar stock de forma atómica solo si alcanza y el producto pertenece a esta tienda
    const updatedProduct = await Product.findOneAndUpdate(
      {
        _id: productId,
        user: String(store.user),
        store: String(store._id),
        stock: { $gte: qty },
      },
      { $inc: { stock: -qty } },
      { new: true }
    ).select("_id name code stock");

    if (!updatedProduct) {
      const exists = await Product.findOne({
        _id: productId,
        user: String(store.user),
        store: String(store._id),
      }).select("name stock");

      if (!exists) {
        return NextResponse.json(
          { success: false, error: "Producto no encontrado en esta tienda." },
          { status: 404 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: `Stock insuficiente para "${exists.name}". Disponible: ${exists.stock}.`,
        },
        { status: 400 }
      );
    }

    const finalPrice = parsedPrice.toFixed(2);
    const sale = await SaleProduct.create({
      idProduct: String(updatedProduct._id),
      stock: qty,
      sellPrice: finalPrice,
      user: store.user,
      isPublicSale: false,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Venta registrada correctamente.",
        sale: {
          _id: String(sale._id),
          productId: String(updatedProduct._id),
          productName: updatedProduct.name,
          quantity: qty,
          sellPrice: finalPrice,
          total: Number((parsedPrice * qty).toFixed(2)),
          stockRestante: updatedProduct.stock,
          createdAt: sale.createdAt,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error in quick-sale POST:", error);
    return NextResponse.json(
      { success: false, error: "No se pudo registrar la venta." },
      { status: 500 }
    );
  }
}
