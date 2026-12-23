import { MerchandisePurchaseRecord } from "@/components/expenses/types";
import { formatDate, formatToARS } from "@/lib/utils";

function escapeHtml(raw: string): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttpUrl(raw?: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * Opens a print-ready HTML document formatted for "Save as PDF",
 * prioritizing large product images and clickable supplier product links.
 */
export function exportPurchasesToPdf(
  purchases: MerchandisePurchaseRecord[],
  options?: { title?: string }
): boolean {
  if (!purchases.length) return false;

  const win = window.open("", "_blank", "width=980,height=800");
  if (!win) return false;

  const reportTitle = options?.title || "Historial de Gastos de Mercadería";
  const generatedAt = new Date().toLocaleString("es-AR");

  const grandTotals = purchases.reduce(
    (acc, p) => ({
      units:
        acc.units +
        p.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0),
      merchandise: acc.merchandise + (parseFloat(p.merchandiseSubtotal) || 0),
      extras:
        acc.extras +
        (parseFloat(p.shippingCost) || 0) +
        (parseFloat(p.commissionCost) || 0) +
        (parseFloat(p.otherCosts) || 0),
      total: acc.total + (parseFloat(p.totalCost) || 0),
    }),
    { units: 0, merchandise: 0, extras: 0, total: 0 }
  );

  const purchasesHtml = purchases
    .map((p) => {
      const ship = parseFloat(p.shippingCost) || 0;
      const comm = parseFloat(p.commissionCost) || 0;
      const other = parseFloat(p.otherCosts) || 0;
      const statusLabel =
        p.status === "pendiente" ? "Pendiente de llegada" : "Recibida";
      const statusClass = p.status === "pendiente" ? "badge-pending" : "badge-ok";
      const totalUnits = p.items.reduce(
        (s, it) => s + (Number(it.quantity) || 0),
        0
      );

      const itemsRows = p.items
        .map((it) => {
          const imgUrl = safeHttpUrl(it.imageUrl);
          const prodUrl = safeHttpUrl(it.supplierProductUrl);
          const unitCost = parseFloat(it.unitCost) || 0;
          const subtotal =
            parseFloat(it.subtotal) || (Number(it.quantity) || 1) * unitCost;

          return `
            <tr class="item-row">
              <td class="img-cell">
                ${
                  imgUrl
                    ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(
                        it.productName
                      )}" class="prod-img" />`
                    : `<div class="prod-img-empty">Sin foto</div>`
                }
              </td>
              <td class="info-cell">
                <div class="prod-name">${escapeHtml(it.productName)}</div>
                <div class="prod-meta">
                  ${
                    it.productCode
                      ? `<span>Cód: ${escapeHtml(it.productCode)}</span>`
                      : ""
                  }
                  ${
                    it.supplierSku
                      ? `<span>SKU Prov: ${escapeHtml(it.supplierSku)}</span>`
                      : ""
                  }
                  ${
                    it.category
                      ? `<span>Cat: ${escapeHtml(it.category)}</span>`
                      : ""
                  }
                </div>
                ${
                  prodUrl
                    ? `<div class="prod-link-wrap">
                        <a href="${escapeHtml(
                          prodUrl
                        )}" target="_blank" rel="noopener noreferrer" class="prod-link">${escapeHtml(
                        prodUrl
                      )}</a>
                      </div>`
                    : `<div class="no-link">Sin link de proveedor</div>`
                }
              </td>
              <td class="num-cell qty-cell">
                <span class="qty-pill">${Number(it.quantity) || 1}×</span>
              </td>
              <td class="num-cell">${escapeHtml(formatToARS(unitCost))}</td>
              <td class="num-cell strong">${escapeHtml(formatToARS(subtotal))}</td>
            </tr>
          `;
        })
        .join("");

      return `
        <section class="purchase-block">
          <div class="purchase-header">
            <div>
              <div class="purchase-title-row">
                <span class="supplier-name">${escapeHtml(
                  p.supplier || "Sin proveedor"
                )}</span>
                <span class="badge ${statusClass}">${statusLabel}</span>
              </div>
              <div class="purchase-sub">
                Fecha: <strong>${escapeHtml(formatDate(p.purchaseDate))}</strong>
                · ${p.items.length} producto(s) · ${totalUnits} unidades
              </div>
              ${
                p.notes
                  ? `<div class="purchase-notes">${escapeHtml(p.notes)}</div>`
                  : ""
              }
            </div>
            <div class="purchase-totals">
              <div>Mercadería: <strong>${escapeHtml(
                formatToARS(parseFloat(p.merchandiseSubtotal) || 0)
              )}</strong></div>
              ${
                ship > 0
                  ? `<div>Envío: ${escapeHtml(formatToARS(ship))}</div>`
                  : ""
              }
              ${
                comm > 0
                  ? `<div>Comisión: ${escapeHtml(formatToARS(comm))}</div>`
                  : ""
              }
              ${
                other > 0
                  ? `<div>Otros: ${escapeHtml(formatToARS(other))}${
                      p.otherCostsDetail
                        ? ` (${escapeHtml(p.otherCostsDetail)})`
                        : ""
                    }</div>`
                  : ""
              }
              <div class="purchase-grand-total">
                Total: ${escapeHtml(formatToARS(parseFloat(p.totalCost) || 0))}
              </div>
            </div>
          </div>

          <table class="items-table">
            <thead>
              <tr>
                <th style="width:94px">Imagen</th>
                <th>Producto y Link</th>
                <th style="width:62px;text-align:center">Cant.</th>
                <th style="width:95px;text-align:right">Costo Unit.</th>
                <th style="width:105px;text-align:right">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>
        </section>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(reportTitle)}</title>
    <style>
      @page {
        size: A4;
        margin: 12mm;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 18px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0f172a;
        background: #ffffff;
        font-size: 12px;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .toolbar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding: 10px 14px;
        margin-bottom: 16px;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        border-radius: 10px;
      }
      .toolbar-hint {
        font-size: 12px;
        color: #1e3a8a;
      }
      .btn-print {
        background: #0f172a;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        padding: 8px 14px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .doc-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        border-bottom: 2px solid #0f172a;
        padding-bottom: 10px;
        margin-bottom: 14px;
        gap: 12px;
      }
      .doc-title {
        margin: 0;
        font-size: 20px;
        font-weight: 800;
      }
      .doc-meta {
        font-size: 11px;
        color: #475569;
        margin-top: 3px;
      }
      .summary-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-bottom: 16px;
      }
      .summary-box {
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px 10px;
        background: #f8fafc;
      }
      .summary-box.dark {
        background: #0f172a;
        color: #ffffff;
        border-color: #0f172a;
      }
      .summary-label {
        font-size: 10px;
        opacity: 0.8;
      }
      .summary-val {
        font-size: 14px;
        font-weight: 800;
        margin-top: 2px;
      }
      .purchase-block {
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        margin-bottom: 16px;
        overflow: hidden;
      }
      .purchase-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        background: #f1f5f9;
        padding: 10px 12px;
        border-bottom: 1px solid #cbd5e1;
        break-inside: avoid;
      }
      .purchase-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .supplier-name {
        font-size: 14px;
        font-weight: 700;
      }
      .badge {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
      }
      .badge-pending {
        background: #fef3c7;
        color: #92400e;
        border: 1px solid #fcd34d;
      }
      .badge-ok {
        background: #dcfce7;
        color: #166534;
        border: 1px solid #86efac;
      }
      .purchase-sub {
        font-size: 11px;
        color: #475569;
        margin-top: 3px;
      }
      .purchase-notes {
        font-size: 11px;
        color: #64748b;
        font-style: italic;
        margin-top: 3px;
      }
      .purchase-totals {
        text-align: right;
        font-size: 11px;
        color: #334155;
        line-height: 1.4;
        white-space: nowrap;
      }
      .purchase-grand-total {
        margin-top: 2px;
        font-size: 13px;
        font-weight: 800;
        color: #0f172a;
      }
      .items-table {
        width: 100%;
        border-collapse: collapse;
      }
      .items-table th {
        background: #f8fafc;
        text-align: left;
        font-size: 10px;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: #475569;
        padding: 7px 10px;
        border-bottom: 1px solid #e2e8f0;
      }
      .item-row {
        break-inside: avoid;
      }
      .item-row td {
        padding: 8px 10px;
        border-bottom: 1px solid #e2e8f0;
        vertical-align: middle;
      }
      .item-row:last-child td {
        border-bottom: none;
      }
      .img-cell {
        width: 94px;
      }
      .prod-img {
        width: 78px;
        height: 78px;
        object-fit: cover;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #f8fafc;
        display: block;
      }
      .prod-img-empty {
        width: 78px;
        height: 78px;
        border-radius: 8px;
        border: 1px dashed #cbd5e1;
        background: #f8fafc;
        color: #94a3b8;
        font-size: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
      }
      .info-cell {
        vertical-align: top !important;
      }
      .prod-name {
        font-size: 13px;
        font-weight: 700;
        color: #0f172a;
        margin-bottom: 3px;
      }
      .prod-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 10px;
        color: #64748b;
        margin-bottom: 4px;
      }
      .prod-link-wrap {
        margin-top: 2px;
      }
      .prod-link {
        font-size: 10.5px;
        color: #1d4ed8;
        text-decoration: underline;
        word-break: break-all;
      }
      .no-link {
        font-size: 10px;
        color: #94a3b8;
      }
      .num-cell {
        text-align: right;
        white-space: nowrap;
        font-size: 12px;
      }
      .qty-cell {
        text-align: center;
      }
      .qty-pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 6px;
        border: 1px solid #cbd5e1;
        background: #f8fafc;
        font-weight: 700;
      }
      .strong {
        font-weight: 700;
      }
      @media print {
        body {
          padding: 0;
        }
        .toolbar {
          display: none !important;
        }
      }
    </style>
  </head>
  <body>
    <div class="toolbar">
      <div class="toolbar-hint">
        Vista previa lista para guardar: en el diálogo elegí <strong>"Guardar como PDF"</strong> (los links quedan clickeables).
      </div>
      <button class="btn-print" onclick="window.print()">Imprimir / Guardar PDF</button>
    </div>

    <div class="doc-header">
      <div>
        <h1 class="doc-title">${escapeHtml(reportTitle)}</h1>
        <div class="doc-meta">Generado el ${escapeHtml(generatedAt)} · ${
    purchases.length
  } compra(s) · ${grandTotals.units} unidad(es)</div>
      </div>
    </div>

    <div class="summary-grid">
      <div class="summary-box">
        <div class="summary-label">Compras incluidas</div>
        <div class="summary-val">${purchases.length}</div>
      </div>
      <div class="summary-box">
        <div class="summary-label">Solo Mercadería</div>
        <div class="summary-val">${escapeHtml(
          formatToARS(grandTotals.merchandise)
        )}</div>
      </div>
      <div class="summary-box">
        <div class="summary-label">Envío / Comis. / Otros</div>
        <div class="summary-val">${escapeHtml(
          formatToARS(grandTotals.extras)
        )}</div>
      </div>
      <div class="summary-box dark">
        <div class="summary-label">Total General</div>
        <div class="summary-val">${escapeHtml(
          formatToARS(grandTotals.total)
        )}</div>
      </div>
    </div>

    ${purchasesHtml}

    <script>
      (function () {
        var imgs = Array.prototype.slice.call(document.images || []);
        var triggered = false;
        function triggerPrint() {
          if (triggered) return;
          triggered = true;
          setTimeout(function () {
            window.focus();
            window.print();
          }, 150);
        }
        if (imgs.length === 0) {
          triggerPrint();
          return;
        }
        var remaining = imgs.length;
        function done() {
          remaining -= 1;
          if (remaining <= 0) triggerPrint();
        }
        imgs.forEach(function (img) {
          if (img.complete) {
            done();
          } else {
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
          }
        });
        setTimeout(triggerPrint, 4500);
      })();
    </script>
  </body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
