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
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Plus,
  Trash2,
  Loader2,
  PackagePlus,
  Package,
  Link2,
  Sparkles,
  ImagePlus,
  ExternalLink,
} from "lucide-react";
import { formatToARS } from "@/lib/utils";
import { CatalogProductOption, MerchandisePurchaseRecord } from "./types";
import { SwipeToDeleteCard } from "./SwipeToDeleteCard";

interface ItemDraft {
  productId: string; // "__custom__" for manual/new entry
  productName: string;
  productCode: string;
  quantity: string;
  unitCost: string;
  createInCatalog: boolean;
  category: string;
  brand: string;
  marginPercentage: string;
  sellPrice: string;
  supplierUrl: string;
  supplierSku?: string;
  supplierVariantId?: string;
  supplierDomain?: string;
  pendingAction?: "restock" | "create";
  imageUrl: string;
  description: string;
}

interface PurchaseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  catalogProducts: CatalogProductOption[];
  categories?: string[];
  editingPurchase?: MerchandisePurchaseRecord | null;
  onSaved: () => void;
  onDeletePurchase?: (
    purchase: MerchandisePurchaseRecord,
    revertStock: boolean
  ) => Promise<void>;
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

const EMPTY_CATEGORIES: string[] = [];

const EMPTY_ITEM: ItemDraft = {
  productId: "__custom__",
  productName: "",
  productCode: "",
  quantity: "1",
  unitCost: "0",
  createInCatalog: false,
  category: "General",
  brand: "",
  marginPercentage: "80",
  sellPrice: "0",
  supplierUrl: "",
  imageUrl: "",
  description: "",
};

export function PurchaseFormDialog({
  open,
  onOpenChange,
  storeId,
  catalogProducts,
  categories = EMPTY_CATEGORIES,
  editingPurchase,
  onSaved,
  onDeletePurchase,
}: PurchaseFormDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [confirmingDeleteWhole, setConfirmingDeleteWhole] = useState(false);
  const [deletingWhole, setDeletingWhole] = useState(false);
  const [importingIdx, setImportingIdx] = useState<number | null>(null);
  const [uploadingImageIdx, setUploadingImageIdx] = useState<number | null>(null);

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
      const byId = new Map(catalogProducts.map((p) => [p._id, p]));
      setPurchaseDate(toDateInputValue(editingPurchase.purchaseDate));
      setSupplier(editingPurchase.supplier || "");
      setItems(
        editingPurchase.items.map((it) => {
          const catProd = it.productId ? byId.get(it.productId) : undefined;
          return {
            ...EMPTY_ITEM,
            productId: it.productId || "__custom__",
            productName: it.productName,
            productCode: it.productCode || "",
            quantity: String(it.quantity),
            unitCost: String(it.unitCost),
            imageUrl: it.imageUrl || catProd?.image || "",
            supplierUrl: it.supplierProductUrl || "",
            supplierSku: it.supplierSku || "",
            supplierVariantId: it.supplierVariantId || "",
            supplierDomain: it.supplierDomain || "",
            pendingAction: it.pendingAction,
            category: it.category || "General",
            brand: it.brand || "",
            sellPrice: it.sellPrice || "0",
            marginPercentage:
              it.marginPercentage !== undefined
                ? String(it.marginPercentage)
                : "80",
            description: it.description || "",
          };
        })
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
      setItems([
        {
          ...EMPTY_ITEM,
          category: categories[0] || "General",
        },
      ]);
      setShippingCost("0");
      setCommissionCost("0");
      setOtherCosts("0");
      setOtherCostsDetail("");
      setNotes("");
      setUpdateStock(true);
      setUpdateBuyPrice(false);
    }
    setProductFilter("");
    setImportingIdx(null);
    setConfirmingDeleteWhole(false);
    setDeletingWhole(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const computeSellFromMargin = (costStr: string, marginStr: string) => {
    const cost = Math.max(0, parseFloat(costStr) || 0);
    const margin = Math.max(0, parseFloat(marginStr) || 0);
    return (cost * (1 + margin / 100)).toFixed(2);
  };

  const handleSelectProduct = (idx: number, selectedId: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (selectedId === "__custom__") {
          return {
            ...item,
            productId: "__custom__",
            productCode: "",
          };
        }
        const prod = catalogProducts.find((p) => p._id === selectedId);
        if (!prod) return item;
        return {
          ...item,
          productId: prod._id,
          productName: prod.name,
          productCode: prod.code || "",
          createInCatalog: false,
          imageUrl: prod.image || item.imageUrl,
          unitCost:
            parseFloat(prod.buyPrice) > 0 ? prod.buyPrice : item.unitCost,
        };
      })
    );
  };

  const updateItemField = <K extends keyof ItemDraft>(
    idx: number,
    field: K,
    value: ItemDraft[K]
  ) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, [field]: value };
        if (field === "unitCost" || field === "marginPercentage") {
          next.sellPrice = computeSellFromMargin(
            field === "unitCost" ? String(value) : next.unitCost,
            field === "marginPercentage" ? String(value) : next.marginPercentage
          );
        }
        return next;
      })
    );
  };

  const handleUploadNewProductImage = async (idx: number, file?: File | null) => {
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
      setUploadingImageIdx(idx);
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
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }
      updateItemField(idx, "imageUrl", data.url);
      toast({
        title: "Imagen subida",
        description: "Quedará guardada aunque el pedido quede pendiente.",
      });
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo subir la imagen.",
        variant: "destructive",
      });
    } finally {
      setUploadingImageIdx(null);
    }
  };

  const handleImportFromUrl = async (idx: number) => {
    const target = items[idx];
    if (!target?.supplierUrl.trim()) {
      toast({
        title: "Pegá un link primero",
        description: "Ingresá la URL del producto en la web del proveedor.",
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setImportingIdx(idx);
      const res = await fetch("/api/supplier-sync/import-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ url: target.supplierUrl.trim() }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo leer el link",
          description: data.error || "Completá los datos manualmente o usá la Extensión.",
          variant: "destructive",
        });
        return;
      }

      const p = data.product;
      setItems((prev) =>
        prev.map((it, i) => {
          if (i !== idx) return it;
          const nextCost = p.unitCost > 0 ? String(p.unitCost) : it.unitCost;
          return {
            ...it,
            productName: p.name || it.productName,
            brand: p.brand || it.brand,
            unitCost: nextCost,
            sellPrice: computeSellFromMargin(nextCost, it.marginPercentage),
            imageUrl: p.imageUrl || it.imageUrl,
            description: p.description || it.description,
            productCode: p.sku || it.productCode,
            supplierUrl: p.productUrl || it.supplierUrl,
            createInCatalog: true,
          };
        })
      );

      if (!supplier && p.supplierDomain) {
        setSupplier(p.supplierDomain);
      }

      toast({
        title: "Datos importados del proveedor",
        description: "Revisá categoría, margen y guardá la compra.",
      });
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo consultar el link del proveedor.",
        variant: "destructive",
      });
    } finally {
      setImportingIdx(null);
    }
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      { ...EMPTY_ITEM, category: categories[0] || "General" },
    ]);
  };

  const removeItemRow = (idx: number) => {
    setItems((prev) =>
      prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem("token");
    if (!token) return;

    if (items.some((it) => !it.productName.trim())) {
      toast({
        title: "Faltan datos",
        description: "Seleccioná o escribí el nombre de cada producto.",
        variant: "destructive",
      });
      return;
    }

    const isEditing = Boolean(editingPurchase?._id);
    const hasNewCatalogItems =
      !isEditing &&
      items.some((it) => it.productId === "__custom__" && it.createInCatalog);

    try {
      setSaving(true);

      if (hasNewCatalogItems) {
        // Flujo unificado: crea productos nuevos + repone existentes + registra compra
        const commitItems = items.map((it) => {
          const isNew = it.productId === "__custom__" && it.createInCatalog;
          if (it.productId !== "__custom__") {
            return {
              action: "restock" as const,
              productId: it.productId,
              name: it.productName.trim(),
              quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
              unitCost: Math.max(0, parseFloat(it.unitCost) || 0),
              updateBuyPrice,
            };
          }
          return {
            action: isNew ? ("create" as const) : ("restock" as const),
            name: it.productName.trim(),
            quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
            unitCost: Math.max(0, parseFloat(it.unitCost) || 0),
            sellPrice: Math.max(0, parseFloat(it.sellPrice) || 0),
            marginPercentage: Math.max(0, parseFloat(it.marginPercentage) || 0),
            category: it.category || "General",
            brand: it.brand || "",
            description: it.description || "",
            imageUrl: it.imageUrl || "",
            productUrl: it.supplierUrl || "",
            sku: it.productCode || "",
          };
        });

        // If user also kept unlinked manual items alongside new catalog items, create purchase via commit only if all are linked/created
        if (
          commitItems.some((c) => c.action === "restock" && !c.productId)
        ) {
          toast({
            title: "Vinculá o creá en catálogo",
            description:
              "Marcá 'Crear en catálogo' en los ítems nuevos o vinculalos a un producto existente.",
            variant: "destructive",
          });
          setSaving(false);
          return;
        }

        const res = await fetch("/api/supplier-sync/commit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            storeId,
            mode: updateStock ? "immediate" : "pending",
            purchaseDate,
            supplierName: supplier || "Proveedor",
            items: commitItems,
            shippingCost: parseFloat(shippingCost) || 0,
            commissionCost: parseFloat(commissionCost) || 0,
            otherCosts: parseFloat(otherCosts) || 0,
            otherCostsDetail,
            notes,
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
          title: updateStock
            ? "Compra + Alta completada"
            : "Guardado como pendiente de llegada",
          description: updateStock
            ? `Se crearon ${data.summary?.createdCount || 0} producto(s) nuevos y se registró la compra.`
            : "No se modificó el stock todavía. Podés darle OK cuando llegue el pedido.",
        });
        onSaved();
        onOpenChange(false);
        return;
      }

      const preparedItems = items.map((it) => ({
        productId: it.productId !== "__custom__" ? it.productId : undefined,
        productName: it.productName.trim(),
        productCode: it.productCode.trim(),
        quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
        unitCost: Math.max(0, parseFloat(it.unitCost) || 0),
        pendingAction: it.pendingAction,
        sellPrice:
          parseFloat(it.sellPrice) > 0 ? parseFloat(it.sellPrice) : undefined,
        marginPercentage: parseFloat(it.marginPercentage) || undefined,
        category: it.category || undefined,
        brand: it.brand || undefined,
        description: it.description || undefined,
        imageUrl: it.imageUrl || undefined,
        supplierProductUrl: it.supplierUrl || undefined,
        supplierSku: it.supplierSku || undefined,
        supplierVariantId: it.supplierVariantId || undefined,
        supplierDomain: it.supplierDomain || undefined,
      }));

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
      <DialogContent className="w-[96vw] sm:max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 rounded-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-blue-600" />
            {editingPurchase
              ? "Editar Compra de Mercadería"
              : "Registrar Compra de Mercadería"}
          </DialogTitle>
          <DialogDescription>
            Cargá los productos repuestos, o creá productos nuevos directo en
            tu catálogo pegando el link del proveedor.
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
                  Elegí existentes para sumar stock o creá productos nuevos al instante.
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
                const catalogMatch =
                  item.productId !== "__custom__"
                    ? catalogProducts.find((p) => p._id === item.productId)
                    : undefined;
                const previewImg = item.imageUrl || catalogMatch?.image || "";
                const canDeleteItem = items.length > 1;

                return (
                  <SwipeToDeleteCard
                    key={`${idx}-${item.productId}`}
                    disabled={!canDeleteItem}
                    onDelete={() => removeItemRow(idx)}
                  >
                    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-xs">
                      {/* Cabecera estilo ficha: foto grande + título + badge + botón Eliminar */}
                      <div className="flex items-start gap-3">
                        {previewImg ? (
                          <img
                            src={previewImg}
                            alt={item.productName || "Producto"}
                            className="h-14 w-14 rounded-lg object-cover border bg-slate-50 shrink-0"
                          />
                        ) : (
                          <div className="flex h-14 w-14 items-center justify-center rounded-lg border bg-slate-100 text-slate-400 shrink-0">
                            <Package className="h-6 w-6" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold leading-snug text-gray-900">
                              {item.productName || "Nuevo producto"}
                            </p>
                            <Badge className="shrink-0 bg-slate-900 text-white hover:bg-slate-900 text-xs px-2 py-0.5">
                              {Math.max(1, parseInt(item.quantity, 10) || 1)}×
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                            <span>
                              Subtotal:{" "}
                              <strong className="text-gray-900">
                                {formatToARS(lineSubtotal)}
                              </strong>
                            </span>
                            {item.productCode && (
                              <span className="text-gray-400">
                                · {item.productCode}
                              </span>
                            )}
                          </div>
                          {item.supplierUrl && (
                            <a
                              href={item.supplierUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline max-w-full truncate"
                            >
                              <ExternalLink className="h-3 w-3 shrink-0" />
                              <span className="truncate">{item.supplierUrl}</span>
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Controles de edición de la ficha */}
                      <div className="space-y-2.5 pt-1 border-t border-slate-100">
                        <div className="space-y-1">
                          <Label className="text-xs">Producto del catálogo</Label>
                          <Select
                            value={item.productId}
                            onValueChange={(val) => handleSelectProduct(idx, val)}
                          >
                            <SelectTrigger className="h-9 text-xs bg-slate-50/70">
                              <SelectValue placeholder="Elegir producto..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__custom__">
                                + Producto nuevo / manual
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
                              className="mt-1.5 h-9 text-xs"
                              required
                            />
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <Label className="text-xs">Cantidad</Label>
                            <Input
                              type="number"
                              min="1"
                              step="1"
                              value={item.quantity}
                              onChange={(e) =>
                                updateItemField(idx, "quantity", e.target.value)
                              }
                              className="h-9 text-xs font-semibold"
                              required
                            />
                          </div>

                          <div className="space-y-1">
                            <Label className="text-xs">Costo unitario ($)</Label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unitCost}
                              onChange={(e) =>
                                updateItemField(idx, "unitCost", e.target.value)
                              }
                              className="h-9 text-xs font-semibold"
                              required
                            />
                          </div>
                        </div>

                        {canDeleteItem && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-gray-400 sm:hidden">
                              Deslizá → para eliminar
                            </span>
                            <span className="hidden sm:inline" />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => removeItemRow(idx)}
                              className="h-8 gap-1.5 border-red-200 bg-red-50/70 text-xs font-semibold text-red-600 hover:bg-red-100 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Eliminar producto
                            </Button>
                          </div>
                        )}
                      </div>

                    {/* Opciones rápidas para dar de alta un producto nuevo directo */}
                    {!editingPurchase && item.productId === "__custom__" && (
                      <div className="rounded-md border border-indigo-100 bg-indigo-50/40 p-2.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-indigo-950">
                            <input
                              type="checkbox"
                              checked={item.createInCatalog}
                              onChange={(e) =>
                                updateItemField(
                                  idx,
                                  "createInCatalog",
                                  e.target.checked
                                )
                              }
                              className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                            />
                            Crear automáticamente como producto nuevo en el catálogo
                          </label>
                        </div>

                        {item.createInCatalog && (
                          <div className="space-y-2 pt-1">
                            <div className="flex flex-col sm:flex-row gap-2">
                              <div className="relative flex-1">
                                <Link2 className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-gray-400" />
                                <Input
                                  placeholder="Pegar URL del producto en el proveedor (opcional)..."
                                  value={item.supplierUrl}
                                  onChange={(e) =>
                                    updateItemField(
                                      idx,
                                      "supplierUrl",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 pl-8 bg-white text-xs"
                                />
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={importingIdx === idx}
                                onClick={() => handleImportFromUrl(idx)}
                                className="h-8 gap-1.5 bg-white text-xs shrink-0"
                              >
                                {importingIdx === idx ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                                )}
                                Leer desde Link
                              </Button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <div className="space-y-1">
                                <Label className="text-[11px]">Categoría</Label>
                                <Input
                                  list={`cat-list-${idx}`}
                                  value={item.category}
                                  onChange={(e) =>
                                    updateItemField(idx, "category", e.target.value)
                                  }
                                  placeholder="Categoría"
                                  className="h-8 bg-white text-xs"
                                />
                                <datalist id={`cat-list-${idx}`}>
                                  {categories.map((c) => (
                                    <option key={c} value={c} />
                                  ))}
                                </datalist>
                              </div>

                              <div className="space-y-1">
                                <Label className="text-[11px]">Marca</Label>
                                <Input
                                  value={item.brand}
                                  onChange={(e) =>
                                    updateItemField(idx, "brand", e.target.value)
                                  }
                                  placeholder="Opcional"
                                  className="h-8 bg-white text-xs"
                                />
                              </div>

                              <div className="space-y-1">
                                <Label className="text-[11px]">Margen (%)</Label>
                                <Input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={item.marginPercentage}
                                  onChange={(e) =>
                                    updateItemField(
                                      idx,
                                      "marginPercentage",
                                      e.target.value
                                    )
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
                                    updateItemField(
                                      idx,
                                      "sellPrice",
                                      e.target.value
                                    )
                                  }
                                  className="h-8 bg-white text-xs font-semibold"
                                />
                              </div>
                            </div>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              {item.imageUrl ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.productName || "Preview"}
                                  className="h-9 w-9 rounded object-cover border bg-white shrink-0"
                                />
                              ) : null}
                              <Input
                                placeholder="URL de imagen del producto (se sube a Cloudinary)..."
                                value={item.imageUrl}
                                onChange={(e) =>
                                  updateItemField(idx, "imageUrl", e.target.value)
                                }
                                className="h-8 flex-1 bg-white text-xs"
                              />
                              <label className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border bg-white px-2.5 text-xs font-medium text-gray-700 hover:bg-slate-50 shrink-0">
                                {uploadingImageIdx === idx ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
                                )}
                                {uploadingImageIdx === idx
                                  ? "Subiendo..."
                                  : "Subir foto"}
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) =>
                                    handleUploadNewProductImage(
                                      idx,
                                      e.target.files?.[0]
                                    )
                                  }
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    </div>
                  </SwipeToDeleteCard>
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
                Ya llegó el pedido: sumar stock (y crear productos nuevos) ahora mismo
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

          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between gap-2">
            {editingPurchase && onDeletePurchase ? (
              <Button
                type="button"
                variant={confirmingDeleteWhole ? "destructive" : "outline"}
                disabled={saving || deletingWhole}
                onClick={async () => {
                  if (!confirmingDeleteWhole) {
                    setConfirmingDeleteWhole(true);
                    return;
                  }
                  try {
                    setDeletingWhole(true);
                    await onDeletePurchase(
                      editingPurchase,
                      Boolean(editingPurchase.stockUpdated)
                    );
                    onOpenChange(false);
                  } finally {
                    setDeletingWhole(false);
                    setConfirmingDeleteWhole(false);
                  }
                }}
                className={
                  confirmingDeleteWhole
                    ? "gap-1.5"
                    : "gap-1.5 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                }
              >
                {deletingWhole ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {confirmingDeleteWhole
                  ? "¿Confirmar eliminar compra?"
                  : "Eliminar compra"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving || deletingWhole} className="gap-2">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingPurchase ? "Guardar cambios" : "Registrar compra"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
