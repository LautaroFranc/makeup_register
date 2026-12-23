"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  Package,
  ShoppingCart,
  Smartphone,
  Store as StoreIcon,
  Trash2,
} from "lucide-react";
import { formatToARS } from "@/lib/utils";
import { buildMobileCartBookmarklet } from "@/lib/mobileCartBookmarklet";
import { SwipeToDeleteCard } from "@/components/expenses/SwipeToDeleteCard";
import {
  MerchandisePurchaseRecord,
  StoreOption,
} from "@/components/expenses/types";

interface CompactBookmarkletItem {
  n?: string;
  name?: string;
  q?: number;
  quantity?: number;
  c?: number;
  unitCost?: number;
  s?: string;
  sku?: string;
  v?: string;
  variantId?: string;
  u?: string;
  productUrl?: string;
  m?: string;
  imageUrl?: string;
}

interface DecodedMobileCart {
  domain: string;
  platform: string;
  items: Array<{
    name: string;
    quantity: number;
    unitCost: number;
    sku: string;
    variantId: string;
    productUrl: string;
    imageUrl: string;
  }>;
}

interface MatchedImportRow {
  tempId: string;
  action: "restock" | "create" | "future" | "skip";
  productId: string;
  name: string;
  quantity: number;
  unitCost: number;
  sellPrice: number;
  marginPercentage: number;
  updateSellPrice: boolean;
  category: string;
  brand: string;
  description: string;
  imageUrl: string;
  sku: string;
  variantId: string;
  productUrl: string;
  supplierDomain: string;
  matchedProduct: {
    _id: string;
    name: string;
    code: string;
    stock: number;
    buyPrice: number;
    sellPrice: number;
    image: string | null;
  } | null;
}

interface CatalogOptionLite {
  _id: string;
  name: string;
  code: string;
  stock: number;
  buyPrice: number;
  sellPrice: number;
  category: string;
  image: string;
}

const SESSION_CART_KEY = "mr_mobile_cart_import_v1";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(d.getDate()).padStart(2, "0")}`;
}

function decodeBookmarkletPayload(hashStr: string): DecodedMobileCart | null {
  if (!hashStr || !hashStr.includes("cart=")) return null;
  const rawPart = hashStr.replace(/^#/, "").split("&").find((p) => p.startsWith("cart="));
  if (!rawPart) return null;

  const encoded = rawPart.slice("cart=".length);
  if (!encoded) return null;

  try {
    const b64 = decodeURIComponent(encoded);
    const jsonStr = decodeURIComponent(escape(atob(b64)));
    const parsed = JSON.parse(jsonStr);
    const rawItems: CompactBookmarkletItem[] = Array.isArray(parsed?.i)
      ? parsed.i
      : Array.isArray(parsed?.items)
      ? parsed.items
      : [];

    if (!rawItems.length) return null;

    return {
      domain: String(parsed?.d || parsed?.domain || "Proveedor"),
      platform: String(parsed?.p || parsed?.platform || "generic"),
      items: rawItems.map((it, idx) => ({
        name: String(it.n || it.name || `Producto ${idx + 1}`).trim(),
        quantity: Math.max(1, Number(it.q ?? it.quantity) || 1),
        unitCost: Math.max(0, Number(it.c ?? it.unitCost) || 0),
        sku: String(it.s || it.sku || "").trim(),
        variantId: String(it.v || it.variantId || "").trim(),
        productUrl: String(it.u || it.productUrl || "").trim(),
        imageUrl: String(it.m || it.imageUrl || "").trim(),
      })),
    };
  } catch {
    return null;
  }
}

function collectKeySet(it: {
  productUrl?: string;
  sku?: string;
  variantId?: string;
  productId?: string;
  name?: string;
}) {
  const keys: string[] = [];
  const u = (it.productUrl || "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "")
    .toLowerCase();
  if (u) keys.push(`url:${u}`);
  const s = (it.sku || "").trim().toLowerCase();
  const v = (it.variantId || "").trim().toLowerCase();
  if (s) keys.push(`sku:${s}::${v}`);
  if (it.productId) keys.push(`pid:${it.productId}`);
  const n = (it.name || "").trim().toLowerCase();
  if (n) keys.push(`name:${n}`);
  return keys;
}

export default function MobileCartImportPage() {
  const { toast } = useToast();
  const router = useRouter();

  const [stores, setStores] = useState<StoreOption[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<CatalogOptionLite[]>([]);
  const [pendingPurchases, setPendingPurchases] = useState<
    MerchandisePurchaseRecord[]
  >([]);

  const [decodedCart, setDecodedCart] = useState<DecodedMobileCart | null>(
    null
  );
  const [rows, setRows] = useState<MatchedImportRow[]>([]);
  const [matching, setMatching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);

  const [supplierName, setSupplierName] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [shippingCost, setShippingCost] = useState("0");
  const [commissionCost, setCommissionCost] = useState("0");
  const [immediateStock, setImmediateStock] = useState(false);
  const [targetPendingId, setTargetPendingId] = useState<string>("__new__");

  const [showSetup, setShowSetup] = useState(true);
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const [appOrigin, setAppOrigin] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setAppOrigin(window.location.origin);
    }
  }, []);

  const bookmarkletHref = useMemo(() => {
    if (!appOrigin) return "";
    return buildMobileCartBookmarklet(appOrigin);
  }, [appOrigin]);

  const loadStoresAndPending = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      const storeRes = await fetch(
        "/api/stores?includePrivate=true&includeInactive=true",
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const storeData = await storeRes.json();
      let activeId = selectedStoreId;
      if (storeData.success && Array.isArray(storeData.stores) && storeData.stores.length) {
        setStores(storeData.stores);
        if (!activeId) {
          activeId = storeData.stores[0]._id;
          setSelectedStoreId(activeId);
        }
      }

      const qs = activeId ? `?storeId=${encodeURIComponent(activeId)}` : "";
      const pendRes = await fetch(`/api/supplier-sync/receive${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const pendData = await pendRes.json();
      if (pendRes.ok && pendData.success) {
        setPendingPurchases(pendData.purchases || []);
      }
    } catch {
      // silencioso
    }
  }, [selectedStoreId]);

  useEffect(() => {
    loadStoresAndPending();
  }, [loadStoresAndPending]);

  const readCartFromUrlOrStorage = useCallback(() => {
    if (typeof window === "undefined") return;
    const fromHash = decodeBookmarkletPayload(window.location.hash);
    if (fromHash) {
      try {
        sessionStorage.setItem(SESSION_CART_KEY, JSON.stringify(fromHash));
      } catch {
        // ignorar
      }
      setDecodedCart(fromHash);
      setShowSetup(false);
      return;
    }

    try {
      const cached = sessionStorage.getItem(SESSION_CART_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as DecodedMobileCart;
        if (parsed?.items?.length) {
          setDecodedCart(parsed);
          setShowSetup(false);
        }
      }
    } catch {
      // ignorar
    }
  }, []);

  useEffect(() => {
    readCartFromUrlOrStorage();
    const onHashChange = () => readCartFromUrlOrStorage();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [readCartFromUrlOrStorage]);

  const runMatch = useCallback(
    async (cart: DecodedMobileCart, storeIdParam: string) => {
      const token = localStorage.getItem("token");
      if (!token || !cart.items.length) return;

      try {
        setMatching(true);
        const res = await fetch("/api/supplier-sync/match", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            storeId: storeIdParam || undefined,
            supplierDomain: cart.domain,
            supplierName: cart.domain,
            items: cart.items,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast({
            title: "Error al analizar carrito",
            description: data.error || "Intentá nuevamente.",
            variant: "destructive",
          });
          return;
        }

        const cats: string[] = data.categories || [];
        setCategories(cats);
        setCatalogOptions(data.catalogOptions || []);
        setSupplierName((prev) => prev || cart.domain || "Proveedor");

        const mapped: MatchedImportRow[] = (data.items || []).map(
          (item: any, idx: number) => {
            const inc = item.incoming || {};
            const isMatched = item.status === "matched" && Boolean(item.matchedProduct?._id);
            const unitCost = Number(inc.unitCost) || 0;
            const existingSell = Number(item.matchedProduct?.sellPrice) || 0;
            const marginPct =
              isMatched && unitCost > 0 && existingSell > 0
                ? Math.max(0, Math.round((existingSell / unitCost - 1) * 100))
                : 80;
            const sellPrice =
              isMatched && existingSell > 0
                ? existingSell
                : Number((unitCost * (1 + marginPct / 100)).toFixed(2));

            return {
              tempId: item.tempId || `mob-${idx}`,
              action: isMatched ? "restock" : "create",
              productId: item.matchedProduct?._id || "",
              name: isMatched ? item.matchedProduct.name : inc.name || "",
              quantity: Math.max(1, Number(inc.quantity) || 1),
              unitCost,
              sellPrice,
              marginPercentage: marginPct,
              updateSellPrice: false,
              category: cats[0] || "General",
              brand: inc.brand || "",
              description: inc.description || "",
              imageUrl: inc.imageUrl || item.matchedProduct?.image || "",
              sku: inc.sku || "",
              variantId: inc.variantId || "",
              productUrl: inc.productUrl || "",
              supplierDomain: inc.supplierDomain || cart.domain || "",
              matchedProduct: item.matchedProduct || null,
            };
          }
        );

        setRows(mapped);
      } catch {
        toast({
          title: "Error de conexión",
          description: "No se pudo matchear con tu catálogo.",
          variant: "destructive",
        });
      } finally {
        setMatching(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (decodedCart && stores.length > 0) {
      runMatch(decodedCart, selectedStoreId);
    } else if (decodedCart) {
      runMatch(decodedCart, "");
    }
  }, [decodedCart, selectedStoreId, stores.length, runMatch]);

  const updateRow = (idx: number, patch: Partial<MatchedImportRow>) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, ...patch } : r))
    );
  };

  const removeRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
    toast({ title: "Producto quitado de la lista" });
  };

  const handleUploadImage = async (idx: number, file?: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "Imagen muy pesada",
        description: "El máximo es 5 MB.",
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
          title: "No se pudo subir",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }
      updateRow(idx, { imageUrl: data.url });
      toast({ title: "Foto subida a Cloudinary" });
    } catch {
      toast({
        title: "Error de conexión",
        variant: "destructive",
      });
    } finally {
      setUploadingIdx(null);
    }
  };

  const summary = useMemo(() => {
    const active = rows.filter((r) => r.action !== "skip");
    const merch = active.reduce((s, r) => s + r.quantity * r.unitCost, 0);
    const total =
      merch +
      (parseFloat(shippingCost) || 0) +
      (parseFloat(commissionCost) || 0);
    return {
      count: active.length,
      restock: active.filter((r) => r.action === "restock").length,
      create: active.filter((r) => r.action === "create").length,
      merch,
      total,
    };
  }, [rows, shippingCost, commissionCost]);

  const handleCopyBookmarklet = async () => {
    if (!bookmarkletHref) return;
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      setCopiedBookmarklet(true);
      toast({
        title: "Código copiado",
        description: "Pegalo como URL de un favorito llamado 'Leer Carrito'.",
      });
      setTimeout(() => setCopiedBookmarklet(false), 3000);
    } catch {
      toast({
        title: "No se pudo copiar automático",
        description: "Mantené presionado el recuadro de código y copialo.",
        variant: "destructive",
      });
    }
  };

  const handleDiscardImport = () => {
    setDecodedCart(null);
    setRows([]);
    setShowSetup(true);
    try {
      sessionStorage.removeItem(SESSION_CART_KEY);
    } catch {
      // ignorar
    }
    if (typeof window !== "undefined" && window.location.hash) {
      history.replaceState(null, "", window.location.pathname);
    }
  };

  const handleSubmit = async () => {
    const active = rows.filter((r) => r.action !== "skip");
    if (!active.length) {
      toast({
        title: "No hay productos activos",
        variant: "destructive",
      });
      return;
    }

    const invalidRestock = active.find(
      (r) => r.action === "restock" && !r.productId
    );
    if (invalidRestock) {
      toast({
        title: "Falta elegir producto",
        description: `Elegí el producto del catálogo para "${invalidRestock.name}" o pasalo a Crear nuevo.`,
        variant: "destructive",
      });
      return;
    }

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setSubmitting(true);

      // Opción A: agregar solo los nuevos a un pedido pendiente ya existente
      if (targetPendingId !== "__new__") {
        const targetOrder = pendingPurchases.find(
          (p) => p._id === targetPendingId
        );
        if (!targetOrder) {
          toast({
            title: "Pedido pendiente no encontrado",
            variant: "destructive",
          });
          return;
        }

        const existingKeys = new Set<string>();
        const preservedItems = targetOrder.items.map((it, idx) => {
          for (const k of collectKeySet({
            productUrl: it.supplierProductUrl,
            sku: it.supplierSku,
            variantId: it.supplierVariantId,
            productId: it.productId,
            name: it.productName,
          })) {
            existingKeys.add(k);
          }
          return {
            index: idx,
            action: it.pendingAction || (it.productId ? "restock" : "create"),
            productId: it.productId,
            name: it.productName,
            quantity: it.quantity,
            unitCost: parseFloat(it.unitCost) || 0,
            sellPrice:
              it.sellPrice && parseFloat(it.sellPrice) > 0
                ? parseFloat(it.sellPrice)
                : undefined,
            marginPercentage: it.marginPercentage,
            category: it.category || "General",
            brand: it.brand || "",
            imageUrl: it.imageUrl || "",
            sku: it.supplierSku,
            variantId: it.supplierVariantId,
            productUrl: it.supplierProductUrl,
            supplierDomain: it.supplierDomain,
          };
        });

        const toAppend = active
          .filter((r) => {
            const keys = collectKeySet(r);
            return !keys.some((k) => existingKeys.has(k));
          })
          .map((r, offset) => ({
            index: preservedItems.length + offset,
            action: r.action === "create" ? ("create" as const) : ("restock" as const),
            productId: r.productId || undefined,
            name: r.name.trim(),
            quantity: r.quantity,
            unitCost: r.unitCost,
            sellPrice:
              r.action === "restock" && !r.updateSellPrice
                ? undefined
                : r.sellPrice,
            marginPercentage: r.marginPercentage,
            category: r.category.trim() || "General",
            brand: r.brand.trim(),
            description: r.description,
            imageUrl: r.imageUrl,
            sku: r.sku,
            variantId: r.variantId,
            productUrl: r.productUrl,
            supplierDomain: r.supplierDomain,
          }));

        if (!toAppend.length) {
          toast({
            title: "Sin novedades para agregar",
            description:
              "Todos los productos de este carrito ya estaban en ese pedido pendiente.",
          });
          return;
        }

        const res = await fetch("/api/supplier-sync/receive", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            purchaseId: targetOrder._id,
            storeId: selectedStoreId,
            items: [...preservedItems, ...toAppend],
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          toast({
            title: "No se pudo actualizar",
            description: data.error || "Intentá nuevamente.",
            variant: "destructive",
          });
          return;
        }

        toast({
          title: "Pendiente actualizado",
          description: `Se agregaron ${toAppend.length} producto(s) nuevos sin cambiar los actuales.`,
        });
        handleDiscardImport();
        router.push("/expenses/pendientes");
        return;
      }

      // Opción B: crear nuevo pedido pendiente (o inmediato)
      const res = await fetch("/api/supplier-sync/commit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId: selectedStoreId,
          mode: immediateStock ? "immediate" : "pending",
          supplierName: supplierName.trim() || "Proveedor",
          supplierDomain: decodedCart?.domain || supplierName.trim(),
          purchaseDate,
          shippingCost: parseFloat(shippingCost) || 0,
          commissionCost: parseFloat(commissionCost) || 0,
          items: rows.map((r) => ({
            action: r.action,
            productId: r.productId || undefined,
            name: r.name.trim(),
            quantity: r.quantity,
            unitCost: r.unitCost,
            sellPrice:
              r.action === "restock" && !r.updateSellPrice
                ? undefined
                : r.sellPrice,
            updateBuyPrice: r.unitCost > 0,
            marginPercentage: r.marginPercentage,
            category: r.category.trim() || "General",
            brand: r.brand.trim(),
            description: r.description,
            imageUrl: r.imageUrl,
            sku: r.sku,
            variantId: r.variantId,
            productUrl: r.productUrl,
            supplierDomain: r.supplierDomain,
          })),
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

      toast({
        title:
          data.mode === "pending"
            ? "¡Guardado en Compras Pendientes!"
            : "¡Stock y productos aplicados!",
        description:
          data.mode === "pending"
            ? "Cuando llegue la caja, dale OK desde Compras Pendientes."
            : `${data.summary?.restockedCount || 0} repuestos y ${data.summary?.createdCount || 0} creados.`,
      });
      handleDiscardImport();
      router.push("/expenses/pendientes");
    } catch {
      toast({
        title: "Error de conexión",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-3 sm:p-6 pb-24">
      {/* Cabecera */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-blue-600" />
            <h1 className="text-xl font-bold text-gray-900">
              Importar Carrito desde el Celular
            </h1>
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Usá el Favorito Mágico en la web del proveedor para traer todo el
            carrito con fotos y links directo al celular.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/expenses/pendientes">
            <Button variant="outline" size="sm" className="gap-1.5 bg-white">
              <Clock className="h-4 w-4 text-amber-600" />
              Pendientes
            </Button>
          </Link>
          <Link href="/expenses">
            <Button variant="outline" size="sm" className="gap-1.5 bg-white">
              <ArrowLeft className="h-4 w-4" />
              Gastos
            </Button>
          </Link>
        </div>
      </div>

      {/* Configuración del Favorito Mágico */}
      <Card className="border-blue-200 bg-blue-50/50">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm sm:text-base text-blue-950">
              <Bookmark className="h-4 w-4 text-blue-600" />
              Favorito Mágico (para Chrome Android / Safari iPhone)
            </CardTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowSetup((v) => !v)}
              className="h-7 text-xs text-blue-700"
            >
              {showSetup ? (
                <>
                  Ocultar <ChevronUp className="h-3.5 w-3.5 ml-1" />
                </>
              ) : (
                <>
                  Ver pasos <ChevronDown className="h-3.5 w-3.5 ml-1" />
                </>
              )}
            </Button>
          </div>
          <CardDescription className="text-xs text-blue-900/80">
            Se configura una sola vez en tu navegador del celular y funciona en
            Tiendanube, Shopify, WooCommerce y webs propias.
          </CardDescription>
        </CardHeader>

        {showSetup && (
          <CardContent className="space-y-3 text-xs text-slate-700">
            <ol className="list-decimal pl-4 space-y-1.5">
              <li>
                Tocá <strong>Copiar código del Favorito</strong> abajo.
              </li>
              <li>
                Guardá esta página en tus <strong>Marcadores / Favoritos</strong>{" "}
                (la estrella ★), luego entrá a <strong>Editar marcador</strong>:
                poné de nombre <code className="bg-white px-1 rounded border">Leer Carrito</code> y
                en el campo <strong>URL</strong> borrá lo que hay y pegá el
                código copiado.
              </li>
              <li>
                Abrí tu proveedor (ej: <code className="bg-white px-1 rounded border">lanlanonce.com.ar</code>),
                cargá el carrito y entrá a la vista del carrito.
              </li>
              <li>
                Tocá la <strong>barra de direcciones</strong> arriba, escribí{" "}
                <strong>Leer Carrito</strong> y elegí el favorito con estrella
                que aparece sugerido: te abrirá esta pantalla con todo listo.
              </li>
            </ol>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                onClick={handleCopyBookmarklet}
                disabled={!bookmarkletHref}
                className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
              >
                {copiedBookmarklet ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedBookmarklet
                  ? "¡Código copiado!"
                  : "Copiar código del Favorito"}
              </Button>

              {bookmarkletHref && (
                <a
                  href={bookmarkletHref}
                  onClick={(e) => {
                    e.preventDefault();
                    handleCopyBookmarklet();
                  }}
                  title="En PC podés arrastrar este botón a tu barra de marcadores"
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  Leer Carrito (arrastrar en PC)
                </a>
              )}
            </div>
          </CardContent>
        )}
      </Card>

      {/* Si todavía no llegó ningún carrito */}
      {!decodedCart ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <ShoppingCart className="h-8 w-8 mx-auto text-slate-300" />
            <p className="text-sm font-medium text-gray-700">
              Todavía no recibiste ningún carrito desde el favorito.
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Seguí los 4 pasos de arriba en el carrito de tu proveedor para
              traer todos los productos automáticamente.
            </p>
          </CardContent>
        </Card>
      ) : matching ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12 gap-2 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Analizando {decodedCart.items.length} productos contra tu catálogo…
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Datos generales del pedido */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    Carrito recibido ({rows.length} ítems)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Origen: {decodedCart.domain} ({decodedCart.platform})
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDiscardImport}
                  className="text-xs text-red-600 border-red-200 hover:bg-red-50"
                >
                  Descartar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {stores.length > 1 && (
                <div className="flex items-center gap-2">
                  <StoreIcon className="h-4 w-4 text-gray-400 shrink-0" />
                  <Select
                    value={selectedStoreId}
                    onValueChange={(v) => setSelectedStoreId(v)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Tienda destino" />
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

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-xs">Proveedor</Label>
                  <Input
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Fecha</Label>
                  <Input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Envío ($)</Label>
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
              </div>

              {pendingPurchases.length > 0 && (
                <div className="space-y-1 pt-1">
                  <Label className="text-xs">Destino del pedido</Label>
                  <Select
                    value={targetPendingId}
                    onValueChange={setTargetPendingId}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__new__">
                        Crear pedido pendiente nuevo
                      </SelectItem>
                      {pendingPurchases.map((p) => (
                        <SelectItem key={p._id} value={p._id}>
                          Agregar nuevos a pendiente: {p.supplier || "Proveedor"} (
                          {p.items.length} ítems)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Fichas de productos */}
          <div className="space-y-3">
            {rows.map((row, idx) => {
              const catMatch =
                catalogOptions.find((p) => p._id === row.productId) ||
                row.matchedProduct;
              const prevBuy = Number(catMatch?.buyPrice) || 0;
              const priceDiff =
                row.action === "restock" && prevBuy > 0 && row.unitCost > 0
                  ? Math.round(((row.unitCost - prevBuy) / prevBuy) * 100)
                  : 0;

              return (
                <SwipeToDeleteCard
                  key={row.tempId}
                  onDelete={() => removeRow(idx)}
                >
                  <div
                    className={`rounded-lg border p-3.5 space-y-2.5 bg-white ${
                      row.action === "create"
                        ? "border-indigo-200"
                        : row.action === "restock"
                        ? "border-emerald-200"
                        : "border-slate-200 opacity-60"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {row.imageUrl ? (
                        <img
                          src={row.imageUrl}
                          alt={row.name}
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
                            {row.name}
                          </p>
                          <Badge className="shrink-0 bg-slate-900 text-white hover:bg-slate-900 text-xs">
                            {row.quantity}×
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={
                              row.action === "create"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px]"
                                : row.action === "restock"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                : "bg-slate-100 text-slate-600 text-[10px]"
                            }
                          >
                            {row.action === "create"
                              ? "Producto nuevo"
                              : row.action === "restock"
                              ? "Reposición"
                              : row.action === "future"
                              ? "Futuros"
                              : "Omitido"}
                          </Badge>
                          {priceDiff !== 0 && (
                            <span
                              className={`text-[11px] font-semibold ${
                                priceDiff > 0 ? "text-red-600" : "text-emerald-600"
                              }`}
                            >
                              {priceDiff > 0
                                ? `+${priceDiff}% vs $${prevBuy}`
                                : `${priceDiff}% vs $${prevBuy}`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-3 sm:col-span-1 space-y-1">
                        <Label className="text-[11px]">Acción</Label>
                        <Select
                          value={row.action}
                          onValueChange={(v) =>
                            updateRow(idx, {
                              action: v as MatchedImportRow["action"],
                            })
                          }
                        >
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="restock">
                              Reponer existente
                            </SelectItem>
                            <SelectItem value="create">
                              Crear producto nuevo
                            </SelectItem>
                            <SelectItem value="future">
                              Futuros Productos
                            </SelectItem>
                            <SelectItem value="skip">Omitir</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px]">Cantidad</Label>
                        <Input
                          type="number"
                          min="1"
                          value={row.quantity}
                          onChange={(e) =>
                            updateRow(idx, {
                              quantity: Math.max(
                                1,
                                parseInt(e.target.value, 10) || 1
                              ),
                            })
                          }
                          className="h-9 text-xs font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px]">Costo ($)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.unitCost}
                          onChange={(e) => {
                            const nextCost = Math.max(
                              0,
                              parseFloat(e.target.value) || 0
                            );
                            const patch: Partial<MatchedImportRow> = {
                              unitCost: nextCost,
                            };
                            if (row.action !== "restock" || row.updateSellPrice) {
                              patch.sellPrice = Number(
                                (
                                  nextCost *
                                  (1 + (row.marginPercentage || 80) / 100)
                                ).toFixed(2)
                              );
                            }
                            updateRow(idx, patch);
                          }}
                          className="h-9 text-xs font-semibold"
                        />
                      </div>
                    </div>

                    {row.action === "restock" && (
                      <div className="space-y-1">
                        <Label className="text-[11px]">
                          Producto en tu catálogo
                        </Label>
                        <Select
                          value={row.productId || "__none__"}
                          onValueChange={(val) => {
                            if (val === "__none__") {
                              updateRow(idx, { productId: "" });
                              return;
                            }
                            const found = catalogOptions.find(
                              (p) => p._id === val
                            );
                            if (found) {
                              updateRow(idx, {
                                productId: found._id,
                                name: found.name,
                                imageUrl: row.imageUrl || found.image || "",
                              });
                            }
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue placeholder="Elegir producto..." />
                          </SelectTrigger>
                          <SelectContent className="max-h-60">
                            <SelectItem value="__none__">
                              -- Elegir producto --
                            </SelectItem>
                            {catalogOptions.map((p) => (
                              <SelectItem key={p._id} value={p._id}>
                                {p.name} ({p.code}) — Stock: {p.stock}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {(row.action === "create" || row.action === "future") && (
                      <div className="space-y-2 pt-1 border-t border-slate-100">
                        <div className="space-y-1">
                          <Label className="text-[11px]">Nombre</Label>
                          <Input
                            value={row.name}
                            onChange={(e) =>
                              updateRow(idx, { name: e.target.value })
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <Label className="text-[11px]">Categoría</Label>
                            <Input
                              list={`mob-cats-${idx}`}
                              value={row.category}
                              onChange={(e) =>
                                updateRow(idx, { category: e.target.value })
                              }
                              className="h-8 text-xs"
                            />
                            <datalist id={`mob-cats-${idx}`}>
                              {categories.map((c) => (
                                <option key={c} value={c} />
                              ))}
                            </datalist>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Margen %</Label>
                            <Input
                              type="number"
                              min="0"
                              value={row.marginPercentage}
                              onChange={(e) => {
                                const m = Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0
                                );
                                updateRow(idx, {
                                  marginPercentage: m,
                                  sellPrice: Number(
                                    (row.unitCost * (1 + m / 100)).toFixed(2)
                                  ),
                                });
                              }}
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">P. Venta ($)</Label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.sellPrice}
                              onChange={(e) => {
                                const sell = Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0
                                );
                                const nextM =
                                  row.unitCost > 0 && sell >= row.unitCost
                                    ? Math.round(
                                        (sell / row.unitCost - 1) * 100
                                      )
                                    : row.marginPercentage;
                                updateRow(idx, {
                                  sellPrice: sell,
                                  marginPercentage: nextM,
                                });
                              }}
                              className="h-8 text-xs font-semibold"
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            placeholder="URL imagen..."
                            value={row.imageUrl}
                            onChange={(e) =>
                              updateRow(idx, { imageUrl: e.target.value })
                            }
                            className="h-8 flex-1 text-xs"
                          />
                          <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border bg-slate-50 px-2.5 text-xs font-medium text-gray-700">
                            {uploadingIdx === idx ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
                            )}
                            Foto
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) =>
                                handleUploadImage(idx, e.target.files?.[0])
                              }
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                      <span className="text-[11px] text-gray-400 sm:hidden">
                        Deslizá → para eliminar
                      </span>
                      <span className="hidden sm:inline" />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => removeRow(idx)}
                        className="h-7 gap-1 border-red-200 bg-red-50/70 text-xs text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Eliminar
                      </Button>
                    </div>
                  </div>
                </SwipeToDeleteCard>
              );
            })}
          </div>

          {/* Barra fija inferior de confirmación */}
          <Card className="sticky bottom-3 border-slate-800 bg-slate-900 text-white shadow-lg">
            <CardContent className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">
                  {summary.count} ítems ({summary.restock} rep. ·{" "}
                  {summary.create} nuevos)
                </span>
                <span className="text-base font-bold">
                  Total: {formatToARS(summary.total)}
                </span>
              </div>

              {targetPendingId === "__new__" && (
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={immediateStock}
                    onChange={(e) => setImmediateStock(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  Ya llegó el paquete (sumar stock ahora mismo)
                </label>
              )}

              <Button
                type="button"
                disabled={submitting || summary.count === 0}
                onClick={handleSubmit}
                className="w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {targetPendingId !== "__new__"
                  ? "Agregar nuevos al Pendiente elegido"
                  : immediateStock
                  ? "Confirmar y Subir Stock Ahora"
                  : "Confirmar como Pendiente de Llegada"}
              </Button>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
