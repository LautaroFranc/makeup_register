"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  AlertTriangle,
  Check,
  Chrome,
  Copy,
  Download,
  ExternalLink,
  History,
  Link2,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShoppingCart,
} from "lucide-react";
import { formatToARS } from "@/lib/utils";
import { PriceHistoryModal } from "./PriceHistoryModal";

interface RestockSuggestion {
  productId: string;
  name: string;
  code: string;
  brand: string;
  category: string;
  image: string | null;
  currentStock: number;
  buyPrice: number;
  sellPrice: number;
  unitsSoldLookback: number;
  dailyVelocity: number;
  daysOfCoverage: number | null;
  suggestedQty: number;
  estimatedLineCost: number;
  priority: "critico" | "alto" | "medio" | "ok";
  needsRestock: boolean;
  restockCount: number;
  lastPurchaseDate: string | null;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
  supplierSku: string;
  supplierVariantId: string;
  lastSupplierPrice: number;
}

interface SupplierRestockTabProps {
  storeId: string;
}

const PRIORITY_BADGE: Record<
  RestockSuggestion["priority"],
  { label: string; className: string }
> = {
  critico: {
    label: "Crítico",
    className: "bg-red-100 text-red-800 border-red-200",
  },
  alto: {
    label: "Reponer ya",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
  medio: {
    label: "Próximo",
    className: "bg-blue-100 text-blue-800 border-blue-200",
  },
  ok: {
    label: "OK",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export function SupplierRestockTab({ storeId }: SupplierRestockTabProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [suggestions, setSuggestions] = useState<RestockSuggestion[]>([]);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [onlyLow, setOnlyLow] = useState(true);
  const [search, setSearch] = useState("");
  const [targetDays, setTargetDays] = useState("30");
  const [copiedWa, setCopiedWa] = useState(false);

  // Modal de vínculo con proveedor
  const [linkingProduct, setLinkingProduct] =
    useState<RestockSuggestion | null>(null);
  const [linkForm, setLinkForm] = useState({
    supplierName: "",
    supplierProductUrl: "",
    supplierSku: "",
    supplierVariantId: "",
  });
  const [savingLink, setSavingLink] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<{
    productId: string;
    name: string;
  } | null>(null);

  const loadSuggestions = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token || !storeId) return;

    try {
      setLoading(true);
      const params = new URLSearchParams({
        storeId,
        targetDays: targetDays || "30",
        lookbackDays: "30",
      });
      const res = await fetch(
        `/api/supplier-sync/restock-suggestions?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "Error al calcular reposición",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }

      setSuggestions(data.suggestions || []);
      const initialOverrides: Record<string, number> = {};
      for (const s of data.suggestions || []) {
        initialOverrides[s.productId] = s.suggestedQty;
      }
      setQtyOverrides(initialOverrides);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudieron obtener las sugerencias de pedido.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [storeId, targetDays, toast]);

  useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suggestions.filter((s) => {
      if (onlyLow && !s.needsRestock) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.brand.toLowerCase().includes(q) ||
        s.supplierName.toLowerCase().includes(q) ||
        s.supplierSku.toLowerCase().includes(q)
      );
    });
  }, [suggestions, onlyLow, search]);

  const orderSummary = useMemo(() => {
    let itemsCount = 0;
    let totalUnits = 0;
    let estimatedTotal = 0;
    let linkedCount = 0;

    for (const item of filtered) {
      const qty = qtyOverrides[item.productId] ?? item.suggestedQty;
      if (qty > 0) {
        itemsCount += 1;
        totalUnits += qty;
        estimatedTotal += qty * item.lastSupplierPrice;
        if (item.supplierProductUrl || item.supplierSku) {
          linkedCount += 1;
        }
      }
    }

    return { itemsCount, totalUnits, estimatedTotal, linkedCount };
  }, [filtered, qtyOverrides]);

  const openLinkDialog = (item: RestockSuggestion) => {
    setLinkingProduct(item);
    setLinkForm({
      supplierName: item.supplierName || "",
      supplierProductUrl: item.supplierProductUrl || "",
      supplierSku: item.supplierSku || "",
      supplierVariantId: item.supplierVariantId || "",
    });
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingProduct) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setSavingLink(true);
      const res = await fetch("/api/supplier-sync/restock-suggestions", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId,
          productId: linkingProduct.productId,
          ...linkForm,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo guardar",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Vínculo guardado",
        description: "La extensión ahora reconoce este producto automáticamente.",
      });
      setLinkingProduct(null);
      loadSuggestions();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo guardar el vínculo.",
        variant: "destructive",
      });
    } finally {
      setSavingLink(false);
    }
  };

  const copyWhatsAppOrder = async () => {
    const lines = filtered
      .map((item) => {
        const qty = qtyOverrides[item.productId] ?? item.suggestedQty;
        if (qty <= 0) return null;
        const skuPart = item.supplierSku ? ` [SKU: ${item.supplierSku}]` : "";
        return `• ${qty}x ${item.name}${skuPart}`;
      })
      .filter(Boolean);

    if (!lines.length) {
      toast({
        title: "Pedido vacío",
        description: "No hay productos con cantidad mayor a 0.",
        variant: "destructive",
      });
      return;
    }

    const text = `Hola! Te paso el pedido de reposición:\n\n${lines.join("\n")}\n\nTotal unidades: ${orderSummary.totalUnits}`;
    await navigator.clipboard.writeText(text);
    setCopiedWa(true);
    toast({
      title: "Pedido copiado",
      description: "Listo para pegar en el WhatsApp de tu proveedor.",
    });
    setTimeout(() => setCopiedWa(false), 2500);
  };

  const exportOrderExcel = () => {
    const rows = filtered
      .map((item) => {
        const qty = qtyOverrides[item.productId] ?? item.suggestedQty;
        if (qty <= 0) return null;
        return {
          Producto: item.name,
          "Código Interno": item.code,
          "SKU Proveedor": item.supplierSku || "",
          Proveedor: item.supplierName || item.supplierDomain || "",
          "Stock Actual": item.currentStock,
          "Venta Diaria": item.dailyVelocity,
          "Cantidad a Pedir": qty,
          "Último Costo Unit.": item.lastSupplierPrice,
          "Subtotal Estimado": Number((qty * item.lastSupplierPrice).toFixed(2)),
          "Link Proveedor": item.supplierProductUrl || "",
        };
      })
      .filter(Boolean);

    if (!rows.length) {
      toast({
        title: "Sin ítems para exportar",
        description: "No hay cantidades sugeridas en el filtro actual.",
        variant: "destructive",
      });
      return;
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pedido Reposicion");
    XLSX.writeFile(
      wb,
      `pedido-reposicion-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  return (
    <div className="space-y-4">
      {/* Banner Extensión de Chrome */}
      <Card className="border-indigo-200 bg-indigo-50/60">
        <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-indigo-600 p-2 text-white shrink-0 mt-0.5">
              <Chrome className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-indigo-950">
                Automatizá el Carrito del Proveedor con la Extensión de Chrome
              </p>
              <p className="text-xs text-indigo-900/80">
                La carpeta <code>chrome-extension/</code> incluye el panel lateral
                para <strong>cargar esta lista de reposición al carrito</strong>{" "}
                en la web del proveedor y{" "}
                <strong>sincronizar el carrito completo hacia tu catálogo y gastos</strong>{" "}
                (creando productos nuevos con foto automáticamente).
              </p>
            </div>
          </div>
          <Badge variant="outline" className="bg-white text-indigo-800 border-indigo-200 shrink-0 self-start sm:self-center">
            {orderSummary.linkedCount}/{orderSummary.itemsCount} vinculados al proveedor
          </Badge>
        </CardContent>
      </Card>

      {/* KPIs de Reposición */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-amber-100 p-2.5 text-amber-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Productos a reponer</p>
              <p className="text-xl font-bold text-gray-900">
                {orderSummary.itemsCount} ítems ({orderSummary.totalUnits} u.)
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-blue-100 p-2.5 text-blue-700">
              <ShoppingCart className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Inversión estimada</p>
              <p className="text-xl font-bold text-gray-900">
                {formatToARS(orderSummary.estimatedTotal)}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-gray-500">Cobertura objetivo</p>
              <p className="text-sm font-semibold text-gray-800">
                Stock para {targetDays} días
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min="7"
                max="180"
                value={targetDays}
                onChange={(e) => setTargetDays(e.target.value)}
                className="h-9 w-20 text-sm"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={loadSuggestions}
                disabled={loading}
                title="Recalcular"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabla principal */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle className="text-base">
                Algoritmo de Reposición Automática
              </CardTitle>
              <CardDescription>
                Calcula qué pedir según ventas de los últimos 30 días, stock
                actual y cobertura deseada. Podés ajustar cantidades o vincular
                la URL/SKU del proveedor.
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyWhatsAppOrder}
                className="gap-1.5 text-xs"
              >
                {copiedWa ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedWa ? "Copiado" : "Copiar WhatsApp"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportOrderExcel}
                className="gap-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar Excel
              </Button>
            </div>
          </div>

          <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Buscar producto, código o proveedor..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyLow}
                onChange={(e) => setOnlyLow(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-blue-600"
              />
              Mostrar solo productos que necesitan reposición
            </label>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Analizando velocidad de ventas y stock…
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500">
              {onlyLow
                ? "¡Todo tu catálogo está con buen stock para este período!"
                : "No hay productos para mostrar."}
            </div>
          ) : (
            <>
              {/* Vista móvil en tarjetas */}
              <div className="space-y-3 md:hidden">
                {filtered.map((item) => {
                  const badge = PRIORITY_BADGE[item.priority];
                  const qty = qtyOverrides[item.productId] ?? item.suggestedQty;
                  return (
                    <div
                      key={item.productId}
                      className="rounded-lg border bg-white p-3.5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.image ? (
                            <img
                              src={item.image}
                              alt={item.name}
                              className="h-10 w-10 rounded object-cover border shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                              <Package className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900 truncate">
                              {item.name}
                            </p>
                            <p className="text-xs text-gray-400">
                              {item.code} · Stock: {item.currentStock} u.
                            </p>
                          </div>
                        </div>
                        <Badge variant="outline" className={`shrink-0 ${badge.className}`}>
                          {badge.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded bg-slate-50 p-2 text-xs">
                        <div>
                          <p className="text-gray-500">Vend./30d</p>
                          <p className="font-semibold">{item.unitsSoldLookback} u.</p>
                        </div>
                        <div>
                          <p className="text-gray-500">Cobertura</p>
                          <p className="font-semibold">
                            {item.daysOfCoverage !== null
                              ? `${item.daysOfCoverage} d.`
                              : "Sin mov."}
                          </p>
                        </div>
                        <div>
                          <p className="text-gray-500">Pedir</p>
                          <Input
                            type="number"
                            min="0"
                            value={qty}
                            onChange={(e) =>
                              setQtyOverrides((prev) => ({
                                ...prev,
                                [item.productId]: Math.max(
                                  0,
                                  parseInt(e.target.value, 10) || 0
                                ),
                              }))
                            }
                            className="h-7 w-16 bg-white text-xs font-bold"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t text-xs">
                        <span className="text-gray-500 truncate">
                          {item.supplierName || item.supplierDomain || "Sin proveedor"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setHistoryTarget({
                                productId: item.productId,
                                name: item.name,
                              })
                            }
                            className="h-7 gap-1 text-xs"
                            title="Historial de precios del proveedor"
                          >
                            <History className="h-3 w-3" />
                            Precios
                          </Button>
                          {item.supplierProductUrl && (
                            <a
                              href={item.supplierProductUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                            >
                              Abrir <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openLinkDialog(item)}
                            className="h-7 gap-1 text-xs"
                          >
                            <Link2 className="h-3 w-3" />
                            {item.supplierProductUrl || item.supplierSku
                              ? "Editar link"
                              : "Vincular"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Vista escritorio */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Producto</TableHead>
                      <TableHead className="text-center">Prioridad</TableHead>
                      <TableHead className="text-right">Stock</TableHead>
                      <TableHead className="text-right">Ventas 30d</TableHead>
                      <TableHead className="text-right">Cobertura</TableHead>
                      <TableHead className="text-center">Pedir (u.)</TableHead>
                      <TableHead className="text-right">Costo Est.</TableHead>
                      <TableHead className="text-right">Proveedor</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((item) => {
                      const badge = PRIORITY_BADGE[item.priority];
                      const qty =
                        qtyOverrides[item.productId] ?? item.suggestedQty;
                      return (
                        <TableRow key={item.productId}>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              {item.image ? (
                                <img
                                  src={item.image}
                                  alt={item.name}
                                  className="h-9 w-9 rounded object-cover border shrink-0"
                                />
                              ) : (
                                <div className="flex h-9 w-9 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                                  <Package className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-gray-900 truncate max-w-[220px]">
                                  {item.name}
                                </p>
                                <p className="text-xs text-gray-400">
                                  {item.code} {item.brand ? `· ${item.brand}` : ""}
                                </p>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="text-center">
                            <Badge variant="outline" className={badge.className}>
                              {badge.label}
                            </Badge>
                          </TableCell>

                          <TableCell className="text-right font-medium">
                            {item.currentStock} u.
                          </TableCell>

                          <TableCell className="text-right text-xs text-gray-600">
                            {item.unitsSoldLookback} u.
                            <div className="text-[11px] text-gray-400">
                              {item.dailyVelocity}/día
                            </div>
                          </TableCell>

                          <TableCell className="text-right text-xs">
                            {item.daysOfCoverage !== null
                              ? `${item.daysOfCoverage} días`
                              : "Sin ventas 30d"}
                          </TableCell>

                          <TableCell className="text-center">
                            <Input
                              type="number"
                              min="0"
                              value={qty}
                              onChange={(e) =>
                                setQtyOverrides((prev) => ({
                                  ...prev,
                                  [item.productId]: Math.max(
                                    0,
                                    parseInt(e.target.value, 10) || 0
                                  ),
                                }))
                              }
                              className="mx-auto h-8 w-20 text-center font-bold text-sm"
                            />
                          </TableCell>

                          <TableCell className="text-right font-semibold text-gray-900">
                            {formatToARS(qty * item.lastSupplierPrice)}
                          </TableCell>

                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setHistoryTarget({
                                    productId: item.productId,
                                    name: item.name,
                                  })
                                }
                                className="h-8 gap-1 text-xs"
                                title="Ver historial de precios del proveedor"
                              >
                                <History className="h-3.5 w-3.5" />
                              </Button>
                              {item.supplierProductUrl && (
                                <a
                                  href={item.supplierProductUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={item.supplierProductUrl}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded border bg-white text-blue-600 hover:bg-blue-50"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openLinkDialog(item)}
                                className="h-8 gap-1 text-xs"
                              >
                                <Link2 className="h-3.5 w-3.5" />
                                {item.supplierProductUrl || item.supplierSku
                                  ? item.supplierDomain || item.supplierSku
                                  : "Vincular"}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Modal historial de precios del producto */}
      <PriceHistoryModal
        open={Boolean(historyTarget)}
        onOpenChange={(open) => !open && setHistoryTarget(null)}
        storeId={storeId}
        productId={historyTarget?.productId || null}
        productNameFallback={historyTarget?.name}
      />

      {/* Modal para vincular producto ↔ proveedor */}
      <Dialog
        open={Boolean(linkingProduct)}
        onOpenChange={(open) => !open && setLinkingProduct(null)}
      >
        <DialogContent className="w-[95vw] sm:max-w-lg p-4 sm:p-6 rounded-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-blue-600" />
              Vincular Producto con Proveedor
            </DialogTitle>
            <DialogDescription>
              Guardá el link o SKU de{" "}
              <strong>{linkingProduct?.name}</strong> en tu proveedor para
              cargarlo al carrito automáticamente.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveLink} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sup-name">Nombre del proveedor</Label>
              <Input
                id="sup-name"
                placeholder="Ej: Mayorista Once"
                value={linkForm.supplierName}
                onChange={(e) =>
                  setLinkForm((p) => ({ ...p, supplierName: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sup-url">URL del producto en el proveedor</Label>
              <Input
                id="sup-url"
                placeholder="https://proveedor.com/productos/..."
                value={linkForm.supplierProductUrl}
                onChange={(e) =>
                  setLinkForm((p) => ({
                    ...p,
                    supplierProductUrl: e.target.value,
                  }))
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sup-sku">SKU / Código Proveedor</Label>
                <Input
                  id="sup-sku"
                  placeholder="Opcional"
                  value={linkForm.supplierSku}
                  onChange={(e) =>
                    setLinkForm((p) => ({ ...p, supplierSku: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sup-var">ID Variante (opcional)</Label>
                <Input
                  id="sup-var"
                  placeholder="Para Shopify/Woo/TN"
                  value={linkForm.supplierVariantId}
                  onChange={(e) =>
                    setLinkForm((p) => ({
                      ...p,
                      supplierVariantId: e.target.value,
                    }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLinkingProduct(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingLink} className="gap-2">
                {savingLink && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar vínculo
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
