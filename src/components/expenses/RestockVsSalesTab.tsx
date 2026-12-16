"use client";

import React, { useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Repeat, Search, TrendingUp, PackageCheck, AlertTriangle } from "lucide-react";
import { formatDate, formatToARS } from "@/lib/utils";
import { RestockVsSalesRow } from "./types";

interface RestockVsSalesTabProps {
  rows: RestockVsSalesRow[];
}

type SortOption = "restocks" | "sold" | "purchased" | "margin" | "lowStock";

export function RestockVsSalesTab({ rows }: RestockVsSalesTabProps) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("restocks");

  const stats = useMemo(() => {
    const continuous = rows.filter((r) => r.restockCount >= 2).length;
    const totalRestockEvents = rows.reduce((acc, r) => acc + r.restockCount, 0);
    const totalPurchased = rows.reduce((acc, r) => acc + r.totalUnitsPurchased, 0);
    const totalSoldAllTime = rows.reduce((acc, r) => acc + r.allTimeUnitsSold, 0);
    const topRestocked = rows[0] || null;
    return {
      continuous,
      totalRestockEvents,
      totalPurchased,
      totalSoldAllTime,
      topRestocked,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? rows.filter(
          (r) =>
            r.productName.toLowerCase().includes(q) ||
            r.productCode.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q)
        )
      : [...rows];

    list.sort((a, b) => {
      switch (sortBy) {
        case "sold":
          return b.unitsSold - a.unitsSold || b.allTimeUnitsSold - a.allTimeUnitsSold;
        case "purchased":
          return b.totalUnitsPurchased - a.totalUnitsPurchased;
        case "margin":
          return b.grossProfit - a.grossProfit;
        case "lowStock":
          return a.currentStock - b.currentStock;
        case "restocks":
        default:
          return (
            b.restockCount - a.restockCount ||
            b.totalUnitsPurchased - a.totalUnitsPurchased
          );
      }
    });

    return list;
  }, [rows, search, sortBy]);

  return (
    <div className="space-y-4">
      {/* Mini KPIs de Reposición */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-indigo-100 p-2.5 text-indigo-600">
              <Repeat className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Reposición continua (2+)</p>
              <p className="text-xl font-bold text-gray-900">
                {stats.continuous} productos
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-blue-100 p-2.5 text-blue-600">
              <PackageCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Unidades compradas (hist.)</p>
              <p className="text-xl font-bold text-gray-900">
                {stats.totalPurchased} u.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="rounded-lg bg-emerald-100 p-2.5 text-emerald-600">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-gray-500">Unidades vendidas (hist.)</p>
              <p className="text-xl font-bold text-gray-900">
                {stats.totalSoldAllTime} u.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-gray-500">Producto más repuesto</p>
            <p className="truncate text-sm font-bold text-gray-900 mt-0.5">
              {stats.topRestocked ? stats.topRestocked.productName : "Sin datos"}
            </p>
            <p className="text-xs text-indigo-600 mt-0.5">
              {stats.topRestocked
                ? `${stats.topRestocked.restockCount} reposiciones · ${stats.topRestocked.totalUnitsPurchased} u.`
                : "Registrá compras para comenzar"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabla principal */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Contador de Reposición y Ventas por Producto
              </CardTitle>
              <CardDescription>
                Seguimiento continuo de cuántas veces compraste cada producto,
                frecuencia de reposición, costo promedio y ventas generadas.
              </CardDescription>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <Input
                  placeholder="Buscar producto o código..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8 w-full sm:w-56 h-9 text-sm"
                />
              </div>
              <Select
                value={sortBy}
                onValueChange={(v) => setSortBy(v as SortOption)}
              >
                <SelectTrigger className="w-full sm:w-48 h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="restocks">Más repuestos</SelectItem>
                  <SelectItem value="sold">Más vendidos (período)</SelectItem>
                  <SelectItem value="purchased">Más unidades compradas</SelectItem>
                  <SelectItem value="margin">Mayor ganancia bruta</SelectItem>
                  <SelectItem value="lowStock">Menor stock actual</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-gray-500">
              No hay productos con compras o ventas registradas para mostrar.
            </div>
          ) : (
            <>
              {/* Vista móvil en tarjetas */}
              <div className="space-y-3 md:hidden">
                {filtered.map((row) => (
                  <div
                    key={row.key}
                    className="rounded-lg border bg-white p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {row.image ? (
                          <img
                            src={row.image}
                            alt={row.productName}
                            className="h-10 w-10 rounded object-cover border shrink-0"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded border bg-slate-100 text-xs font-bold text-slate-400 shrink-0">
                            {row.productName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-gray-900 truncate">
                            {row.productName}
                          </p>
                          <p className="text-xs text-gray-400 truncate">
                            {row.productCode ? `${row.productCode} · ` : ""}
                            {row.category}
                          </p>
                        </div>
                      </div>

                      {row.productId ? (
                        <Badge
                          variant="outline"
                          className={`shrink-0 ${
                            row.currentStock <= 5
                              ? "border-amber-300 bg-amber-50 text-amber-800 gap-1"
                              : "border-slate-200 text-slate-700"
                          }`}
                        >
                          {row.currentStock <= 5 && (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          Stock: {row.currentStock}
                        </Badge>
                      ) : (
                        <span className="text-xs text-gray-400 shrink-0">
                          Manual
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          row.restockCount >= 3
                            ? "default"
                            : row.restockCount >= 1
                            ? "secondary"
                            : "outline"
                        }
                        className="gap-1 text-xs"
                      >
                        <Repeat className="h-3 w-3" />
                        {row.restockCount}{" "}
                        {row.restockCount === 1 ? "compra" : "compras"}
                      </Badge>
                      {row.avgDaysBetweenRestocks !== null && (
                        <span className="text-xs text-gray-500">
                          c/ ~{row.avgDaysBetweenRestocks} días
                        </span>
                      )}
                      {row.lastPurchaseDate && (
                        <span className="text-xs text-gray-400 ml-auto">
                          Últ: {formatDate(row.lastPurchaseDate)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded bg-slate-50 p-2.5 text-xs">
                      <div>
                        <p className="text-gray-500">Compradas</p>
                        <p className="font-semibold text-gray-900">
                          {row.totalUnitsPurchased} u.
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Vendidas (pér / hist)</p>
                        <p className="font-semibold text-emerald-700">
                          {row.unitsSold} / {row.allTimeUnitsSold} u.
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Costo prom.</p>
                        <p className="font-medium text-gray-800">
                          {formatToARS(row.avgUnitCost)}
                        </p>
                      </div>
                      <div>
                        <p className="text-gray-500">Ingresos / Margen</p>
                        <p className="font-semibold text-gray-900">
                          {formatToARS(row.salesRevenue)}
                        </p>
                        <p
                          className={`text-[11px] font-medium ${
                            row.grossProfit >= 0
                              ? "text-emerald-600"
                              : "text-red-600"
                          }`}
                        >
                          {formatToARS(row.grossProfit)} ({row.marginPct.toFixed(1)}%)
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Vista escritorio en tabla */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Producto</TableHead>
                      <TableHead className="text-center">
                        Contador Reposición
                      </TableHead>
                      <TableHead className="text-right">Compradas</TableHead>
                      <TableHead className="text-right">Costo Prom.</TableHead>
                      <TableHead className="text-right">
                        Vendidas (Período / Hist.)
                      </TableHead>
                      <TableHead className="text-center">Stock Actual</TableHead>
                      <TableHead className="text-right">
                        Ingresos y Margen Bruto
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell>
                          <div className="flex items-center gap-2.5 min-w-[180px]">
                            {row.image ? (
                              <img
                                src={row.image}
                                alt={row.productName}
                                className="h-9 w-9 rounded object-cover border shrink-0"
                              />
                            ) : (
                              <div className="flex h-9 w-9 items-center justify-center rounded border bg-slate-100 text-xs font-bold text-slate-400 shrink-0">
                                {row.productName.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-medium text-gray-900 truncate max-w-[220px]">
                                {row.productName}
                              </p>
                              <p className="text-xs text-gray-400">
                                {row.productCode ? `${row.productCode} · ` : ""}
                                {row.category}
                              </p>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="text-center">
                          <div className="flex flex-col items-center gap-1">
                            <Badge
                              variant={
                                row.restockCount >= 3
                                  ? "default"
                                  : row.restockCount >= 1
                                  ? "secondary"
                                  : "outline"
                              }
                              className="gap-1"
                            >
                              <Repeat className="h-3 w-3" />
                              {row.restockCount}{" "}
                              {row.restockCount === 1 ? "compra" : "compras"}
                            </Badge>
                            {row.avgDaysBetweenRestocks !== null && (
                              <span className="text-[11px] text-gray-500">
                                c/ ~{row.avgDaysBetweenRestocks} días
                              </span>
                            )}
                            {row.lastPurchaseDate && (
                              <span className="text-[11px] text-gray-400">
                                Últ: {formatDate(row.lastPurchaseDate)}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="text-right">
                          <p className="font-semibold text-gray-900">
                            {row.totalUnitsPurchased} u.
                          </p>
                          {row.periodUnitsPurchased > 0 && (
                            <p className="text-xs text-indigo-600">
                              +{row.periodUnitsPurchased} en período
                            </p>
                          )}
                        </TableCell>

                        <TableCell className="text-right">
                          <p className="text-sm font-medium text-gray-800">
                            {formatToARS(row.avgUnitCost)}
                          </p>
                          {row.lastUnitCost > 0 &&
                            row.lastUnitCost !== row.avgUnitCost && (
                              <p className="text-[11px] text-gray-400">
                                Últ: {formatToARS(row.lastUnitCost)}
                              </p>
                            )}
                        </TableCell>

                        <TableCell className="text-right">
                          <p className="font-semibold text-emerald-700">
                            {row.unitsSold} u.
                            <span className="ml-1 text-xs font-normal text-gray-400">
                              / {row.allTimeUnitsSold} hist.
                            </span>
                          </p>
                          {row.sellThroughPct !== null && (
                            <p className="text-[11px] text-gray-500">
                              Rotación: {row.sellThroughPct.toFixed(0)}%
                            </p>
                          )}
                        </TableCell>

                        <TableCell className="text-center">
                          {row.productId ? (
                            <Badge
                              variant="outline"
                              className={
                                row.currentStock <= 5
                                  ? "border-amber-300 bg-amber-50 text-amber-800 gap-1"
                                  : "border-slate-200 text-slate-700"
                              }
                            >
                              {row.currentStock <= 5 && (
                                <AlertTriangle className="h-3 w-3" />
                              )}
                              {row.currentStock} u.
                            </Badge>
                          ) : (
                            <span className="text-xs text-gray-400">Manual</span>
                          )}
                        </TableCell>

                        <TableCell className="text-right">
                          <p className="font-semibold text-gray-900">
                            {formatToARS(row.salesRevenue)}
                          </p>
                          <p
                            className={`text-xs font-medium ${
                              row.grossProfit >= 0
                                ? "text-emerald-600"
                                : "text-red-600"
                            }`}
                          >
                            Margen: {formatToARS(row.grossProfit)} (
                            {row.marginPct.toFixed(1)}%)
                          </p>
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
    </div>
  );
}
