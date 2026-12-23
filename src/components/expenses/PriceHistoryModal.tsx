"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  History,
  Loader2,
  Minus,
  Package,
  Plus,
  Trash2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatDate, formatToARS } from "@/lib/utils";

export interface PriceHistoryEntryDTO {
  _id: string;
  productId: string;
  productName: string;
  productCode: string;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
  supplierSku: string;
  unitCost: number;
  previousCost: number | null;
  changeAmount: number;
  changePercent: number;
  source: "compra" | "carrito_web" | "manual";
  purchaseId: string;
  notes: string;
  recordedAt: string;
}

interface ProductInfoDTO {
  _id: string;
  name: string;
  code: string;
  brand: string;
  category: string;
  image: string | null;
  buyPrice: number;
  sellPrice: number;
  lastSupplierPrice: number;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
}

interface PriceHistoryStatsDTO {
  count: number;
  minCost: number;
  maxCost: number;
  avgCost: number;
  firstCost: number;
  latestCost: number;
  totalChangePercent: number;
  increasesCount: number;
  decreasesCount: number;
}

interface PriceHistoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  productId: string | null;
  productNameFallback?: string;
  onChanged?: () => void;
}

const SOURCE_BADGE: Record<
  PriceHistoryEntryDTO["source"],
  { label: string; className: string }
> = {
  compra: {
    label: "Compra",
    className: "bg-blue-50 text-blue-700 border-blue-200",
  },
  carrito_web: {
    label: "Carrito web",
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },
  manual: {
    label: "Manual",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export function PriceHistoryModal({
  open,
  onOpenChange,
  storeId,
  productId,
  productNameFallback,
  onChanged,
}: PriceHistoryModalProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [product, setProduct] = useState<ProductInfoDTO | null>(null);
  const [entries, setEntries] = useState<PriceHistoryEntryDTO[]>([]);
  const [stats, setStats] = useState<PriceHistoryStatsDTO | null>(null);

  const [newCost, setNewCost] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!open || !productId || !storeId) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setLoading(true);
      const params = new URLSearchParams({
        storeId,
        productId,
      });
      const res = await fetch(
        `/api/supplier-sync/price-history?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "Error al cargar historial",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }

      setProduct(data.product || null);
      setEntries(data.entries || []);
      setStats(data.stats || null);
      if (data.product?.supplierName) {
        setNewSupplier((prev) => prev || data.product.supplierName);
      }
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo consultar el historial de precios.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [open, productId, storeId, toast]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId || !storeId) return;
    const costNum = parseFloat(newCost);
    if (!(costNum > 0)) {
      toast({
        title: "Costo inválido",
        description: "Ingresá un precio mayor a 0.",
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setSaving(true);
      const res = await fetch("/api/supplier-sync/price-history", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId,
          productId,
          unitCost: costNum,
          supplierName: newSupplier.trim(),
          notes: newNotes.trim(),
          source: "manual",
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

      setNewCost("");
      setNewNotes("");
      toast({ title: "Precio registrado en el historial" });
      await loadHistory();
      onChanged?.();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo guardar el precio.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    const token = localStorage.getItem("token");
    if (!token || !storeId) return;
    try {
      setDeletingId(id);
      const params = new URLSearchParams({ id, storeId });
      const res = await fetch(
        `/api/supplier-sync/price-history?${params.toString()}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "Error al eliminar",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Registro eliminado" });
      await loadHistory();
      onChanged?.();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo eliminar el registro.",
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const chartData = [...entries]
    .reverse()
    .map((e) => ({
      fecha: formatDate(e.recordedAt),
      costo: e.unitCost,
      proveedor: e.supplierName || e.supplierDomain || "Proveedor",
    }));

  const currentMarginPct =
    product && product.sellPrice > 0 && (stats?.latestCost || product.lastSupplierPrice) > 0
      ? Math.round(
          ((product.sellPrice - (stats?.latestCost || product.lastSupplierPrice)) /
            product.sellPrice) *
            1000
        ) / 10
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
            <History className="h-5 w-5 text-blue-600 shrink-0" />
            <span className="truncate">
              Historial de Precios — {product?.name || productNameFallback || "Producto"}
            </span>
          </DialogTitle>
          <DialogDescription>
            Evolución del costo de reposición por fecha, compras confirmadas y
            lecturas del carrito del proveedor.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-gray-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Cargando historial de precios…
          </div>
        ) : (
          <div className="space-y-5">
            {product && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border bg-slate-50 p-3">
                <div className="flex items-center gap-3 min-w-0">
                  {product.image ? (
                    <img
                      src={product.image}
                      alt={product.name}
                      className="h-12 w-12 rounded object-cover border shrink-0 bg-white"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded border bg-white text-slate-400 shrink-0">
                      <Package className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-gray-900 truncate">
                      {product.name}
                    </p>
                    <p className="text-xs text-gray-500">
                      {product.code}
                      {product.supplierName || product.supplierDomain
                        ? ` · ${product.supplierName || product.supplierDomain}`
                        : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                      <span className="text-gray-600">
                        Venta actual:{" "}
                        <strong className="text-gray-900">
                          {formatToARS(product.sellPrice)}
                        </strong>
                      </span>
                      {currentMarginPct !== null && (
                        <Badge
                          variant="outline"
                          className={
                            currentMarginPct < 20
                              ? "bg-red-50 text-red-700 border-red-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }
                        >
                          Margen s/venta: {currentMarginPct}%
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                {product.supplierProductUrl && (
                  <a
                    href={product.supplierProductUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline shrink-0"
                  >
                    Ver en proveedor <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}

            {/* KPIs */}
            {stats && stats.count > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border bg-white p-2.5">
                  <p className="text-[11px] text-gray-500">Último costo</p>
                  <p className="text-base font-bold text-gray-900">
                    {formatToARS(stats.latestCost)}
                  </p>
                </div>
                <div className="rounded-lg border bg-white p-2.5">
                  <p className="text-[11px] text-gray-500">Mínimo / Máximo</p>
                  <p className="text-xs font-semibold text-gray-900 mt-0.5">
                    {formatToARS(stats.minCost)} — {formatToARS(stats.maxCost)}
                  </p>
                </div>
                <div className="rounded-lg border bg-white p-2.5">
                  <p className="text-[11px] text-gray-500">Promedio histórico</p>
                  <p className="text-base font-bold text-gray-900">
                    {formatToARS(stats.avgCost)}
                  </p>
                </div>
                <div className="rounded-lg border bg-white p-2.5">
                  <p className="text-[11px] text-gray-500">Variación acumulada</p>
                  <p
                    className={`text-base font-bold ${
                      stats.totalChangePercent > 0
                        ? "text-red-600"
                        : stats.totalChangePercent < 0
                        ? "text-emerald-600"
                        : "text-gray-700"
                    }`}
                  >
                    {stats.totalChangePercent > 0
                      ? `+${stats.totalChangePercent}%`
                      : `${stats.totalChangePercent}%`}
                  </p>
                </div>
              </div>
            )}

            {/* Gráfico de evolución */}
            {chartData.length >= 2 && (
              <div className="rounded-lg border bg-white p-3">
                <p className="text-xs font-semibold text-gray-700 mb-2">
                  Curva de evolución del precio
                </p>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="priceHistGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="fecha" tick={{ fontSize: 11 }} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickFormatter={(v) => `$${v}`}
                        width={65}
                      />
                      <Tooltip
                        formatter={(val: number) => [formatToARS(val), "Costo"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="costo"
                        stroke="#2563eb"
                        strokeWidth={2}
                        fill="url(#priceHistGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Registro manual rápido */}
            <form
              onSubmit={handleAddManual}
              className="rounded-lg border bg-slate-50 p-3 space-y-2"
            >
              <p className="text-xs font-semibold text-gray-700">
                Anotar nuevo precio de lista del proveedor
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="Nuevo costo ($)"
                  value={newCost}
                  onChange={(e) => setNewCost(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
                <Input
                  type="text"
                  placeholder="Proveedor (opcional)"
                  value={newSupplier}
                  onChange={(e) => setNewSupplier(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
                <Input
                  type="text"
                  placeholder="Nota (ej: lista mayo)"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="h-8 gap-1 text-xs"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Registrar
                </Button>
              </div>
            </form>

            {/* Tabla cronológica */}
            {entries.length === 0 ? (
              <div className="py-8 text-center text-sm text-gray-500 border rounded-lg">
                Todavía no hay registros de precio para este producto. Cuando
                confirms una compra o leas el carrito del proveedor, se guardará
                automáticamente.
              </div>
            ) : (
              <div className="space-y-2">
                {entries.map((e) => {
                  const badge = SOURCE_BADGE[e.source] || SOURCE_BADGE.compra;
                  const isUp = e.changePercent > 0;
                  const isDown = e.changePercent < 0;

                  return (
                    <div
                      key={e._id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border bg-white p-2.5 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-gray-900">
                            {formatDate(e.recordedAt)}
                          </span>
                          <Badge variant="outline" className={badge.className}>
                            {badge.label}
                          </Badge>
                          {(e.supplierName || e.supplierDomain) && (
                            <span className="text-gray-500">
                              · {e.supplierName || e.supplierDomain}
                            </span>
                          )}
                        </div>
                        {e.notes && (
                          <p className="text-[11px] text-gray-500 truncate">
                            {e.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-right">
                          <div className="flex items-center gap-1.5 justify-end">
                            {e.previousCost !== null && e.previousCost > 0 && (
                              <span className="text-gray-400 line-through">
                                {formatToARS(e.previousCost)}
                              </span>
                            )}
                            <span className="font-bold text-sm text-gray-900">
                              {formatToARS(e.unitCost)}
                            </span>
                          </div>
                        </div>

                        <Badge
                          variant="outline"
                          className={
                            isUp
                              ? "bg-red-50 text-red-700 border-red-200 gap-0.5"
                              : isDown
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 gap-0.5"
                              : "bg-slate-50 text-slate-600 border-slate-200 gap-0.5"
                          }
                        >
                          {isUp ? (
                            <ArrowUpRight className="h-3 w-3" />
                          ) : isDown ? (
                            <ArrowDownRight className="h-3 w-3" />
                          ) : (
                            <Minus className="h-3 w-3" />
                          )}
                          {isUp ? `+${e.changePercent}%` : `${e.changePercent}%`}
                        </Badge>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={deletingId === e._id}
                          onClick={() => handleDeleteEntry(e._id)}
                          className="h-7 w-7 text-gray-400 hover:text-red-600"
                          title="Eliminar registro"
                        >
                          {deletingId === e._id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
