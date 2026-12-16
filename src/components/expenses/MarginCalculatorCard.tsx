"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calculator, RotateCcw, Info } from "lucide-react";
import { formatToARS } from "@/lib/utils";

interface MarginCalculatorCardProps {
  defaultRevenue?: number;
  defaultCogs?: number;
  defaultVariableCosts?: number;
  defaultFixedCosts?: number;
}

export function MarginCalculatorCard({
  defaultRevenue = 100000,
  defaultCogs = 45000,
  defaultVariableCosts = 12000,
  defaultFixedCosts = 15000,
}: MarginCalculatorCardProps) {
  const [revenue, setRevenue] = useState(String(defaultRevenue));
  const [cogs, setCogs] = useState(String(defaultCogs));
  const [shipping, setShipping] = useState(String(Math.round(defaultVariableCosts * 0.5)));
  const [commissionPct, setCommissionPct] = useState("6");
  const [otherVariable, setOtherVariable] = useState(
    String(Math.round(defaultVariableCosts * 0.5))
  );
  const [fixedCosts, setFixedCosts] = useState(String(defaultFixedCosts));

  const loadFromBusiness = () => {
    setRevenue(String(defaultRevenue));
    setCogs(String(defaultCogs));
    setShipping(String(defaultVariableCosts));
    setCommissionPct("0");
    setOtherVariable("0");
    setFixedCosts(String(defaultFixedCosts));
  };

  const calc = useMemo(() => {
    const rev = Math.max(0, parseFloat(revenue) || 0);
    const cost = Math.max(0, parseFloat(cogs) || 0);
    const ship = Math.max(0, parseFloat(shipping) || 0);
    const commPct = Math.max(0, parseFloat(commissionPct) || 0);
    const otherVar = Math.max(0, parseFloat(otherVariable) || 0);
    const fixed = Math.max(0, parseFloat(fixedCosts) || 0);

    const commissionAmount = rev * (commPct / 100);
    const totalVariable = ship + commissionAmount + otherVar;

    const grossMargin = rev - cost;
    const grossPct = rev > 0 ? (grossMargin / rev) * 100 : 0;
    const markupPct = cost > 0 ? (grossMargin / cost) * 100 : 0;

    const contributionMargin = grossMargin - totalVariable;
    const contributionPct = rev > 0 ? (contributionMargin / rev) * 100 : 0;

    const netMargin = contributionMargin - fixed;
    const netPct = rev > 0 ? (netMargin / rev) * 100 : 0;

    // Punto de equilibrio: Gastos fijos / (% Margen de Contribución)
    const contribRatio = rev > 0 ? contributionMargin / rev : 0;
    const breakEvenRevenue =
      contribRatio > 0 && fixed > 0 ? fixed / contribRatio : null;

    return {
      rev,
      cost,
      commissionAmount,
      totalVariable,
      fixed,
      grossMargin,
      grossPct,
      markupPct,
      contributionMargin,
      contributionPct,
      netMargin,
      netPct,
      breakEvenRevenue,
    };
  }, [revenue, cogs, shipping, commissionPct, otherVariable, fixedCosts]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Calculator className="h-5 w-5 text-blue-600" />
                Simulador de Márgenes
              </CardTitle>
              <CardDescription>
                Probá precios, costos de envío, comisiones y gastos fijos.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadFromBusiness}
              title="Cargar con los números actuales del período"
              className="gap-1.5 text-xs self-start sm:self-auto"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Usar reales
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sim-rev">Ventas / Precio ($)</Label>
              <Input
                id="sim-rev"
                type="number"
                min="0"
                step="0.01"
                value={revenue}
                onChange={(e) => setRevenue(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sim-cogs">Costo Mercadería ($)</Label>
              <Input
                id="sim-cogs"
                type="number"
                min="0"
                step="0.01"
                value={cogs}
                onChange={(e) => setCogs(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sim-ship">Costo de Envío ($)</Label>
              <Input
                id="sim-ship"
                type="number"
                min="0"
                step="0.01"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sim-comm">Comisión (%)</Label>
              <Input
                id="sim-comm"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sim-other-var">Otros Variables ($)</Label>
              <Input
                id="sim-other-var"
                type="number"
                min="0"
                step="0.01"
                value={otherVariable}
                onChange={(e) => setOtherVariable(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sim-fixed">Gastos Fijos ($)</Label>
              <Input
                id="sim-fixed"
                type="number"
                min="0"
                step="0.01"
                value={fixedCosts}
                onChange={(e) => setFixedCosts(e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="lg:col-span-7 space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="border-blue-200 bg-blue-50/40">
            <CardContent className="p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                  Margen Bruto
                </span>
                <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                  {calc.grossPct.toFixed(1)}%
                </Badge>
              </div>
              <p className="text-2xl font-bold text-gray-900">
                {formatToARS(calc.grossMargin)}
              </p>
              <p className="text-xs text-gray-500">
                Markup s/costo: {calc.markupPct.toFixed(1)}%
              </p>
            </CardContent>
          </Card>

          <Card className="border-amber-200 bg-amber-50/40">
            <CardContent className="p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                  Contribución
                </span>
                <Badge variant="secondary" className="bg-amber-100 text-amber-800">
                  {calc.contributionPct.toFixed(1)}%
                </Badge>
              </div>
              <p className="text-2xl font-bold text-gray-900">
                {formatToARS(calc.contributionMargin)}
              </p>
              <p className="text-xs text-gray-500">
                Tras envíos y comisiones ({formatToARS(calc.totalVariable)})
              </p>
            </CardContent>
          </Card>

          <Card
            className={
              calc.netMargin >= 0
                ? "border-emerald-200 bg-emerald-50/40"
                : "border-red-200 bg-red-50/40"
            }
          >
            <CardContent className="p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-semibold uppercase tracking-wide ${
                    calc.netMargin >= 0 ? "text-emerald-700" : "text-red-700"
                  }`}
                >
                  Margen Neto
                </span>
                <Badge
                  variant="secondary"
                  className={
                    calc.netMargin >= 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-800"
                  }
                >
                  {calc.netPct.toFixed(1)}%
                </Badge>
              </div>
              <p className="text-2xl font-bold text-gray-900">
                {formatToARS(calc.netMargin)}
              </p>
              <p className="text-xs text-gray-500">
                Ganancia real final
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="p-4 space-y-2.5 text-sm">
            <div className="flex items-center gap-2 font-medium text-gray-800">
              <Info className="h-4 w-4 text-blue-600" />
              ¿Cómo se calcula cada margen?
            </div>
            <ul className="space-y-1.5 text-xs text-gray-600">
              <li>
                <strong className="text-gray-800">Margen Bruto:</strong>{" "}
                <code>Ventas - Costo de mercadería</code>. Mide cuánto rinde el
                producto puro antes de gastos de envío o comisiones.
              </li>
              <li>
                <strong className="text-gray-800">Margen de Contribución:</strong>{" "}
                <code>Margen Bruto - Costos Variables</code> (envíos, comisiones{" "}
                {calc.commissionAmount > 0
                  ? `(${formatToARS(calc.commissionAmount)})`
                  : ""}
                , embalaje). Es lo que queda para cubrir gastos fijos y ganar.
              </li>
              <li>
                <strong className="text-gray-800">Margen Neto:</strong>{" "}
                <code>Margen de Contribución - Gastos Fijos</code>. Es la
                rentabilidad real que queda en el bolsillo.
              </li>
            </ul>
            {calc.breakEvenRevenue !== null && (
              <div className="mt-2 rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                <strong>Punto de equilibrio estimado:</strong> necesitás vender{" "}
                <span className="font-semibold text-slate-900">
                  {formatToARS(calc.breakEvenRevenue)}
                </span>{" "}
                para cubrir los gastos fijos de {formatToARS(calc.fixed)}.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
