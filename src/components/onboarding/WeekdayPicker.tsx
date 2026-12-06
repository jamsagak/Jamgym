"use client";

import { DAY_NAMES_ES } from "@/domain/dates";
import { WEEKDAY_SHORT_ES } from "@/domain/types";

/** Weekday chips L M X J V S D (ISO 1 = Monday … 7 = Sunday). */
export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  const toggle = (day: number) =>
    onChange(value.includes(day) ? value.filter((d) => d !== day) : [...value, day].sort((a, b) => a - b));
  return (
    <div className="flex justify-between gap-1.5" role="group" aria-label="Días de entrenamiento">
      {[1, 2, 3, 4, 5, 6, 7].map((day) => {
        const active = value.includes(day);
        return (
          <button
            key={day}
            type="button"
            onClick={() => toggle(day)}
            aria-pressed={active}
            aria-label={DAY_NAMES_ES[day]}
            className={`size-11 rounded-full text-sm font-bold transition active:scale-95 ${
              active ? "bg-lime-400 text-zinc-950 shadow-lg shadow-lime-400/20" : "bg-zinc-800 text-zinc-400 hover:bg-zinc-700"
            }`}
          >
            {WEEKDAY_SHORT_ES[day]}
          </button>
        );
      })}
    </div>
  );
}
