"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  History,
  Loader2,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { formatDate, formatToARS } from "@/lib/utils";
import { CatalogProductOption } from "./types";
import { PriceHistoryModal } from "./PriceHistoryModal";

interface PriceSummaryRow {
  key: string;
  productId: string;
  productName: string;
  productCode: string;
  brand: string;
  category: string;
  image: string | null;
  supplierName: string;
  supplierDomain: string;
  supplierProductUrl: string;
  currentBuyPrice: number;
  currentSellPrice: number;
  lastSupplierPrice: number;
  previousSupplierPrice: number | null;
  changeAmount: number;
  changePercent: number;
  currentMarginPercent: number | null;
  minCost: number;
  maxCost: number;
  entriesCount: number;
  lastRecordedAt: string;
  lastSource: "compra" | "carrito_web" | "manual";
}

interface PriceHistoryKpis {
  totalProducts: number;
  totalRecords: number;
  increasesCount: number;
  decreasesCount: number;
  maxIncreasePercent: number;
  maxIncreaseProduct: string;
}

interface SupplierPriceHistoryTabProps {
  storeId: string;
  catalogProducts: CatalogProductOption[];
}

export function SupplierPriceHistoryTab({
  storeId,
  catalogProducts,
}: SupplierPriceHistoryTabProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [summaries, setSummaries] = useState<PriceSummaryRow[]>([]);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [kpis, setKpis] = useState<PriceHistoryKpis | null>(null);

  const [search, setSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [directionFilter, setDirectionFilter] = useState("all");
  const [daysFilter, setDaysFilter] = useState("all");

  // Modal de historial detallado
  const [detailTarget, setDetailTarget] = useState<{
    productId: string;
    name: string;
  } | null>(null);

  // Modal para registrar un precio manual desde el listado
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [manualProductId, setManualProductId] = useState("");
  const [manualCost, setManualCost] = useState("");
  const [manualSupplier, setManualSupplier] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [savingManual, setSavingManual] = useState(false);

  const loadData = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token || !storeId) return;

    try {
      setLoading(true);
      const params = new URLSearchParams({
        storeId,
        direction: directionFilter,
        days: daysFilter,
      });
      if (supplierFilter !== "all") params.set("supplier", supplierFilter);
      if (search.trim()) params.set("search", search.trim());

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

      setSummaries(data.summaries || []);
      setSuppliers(data.suppliers || []);
      setKpis(data.kpis || null);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo cargar el historial de precios.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [storeId, directionFilter, daysFilter, supplierFilter, search, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const costNum = parseFloat(manualCost);
    if (!manualProductId) {
      toast({
        title: "Elegí un producto",
        variant: "destructive",
      });
      return;
    }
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
      setSavingManual(true);
      const res = await fetch("/api/supplier-sync/price-history", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId,
          productId: manualProductId,
          unitCost: costNum,
          supplierName: manualSupplier.trim(),
          notes: manualNotes.trim(),
          source: "manual",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo registrar",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }

      toast({ title: "Precio registrado en el historial" });
      setAddModalOpen(false);
      setManualProductId("");
      setManualCost("");
      setManualSupplier("");
      setManualNotes("");
      loadData();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo guardar el precio.",
        variant: "destructive",
      });
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500">Productos con historial</p>
            <p className="text-2xl font-bold text-gray-900 mt-1">
              {kpis?.totalProducts || 0}
            </p>
            <p className="text-[11px] text-gray-400">
              {kpis?.totalRecords || 0} registros guardados
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 flex items-center gap-1">
              <TrendingUp className="h-3.5 w-3.5 text-red-500" /> Subas detectadas
            </p>
            <p className="text-2xl font-bold text-red-600 mt-1">
              {kpis?.increasesCount || 0}
            </p>
            <p className="text-[11px] text-gray-400">
              Último cambio mayor al anterior
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500 flex items-center gap-1">
              <TrendingDown className="h-3.5 w-3.5 text-emerald-600" /> Bajas detectadas
            </p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">
              {kpis?.decreasesCount || 0}
            </p>
            <p className="text-[11px] text-gray-400">
              Costo más barato que el anterior
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500">Mayor suba reciente</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">
              {kpis?.maxIncreasePercent ? `+${kpis.maxIncreasePercent}%` : "0%"}
            </p>
            <p className="text-[11px] text-gray-400 truncate">
              {kpis?.maxIncreaseProduct || "Sin aumentos en el filtro"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabla principal */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-blue-600" />
                Historial de Precios del Proveedor
              </CardTitle>
              <CardDescription>
                Se alimenta automáticamente con tus compras confirmadas y cada
                vez que la extensión detecta un cambio de precio en el carrito
                del proveedor.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadData}
                className="gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setAddModalOpen(true)}
                className="gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Registrar precio
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-gray-400" />
              <Input
                placeholder="Buscar producto, código o proveedor..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9 text-sm"
              />
            </div>

            <Select value={supplierFilter} onValueChange={setSupplierFilter}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Proveedor" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los proveedores</SelectItem>
                {suppliers.map((sup) => (
                  <SelectItem key={sup} value={sup}>
                    {sup}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={directionFilter} onValueChange={setDirectionFilter}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Variación" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las variaciones</SelectItem>
                <SelectItem value="up">Solo subas de precio</SelectItem>
                <SelectItem value="down">Solo bajas de precio</SelectItem>
              </SelectContent>
            </Select>

            <Select value={daysFilter} onValueChange={setDaysFilter}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todo el historial</SelectItem>
                <SelectItem value="30">Últimos 30 días</SelectItem>
                <SelectItem value="90">Últimos 90 días</SelectItem>
                <SelectItem value="365">Último año</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-gray-500 gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando historial de precios…
            </div>
          ) : summaries.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-500">
              No hay variaciones de precios registradas con estos filtros.
            </div>
          ) : (
            <>
              {/* Vista móvil */}
              <div className="space-y-3 md:hidden">
                {summaries.map((row) => {
                  const isUp = row.changePercent > 0;
                  const isDown = row.changePercent < 0;
                  return (
                    <div
                      key={row.key}
                      className="rounded-lg border bg-white p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {row.image ? (
                            <img
                              src={row.image}
                              alt={row.productName}
                              className="h-10 w-10 rounded object-cover border shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                              <Package className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900 truncate">
                              {row.productName}
                            </p>
                            <p className="text-xs text-gray-500 truncate">
                              {row.supplierName || "Sin proveedor"} ·{" "}
                              {row.entriesCount} reg.
                            </p>
                          </div>
                        </div>

                        <Badge
                          variant="outline"
                          className={
                            isUp
                              ? "bg-red-50 text-red-700 border-red-200 shrink-0"
                              : isDown
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 shrink-0"
                              : "bg-slate-50 text-slate-600 border-slate-200 shrink-0"
                          }
                        >
                          {isUp
                            ? `+${row.changePercent}%`
                            : `${row.changePercent}%`}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded bg-slate-50 p-2 text-xs">
                        <div>
                          <p className="text-gray-500">Anterior</p>
                          <p className="font-medium">
                            {row.previousSupplierPrice !== null
                              ? formatToARS(row.previousSupplierPrice)
                              : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-gray-500">Último costo</p>
                          <p className="font-bold text-gray-900">
                            {formatToARS(row.lastSupplierPrice)}
                          </p>
                        </div>
                        <div>
                          <p className="text-gray-500">Margen actual</p>
                          <p
                            className={`font-semibold ${
                              row.currentMarginPercent !== null &&
                              row.currentMarginPercent < 20
                                ? "text-red-600"
                                : "text-gray-900"
                            }`}
                          >
                            {row.currentMarginPercent !== null
                              ? `${row.currentMarginPercent}%`
                              : "—"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t text-xs">
                        <span className="text-gray-400">
                          {formatDate(row.lastRecordedAt)}
                        </span>
                        {row.productId && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setDetailTarget({
                                productId: row.productId,
                                name: row.productName,
                              })
                            }
                            className="h-7 gap-1 text-xs"
                          >
                            <History className="h-3.5 w-3.5" />
                            Ver evolución
                          </Button>
                        )}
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
                      <TableHead>Proveedor</TableHead>
                      <TableHead className="text-right">Costo Anterior</TableHead>
                      <TableHead className="text-right">Último Costo</TableHead>
                      <TableHead className="text-center">Variación</TableHead>
                      <TableHead className="text-right">Mín / Máx</TableHead>
                      <TableHead className="text-right">Venta / Margen</TableHead>
                      <TableHead className="text-right">Última fecha</TableHead>
                      <TableHead className="text-right">Historial</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summaries.map((row) => {
                      const isUp = row.changePercent > 0;
                      const isDown = row.changePercent < 0;

                      return (
                        <TableRow key={row.key}>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              {row.image ? (
                                <img
                                  src={row.image}
                                  alt={row.productName}
                                  className="h-9 w-9 rounded object-cover border shrink-0"
                                />
                              ) : (
                                <div className="flex h-9 w-9 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                                  <Package className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-medium text-gray-900 truncate max-w-[220px]">
                                  {row.productName}
                                </p>
                                <p className="text-xs text-gray-400">
                                  {row.productCode}
                                  {row.entriesCount > 0
                                    ? ` · ${row.entriesCount} reg.`
                                    : ""}
                                </p>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="text-xs text-gray-600">
                            <div className="flex items-center gap-1">
                              <span className="truncate max-w-[140px]">
                                {row.supplierName || "—"}
                              </span>
                              {row.supplierProductUrl && (
                                <a
                                  href={row.supplierProductUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:text-blue-800"
                                  title={row.supplierProductUrl}
                                >
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="text-right text-xs text-gray-500">
                            {row.previousSupplierPrice !== null
                              ? formatToARS(row.previousSupplierPrice)
                              : "—"}
                          </TableCell>

                          <TableCell className="text-right font-bold text-gray-900">
                            {formatToARS(row.lastSupplierPrice)}
                          </TableCell>

                          <TableCell className="text-center">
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
                              {isUp
                                ? `+${row.changePercent}%`
                                : `${row.changePercent}%`}
                            </Badge>
                          </TableCell>

                          <TableCell className="text-right text-xs text-gray-500">
                            <div>{formatToARS(row.minCost)}</div>
                            <div>{formatToARS(row.maxCost)}</div>
                          </TableCell>

                          <TableCell className="text-right text-xs">
                            <div className="font-medium text-gray-900">
                              {row.currentSellPrice > 0
                                ? formatToARS(row.currentSellPrice)
                                : "—"}
                            </div>
                            {row.currentMarginPercent !== null && (
                              <span
                                className={
                                  row.currentMarginPercent < 20
                                    ? "text-red-600 font-semibold"
                                    : "text-emerald-700"
                                }
                              >
                                {row.currentMarginPercent}% margen
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="text-right text-xs text-gray-500">
                            {formatDate(row.lastRecordedAt)}
                          </TableCell>

                          <TableCell className="text-right">
                            {row.productId && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setDetailTarget({
                                    productId: row.productId,
                                    name: row.productName,
                                  })
                                }
                                className="h-8 gap-1 text-xs"
                              >
                                <History className="h-3.5 w-3.5" />
                                Ver
                              </Button>
                            )}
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

      {/* Modal evolución detallada */}
      <PriceHistoryModal
        open={Boolean(detailTarget)}
        onOpenChange={(open) => !open && setDetailTarget(null)}
        storeId={storeId}
        productId={detailTarget?.productId || null}
        productNameFallback={detailTarget?.name}
        onChanged={loadData}
      />

      {/* Modal registrar precio manual */}
      <Dialog open={addModalOpen} onOpenChange={setAddModalOpen}>
        <DialogContent className="w-[95vw] sm:max-w-md p-4 sm:p-6 rounded-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-blue-600" />
              Registrar Precio de Proveedor
            </DialogTitle>
            <DialogDescription>
              Guardá un cambio de lista de precios sin registrar una compra.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveManual} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Producto</Label>
              <Select
                value={manualProductId}
                onValueChange={setManualProductId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Elegí un producto del catálogo" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {catalogProducts.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      {p.name} ({p.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="man-cost">Nuevo costo ($)</Label>
                <Input
                  id="man-cost"
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="0.00"
                  value={manualCost}
                  onChange={(e) => setManualCost(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="man-sup">Proveedor</Label>
                <Input
                  id="man-sup"
                  placeholder="Opcional"
                  value={manualSupplier}
                  onChange={(e) => setManualSupplier(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="man-notes">Nota / referencia</Label>
              <Input
                id="man-notes"
                placeholder="Ej: Lista WhatsApp mayo"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddModalOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={savingManual} className="gap-1.5">
                {savingManual && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar precio
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
