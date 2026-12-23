"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  Package,
  RotateCcw,
  ShoppingCart,
  Smartphone,
} from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { MerchandisePurchaseItem, MerchandisePurchaseRecord } from "./types";

interface MobileReorderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  purchase: MerchandisePurchaseRecord | null;
}

function getSafeUrl(raw?: string): string {
  const val = String(raw || "").trim();
  if (!val) return "";
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return "";
  } catch {
    return "";
  }
}

function resolveSupplierBaseUrl(
  purchase: MerchandisePurchaseRecord | null
): string {
  if (!purchase) return "";
  for (const it of purchase.items) {
    const u = getSafeUrl(it.supplierProductUrl);
    if (u) {
      try {
        return new URL(u).origin;
      } catch {
        // continuar
      }
    }
    if (it.supplierDomain) {
      return `https://${it.supplierDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
    }
  }
  const sup = (purchase.supplier || "").trim();
  if (sup.includes(".") && !sup.includes(" ")) {
    return `https://${sup.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
  }
  return "";
}

function detectPlatform(
  purchase: MerchandisePurchaseRecord | null
): "shopify" | "woocommerce" | "tiendanube" | "generic" {
  if (!purchase) return "generic";
  const urls = purchase.items
    .map((i) => (i.supplierProductUrl || "").toLowerCase())
    .join(" ");
  if (urls.includes(".myshopify.com")) return "shopify";
  if (urls.includes("/productos/")) return "tiendanube";
  if (urls.includes("/producto/") || urls.includes("/product/")) {
    const hasNumericIds = purchase.items.some((i) =>
      /^\d+$/.test((i.supplierVariantId || i.supplierSku || "").trim())
    );
    return hasNumericIds ? "woocommerce" : "generic";
  }
  return "generic";
}

function buildSearchFallbackUrl(
  baseUrl: string,
  item: MerchandisePurchaseItem
): string {
  if (!baseUrl) return "";
  const query = encodeURIComponent(item.productName);
  return `${baseUrl}/search?q=${query}`;
}

export function MobileReorderDialog({
  open,
  onOpenChange,
  purchase,
}: MobileReorderDialogProps) {
  const { toast } = useToast();
  const [checkedByIdx, setCheckedByIdx] = useState<Record<number, boolean>>({});
  const [copiedWa, setCopiedWa] = useState(false);

  const storageKey = purchase?._id
    ? `mobile-reorder-progress:${purchase._id}`
    : "";

  useEffect(() => {
    if (!open || !purchase) return;
    try {
      const saved = storageKey ? sessionStorage.getItem(storageKey) : null;
      setCheckedByIdx(saved ? JSON.parse(saved) : {});
    } catch {
      setCheckedByIdx({});
    }
    setCopiedWa(false);
  }, [open, purchase, storageKey]);

  const toggleChecked = (idx: number, nextVal?: boolean) => {
    setCheckedByIdx((prev) => {
      const updated = {
        ...prev,
        [idx]: nextVal !== undefined ? nextVal : !prev[idx],
      };
      if (storageKey) {
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(updated));
        } catch {
          // ignorar cuota
        }
      }
      return updated;
    });
  };

  const resetProgress = () => {
    setCheckedByIdx({});
    if (storageKey) {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // ignorar
      }
    }
  };

  const baseUrl = useMemo(() => resolveSupplierBaseUrl(purchase), [purchase]);
  const platform = useMemo(() => detectPlatform(purchase), [purchase]);

  const shopifyPermalink = useMemo(() => {
    if (!purchase || !baseUrl) return "";
    if (platform !== "shopify") return "";
    const pairs = purchase.items
      .map((it) => {
        const vid = (it.supplierVariantId || it.supplierSku || "").trim();
        if (!/^\d+$/.test(vid)) return "";
        return `${vid}:${Math.max(1, Number(it.quantity) || 1)}`;
      })
      .filter(Boolean);
    if (!pairs.length) return "";
    return `${baseUrl}/cart/${pairs.join(",")}`;
  }, [purchase, baseUrl, platform]);

  const itemsCount = purchase?.items.length || 0;
  const doneCount = useMemo(() => {
    if (!purchase) return 0;
    return purchase.items.filter((_, idx) => Boolean(checkedByIdx[idx])).length;
  }, [purchase, checkedByIdx]);

  const buildOrderText = () => {
    if (!purchase) return "";
    const lines = purchase.items.map((it, i) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const url = getSafeUrl(it.supplierProductUrl);
      return `${i + 1}. ${qty}x ${it.productName} ($${it.unitCost})${
        url ? `\n   ${url}` : ""
      }`;
    });
    return `Pedido para ${purchase.supplier || "Proveedor"} (${formatDate(
      purchase.purchaseDate
    )}):\n\n${lines.join("\n")}\n\nTotal estimado mercadería: ${formatToARS(
      parseFloat(purchase.merchandiseSubtotal) || 0
    )}`;
  };

  const handleCopyText = async () => {
    const text = buildOrderText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      toast({ title: "Pedido y links copiados" });
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      toast({
        title: "No se pudo copiar automáticamente",
        variant: "destructive",
      });
    }
  };

  const handleOpenWhatsApp = () => {
    const text = buildOrderText();
    if (!text) return;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  if (!purchase) return null;

  const progressPct =
    itemsCount > 0 ? Math.round((doneCount / itemsCount) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] sm:max-w-xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 rounded-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Smartphone className="h-5 w-5 text-blue-600 shrink-0" />
            <span>Recomprar desde el Celular</span>
          </DialogTitle>
          <DialogDescription>
            <strong>{purchase.supplier || "Proveedor"}</strong> ·{" "}
            {formatDate(purchase.purchaseDate)} · {itemsCount} producto(s).
            Tocá <strong>Abrir ficha</strong> en cada uno y marcá{" "}
            <strong>Listo</strong> al agregarlo al carrito.
          </DialogDescription>
        </DialogHeader>

        {/* Barra de progreso + acciones rápidas */}
        <div className="space-y-3 rounded-lg border bg-slate-50 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-gray-800">
              Progreso: {doneCount} de {itemsCount} cargados ({progressPct}%)
            </span>
            {doneCount > 0 && (
              <button
                type="button"
                onClick={resetProgress}
                className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-800"
              >
                <RotateCcw className="h-3 w-3" />
                Reiniciar
              </button>
            )}
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {shopifyPermalink && (
            <a
              href={shopifyPermalink}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <ShoppingCart className="h-4 w-4" />
              Llenar Carrito Shopify en 1 Clic
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {baseUrl && (
              <a
                href={
                  platform === "tiendanube"
                    ? `${baseUrl}/cart`
                    : platform === "woocommerce"
                    ? `${baseUrl}/carrito`
                    : baseUrl
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-md border bg-white px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Ver Carrito Prov.
              </a>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyText}
              className="h-8 gap-1.5 text-xs bg-white"
            >
              {copiedWa ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedWa ? "Copiado" : "Copiar texto + links"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenWhatsApp}
              className="h-8 gap-1.5 text-xs bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Enviar WhatsApp
            </Button>
          </div>
        </div>

        {/* Lista de productos táctil para móvil */}
        <div className="space-y-2.5">
          {purchase.items.map((item, idx) => {
            const isDone = Boolean(checkedByIdx[idx]);
            const directUrl = getSafeUrl(item.supplierProductUrl);
            const fallbackUrl = !directUrl
              ? buildSearchFallbackUrl(baseUrl, item)
              : "";
            const wooId = (item.supplierVariantId || item.supplierSku || "").trim();
            const wooAddUrl =
              platform === "woocommerce" && baseUrl && /^\d+$/.test(wooId)
                ? `${baseUrl}/?add-to-cart=${wooId}&quantity=${Math.max(
                    1,
                    Number(item.quantity) || 1
                  )}`
                : "";
            const targetHref = wooAddUrl || directUrl || fallbackUrl;

            return (
              <div
                key={`${idx}-${item.productName}`}
                className={`rounded-lg border p-3 transition-colors ${
                  isDone
                    ? "border-emerald-300 bg-emerald-50/60"
                    : "border-slate-200 bg-white"
                }`}
              >
                <div className="flex items-start gap-3">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      className="h-14 w-14 rounded-lg object-cover border bg-slate-50 shrink-0"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-lg border bg-slate-100 text-slate-400 shrink-0">
                      <Package className="h-6 w-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-sm font-semibold leading-snug ${
                          isDone ? "line-through text-gray-500" : "text-gray-900"
                        }`}
                      >
                        {item.productName}
                      </p>
                      <Badge className="shrink-0 bg-slate-900 text-white hover:bg-slate-900 text-xs px-2 py-0.5">
                        {item.quantity}×
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-500">
                      Último costo:{" "}
                      <strong>
                        {formatToARS(parseFloat(item.unitCost) || 0)}
                      </strong>{" "}
                      c/u
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  {targetHref ? (
                    <a
                      href={targetHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => toggleChecked(idx, true)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {wooAddUrl
                        ? `Agregar ${item.quantity}× al Carrito`
                        : directUrl
                        ? `Abrir ficha (${item.quantity}×)`
                        : "Buscar en Proveedor"}
                    </a>
                  ) : (
                    <div className="flex-1 rounded-lg border border-dashed px-3 py-2 text-center text-[11px] text-gray-400">
                      Sin link guardado
                    </div>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant={isDone ? "default" : "outline"}
                    onClick={() => toggleChecked(idx)}
                    className={`h-9 gap-1 px-3 text-xs shrink-0 ${
                      isDone
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : ""
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isDone ? "Listo" : "Marcar"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto"
          >
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
