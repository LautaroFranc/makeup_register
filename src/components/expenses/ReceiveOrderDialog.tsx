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
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  Package,
  PackageCheck,
  Save,
  Trash2,
} from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { CatalogProductOption, MerchandisePurchaseRecord } from "./types";
import { SwipeToDeleteCard } from "./SwipeToDeleteCard";

interface ReceiveDraftItem {
  index: number;
  productId?: string;
  action: "restock" | "create" | "skip";
  name: string;
  quantity: string;
  unitCost: string;
  sellPrice: string;
  originalSellPrice: string;
  prevBuyPrice: number;
  category: string;
  brand: string;
  imageUrl?: string;
}

const EMPTY_CATALOG_PRODUCTS: CatalogProductOption[] = [];

interface ReceiveOrderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  purchase: MerchandisePurchaseRecord | null;
  catalogProducts?: CatalogProductOption[];
  onConfirmed: () => void;
}

export function ReceiveOrderDialog({
  open,
  onOpenChange,
  storeId,
  purchase,
  catalogProducts = EMPTY_CATALOG_PRODUCTS,
  onConfirmed,
}: ReceiveOrderDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [savingPending, setSavingPending] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [items, setItems] = useState<ReceiveDraftItem[]>([]);
  const [shippingCost, setShippingCost] = useState("0");
  const [commissionCost, setCommissionCost] = useState("0");
  const [otherCosts, setOtherCosts] = useState("0");
  const [notes, setNotes] = useState("");
  const [updateBuyPrice, setUpdateBuyPrice] = useState(true);

  useEffect(() => {
    if (!open || !purchase) return;
    const byId = new Map(catalogProducts.map((p) => [p._id, p]));
    setItems(
      purchase.items.map((it, idx) => {
        const catProd = it.productId ? byId.get(it.productId) : undefined;
        const catalogSell = catProd ? String(catProd.sellPrice || "0") : "0";
        const initialSell =
          it.sellPrice && parseFloat(it.sellPrice) > 0
            ? String(it.sellPrice)
            : catalogSell;
        return {
          index: idx,
          productId: it.productId,
          action: it.pendingAction || (it.productId ? "restock" : "create"),
          name: it.productName,
          quantity: String(it.quantity),
          unitCost: String(it.unitCost || "0"),
          sellPrice: initialSell,
          originalSellPrice: catalogSell,
          prevBuyPrice: catProd ? parseFloat(catProd.buyPrice) || 0 : 0,
          category: it.category || "General",
          brand: it.brand || "",
          imageUrl: it.imageUrl || "",
        };
      })
    );
    setShippingCost(purchase.shippingCost || "0");
    setCommissionCost(purchase.commissionCost || "0");
    setOtherCosts(purchase.otherCosts || "0");
    setNotes(purchase.notes || "");
    setUpdateBuyPrice(true);
  }, [open, purchase, catalogProducts]);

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

  const handleImageFile = async (idx: number, file?: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "Imagen muy pesada",
        description: "El máximo permitido es 5 MB.",
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setUploadingIdx(idx);
      const fd = new FormData();
      fd.append("image", file);
      const res = await fetch("/api/supplier-sync/upload-image", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.url) {
        toast({
          title: "Error al subir imagen",
          description: data.error || "Intentá nuevamente.",
          variant: "destructive",
        });
        return;
      }
      updateField(idx, "imageUrl", data.url);
      toast({ title: "Imagen subida a Cloudinary" });
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo subir la imagen.",
        variant: "destructive",
      });
    } finally {
      setUploadingIdx(null);
    }
  };

  const buildPayload = () => ({
    purchaseId: purchase?._id,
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
        it.action === "create" ||
        (parseFloat(it.sellPrice) > 0 && it.sellPrice !== it.originalSellPrice)
          ? Math.max(0, parseFloat(it.sellPrice) || 0)
          : undefined,
      category: it.category.trim() || "General",
      brand: it.brand.trim(),
      imageUrl: it.imageUrl?.trim() || "",
      updateBuyPrice,
    })),
  });

  const handleSavePending = async () => {
    if (!purchase) return;
    const active = items.filter((it) => it.action !== "skip");
    if (!active.length) {
      toast({
        title: "Sin ítems activos",
        description: "Dejá al menos un producto en el pedido.",
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setSavingPending(true);
      const res = await fetch("/api/supplier-sync/receive", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildPayload()),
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
        title: "Cambios guardados en pendiente",
        description: "El pedido sigue pendiente de llegada sin modificar stock.",
      });
      onConfirmed();
      onOpenChange(false);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo actualizar el pedido pendiente.",
        variant: "destructive",
      });
    } finally {
      setSavingPending(false);
    }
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
        body: JSON.stringify(buildPayload()),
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
          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {items.map((item, idx) => {
              const skipped = item.action === "skip";
              return (
                <SwipeToDeleteCard
                  key={item.index}
                  disabled={skipped}
                  deleteLabel="Soltar para quitar"
                  onDelete={() => updateField(idx, "action", "skip")}
                >
                  <div
                    className={`rounded-lg border p-3.5 space-y-2.5 ${
                      skipped
                        ? "bg-slate-50 opacity-65"
                        : item.action === "create"
                        ? "border-indigo-200 bg-white"
                        : "border-emerald-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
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
                            className={`font-semibold text-sm leading-snug ${
                              skipped ? "line-through text-gray-500" : "text-gray-900"
                            }`}
                          >
                            {item.name}
                          </p>
                          <Badge className="shrink-0 bg-slate-900 text-white hover:bg-slate-900 text-xs px-2 py-0.5">
                            {item.quantity}×
                          </Badge>
                        </div>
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
                              ? "Quitado (omitir)"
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
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <span className="text-[11px] text-gray-400 sm:hidden">
                        {skipped ? "Producto quitado" : "Deslizá → para eliminar"}
                      </span>
                      <span className="hidden sm:inline" />
                      <Button
                        type="button"
                        variant="outline"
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
                        className={`h-8 text-xs shrink-0 gap-1.5 ${
                          skipped
                            ? "text-emerald-700 border-emerald-200 bg-emerald-50 hover:bg-emerald-100"
                            : "text-red-600 border-red-200 bg-red-50/70 hover:bg-red-100 hover:text-red-700"
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {skipped ? "Incluir de nuevo" : "Eliminar"}
                      </Button>
                    </div>

                  {!skipped && (
                    <div className="space-y-2">
                      {item.action === "restock" &&
                        item.prevBuyPrice > 0 &&
                        Math.abs((parseFloat(item.unitCost) || 0) - item.prevBuyPrice) >= 0.01 && (
                          <div className="flex items-center justify-between rounded bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] text-amber-900">
                            <span>
                              Costo anterior en catálogo:{" "}
                              <strong>{formatToARS(item.prevBuyPrice)}</strong> →
                              Nuevo:{" "}
                              <strong>
                                {formatToARS(parseFloat(item.unitCost) || 0)}
                              </strong>
                            </span>
                            <span className="font-semibold">
                              Revisá tu precio de venta
                            </span>
                          </div>
                        )}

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
                        {item.action === "create" && (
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
                        )}
                      </div>

                      {item.action === "create" && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                          <Input
                            placeholder="URL de imagen del producto..."
                            value={item.imageUrl || ""}
                            onChange={(e) =>
                              updateField(idx, "imageUrl", e.target.value)
                            }
                            className="h-8 flex-1 bg-white text-xs"
                          />
                          <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-slate-50 shrink-0">
                            {uploadingIdx === idx ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
                            )}
                            {uploadingIdx === idx ? "Subiendo..." : "Subir foto"}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) =>
                                handleImageFile(idx, e.target.files?.[0])
                              }
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                  </div>
                </SwipeToDeleteCard>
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

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleSavePending}
              disabled={saving || savingPending}
              className="gap-1.5"
            >
              {savingPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Guardar cambios (pendiente)
            </Button>
            <Button
              type="submit"
              disabled={saving || savingPending}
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
