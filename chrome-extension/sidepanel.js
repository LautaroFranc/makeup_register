import {
  pageAddItemsToCart,
  pageCaptureCurrentProduct,
  pageReadSupplierCart,
} from "./adapters/supplierAdapters.js";

const state = {
  apiBase: "http://localhost:3000",
  token: "",
  userName: "",
  storeId: "",
  stores: [],
  categories: [],
  catalogOptions: [],
  cartItems: [],
  restockSuggestions: [],
  pendingPurchases: [],
  capturedProduct: null,
  domainSelectors: {},
  cartCategoryFilter: "all",
  restockCategoryFilter: "all",
};

const $ = (id) => document.getElementById(id);

function showToast(message, type = "success") {
  const el = $("toast");
  el.textContent = message;
  el.className = `toast ${type}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.className = "toast hidden";
  }, 4500);
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No se encontró una pestaña activa.");
  return tab;
}

async function apiFetch(path, options = {}) {
  const base = state.apiBase.replace(/\/+$/, "");
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Error HTTP ${res.status}`);
  }
  return data;
}

async function saveStorage() {
  await chrome.storage.local.set({
    apiBase: state.apiBase,
    token: state.token,
    userName: state.userName,
    storeId: state.storeId,
    domainSelectors: state.domainSelectors,
  });
}

async function loadStorage() {
  const saved = await chrome.storage.local.get([
    "apiBase",
    "token",
    "userName",
    "storeId",
    "domainSelectors",
  ]);
  if (saved.apiBase) state.apiBase = saved.apiBase;
  if (saved.token) state.token = saved.token;
  if (saved.userName) state.userName = saved.userName;
  if (saved.storeId) state.storeId = saved.storeId;
  if (saved.domainSelectors) state.domainSelectors = saved.domainSelectors;

  $("api-base").value = state.apiBase;
  $("sync-date").value = todayISO();
}

function updateConnectionUI() {
  const badge = $("connection-status");
  const logoutBtn = $("logout-btn");
  const storeWrap = $("store-selector-wrap");

  if (state.token) {
    badge.textContent = state.userName
      ? `Conectado: ${state.userName}`
      : "Conectado";
    badge.className = "status-badge online";
    logoutBtn.classList.remove("hidden");
    if (state.stores.length > 0) {
      storeWrap.classList.remove("hidden");
    }
  } else {
    badge.textContent = "Sin conectar";
    badge.className = "status-badge offline";
    logoutBtn.classList.add("hidden");
    storeWrap.classList.add("hidden");
    $("settings-panel").classList.remove("hidden");
  }
}

async function loadStores() {
  if (!state.token) return;
  try {
    const data = await apiFetch("/api/stores?includePrivate=true&includeInactive=true");
    state.stores = data.stores || [];
    const sel = $("store-select");
    sel.innerHTML = "";
    for (const s of state.stores) {
      const opt = document.createElement("option");
      opt.value = s._id;
      opt.textContent = s.name;
      sel.appendChild(opt);
    }
    if (!state.storeId && state.stores[0]?._id) {
      state.storeId = state.stores[0]._id;
      await saveStorage();
    }
    if (state.storeId) sel.value = state.storeId;
    updateConnectionUI();
  } catch (err) {
    console.warn("Error cargando tiendas:", err);
  }
}

// ── Tabs navigation ──────────────────────────────────────────────────────────
document.querySelectorAll("#main-tabs .tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.getAttribute("data-tab");
    document
      .querySelectorAll("#main-tabs .tab")
      .forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");

    document
      .querySelectorAll(".tab-content")
      .forEach((c) => c.classList.remove("active"));
    $(`tab-${target}`).classList.add("active");

    if (target === "restock" && state.token && state.restockSuggestions.length === 0) {
      fetchRestockSuggestions();
    }
  });
});

$("toggle-settings-btn").addEventListener("click", () => {
  $("settings-panel").classList.toggle("hidden");
});

$("store-select").addEventListener("change", async (e) => {
  state.storeId = e.target.value;
  await saveStorage();
  fetchPendingPurchases();
  showToast("Tienda actualizada.");
});

// ── Auth ─────────────────────────────────────────────────────────────────────
$("login-btn").addEventListener("click", async () => {
  const apiBase = $("api-base").value.trim() || "http://localhost:3000";
  const email = $("login-email").value.trim();
  const password = $("login-pass").value;

  if (!email || !password) {
    showToast("Ingresá email y contraseña.", "error");
    return;
  }

  state.apiBase = apiBase;
  try {
    $("login-btn").disabled = true;
    const data = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (!data.token) throw new Error("No se recibió token de sesión.");
    state.token = data.token;
    state.userName = data.user?.name || email;
    await saveStorage();
    await loadStores();
    await fetchPendingPurchases();
    updateConnectionUI();
    $("settings-panel").classList.add("hidden");
    showToast("Sesión iniciada correctamente.");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("login-btn").disabled = false;
  }
});

$("logout-btn").addEventListener("click", async () => {
  state.token = "";
  state.userName = "";
  state.stores = [];
  await saveStorage();
  updateConnectionUI();
  showToast("Sesión cerrada.");
});

// ── TAB 1: Leer Carrito del Proveedor y Sincronizar ──────────────────────────
function updateCartSummary() {
  const active = state.cartItems.filter((it) => it.action !== "skip");
  const restockCount = active.filter((it) => it.action === "restock").length;
  const newCount = active.filter((it) => it.action === "create").length;
  const subTotal = active.reduce(
    (sum, it) =>
      it.action === "future"
        ? sum
        : sum + (Number(it.quantity) || 1) * (Number(it.unitCost) || 0),
    0
  );
  const ship = Number($("sync-shipping").value) || 0;
  const comm = Number($("sync-commission").value) || 0;

  $("cart-summary-text").textContent =
    `${restockCount} reposición · ${newCount} nuevos · Total $${(
      subTotal +
      ship +
      comm
    ).toFixed(2)}`;
}

$("sync-shipping").addEventListener("input", updateCartSummary);
$("sync-commission").addEventListener("input", updateCartSummary);

function syncCategoryDatalist() {
  const dl = $("ext-categories-datalist");
  if (!dl) return;
  const set = new Set(["General", ...(state.categories || [])]);
  dl.innerHTML = Array.from(set)
    .sort((a, b) => a.localeCompare(b, "es"))
    .map((c) => `<option value="${escapeHtml(c)}"></option>`)
    .join("");
}

function getEffectiveCartCategory(item) {
  if (item.action === "skip") return "Omitidos";
  if (item.action === "restock") {
    const selectedCatalog = state.catalogOptions.find((p) => p._id === item.productId);
    return (
      selectedCatalog?.category ||
      item.matchedProduct?.category ||
      "Sin categoría"
    ).trim() || "Sin categoría";
  }
  return (item.category || "General").trim() || "Sin categoría";
}

function populateCartCategoryFilter() {
  const sel = $("cart-category-filter");
  if (!sel) return;
  const cats = Array.from(
    new Set(state.cartItems.map((it) => getEffectiveCartCategory(it)))
  ).sort((a, b) => a.localeCompare(b, "es"));

  const current = state.cartCategoryFilter;
  sel.innerHTML =
    `<option value="all">Todas las categorías (${state.cartItems.length})</option>` +
    cats
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join("");

  if (current !== "all" && cats.includes(current)) {
    sel.value = current;
  } else {
    state.cartCategoryFilter = "all";
    sel.value = "all";
  }
}

function buildCartItemCard(item, idx) {
  const card = document.createElement("div");
  card.className = `item-card ${
    item.action === "create"
      ? "is-new"
      : item.action === "restock"
      ? "is-matched"
      : ""
  }`;

  const badgeClass = item.action === "create" ? "badge-new" : "badge-matched";
  const badgeLabel =
    item.action === "create"
      ? "Producto Nuevo"
      : item.action === "future"
      ? "Futuro Producto"
      : item.action === "skip"
      ? "Omitido"
      : "Reposición";

  const imgHtml = item.incoming.imageUrl
    ? `<img src="${item.incoming.imageUrl}" class="item-img" />`
    : `<div class="item-img"></div>`;

  card.innerHTML = `
    <div class="item-top">
      ${imgHtml}
      <div style="flex:1;min-width:0">
        <div class="item-title">${escapeHtml(item.incoming.name)}</div>
        <span class="badge ${badgeClass}">${badgeLabel}</span>
        ${
          item.matchedProduct
            ? `<span style="font-size:11px;color:#64748b"> Stock actual: ${item.matchedProduct.stock}</span>`
            : ""
        }
      </div>
    </div>

    <div class="field-row">
      <div class="field">
        <label>Acción</label>
        <select data-idx="${idx}" class="item-action-sel">
          <option value="restock" ${item.action === "restock" ? "selected" : ""}>Reponer existente</option>
          <option value="create" ${item.action === "create" ? "selected" : ""}>Crear producto nuevo</option>
          <option value="future" ${item.action === "future" ? "selected" : ""}>Guardar en Futuros</option>
          <option value="skip" ${item.action === "skip" ? "selected" : ""}>Omitir</option>
        </select>
      </div>
      <div class="field">
        <label>Cantidad / Costo ($)</label>
        <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:4px">
          <input type="number" min="1" data-idx="${idx}" class="item-qty-inp" value="${item.quantity}" />
          <input type="number" min="0" step="0.01" data-idx="${idx}" class="item-cost-inp" value="${item.unitCost}" />
        </div>
      </div>
    </div>
  `;

  if (item.action === "restock") {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const optsHtml = state.catalogOptions
      .map(
        (p) =>
          `<option value="${p._id}" ${
            item.productId === p._id ? "selected" : ""
          }>${escapeHtml(p.name)} (${escapeHtml(p.code || "")}) - Stock: ${p.stock}</option>`
      )
      .join("");
    wrap.innerHTML = `
      <label>Producto en tu catálogo</label>
      <select data-idx="${idx}" class="item-prod-sel">
        <option value="">-- Elegir producto --</option>
        ${optsHtml}
      </select>
    `;
    card.appendChild(wrap);
  }

  if (item.action === "create" || item.action === "future") {
    const wrap = document.createElement("div");
    wrap.className = "field-row";
    wrap.innerHTML = `
      <div class="field">
        <label>Categoría</label>
        <input type="text" list="ext-categories-datalist" data-idx="${idx}" class="item-cat-inp" value="${escapeHtml(
      item.category || "General"
    )}" placeholder="Elegir o escribir..." />
      </div>
      <div class="field">
        <label>Margen % / P. Venta ($)</label>
        <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:4px">
          <input type="number" min="0" data-idx="${idx}" class="item-margin-inp" value="${item.marginPercentage}" />
          <input type="number" min="0" step="0.01" data-idx="${idx}" class="item-sell-inp" value="${item.sellPrice}" />
        </div>
      </div>
    `;
    card.appendChild(wrap);
  }

  return card;
}

function renderCartItems() {
  const container = $("cart-items-list");
  container.innerHTML = "";
  syncCategoryDatalist();
  populateCartCategoryFilter();

  const groupByCat = $("cart-group-by-cat")?.checked ?? true;
  const filterCat = state.cartCategoryFilter || "all";

  const entries = state.cartItems
    .map((item, idx) => ({
      item,
      idx,
      category: getEffectiveCartCategory(item),
    }))
    .filter((entry) => filterCat === "all" || entry.category === filterCat);

  if (!entries.length) {
    container.innerHTML = `<div class="card"><p class="hint" style="margin:0">No hay productos en esta categoría.</p></div>`;
    return;
  }

  if (groupByCat) {
    const groups = new Map();
    for (const entry of entries) {
      if (!groups.has(entry.category)) groups.set(entry.category, []);
      groups.get(entry.category).push(entry);
    }

    const sortedCats = Array.from(groups.keys()).sort((a, b) => {
      if (a === "Omitidos") return 1;
      if (b === "Omitidos") return -1;
      return a.localeCompare(b, "es");
    });

    for (const catName of sortedCats) {
      const groupEntries = groups.get(catName);
      const groupTotal = groupEntries.reduce(
        (sum, e) => sum + (Number(e.item.quantity) || 1) * (Number(e.item.unitCost) || 0),
        0
      );

      const details = document.createElement("details");
      details.open = true;
      details.className = "category-group";

      const summary = document.createElement("summary");
      summary.className = "category-group-header";
      summary.innerHTML = `
        <span>📁 ${escapeHtml(catName)}</span>
        <span class="category-group-meta">${groupEntries.length} ítems · $${groupTotal.toFixed(2)}</span>
      `;
      details.appendChild(summary);

      const body = document.createElement("div");
      body.className = "category-group-body";
      for (const entry of groupEntries) {
        body.appendChild(buildCartItemCard(entry.item, entry.idx));
      }
      details.appendChild(body);
      container.appendChild(details);
    }
  } else {
    for (const entry of entries) {
      container.appendChild(buildCartItemCard(entry.item, entry.idx));
    }
  }

  // Bind events
  container.querySelectorAll(".item-action-sel").forEach((el) => {
    el.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].action = e.target.value;
      renderCartItems();
      updateCartSummary();
    });
  });

  container.querySelectorAll(".item-qty-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].quantity = Math.max(1, parseInt(e.target.value, 10) || 1);
      updateCartSummary();
    });
  });

  container.querySelectorAll(".item-cost-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      const cost = Math.max(0, parseFloat(e.target.value) || 0);
      state.cartItems[idx].unitCost = cost;
      const m = state.cartItems[idx].marginPercentage || 80;
      state.cartItems[idx].sellPrice = Number((cost * (1 + m / 100)).toFixed(2));
      const sellEl = container.querySelector(`.item-sell-inp[data-idx="${idx}"]`);
      if (sellEl) sellEl.value = state.cartItems[idx].sellPrice;
      updateCartSummary();
    });
  });

  container.querySelectorAll(".item-prod-sel").forEach((el) => {
    el.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].productId = e.target.value;
      renderCartItems();
    });
  });

  container.querySelectorAll(".item-cat-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].category = e.target.value;
    });
    el.addEventListener("change", () => {
      renderCartItems();
    });
  });

  container.querySelectorAll(".item-margin-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      const m = Math.max(0, parseFloat(e.target.value) || 0);
      state.cartItems[idx].marginPercentage = m;
      const cost = state.cartItems[idx].unitCost || 0;
      state.cartItems[idx].sellPrice = Number((cost * (1 + m / 100)).toFixed(2));
      const sellEl = container.querySelector(`.item-sell-inp[data-idx="${idx}"]`);
      if (sellEl) sellEl.value = state.cartItems[idx].sellPrice;
    });
  });

  container.querySelectorAll(".item-sell-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].sellPrice = Math.max(0, parseFloat(e.target.value) || 0);
    });
  });
}

$("cart-category-filter").addEventListener("change", (e) => {
  state.cartCategoryFilter = e.target.value;
  renderCartItems();
});
$("cart-group-by-cat").addEventListener("change", renderCartItems);

$("read-cart-btn").addEventListener("click", async () => {
  if (!state.token) {
    showToast("Iniciá sesión en Configuración (⚙) primero.", "error");
    return;
  }

  try {
    $("read-cart-btn").disabled = true;
    const tab = await getActiveTab();
    const urlObj = new URL(tab.url || "https://example.com");
    const domain = urlObj.hostname.replace(/^www\./i, "").toLowerCase();
    const customConfig = state.domainSelectors[domain] || null;

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageReadSupplierCart,
      args: [customConfig],
    });

    if (!result || !result.items?.length) {
      showToast(
        "No se encontraron ítems en el carrito de esta página. Abrí la vista del carrito o configurá los selectores en la pestaña 'Capturar / Config'.",
        "error"
      );
      return;
    }

    const matchRes = await apiFetch("/api/supplier-sync/match", {
      method: "POST",
      body: JSON.stringify({
        storeId: state.storeId,
        supplierDomain: result.domain,
        supplierName: result.domain,
        items: result.items,
      }),
    });

    state.categories = matchRes.categories || [];
    state.catalogOptions = matchRes.catalogOptions || [];
    syncCategoryDatalist();

    state.cartItems = (matchRes.items || []).map((row) => {
      const unitCost = Number(row.incoming.unitCost) || 0;
      const defaultMargin = 80;
      return {
        ...row,
        action: row.status === "matched" ? "restock" : "create",
        productId: row.matchedProduct?._id || "",
        quantity: row.incoming.quantity || 1,
        unitCost,
        category: state.categories[0] || "General",
        marginPercentage: defaultMargin,
        sellPrice: Number((unitCost * (1 + defaultMargin / 100)).toFixed(2)),
      };
    });

    $("sync-supplier").value = result.domain;
    $("cart-results").classList.remove("hidden");
    renderCartItems();
    updateCartSummary();
    showToast(`Leídos ${state.cartItems.length} ítem(s) (${result.platform}).`);
  } catch (err) {
    showToast(err.message || "No se pudo leer el carrito.", "error");
  } finally {
    $("read-cart-btn").disabled = false;
  }
});

$("commit-immediate-chk").addEventListener("change", (e) => {
  $("commit-cart-btn").textContent = e.target.checked
    ? "Confirmar y Subir Stock Ahora"
    : "Confirmar como Pendiente de Llegada";
});

$("cap-immediate-chk").addEventListener("change", (e) => {
  $("save-captured-btn").textContent = e.target.checked
    ? "Guardar y Subir Stock Ahora"
    : "Guardar como Pendiente de Llegada";
});

async function fetchPendingPurchases() {
  if (!state.token) return;
  try {
    const qs = state.storeId ? `?storeId=${encodeURIComponent(state.storeId)}` : "";
    const data = await apiFetch(`/api/supplier-sync/receive${qs}`);
    state.pendingPurchases = data.purchases || [];
    renderPendingPurchases();
  } catch (err) {
    console.warn("Error cargando pendientes:", err);
  }
}

function renderPendingPurchases() {
  const card = $("pending-orders-card");
  const list = $("pending-orders-list");
  const countEl = $("pending-orders-count");
  if (!card || !list) return;

  countEl.textContent = String(state.pendingPurchases.length);
  if (!state.pendingPurchases.length) {
    card.classList.add("hidden");
    list.innerHTML = "";
    return;
  }

  card.classList.remove("hidden");
  list.innerHTML = "";

  state.pendingPurchases.forEach((p) => {
    const row = document.createElement("div");
    row.className = "item-card";
    row.style.padding = "8px";
    const totalUnits = (p.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
    const createCount = (p.items || []).filter((it) => it.pendingAction === "create").length;
    const restockCount = (p.items || []).length - createCount;

    row.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <div style="min-width:0">
          <div class="item-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(
            p.supplier || "Proveedor"
          )}</div>
          <div style="font-size:11px;color:#64748b">${totalUnits} u. (${restockCount} rep. · ${createCount} nuevos) · $${escapeHtml(
      p.totalCost || "0"
    )}</div>
        </div>
        <button type="button" class="btn-success pending-ok-btn" data-id="${escapeHtml(
          p._id
        )}" style="padding:5px 9px;font-size:11px;flex-shrink:0">
          Dar OK
        </button>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".pending-ok-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.dataset.id;
      try {
        e.target.disabled = true;
        e.target.textContent = "Aplicando...";
        const res = await apiFetch("/api/supplier-sync/receive", {
          method: "POST",
          body: JSON.stringify({
            purchaseId: id,
            storeId: state.storeId,
          }),
        });
        showToast(
          `¡Llegada confirmada! ${res.summary.restockedCount} repuestos y ${res.summary.createdCount} nuevos en stock.`
        );
        state.restockSuggestions = [];
        await fetchPendingPurchases();
      } catch (err) {
        showToast(err.message, "error");
        e.target.disabled = false;
        e.target.textContent = "Dar OK";
      }
    });
  });
}

$("refresh-pending-btn").addEventListener("click", fetchPendingPurchases);

$("commit-cart-btn").addEventListener("click", async () => {
  if (!state.cartItems.length) return;

  const immediate = $("commit-immediate-chk")?.checked ?? false;

  try {
    $("commit-cart-btn").disabled = true;
    const payload = {
      storeId: state.storeId,
      mode: immediate ? "immediate" : "pending",
      supplierName: $("sync-supplier").value.trim() || "Proveedor",
      supplierDomain: $("sync-supplier").value.trim(),
      purchaseDate: $("sync-date").value || todayISO(),
      shippingCost: parseFloat($("sync-shipping").value) || 0,
      commissionCost: parseFloat($("sync-commission").value) || 0,
      items: state.cartItems.map((it) => ({
        action: it.action,
        productId: it.productId || undefined,
        name: it.incoming.name,
        quantity: it.quantity,
        unitCost: it.unitCost,
        sellPrice: it.sellPrice,
        marginPercentage: it.marginPercentage,
        category: it.category,
        brand: it.incoming.brand,
        description: it.incoming.description,
        imageUrl: it.incoming.imageUrl,
        sku: it.incoming.sku,
        variantId: it.incoming.variantId,
        productUrl: it.incoming.productUrl,
        supplierDomain: it.incoming.supplierDomain,
      })),
    };

    const res = await apiFetch("/api/supplier-sync/commit", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (res.mode === "pending") {
      showToast(
        `Guardado como pendiente (${res.summary.pendingRestockCount} rep. · ${res.summary.pendingCreateCount} nuevos). Todavía no suma stock.`
      );
    } else {
      showToast(
        `¡Listo! ${res.summary.restockedCount} repuestos, ${res.summary.createdCount} creados.`
      );
    }
    $("cart-results").classList.add("hidden");
    $("commit-immediate-chk").checked = false;
    $("commit-cart-btn").textContent = "Confirmar como Pendiente de Llegada";
    state.cartItems = [];
    state.restockSuggestions = []; // invalidar cache de reposición
    await fetchPendingPurchases();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("commit-cart-btn").disabled = false;
  }
});

// ── TAB 2: Reposición -> Carrito del Proveedor (Fase 3) ──────────────────────
async function fetchRestockSuggestions() {
  if (!state.token) {
    showToast("Iniciá sesión primero.", "error");
    return;
  }

  try {
    $("refresh-restock-btn").disabled = true;
    let domainParam = "";
    if ($("filter-domain-only").checked) {
      const tab = await getActiveTab().catch(() => null);
      if (tab?.url) {
        domainParam = new URL(tab.url).hostname.replace(/^www\./i, "").toLowerCase();
      }
    }

    const qs = new URLSearchParams({
      storeId: state.storeId || "",
      onlyLow: "true",
      ...(domainParam ? { domain: domainParam } : {}),
    });

    const data = await apiFetch(`/api/supplier-sync/restock-suggestions?${qs.toString()}`);
    state.restockSuggestions = (data.suggestions || []).map((s) => ({
      ...s,
      selected: Boolean(s.supplierProductUrl || s.supplierSku || s.supplierVariantId),
      orderQty: s.suggestedQty,
    }));

    renderRestockList();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("refresh-restock-btn").disabled = false;
  }
}

function buildRestockItemCard(s, idx) {
  const card = document.createElement("div");
  card.className = "item-card";
  const linked = Boolean(s.supplierProductUrl || s.supplierSku || s.supplierVariantId);
  const badgeClass =
    s.priority === "critico"
      ? "badge-critico"
      : s.priority === "alto"
      ? "badge-alto"
      : "badge-medio";

  card.innerHTML = `
    <div class="item-top">
      <input type="checkbox" data-idx="${idx}" class="restock-chk" ${
        s.selected ? "checked" : ""
      } style="margin-top:4px" />
      <div style="flex:1;min-width:0">
        <div class="item-title">${escapeHtml(s.name)}</div>
        <div style="display:flex;gap:6px;align-items:center;margin-top:3px;flex-wrap:wrap">
          <span class="badge ${badgeClass}">${s.priority.toUpperCase()}</span>
          <span style="font-size:11px;color:#64748b">Stock: ${s.currentStock} · ${s.dailyVelocity}/día</span>
        </div>
        <div style="font-size:11px;margin-top:3px;color:${linked ? "#059669" : "#b45309"}">
          ${linked ? `Vinculado (${escapeHtml(s.supplierDomain || s.supplierSku)})` : "Sin link/SKU de proveedor"}
        </div>
      </div>
      <input type="number" min="1" data-idx="${idx}" class="restock-qty" value="${s.orderQty}" style="width:58px;height:30px;text-align:center" />
    </div>
  `;
  return card;
}

function populateRestockCategoryFilter() {
  const sel = $("restock-category-filter");
  if (!sel) return;
  const cats = Array.from(
    new Set(
      state.restockSuggestions.map((s) => (s.category || "").trim() || "Sin categoría")
    )
  ).sort((a, b) => a.localeCompare(b, "es"));

  const current = state.restockCategoryFilter;
  sel.innerHTML =
    `<option value="all">Todas las categorías (${state.restockSuggestions.length})</option>` +
    cats
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join("");

  if (current !== "all" && cats.includes(current)) {
    sel.value = current;
  } else {
    state.restockCategoryFilter = "all";
    sel.value = "all";
  }
}

function renderRestockList() {
  const listEl = $("restock-list");
  listEl.innerHTML = "";
  populateRestockCategoryFilter();

  if (!state.restockSuggestions.length) {
    listEl.innerHTML =
      `<div class="card"><p class="hint" style="margin:0">No hay productos bajos de stock para reponer.</p></div>`;
    $("restock-actions").classList.add("hidden");
    return;
  }

  $("restock-actions").classList.remove("hidden");

  const groupByCat = $("restock-group-by-cat")?.checked ?? true;
  const filterCat = state.restockCategoryFilter || "all";

  const entries = state.restockSuggestions
    .map((s, idx) => ({
      s,
      idx,
      category: (s.category || "").trim() || "Sin categoría",
    }))
    .filter((e) => filterCat === "all" || e.category === filterCat);

  if (!entries.length) {
    listEl.innerHTML =
      `<div class="card"><p class="hint" style="margin:0">No hay productos en esta categoría.</p></div>`;
    return;
  }

  if (groupByCat) {
    const groups = new Map();
    for (const entry of entries) {
      if (!groups.has(entry.category)) groups.set(entry.category, []);
      groups.get(entry.category).push(entry);
    }

    const sortedCats = Array.from(groups.keys()).sort((a, b) =>
      a.localeCompare(b, "es")
    );

    for (const catName of sortedCats) {
      const groupEntries = groups.get(catName);
      const allSelected = groupEntries.every((e) => e.s.selected);
      const totalUnits = groupEntries.reduce((acc, e) => acc + (e.s.orderQty || 0), 0);

      const details = document.createElement("details");
      details.open = true;
      details.className = "category-group";

      const summary = document.createElement("summary");
      summary.className = "category-group-header";
      summary.innerHTML = `
        <span style="display:flex;align-items:center;gap:6px">
          <input type="checkbox" class="restock-group-chk" data-cat="${escapeHtml(catName)}" ${
        allSelected ? "checked" : ""
      } />
          📁 ${escapeHtml(catName)}
        </span>
        <span class="category-group-meta">${groupEntries.length} prod. · ${totalUnits} u.</span>
      `;
      details.appendChild(summary);

      const body = document.createElement("div");
      body.className = "category-group-body";
      for (const entry of groupEntries) {
        body.appendChild(buildRestockItemCard(entry.s, entry.idx));
      }
      details.appendChild(body);
      listEl.appendChild(details);
    }

    listEl.querySelectorAll(".restock-group-chk").forEach((chk) => {
      chk.addEventListener("click", (e) => {
        e.stopPropagation();
      });
      chk.addEventListener("change", (e) => {
        const cat = e.target.dataset.cat;
        const checked = e.target.checked;
        state.restockSuggestions.forEach((s) => {
          if (((s.category || "").trim() || "Sin categoría") === cat) {
            s.selected = checked;
          }
        });
        renderRestockList();
      });
    });
  } else {
    for (const entry of entries) {
      listEl.appendChild(buildRestockItemCard(entry.s, entry.idx));
    }
  }

  listEl.querySelectorAll(".restock-chk").forEach((el) => {
    el.addEventListener("change", (e) => {
      state.restockSuggestions[Number(e.target.dataset.idx)].selected = e.target.checked;
    });
  });

  listEl.querySelectorAll(".restock-qty").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.restockSuggestions[Number(e.target.dataset.idx)].orderQty = Math.max(
        1,
        parseInt(e.target.value, 10) || 1
      );
    });
  });
}

$("refresh-restock-btn").addEventListener("click", fetchRestockSuggestions);
$("filter-domain-only").addEventListener("change", fetchRestockSuggestions);
$("restock-category-filter").addEventListener("change", (e) => {
  state.restockCategoryFilter = e.target.value;
  renderRestockList();
});
$("restock-group-by-cat").addEventListener("change", renderRestockList);

$("push-to-cart-btn").addEventListener("click", async () => {
  const chosen = state.restockSuggestions
    .filter((s) => s.selected && s.orderQty > 0)
    .map((s) => ({
      productId: s.productId,
      name: s.name,
      quantity: s.orderQty,
      supplierProductUrl: s.supplierProductUrl,
      supplierSku: s.supplierSku,
      supplierVariantId: s.supplierVariantId,
    }));

  if (!chosen.length) {
    showToast("Seleccioná al menos un producto para agregar.", "error");
    return;
  }

  try {
    $("push-to-cart-btn").disabled = true;
    const tab = await getActiveTab();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageAddItemsToCart,
      args: [chosen],
    });

    const box = $("push-results");
    box.classList.remove("hidden");
    box.innerHTML = "";

    let addedCount = 0;
    for (const r of result?.results || []) {
      if (r.status === "added") addedCount += 1;
      const line = document.createElement("div");
      if (r.status === "manual_open" && r.url) {
        line.innerHTML = `• <strong>${escapeHtml(r.name)}</strong> (${r.quantity} u.): <a href="${escapeHtml(r.url)}" target="_blank" style="color:#2563eb">Abrir ficha</a>`;
      } else {
        line.textContent = `• ${r.name}: ${r.message}`;
      }
      box.appendChild(line);
    }

    showToast(
      addedCount > 0
        ? `Se agregaron ${addedCount} producto(s) al carrito. Recargá la página si no ves el número actualizado.`
        : "Algunos productos requieren abrir la ficha para confirmar."
    );
  } catch (err) {
    showToast(err.message || "Error al cargar el carrito.", "error");
  } finally {
    $("push-to-cart-btn").disabled = false;
  }
});

// ── TAB 3: Capturar Producto Actual & Selectores ─────────────────────────────
$("capture-product-btn").addEventListener("click", async () => {
  if (!state.token) {
    showToast("Iniciá sesión primero.", "error");
    return;
  }
  try {
    $("capture-product-btn").disabled = true;
    const tab = await getActiveTab();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: pageCaptureCurrentProduct,
    });

    if (!result?.item?.name) {
      showToast("No se pudo detectar un producto en esta página.", "error");
      return;
    }

    // Match contra catálogo para poblar dropdown de existentes y categorías
    const matchRes = await apiFetch("/api/supplier-sync/match", {
      method: "POST",
      body: JSON.stringify({
        storeId: state.storeId,
        supplierDomain: result.domain,
        supplierName: result.domain,
        items: [result.item],
      }),
    });

    state.categories = matchRes.categories || [];
    state.catalogOptions = matchRes.catalogOptions || [];
    syncCategoryDatalist();
    state.capturedProduct = {
      ...result.item,
      domain: result.domain,
    };

    const prev = $("captured-preview");
    prev.innerHTML = `
      ${
        result.item.imageUrl
          ? `<img src="${result.item.imageUrl}" class="item-img" />`
          : ""
      }
      <div style="font-size:11px;color:#475569;min-width:0;overflow:hidden;text-overflow:ellipsis">
        <strong>${escapeHtml(result.domain)}</strong><br/>
        ${escapeHtml(result.item.sku ? `SKU: ${result.item.sku}` : result.item.productUrl)}
      </div>
    `;

    $("cap-name").value = result.item.name;
    $("cap-cost").value = result.item.unitCost || 0;
    $("cap-qty").value = 1;
    $("cap-category").value = state.categories[0] || "General";

    const exSel = $("cap-existing-id");
    exSel.innerHTML = state.catalogOptions
      .map(
        (p) =>
          `<option value="${p._id}">${escapeHtml(p.name)} (${escapeHtml(p.code)})</option>`
      )
      .join("");

    const matchedRow = matchRes.items?.[0];
    if (matchedRow?.matchedProduct?._id) {
      exSel.value = matchedRow.matchedProduct._id;
    }

    $("captured-card").classList.remove("hidden");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("capture-product-btn").disabled = false;
  }
});

$("cap-action").addEventListener("change", (e) => {
  const act = e.target.value;
  $("cap-existing-wrap").classList.toggle("hidden", act !== "restock");
  $("cap-new-fields").classList.toggle("hidden", act === "restock");
});

$("save-captured-btn").addEventListener("click", async () => {
  if (!state.capturedProduct) return;

  const action = $("cap-action").value;
  const qty = Math.max(1, parseInt($("cap-qty").value, 10) || 1);
  const cost = Math.max(0, parseFloat($("cap-cost").value) || 0);
  const margin = Math.max(0, parseFloat($("cap-margin").value) || 0);

  const immediate = $("cap-immediate-chk")?.checked ?? false;

  try {
    $("save-captured-btn").disabled = true;
    const res = await apiFetch("/api/supplier-sync/commit", {
      method: "POST",
      body: JSON.stringify({
        storeId: state.storeId,
        mode: immediate ? "immediate" : "pending",
        supplierName: state.capturedProduct.domain,
        supplierDomain: state.capturedProduct.domain,
        items: [
          {
            action,
            productId: action === "restock" ? $("cap-existing-id").value : undefined,
            name: $("cap-name").value.trim(),
            quantity: qty,
            unitCost: cost,
            marginPercentage: margin,
            category: $("cap-category").value.trim() || "General",
            brand: state.capturedProduct.brand || "",
            description: state.capturedProduct.description || "",
            imageUrl: state.capturedProduct.imageUrl || "",
            sku: state.capturedProduct.sku || "",
            variantId: state.capturedProduct.variantId || "",
            productUrl: state.capturedProduct.productUrl || "",
            supplierDomain: state.capturedProduct.domain,
          },
        ],
      }),
    });

    showToast(
      res.mode === "pending"
        ? "Guardado como pendiente de llegada (sin modificar stock todavía)."
        : "Producto guardado y sincronizado en tu sistema."
    );
    $("captured-card").classList.add("hidden");
    $("cap-immediate-chk").checked = false;
    $("save-captured-btn").textContent = "Guardar como Pendiente de Llegada";
    state.capturedProduct = null;
    await fetchPendingPurchases();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("save-captured-btn").disabled = false;
  }
});

$("save-selectors-btn").addEventListener("click", async () => {
  const domain = $("sel-domain")
    .value.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .toLowerCase();
  const rowSelector = $("sel-row").value.trim();

  if (!domain || !rowSelector) {
    showToast("Indicá dominio y selector de fila del carrito.", "error");
    return;
  }

  state.domainSelectors[domain] = {
    rowSelector,
    nameSelector: $("sel-name").value.trim(),
    priceSelector: $("sel-price").value.trim(),
    qtySelector: $("sel-qty").value.trim(),
    priceIsLineTotal: $("sel-line-total").checked,
  };

  await saveStorage();
  showToast(`Selectores guardados para ${domain}.`);
});

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Init
(async function init() {
  await loadStorage();
  updateConnectionUI();
  if (state.token) {
    await loadStores();
    await fetchPendingPurchases();
  }
})();
