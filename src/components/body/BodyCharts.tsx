"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { brand, chartColors as C } from "@/brand";

const AXIS = { stroke: C.axis, fontSize: 11, tickLine: false } as const;
const TOOLTIP = {
  contentStyle: { background: C.tooltipBg, border: `1px solid ${C.tooltipBorder}`, borderRadius: 12, fontSize: 12 },
  labelStyle: { color: C.tooltipLabel },
  itemStyle: { color: C.tooltipText },
} as const;

export interface WeightPoint {
  date: string;
  /** "MM-DD" axis label. */
  label: string;
  weightKg: number;
}

/** Weight over time (one line) with the recommended band shaded and the target as a dashed line. */
export function WeightChart({
  points,
  band,
  targetKg,
}: {
  points: WeightPoint[];
  band: { min: number; max: number } | null;
  targetKg: number | null;
}) {
  // Zoom on the data (and the target); of the band, only its nearest edge is pulled into
  // view so the line keeps its resolution while still showing where the band starts.
  const weights = points.map((p) => p.weightKg);
  const lo = Math.min(...weights);
  const hi = Math.max(...weights);
  const edges = band ? [hi < band.min ? band.min : null, lo > band.max ? band.max : null].filter((v): v is number => v !== null) : [];
  const values = [...weights, ...edges, ...(targetKg ? [targetKg] : [])];
  const min = Math.floor(Math.min(...values) - 1);
  const max = Math.ceil(Math.max(...values) + 1);
  return (
    <div className="h-56 w-full" role="img" aria-label="Evolución del peso">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 3" vertical={false} />
          {band && <ReferenceArea y1={band.min} y2={band.max} fill={brand.colors.success} fillOpacity={0.12} stroke="none" ifOverflow="hidden" />}
          {targetKg && (
            <ReferenceLine
              y={targetKg}
              stroke={C.tooltipLabel}
              strokeDasharray="4 4"
              label={{ value: `Objetivo ${targetKg} kg`, fill: C.tooltipLabel, fontSize: 10, position: "insideTopRight" }}
            />
          )}
          <XAxis dataKey="label" {...AXIS} minTickGap={16} />
          <YAxis {...AXIS} domain={[min, max]} allowDecimals={false} allowDataOverflow />
          <Tooltip {...TOOLTIP} formatter={(v) => [`${v} kg`, "Peso"]} labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ""} />
          <Line type="monotone" dataKey="weightKg" name="Peso" stroke={C.line} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: C.tooltipBg, fill: C.dot }} activeDot={{ r: 5 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface DayBar {
  date: string;
  /** Short weekday label. */
  label: string;
  value: number | null;
}

/** Last 7 days as bars (days without data show no bar); optional goal line. */
export function DayBars({ days, unit, goal, goalLabel }: { days: DayBar[]; unit: string; goal?: number; goalLabel?: string }) {
  return (
    <div className="h-40 w-full" role="img" aria-label={`Últimos 7 días (${unit})`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} strokeDasharray="3 3" vertical={false} />
          {goal && (
            <ReferenceLine
              y={goal}
              stroke={C.tooltipLabel}
              strokeDasharray="4 4"
              label={{ value: goalLabel ?? String(goal), fill: C.tooltipLabel, fontSize: 10, position: "insideTopRight" }}
            />
          )}
          <XAxis dataKey="label" {...AXIS} />
          <YAxis {...AXIS} allowDecimals={false} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ fill: C.grid }}
            formatter={(v) => [v === null || v === undefined ? "Sin datos" : `${Number(v).toLocaleString("es")} ${unit}`, ""]}
            labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ""}
          />
          <Bar dataKey="value" fill={C.bar} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
