"use client";

import { useId } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { chartColors as C } from "@/brand";
import { useReducedMotion } from "@/components/ui/useReducedMotion";
import { formatDayLabel } from "@/domain/dates";
import { formatDecimal } from "@/lib/formatNumber";

const AXIS = {
  stroke: C.axis,
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;
const TOOLTIP = {
  contentStyle: {
    background: C.tooltipBg,
    border: `1px solid ${C.tooltipBorder}`,
    borderRadius: 12,
    fontSize: 12,
  },
  labelStyle: { color: C.tooltipLabel },
  itemStyle: { color: C.tooltipText },
} as const;

export interface WeightPoint {
  date: string;
  /** Short axis label ("5 dic"). */
  label: string;
  weightKg: number;
}

interface DotProps {
  cx?: number;
  cy?: number;
  index?: number;
}

const DAY_MS = 86_400_000;
const dayTime = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Up to `count` evenly spaced whole-day ticks from `min` to `max` (timestamps), ends included. */
function dayTicks(min: number, max: number, count = 4): number[] {
  const days = Math.round((max - min) / DAY_MS);
  if (days <= 0) return [min];
  const steps = Math.min(count - 1, days);
  return [...new Set(Array.from({ length: steps + 1 }, (_, i) => min + Math.round((days * i) / steps) * DAY_MS))];
}

/**
 * Weight over time: a line with a soft gradient area, the recommended band as a faint wash
 * with its upper edge labelled, and the target as a dashed line. The last weigh-in gets a
 * larger ringed dot. The x axis is a time axis: weigh-ins are spaced by their dates (BHC-12).
 */
export function WeightChart({
  points,
  band,
  targetKg,
}: {
  points: WeightPoint[];
  band: { min: number; max: number } | null;
  targetKg: number | null;
}) {
  // useId contains characters that break url(#…) references.
  const fillId = `weight-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const reducedMotion = useReducedMotion();
  // Zoom on the data (and the target); of the band, only its nearest edge is pulled into
  // view so the line keeps its resolution while still showing where the band starts.
  const weights = points.map((p) => p.weightKg);
  const lo = Math.min(...weights);
  const hi = Math.max(...weights);
  const edges = band ? [hi < band.min ? band.min : null, lo > band.max ? band.max : null].filter((v): v is number => v !== null) : [];
  const values = [...weights, ...edges, ...(targetKg ? [targetKg] : [])];
  const min = Math.floor(Math.min(...values) - 1);
  const rawMax = Math.ceil(Math.max(...values) + 1);
  // An even span gives three evenly spaced ticks (e.g. 75 / 80 / 85).
  const max = (rawMax - min) % 2 === 0 ? rawMax : rawMax + 1;
  const last = points.length - 1;
  const data = points.map((p) => ({ ...p, t: dayTime(p.date) }));
  const tMin = data[0]?.t ?? 0;
  const tMax = data.at(-1)?.t ?? 0;
  const ticks = dayTicks(tMin, tMax);
  const tickLabel = (t: number) => formatDayLabel(new Date(t).toISOString().slice(0, 10), "short");

  const dot = ({ cx, cy, index }: DotProps) => {
    if (cx === undefined || cy === undefined) return <g key={`dot-${index}`} />;
    const isLast = index === last;
    return <circle key={`dot-${index}`} cx={cx} cy={cy} r={isLast ? 5 : 3} fill={C.dot} stroke={C.pointRing} strokeWidth={2} />;
  };

  return (
    <div className="h-56 w-full" role="img" aria-label="Evolución del peso">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={C.area} stopOpacity={0.28} />
              <stop offset="100%" stopColor={C.area} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={C.grid} vertical={false} />
          {band && <ReferenceArea y1={band.min} y2={band.max} fill={C.band} fillOpacity={0.05} stroke="none" ifOverflow="hidden" />}
          {band && band.max >= min && band.max <= max && (
            <ReferenceLine
              y={band.max}
              stroke={C.axis}
              strokeOpacity={0.6}
              label={{
                value: `máx. ${formatDecimal(band.max)} kg`,
                fill: C.axis,
                fontSize: 11,
                position: "insideBottomRight",
              }}
            />
          )}
          {targetKg && (
            <ReferenceLine
              y={targetKg}
              stroke={C.tooltipLabel}
              strokeDasharray="4 4"
              label={{
                value: `Objetivo ${formatDecimal(targetKg)} kg`,
                fill: C.tooltipLabel,
                fontSize: 11,
                position: "insideTopRight",
              }}
            />
          )}
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={tMin === tMax ? [tMin - DAY_MS, tMax + DAY_MS] : [tMin, tMax]}
            ticks={ticks}
            tickFormatter={tickLabel}
            {...AXIS}
            minTickGap={16}
            tickMargin={8}
          />
          <YAxis {...AXIS} domain={[min, max]} tickCount={3} allowDecimals={false} allowDataOverflow />
          <Tooltip
            {...TOOLTIP}
            cursor={{ stroke: C.tooltipBorder }}
            formatter={(v) => [`${formatDecimal(Number(v))} kg`, "Peso"]}
            labelFormatter={(_, p) => p?.[0]?.payload?.label ?? ""}
          />
          <Area
            type="monotone"
            dataKey="weightKg"
            name="Peso"
            stroke={C.line}
            strokeWidth={2.5}
            fill={`url(#${fillId})`}
            dot={dot}
            activeDot={{
              r: 6,
              stroke: C.pointRing,
              strokeWidth: 2,
              fill: C.dot,
            }}
            isAnimationActive={!reducedMotion}
          />
        </AreaChart>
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
  const reducedMotion = useReducedMotion();
  return (
    <div className="h-40 w-full" role="img" aria-label={`Últimos 7 días (${unit})`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={days} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          {goal && (
            <ReferenceLine
              y={goal}
              stroke={C.tooltipLabel}
              strokeDasharray="4 4"
              label={{
                value: goalLabel ?? String(goal),
                fill: C.tooltipLabel,
                fontSize: 11,
                position: "insideTopRight",
              }}
            />
          )}
          <XAxis dataKey="label" {...AXIS} tickMargin={8} />
          <YAxis {...AXIS} tickCount={3} allowDecimals={false} />
          <Tooltip
            {...TOOLTIP}
            cursor={{ fill: C.grid }}
            formatter={(v) => [v === null || v === undefined ? "Sin datos" : `${formatDecimal(Number(v))} ${unit}`, ""]}
            labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ""}
          />
          <Bar dataKey="value" fill={C.bar} radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={!reducedMotion} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
