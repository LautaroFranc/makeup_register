"use client";

import React, { useEffect, useState } from "react";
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
import { Loader2, Receipt } from "lucide-react";

interface OperatingExpenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  onSaved: () => void;
}

function todayInputValue(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function OperatingExpenseDialog({
  open,
  onOpenChange,
  storeId,
  onSaved,
}: OperatingExpenseDialogProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const [date, setDate] = useState(todayInputValue());
  const [concept, setConcept] = useState("");
  const [category, setCategory] = useState("publicidad");
  const [costType, setCostType] = useState<"variable" | "fijo">("fijo");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setDate(todayInputValue());
    setConcept("");
    setCategory("publicidad");
    setCostType("fijo");
    setAmount("");
    setNotes("");
  }, [open]);

  const handleCategoryChange = (val: string) => {
    setCategory(val);
    // Sugerir tipo de costo según categoría
    if (val === "envio" || val === "comision" || val === "embalaje") {
      setCostType("variable");
    } else {
      setCostType("fijo");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem("token");
    if (!token) return;

    const numAmount = parseFloat(amount);
    if (!concept.trim() || !Number.isFinite(numAmount) || numAmount <= 0) {
      toast({
        title: "Datos incompletos",
        description: "Ingresá un concepto y un monto mayor a 0.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSaving(true);
      const res = await fetch("/api/expenses/operating", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storeId,
          date,
          concept: concept.trim(),
          category,
          costType,
          amount: numAmount,
          notes: notes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "No se pudo guardar",
          description: data.error || "Intentá de nuevo.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Gasto registrado",
        description: "Ya impacta en el cálculo de márgenes del período.",
      });
      onSaved();
      onOpenChange(false);
    } catch {
      toast({
        title: "Error de conexión",
        description: "No se pudo registrar el gasto.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-emerald-600" />
            Registrar Gasto Operativo
          </DialogTitle>
          <DialogDescription>
            Cargá gastos fuera de compras de mercadería (comisiones de cobro,
            envíos a clientes, publicidad, alquiler, monotributo) para calcular el{" "}
            <strong>Margen de Contribución</strong> y <strong>Margen Neto</strong>.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="op-date">Fecha</Label>
              <Input
                id="op-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-amount">Monto ($)</Label>
              <Input
                id="op-amount"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="op-concept">Concepto</Label>
            <Input
              id="op-concept"
              placeholder="Ej: Meta Ads, Comisión Mercado Pago, Bolsas..."
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Categoría</Label>
              <Select value={category} onValueChange={handleCategoryChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="envio">Envío / Logística</SelectItem>
                  <SelectItem value="comision">Comisión de pago / plataforma</SelectItem>
                  <SelectItem value="embalaje">Embalaje / Bolsas</SelectItem>
                  <SelectItem value="publicidad">Publicidad / Ads</SelectItem>
                  <SelectItem value="impuestos">Impuestos / Monotributo</SelectItem>
                  <SelectItem value="alquiler">Alquiler / Local</SelectItem>
                  <SelectItem value="servicios">Servicios / Internet / Software</SelectItem>
                  <SelectItem value="otro">Otro</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Tipo para márgenes</Label>
              <Select
                value={costType}
                onValueChange={(v) => setCostType(v as "variable" | "fijo")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="variable">
                    Variable (afecta Contribución)
                  </SelectItem>
                  <SelectItem value="fijo">
                    Fijo / Operativo (afecta Neto)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="op-notes">Notas (opcional)</Label>
            <Textarea
              id="op-notes"
              rows={2}
              placeholder="Detalle adicional..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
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
              Guardar gasto
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
