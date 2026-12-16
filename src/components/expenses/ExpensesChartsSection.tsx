"use client";

import React from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { BarChart3, PieChart as PieIcon, Repeat } from "lucide-react";
import { formatToARS } from "@/lib/utils";
import {
  CostBreakdownSlice,
  RestockVsSalesRow,
  TimelinePoint,
} from "./types";

interface ExpensesChartsSectionProps {
  timeline: TimelinePoint[];
  costBreakdown: CostBreakdownSlice[];
  restockVsSales: RestockVsSalesRow[];
}

function formatCompactARS(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `$${(value / 1_000).toFixed(0)}k`;
  }
  return `$${value}`;
}

export function ExpensesChartsSection({
  timeline,
  costBreakdown,
  restockVsSales,
}: ExpensesChartsSectionProps) {
  const topRestockChart = restockVsSales
    .slice(0, 10)
    .map((item) => ({
      name:
        item.productName.length > 18
          ? `${item.productName.slice(0, 18)}…`
          : item.productName,
      fullName: item.productName,
      compradas: item.periodUnitsPurchased > 0 ? item.periodUnitsPurchased : item.totalUnitsPurchased,
      vendidas: item.unitsSold,
      reposiciones: item.restockCount,
    }));

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Gráfico 1: Evolución Ingresos, Costos y Margen Neto */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-blue-600" />
              Evolución de Ingresos, Gastos y Margen Neto
            </CardTitle>
            <CardDescription>
              Comparación por período entre ventas, compras de mercadería,
              gastos operativos y ganancia neta.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {timeline.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-sm text-gray-400">
                No hay movimientos registrados en este período.
              </div>
            ) : (
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={timeline}
                    margin={{ top: 10, right: 8, left: -10, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickFormatter={formatCompactARS}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        formatToARS(value),
                        name,
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="ingresos"
                      name="Ingresos Ventas"
                      fill="#2563eb"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="gastosMercaderia"
                      name="Compras Mercadería"
                      fill="#f59e0b"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="gastosOperativos"
                      name="Envíos / Comis. / Fijos"
                      fill="#8b5cf6"
                      radius={[4, 4, 0, 0]}
                    />
                    <Line
                      type="monotone"
                      dataKey="margenNeto"
                      name="Margen Neto"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Gráfico 2: Composición de Costos y Margen */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PieIcon className="h-4 w-4 text-emerald-600" />
              Distribución de Costos y Ganancia
            </CardTitle>
            <CardDescription>
              Peso de cada costo (mercadería, envíos, comisiones, fijos) sobre
              la operación del período.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {costBreakdown.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-sm text-gray-400">
                Sin costos ni ventas para graficar todavía.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={costBreakdown}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={86}
                        paddingAngle={2}
                      >
                        {costBreakdown.map((slice, idx) => (
                          <Cell key={idx} fill={slice.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: number) => formatToARS(value)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-1 gap-1.5 text-xs">
                  {costBreakdown.map((slice) => (
                    <div
                      key={slice.name}
                      className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5"
                    >
                      <span className="flex items-center gap-2 text-gray-700">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color }}
                        />
                        {slice.name}
                      </span>
                      <span className="font-semibold text-gray-900">
                        {formatToARS(slice.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Gráfico 3: Reposición vs Ventas por Producto */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Repeat className="h-4 w-4 text-purple-600" />
            Top Productos: Unidades Compradas (Reposición) vs Vendidas
          </CardTitle>
          <CardDescription>
            Comparativa de reposición frente a salida real de ventas por
            producto.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {topRestockChart.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-gray-400">
              Registrá compras de mercadería o ventas para ver esta comparativa.
            </div>
          ) : (
            <div className="h-80 sm:h-96 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topRestockChart}
                  layout="vertical"
                  margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11 }}
                    allowDecimals={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={105}
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip
                    labelFormatter={(_label, payload) =>
                      payload?.[0]?.payload?.fullName || _label
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="compradas"
                    name="Unidades Compradas"
                    fill="#6366f1"
                    radius={[0, 4, 4, 0]}
                  />
                  <Bar
                    dataKey="vendidas"
                    name="Unidades Vendidas (período)"
                    fill="#10b981"
                    radius={[0, 4, 4, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
