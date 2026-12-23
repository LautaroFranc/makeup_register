"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft,
  Clock,
  ExternalLink,
  FileDown,
  Loader2,
  Package,
  PackageCheck,
  RefreshCw,
  Search,
  Smartphone,
  Store as StoreIcon,
  Trash2,
} from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { exportPurchasesToPdf } from "@/lib/exportPurchasePdf";
import {
  CatalogProductOption,
  MerchandisePurchaseRecord,
  StoreOption,
} from "@/components/expenses/types";
import { ReceiveOrderDialog } from "@/components/expenses/ReceiveOrderDialog";
import { MobileReorderDialog } from "@/components/expenses/MobileReorderDialog";

export default function PendingPurchasesPage() {
  const { toast } = useToast();

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [purchases, setPurchases] = useState<MerchandisePurchaseRecord[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductOption[]>(
    []
  );
  const [search, setSearch] = useState<string>("");

  const [receivingPurchase, setReceivingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [reorderingPurchase, setReorderingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [deletingPurchase, setDeletingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
      // Fallback al store activo en backend
    }
  }, []);

  const loadPending = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const qs = selectedStoreId
        ? `?storeId=${encodeURIComponent(selectedStoreId)}`
        : "";
      const [pendingRes, prodRes] = await Promise.all([
        fetch(`/api/supplier-sync/receive${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/products/private${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      const pendingData = await pendingRes.json();
      if (pendingRes.ok && pendingData.success) {
        setPurchases(pendingData.purchases || []);
        if (!selectedStoreId && pendingData.store?._id) {
          setSelectedStoreId(pendingData.store._id);
        }
      } else {
        toast({
          title: "Error al cargar pendientes",
          description: pendingData.error || "Intentá nuevamente.",
          variant: "destructive",
        });
      }

      if (prodRes.ok) {
        const prodData = await prodRes.json().catch(() => null);
        const list = Array.isArray(prodData?.products)
          ? prodData.products
          : Array.isArray(prodData)
          ? prodData
          : [];
        setCatalogProducts(
          list.map((p: any) => ({
            _id: String(p._id),
            name: p.name || "",
            code: p.code || "",
            buyPrice: String(p.buyPrice || "0"),
            sellPrice: String(p.sellPrice || "0"),
            stock: Number(p.stock) || 0,
            image: p.images?.[0] || p.image || null,
          }))
        );
      }
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudieron cargar las compras pendientes.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [selectedStoreId, toast]);

  useEffect(() => {
    loadStores();
  }, [loadStores]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchases;
    return purchases.filter(
      (p) =>
        (p.supplier || "").toLowerCase().includes(q) ||
        (p.notes || "").toLowerCase().includes(q) ||
        p.items.some(
          (it) =>
            it.productName.toLowerCase().includes(q) ||
            (it.productCode || "").toLowerCase().includes(q)
        )
    );
  }, [purchases, search]);

  const summaryStats = useMemo(() => {
    const totalUnits = filtered.reduce(
      (sum, p) =>
        sum + p.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0),
      0
    );
    const totalCost = filtered.reduce(
      (sum, p) => sum + (parseFloat(p.totalCost) || 0),
      0
    );
    const newProducts = filtered.reduce(
      (sum, p) =>
        sum + p.items.filter((it) => it.pendingAction === "create").length,
      0
    );
    return { totalUnits, totalCost, newProducts };
  }, [filtered]);

  const handleConfirmDelete = async () => {
    if (!deletingPurchase) return;
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setDeletingId(deletingPurchase._id);
      const params = new URLSearchParams({
        purchaseId: deletingPurchase._id,
        ...(selectedStoreId ? { storeId: selectedStoreId } : {}),
      });
      const res = await fetch(
        `/api/supplier-sync/receive?${params.toString()}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo eliminar",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }

      toast({ title: "Compra pendiente eliminada" });
      setDeletingPurchase(null);
      loadPending();
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo eliminar la compra pendiente.",
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportPdf = (
    list: MerchandisePurchaseRecord[],
    title?: string
  ) => {
    if (!list.length) return;
    const opened = exportPurchasesToPdf(list, { title });
    if (!opened) {
      toast({
        title: "Ventana emergente bloqueada",
        description: "Permití las ventanas emergentes para generar el PDF.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-3 sm:p-6">
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Clock className="h-6 w-6 text-amber-600" />
            <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">
              Compras Pendientes de Llegada
            </h1>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">
            Acceso rápido para controlar pedidos que todavía no sumaron stock,
            recomprar desde el celular o confirmar su llegada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/expenses/import">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100"
            >
              <Smartphone className="h-4 w-4" />
              Importar Carrito Móvil
            </Button>
          </Link>
          <Link href="/expenses">
            <Button variant="outline" size="sm" className="gap-1.5 bg-white">
              <ArrowLeft className="h-4 w-4" />
              Márgenes y Gastos
            </Button>
          </Link>
          {filtered.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                handleExportPdf(filtered, "Compras Pendientes de Llegada")
              }
              className="gap-1.5 bg-white"
            >
              <FileDown className="h-4 w-4" />
              Exportar PDF
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={loadPending}
            disabled={loading}
            className="bg-white h-9 w-9"
            title="Actualizar"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Buscador + tienda + resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-gray-500">Pedidos pendientes</p>
            <p className="text-2xl font-bold text-amber-700">
              {filtered.length}
            </p>
            <p className="text-[11px] text-gray-400">
              {summaryStats.totalUnits} u. · {summaryStats.newProducts} nuevos
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-xs text-gray-500">Total pendiente</p>
            <p className="text-2xl font-bold text-gray-900">
              {formatToARS(summaryStats.totalCost)}
            </p>
            <p className="text-[11px] text-gray-400">Mercadería + envío/comis.</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5 flex flex-col justify-center gap-2">
            {stores.length > 1 && (
              <div className="flex items-center gap-2">
                <StoreIcon className="h-4 w-4 text-gray-400 shrink-0" />
                <Select
                  value={selectedStoreId}
                  onValueChange={(v) => setSelectedStoreId(v)}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Tienda" />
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
            <div className="relative">
              <Search className="h-4 w-4 absolute left-2.5 top-2 text-gray-400" />
              <Input
                placeholder="Buscar proveedor o producto..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-8 text-xs"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Lista de pendientes */}
      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12 text-sm text-gray-500 gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Cargando pedidos pendientes…
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <p className="text-sm font-medium text-gray-700">
              No tenés compras pendientes de llegada.
            </p>
            <p className="text-xs text-gray-500">
              Cuando cargues un pedido desde la extensión o desde Márgenes y
              Gastos como pendiente, aparecerá acá al instante.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((p) => {
            const totalUnits = p.items.reduce(
              (sum, it) => sum + (Number(it.quantity) || 0),
              0
            );
            const createCount = p.items.filter(
              (it) => it.pendingAction === "create"
            ).length;
            const restockCount = p.items.length - createCount;

            return (
              <Card
                key={p._id}
                className="border-amber-200 bg-white overflow-hidden"
              >
                <CardHeader className="bg-amber-50/70 pb-3 border-b border-amber-100">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base text-gray-900">
                          {p.supplier || "Proveedor"}
                        </CardTitle>
                        <Badge variant="outline" className="bg-white text-xs">
                          {formatDate(p.purchaseDate)}
                        </Badge>
                        <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 text-xs">
                          {totalUnits} u. ({restockCount} rep. · {createCount}{" "}
                          nuevos)
                        </Badge>
                      </div>
                      <CardDescription className="text-xs text-gray-600">
                        Mercadería:{" "}
                        <strong>
                          {formatToARS(parseFloat(p.merchandiseSubtotal) || 0)}
                        </strong>{" "}
                        · Envío:{" "}
                        <strong>
                          {formatToARS(parseFloat(p.shippingCost) || 0)}
                        </strong>{" "}
                        · Total:{" "}
                        <strong className="text-gray-900">
                          {formatToARS(parseFloat(p.totalCost) || 0)}
                        </strong>
                      </CardDescription>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setReceivingPurchase(p)}
                        className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <PackageCheck className="h-4 w-4" />
                        Dar OK / Editar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setReorderingPurchase(p)}
                        className="gap-1.5 border-blue-200 text-blue-700 hover:bg-blue-50 bg-white"
                      >
                        <Smartphone className="h-4 w-4" />
                        Recomprar Móvil
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleExportPdf(
                            [p],
                            `Pendiente - ${p.supplier || "Proveedor"} (${formatDate(
                              p.purchaseDate
                            )})`
                          )
                        }
                        className="gap-1.5 bg-white"
                      >
                        <FileDown className="h-4 w-4" />
                        PDF
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setDeletingPurchase(p)}
                        className="h-8 w-8 text-red-600 hover:bg-red-50 bg-white"
                        title="Eliminar pedido pendiente"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-3 sm:p-4">
                  <ul className="divide-y">
                    {p.items.map((it, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        {it.imageUrl ? (
                          <img
                            src={it.imageUrl}
                            alt={it.productName}
                            className="h-11 w-11 rounded object-cover border bg-slate-50 shrink-0"
                          />
                        ) : (
                          <div className="flex h-11 w-11 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                            <Package className="h-5 w-5" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="font-semibold">
                              {it.quantity}×
                            </Badge>
                            <span className="text-sm font-medium text-gray-900">
                              {it.productName}
                            </span>
                            {it.pendingAction === "create" && (
                              <Badge className="bg-indigo-100 text-indigo-800 hover:bg-indigo-100 text-[10px]">
                                Nuevo
                              </Badge>
                            )}
                          </div>
                          {it.supplierProductUrl && (
                            <a
                              href={it.supplierProductUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-0.5 max-w-full truncate"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {it.supplierProductUrl}
                              </span>
                            </a>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-xs font-semibold text-gray-900">
                            {formatToARS(parseFloat(it.unitCost) || 0)} c/u
                          </p>
                          <p className="text-[11px] text-gray-400">
                            Sub: {formatToARS(parseFloat(it.subtotal) || 0)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modales */}
      <ReceiveOrderDialog
        open={Boolean(receivingPurchase)}
        onOpenChange={(open) => !open && setReceivingPurchase(null)}
        storeId={selectedStoreId}
        purchase={receivingPurchase}
        catalogProducts={catalogProducts}
        onConfirmed={loadPending}
      />

      <MobileReorderDialog
        open={Boolean(reorderingPurchase)}
        onOpenChange={(open) => !open && setReorderingPurchase(null)}
        purchase={reorderingPurchase}
      />

      <AlertDialog
        open={Boolean(deletingPurchase)}
        onOpenChange={(open) => !open && setDeletingPurchase(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar pedido pendiente?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará el pedido pendiente de{" "}
              <strong>{deletingPurchase?.supplier || "Proveedor"}</strong>. Como
              todavía no había llegado, no afecta el stock actual.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingId)}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={Boolean(deletingId)}
              className="bg-red-600 hover:bg-red-700"
            >
              {deletingId ? "Eliminando..." : "Eliminar pendiente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
