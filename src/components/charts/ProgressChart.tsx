"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { chartColors as C } from "@/brand";
import { useReducedMotion } from "@/components/ui/useReducedMotion";
import { formatDecimal } from "@/lib/formatNumber";

export interface ChartPoint {
  date: string;
  a: number;
  b?: number;
}

const AXIS = {
  stroke: C.axis,
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

export function ProgressChart({ points, series }: { points: ChartPoint[]; series: { key: string; label: string; color: string }[] }) {
  const reducedMotion = useReducedMotion();
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, right: 12, left: -20, bottom: 0 }}>
          <CartesianGrid stroke={C.grid} vertical={false} />
          <XAxis dataKey="date" {...AXIS} minTickGap={16} tickMargin={8} />
          <YAxis {...AXIS} tickCount={3} domain={["auto", "auto"]} tickFormatter={(v: number) => formatDecimal(v)} />
          <Tooltip
            contentStyle={{
              background: C.tooltipBg,
              border: `1px solid ${C.tooltipBorder}`,
              borderRadius: 12,
              fontSize: 12,
            }}
            labelStyle={{ color: C.tooltipLabel }}
            itemStyle={{ color: C.tooltipText }}
            cursor={{ stroke: C.tooltipBorder }}
            formatter={(v, name) => [formatDecimal(Number(v)), name]}
          />
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{
              fontSize: 12,
              color: C.tooltipLabel,
              paddingTop: 8,
            }}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2.5}
              dot={{ r: 3, fill: s.color, stroke: C.pointRing, strokeWidth: 2 }}
              activeDot={{
                r: 5,
                fill: s.color,
                stroke: C.pointRing,
                strokeWidth: 2,
              }}
              isAnimationActive={!reducedMotion}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
