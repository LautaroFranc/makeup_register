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
  purchaseHistory: [],
  pendingPurchases: [],
  editingPending: null,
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

async function saveCartDraft() {
  try {
    await chrome.storage.local.set({
      cartDraft: {
        storeId: state.storeId,
        supplier: $("sync-supplier")?.value || "",
        date: $("sync-date")?.value || todayISO(),
        shipping: $("sync-shipping")?.value || "0",
        commission: $("sync-commission")?.value || "0",
        categories: state.categories,
        catalogOptions: state.catalogOptions,
        cartItems: state.cartItems,
      },
    });
  } catch (err) {
    console.warn("No se pudo guardar borrador del carrito:", err);
  }
}

async function clearCartDraft() {
  state.cartItems = [];
  await chrome.storage.local.remove("cartDraft");
  $("cart-items-list").innerHTML = "";
  $("cart-results").classList.add("hidden");
  updateCartControlsState();
}

async function uploadImageFileToSystem(file) {
  if (!file) return null;
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("La imagen supera el límite de 5 MB.");
  }
  const base = state.apiBase.replace(/\/+$/, "");
  const fd = new FormData();
  fd.append("image", file);
  const res = await fetch(`${base}/api/supplier-sync/upload-image`, {
    method: "POST",
    headers: state.token ? { Authorization: `Bearer ${state.token}` } : {},
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success || !data.url) {
    throw new Error(data.error || "No se pudo subir la imagen.");
  }
  return data.url;
}

function updateCartControlsState() {
  const hasItems = state.cartItems.length > 0;
  $("read-cart-btn").textContent = hasItems
    ? "Actualizar lectura (conservar seleccionados)"
    : "Leer Carrito de esta Pestaña";
  $("clear-cart-btn").classList.toggle("hidden", !hasItems);
}

async function loadStorage() {
  const saved = await chrome.storage.local.get([
    "apiBase",
    "token",
    "userName",
    "storeId",
    "domainSelectors",
    "cartDraft",
  ]);
  if (saved.apiBase) state.apiBase = saved.apiBase;
  if (saved.token) state.token = saved.token;
  if (saved.userName) state.userName = saved.userName;
  if (saved.storeId) state.storeId = saved.storeId;
  if (saved.domainSelectors) state.domainSelectors = saved.domainSelectors;

  $("api-base").value = state.apiBase;
  $("sync-date").value = todayISO();

  if (
    saved.cartDraft &&
    Array.isArray(saved.cartDraft.cartItems) &&
    saved.cartDraft.cartItems.length > 0
  ) {
    state.categories = saved.cartDraft.categories || [];
    state.catalogOptions = saved.cartDraft.catalogOptions || [];
    state.cartItems = saved.cartDraft.cartItems;
    $("sync-supplier").value = saved.cartDraft.supplier || "";
    $("sync-date").value = saved.cartDraft.date || todayISO();
    $("sync-shipping").value = saved.cartDraft.shipping || "0";
    $("sync-commission").value = saved.cartDraft.commission || "0";
    $("cart-results").classList.remove("hidden");
    renderCartItems();
    updateCartSummary();
  }
  updateCartControlsState();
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
    if (target === "reorder" && state.token && state.purchaseHistory.length === 0) {
      fetchPurchaseHistoryOrders();
    }
  });
});

$("toggle-settings-btn").addEventListener("click", () => {
  $("settings-panel").classList.toggle("hidden");
});

$("store-select").addEventListener("change", async (e) => {
  state.storeId = e.target.value;
  await saveStorage();
  state.restockSuggestions = [];
  state.purchaseHistory = [];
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

$("sync-shipping").addEventListener("input", () => {
  updateCartSummary();
  saveCartDraft();
});
$("sync-commission").addEventListener("input", () => {
  updateCartSummary();
  saveCartDraft();
});
$("sync-supplier").addEventListener("input", saveCartDraft);
$("sync-date").addEventListener("change", saveCartDraft);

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

  const selectedCatalog =
    state.catalogOptions.find((p) => p._id === item.productId) ||
    item.matchedProduct ||
    null;

  const displayImg = item.incoming.imageUrl || selectedCatalog?.image || "";
  const imgHtml = displayImg
    ? `<img src="${escapeHtml(displayImg)}" class="item-img" />`
    : `<div class="item-img"></div>`;

  let costNoticeHtml = "";
  if (item.action === "restock") {
    const prevBuy = Number(selectedCatalog?.buyPrice) || 0;
    const newCost = Number(item.unitCost) || 0;
    const histBtn = item.productId
      ? `<button type="button" data-pid="${escapeHtml(item.productId)}" data-name="${escapeHtml(selectedCatalog?.name || item.incoming.name)}" class="item-price-history-btn" style="padding:2px 6px;font-size:10px;background:#fff;border:1px solid #cbd5e1;color:#1e40af">Historial</button>`
      : "";

    if (newCost <= 0) {
      costNoticeHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:#fef3c7;color:#92400e;border-radius:6px;padding:5px 8px;font-size:11px">
          <span>⚠ No se detectó precio en la web. Ingresalo arriba.</span>
          <div style="display:flex;gap:4px;align-items:center">
            ${
              prevBuy > 0
                ? `<button type="button" data-idx="${idx}" data-cost="${prevBuy}" class="use-prev-cost-btn" style="padding:2px 6px;font-size:10px;background:#fff;border:1px solid #f59e0b;color:#92400e">Usar $${prevBuy}</button>`
                : ""
            }
            ${histBtn}
          </div>
        </div>
      `;
    } else if (prevBuy > 0 && Math.abs(newCost - prevBuy) >= 0.01) {
      const diffPct = Math.round(((newCost - prevBuy) / prevBuy) * 100);
      const isUp = diffPct > 0;
      costNoticeHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:${
          isUp ? "#fef2f2" : "#ecfdf5"
        };color:${isUp ? "#991b1b" : "#065f46"};border-radius:6px;padding:5px 8px;font-size:11px">
          <span>Costo ant: <strong>$${prevBuy}</strong> → Proveedor: <strong>$${newCost}</strong> <strong>(${
        isUp ? `+${diffPct}%` : `${diffPct}%`
      })</strong></span>
          ${histBtn}
        </div>
      `;
    } else if (prevBuy > 0) {
      costNoticeHtml = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#64748b">
          <span>Costo anterior en catálogo: $${prevBuy}</span>
          ${histBtn}
        </div>
      `;
    } else if (histBtn) {
      costNoticeHtml = `<div style="display:flex;justify-content:flex-end">${histBtn}</div>`;
    }
  }

  card.innerHTML = `
    <div class="item-top">
      ${imgHtml}
      <div style="flex:1;min-width:0">
        <div class="item-title">${escapeHtml(item.incoming.name)}</div>
        <span class="badge ${badgeClass}">${badgeLabel}</span>
        ${
          selectedCatalog
            ? `<span style="font-size:11px;color:#64748b"> Stock actual: ${selectedCatalog.stock}</span>`
            : ""
        }
      </div>
      <button type="button" data-idx="${idx}" class="item-remove-btn" title="Eliminar producto de esta lista" style="background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;border-radius:6px;padding:3px 7px;font-size:11px;font-weight:700;flex-shrink:0">✕</button>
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
        <label>Cantidad / Costo Prov. ($)</label>
        <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:4px">
          <input type="number" min="1" data-idx="${idx}" class="item-qty-inp" value="${item.quantity}" />
          <input type="number" min="0" step="0.01" data-idx="${idx}" class="item-cost-inp" value="${item.unitCost}" />
        </div>
      </div>
    </div>
    ${costNoticeHtml}
  `;

  if (item.action === "restock") {
    const wrap = document.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = "6px";

    const optsHtml = state.catalogOptions
      .map(
        (p) =>
          `<option value="${p._id}" ${
            item.productId === p._id ? "selected" : ""
          }>${escapeHtml(p.name)} (${escapeHtml(p.code || "")}) - Stock: ${p.stock}</option>`
      )
      .join("");
    wrap.innerHTML = `
      <div class="field" style="margin-bottom:0">
        <label>Producto en tu catálogo</label>
        <select data-idx="${idx}" class="item-prod-sel">
          <option value="">-- Elegir producto --</option>
          ${optsHtml}
        </select>
      </div>
      <label class="checkbox-inline" style="font-size:11px">
        <input type="checkbox" data-idx="${idx}" class="item-update-sell-chk" ${
          item.updateSellPrice ? "checked" : ""
        } />
        Actualizar precio de venta (actual: $${Number(selectedCatalog?.sellPrice || 0)})
      </label>
      <div class="field-row ${item.updateSellPrice ? "" : "hidden"}">
        <div class="field" style="margin-bottom:0">
          <label>Margen % sobre costo</label>
          <input type="number" min="0" data-idx="${idx}" class="item-margin-inp" value="${item.marginPercentage}" />
        </div>
        <div class="field" style="margin-bottom:0">
          <label>Nuevo P. Venta ($)</label>
          <input type="number" min="0" step="0.01" data-idx="${idx}" class="item-sell-inp" value="${item.sellPrice}" />
        </div>
      </div>
    `;
    card.appendChild(wrap);
  }

  if (item.action === "create" || item.action === "future") {
    const wrap = document.createElement("div");
    wrap.style.display = "flex";
    wrap.style.flexDirection = "column";
    wrap.style.gap = "6px";
    wrap.innerHTML = `
      <div class="field-row">
        <div class="field" style="margin-bottom:0">
          <label>Categoría</label>
          <input type="text" list="ext-categories-datalist" data-idx="${idx}" class="item-cat-inp" value="${escapeHtml(
      item.category || "General"
    )}" placeholder="Elegir o escribir..." />
        </div>
        <div class="field" style="margin-bottom:0">
          <label>Margen % / P. Venta ($)</label>
          <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:4px">
            <input type="number" min="0" data-idx="${idx}" class="item-margin-inp" value="${item.marginPercentage}" />
            <input type="number" min="0" step="0.01" data-idx="${idx}" class="item-sell-inp" value="${item.sellPrice}" />
          </div>
        </div>
      </div>
      <div class="field" style="margin-bottom:0">
        <label>Imagen (se sube aunque quede pendiente)</label>
        <div class="img-upload-row">
          <input type="text" data-idx="${idx}" class="item-img-inp" value="${escapeHtml(
      item.incoming.imageUrl || ""
    )}" placeholder="https://... o subí archivo" />
          <label class="btn-upload-inline">
            Subir foto
            <input type="file" accept="image/*" data-idx="${idx}" class="item-img-file hidden" />
          </label>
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
      const it = state.cartItems[idx];
      const nextAction = e.target.value;
      it.action = nextAction;
      it.userSelected = true;

      // Si venía pre-matcheado con otro producto y el usuario lo pasa a "Crear nuevo",
      // restaurar el margen por defecto (80%) en vez de heredar el precio del match anterior.
      if (
        (nextAction === "create" || nextAction === "future") &&
        !it.userEditedSellOrMargin &&
        it.matchedProduct
      ) {
        it.marginPercentage = 80;
        it.sellPrice = Number(((Number(it.unitCost) || 0) * 1.8).toFixed(2));
      }

      renderCartItems();
      updateCartSummary();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-qty-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].quantity = Math.max(1, parseInt(e.target.value, 10) || 1);
      state.cartItems[idx].userEditedQty = true;
      updateCartSummary();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-cost-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      const cost = Math.max(0, parseFloat(e.target.value) || 0);
      state.cartItems[idx].unitCost = cost;
      state.cartItems[idx].userEditedCost = true;
      const it = state.cartItems[idx];
      if (it.action !== "restock" || it.updateSellPrice) {
        const m = it.marginPercentage || 80;
        it.sellPrice = Number((cost * (1 + m / 100)).toFixed(2));
        const sellEl = container.querySelector(`.item-sell-inp[data-idx="${idx}"]`);
        if (sellEl) sellEl.value = it.sellPrice;
      }
      updateCartSummary();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".use-prev-cost-btn").forEach((el) => {
    el.addEventListener("click", (e) => {
      const idx = Number(e.target.dataset.idx);
      const prevCost = parseFloat(e.target.dataset.cost) || 0;
      state.cartItems[idx].unitCost = prevCost;
      state.cartItems[idx].userEditedCost = true;
      renderCartItems();
      updateCartSummary();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-update-sell-chk").forEach((el) => {
    el.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.idx);
      const checked = e.target.checked;
      const it = state.cartItems[idx];
      it.updateSellPrice = checked;
      it.userSelected = true;
      if (checked && it.unitCost > 0) {
        const m = it.marginPercentage || 80;
        it.sellPrice = Number((it.unitCost * (1 + m / 100)).toFixed(2));
      }
      renderCartItems();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-prod-sel").forEach((el) => {
    el.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.idx);
      const pid = e.target.value;
      const it = state.cartItems[idx];
      it.productId = pid;
      it.userSelected = true;
      const catProd = state.catalogOptions.find((p) => p._id === pid);
      if (catProd) {
        it.matchedProduct = catProd;
        const sell = Number(catProd.sellPrice) || 0;
        if (sell > 0) {
          it.sellPrice = sell;
          if (it.unitCost > 0) {
            it.marginPercentage = Math.max(
              0,
              Math.round(((sell / it.unitCost) - 1) * 100)
            );
          }
        }
      }
      renderCartItems();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-cat-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].category = e.target.value;
      state.cartItems[idx].userSelected = true;
      saveCartDraft();
    });
    el.addEventListener("change", () => {
      renderCartItems();
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-margin-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      const m = Math.max(0, parseFloat(e.target.value) || 0);
      state.cartItems[idx].marginPercentage = m;
      state.cartItems[idx].userSelected = true;
      state.cartItems[idx].userEditedSellOrMargin = true;
      if (state.cartItems[idx].action === "restock") {
        state.cartItems[idx].updateSellPrice = true;
      }
      const cost = state.cartItems[idx].unitCost || 0;
      state.cartItems[idx].sellPrice = Number((cost * (1 + m / 100)).toFixed(2));
      const sellEl = container.querySelector(`.item-sell-inp[data-idx="${idx}"]`);
      if (sellEl) sellEl.value = state.cartItems[idx].sellPrice;
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-sell-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      const sell = Math.max(0, parseFloat(e.target.value) || 0);
      state.cartItems[idx].sellPrice = sell;
      state.cartItems[idx].userSelected = true;
      state.cartItems[idx].userEditedSellOrMargin = true;
      if (state.cartItems[idx].action === "restock") {
        state.cartItems[idx].updateSellPrice = true;
      }
      const cost = state.cartItems[idx].unitCost || 0;
      if (cost > 0 && sell >= cost) {
        const computedMargin = Math.round(((sell / cost) - 1) * 100);
        state.cartItems[idx].marginPercentage = computedMargin;
        const marginEl = container.querySelector(`.item-margin-inp[data-idx="${idx}"]`);
        if (marginEl) marginEl.value = computedMargin;
      }
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-img-inp").forEach((el) => {
    el.addEventListener("input", (e) => {
      const idx = Number(e.target.dataset.idx);
      state.cartItems[idx].incoming.imageUrl = e.target.value.trim();
      state.cartItems[idx].userEditedImage = true;
      saveCartDraft();
    });
  });

  container.querySelectorAll(".item-img-file").forEach((el) => {
    el.addEventListener("change", async (e) => {
      const idx = Number(e.target.dataset.idx);
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        showToast("Subiendo foto a Cloudinary...");
        const url = await uploadImageFileToSystem(file);
        state.cartItems[idx].incoming.imageUrl = url;
        state.cartItems[idx].userEditedImage = true;
        renderCartItems();
        saveCartDraft();
        showToast("Foto subida y guardada en el producto.");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll(".item-price-history-btn").forEach((el) => {
    el.addEventListener("click", () => {
      const pid = el.dataset.pid;
      const pname = el.dataset.name || "Producto";
      if (pid) openPriceHistoryDrawer(pid, pname);
    });
  });

  container.querySelectorAll(".item-remove-btn").forEach((el) => {
    el.addEventListener("click", async () => {
      const idx = Number(el.dataset.idx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= state.cartItems.length) return;
      state.cartItems.splice(idx, 1);
      if (state.cartItems.length === 0) {
        await clearCartDraft();
      } else {
        renderCartItems();
        updateCartSummary();
        updateCartControlsState();
        await saveCartDraft();
      }
      showToast("Producto eliminado de la lista.");
    });
  });
}

$("cart-category-filter").addEventListener("change", (e) => {
  state.cartCategoryFilter = e.target.value;
  renderCartItems();
});
$("cart-group-by-cat").addEventListener("change", renderCartItems);

function getCartItemIdentityKey(item) {
  const url = String(item?.incoming?.productUrl || "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "")
    .toLowerCase();
  if (url) return `url:${url}`;
  const sku = String(item?.incoming?.sku || "").trim().toLowerCase();
  const varId = String(item?.incoming?.variantId || "").trim().toLowerCase();
  if (sku) return `sku:${sku}::${varId}`;
  return `name:${String(item?.incoming?.name || "").trim().toLowerCase()}`;
}

$("clear-cart-btn").addEventListener("click", async () => {
  if (!state.cartItems.length) return;
  await clearCartDraft();
  showToast("Lista limpiada.");
});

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

    const buildNewCartRow = (row) => {
      const unitCost = Number(row.incoming.unitCost) || 0;
      const isMatched = row.status === "matched";
      const existingSell = Number(row.matchedProduct?.sellPrice) || 0;
      const defaultMargin =
        isMatched && unitCost > 0 && existingSell > 0
          ? Math.max(0, Math.round(((existingSell / unitCost) - 1) * 100))
          : 80;
      const sellPrice =
        isMatched && existingSell > 0
          ? existingSell
          : Number((unitCost * (1 + defaultMargin / 100)).toFixed(2));

      return {
        ...row,
        action: isMatched ? "restock" : "create",
        productId: row.matchedProduct?._id || "",
        quantity: row.incoming.quantity || 1,
        unitCost,
        category: state.categories[0] || "General",
        marginPercentage: defaultMargin,
        sellPrice,
        updateSellPrice: false,
        userSelected: false,
        userEditedQty: false,
        userEditedCost: false,
        userEditedImage: false,
        userEditedSellOrMargin: false,
      };
    };

    // Fusión no destructiva: nunca borra ni pisa los ítems ya leídos o editados
    const existingByKey = new Map();
    state.cartItems.forEach((it, idx) => {
      existingByKey.set(getCartItemIdentityKey(it), idx);
    });

    let addedCount = 0;
    let refreshedCount = 0;
    const mergedList = [...state.cartItems];

    for (const incomingRow of matchRes.items || []) {
      const fresh = buildNewCartRow(incomingRow);
      const key = getCartItemIdentityKey(fresh);
      const existingIdx = existingByKey.get(key);

      if (existingIdx === undefined) {
        existingByKey.set(key, mergedList.length);
        mergedList.push(fresh);
        addedCount += 1;
      } else {
        const prev = mergedList[existingIdx];
        // Conservamos elecciones del usuario (action, productId, categoría, precios, imagen)
        const preservedQty = prev.userEditedQty
          ? prev.quantity
          : fresh.quantity || prev.quantity;
        const preservedCost = prev.userEditedCost
          ? prev.unitCost
          : fresh.unitCost > 0
          ? fresh.unitCost
          : prev.unitCost;
        const preservedImage = prev.userEditedImage
          ? prev.incoming.imageUrl
          : prev.incoming.imageUrl || fresh.incoming.imageUrl;

        mergedList[existingIdx] = {
          ...prev,
          incoming: {
            ...prev.incoming,
            ...fresh.incoming,
            imageUrl: preservedImage,
          },
          quantity: preservedQty,
          unitCost: preservedCost,
          matchedProduct: prev.userSelected
            ? prev.matchedProduct
            : prev.matchedProduct || fresh.matchedProduct,
        };
        refreshedCount += 1;
      }
    }

    state.cartItems = mergedList;
    if (!$("sync-supplier").value.trim()) {
      $("sync-supplier").value = result.domain;
    }
    $("cart-results").classList.remove("hidden");
    renderCartItems();
    updateCartSummary();
    updateCartControlsState();
    await saveCartDraft();

    showToast(
      refreshedCount > 0
        ? `Actualizado: +${addedCount} nuevo(s), ${refreshedCount} conservados sin sobrescribir cambios.`
        : `Leídos ${addedCount} ítem(s) (${result.platform}).`
    );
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
      <div style="display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
          <div style="min-width:0">
            <div class="item-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(
              p.supplier || "Proveedor"
            )}</div>
            <div style="font-size:11px;color:#64748b">${totalUnits} u. (${restockCount} rep. · ${createCount} nuevos) · $${escapeHtml(
      p.totalCost || "0"
    )}</div>
          </div>
        </div>
        <div style="display:flex;gap:4px;justify-content:flex-end;flex-wrap:wrap">
          <button type="button" class="btn-secondary pending-edit-btn" data-id="${escapeHtml(
            p._id
          )}" style="padding:5px 8px;font-size:11px">
            Editar
          </button>
          <button type="button" class="btn-danger pending-del-btn" data-id="${escapeHtml(
            p._id
          )}" style="padding:5px 8px;font-size:11px">
            Eliminar
          </button>
          <button type="button" class="btn-success pending-ok-btn" data-id="${escapeHtml(
            p._id
          )}" style="padding:5px 9px;font-size:11px">
            Dar OK
          </button>
        </div>
      </div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".pending-edit-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const found = state.pendingPurchases.find((p) => p._id === id);
      if (found) await openPendingEditor(found);
    });
  });

  list.querySelectorAll(".pending-del-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      if (btn.dataset.confirm !== "1") {
        btn.dataset.confirm = "1";
        btn.textContent = "¿Confirmar?";
        setTimeout(() => {
          if (btn.isConnected && btn.dataset.confirm === "1") {
            btn.dataset.confirm = "0";
            btn.textContent = "Eliminar";
          }
        }, 3500);
        return;
      }

      try {
        btn.disabled = true;
        btn.textContent = "Borrando...";
        const qs = new URLSearchParams({
          purchaseId: id,
          ...(state.storeId ? { storeId: state.storeId } : {}),
        });
        await apiFetch(`/api/supplier-sync/receive?${qs.toString()}`, {
          method: "DELETE",
        });
        showToast("Pedido pendiente eliminado.");
        if (state.editingPending?._id === id) {
          closePendingEditor();
        }
        await fetchPendingPurchases();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
        btn.dataset.confirm = "0";
        btn.textContent = "Eliminar";
      }
    });
  });

  list.querySelectorAll(".pending-ok-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      try {
        btn.disabled = true;
        btn.textContent = "Aplicando...";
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
        if (state.editingPending?._id === id) {
          closePendingEditor();
        }
        state.restockSuggestions = [];
        state.purchaseHistory = [];
        await fetchPendingPurchases();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Dar OK";
      }
    });
  });
}

function closePendingEditor() {
  state.editingPending = null;
  $("pending-editor-card").classList.add("hidden");
  $("pending-editor-items").innerHTML = "";
}

async function openPendingEditor(purchase) {
  if (!state.catalogOptions.length && state.token) {
    try {
      const m = await apiFetch("/api/supplier-sync/match", {
        method: "POST",
        body: JSON.stringify({
          storeId: state.storeId,
          supplierDomain: purchase.supplier || "",
          items: [{ name: purchase.items?.[0]?.productName || "producto" }],
        }),
      });
      state.categories = m.categories || state.categories;
      state.catalogOptions = m.catalogOptions || state.catalogOptions;
      syncCategoryDatalist();
    } catch {
      // continuar con opciones locales si falla
    }
  }

  state.editingPending = {
    _id: purchase._id,
    supplier: purchase.supplier || "",
    purchaseDate: purchase.purchaseDate
      ? String(purchase.purchaseDate).slice(0, 10)
      : todayISO(),
    shippingCost: purchase.shippingCost || "0",
    commissionCost: purchase.commissionCost || "0",
    items: (purchase.items || []).map((it, idx) => {
      const catMatch = it.productId
        ? state.catalogOptions.find((p) => p._id === it.productId)
        : null;
      return {
        index: idx,
        action: it.pendingAction || (it.productId ? "restock" : "create"),
        productId: it.productId || "",
        name: it.productName || "",
        quantity: Number(it.quantity) || 1,
        unitCost: parseFloat(it.unitCost) || 0,
        sellPrice: parseFloat(it.sellPrice) || 0,
        marginPercentage: it.marginPercentage ?? 80,
        category: it.category || "General",
        brand: it.brand || "",
        imageUrl: it.imageUrl || catMatch?.image || "",
        supplierSku: it.supplierSku || "",
        supplierVariantId: it.supplierVariantId || "",
        supplierProductUrl: it.supplierProductUrl || "",
        supplierDomain: it.supplierDomain || "",
      };
    }),
  };

  $("edit-pending-supplier").value = state.editingPending.supplier;
  $("edit-pending-date").value = state.editingPending.purchaseDate;
  $("edit-pending-shipping").value = state.editingPending.shippingCost;
  $("edit-pending-commission").value = state.editingPending.commissionCost;

  renderPendingEditorItems();
  $("pending-editor-card").classList.remove("hidden");
  $("pending-editor-card").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderPendingEditorItems() {
  const container = $("pending-editor-items");
  if (!container || !state.editingPending) return;
  container.innerHTML = "";
  syncCategoryDatalist();

  state.editingPending.items.forEach((it, idx) => {
    const card = document.createElement("div");
    card.className = `item-card ${
      it.action === "create"
        ? "is-new"
        : it.action === "restock"
        ? "is-matched"
        : ""
    }`;

    if (it.action === "skip") {
      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;opacity:0.75">
          <div style="min-width:0">
            <div style="font-size:12px;font-weight:600;text-decoration:line-through;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(
              it.name || "Producto"
            )}</div>
            <div style="font-size:10px;color:#b91c1c">Se quitará al guardar cambios</div>
          </div>
          <button type="button" data-idx="${idx}" class="btn-secondary ep-undo-btn" style="padding:4px 8px;font-size:11px">Deshacer</button>
        </div>
      `;
      container.appendChild(card);
      return;
    }

    const catMatch = it.productId
      ? state.catalogOptions.find((p) => p._id === it.productId)
      : null;
    const resolvedImg = it.imageUrl || catMatch?.image || "";

    const imgPreview = resolvedImg
      ? `<img src="${escapeHtml(resolvedImg)}" class="item-img" />`
      : `<div class="item-img"></div>`;

    card.innerHTML = `
      <div class="item-top">
        ${imgPreview}
        <div style="flex:1;min-width:0">
          <div class="field" style="margin-bottom:4px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <label style="margin:0">Nombre${
                it.isNewFromCart
                  ? ` <span class="badge" style="background:#dbeafe;color:#1e40af">Nuevo del carrito</span>`
                  : ""
              }</label>
              <button type="button" data-idx="${idx}" class="ep-remove-btn" title="Quitar producto de este pedido" style="background:#fee2e2;color:#b91c1c;border:1px solid #fecaca;border-radius:6px;padding:1px 6px;font-size:10px;font-weight:700">✕ Quitar</button>
            </div>
            <input type="text" data-idx="${idx}" class="ep-name" value="${escapeHtml(
      it.name
    )}" />
          </div>
          <div class="field-row">
            <div class="field" style="margin-bottom:0">
              <label>Acción</label>
              <select data-idx="${idx}" class="ep-action">
                <option value="restock" ${it.action === "restock" ? "selected" : ""}>Reponer</option>
                <option value="create" ${it.action === "create" ? "selected" : ""}>Crear nuevo</option>
                <option value="skip" ${it.action === "skip" ? "selected" : ""}>Quitar</option>
              </select>
            </div>
            <div class="field" style="margin-bottom:0">
              <label>Cant. / Costo ($)</label>
              <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:4px">
                <input type="number" min="1" data-idx="${idx}" class="ep-qty" value="${it.quantity}" />
                <input type="number" min="0" step="0.01" data-idx="${idx}" class="ep-cost" value="${it.unitCost}" />
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    if (it.action === "restock") {
      const wrap = document.createElement("div");
      wrap.className = "field-row";
      const opts = state.catalogOptions
        .map(
          (p) =>
            `<option value="${p._id}" ${
              it.productId === p._id ? "selected" : ""
            }>${escapeHtml(p.name)} (${escapeHtml(p.code || "")})</option>`
        )
        .join("");
      wrap.innerHTML = `
        <div class="field" style="margin-bottom:0">
          <label>Producto catálogo</label>
          <select data-idx="${idx}" class="ep-prod">
            <option value="">-- Elegir --</option>
            ${opts}
          </select>
        </div>
        <div class="field" style="margin-bottom:0">
          <label>Nuevo P. Venta ($ opcional)</label>
          <div style="display:flex;gap:4px;align-items:center">
            <input type="number" min="0" step="0.01" data-idx="${idx}" class="ep-sell" value="${it.sellPrice}" style="flex:1" />
            ${
              it.productId
                ? `<button type="button" data-pid="${escapeHtml(it.productId)}" data-name="${escapeHtml(it.name)}" class="btn-secondary ep-price-history-btn" style="padding:5px 7px;font-size:10px;white-space:nowrap">Historial</button>`
                : ""
            }
          </div>
        </div>
      `;
      card.appendChild(wrap);
    } else if (it.action === "create") {
      const wrap = document.createElement("div");
      wrap.style.display = "flex";
      wrap.style.flexDirection = "column";
      wrap.style.gap = "6px";
      wrap.innerHTML = `
        <div class="field-row">
          <div class="field" style="margin-bottom:0">
            <label>Categoría</label>
            <input type="text" list="ext-categories-datalist" data-idx="${idx}" class="ep-cat" value="${escapeHtml(
        it.category || "General"
      )}" />
          </div>
          <div class="field" style="margin-bottom:0">
            <label>Precio Venta ($)</label>
            <input type="number" min="0" step="0.01" data-idx="${idx}" class="ep-sell" value="${it.sellPrice}" />
          </div>
        </div>
        <div class="field" style="margin-bottom:0">
          <label>Imagen (URL o subir archivo)</label>
          <div class="img-upload-row">
            <input type="text" data-idx="${idx}" class="ep-img" value="${escapeHtml(
        it.imageUrl || ""
      )}" placeholder="https://..." />
            <label class="btn-upload-inline">
              Subir foto
              <input type="file" accept="image/*" data-idx="${idx}" class="ep-img-file hidden" />
            </label>
          </div>
        </div>
      `;
      card.appendChild(wrap);
    }

    container.appendChild(card);
  });

  container.querySelectorAll(".ep-name").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].name = e.target.value;
    });
  });
  container.querySelectorAll(".ep-action").forEach((el) => {
    el.addEventListener("change", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].action = e.target.value;
      renderPendingEditorItems();
    });
  });
  container.querySelectorAll(".ep-qty").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].quantity = Math.max(
        1,
        parseInt(e.target.value, 10) || 1
      );
    });
  });
  container.querySelectorAll(".ep-cost").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].unitCost = Math.max(
        0,
        parseFloat(e.target.value) || 0
      );
    });
  });
  container.querySelectorAll(".ep-prod").forEach((el) => {
    el.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.idx);
      const pid = e.target.value;
      state.editingPending.items[idx].productId = pid;
      const found = state.catalogOptions.find((p) => p._id === pid);
      if (found) {
        state.editingPending.items[idx].name = found.name;
        if (found.image) {
          state.editingPending.items[idx].imageUrl = found.image;
        }
        if (!state.editingPending.items[idx].sellPrice) {
          state.editingPending.items[idx].sellPrice = Number(found.sellPrice) || 0;
        }
        renderPendingEditorItems();
      }
    });
  });
  container.querySelectorAll(".ep-cat").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].category = e.target.value;
    });
  });
  container.querySelectorAll(".ep-sell").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].sellPrice = Math.max(
        0,
        parseFloat(e.target.value) || 0
      );
    });
  });
  container.querySelectorAll(".ep-img").forEach((el) => {
    el.addEventListener("input", (e) => {
      state.editingPending.items[Number(e.target.dataset.idx)].imageUrl = e.target.value.trim();
    });
  });
  container.querySelectorAll(".ep-img-file").forEach((el) => {
    el.addEventListener("change", async (e) => {
      const idx = Number(e.target.dataset.idx);
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        showToast("Subiendo foto a Cloudinary...");
        const url = await uploadImageFileToSystem(file);
        state.editingPending.items[idx].imageUrl = url;
        renderPendingEditorItems();
        showToast("Foto subida. Recordá guardar los cambios.");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll(".ep-price-history-btn").forEach((el) => {
    el.addEventListener("click", () => {
      const pid = el.dataset.pid;
      const pname = el.dataset.name || "Producto";
      if (pid) openPriceHistoryDrawer(pid, pname);
    });
  });

  container.querySelectorAll(".ep-remove-btn").forEach((el) => {
    el.addEventListener("click", () => {
      const idx = Number(el.dataset.idx);
      const target = state.editingPending.items[idx];
      if (!target) return;
      target._prevAction = target.action;
      target.action = "skip";
      renderPendingEditorItems();
    });
  });

  container.querySelectorAll(".ep-undo-btn").forEach((el) => {
    el.addEventListener("click", () => {
      const idx = Number(el.dataset.idx);
      const target = state.editingPending.items[idx];
      if (!target) return;
      target.action = target._prevAction || (target.productId ? "restock" : "create");
      renderPendingEditorItems();
    });
  });
}

function buildPendingEditPayload() {
  return {
    purchaseId: state.editingPending._id,
    storeId: state.storeId,
    supplier: $("edit-pending-supplier").value.trim(),
    purchaseDate: $("edit-pending-date").value || todayISO(),
    shippingCost: parseFloat($("edit-pending-shipping").value) || 0,
    commissionCost: parseFloat($("edit-pending-commission").value) || 0,
    items: state.editingPending.items.map((it) => ({
      index: it.index,
      action: it.action,
      productId: it.productId || undefined,
      name: it.name.trim(),
      quantity: it.quantity,
      unitCost: it.unitCost,
      sellPrice: it.sellPrice > 0 ? it.sellPrice : undefined,
      marginPercentage: it.marginPercentage,
      category: it.category.trim() || "General",
      brand: it.brand || "",
      imageUrl: it.imageUrl || "",
      sku: it.supplierSku || undefined,
      variantId: it.supplierVariantId || undefined,
      productUrl: it.supplierProductUrl || undefined,
      supplierDomain: it.supplierDomain || undefined,
      updateBuyPrice: true,
    })),
  };
}

function collectPendingItemKeys(it) {
  const keys = [];
  const url = String(it.supplierProductUrl || it.productUrl || "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "")
    .toLowerCase();
  if (url) keys.push(`url:${url}`);
  const sku = String(it.supplierSku || it.sku || "").trim().toLowerCase();
  const varId = String(it.supplierVariantId || it.variantId || "").trim().toLowerCase();
  if (sku) keys.push(`sku:${sku}::${varId}`);
  if (it.productId) keys.push(`pid:${String(it.productId).trim()}`);
  const nameKey = String(it.name || "").trim().toLowerCase();
  if (nameKey) keys.push(`name:${nameKey}`);
  return keys;
}

$("merge-cart-to-pending-btn")?.addEventListener("click", async () => {
  if (!state.editingPending) return;
  if (!state.token) {
    showToast("Iniciá sesión primero.", "error");
    return;
  }

  const btn = $("merge-cart-to-pending-btn");
  try {
    btn.disabled = true;
    btn.textContent = "Leyendo carrito...";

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
        "No se encontraron ítems en el carrito de esta pestaña.",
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

    state.categories = matchRes.categories || state.categories;
    state.catalogOptions = matchRes.catalogOptions || state.catalogOptions;
    syncCategoryDatalist();

    // Indexar todos los ítems ya dentro del pedido pendiente para NO modificarlos
    const existingKeys = new Set();
    for (const existing of state.editingPending.items) {
      for (const k of collectPendingItemKeys(existing)) {
        existingKeys.add(k);
      }
    }

    let addedCount = 0;
    let skippedExisting = 0;

    for (const row of matchRes.items || []) {
      const incoming = row.incoming || {};
      const candidateKeys = collectPendingItemKeys({
        supplierProductUrl: incoming.productUrl,
        supplierSku: incoming.sku,
        supplierVariantId: incoming.variantId,
        productId: row.matchedProduct?._id || "",
        name: row.matchedProduct?.name || incoming.name || "",
      });
      // También chequeamos el nombre crudo venido del proveedor
      const rawName = String(incoming.name || "").trim().toLowerCase();
      if (rawName) candidateKeys.push(`name:${rawName}`);

      const alreadyInside = candidateKeys.some((k) => existingKeys.has(k));
      if (alreadyInside) {
        skippedExisting += 1;
        continue;
      }

      const unitCost = Number(incoming.unitCost) || 0;
      const isMatched = row.status === "matched" && Boolean(row.matchedProduct?._id);
      const existingSell = Number(row.matchedProduct?.sellPrice) || 0;
      const defaultMargin =
        isMatched && unitCost > 0 && existingSell > 0
          ? Math.max(0, Math.round(((existingSell / unitCost) - 1) * 100))
          : 80;
      const sellPrice = isMatched
        ? 0
        : Number((unitCost * (1 + defaultMargin / 100)).toFixed(2));

      const newItem = {
        index: state.editingPending.items.length,
        action: isMatched ? "restock" : "create",
        productId: row.matchedProduct?._id || "",
        name: isMatched ? row.matchedProduct.name : incoming.name || "Producto nuevo",
        quantity: Math.max(1, Number(incoming.quantity) || 1),
        unitCost,
        sellPrice,
        marginPercentage: defaultMargin,
        category: state.categories[0] || "General",
        brand: incoming.brand || "",
        imageUrl: incoming.imageUrl || row.matchedProduct?.image || "",
        supplierSku: incoming.sku || "",
        supplierVariantId: incoming.variantId || "",
        supplierProductUrl: incoming.productUrl || "",
        supplierDomain: incoming.supplierDomain || result.domain || "",
        isNewFromCart: true,
      };

      state.editingPending.items.push(newItem);
      for (const k of collectPendingItemKeys(newItem)) {
        existingKeys.add(k);
      }
      if (rawName) existingKeys.add(`name:${rawName}`);
      addedCount += 1;
    }

    renderPendingEditorItems();
    showToast(
      addedCount > 0
        ? `Se agregaron ${addedCount} producto(s) nuevo(s) del carrito (${skippedExisting} ya estaban y no se tocaron). Recordá guardar cambios.`
        : `Los ${skippedExisting} producto(s) del carrito ya estaban en este pedido y se mantuvieron sin cambios.`
    );
  } catch (err) {
    showToast(err.message || "No se pudo actualizar desde el carrito.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "+ Agregar nuevos del carrito (sin cambiar los actuales)";
  }
});

$("close-pending-edit-btn").addEventListener("click", closePendingEditor);

$("save-pending-edit-btn").addEventListener("click", async () => {
  if (!state.editingPending) return;
  try {
    $("save-pending-edit-btn").disabled = true;
    await apiFetch("/api/supplier-sync/receive", {
      method: "PATCH",
      body: JSON.stringify(buildPendingEditPayload()),
    });
    showToast("Pedido pendiente actualizado (sin modificar stock todavía).");
    closePendingEditor();
    await fetchPendingPurchases();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("save-pending-edit-btn").disabled = false;
  }
});

$("ok-pending-edit-btn").addEventListener("click", async () => {
  if (!state.editingPending) return;
  try {
    $("ok-pending-edit-btn").disabled = true;
    const res = await apiFetch("/api/supplier-sync/receive", {
      method: "POST",
      body: JSON.stringify(buildPendingEditPayload()),
    });
    showToast(
      `¡Llegada confirmada! ${res.summary.restockedCount} repuestos y ${res.summary.createdCount} nuevos en stock.`
    );
    closePendingEditor();
    state.restockSuggestions = [];
    await fetchPendingPurchases();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    $("ok-pending-edit-btn").disabled = false;
  }
});

$("delete-pending-edit-btn").addEventListener("click", async () => {
  if (!state.editingPending) return;
  const delBtn = $("delete-pending-edit-btn");
  if (delBtn.dataset.confirm !== "1") {
    delBtn.dataset.confirm = "1";
    delBtn.textContent = "¿Confirmar eliminar?";
    setTimeout(() => {
      if (delBtn.dataset.confirm === "1") {
        delBtn.dataset.confirm = "0";
        delBtn.textContent = "Eliminar Pendiente";
      }
    }, 3500);
    return;
  }

  try {
    delBtn.disabled = true;
    const qs = new URLSearchParams({
      purchaseId: state.editingPending._id,
      ...(state.storeId ? { storeId: state.storeId } : {}),
    });
    await apiFetch(`/api/supplier-sync/receive?${qs.toString()}`, {
      method: "DELETE",
    });
    showToast("Pedido pendiente eliminado.");
    closePendingEditor();
    await fetchPendingPurchases();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    delBtn.disabled = false;
    delBtn.dataset.confirm = "0";
    delBtn.textContent = "Eliminar Pendiente";
  }
});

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
        sellPrice:
          it.action === "restock" && !it.updateSellPrice ? undefined : it.sellPrice,
        updateBuyPrice: it.unitCost > 0,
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
    await clearCartDraft();
    state.restockSuggestions = []; // invalidar cache de reposición
    state.purchaseHistory = [];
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
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px">
          <span style="font-size:11px;color:${linked ? "#059669" : "#b45309"}">
            ${linked ? `Vinculado (${escapeHtml(s.supplierDomain || s.supplierSku)})` : "Sin link/SKU"} · $${Number(s.lastSupplierPrice || s.buyPrice || 0)}
          </span>
          <button type="button" data-pid="${escapeHtml(s.productId)}" data-name="${escapeHtml(s.name)}" class="btn-secondary restock-history-btn" style="padding:2px 6px;font-size:10px">Historial</button>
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

  listEl.querySelectorAll(".restock-history-btn").forEach((el) => {
    el.addEventListener("click", () => {
      const pid = el.dataset.pid;
      const pname = el.dataset.name || "Producto";
      if (pid) openPriceHistoryDrawer(pid, pname);
    });
  });
}

$("close-price-history-btn")?.addEventListener("click", () => {
  $("price-history-card")?.classList.add("hidden");
});

async function openPriceHistoryDrawer(productId, fallbackName) {
  const card = $("price-history-card");
  const titleEl = $("price-history-title");
  const subEl = $("price-history-subtitle");
  const statsEl = $("price-history-stats");
  const listEl = $("price-history-list");
  if (!card || !statsEl || !listEl) return;

  titleEl.textContent = `Historial: ${fallbackName || "Producto"}`;
  subEl.textContent = "Cargando registros...";
  statsEl.innerHTML = "";
  listEl.innerHTML = "";
  card.classList.remove("hidden");
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });

  try {
    const qs = new URLSearchParams({
      productId,
      ...(state.storeId ? { storeId: state.storeId } : {}),
    });
    const data = await apiFetch(`/api/supplier-sync/price-history?${qs.toString()}`);
    const entries = data.entries || [];
    const st = data.stats || {};
    const prod = data.product;

    if (prod?.name) {
      titleEl.textContent = `Historial: ${prod.name}`;
    }
    subEl.textContent = entries.length
      ? `${entries.length} registro(s) · Venta actual: $${Number(prod?.sellPrice || 0)}`
      : "Todavía no hay registros para este producto.";

    if (entries.length > 0) {
      const totPct = Number(st.totalChangePercent) || 0;
      const pctColor = totPct > 0 ? "#dc2626" : totPct < 0 ? "#059669" : "#475569";
      statsEl.innerHTML = `
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px">
          <div style="font-size:10px;color:#64748b">Mín / Máx</div>
          <div style="font-size:11px;font-weight:700">$${st.minCost || 0} / $${st.maxCost || 0}</div>
        </div>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px">
          <div style="font-size:10px;color:#64748b">Promedio</div>
          <div style="font-size:11px;font-weight:700">$${st.avgCost || 0}</div>
        </div>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px">
          <div style="font-size:10px;color:#64748b">Acumulado</div>
          <div style="font-size:11px;font-weight:700;color:${pctColor}">${totPct > 0 ? `+${totPct}%` : `${totPct}%`}</div>
        </div>
      `;

      const sourceLabel = {
        compra: "Compra",
        carrito_web: "Carrito web",
        manual: "Manual",
      };

      entries.forEach((e) => {
        const pct = Number(e.changePercent) || 0;
        const badgeBg = pct > 0 ? "#fee2e2" : pct < 0 ? "#dcfce7" : "#f1f5f9";
        const badgeFg = pct > 0 ? "#991b1b" : pct < 0 ? "#166534" : "#475569";
        const dateStr = e.recordedAt
          ? new Date(e.recordedAt).toLocaleDateString("es-AR")
          : "";

        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;justify-content:space-between;align-items:center;gap:8px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;font-size:11px";
        row.innerHTML = `
          <div style="min-width:0">
            <div style="font-weight:600;color:#0f172a">${escapeHtml(dateStr)} · ${escapeHtml(
          sourceLabel[e.source] || "Compra"
        )}</div>
            <div style="font-size:10px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(
              e.supplierName || e.supplierDomain || "Proveedor"
            )}${e.notes ? ` · ${escapeHtml(e.notes)}` : ""}</div>
          </div>
          <div style="text-align:right;flex-shrink:0">
            <div>
              ${
                e.previousCost
                  ? `<span style="color:#94a3b8;text-decoration:line-through;margin-right:4px">$${e.previousCost}</span>`
                  : ""
              }
              <strong>$${e.unitCost}</strong>
            </div>
            <span style="display:inline-block;padding:1px 5px;border-radius:999px;font-size:10px;font-weight:700;background:${badgeBg};color:${badgeFg}">
              ${pct > 0 ? `+${pct}%` : `${pct}%`}
            </span>
          </div>
        `;
        listEl.appendChild(row);
      });
    }
  } catch (err) {
    subEl.textContent = err.message || "Error al consultar el historial.";
  }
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

// ── TAB 3 (Recomprar): Historial de Compras -> Carrito del Proveedor ─────────
async function fetchPurchaseHistoryOrders() {
  if (!state.token) {
    showToast("Iniciá sesión primero.", "error");
    return;
  }

  try {
    if ($("refresh-reorder-btn")) $("refresh-reorder-btn").disabled = true;
    const qs = new URLSearchParams({
      ...(state.storeId ? { storeId: state.storeId } : {}),
      days: "365",
    });
    const data = await apiFetch(`/api/expenses/purchases?${qs.toString()}`);

    state.purchaseHistory = (data.purchases || []).map((p) => ({
      ...p,
      draftItems: (p.items || []).map((it) => {
        const hasLink = Boolean(
          it.supplierProductUrl || it.supplierSku || it.supplierVariantId
        );
        return {
          productId: it.productId || "",
          name: it.productName || "Producto",
          quantity: Math.max(1, Number(it.quantity) || 1),
          unitCost: parseFloat(it.unitCost) || 0,
          imageUrl: it.imageUrl || "",
          supplierDomain: it.supplierDomain || "",
          supplierProductUrl: it.supplierProductUrl || "",
          supplierSku: it.supplierSku || "",
          supplierVariantId: it.supplierVariantId || "",
          hasLink,
          selected: hasLink || Boolean(p.supplier),
        };
      }),
    }));

    await renderPurchaseHistoryOrders();
  } catch (err) {
    showToast(err.message || "Error al cargar historial de compras.", "error");
  } finally {
    if ($("refresh-reorder-btn")) $("refresh-reorder-btn").disabled = false;
  }
}

async function renderPurchaseHistoryOrders() {
  const listEl = $("reorder-list");
  if (!listEl) return;
  listEl.innerHTML = "";

  const search = ($("reorder-search")?.value || "").trim().toLowerCase();
  const domainOnly = $("reorder-domain-only")?.checked ?? false;
  let activeDomain = "";
  if (domainOnly) {
    const tab = await getActiveTab().catch(() => null);
    if (tab?.url) {
      try {
        activeDomain = new URL(tab.url).hostname.replace(/^www\./i, "").toLowerCase();
      } catch {
        activeDomain = "";
      }
    }
  }

  const filtered = state.purchaseHistory
    .map((p, pIdx) => ({ p, pIdx }))
    .filter(({ p }) => {
      if (activeDomain) {
        const supLower = (p.supplier || "").toLowerCase();
        const matchesSupplier =
          supLower.includes(activeDomain) || activeDomain.includes(supLower);
        const matchesItemDomain = (p.draftItems || []).some(
          (it) =>
            it.supplierDomain &&
            (it.supplierDomain.includes(activeDomain) ||
              activeDomain.includes(it.supplierDomain))
        );
        if (!matchesSupplier && !matchesItemDomain) return false;
      }
      if (!search) return true;
      const inSup = (p.supplier || "").toLowerCase().includes(search);
      const inItems = (p.draftItems || []).some((it) =>
        it.name.toLowerCase().includes(search)
      );
      return inSup || inItems;
    });

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="card">
        <p class="hint" style="margin:0">No hay compras registradas con estos filtros todavía.</p>
      </div>
    `;
    return;
  }

  filtered.forEach(({ p, pIdx }) => {
    const card = document.createElement("div");
    card.className = "item-card";

    const dateStr = p.purchaseDate
      ? new Date(p.purchaseDate).toLocaleDateString("es-AR")
      : "";
    const totalUnits = p.draftItems.reduce((sum, it) => sum + (it.quantity || 1), 0);
    const linkedCount = p.draftItems.filter((it) => it.hasLink).length;
    const isPending = p.status === "pendiente";

    const itemsRowsHtml = p.draftItems
      .map(
        (it, iIdx) => `
      <div style="display:flex;align-items:center;gap:6px;padding:4px 0;border-top:1px solid #f1f5f9">
        <input type="checkbox" class="ro-item-chk" data-pidx="${pIdx}" data-iidx="${iIdx}" ${
          it.selected ? "checked" : ""
        } />
        ${
          it.imageUrl
            ? `<img src="${escapeHtml(it.imageUrl)}" style="width:28px;height:28px;border-radius:4px;object-fit:cover;border:1px solid #e2e8f0;flex-shrink:0" />`
            : ""
        }
        <div style="flex:1;min-width:0">
          <div style="font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(
            it.name
          )}</div>
          <div style="font-size:10px;color:${it.hasLink ? "#059669" : "#b45309"}">
            ${it.hasLink ? "Link/SKU listo" : "Sin link guardado"} · $${it.unitCost}
          </div>
        </div>
        <input type="number" min="1" class="ro-item-qty" data-pidx="${pIdx}" data-iidx="${iIdx}" value="${
          it.quantity
        }" style="width:48px;height:26px;text-align:center;font-size:11px" />
      </div>
    `
      )
      .join("");

    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
        <div style="min-width:0">
          <div class="item-title">${escapeHtml(p.supplier || "Proveedor")}</div>
          <div style="font-size:11px;color:#64748b">
            ${escapeHtml(dateStr)} · ${totalUnits} u. (${p.draftItems.length} prod.) · $${escapeHtml(
      p.totalCost || "0"
    )}
          </div>
        </div>
        <span class="badge ${isPending ? "badge-alto" : "badge-matched"}">
          ${isPending ? "Pendiente" : "Recibida"}
        </span>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <span style="font-size:11px;color:${linkedCount > 0 ? "#059669" : "#b45309"}">
          ${linkedCount}/${p.draftItems.length} con link/SKU para auto-carrito
        </span>
        <button type="button" data-pidx="${pIdx}" class="btn-primary ro-push-btn" style="padding:6px 10px;font-size:11px">
          Recomprar en Proveedor
        </button>
      </div>

      <details>
        <summary style="font-size:11px;color:#475569;cursor:pointer;user-select:none">
          Ver / elegir productos (${p.draftItems.length})
        </summary>
        <div style="margin-top:6px">
          ${itemsRowsHtml}
        </div>
      </details>

      <div class="push-results hidden ro-results" data-pidx="${pIdx}"></div>
    `;

    listEl.appendChild(card);
  });

  listEl.querySelectorAll(".ro-item-chk").forEach((el) => {
    el.addEventListener("change", (e) => {
      const pIdx = Number(e.target.dataset.pidx);
      const iIdx = Number(e.target.dataset.iidx);
      if (state.purchaseHistory[pIdx]?.draftItems[iIdx]) {
        state.purchaseHistory[pIdx].draftItems[iIdx].selected = e.target.checked;
      }
    });
  });

  listEl.querySelectorAll(".ro-item-qty").forEach((el) => {
    el.addEventListener("input", (e) => {
      const pIdx = Number(e.target.dataset.pidx);
      const iIdx = Number(e.target.dataset.iidx);
      if (state.purchaseHistory[pIdx]?.draftItems[iIdx]) {
        state.purchaseHistory[pIdx].draftItems[iIdx].quantity = Math.max(
          1,
          parseInt(e.target.value, 10) || 1
        );
      }
    });
  });

  listEl.querySelectorAll(".ro-push-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pIdx = Number(btn.dataset.pidx);
      const order = state.purchaseHistory[pIdx];
      if (!order) return;

      const chosen = (order.draftItems || [])
        .filter((it) => it.selected && it.quantity > 0)
        .map((it) => ({
          productId: it.productId,
          name: it.name,
          quantity: it.quantity,
          supplierProductUrl: it.supplierProductUrl,
          supplierSku: it.supplierSku,
          supplierVariantId: it.supplierVariantId,
        }));

      if (!chosen.length) {
        showToast("Seleccioná al menos un producto para recomprar.", "error");
        return;
      }

      const resultBox = listEl.querySelector(`.ro-results[data-pidx="${pIdx}"]`);
      try {
        btn.disabled = true;
        btn.textContent = "Agregando...";
        const tab = await getActiveTab();
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: pageAddItemsToCart,
          args: [chosen],
        });

        if (resultBox) {
          resultBox.classList.remove("hidden");
          resultBox.innerHTML = "";
          for (const r of result?.results || []) {
            const line = document.createElement("div");
            if (r.status === "manual_open" && r.url) {
              line.innerHTML = `• <strong>${escapeHtml(r.name)}</strong> (${r.quantity} u.): <a href="${escapeHtml(r.url)}" target="_blank" style="color:#2563eb">Abrir ficha</a> (${escapeHtml(r.message)})`;
            } else {
              line.textContent = `• ${r.name}: ${r.message}`;
            }
            resultBox.appendChild(line);
          }
        }

        const addedCount = (result?.results || []).filter(
          (r) => r.status === "added"
        ).length;
        showToast(
          addedCount > 0
            ? `¡Listo! Se agregaron ${addedCount} producto(s) al carrito del proveedor. Recargá el carrito para verlos.`
            : "Revisá el detalle debajo del pedido (puede requerir estar en la web del proveedor)."
        );
      } catch (err) {
        showToast(err.message || "Error al recomprar en el carrito.", "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Recomprar en Proveedor";
      }
    });
  });
}

$("refresh-reorder-btn")?.addEventListener("click", fetchPurchaseHistoryOrders);
$("reorder-search")?.addEventListener("input", renderPurchaseHistoryOrders);
$("reorder-domain-only")?.addEventListener("change", renderPurchaseHistoryOrders);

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
    $("cap-image-url").value = result.item.imageUrl || "";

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

$("cap-image-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file || !state.capturedProduct) return;
  try {
    showToast("Subiendo foto a Cloudinary...");
    const url = await uploadImageFileToSystem(file);
    $("cap-image-url").value = url;
    state.capturedProduct.imageUrl = url;
    $("captured-preview").innerHTML = `
      <img src="${escapeHtml(url)}" class="item-img" />
      <div style="font-size:11px;color:#475569;min-width:0;overflow:hidden;text-overflow:ellipsis">
        <strong>${escapeHtml(state.capturedProduct.domain)}</strong><br/>
        Foto subida a Cloudinary
      </div>
    `;
    showToast("Foto subida.");
  } catch (err) {
    showToast(err.message, "error");
  }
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
            imageUrl: $("cap-image-url").value.trim() || state.capturedProduct.imageUrl || "",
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
