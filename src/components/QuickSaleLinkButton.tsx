"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Share2,
  Smartphone,
} from "lucide-react";

export function QuickSaleLinkButton() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [storeName, setStoreName] = useState("");
  const [saleToken, setSaleToken] = useState("");

  const saleUrl =
    typeof window !== "undefined" && saleToken
      ? `${window.location.origin}/vender/${saleToken}`
      : "";

  const whatsappShareUrl = saleUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Acá tenés el acceso rápido para registrar ventas de ${storeName || "la tienda"}:\n${saleUrl}`
      )}`
    : "#";

  const fetchLink = async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    try {
      setLoading(true);
      const res = await fetch("/api/quick-sale/link", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo obtener el link",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }
      setSaleToken(data.token);
      setStoreName(data.storeName || "");
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo cargar el link de venta rápida.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = () => {
    setOpen(true);
    fetchLink();
  };

  const copyLink = async () => {
    if (!saleUrl) return;
    try {
      await navigator.clipboard.writeText(saleUrl);
      setCopied(true);
      toast({
        title: "Link copiado",
        description: "Ya podés pegarlo en el grupo de WhatsApp de tu equipo.",
      });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast({
        title: "No se pudo copiar",
        description: saleUrl,
        variant: "destructive",
      });
    }
  };

  const regenerateLink = async () => {
    const confirmed = window.confirm(
      "¿Generar un nuevo código? El link anterior compartido por WhatsApp dejará de funcionar inmediatamente."
    );
    if (!confirmed) return;

    const token = localStorage.getItem("token");
    if (!token) return;

    try {
      setRegenerating(true);
      const res = await fetch("/api/quick-sale/link", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo regenerar",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }
      setSaleToken(data.token);
      toast({
        title: "Link renovado",
        description: "El link anterior quedó anulado.",
      });
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo regenerar el código.",
        variant: "destructive",
      });
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        onClick={handleOpen}
        className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
      >
        <Smartphone className="h-4 w-4" />
        Link Venta Rápida (WhatsApp)
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[95vw] sm:max-w-lg p-4 sm:p-6 rounded-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-emerald-600" />
              Link de Venta Rápida para tu Equipo
            </DialogTitle>
            <DialogDescription>
              Compartí este enlace por WhatsApp. Cualquier persona de tu equipo
              puede buscar productos, editar el precio si hace falta y registrar
              la venta desde el celular sin iniciar sesión.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Generando link seguro…
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Link directo ({storeName || "Tienda activa"})
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <code className="flex-1 overflow-x-auto rounded-lg border bg-slate-50 px-3 py-2 text-xs text-gray-800 break-all">
                    {saleUrl}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={copyLink}
                    className="gap-1.5 shrink-0"
                  >
                    {copied ? (
                      <Check className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                    {copied ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 transition-colors"
                >
                  <Share2 className="h-4 w-4" />
                  Enviar por WhatsApp
                </a>

                <a
                  href={saleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-slate-50 transition-colors"
                >
                  <ExternalLink className="h-4 w-4" />
                  Probar
                </a>
              </div>

              <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs text-gray-500">
                <span>
                  Si querés anular el acceso anterior, podés renovar el código.
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={regenerateLink}
                  disabled={regenerating}
                  className="gap-1.5 text-xs text-amber-700 hover:bg-amber-50 hover:text-amber-800 shrink-0"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${regenerating ? "animate-spin" : ""}`}
                  />
                  Renovar código
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
