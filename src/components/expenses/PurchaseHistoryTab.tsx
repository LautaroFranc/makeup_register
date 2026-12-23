"use client";

import React, { useMemo, useState } from "react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import {
  Pencil,
  Trash2,
  Search,
  Package,
  Truck,
  Percent,
  Receipt,
  Plus,
  FileDown,
  ExternalLink,
  Smartphone,
} from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { exportPurchasesToPdf } from "@/lib/exportPurchasePdf";
import { useToast } from "@/hooks/use-toast";
import { MobileReorderDialog } from "./MobileReorderDialog";
import {
  BusinessExpenseRecord,
  MerchandisePurchaseRecord,
} from "./types";

interface PurchaseHistoryTabProps {
  purchases: MerchandisePurchaseRecord[];
  operatingExpenses: BusinessExpenseRecord[];
  onNewPurchase: () => void;
  onEditPurchase: (purchase: MerchandisePurchaseRecord) => void;
  onConfirmReceivePurchase: (purchase: MerchandisePurchaseRecord) => void;
  onDeletePurchase: (purchase: MerchandisePurchaseRecord, revertStock: boolean) => Promise<void>;
  onNewOperatingExpense: () => void;
  onDeleteOperatingExpense: (id: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<string, string> = {
  envio: "Envío",
  comision: "Comisión",
  embalaje: "Embalaje",
  publicidad: "Publicidad",
  impuestos: "Impuestos",
  alquiler: "Alquiler",
  servicios: "Servicios",
  otro: "Otro",
};

export function PurchaseHistoryTab({
  purchases,
  operatingExpenses,
  onNewPurchase,
  onEditPurchase,
  onConfirmReceivePurchase,
  onDeletePurchase,
  onNewOperatingExpense,
  onDeleteOperatingExpense,
}: PurchaseHistoryTabProps) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [deletingPurchase, setDeletingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);
  const [revertStockOnDelete, setRevertStockOnDelete] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reorderingPurchase, setReorderingPurchase] =
    useState<MerchandisePurchaseRecord | null>(null);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return purchases;
    return purchases.filter(
      (p) =>
        (p.supplier || "").toLowerCase().includes(q) ||
        (p.notes || "").toLowerCase().includes(q) ||
        (p.otherCostsDetail || "").toLowerCase().includes(q) ||
        p.items.some(
          (it) =>
            it.productName.toLowerCase().includes(q) ||
            (it.productCode || "").toLowerCase().includes(q)
        )
    );
  }, [purchases, search]);

  const totals = useMemo(() => {
    return filteredPurchases.reduce(
      (acc, p) => ({
        merchandise: acc.merchandise + (parseFloat(p.merchandiseSubtotal) || 0),
        shipping: acc.shipping + (parseFloat(p.shippingCost) || 0),
        commission: acc.commission + (parseFloat(p.commissionCost) || 0),
        other: acc.other + (parseFloat(p.otherCosts) || 0),
        total: acc.total + (parseFloat(p.totalCost) || 0),
      }),
      { merchandise: 0, shipping: 0, commission: 0, other: 0, total: 0 }
    );
  }, [filteredPurchases]);

  const confirmDeletePurchase = async () => {
    if (!deletingPurchase) return;
    setDeletingId(deletingPurchase._id);
    await onDeletePurchase(
      deletingPurchase,
      Boolean(deletingPurchase.stockUpdated && revertStockOnDelete)
    );
    setDeletingId(null);
    setDeletingPurchase(null);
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
        description:
          "Permití las ventanas emergentes en tu navegador para generar el PDF.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Resumen rápido de compras */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-blue-100 p-2 text-blue-600">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Solo Mercadería</p>
              <p className="text-lg font-bold text-gray-900">
                {formatToARS(totals.merchandise)}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-amber-100 p-2 text-amber-600">
              <Truck className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Envíos</p>
              <p className="text-lg font-bold text-gray-900">
                {formatToARS(totals.shipping)}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-purple-100 p-2 text-purple-600">
              <Percent className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Comisiones + Otros</p>
              <p className="text-lg font-bold text-gray-900">
                {formatToARS(totals.commission + totals.other)}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900 text-white">
          <CardContent className="p-4">
            <p className="text-xs text-slate-300">
              Total Invertido ({filteredPurchases.length} compras)
            </p>
            <p className="text-lg font-bold">{formatToARS(totals.total)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabla de Compras de Mercadería */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Historial de Gastos de Mercadería
              </CardTitle>
              <CardDescription>
                Detalle de cada compra: productos adquiridos, fecha, proveedor,
                envíos, comisiones y costos extra.
              </CardDescription>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <Input
                  placeholder="Buscar producto o proveedor..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8 w-full sm:w-56 h-9 text-sm"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    handleExportPdf(
                      filteredPurchases,
                      "Historial de Gastos de Mercadería"
                    )
                  }
                  disabled={filteredPurchases.length === 0}
                  className="gap-1.5 h-9"
                >
                  <FileDown className="h-4 w-4" />
                  Exportar PDF
                </Button>
                <Button size="sm" onClick={onNewPurchase} className="gap-1.5 h-9">
                  <Plus className="h-4 w-4" />
                  Nueva Compra
                </Button>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredPurchases.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500">
              No hay compras de mercadería registradas en este período.
            </div>
          ) : (
            <>
              {/* Vista móvil en tarjetas */}
              <div className="space-y-3 md:hidden">
                {filteredPurchases.map((p) => {
                  const ship = parseFloat(p.shippingCost) || 0;
                  const comm = parseFloat(p.commissionCost) || 0;
                  const other = parseFloat(p.otherCosts) || 0;
                  return (
                    <div
                      key={p._id}
                      className="rounded-lg border bg-white p-3.5 space-y-2.5 shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900">
                            {formatDate(p.purchaseDate)}
                          </p>
                          <p className="text-xs text-gray-500 truncate">
                            {p.supplier || "Sin proveedor"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-gray-900">
                            {formatToARS(parseFloat(p.totalCost) || 0)}
                          </p>
                          {p.status === "pendiente" ? (
                            <Badge
                              variant="outline"
                              className="mt-0.5 bg-amber-50 border-amber-300 text-amber-800 text-[10px]"
                            >
                              Pendiente de llegada
                            </Badge>
                          ) : p.stockUpdated ? (
                            <Badge
                              variant="secondary"
                              className="mt-0.5 bg-emerald-50 text-emerald-700 text-[10px]"
                            >
                              Sumado al stock
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <ul className="space-y-1.5 border-t pt-2">
                        {p.items.map((it, idx) => (
                          <li
                            key={idx}
                            className="flex items-center gap-2 text-xs"
                          >
                            {it.imageUrl ? (
                              <img
                                src={it.imageUrl}
                                alt={it.productName}
                                className="h-9 w-9 rounded object-cover border shrink-0 bg-slate-50"
                              />
                            ) : (
                              <div className="flex h-9 w-9 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="outline" className="font-semibold">
                                  {it.quantity}×
                                </Badge>
                                <span className="font-medium text-gray-800">
                                  {it.productName}
                                </span>
                                <span className="text-gray-400">
                                  ({formatToARS(parseFloat(it.unitCost) || 0)} c/u)
                                </span>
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
                          </li>
                        ))}
                      </ul>

                      <div className="grid grid-cols-2 gap-1.5 rounded bg-slate-50 p-2 text-[11px] text-gray-600">
                        <div>
                          Mercadería:{" "}
                          <span className="font-semibold text-gray-800">
                            {formatToARS(parseFloat(p.merchandiseSubtotal) || 0)}
                          </span>
                        </div>
                        <div>Envío: {formatToARS(ship)}</div>
                        <div>Comisión: {formatToARS(comm)}</div>
                        {other > 0 && <div>Otros: {formatToARS(other)}</div>}
                      </div>

                      {p.notes && (
                        <p className="text-xs italic text-gray-500">{p.notes}</p>
                      )}

                      <div className="flex flex-wrap justify-end gap-2 border-t pt-2">
                        {p.status === "pendiente" && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 gap-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            onClick={() => onConfirmReceivePurchase(p)}
                          >
                            Confirmar llegada (OK)
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 text-xs border-blue-200 text-blue-700 hover:bg-blue-50"
                          onClick={() => setReorderingPurchase(p)}
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          Recomprar (Móvil)
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 text-xs"
                          onClick={() =>
                            handleExportPdf(
                              [p],
                              `Compra - ${p.supplier || "Proveedor"} (${formatDate(
                                p.purchaseDate
                              )})`
                            )
                          }
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          PDF
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 text-xs"
                          onClick={() => onEditPurchase(p)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Editar
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 gap-1 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                          onClick={() => {
                            setRevertStockOnDelete(true);
                            setDeletingPurchase(p);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Eliminar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Vista escritorio en tabla */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha / Proveedor</TableHead>
                      <TableHead>Productos comprados</TableHead>
                      <TableHead className="text-right">Mercadería</TableHead>
                      <TableHead className="text-right">
                        Envío / Comis. / Otros
                      </TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPurchases.map((p) => {
                      const ship = parseFloat(p.shippingCost) || 0;
                      const comm = parseFloat(p.commissionCost) || 0;
                      const other = parseFloat(p.otherCosts) || 0;
                      return (
                        <TableRow key={p._id}>
                          <TableCell className="align-top whitespace-nowrap">
                            <p className="font-medium text-gray-900">
                              {formatDate(p.purchaseDate)}
                            </p>
                            <p className="text-xs text-gray-500">
                              {p.supplier || "Sin proveedor"}
                            </p>
                            {p.status === "pendiente" ? (
                              <Badge
                                variant="outline"
                                className="mt-1 bg-amber-50 border-amber-300 text-amber-800 text-[10px]"
                              >
                                Pendiente de llegada
                              </Badge>
                            ) : p.stockUpdated ? (
                              <Badge
                                variant="secondary"
                                className="mt-1 bg-emerald-50 text-emerald-700 text-[10px]"
                              >
                                Sumado al stock
                              </Badge>
                            ) : null}
                          </TableCell>

                          <TableCell className="align-top">
                            <ul className="space-y-1.5">
                              {p.items.map((it, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-center gap-2 text-xs"
                                >
                                  {it.imageUrl ? (
                                    <img
                                      src={it.imageUrl}
                                      alt={it.productName}
                                      className="h-9 w-9 rounded object-cover border shrink-0 bg-slate-50"
                                    />
                                  ) : (
                                    <div className="flex h-9 w-9 items-center justify-center rounded border bg-slate-100 text-slate-400 shrink-0">
                                      <Package className="h-4 w-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge variant="outline" className="font-semibold">
                                        {it.quantity}×
                                      </Badge>
                                      <span className="font-medium text-gray-800">
                                        {it.productName}
                                      </span>
                                      <span className="text-gray-400">
                                        ({formatToARS(parseFloat(it.unitCost) || 0)} c/u)
                                      </span>
                                    </div>
                                    {it.supplierProductUrl && (
                                      <a
                                        href={it.supplierProductUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-0.5 max-w-[340px] truncate"
                                      >
                                        <ExternalLink className="h-3 w-3 shrink-0" />
                                        <span className="truncate">
                                          {it.supplierProductUrl}
                                        </span>
                                      </a>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ul>
                            {p.notes && (
                              <p className="mt-1.5 text-xs italic text-gray-500">
                                {p.notes}
                              </p>
                            )}
                          </TableCell>

                          <TableCell className="align-top text-right font-medium">
                            {formatToARS(parseFloat(p.merchandiseSubtotal) || 0)}
                          </TableCell>

                          <TableCell className="align-top text-right text-xs text-gray-600 space-y-0.5">
                            <div>Envío: {formatToARS(ship)}</div>
                            <div>Comis: {formatToARS(comm)}</div>
                            {other > 0 && (
                              <div>
                                Otros: {formatToARS(other)}
                                {p.otherCostsDetail
                                  ? ` (${p.otherCostsDetail})`
                                  : ""}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="align-top text-right font-bold text-gray-900">
                            {formatToARS(parseFloat(p.totalCost) || 0)}
                          </TableCell>

                          <TableCell className="align-top text-right">
                            <div className="flex justify-end items-center gap-1">
                              {p.status === "pendiente" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => onConfirmReceivePurchase(p)}
                                  className="h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  Dar OK
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-blue-600 hover:bg-blue-50"
                                onClick={() => setReorderingPurchase(p)}
                                title="Recomprar desde el celular (checklist + links)"
                              >
                                <Smartphone className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-600 hover:text-indigo-600"
                                onClick={() =>
                                  handleExportPdf(
                                    [p],
                                    `Compra - ${p.supplier || "Proveedor"} (${formatDate(
                                      p.purchaseDate
                                    )})`
                                  )
                                }
                                title="Exportar esta compra a PDF con imágenes y links"
                              >
                                <FileDown className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-600 hover:text-blue-600"
                                onClick={() => onEditPurchase(p)}
                                title="Editar compra"
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-500 hover:text-red-600"
                                onClick={() => {
                                  setRevertStockOnDelete(true);
                                  setDeletingPurchase(p);
                                }}
                                title="Eliminar compra"
                              >
                                <Trash2 className="h-4 w-4" />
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

      {/* Tabla de Gastos Operativos */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Receipt className="h-4 w-4 text-emerald-600" />
                Otros Gastos del Negocio (Variables y Fijos)
              </CardTitle>
              <CardDescription>
                Comisiones de venta, envíos absorbidos, publicidad, alquiler o
                impuestos usados para calcular Contribución y Margen Neto.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={onNewOperatingExpense}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Registrar Gasto
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {operatingExpenses.length === 0 ? (
            <div className="py-6 text-center text-sm text-gray-500">
              No hay gastos operativos registrados en este período.
            </div>
          ) : (
            <>
              {/* Vista móvil en tarjetas */}
              <div className="space-y-2.5 md:hidden">
                {operatingExpenses.map((exp) => (
                  <div
                    key={exp._id}
                    className="rounded-lg border bg-white p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-sm text-gray-900">
                          {exp.concept}
                        </p>
                        <p className="text-xs text-gray-400">
                          {formatDate(exp.date)}
                        </p>
                      </div>
                      <span className="font-bold text-sm text-gray-900 shrink-0">
                        {formatToARS(parseFloat(exp.amount) || 0)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="text-[11px]">
                          {CATEGORY_LABELS[exp.category] || exp.category}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className={`text-[11px] ${
                            exp.costType === "variable"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-800"
                          }`}
                        >
                          {exp.costType === "variable"
                            ? "Variable (Contribución)"
                            : "Fijo (Neto)"}
                        </Badge>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-gray-500 hover:text-red-600"
                        onClick={() => onDeleteOperatingExpense(exp._id)}
                        title="Eliminar gasto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Vista escritorio en tabla */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Concepto</TableHead>
                      <TableHead>Categoría</TableHead>
                      <TableHead>Tipo de Costo</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                      <TableHead className="text-right">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {operatingExpenses.map((exp) => (
                      <TableRow key={exp._id}>
                        <TableCell className="whitespace-nowrap">
                          {formatDate(exp.date)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-gray-900">
                            {exp.concept}
                          </p>
                          {exp.notes && (
                            <p className="text-xs text-gray-400">{exp.notes}</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {CATEGORY_LABELS[exp.category] || exp.category}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="secondary"
                            className={
                              exp.costType === "variable"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-800"
                            }
                          >
                            {exp.costType === "variable"
                              ? "Variable (Contribución)"
                              : "Fijo (Margen Neto)"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-semibold text-gray-900">
                          {formatToARS(parseFloat(exp.amount) || 0)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-gray-500 hover:text-red-600"
                            onClick={() => onDeleteOperatingExpense(exp._id)}
                            title="Eliminar gasto"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Dialogo confirmar eliminación */}
      <AlertDialog
        open={Boolean(deletingPurchase)}
        onOpenChange={(open) => !open && setDeletingPurchase(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta compra?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará el registro de compra de{" "}
              <strong>
                {deletingPurchase?.supplier || "mercadería"} (
                {deletingPurchase
                  ? formatToARS(parseFloat(deletingPurchase.totalCost) || 0)
                  : ""}
                )
              </strong>
              . Esta acción también actualizará los gráficos y el contador de
              reposición.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deletingPurchase?.stockUpdated && (
            <label className="flex items-center gap-2 rounded-md border bg-amber-50 p-3 text-xs text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={revertStockOnDelete}
                onChange={(e) => setRevertStockOnDelete(e.target.checked)}
                className="h-4 w-4"
              />
              Restar del catálogo las cantidades que se habían sumado con esta
              compra.
            </label>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingId)}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeletePurchase}
              disabled={Boolean(deletingId)}
              className="bg-red-600 hover:bg-red-700"
            >
              {deletingId ? "Eliminando..." : "Eliminar compra"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MobileReorderDialog
        open={Boolean(reorderingPurchase)}
        onOpenChange={(open) => !open && setReorderingPurchase(null)}
        purchase={reorderingPurchase}
      />
    </div>
  );
}
