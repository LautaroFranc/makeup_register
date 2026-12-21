import { NextRequest, NextResponse } from "next/server";
import Product from "@/models/Product"; // Asegúrate de que esta ruta sea correcta
import connectDB from "@/config/db"; // Ruta de conexión a la base de datos
import cloudinary from "@/config/cloudinary";
import { authMiddleware } from "../middleware";
import Store from "@/models/Store";
import GlobalDiscount from "@/models/GlobalDiscount";
import Users from "@/models/Users";
import Category from "@/models/Category";
import Combo from "@/models/Combo";
import slugify from "slugify";
import { generateArgentineBarcode } from "@/lib/barcodeUtils";
import {
  getAppliedSearchTerms,
  rankCategoriesBySearch,
  rankProductsBySearch,
} from "@/lib/smartSearch";

// Conectar a la base de datos antes de manejar cualquier solicitud
connectDB();

function escapeRegex(text: string) {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

function createAccentInsensitiveRegex(value: string) {
  const normalized = value.trim();
  let pattern = "";
  for (const char of normalized) {
    const lower = char.toLowerCase();
    if (lower === "a" || lower === "á") pattern += "[aáAÁ]";
    else if (lower === "e" || lower === "é") pattern += "[eéEÉ]";
    else if (lower === "i" || lower === "í") pattern += "[iíIÍ]";
    else if (lower === "o" || lower === "ó") pattern += "[oóOÓ]";
    else if (lower === "u" || lower === "ú" || lower === "ü") pattern += "[uúüUÚÜ]";
    else if (lower === "n" || lower === "ñ") pattern += "[nñNÑ]";
    else if (lower === "-" || lower === "_" || lower === " ") pattern += "[-_ ]+";
    else pattern += escapeRegex(char);
  }
  return new RegExp(`^${pattern}$`, "i");
}

const PUBLIC_PRODUCT_SELECT =
  "name description brand brandSlug image images attributes sections sellPrice wholesalePrice category barcode stock published hasDiscount discountPercentage discountedPrice discountStartDate discountEndDate views createdAt";

function applyGlobalDiscountToProduct(product: any, globalDiscount: any) {
  const productObj =
    typeof product.toObject === "function" ? product.toObject() : { ...product };

  if (productObj.hasDiscount && productObj.discountPercentage > 0) {
    return productObj;
  }

  if (globalDiscount) {
    const now = new Date();
    const isWithinDateRange =
      !globalDiscount.endDate || new Date(globalDiscount.endDate) >= now;

    if (isWithinDateRange) {
      const excludedProducts = (globalDiscount.excludedProducts || []).map(String);
      const excludedCategories = (globalDiscount.excludedCategories || []).map(String);
      const isExcluded =
        excludedProducts.includes(String(productObj._id)) ||
        excludedCategories.includes(String(productObj.category));

      if (!isExcluded) {
        const sellPrice = parseFloat(productObj.sellPrice);
        const discountedPrice =
          sellPrice * (1 - globalDiscount.discountPercentage / 100);

        return {
          ...productObj,
          hasDiscount: true,
          discountPercentage: globalDiscount.discountPercentage,
          discountedPrice: discountedPrice.toFixed(2),
          discountStartDate: globalDiscount.startDate,
          discountEndDate: globalDiscount.endDate,
          isGlobalDiscount: true,
        };
      }
    }
  }

  return productObj;
}

function mapComboToPublicItem(c: any) {
  return {
    _id: c._id.toString(),
    name: c.name,
    description: c.description || "",
    brand: "",
    image: c.image || (c.images && c.images.length > 0 ? c.images[0] : ""),
    images: c.images || [],
    sellPrice: c.comboPrice.toString(),
    wholesalePrice: c.comboPrice.toString(),
    category: "Combos",
    barcode: "COMBO",
    stock: 999,
    published: true,
    hasDiscount: c.savings > 0,
    discountPercentage:
      c.totalNormalPrice > 0
        ? Math.round((c.savings / c.totalNormalPrice) * 100)
        : 0,
    discountedPrice: c.comboPrice.toString(),
    isCombo: true,
  };
}

async function generateUniqueProductCode(prefix = "P") {
  const lastProduct = await Product.findOne().sort({ createdAt: -1 });
  const lastCode = lastProduct?.code || `${prefix}99`;
  const lastNumber = parseInt(lastCode.replace(prefix, "")) || 99;
  return `${prefix}${lastNumber + 1}`;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const slug = searchParams.get("slug");
    const page = parseInt(searchParams.get("page") || "1");
    const limit = Math.min(parseInt(searchParams.get("limit") || "10"), 50); // Máximo 50 productos
    const skip = (page - 1) * limit;

    // Filtros
    const category = searchParams.get("category");
    const brand = searchParams.get("brand");
    const published = searchParams.get("published");
    const stockFilter = searchParams.get("stock"); // "in-stock", "low-stock", "out-of-stock"
    const search = searchParams.get("search");
    const minPrice = searchParams.get("minPrice");
    const maxPrice = searchParams.get("maxPrice");
    const preocupacion = searchParams.get("preocupacion") || searchParams.get("concern");
    const attribute = searchParams.get("attribute");
    const attributeValue = searchParams.get("attributeValue") || searchParams.get("value");

    if (!slug) {
      return NextResponse.json(
        { success: false, error: "El slug del usuario es requerido" },
        { status: 400 }
      );
    }

    let user = await Users.findOne({ slug });
    let scopedStoreId: string | null = null;

    if (!user) {
      const storeBySlug = await Store.findOne({ slug, isActive: true });
      if (storeBySlug) {
        user = await Users.findById(storeBySlug.user);
        scopedStoreId = String(storeBySlug._id);
      }
    }

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuario o tienda no encontrada con ese slug" },
        { status: 404 }
      );
    }

    // Construir filtros base (sin el texto libre de búsqueda)
    const baseFilterQuery: any = {
      user: user._id,
      published: true, // Solo productos publicados para endpoint público
    };
    if (scopedStoreId) {
      baseFilterQuery.store = scopedStoreId;
    }

    // Filtro de categoría
    if (category && category !== "all") {
      const targetSlug = slugify(category, { lower: true, strict: true });
      const activeCategories = await Category.find({
        user: user._id,
        isActive: true,
      });
      const matchedCategory = activeCategories.find(
        (c) => slugify(String(c.name), { lower: true, strict: true }) === targetSlug
      );

      if (matchedCategory) {
        baseFilterQuery.category = matchedCategory.name;
      } else {
        baseFilterQuery.category = category; // fallback al string original
      }
    }

    // Filtro de marca: se compara contra brandSlug, por eso se normaliza la
    // entrada. Así "Maybelline", "maybelline" y "MAYBELLINE" matchean igual.
    if (brand && brand !== "all") {
      const targetBrandSlug = slugify(brand, { lower: true, strict: true });
      if (targetBrandSlug) {
        baseFilterQuery.brandSlug = targetBrandSlug;
      }
    }

    // Filtro de preocupación / necesidad (cabello dañado, con frizz, etc.)
    if (preocupacion && preocupacion !== "all") {
      baseFilterQuery["attributes.preocupacion"] = {
        $regex: createAccentInsensitiveRegex(preocupacion),
      };
    }

    // Filtro genérico por clave y valor de atributo (ej: attribute=aroma&value=lavanda)
    if (attribute && attributeValue && attributeValue !== "all") {
      baseFilterQuery[`attributes.${attribute.trim()}`] = {
        $regex: createAccentInsensitiveRegex(attributeValue),
      };
    }

    // Filtro dinámico por parámetros prefijados con attr_ (ej: ?attr_preocupacion=cabello-rizado)
    searchParams.forEach((val, key) => {
      if (key.startsWith("attr_") && val && val !== "all") {
        const attrName = key.replace("attr_", "").trim();
        if (attrName) {
          baseFilterQuery[`attributes.${attrName}`] = {
            $regex: createAccentInsensitiveRegex(val),
          };
        }
      }
    });

    // Filtro de stock
    if (stockFilter) {
      switch (stockFilter) {
        case "in-stock":
          baseFilterQuery.stock = { $gt: 0 };
          break;
        case "low-stock":
          baseFilterQuery.stock = { $gt: 0, $lte: 5 };
          break;
        case "out-of-stock":
          baseFilterQuery.stock = 0;
          break;
      }
    }

    // Filtro por rango de precios (sellPrice es string)
    const priceFilters: any[] = [];
    if (minPrice) {
      priceFilters.push({
        $expr: { $gte: [{ $toDouble: "$sellPrice" }, parseFloat(minPrice)] },
      });
    }
    if (maxPrice) {
      priceFilters.push({
        $expr: { $lte: [{ $toDouble: "$sellPrice" }, parseFloat(maxPrice)] },
      });
    }
    if (priceFilters.length) {
      baseFilterQuery.$and = [...(baseFilterQuery.$and || []), ...priceFilters];
    }

    const query: any = { ...baseFilterQuery };
    const trimmedSearch = (search || "").trim();

    // Filtro de búsqueda exacta (tolerante a caracteres especiales)
    if (trimmedSearch) {
      const safeRegex = new RegExp(escapeRegex(trimmedSearch), "i");
      query.$or = [
        { name: safeRegex },
        { description: safeRegex },
        { category: safeRegex },
        { brand: safeRegex },
        { "attributes.preocupacion": safeRegex },
      ];
    }

    const isCombosCategory =
      category?.toLowerCase() === "combos" || category?.toLowerCase() === "combo";

    // Obtener la tienda activa del usuario para aplicar descuento global
    const store = scopedStoreId
      ? await Store.findById(scopedStoreId)
      : await Store.findOne({ user: user._id, isActive: true });

    // Obtener el descuento global activo si existe
    let globalDiscount = null;
    if (store) {
      globalDiscount = await GlobalDiscount.findOne({
        user: user._id,
        store: store._id,
        isActive: true,
      });
    }

    // Obtener productos exactos con filtros y paginación
    let products: any[] = [];
    if (!isCombosCategory) {
      products = await Product.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select(PUBLIC_PRODUCT_SELECT);
    }

    let productsWithDiscount = products.map((product) =>
      applyGlobalDiscountToProduct(product, globalDiscount)
    );

    // --- INTEGRACIÓN DE COMBOS ---
    let totalProducts = 0;
    if (!isCombosCategory) {
      totalProducts = await Product.countDocuments(query);
    }

    const now = new Date();
    const baseComboQuery: any = {
      user: user._id,
      published: true,
      isActive: true,
      $and: [
        {
          $or: [
            { startDate: { $exists: false } },
            { startDate: null },
            { startDate: { $lte: now } },
          ],
        },
        {
          $or: [
            { endDate: { $exists: false } },
            { endDate: null },
            { endDate: { $gte: now } },
          ],
        },
      ],
    };

    if (isCombosCategory || trimmedSearch) {
      const comboQuery: any = {
        ...baseComboQuery,
        $and: [...baseComboQuery.$and],
      };

      if (trimmedSearch) {
        const safeRegex = new RegExp(escapeRegex(trimmedSearch), "i");
        comboQuery.$and.push({
          $or: [{ name: safeRegex }, { description: safeRegex }],
        });
      }

      const comboQueryBuilder = Combo.find(comboQuery).sort({ createdAt: -1 });

      if (isCombosCategory) {
        comboQueryBuilder.skip(skip).limit(limit);
        totalProducts = await Combo.countDocuments(comboQuery);
      } else if (page === 1) {
        comboQueryBuilder.limit(limit);
      } else {
        comboQueryBuilder.limit(0);
      }

      const combosList = await comboQueryBuilder.exec();
      const mappedCombos = combosList.map(mapComboToPublicItem);

      productsWithDiscount.unshift(...mappedCombos);

      if (!isCombosCategory && page === 1) {
        totalProducts += mappedCombos.length;
      }
    }

    // --- BÚSQUEDA INTELIGENTE (SIMILARES + CATEGORÍA + PRODUCTOS DE INTERÉS) ---
    let searchInsights: {
      query: string;
      matchType: "exact" | "similar" | "category" | "popular_fallback";
      exactCount: number;
      similarCount: number;
      matchedCategories: any[];
      relatedProducts: any[];
      appliedTerms: string[];
    } | null = null;

    if (trimmedSearch && !isCombosCategory) {
      const exactCount = totalProducts;
      const appliedTerms = getAppliedSearchTerms(trimmedSearch);

      const activeCategories = await Category.find({
        user: user._id,
        isActive: true,
      })
        .select("name slug description color icon productCount orden")
        .sort({ orden: 1, name: 1 })
        .lean();

      const rankedCategories = rankCategoriesBySearch(
        activeCategories as any[],
        trimmedSearch
      );
      const matchedCategories = rankedCategories.slice(0, 5).map(({ category: cat, score }) => ({
        _id: String((cat as any)._id),
        name: cat.name,
        slug: cat.slug || slugify(String(cat.name), { lower: true, strict: true }),
        description: cat.description || "",
        color: cat.color || "#3B82F6",
        icon: cat.icon || "📦",
        productCount: (cat as any).productCount || 0,
        relevanceScore: score,
      }));

      // Si ya hubo coincidencias exactas, igualmente sugerimos categorías y productos de interés
      if (exactCount > 0) {
        const shownIds = productsWithDiscount.map((p: any) => String(p._id));
        const exactCategoryNames = Array.from(
          new Set([
            ...matchedCategories.map((c) => c.name),
            ...productsWithDiscount
              .map((p: any) => p.category)
              .filter((c: string) => c && c !== "Combos"),
          ])
        );

        let relatedRaw: any[] = [];
        if (exactCategoryNames.length > 0) {
          relatedRaw = await Product.find({
            ...baseFilterQuery,
            _id: { $nin: shownIds },
            category: { $in: exactCategoryNames },
            stock: { $gt: 0 },
          })
            .sort({ hasDiscount: -1, views: -1, createdAt: -1 })
            .limit(8)
            .select(PUBLIC_PRODUCT_SELECT);
        }

        searchInsights = {
          query: trimmedSearch,
          matchType: "exact",
          exactCount,
          similarCount: 0,
          matchedCategories,
          relatedProducts: relatedRaw.map((p) =>
            applyGlobalDiscountToProduct(p, globalDiscount)
          ),
          appliedTerms,
        };
      } else {
        // Sin match exacto: buscamos productos similares (sinónimos, fonética, typos, tokens)
        const [candidateProducts, candidateCombos] = await Promise.all([
          Product.find(baseFilterQuery)
            .select(PUBLIC_PRODUCT_SELECT)
            .lean(),
          Combo.find(baseComboQuery).lean(),
        ]);

        const formattedCandidates = [
          ...(candidateProducts as any[]).map((p) =>
            applyGlobalDiscountToProduct(p, globalDiscount)
          ),
          ...(candidateCombos as any[]).map(mapComboToPublicItem),
        ];

        const scored = rankProductsBySearch(formattedCandidates, trimmedSearch);
        const strongSimilar = scored
          .filter((s) => s.matchedInPrimaryFields)
          .map((s) => ({
            ...s.item,
            searchMatchType: "similar",
            searchScore: s.score,
          }));
        const categoryOnlySimilar = scored
          .filter((s) => !s.matchedInPrimaryFields)
          .map((s) => ({
            ...s.item,
            searchMatchType: "category",
            searchScore: s.score,
          }));

        if (strongSimilar.length > 0) {
          totalProducts = strongSimilar.length;
          productsWithDiscount = strongSimilar.slice(skip, skip + limit);

          // Categorías inferidas de las categorías detectadas + de los productos similares encontrados
          const categoryNamesForRelated = Array.from(
            new Set([
              ...matchedCategories.map((c) => c.name),
              ...strongSimilar
                .slice(0, 5)
                .map((p: any) => p.category)
                .filter((c: string) => c && c !== "Combos"),
            ])
          );

          const finalMatchedCategories =
            matchedCategories.length > 0
              ? matchedCategories
              : (activeCategories as any[])
                  .filter((c) => categoryNamesForRelated.includes(c.name))
                  .slice(0, 5)
                  .map((c) => ({
                    _id: String(c._id),
                    name: c.name,
                    slug: c.slug || slugify(String(c.name), { lower: true, strict: true }),
                    description: c.description || "",
                    color: c.color || "#3B82F6",
                    icon: c.icon || "📦",
                    productCount: c.productCount || 0,
                  }));

          const shownIds = new Set(
            productsWithDiscount.map((p: any) => String(p._id))
          );

          const relatedProducts = formattedCandidates
            .filter(
              (p: any) =>
                !shownIds.has(String(p._id)) &&
                categoryNamesForRelated.includes(p.category)
            )
            .sort((a: any, b: any) => (b.stock || 0) - (a.stock || 0) || (b.views || 0) - (a.views || 0))
            .slice(0, 8);

          searchInsights = {
            query: trimmedSearch,
            matchType: "similar",
            exactCount: 0,
            similarCount: strongSimilar.length,
            matchedCategories: finalMatchedCategories,
            relatedProducts,
            appliedTerms,
          };
        } else if (matchedCategories.length > 0 || categoryOnlySimilar.length > 0) {
          // Sin productos similares directos, pero sí matcheó una categoría (ej: "Uñas")
          const matchedCatNames = Array.from(
            new Set([
              ...matchedCategories.map((c) => c.name),
              ...categoryOnlySimilar
                .map((p: any) => p.category)
                .filter((c: string) => c && c !== "Combos"),
            ])
          );

          const categoryFallbackProducts = formattedCandidates
            .filter((p: any) => matchedCatNames.includes(p.category))
            .sort(
              (a: any, b: any) =>
                (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0) ||
                (b.hasDiscount ? 1 : 0) - (a.hasDiscount ? 1 : 0) ||
                (b.views || 0) - (a.views || 0)
            )
            .map((p: any) => ({
              ...p,
              searchMatchType: "category",
            }));

          const finalMatchedCategories =
            matchedCategories.length > 0
              ? matchedCategories
              : (activeCategories as any[])
                  .filter((c) => matchedCatNames.includes(c.name))
                  .slice(0, 5)
                  .map((c) => ({
                    _id: String(c._id),
                    name: c.name,
                    slug: c.slug || slugify(String(c.name), { lower: true, strict: true }),
                    description: c.description || "",
                    color: c.color || "#3B82F6",
                    icon: c.icon || "📦",
                    productCount: c.productCount || 0,
                  }));

          totalProducts = categoryFallbackProducts.length;
          productsWithDiscount = categoryFallbackProducts.slice(skip, skip + limit);

          searchInsights = {
            query: trimmedSearch,
            matchType: "category",
            exactCount: 0,
            similarCount: 0,
            matchedCategories: finalMatchedCategories,
            relatedProducts: categoryFallbackProducts.slice(0, 8),
            appliedTerms,
          };
        } else {
          // Ni similares ni categoría: ofrecemos productos populares/destacados como interés
          const popularFallback = formattedCandidates
            .filter((p: any) => (p.stock || 0) > 0)
            .sort(
              (a: any, b: any) =>
                (b.hasDiscount ? 1 : 0) - (a.hasDiscount ? 1 : 0) ||
                (b.views || 0) - (a.views || 0)
            )
            .slice(0, 8);

          searchInsights = {
            query: trimmedSearch,
            matchType: "popular_fallback",
            exactCount: 0,
            similarCount: 0,
            matchedCategories: [],
            relatedProducts: popularFallback,
            appliedTerms,
          };
        }
      }
    }

    const totalPages = Math.ceil(totalProducts / limit);

    // Obtener categorías disponibles para este usuario (para filtros)
    const availableCategories = await Product.distinct("category", {
      user: user._id,
      published: true,
    });

    // Marcas existentes, sin las vacías (los productos sin marca no deben
    // aparecer como opción de filtro)
    const availableBrands = (
      await Product.distinct("brand", {
        user: user._id,
        published: true,
      })
    ).filter((b) => b && String(b).trim() !== "");

    // Atributos dinámicos disponibles (preocupación, aromas, etc.) de productos publicados
    const productsWithAttributes = await Product.find({
      user: user._id,
      published: true,
      attributes: { $exists: true, $ne: null },
    })
      .select("attributes")
      .lean();

    const availableAttributes: Record<string, string[]> = {};
    for (const p of productsWithAttributes) {
      if (p.attributes && typeof p.attributes === "object") {
        for (const [key, rawValues] of Object.entries(
          p.attributes as Record<string, any>
        )) {
          if (!Array.isArray(rawValues)) continue;
          if (!availableAttributes[key]) {
            availableAttributes[key] = [];
          }
          for (const item of rawValues) {
            let val = "";
            if (typeof item === "string") {
              try {
                const parsed = JSON.parse(item);
                if (parsed && typeof parsed.name === "string") {
                  val = parsed.name.trim();
                } else {
                  val = item.trim();
                }
              } catch {
                val = item.trim();
              }
            }
            if (val && !availableAttributes[key].includes(val)) {
              availableAttributes[key].push(val);
            }
          }
        }
      }
    }

    // Ordenar los valores de cada atributo
    for (const key of Object.keys(availableAttributes)) {
      availableAttributes[key].sort((a, b) => a.localeCompare(b, "es"));
    }

    return NextResponse.json({
      success: true,
      products: productsWithDiscount,
      ...(searchInsights ? { searchInsights } : {}),
      pagination: {
        currentPage: page,
        totalPages,
        totalProducts,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
        limit,
      },
      filters: {
        availableCategories,
        availableBrands,
        availableAttributes,
        appliedFilters: {
          category,
          brand,
          preocupacion,
          attribute,
          attributeValue,
          published,
          stock: stockFilter,
          search,
          minPrice,
          maxPrice,
        },
      },
    });
  } catch (error: any) {
    console.error("Error al obtener productos:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Error al obtener los productos. Por favor intenta nuevamente.",
        details: error.message
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    const userId = (await authCheck.json()).user._id; // Extraer usuario autenticado
    const formData = await req.formData();
    const productData: any = {};

    formData.forEach((value, key) => {
      productData[key] = value;
    });

    const imageFile = formData.get("image") as Blob | null;
    let uploadedImage: any = null;

    if (imageFile) {
      if (imageFile.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: "El tamaño de la imagen excede los 5 MB" },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await imageFile.arrayBuffer());
      uploadedImage = await cloudinary.uploader.upload(
        `data:${imageFile.type};base64,${buffer.toString("base64")}`,
        { folder: "products", resource_type: "auto" }
      );
    }

    // Procesar múltiples imágenes
    const multipleImages = formData.getAll("images") as Blob[];
    const uploadedMultipleImages: string[] = [];

    for (const imgFile of multipleImages) {
      if (imgFile && imgFile.size > 0) {
        if (imgFile.size > 5 * 1024 * 1024) {
          return NextResponse.json(
            { success: false, error: "Una o más imágenes exceden el tamaño máximo de 5 MB" },
            { status: 400 }
          );
        }

        const buffer = Buffer.from(await imgFile.arrayBuffer());
        const uploadedImg = await cloudinary.uploader.upload(
          `data:${imgFile.type};base64,${buffer.toString("base64")}`,
          { folder: "products", resource_type: "auto" }
        );
        uploadedMultipleImages.push(uploadedImg.secure_url);
      }
    }

    // Procesar atributos dinámicos
    const attributes = JSON.parse(productData.attributes || "{}");

    // Procesar campos de descuento
    const hasDiscount = productData.hasDiscount === "true" || productData.hasDiscount === true;
    const discountPercentage = parseFloat(productData.discountPercentage || "0");
    const sellPrice = parseFloat(productData.sellPrice || "0");
    const wholesalePrice = productData.wholesalePrice || "0";

    // Calcular precio con descuento
    let discountedPrice = sellPrice;
    if (hasDiscount && discountPercentage > 0) {
      discountedPrice = sellPrice * (1 - discountPercentage / 100);
    }

    const newProductCode = await generateUniqueProductCode();
    const barcode = generateArgentineBarcode("EAN13");

    // Resolver tienda destino
    let targetStoreId = (productData.storeId || productData.store) as
      | string
      | undefined;

    if (targetStoreId) {
      // Validar que la tienda pertenezca al usuario
      const store = await Store.findOne({ _id: targetStoreId, user: userId });
      if (!store) {
        return NextResponse.json(
          {
            success: false,
            error: "La tienda especificada no existe o no pertenece al usuario",
          },
          { status: 400 }
        );
      }
    } else {
      // Tomar la primera tienda activa del usuario
      const store = await Store.findOne({ user: userId, isActive: true });
      if (!store) {
        return NextResponse.json(
          {
            success: false,
            error: "No se encontró una tienda activa para el usuario",
          },
          { status: 400 }
        );
      }
      targetStoreId = store._id.toString();
    }

    // Procesar secciones dinámicas (acordeones)
    let parsedSections: any[] = [];
    if (productData.sections) {
      try {
        parsedSections = typeof productData.sections === "string"
          ? JSON.parse(productData.sections)
          : productData.sections;
      } catch (e) {
        parsedSections = [];
      }
    }

    const newProduct = await Product.create({
      ...productData,
      image: uploadedImage?.secure_url || null,
      images: uploadedMultipleImages,
      attributes: attributes,
      sections: Array.isArray(parsedSections) ? parsedSections : [],
      code: newProductCode,
      barcode: barcode,
      user: userId,
      store: targetStoreId,
      stock: productData.stock ? parseInt(productData.stock as string) : 0,
      wholesalePrice: wholesalePrice,
      hasDiscount: hasDiscount,
      discountPercentage: discountPercentage,
      discountedPrice: discountedPrice.toFixed(2),
      discountStartDate: productData.discountStartDate || null,
      discountEndDate: productData.discountEndDate || null,
    });

    return NextResponse.json(
      {
        success: true,
        data: newProduct,
        message: "Producto creado exitosamente"
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Error al crear producto:", error);

    // Manejar errores de validación de Mongoose
    if (error.name === "ValidationError") {
      const validationErrors = Object.values(error.errors).map((err: any) => err.message);
      return NextResponse.json(
        {
          success: false,
          error: "Error de validación: " + validationErrors.join(", ")
        },
        { status: 400 }
      );
    }

    // Manejar error de clave duplicada
    if (error.code === 11000) {
      return NextResponse.json(
        {
          success: false,
          error: "Ya existe un producto con ese código de barras o código único"
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Error al crear el producto. Por favor intenta nuevamente.",
        details: error.message
      },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;

    const userId = (await authCheck.json()).user._id;
    console.log(userId);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "El ID del producto es requerido" },
        { status: 400 }
      );
    }

    const deletedProduct = await Product.findOneAndDelete({
      _id: id,
      user: userId,
    });

    if (!deletedProduct) {
      return NextResponse.json(
        { success: false, error: "Producto no encontrado o no autorizado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: deletedProduct,
      message: "Producto eliminado exitosamente"
    });
  } catch (error: any) {
    console.error("Error al eliminar producto:", error);

    // Manejar error de ID inválido
    if (error.name === "CastError") {
      return NextResponse.json(
        {
          success: false,
          error: "ID de producto inválido"
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Error al eliminar el producto. Por favor intenta nuevamente.",
        details: error.message
      },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;

    const userId = (await authCheck.json()).user._id;
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "El ID del producto es requerido" },
        { status: 400 }
      );
    }

    // Procesar FormData
    const formData = await req.formData();
    const productData: any = {};
    formData.forEach((value, key) => {
      productData[key] = value;
    });

    // Procesar imagen principal si la hay
    const mainImageFile = formData.get("image") as Blob;
    let uploadedMainImageUrl: string | null = null;

    if (mainImageFile && mainImageFile.size > 0) {
      if (mainImageFile.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: "La imagen principal excede el tamaño máximo de 5 MB" },
          { status: 400 }
        );
      }
      const buffer = Buffer.from(await mainImageFile.arrayBuffer());
      const uploadedImg = await cloudinary.uploader.upload(
        `data:${mainImageFile.type};base64,${buffer.toString("base64")}`,
        { folder: "products", resource_type: "auto" }
      );
      uploadedMainImageUrl = uploadedImg.secure_url;
    }

    // Procesar nuevas imágenes si las hay
    const newImages = formData.getAll("images") as Blob[];
    const uploadedNewImageUrls: string[] = [];

    for (const imgFile of newImages) {
      if (imgFile && imgFile.size > 0) {
        if (imgFile.size > 5 * 1024 * 1024) {
          return NextResponse.json(
            { success: false, error: "Una o más imágenes nuevas exceden el tamaño máximo de 5 MB" },
            { status: 400 }
          );
        }
        const buffer = Buffer.from(await imgFile.arrayBuffer());
        const uploadedImg = await cloudinary.uploader.upload(
          `data:${imgFile.type};base64,${buffer.toString("base64")}`,
          { folder: "products", resource_type: "auto" }
        );
        uploadedNewImageUrls.push(uploadedImg.secure_url);
      }
    }

    // Obtener el producto actual para manejar las imágenes correctamente
    const currentProduct = await Product.findById(id);
    if (!currentProduct) {
      return NextResponse.json(
        { success: false, error: "Producto no encontrado" },
        { status: 404 }
      );
    }

    // Manejar imágenes: remover las eliminadas y agregar las nuevas
    let updatedImages = [...(currentProduct.images || [])];

    // Remover imágenes eliminadas
    const removedImages = JSON.parse(productData.removedImages || "[]");
    if (removedImages.length > 0) {
      updatedImages = updatedImages.filter(
        (img) => !removedImages.includes(img)
      );
    }

    // Agregar nuevas imágenes
    if (uploadedNewImageUrls.length > 0) {
      updatedImages = [...updatedImages, ...uploadedNewImageUrls];
    }

    // Procesar campos de descuento
    const hasDiscount = productData.hasDiscount === "true" || productData.hasDiscount === true;
    const discountPercentage = parseFloat(productData.discountPercentage || "0");
    const sellPriceValue = parseFloat(productData.sellPrice || "0");
    const wholesalePrice = productData.wholesalePrice || "0";

    // Calcular precio con descuento
    let discountedPrice = sellPriceValue;
    if (hasDiscount && discountPercentage > 0) {
      discountedPrice = sellPriceValue * (1 - discountPercentage / 100);
    }

    // Preparar los campos a actualizar
    // OJO: findOneAndUpdate NO dispara el pre("save") del modelo, así que
    // brandSlug hay que calcularlo acá a mano o el filtro por marca queda viejo.
    const brand = (productData.brand || "").trim();
    const updateFields: any = {
      name: productData.name,
      description: productData.description,
      brand,
      brandSlug: brand ? slugify(brand, { lower: true, strict: true }) : "",
      buyPrice: productData.buyPrice,
      sellPrice: productData.sellPrice,
      wholesalePrice: wholesalePrice,
      stock: parseInt(productData.stock),
      category: productData.category,
      attributes: JSON.parse(productData.attributes || "{}"),
      images: updatedImages,
      published:
        productData.published === "true" || productData.published === true,
      hasDiscount: hasDiscount,
      discountPercentage: discountPercentage,
      discountedPrice: discountedPrice.toFixed(2),
      discountStartDate: productData.discountStartDate || null,
      discountEndDate: productData.discountEndDate || null,
    };

    // Procesar secciones dinámicas si se envían
    if (productData.sections !== undefined) {
      try {
        const parsedSections = typeof productData.sections === "string"
          ? JSON.parse(productData.sections)
          : productData.sections;
        updateFields.sections = Array.isArray(parsedSections) ? parsedSections : [];
      } catch (e) {
        updateFields.sections = [];
      }
    }

    // Agregar imagen principal si se subió una nueva
    if (uploadedMainImageUrl) {
      updateFields.image = uploadedMainImageUrl;
    }

    const updatedProduct = await Product.findOneAndUpdate(
      { _id: id, user: userId },
      updateFields,
      { new: true, runValidators: true }
    );

    if (!updatedProduct) {
      return NextResponse.json(
        { success: false, error: "Producto no encontrado o no autorizado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: updatedProduct,
      message: "Producto actualizado exitosamente"
    });
  } catch (error: any) {
    console.error("Error al actualizar producto:", error);

    // Manejar errores de validación de Mongoose
    if (error.name === "ValidationError") {
      const validationErrors = Object.values(error.errors).map((err: any) => err.message);
      return NextResponse.json(
        {
          success: false,
          error: "Error de validación: " + validationErrors.join(", ")
        },
        { status: 400 }
      );
    }

    // Manejar error de clave duplicada
    if (error.code === 11000) {
      return NextResponse.json(
        {
          success: false,
          error: "Ya existe un producto con ese código de barras o código único"
        },
        { status: 400 }
      );
    }

    // Manejar error de ID inválido
    if (error.name === "CastError") {
      return NextResponse.json(
        {
          success: false,
          error: "ID de producto inválido"
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: "Error al actualizar el producto. Por favor intenta nuevamente.",
        details: error.message
      },
      { status: 500 }
    );
  }
}
