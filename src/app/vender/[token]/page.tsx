"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Search,
  X,
  Plus,
  Minus,
  CheckCircle2,
  Package,
  ShoppingBag,
  Loader2,
  AlertCircle,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { formatToARS } from "@/lib/utils";

interface QuickProduct {
  _id: string;
  name: string;
  brand: string;
  category: string;
  code: string;
  barcode: string;
  stock: number;
  sellPrice: string;
  basePrice: string;
  hasDiscount: boolean;
  discountPercentage: number;
  image: string | null;
}

interface QuickStore {
  name: string;
  logoUrl: string;
  primaryColor: string;
}

interface SessionSale {
  _id: string;
  productName: string;
  quantity: number;
  sellPrice: string;
  total: number;
  stockRestante: number;
  createdAt: string;
}

export default function QuickSalePage() {
  const params = useParams();
  const token = String(params?.token || "");
  const { toast } = useToast();

  const [store, setStore] = useState<QuickStore | null>(null);
  const [products, setProducts] = useState<QuickProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [invalidError, setInvalidError] = useState("");

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<QuickProduct | null>(null);
  const [priceInput, setPriceInput] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  const [lastSaleBanner, setLastSaleBanner] = useState<SessionSale | null>(null);
  const [sessionSales, setSessionSales] = useState<SessionSale[]>([]);

  const loadCatalog = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setInvalidError("");
      const res = await fetch(`/api/quick-sale/${encodeURIComponent(token)}`);
      const data = await res.json();

      if (!res.ok || !data.success) {
        setInvalidError(
          data.error || "Este link de venta no es válido o fue desactivado."
        );
        return;
      }

      setStore(data.store);
      setProducts(data.products || []);
    } catch {
      setInvalidError("No se pudo conectar con la tienda. Intentá de nuevo.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [products, search]);

  const selectProduct = (product: QuickProduct) => {
    if (product.stock <= 0) {
      toast({
        title: "Sin stock",
        description: `"${product.name}" no tiene unidades disponibles.`,
        variant: "destructive",
      });
      return;
    }
    setSelected(product);
    setPriceInput(String(parseFloat(product.sellPrice) || 0));
    setQuantity(1);
  };

  const parsedPrice = parseFloat(priceInput);
  const validPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0;
  const saleTotal = validPrice ? parsedPrice * quantity : 0;

  const handleSell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;

    if (!validPrice) {
      toast({
        title: "Precio inválido",
        description: "Ingresá un precio de venta válido.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch(`/api/quick-sale/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selected._id,
          quantity,
          sellPrice: parsedPrice,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo vender",
          description: data.error || "Revisá el stock e intentá de nuevo.",
          variant: "destructive",
        });
        // Refrescar catálogo por si cambió el stock
        loadCatalog();
        return;
      }

      const registered: SessionSale = data.sale;

      // Actualizar stock en memoria al instante
      setProducts((prev) =>
        prev.map((p) =>
          p._id === selected._id
            ? { ...p, stock: registered.stockRestante }
            : p
        )
      );

      setLastSaleBanner(registered);
      setSessionSales((prev) => [registered, ...prev].slice(0, 15));
      setSelected(null);
      setSearch("");

      toast({
        title: "¡Venta registrada!",
        description: `${registered.productName} × ${registered.quantity} — ${formatToARS(registered.total)}`,
      });
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo registrar la venta. Intentá de nuevo.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !store && !invalidError) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-gray-500 gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
        <p className="text-sm font-medium">Cargando venta rápida…</p>
      </div>
    );
  }

  if (invalidError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border bg-white p-6 text-center shadow-sm space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-gray-900">
            Link no disponible
          </h1>
          <p className="text-sm text-gray-600">{invalidError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      {/* Header compacto sticky */}
      <header className="sticky top-0 z-20 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-md px-4 py-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {store?.logoUrl ? (
                <img
                  src={store.logoUrl}
                  alt={store.name}
                  className="h-9 w-9 rounded-lg object-cover border shrink-0"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0">
                  <ShoppingBag className="h-5 w-5" />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold text-gray-900 leading-tight">
                  {store?.name || "Tienda"}
                </h1>
                <p className="text-xs font-medium text-emerald-700">
                  Acceso rápido de ventas
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={loadCatalog}
              disabled={loading}
              className="h-9 w-9 shrink-0 text-gray-500"
              title="Actualizar stock"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>

          {/* Buscador móvil (16px para evitar zoom en iOS) */}
          <div className="relative">
            <Search className="absolute left-3 top-3 h-5 w-5 text-gray-400" />
            <Input
              type="search"
              placeholder="Buscar producto, código o barras..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 pl-10 pr-10 text-base bg-slate-50 border-slate-200 rounded-xl"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-3 top-3 text-gray-400 hover:text-gray-600"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-md px-4 pt-4 space-y-4">
        {/* Confirmación de última venta */}
        {lastSaleBanner && !selected && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900 shadow-xs">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">
                ¡Venta registrada! ({lastSaleBanner.quantity}×)
              </p>
              <p className="text-xs text-emerald-800 truncate">
                {lastSaleBanner.productName} ·{" "}
                <strong>{formatToARS(lastSaleBanner.total)}</strong> · Quedan{" "}
                {lastSaleBanner.stockRestante} u.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastSaleBanner(null)}
              className="text-emerald-700 hover:text-emerald-900"
              aria-label="Cerrar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Panel de venta del producto seleccionado */}
        {selected && (
          <form
            onSubmit={handleSell}
            className="rounded-2xl border-2 border-emerald-500 bg-white p-4 shadow-md space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {selected.image ? (
                  <img
                    src={selected.image}
                    alt={selected.name}
                    className="h-14 w-14 rounded-xl object-cover border shrink-0"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 text-slate-400 shrink-0">
                    <Package className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-bold text-gray-900 leading-snug">
                    {selected.name}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                    {selected.code && <span>{selected.code}</span>}
                    <Badge
                      variant="secondary"
                      className="bg-emerald-50 text-emerald-700"
                    >
                      Stock: {selected.stock}
                    </Badge>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-full p-1.5 text-gray-400 hover:bg-slate-100 hover:text-gray-700"
                aria-label="Cancelar selección"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Precio editable */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="quick-sale-price"
                  className="text-xs font-semibold uppercase tracking-wide text-gray-600"
                >
                  Precio de venta unitario ($)
                </label>
                {parseFloat(priceInput) !== parseFloat(selected.sellPrice) && (
                  <button
                    type="button"
                    onClick={() =>
                      setPriceInput(String(parseFloat(selected.sellPrice) || 0))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Lista ({formatToARS(parseFloat(selected.sellPrice) || 0)})
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-lg font-bold text-gray-400">
                  $
                </span>
                <Input
                  id="quick-sale-price"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={priceInput}
                  onChange={(e) => setPriceInput(e.target.value)}
                  className="h-12 pl-8 text-lg font-bold text-gray-900 rounded-xl border-slate-300"
                  required
                />
              </div>
              <p className="text-[11px] text-gray-400">
                Podés modificar el precio si aplicás descuento o vendés a otro
                valor.
              </p>
            </div>

            {/* Cantidad + Total */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">
                  Cantidad
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg bg-white"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="w-8 text-center text-lg font-bold text-gray-900">
                    {quantity}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg bg-white"
                    onClick={() =>
                      setQuantity((q) => Math.min(selected.stock, q + 1))
                    }
                    disabled={quantity >= selected.stock}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs font-medium text-gray-500">Total</p>
                <p className="text-2xl font-extrabold text-gray-900">
                  {formatToARS(saleTotal)}
                </p>
              </div>
            </div>

            <Button
              type="submit"
              disabled={submitting || !validPrice}
              className="h-12 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-base font-semibold gap-2 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Registrando venta…
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-5 w-5" />
                  Vender ahora ({formatToARS(saleTotal)})
                </>
              )}
            </Button>
          </form>
        )}

        {/* Lista de productos para elegir */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {search
                ? `Resultados (${filteredProducts.length})`
                : `Productos disponibles (${filteredProducts.length})`}
            </p>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-2xl border bg-white p-8 text-center text-sm text-gray-500">
              No encontramos productos para &quot;{search}&quot;.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredProducts.map((product) => {
                const isSelected = selected?._id === product._id;
                const outOfStock = product.stock <= 0;
                const priceNum = parseFloat(product.sellPrice) || 0;

                return (
                  <button
                    key={product._id}
                    type="button"
                    onClick={() => selectProduct(product)}
                    disabled={outOfStock}
                    className={`w-full text-left rounded-xl border bg-white p-3 flex items-center gap-3 transition-all active:scale-[0.99] ${
                      isSelected
                        ? "border-emerald-500 ring-2 ring-emerald-200"
                        : outOfStock
                        ? "opacity-55 cursor-not-allowed bg-slate-50"
                        : "border-slate-200 hover:border-blue-300 shadow-xs"
                    }`}
                  >
                    {product.image ? (
                      <img
                        src={product.image}
                        alt={product.name}
                        className="h-12 w-12 rounded-lg object-cover border shrink-0"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-100 text-slate-400 shrink-0">
                        <Package className="h-5 w-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-gray-900 truncate">
                        {product.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                        {product.code && <span>{product.code}</span>}
                        {product.brand && <span>· {product.brand}</span>}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${
                            outOfStock
                              ? "border-red-200 bg-red-50 text-red-700"
                              : product.stock <= 5
                              ? "border-amber-200 bg-amber-50 text-amber-800"
                              : "border-slate-200 text-slate-600"
                          }`}
                        >
                          {outOfStock ? "Sin stock" : `Stock: ${product.stock}`}
                        </Badge>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-base font-bold text-gray-900">
                        {formatToARS(priceNum)}
                      </p>
                      {!outOfStock && (
                        <span className="text-[11px] font-medium text-emerald-700">
                          Tocar p/ vender
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Historial corto de la sesión */}
        {sessionSales.length > 0 && (
          <div className="rounded-2xl border bg-white p-4 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Ventas registradas en esta sesión ({sessionSales.length})
            </p>
            <ul className="divide-y text-xs">
              {sessionSales.map((s) => (
                <li
                  key={s._id}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-gray-800 truncate">
                      {s.productName}
                    </p>
                    <p className="text-gray-400">
                      {s.quantity} u. × {formatToARS(parseFloat(s.sellPrice) || 0)}
                    </p>
                  </div>
                  <span className="font-bold text-emerald-700 shrink-0">
                    {formatToARS(s.total)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
