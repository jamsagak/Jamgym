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

const AXIS = { stroke: "#71717a", fontSize: 11, tickLine: false } as const;
const TOOLTIP = {
  contentStyle: { background: "#18181b", border: "1px solid #3f3f46", borderRadius: 12, fontSize: 12 },
  labelStyle: { color: "#a1a1aa" },
  itemStyle: { color: "#f4f4f5" },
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
          <CartesianGrid stroke="#27272a" strokeDasharray="3 3" vertical={false} />
          {band && <ReferenceArea y1={band.min} y2={band.max} fill="#a3e635" fillOpacity={0.1} stroke="none" ifOverflow="hidden" />}
          {targetKg && (
            <ReferenceLine
              y={targetKg}
              stroke="#a1a1aa"
              strokeDasharray="4 4"
              label={{ value: `Objetivo ${targetKg} kg`, fill: "#a1a1aa", fontSize: 10, position: "insideTopRight" }}
            />
          )}
          <XAxis dataKey="label" {...AXIS} minTickGap={16} />
          <YAxis {...AXIS} domain={[min, max]} allowDecimals={false} allowDataOverflow />
          <Tooltip {...TOOLTIP} formatter={(v) => [`${v} kg`, "Peso"]} labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ""} />
          <Line type="monotone" dataKey="weightKg" name="Peso" stroke="#a3e635" strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#18181b" }} activeDot={{ r: 5 }} />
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
          <CartesianGrid stroke="#27272a" strokeDasharray="3 3" vertical={false} />
          {goal && (
            <ReferenceLine
              y={goal}
              stroke="#a1a1aa"
              strokeDasharray="4 4"
              label={{ value: goalLabel ?? String(goal), fill: "#a1a1aa", fontSize: 10, position: "insideTopRight" }}
            />
          )}
          <XAxis dataKey="label" {...AXIS} />
          <YAxis {...AXIS} allowDecimals={false} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ fill: "#27272a" }}
            formatter={(v) => [v === null || v === undefined ? "Sin datos" : `${Number(v).toLocaleString("es")} ${unit}`, ""]}
            labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ""}
          />
          <Bar dataKey="value" fill="#a3e635" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
