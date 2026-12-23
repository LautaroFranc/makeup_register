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
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { CheckCircle2, Loader2, PackageCheck, Trash2 } from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { MerchandisePurchaseRecord } from "./types";

interface ReceiveDraftItem {
  index: number;
  productId?: string;
  action: "restock" | "create" | "skip";
  name: string;
  quantity: string;
  unitCost: string;
  sellPrice: string;
  category: string;
  brand: string;
  imageUrl?: string;
}

interface ReceiveOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  purchase: MerchandisePurchaseRecord | null;
  onConfirmed: () => void;
}

export function ReceiveOrderDialog({
  open,
  onOpenChange,
  storeId,
  purchase,
  onConfirmed,
}: ReceiveOrderDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<ReceiveDraftItem[]>([]);
  const [shippingCost, setShippingCost] = useState("0");
  const [commissionCost, setCommissionCost] = useState("0");
  const [otherCosts, setOtherCosts] = useState("0");
  const [notes, setNotes] = useState("");
  const [updateBuyPrice, setUpdateBuyPrice] = useState(true);

  useEffect(() => {
    if (!open || !purchase) return;
    setItems(
      purchase.items.map((it, idx) => ({
        index: idx,
        productId: it.productId,
        action:
          it.pendingAction || (it.productId ? "restock" : "create"),
        name: it.productName,
        quantity: String(it.quantity),
        unitCost: String(it.unitCost || "0"),
        sellPrice: String(it.sellPrice || "0"),
        category: it.category || "General",
        brand: it.brand || "",
        imageUrl: it.imageUrl || "",
      }))
    );
    setShippingCost(purchase.shippingCost || "0");
    setCommissionCost(purchase.commissionCost || "0");
    setOtherCosts(purchase.otherCosts || "0");
    setNotes(purchase.notes || "");
    setUpdateBuyPrice(true);
  }, [open, purchase]);

  const totals = useMemo(() => {
    const active = items.filter((it) => it.action !== "skip");
    const merch = active.reduce(
      (sum, it) =>
        sum +
        (Math.max(1, parseInt(it.quantity, 10) || 1) *
          Math.max(0, parseFloat(it.unitCost) || 0)),
      0
    );
    const extra =
      (parseFloat(shippingCost) || 0) +
      (parseFloat(commissionCost) || 0) +
      (parseFloat(otherCosts) || 0);
    return {
      restockCount: active.filter((i) => i.action === "restock").length,
      createCount: active.filter((i) => i.action === "create").length,
      merchandise: merch,
      total: merch + extra,
    };
  }, [items, shippingCost, commissionCost, otherCosts]);

  const updateField = <K extends keyof ReceiveDraftItem>(
    idx: number,
    field: K,
    value: ReceiveDraftItem[K]
  ) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it))
    );
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchase) return;

    const active = items.filter((it) => it.action !== "skip");
    if (!active.length) {
      toast({
        title: "Sin ítems activos",
        description: "Dejá al menos un producto para confirmar la recepción.",
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setSaving(true);
      const res = await fetch("/api/supplier-sync/receive", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          purchaseId: purchase._id,
          storeId,
          shippingCost: parseFloat(shippingCost) || 0,
          commissionCost: parseFloat(commissionCost) || 0,
          otherCosts: parseFloat(otherCosts) || 0,
          notes,
          updateBuyPrice,
          items: items.map((it) => ({
            index: it.index,
            action: it.action,
            productId: it.productId,
            name: it.name.trim(),
            quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
            unitCost: Math.max(0, parseFloat(it.unitCost) || 0),
            sellPrice:
              it.action === "create"
                ? Math.max(0, parseFloat(it.sellPrice) || 0)
                : undefined,
            category: it.category.trim() || "General",
            brand: it.brand.trim(),
            updateBuyPrice,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo confirmar",
          description: data.error || "Revisá los datos e intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "¡Llegada confirmada!",
        description: `${data.summary?.restockedCount || 0} repuestos y ${data.summary?.createdCount || 0} producto(s) nuevos ya impactaron en stock y gastos.`,
      });
      onConfirmed();
      onOpenChange(false);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo confirmar la recepción.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (!purchase) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-emerald-600" />
            Confirmar Llegada del Pedido
          </DialogTitle>
          <DialogDescription>
            Pedido de <strong>{purchase.supplier || "Proveedor"}</strong> (
            {formatDate(purchase.purchaseDate)}). Controlá cantidades y precios
            reales recibidos antes de sumar al stock y crear los productos
            nuevos.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4">
          <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1">
            {items.map((item, idx) => {
              const skipped = item.action === "skip";
              return (
                <div
                  key={item.index}
                  className={`rounded-lg border p-3 space-y-2.5 ${
                    skipped
                      ? "bg-slate-50 opacity-55"
                      : item.action === "create"
                      ? "border-indigo-200 bg-indigo-50/30"
                      : "border-emerald-200 bg-emerald-50/20"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-10 w-10 rounded object-cover border shrink-0"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={
                              skipped
                                ? "bg-slate-100 text-slate-600"
                                : item.action === "create"
                                ? "bg-indigo-100 text-indigo-800 border-indigo-200"
                                : "bg-emerald-100 text-emerald-800 border-emerald-200"
                            }
                          >
                            {skipped
                              ? "No llegó (omitir)"
                              : item.action === "create"
                              ? "Crear producto nuevo"
                              : "Reponer stock"}
                          </Badge>
                          {item.category && !skipped && (
                            <span className="text-xs text-gray-500">
                              {item.category}
                            </span>
                          )}
                        </div>
                        <p className="font-semibold text-sm text-gray-900 mt-1">
                          {item.name}
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateField(
                          idx,
                          "action",
                          skipped
                            ? item.productId
                              ? "restock"
                              : "create"
                            : "skip"
                        )
                      }
                      className="h-7 text-xs text-gray-500 hover:text-red-600 shrink-0 gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {skipped ? "Incluir" : "No llegó"}
                    </Button>
                  </div>

                  {!skipped && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Cant. recibida</Label>
                        <Input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) =>
                            updateField(idx, "quantity", e.target.value)
                          }
                          className="h-8 bg-white text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">Costo unit. ($)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.unitCost}
                          onChange={(e) =>
                            updateField(idx, "unitCost", e.target.value)
                          }
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                      {item.action === "create" && (
                        <>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Categoría</Label>
                            <Input
                              value={item.category}
                              onChange={(e) =>
                                updateField(idx, "category", e.target.value)
                              }
                              className="h-8 bg-white text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Precio Venta ($)</Label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.sellPrice}
                              onChange={(e) =>
                                updateField(idx, "sellPrice", e.target.value)
                              }
                              className="h-8 bg-white text-xs font-semibold"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">Envío real ($)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Comisión ($)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={commissionCost}
                onChange={(e) => setCommissionCost(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Otros ($)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={otherCosts}
                onChange={(e) => setOtherCosts(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 rounded-md border bg-blue-50/40 p-2.5 text-xs text-gray-800 cursor-pointer">
            <input
              type="checkbox"
              checked={updateBuyPrice}
              onChange={(e) => setUpdateBuyPrice(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300 text-blue-600"
            />
            Actualizar el costo de compra (buyPrice) de los productos repuestos
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-lg bg-slate-900 text-white px-4 py-3 text-xs">
            <span>
              Se repondrán <strong>{totals.restockCount}</strong> y se crearán{" "}
              <strong>{totals.createCount}</strong> producto(s) nuevos
            </span>
            <span className="text-sm font-bold">
              Total final: {formatToARS(totals.total)}
            </span>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Dar OK y Subir al Stock
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
