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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Loader2, PackagePlus } from "lucide-react";
import { formatToARS } from "@/lib/utils";
import { CatalogProductOption, MerchandisePurchaseRecord } from "./types";

interface ItemDraft {
  productId: string; // "__custom__" for manual entry
  productName: string;
  productCode: string;
  quantity: string;
  unitCost: string;
}

interface PurchaseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  catalogProducts: CatalogProductOption[];
  editingPurchase?: MerchandisePurchaseRecord | null;
  onSaved: () => void;
}

function todayInputValue(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return todayInputValue();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const EMPTY_ITEM: ItemDraft = {
  productId: "__custom__",
  productName: "",
  productCode: "",
  quantity: "1",
  unitCost: "0",
};

export function PurchaseFormDialog({
  open,
  onOpenChange,
  storeId,
  catalogProducts,
  editingPurchase,
  onSaved,
}: PurchaseFormDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const [purchaseDate, setPurchaseDate] = useState(todayInputValue());
  const [supplier, setSupplier] = useState("");
  const [items, setItems] = useState<ItemDraft[]>([{ ...EMPTY_ITEM }]);
  const [shippingCost, setShippingCost] = useState("0");
  const [commissionCost, setCommissionCost] = useState("0");
  const [otherCosts, setOtherCosts] = useState("0");
  const [otherCostsDetail, setOtherCostsDetail] = useState("");
  const [notes, setNotes] = useState("");
  const [updateStock, setUpdateStock] = useState(true);
  const [updateBuyPrice, setUpdateBuyPrice] = useState(false);
  const [productFilter, setProductFilter] = useState("");

  useEffect(() => {
    if (!open) return;

    if (editingPurchase) {
      setPurchaseDate(toDateInputValue(editingPurchase.purchaseDate));
      setSupplier(editingPurchase.supplier || "");
      setItems(
        editingPurchase.items.map((it) => ({
          productId: it.productId || "__custom__",
          productName: it.productName,
          productCode: it.productCode || "",
          quantity: String(it.quantity),
          unitCost: String(it.unitCost),
        }))
      );
      setShippingCost(editingPurchase.shippingCost || "0");
      setCommissionCost(editingPurchase.commissionCost || "0");
      setOtherCosts(editingPurchase.otherCosts || "0");
      setOtherCostsDetail(editingPurchase.otherCostsDetail || "");
      setNotes(editingPurchase.notes || "");
      setUpdateStock(Boolean(editingPurchase.stockUpdated));
      setUpdateBuyPrice(false);
    } else {
      setPurchaseDate(todayInputValue());
      setSupplier("");
      setItems([{ ...EMPTY_ITEM }]);
      setShippingCost("0");
      setCommissionCost("0");
      setOtherCosts("0");
      setOtherCostsDetail("");
      setNotes("");
      setUpdateStock(true);
      setUpdateBuyPrice(false);
    }
    setProductFilter("");
  }, [open, editingPurchase]);

  const filteredProducts = useMemo(() => {
    const q = productFilter.trim().toLowerCase();
    if (!q) return catalogProducts;
    return catalogProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.code || "").toLowerCase().includes(q)
    );
  }, [catalogProducts, productFilter]);

  const totals = useMemo(() => {
    const merchandiseSubtotal = items.reduce((acc, item) => {
      const qty = Math.max(0, parseInt(item.quantity, 10) || 0);
      const cost = Math.max(0, parseFloat(item.unitCost) || 0);
      return acc + qty * cost;
    }, 0);
    const ship = Math.max(0, parseFloat(shippingCost) || 0);
    const comm = Math.max(0, parseFloat(commissionCost) || 0);
    const other = Math.max(0, parseFloat(otherCosts) || 0);
    return {
      merchandiseSubtotal,
      totalCost: merchandiseSubtotal + ship + comm + other,
    };
  }, [items, shippingCost, commissionCost, otherCosts]);

  const handleSelectProduct = (idx: number, selectedId: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (selectedId === "__custom__") {
          return { ...item, productId: "__custom__", productCode: "" };
        }
        const prod = catalogProducts.find((p) => p._id === selectedId);
        if (!prod) return item;
        return {
          ...item,
          productId: prod._id,
          productName: prod.name,
          productCode: prod.code || "",
          unitCost:
            parseFloat(prod.buyPrice) > 0 ? prod.buyPrice : item.unitCost,
        };
      })
    );
  };

  const updateItemField = (
    idx: number,
    field: keyof ItemDraft,
    value: string
  ) => {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const addItemRow = () => {
    setItems((prev) => [...prev, { ...EMPTY_ITEM }]);
  };

  const removeItemRow = (idx: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem("token");
    if (!token) return;

    const preparedItems = items.map((it) => ({
      productId: it.productId !== "__custom__" ? it.productId : undefined,
      productName: it.productName.trim(),
      productCode: it.productCode.trim(),
      quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
      unitCost: Math.max(0, parseFloat(it.unitCost) || 0),
    }));

    if (preparedItems.some((it) => !it.productName)) {
      toast({
        title: "Faltan datos",
        description: "Seleccioná o escribí el nombre de cada producto.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSaving(true);
      const isEditing = Boolean(editingPurchase?._id);
      const res = await fetch("/api/expenses/purchases", {
        method: isEditing ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editingPurchase?._id,
          storeId,
          purchaseDate,
          supplier,
          items: preparedItems,
          shippingCost: parseFloat(shippingCost) || 0,
          commissionCost: parseFloat(commissionCost) || 0,
          otherCosts: parseFloat(otherCosts) || 0,
          otherCostsDetail,
          notes,
          updateStock,
          updateBuyPrice,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo guardar",
          description: data.error || "Revisá los datos e intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: isEditing ? "Compra actualizada" : "Compra registrada",
        description: updateStock
          ? "Se registró el gasto y se actualizó el stock del catálogo."
          : "Se registró el gasto de mercadería.",
      });
      onSaved();
      onOpenChange(false);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo guardar la compra.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-blue-600" />
            {editingPurchase
              ? "Editar Compra de Mercadería"
              : "Registrar Compra de Mercadería"}
          </DialogTitle>
          <DialogDescription>
            Cargá los productos repuestos, fecha, costo unitario y gastos
            asociados (envío, comisión, embalaje).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="purchase-date">Fecha de compra</Label>
              <Input
                id="purchase-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="purchase-supplier">Proveedor / Distribuidor</Label>
              <Input
                id="purchase-supplier"
                placeholder="Ej: Mayorista Once, Distribuidora X..."
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              />
            </div>
          </div>

          {/* Productos comprados */}
          <div className="space-y-3 rounded-lg border bg-slate-50/60 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="text-sm font-semibold text-gray-800">
                  Productos comprados
                </h4>
                <p className="text-xs text-gray-500">
                  Vinculá productos del catálogo para llevar el contador de
                  reposición y comparar contra ventas.
                </p>
              </div>
              <Input
                placeholder="Filtrar catálogo..."
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="h-8 w-full sm:w-48 bg-white text-xs"
              />
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => {
                const lineSubtotal =
                  (parseInt(item.quantity, 10) || 0) *
                  (parseFloat(item.unitCost) || 0);

                return (
                  <div
                    key={idx}
                    className="grid grid-cols-2 gap-2.5 rounded-md border bg-white p-3 sm:grid-cols-12 items-end"
                  >
                    <div className="col-span-2 sm:col-span-5 space-y-1">
                      <Label className="text-xs">Producto del catálogo</Label>
                      <Select
                        value={item.productId}
                        onValueChange={(val) => handleSelectProduct(idx, val)}
                      >
                        <SelectTrigger className="h-9 text-xs">
                          <SelectValue placeholder="Elegir producto..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__custom__">
                            + Producto manual (sin vincular)
                          </SelectItem>
                          {filteredProducts.map((p) => (
                            <SelectItem key={p._id} value={p._id}>
                              {p.name} {p.code ? `(${p.code})` : ""} — Stock:{" "}
                              {p.stock}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {item.productId === "__custom__" && (
                        <Input
                          placeholder="Nombre del producto..."
                          value={item.productName}
                          onChange={(e) =>
                            updateItemField(idx, "productName", e.target.value)
                          }
                          className="mt-1.5 h-8 text-xs"
                          required
                        />
                      )}
                    </div>

                    <div className="col-span-1 sm:col-span-2 space-y-1">
                      <Label className="text-xs">Cantidad</Label>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(e) =>
                          updateItemField(idx, "quantity", e.target.value)
                        }
                        className="h-9 text-xs"
                        required
                      />
                    </div>

                    <div className="col-span-1 sm:col-span-3 space-y-1">
                      <Label className="text-xs">Costo unitario ($)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unitCost}
                        onChange={(e) =>
                          updateItemField(idx, "unitCost", e.target.value)
                        }
                        className="h-9 text-xs"
                        required
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-2 flex items-center justify-between gap-2 pb-1">
                      <span className="text-xs font-semibold text-gray-700">
                        {formatToARS(lineSubtotal)}
                      </span>
                      {items.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:bg-red-50 hover:text-red-700"
                          onClick={() => removeItemRow(idx)}
                          title="Quitar fila"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addItemRow}
              className="gap-1.5 bg-white text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar otro producto a esta compra
            </Button>
          </div>

          {/* Costos adicionales */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="ship-cost">Costo de envío ($)</Label>
              <Input
                id="ship-cost"
                type="number"
                min="0"
                step="0.01"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comm-cost">Comisión ($)</Label>
              <Input
                id="comm-cost"
                type="number"
                min="0"
                step="0.01"
                value={commissionCost}
                onChange={(e) => setCommissionCost(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="other-cost">Otros gastos ($)</Label>
              <Input
                id="other-cost"
                type="number"
                min="0"
                step="0.01"
                value={otherCosts}
                onChange={(e) => setOtherCosts(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="other-detail">Detalle otros</Label>
              <Input
                id="other-detail"
                placeholder="Ej: Embalaje, seguro"
                value={otherCostsDetail}
                onChange={(e) => setOtherCostsDetail(e.target.value)}
              />
            </div>
          </div>

          {/* Opciones de catálogo + Notas */}
          <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={updateStock}
                onChange={(e) => setUpdateStock(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-blue-600"
              />
              <span className="text-xs font-medium text-gray-800">
                Sumar cantidades compradas al stock actual del catálogo
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={updateBuyPrice}
                onChange={(e) => setUpdateBuyPrice(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-blue-600"
              />
              <span className="text-xs font-medium text-gray-800">
                Actualizar el precio de compra (costo) de cada producto en el catálogo
              </span>
            </label>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="purchase-notes">Notas</Label>
            <Textarea
              id="purchase-notes"
              placeholder="Factura, medio de pago, detalles del envío..."
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {/* Resumen de totales */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg bg-slate-900 text-white px-4 py-3">
            <div className="text-xs text-slate-300">
              Mercadería:{" "}
              <span className="font-medium text-white">
                {formatToARS(totals.merchandiseSubtotal)}
              </span>{" "}
              · Adicionales:{" "}
              <span className="font-medium text-white">
                {formatToARS(totals.totalCost - totals.merchandiseSubtotal)}
              </span>
            </div>
            <div className="text-base font-bold">
              Total Compra: {formatToARS(totals.totalCost)}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saving} className="gap-2">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingPurchase ? "Guardar cambios" : "Registrar compra"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
