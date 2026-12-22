import { NextRequest, NextResponse } from "next/server";
import { authMiddleware } from "../../middleware";
import { canonicalizeProductUrl, extractDomain } from "@/lib/supplierSync";

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractMetaTag(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
      "i"
    ),
  ];
  for (const rx of patterns) {
    const m = html.match(rx);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return "";
}

function extractJsonLdProduct(html: string): any | null {
  const scripts = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const match of scripts) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const list = Array.isArray(parsed)
        ? parsed
        : parsed?.["@graph"] && Array.isArray(parsed["@graph"])
        ? parsed["@graph"]
        : [parsed];
      for (const node of list) {
        const type = Array.isArray(node?.["@type"])
          ? node["@type"]
          : [node?.["@type"]];
        if (type.some((t: unknown) => String(t).toLowerCase() === "product")) {
          return node;
        }
      }
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }
  return null;
}

/**
 * POST /api/supplier-sync/import-url
 * Fetches metadata (title, price, image, brand, sku, description) from a supplier product URL.
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    await authCheck.json();

    const body = await req.json();
    const rawUrl = (body?.url || "").trim();

    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return NextResponse.json(
        { success: false, error: "Ingresá una URL válida que empiece con http:// o https://" },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    const res = await fetch(rawUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          error: `La página respondió con código ${res.status}. Si requiere sesión, usá la Extensión de Chrome directamente en tu pestaña.`,
        },
        { status: 422 }
      );
    }

    const html = await res.text();
    const jsonLd = extractJsonLdProduct(html);

    const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const titleTag = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : "";

    const name =
      (jsonLd?.name ? decodeHtmlEntities(String(jsonLd.name)) : "") ||
      extractMetaTag(html, "og:title") ||
      titleTag;

    const description =
      (jsonLd?.description
        ? decodeHtmlEntities(String(jsonLd.description))
        : "") ||
      extractMetaTag(html, "og:description") ||
      extractMetaTag(html, "description");

    let imageUrl = "";
    if (jsonLd?.image) {
      imageUrl = Array.isArray(jsonLd.image)
        ? String(jsonLd.image[0] || "")
        : typeof jsonLd.image === "object"
        ? String(jsonLd.image.url || "")
        : String(jsonLd.image);
    }
    if (!imageUrl) {
      imageUrl = extractMetaTag(html, "og:image");
    }
    if (imageUrl.startsWith("//")) {
      imageUrl = `https:${imageUrl}`;
    }

    const offer = Array.isArray(jsonLd?.offers)
      ? jsonLd.offers[0]
      : jsonLd?.offers;
    const rawPrice =
      offer?.price ??
      offer?.lowPrice ??
      extractMetaTag(html, "product:price:amount") ??
      extractMetaTag(html, "og:price:amount") ??
      "0";

    const parsedPrice = parseFloat(String(rawPrice).replace(",", ".")) || 0;
    const brand =
      typeof jsonLd?.brand === "string"
        ? jsonLd.brand
        : jsonLd?.brand?.name || "";
    const sku = jsonLd?.sku ? String(jsonLd.sku) : "";

    return NextResponse.json({
      success: true,
      product: {
        name,
        description,
        imageUrl,
        unitCost: parsedPrice,
        brand: decodeHtmlEntities(String(brand)),
        sku,
        productUrl: canonicalizeProductUrl(rawUrl),
        supplierDomain: extractDomain(rawUrl),
      },
    });
  } catch (error: any) {
    console.error("Error importing from URL:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          "No pudimos leer automáticamente esa URL (puede tener protección o requerir login). Usá la Extensión de Chrome desde la página abierta.",
      },
      { status: 422 }
    );
  }
}
