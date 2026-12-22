/**
 * Funciones inyectadas en la pestaña activa del proveedor mediante chrome.scripting.executeScript.
 * Deben ser autocontenidas porque se serializan en el contexto de la página web.
 */

export async function pageReadSupplierCart(customConfig) {
  function parseArgPrice(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    const str = String(raw || "")
      .replace(/[^\d.,-]/g, "")
      .trim();
    if (!str) return 0;

    const lastComma = str.lastIndexOf(",");
    const lastDot = str.lastIndexOf(".");

    // Formato argentino típico: 12.500,50 -> coma decimal
    if (lastComma > lastDot) {
      const normalized = str.replace(/\./g, "").replace(",", ".");
      return parseFloat(normalized) || 0;
    }
    // Si tiene punto y exactamente 3 dígitos después y sin comas: 12.500 -> miles
    if (lastDot !== -1 && lastComma === -1) {
      const afterDot = str.slice(lastDot + 1);
      if (afterDot.length === 3 && /^\d+$/.test(afterDot)) {
        return parseFloat(str.replace(/\./g, "")) || 0;
      }
    }
    return parseFloat(str.replace(/,/g, "")) || 0;
  }

  function absUrl(href) {
    if (!href) return "";
    try {
      return new URL(href, window.location.origin).href;
    } catch {
      return "";
    }
  }

  function detectPlatform(doc) {
    const html = doc.documentElement?.innerHTML || "";
    if (window.Shopify || html.includes("cdn.shopify.com") || html.includes("Shopify.shop")) {
      return "shopify";
    }
    if (
      html.includes("tiendanube") ||
      html.includes("nuvemshop") ||
      doc.querySelector('[data-store*="cart"]')
    ) {
      return "tiendanube";
    }
    if (
      html.includes("woocommerce") ||
      html.includes("wc-cart") ||
      doc.querySelector(".woocommerce-cart-form")
    ) {
      return "woocommerce";
    }
    return "generic";
  }

  const platform = detectPlatform(document);
  const domain = window.location.hostname.replace(/^www\./i, "").toLowerCase();
  const items = [];

  // 1. SHOPIFY (/cart.js)
  if (platform === "shopify") {
    try {
      const res = await fetch("/cart.js", { credentials: "include" });
      if (res.ok) {
        const cart = await res.json();
        for (const it of cart.items || []) {
          items.push({
            name: it.product_title || it.title || "",
            quantity: Number(it.quantity) || 1,
            unitCost: Number(((it.final_price ?? it.price ?? 0) / 100).toFixed(2)),
            sku: it.sku || String(it.variant_id || it.id || ""),
            variantId: String(it.variant_id || it.id || ""),
            productUrl: absUrl(it.url),
            imageUrl: absUrl(it.image || it.featured_image?.url),
            brand: it.vendor || "",
            description: it.variant_title || "",
          });
        }
        if (items.length > 0) {
          return { platform, domain, items };
        }
      }
    } catch {
      // continuar con fallback DOM
    }
  }

  // 2. WOOCOMMERCE (/wp-json/wc/store/cart)
  if (platform === "woocommerce") {
    try {
      const res = await fetch("/wp-json/wc/store/cart", { credentials: "include" });
      if (res.ok) {
        const cart = await res.json();
        const minorUnit = Number(cart?.totals?.currency_minor_unit ?? 2);
        const factor = Math.pow(10, minorUnit);
        for (const it of cart.items || []) {
          const rawUnit = Number(it?.prices?.price ?? 0);
          items.push({
            name: it.name || "",
            quantity: Number(it.quantity) || 1,
            unitCost: Number((rawUnit / factor).toFixed(2)),
            sku: it.sku || String(it.id || ""),
            variantId: String(it.id || ""),
            productUrl: absUrl(it.permalink),
            imageUrl: absUrl(it.images?.[0]?.src),
            brand: "",
            description: "",
          });
        }
        if (items.length > 0) {
          return { platform, domain, items };
        }
      }
    } catch {
      // continuar con fallback DOM
    }
  }

  // 3. SELECTORES PERSONALIZADOS POR DOMINIO (si el usuario los configuró)
  if (customConfig && customConfig.rowSelector) {
    const rows = document.querySelectorAll(customConfig.rowSelector);
    for (const row of rows) {
      const nameEl = customConfig.nameSelector
        ? row.querySelector(customConfig.nameSelector)
        : row.querySelector("a, h2, h3, h4, .title, .name");
      const priceEl = customConfig.priceSelector
        ? row.querySelector(customConfig.priceSelector)
        : row.querySelector(".price, [class*='price'], [class*='precio']");
      const qtyEl = customConfig.qtySelector
        ? row.querySelector(customConfig.qtySelector)
        : row.querySelector("input[type='number'], input[name*='qty'], input[name*='quantity']");
      const linkEl = row.querySelector("a[href]");
      const imgEl = row.querySelector("img");

      const name = (nameEl?.textContent || "").trim();
      if (!name) continue;
      const qty = qtyEl ? parseInt(qtyEl.value || qtyEl.textContent || "1", 10) || 1 : 1;
      let unitCost = parseArgPrice(priceEl?.textContent || "0");
      if (customConfig.priceIsLineTotal && qty > 1) {
        unitCost = Number((unitCost / qty).toFixed(2));
      }

      items.push({
        name,
        quantity: qty,
        unitCost,
        sku: row.getAttribute("data-product-id") || row.getAttribute("data-sku") || "",
        variantId: row.getAttribute("data-variant-id") || "",
        productUrl: absUrl(linkEl?.getAttribute("href")),
        imageUrl: absUrl(imgEl?.getAttribute("src") || imgEl?.getAttribute("data-src")),
        brand: "",
        description: "",
      });
    }
    if (items.length > 0) {
      return { platform: `${platform}-custom`, domain, items };
    }
  }

  // 4. EXTRACCIÓN DOM PARA TIENDANUBE / WOOCOMMERCE / GENÉRICO
  function extractFromDocument(doc) {
    const found = [];
    const selectorCandidates = [
      // Tiendanube
      ".js-cart-item",
      "[data-store^='cart-item']",
      ".cart-item",
      // WooCommerce DOM
      "tr.woocommerce-cart-form__cart-item",
      ".woocommerce-mini-cart-item",
      // Genérico e-commerce
      "[class*='cart-item']",
      "[class*='cartItem']",
      "[class*='carrito'] tr",
      "table tbody tr",
    ];

    let matchedRows = [];
    for (const sel of selectorCandidates) {
      const nodes = Array.from(doc.querySelectorAll(sel));
      // Filtrar filas que parezcan reales (tienen texto y algún número/precio)
      const valid = nodes.filter((n) => {
        const text = (n.textContent || "").trim();
        return text.length > 4 && /\$\s*\d|[\d.,]{2,}/.test(text);
      });
      if (valid.length > 0) {
        matchedRows = valid;
        break;
      }
    }

    for (const row of matchedRows) {
      const linkEl =
        row.querySelector("a[href*='/productos/']") ||
        row.querySelector("a[href*='/product']") ||
        row.querySelector("a[href]:not([href='#']):not([href*='delete']):not([href*='remove'])");

      const nameEl =
        row.querySelector(".js-cart-item-name, .cart-item-name, .product-name, td.product-name a") ||
        linkEl ||
        row.querySelector("h2, h3, h4, strong");

      const name = (nameEl?.textContent || "").replace(/\s+/g, " ").trim();
      if (!name || name.length < 2) continue;

      const qtyInput =
        row.querySelector("input.js-cart-quantity-input") ||
        row.querySelector("input[type='number']") ||
        row.querySelector("input[name*='quantity'], input[name*='qty']");
      let quantity = 1;
      if (qtyInput) {
        quantity = Math.max(1, parseInt(qtyInput.value || "1", 10) || 1);
      } else {
        const qtyBadge = row.querySelector("[class*='qty'], [class*='quantity'], .cantidad");
        if (qtyBadge) {
          quantity = Math.max(1, parseInt(qtyBadge.textContent || "1", 10) || 1);
        }
      }

      // Buscar precio unitario preferentemente; si solo hay subtotal de línea, dividir por quantity
      const unitPriceEl = row.querySelector(
        ".js-cart-item-unit-price, td.product-price, .unit-price, [data-unit-price]"
      );
      const linePriceEl = row.querySelector(
        ".js-cart-item-subtotal, td.product-subtotal, [class*='price'], [class*='precio']"
      );

      let unitCost = 0;
      if (unitPriceEl) {
        unitCost = parseArgPrice(
          unitPriceEl.getAttribute("data-unit-price") || unitPriceEl.textContent
        );
      } else if (linePriceEl) {
        const linePrice = parseArgPrice(linePriceEl.textContent);
        unitCost = quantity > 1 ? Number((linePrice / quantity).toFixed(2)) : linePrice;
      } else {
        const priceMatches = (row.textContent || "").match(/\$\s*[\d.,]+/g);
        if (priceMatches?.length) {
          const pVal = parseArgPrice(priceMatches[0]);
          unitCost =
            priceMatches.length === 1 && quantity > 1
              ? Number((pVal / quantity).toFixed(2))
              : pVal;
        }
      }

      const imgEl = row.querySelector("img");
      const imageUrl = absUrl(
        imgEl?.getAttribute("src") ||
          imgEl?.getAttribute("data-src") ||
          imgEl?.getAttribute("data-srcset")?.split(" ")[0]
      );

      const sku =
        row.getAttribute("data-item-id") ||
        row.getAttribute("data-product-id") ||
        row.getAttribute("data-sku") ||
        "";

      const variantId =
        row.getAttribute("data-variant-id") ||
        row.querySelector("[data-variant-id]")?.getAttribute("data-variant-id") ||
        "";

      found.push({
        name,
        quantity,
        unitCost,
        sku,
        variantId,
        productUrl: absUrl(linkEl?.getAttribute("href")),
        imageUrl,
        brand: "",
        description: "",
      });
    }

    return found;
  }

  let domItems = extractFromDocument(document);

  // Si estamos en Tiendanube y en la página actual no se ve el carrito abierto, intentamos leer /cart
  if (domItems.length === 0 && (platform === "tiendanube" || platform === "woocommerce")) {
    const cartPath = platform === "tiendanube" ? "/cart" : "/carrito";
    try {
      const res = await fetch(cartPath, { credentials: "include" });
      if (res.ok) {
        const html = await res.text();
        const parser = new DOMParser();
        const parsedDoc = parser.parseFromString(html, "text/html");
        domItems = extractFromDocument(parsedDoc);
      }
    } catch {
      // ignorar si no existe la ruta
    }
  }

  return { platform, domain, items: domItems };
}

/** Captura los datos del producto que el usuario está viendo en la pestaña actual. */
export async function pageCaptureCurrentProduct() {
  function parseArgPrice(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    const str = String(raw || "").replace(/[^\d.,-]/g, "").trim();
    if (!str) return 0;
    const lastComma = str.lastIndexOf(",");
    const lastDot = str.lastIndexOf(".");
    if (lastComma > lastDot) {
      return parseFloat(str.replace(/\./g, "").replace(",", ".")) || 0;
    }
    if (lastDot !== -1 && lastComma === -1) {
      const afterDot = str.slice(lastDot + 1);
      if (afterDot.length === 3 && /^\d+$/.test(afterDot)) {
        return parseFloat(str.replace(/\./g, "")) || 0;
      }
    }
    return parseFloat(str.replace(/,/g, "")) || 0;
  }

  function absUrl(href) {
    if (!href) return "";
    try {
      return new URL(href, window.location.href).href;
    } catch {
      return "";
    }
  }

  let jsonLdProduct = null;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const parsed = JSON.parse(script.textContent || "");
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.["@graph"])
        ? parsed["@graph"]
        : [parsed];
      const match = arr.find((n) => {
        const t = Array.isArray(n?.["@type"]) ? n["@type"] : [n?.["@type"]];
        return t.some((x) => String(x).toLowerCase() === "product");
      });
      if (match) {
        jsonLdProduct = match;
        break;
      }
    } catch {
      // ignorar JSON-LD inválido
    }
  }

  const og = (prop) =>
    document
      .querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)
      ?.getAttribute("content")
      ?.trim() || "";

  const h1 = (document.querySelector("h1")?.textContent || "").trim();
  const name =
    (jsonLdProduct?.name ? String(jsonLdProduct.name).trim() : "") ||
    og("og:title") ||
    h1 ||
    document.title;

  const description =
    (jsonLdProduct?.description ? String(jsonLdProduct.description).trim() : "") ||
    og("og:description") ||
    og("description");

  let imageUrl = "";
  if (jsonLdProduct?.image) {
    imageUrl = Array.isArray(jsonLdProduct.image)
      ? String(jsonLdProduct.image[0] || "")
      : typeof jsonLdProduct.image === "object"
      ? String(jsonLdProduct.image.url || "")
      : String(jsonLdProduct.image);
  }
  if (!imageUrl) {
    imageUrl =
      og("og:image") ||
      document
        .querySelector(".product img, [class*='product'] img, main img")
        ?.getAttribute("src") ||
      "";
  }

  const offer = Array.isArray(jsonLdProduct?.offers)
    ? jsonLdProduct.offers[0]
    : jsonLdProduct?.offers;
  const priceEl = document.querySelector(
    "#price_display, .js-price-display, .woocommerce-Price-amount, [itemprop='price'], [class*='product-price']"
  );
  const unitCost =
    parseArgPrice(offer?.price ?? offer?.lowPrice) ||
    parseArgPrice(og("product:price:amount") || og("og:price:amount")) ||
    parseArgPrice(priceEl?.textContent || "0");

  const brand =
    typeof jsonLdProduct?.brand === "string"
      ? jsonLdProduct.brand
      : jsonLdProduct?.brand?.name || "";

  const formEl = document.querySelector(
    "form.cart, form[action*='/cart/add'], form[action*='/comprar'], .js-product-form"
  );
  const sku =
    (jsonLdProduct?.sku ? String(jsonLdProduct.sku) : "") ||
    formEl?.querySelector('input[name="product_id"], input[name="add-to-cart"], [name="id"]')?.value ||
    "";
  const variantId =
    formEl?.querySelector('input[name="variation_id"], input[name="id"], [name="variant_id"]')?.value ||
    "";

  return {
    domain: window.location.hostname.replace(/^www\./i, "").toLowerCase(),
    item: {
      name,
      quantity: 1,
      unitCost,
      sku,
      variantId,
      productUrl: window.location.href.split("?")[0].split("#")[0],
      imageUrl: absUrl(imageUrl),
      description,
      brand,
    },
  };
}

/**
 * Fase 3: Agrega ítems de reposición automáticamente al carrito del proveedor
 * usando las cookies y sesión activas del navegador.
 */
export async function pageAddItemsToCart(items) {
  const html = document.documentElement?.innerHTML || "";
  const isShopify =
    Boolean(window.Shopify) ||
    html.includes("cdn.shopify.com") ||
    html.includes("Shopify.shop");
  const isWoo =
    html.includes("woocommerce") ||
    Boolean(document.querySelector(".woocommerce"));
  const isTiendanube =
    html.includes("tiendanube") ||
    html.includes("nuvemshop") ||
    Boolean(document.querySelector('[data-store*="cart"]'));

  const results = [];

  for (const item of items) {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    const idOrSku = (item.supplierVariantId || item.supplierSku || "").trim();

    if (!idOrSku && !item.supplierProductUrl) {
      results.push({
        productId: item.productId,
        name: item.name,
        status: "no_link",
        message: "Sin link ni SKU de proveedor guardado",
      });
      continue;
    }

    try {
      if (isShopify && idOrSku) {
        const res = await fetch("/cart/add.js", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: [{ id: Number(idOrSku) || idOrSku, quantity: qty }],
          }),
        });
        if (res.ok) {
          results.push({
            productId: item.productId,
            name: item.name,
            status: "added",
            message: `Agregado (${qty} u.)`,
          });
          continue;
        }
      }

      if (isWoo && idOrSku) {
        const form = new URLSearchParams();
        form.set("product_id", idOrSku);
        form.set("quantity", String(qty));
        const res = await fetch("/?wc-ajax=add_to_cart", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        });
        if (res.ok) {
          results.push({
            productId: item.productId,
            name: item.name,
            status: "added",
            message: `Agregado (${qty} u.)`,
          });
          continue;
        }
      }

      if (isTiendanube && item.supplierProductUrl) {
        // Leer la ficha del producto del proveedor para extraer su form /comprar/
        const prodRes = await fetch(item.supplierProductUrl, {
          credentials: "include",
        });
        if (prodRes.ok) {
          const prodHtml = await prodRes.text();
          const doc = new DOMParser().parseFromString(prodHtml, "text/html");
          const form = doc.querySelector("form.js-product-form, form[action*='/comprar']");
          if (form) {
            const action = form.getAttribute("action") || "/comprar/";
            const fd = new FormData(form);
            fd.set("quantity", String(qty));
            if (item.supplierVariantId) {
              fd.set("variant_id", item.supplierVariantId);
            }
            const addRes = await fetch(action, {
              method: "POST",
              credentials: "include",
              body: fd,
            });
            if (addRes.ok) {
              results.push({
                productId: item.productId,
                name: item.name,
                status: "added",
                message: `Agregado (${qty} u.)`,
              });
              continue;
            }
          }
        }
      }

      results.push({
        productId: item.productId,
        name: item.name,
        status: "manual_open",
        url: item.supplierProductUrl,
        quantity: qty,
        message: "Abrir ficha y confirmar en el carrito",
      });
    } catch (err) {
      results.push({
        productId: item.productId,
        name: item.name,
        status: "manual_open",
        url: item.supplierProductUrl,
        quantity: qty,
        message: err?.message || "Requiere agregado manual",
      });
    }
  }

  return {
    platform: isShopify
      ? "shopify"
      : isWoo
      ? "woocommerce"
      : isTiendanube
      ? "tiendanube"
      : "generic",
    results,
  };
}
