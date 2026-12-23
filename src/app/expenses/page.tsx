"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  DollarSign,
  TrendingUp,
  Layers,
  Wallet,
  Plus,
  RefreshCw,
  AlertTriangle,
  Receipt,
  BarChart3,
  History,
  Repeat,
  Calculator,
  Loader2,
  Store as StoreIcon,
  ShoppingCart,
  Clock,
  PackageCheck,
  Smartphone,
} from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import {
  BusinessExpenseRecord,
  ExpensesSummaryResponse,
  MerchandisePurchaseRecord,
  StoreOption,
} from "@/components/expenses/types";
import { ExpensesChartsSection } from "@/components/expenses/ExpensesChartsSection";
import { PurchaseHistoryTab } from "@/components/expenses/PurchaseHistoryTab";
import { RestockVsSalesTab } from "@/components/expenses/RestockVsSalesTab";
import { MarginCalculatorCard } from "@/components/expenses/MarginCalculatorCard";
import { PurchaseFormDialog } from "@/components/expenses/PurchaseFormDialog";
import { OperatingExpenseDialog } from "@/components/expenses/OperatingExpenseDialog";
import { SupplierRestockTab } from "@/components/expenses/SupplierRestockTab";
import { ReceiveOrderDialog } from "@/components/expenses/ReceiveOrderDialog";
import { SupplierPriceHistoryTab } from "@/components/expenses/SupplierPriceHistoryTab";

export default function ExpensesPage() {
  const { toast } = useToast();

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [daysFilter, setDaysFilter] = useState<string>("30");
  const [customFrom, setCustomFrom] = useState<string>("");
  const [customTo, setCustomTo] = useState<string>("");

  const [loading, setLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<ExpensesSummaryResponse | null>(null);
  const [purchases, setPurchases] = useState<MerchandisePurchaseRecord[]>([]);
  const [pendingPurchases, setPendingPurchases] = useState<
    MerchandisePurchaseRecord[]
  >([]);
  const [operatingExpenses, setOperatingExpenses] = useState<
    BusinessExpenseRecord[]
  >([]);

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [receivingPurchase, setReceivingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [operatingModalOpen, setOperatingModalOpen] = useState(false);

  const loadStores = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    try {
      const res = await fetch(
        "/api/stores?includePrivate=true&includeInactive=true",
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.stores) && data.stores.length > 0) {
        setStores(data.stores);
        setSelectedStoreId((prev) => prev || data.stores[0]._id);
      }
    } catch {
      // Fallback al store activo en el backend si falla listar
    }
  }, []);

  const loadAll = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (selectedStoreId) params.set("storeId", selectedStoreId);

      if (daysFilter === "custom" && customFrom) {
        params.set("from", customFrom);
        if (customTo) params.set("to", customTo);
      } else {
        params.set("days", daysFilter === "custom" ? "30" : daysFilter);
      }

      const qs = params.toString();
      const headers = { Authorization: `Bearer ${token}` };

      const pendingQs = selectedStoreId
        ? `storeId=${encodeURIComponent(selectedStoreId)}`
        : "";

      const [sumRes, purRes, opRes, recRes] = await Promise.all([
        fetch(`/api/expenses/summary?${qs}`, { headers }),
        fetch(`/api/expenses/purchases?${qs}`, { headers }),
        fetch(`/api/expenses/operating?${qs}`, { headers }),
        fetch(`/api/supplier-sync/receive${pendingQs ? `?${pendingQs}` : ""}`, {
          headers,
        }),
      ]);

      const [sumData, purData, opData, recData] = await Promise.all([
        sumRes.json(),
        purRes.json(),
        opRes.json(),
        recRes.json(),
      ]);

      if (!sumRes.ok || !sumData.success) {
        toast({
          title: "No se pudieron cargar los datos",
          description: sumData.error || "Verificá tu conexión o tienda activa.",
          variant: "destructive",
        });
        return;
      }

      setSummary(sumData);
      if (sumData.store?._id && !selectedStoreId) {
        setSelectedStoreId(sumData.store._id);
      }
      setPurchases(purData.success ? purData.purchases || [] : []);
      setPendingPurchases(recData.success ? recData.purchases || [] : []);
      setOperatingExpenses(opData.success ? opData.expenses || [] : []);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo cargar la sección de finanzas y gastos.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [selectedStoreId, daysFilter, customFrom, customTo, toast]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  useEffect(() => {
    if (daysFilter === "custom" && !customFrom) return;
    loadAll();
  }, [loadAll, daysFilter, customFrom]);

  const handleDeletePurchase = async (
    purchase: MerchandisePurchaseRecord,
    revertStock: boolean
  ) => {
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      const params = new URLSearchParams({
        id: purchase._id,
        revertStock: String(revertStock),
      });
      if (selectedStoreId) params.set("storeId", selectedStoreId);

      const res = await fetch(`/api/expenses/purchases?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo eliminar",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Compra eliminada",
        description: revertStock
          ? "Se eliminó la compra y se ajustó el stock."
          : "Se eliminó la compra del historial.",
      });
      loadAll();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo eliminar la compra.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteOperatingExpense = async (id: string) => {
    const confirmed = window.confirm("¿Eliminar este gasto operativo?");
    if (!confirmed) return;

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      const params = new URLSearchParams({ id });
      if (selectedStoreId) params.set("storeId", selectedStoreId);

      const res = await fetch(`/api/expenses/operating?${params.toString()}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo eliminar",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }

      toast({ title: "Gasto eliminado" });
      loadAll();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo eliminar el gasto.",
        variant: "destructive",
      });
    }
  };

  const m = summary?.margins;
  const cf = summary?.cashflow;
  const activeStoreId = selectedStoreId || summary?.store?._id || "";

  return (
    <div className="mx-auto max-w-7xl space-y-4 sm:space-y-6 p-3 sm:p-6">
      {/* Header y Controles */}
      <div className="flex flex-col gap-3 sm:gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 sm:text-3xl">
            Márgenes, Gastos y Reposición
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">
            Margen bruto, margen de contribución y margen neto real del negocio,
            junto al historial de compras de mercadería y contador de
            reposición.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/expenses/pendientes" className="flex-1 sm:flex-none">
            <Button
              variant="outline"
              className="w-full gap-1.5 border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs sm:text-sm"
            >
              <Clock className="h-4 w-4 text-amber-600" />
              Pendientes ({pendingPurchases.length})
            </Button>
          </Link>
          <Link href="/expenses/import" className="flex-1 sm:flex-none">
            <Button
              variant="outline"
              className="w-full gap-1.5 border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 text-xs sm:text-sm"
            >
              <Smartphone className="h-4 w-4 text-blue-600" />
              Carrito Móvil
            </Button>
          </Link>
          <Button
            onClick={() => {
              setEditingPurchase(null);
              setPurchaseModalOpen(true);
            }}
            disabled={!activeStoreId}
            className="flex-1 sm:flex-none gap-1.5 text-xs sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            Compra de Mercadería
          </Button>
          <Button
            variant="outline"
            onClick={() => setOperatingModalOpen(true)}
            disabled={!activeStoreId}
            className="flex-1 sm:flex-none gap-1.5 bg-white text-xs sm:text-sm"
          >
            <Receipt className="h-4 w-4" />
            Gasto Operativo
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={loadAll}
            disabled={loading}
            className="bg-white shrink-0"
            title="Actualizar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Filtros de Tienda y Período */}
      <Card>
        <CardContent className="p-3 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3">
          {stores.length > 1 && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <StoreIcon className="h-4 w-4 text-gray-500 shrink-0" />
              <Select
                value={selectedStoreId}
                onValueChange={(v) => setSelectedStoreId(v)}
              >
                <SelectTrigger className="w-full sm:w-48 h-9 text-sm">
                  <SelectValue placeholder="Elegir tienda" />
                </SelectTrigger>
                <SelectContent>
                  {stores.map((s) => (
                    <SelectItem key={s._id} value={s._id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 shrink-0">
              Período:
            </span>
            <Select value={daysFilter} onValueChange={setDaysFilter}>
              <SelectTrigger className="w-full sm:w-44 h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Últimos 7 días</SelectItem>
                <SelectItem value="30">Últimos 30 días</SelectItem>
                <SelectItem value="90">Últimos 90 días</SelectItem>
                <SelectItem value="365">Último año</SelectItem>
                <SelectItem value="all">Todo el historial</SelectItem>
                <SelectItem value="custom">Rango personalizado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {daysFilter === "custom" && (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-9 flex-1 sm:w-36 text-xs"
              />
              <span className="text-xs text-gray-400">a</span>
              <Input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-9 flex-1 sm:w-36 text-xs"
              />
            </div>
          )}

          {summary?.period?.label && (
            <Badge variant="secondary" className="self-start sm:self-auto sm:ml-auto">
              {summary.store?.name} · {summary.period.label}
            </Badge>
          )}
        </CardContent>
      </Card>

      {loading && !summary ? (
        <div className="flex items-center justify-center py-20 text-gray-500 gap-2">
          <Loader2 className="h-5 w-5 animate-spin" />
          Calculando márgenes y movimientos…
        </div>
      ) : (
        <>
          {/* Aviso si hay ventas sin precio de compra cargado */}
          {(m?.salesWithZeroCost || 0) > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                Tenés <strong>{m?.salesWithZeroCost}</strong> venta(s) en este
                período de productos con costo de compra en <code>$0</code>. Al
                registrar una compra podés marcar{" "}
                <em>&quot;Actualizar precio de compra&quot;</em> para que el CMV y
                los márgenes sean exactos.
              </span>
            </div>
          )}

          {/* KPIs principales de Márgenes */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Ingresos por Ventas
                  </span>
                  <div className="rounded-full bg-blue-100 p-2 text-blue-600">
                    <DollarSign className="h-4 w-4" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {formatToARS(m?.revenue || 0)}
                </p>
                <p className="text-xs text-gray-500">
                  {m?.unitsSold || 0} u. vendidas en {m?.salesCount || 0} ventas
                </p>
              </CardContent>
            </Card>

            <Card className="border-blue-200">
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                    Margen Bruto
                  </span>
                  <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                    {(m?.grossMarginPct || 0).toFixed(1)}%
                  </Badge>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {formatToARS(m?.grossMargin || 0)}
                </p>
                <p className="text-xs text-gray-500">
                  Ventas menos CMV ({formatToARS(m?.cogs || 0)})
                </p>
              </CardContent>
            </Card>

            <Card className="border-amber-200">
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                    Margen Contribución
                  </span>
                  <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                    {(m?.contributionMarginPct || 0).toFixed(1)}%
                  </Badge>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {formatToARS(m?.contributionMargin || 0)}
                </p>
                <p className="text-xs text-gray-500">
                  Tras envíos, comisiones y variables (
                  {formatToARS(m?.variableCosts?.total || 0)})
                </p>
              </CardContent>
            </Card>

            <Card
              className={
                (m?.netMargin || 0) >= 0
                  ? "border-emerald-300 bg-emerald-50/30"
                  : "border-red-300 bg-red-50/30"
              }
            >
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs font-semibold uppercase tracking-wide ${
                      (m?.netMargin || 0) >= 0
                        ? "text-emerald-700"
                        : "text-red-700"
                    }`}
                  >
                    Margen Neto
                  </span>
                  <Badge
                    className={
                      (m?.netMargin || 0) >= 0
                        ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                        : "bg-red-100 text-red-800 hover:bg-red-100"
                    }
                  >
                    {(m?.netMarginPct || 0).toFixed(1)}%
                  </Badge>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {formatToARS(m?.netMargin || 0)}
                </p>
                <p className="text-xs text-gray-500">
                  Descontando gastos fijos ({formatToARS(m?.fixedCosts || 0)})
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Estado de Resultados + Flujo de Caja de Mercadería */}
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Layers className="h-4 w-4 text-blue-600" />
                  Estado de Resultados del Negocio
                </CardTitle>
                <CardDescription>
                  Desglose paso a paso desde tus ventas brutas hasta la ganancia
                  neta.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between py-1 border-b">
                  <span className="font-medium text-gray-700">
                    (+) Ingresos por Ventas
                  </span>
                  <span className="font-semibold text-gray-900">
                    {formatToARS(m?.revenue || 0)}
                  </span>
                </div>
                <div className="flex justify-between py-1 text-gray-600">
                  <span>(-) Costo de Mercadería Vendida (CMV)</span>
                  <span className="text-red-600">
                    -{formatToARS(m?.cogs || 0)}
                  </span>
                </div>
                <div className="flex justify-between rounded bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-900">
                  <span>(=) Margen Bruto ({(m?.grossMarginPct || 0).toFixed(1)}%)</span>
                  <span>{formatToARS(m?.grossMargin || 0)}</span>
                </div>
                <div className="flex justify-between py-1 text-xs text-gray-600 pl-3">
                  <span>
                    (-) Envíos ({formatToARS(m?.variableCosts?.purchaseShipping || 0)}) +
                    Comisiones ({formatToARS(m?.variableCosts?.purchaseCommissions || 0)}) +
                    Otros var. (
                    {formatToARS(
                      (m?.variableCosts?.purchaseOther || 0) +
                        (m?.variableCosts?.operatingVariable || 0)
                    )}
                    )
                  </span>
                  <span className="text-red-600">
                    -{formatToARS(m?.variableCosts?.total || 0)}
                  </span>
                </div>
                <div className="flex justify-between rounded bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900">
                  <span>
                    (=) Margen de Contribución (
                    {(m?.contributionMarginPct || 0).toFixed(1)}%)
                  </span>
                  <span>{formatToARS(m?.contributionMargin || 0)}</span>
                </div>
                <div className="flex justify-between py-1 text-gray-600">
                  <span>(-) Gastos Fijos / Operativos</span>
                  <span className="text-red-600">
                    -{formatToARS(m?.fixedCosts || 0)}
                  </span>
                </div>
                <div
                  className={`flex justify-between rounded px-2.5 py-2 font-bold ${
                    (m?.netMargin || 0) >= 0
                      ? "bg-emerald-50 text-emerald-900"
                      : "bg-red-50 text-red-900"
                  }`}
                >
                  <span>(=) Margen Neto ({(m?.netMarginPct || 0).toFixed(1)}%)</span>
                  <span>{formatToARS(m?.netMargin || 0)}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Wallet className="h-4 w-4 text-purple-600" />
                  Flujo de Caja y Reposición (Período)
                </CardTitle>
                <CardDescription>
                  Dinero efectivamente desembolsado en mercadería y gastos vs
                  ingresos cobrados.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">
                    Compras de mercadería ({cf?.purchasesCount || 0} órdenes ·{" "}
                    {cf?.totalUnitsPurchased || 0} u.)
                  </span>
                  <span className="font-semibold">
                    {formatToARS(cf?.merchandisePurchasedSubtotal || 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">
                    Envíos, comisiones y extras en compras
                  </span>
                  <span className="font-medium">
                    {formatToARS(
                      (cf?.totalPurchasesSpent || 0) -
                        (cf?.merchandisePurchasedSubtotal || 0)
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">
                    Gastos operativos (var. + fijos)
                  </span>
                  <span className="font-medium">
                    {formatToARS(
                      (cf?.operatingVariable || 0) + (cf?.fixedCosts || 0)
                    )}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span className="text-gray-800">Total egresos del período</span>
                  <span className="text-red-600">
                    -{formatToARS(cf?.totalAllExpenses || 0)}
                  </span>
                </div>
                <div
                  className={`flex justify-between rounded-md px-3 py-2 font-bold ${
                    (cf?.cashflowBalance || 0) >= 0
                      ? "bg-slate-900 text-white"
                      : "bg-amber-50 border border-amber-200 text-amber-900"
                  }`}
                >
                  <span>Balance de Caja (Ventas - Egresos)</span>
                  <span>{formatToARS(cf?.cashflowBalance || 0)}</span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Pedidos pendientes de llegada (sin subir stock todavía) */}
          {pendingPurchases.length > 0 && (
            <Card className="border-amber-300 bg-amber-50/70">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base text-amber-950">
                  <Clock className="h-4 w-4 text-amber-600" />
                  Pedidos Pendientes de Llegada ({pendingPurchases.length})
                </CardTitle>
                <CardDescription className="text-amber-900/80">
                  Todavía no sumaron stock ni crearon productos nuevos. Cuando
                  llegue el paquete, tocá <strong>Dar OK / Recibir</strong> para
                  controlar cantidades y aplicar los cambios.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {pendingPurchases.map((p) => {
                  const createCount = p.items.filter(
                    (it) => it.pendingAction === "create"
                  ).length;
                  const restockCount = p.items.length - createCount;
                  const totalUnits = p.items.reduce(
                    (sum, it) => sum + (Number(it.quantity) || 0),
                    0
                  );

                  return (
                    <div
                      key={p._id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-amber-200 bg-white p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-gray-900">
                            {p.supplier || "Proveedor"}
                          </span>
                          <Badge variant="outline" className="text-[11px]">
                            {formatDate(p.purchaseDate)}
                          </Badge>
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 text-[11px]">
                            {totalUnits} u. ({restockCount} rep. · {createCount}{" "}
                            nuevos)
                          </Badge>
                        </div>
                        <p className="text-xs text-gray-500 truncate">
                          {p.items
                            .map((it) => `${it.quantity}× ${it.productName}`)
                            .join(", ")}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span className="text-sm font-bold text-gray-900">
                          {formatToARS(parseFloat(p.totalCost) || 0)}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setReceivingPurchase(p)}
                          className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <PackageCheck className="h-4 w-4" />
                          Dar OK / Recibir
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Pestañas principales */}
          <Tabs defaultValue="charts" className="space-y-4">
            <TabsList className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto h-auto gap-1 bg-white border p-1">
              <TabsTrigger value="charts" className="gap-1.5 text-xs sm:text-sm py-2">
                <BarChart3 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Gráficos</span>
              </TabsTrigger>
              <TabsTrigger value="history" className="gap-1.5 text-xs sm:text-sm py-2">
                <History className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Compras ({purchases.length})</span>
              </TabsTrigger>
              <TabsTrigger value="restock" className="gap-1.5 text-xs sm:text-sm py-2">
                <Repeat className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Reposición ({summary?.restockVsSales?.length || 0})</span>
              </TabsTrigger>
              <TabsTrigger value="supplier-order" className="gap-1.5 text-xs sm:text-sm py-2">
                <ShoppingCart className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Pedido Proveedor</span>
              </TabsTrigger>
              <TabsTrigger value="price-history" className="gap-1.5 text-xs sm:text-sm py-2">
                <DollarSign className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Precios Prov.</span>
              </TabsTrigger>
              <TabsTrigger value="calculator" className="gap-1.5 text-xs sm:text-sm py-2">
                <Calculator className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span>Calculadora</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="charts">
              <ExpensesChartsSection
                timeline={summary?.charts?.timeline || []}
                costBreakdown={summary?.charts?.costBreakdown || []}
                restockVsSales={summary?.restockVsSales || []}
              />
            </TabsContent>

            <TabsContent value="history">
              <PurchaseHistoryTab
                purchases={purchases}
                operatingExpenses={operatingExpenses}
                onNewPurchase={() => {
                  setEditingPurchase(null);
                  setPurchaseModalOpen(true);
                }}
                onEditPurchase={(p) => {
                  setEditingPurchase(p);
                  setPurchaseModalOpen(true);
                }}
                onConfirmReceivePurchase={(p) => setReceivingPurchase(p)}
                onDeletePurchase={handleDeletePurchase}
                onNewOperatingExpense={() => setOperatingModalOpen(true)}
                onDeleteOperatingExpense={handleDeleteOperatingExpense}
              />
            </TabsContent>

            <TabsContent value="restock">
              <RestockVsSalesTab rows={summary?.restockVsSales || []} />
            </TabsContent>

            <TabsContent value="supplier-order">
              {activeStoreId ? (
                <SupplierRestockTab storeId={activeStoreId} />
              ) : null}
            </TabsContent>

            <TabsContent value="price-history">
              {activeStoreId ? (
                <SupplierPriceHistoryTab
                  storeId={activeStoreId}
                  catalogProducts={summary?.catalogProducts || []}
                />
              ) : null}
            </TabsContent>

            <TabsContent value="calculator">
              <MarginCalculatorCard
                defaultRevenue={m?.revenue || 100000}
                defaultCogs={m?.cogs || 45000}
                defaultVariableCosts={m?.variableCosts?.total || 12000}
                defaultFixedCosts={m?.fixedCosts || 15000}
              />
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Modales */}
      <PurchaseFormDialog
        open={purchaseModalOpen}
        onOpenChange={setPurchaseModalOpen}
        storeId={activeStoreId}
        catalogProducts={summary?.catalogProducts || []}
        editingPurchase={editingPurchase}
        onSaved={loadAll}
        onDeletePurchase={handleDeletePurchase}
      />

      <OperatingExpenseDialog
        open={operatingModalOpen}
        onOpenChange={setOperatingModalOpen}
        storeId={activeStoreId}
        onSaved={loadAll}
      />

      <ReceiveOrderDialog
        open={Boolean(receivingPurchase)}
        onOpenChange={(open) => !open && setReceivingPurchase(null)}
        storeId={activeStoreId}
        purchase={receivingPurchase}
        catalogProducts={summary?.catalogProducts || []}
        onConfirmed={loadAll}
      />
    </div>
  );
}
