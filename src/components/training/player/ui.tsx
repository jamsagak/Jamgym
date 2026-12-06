"use client";

import { BookOpen, ChevronDown, Minus, Plus } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";
import { guideImageUrl } from "@/domain/exerciseGuide";
import { EFFORT_CHIPS } from "@/domain/training";

const clean = (n: number) => Math.round(n * 100) / 100;

/** Big ±step control. Tapping the value turns it into a numeric input. */
export function Stepper({
  label,
  value,
  step,
  min = 0,
  max = 1000,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const id = useId();
  const set = (n: number) => onChange(clean(Math.min(max, Math.max(min, n))));
  const btn =
    "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[#1a2a4a] text-white transition active:scale-95 disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none";

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-2xl border border-[#1f3157] bg-[#111c33] p-1.5">
        <button type="button" aria-label={`Restar ${step} ${unit ?? ""}`.trim()} className={btn} disabled={value <= min} onClick={() => set(value - step)}>
          <Minus className="size-6" />
        </button>
        {editing ? (
          <input
            id={id}
            autoFocus
            type="number"
            inputMode="decimal"
            step="any"
            defaultValue={value}
            onBlur={(e) => {
              const n = Number(e.target.value.replace(",", "."));
              if (Number.isFinite(n)) set(n);
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="h-14 min-w-0 flex-1 rounded-xl bg-[#0a0f1a] text-center text-3xl font-bold text-white tabular-nums outline-none focus:ring-2 focus:ring-lime-400"
          />
        ) : (
          <button
            id={id}
            type="button"
            onClick={() => setEditing(true)}
            aria-label={`${label}: ${value}${unit ? ` ${unit}` : ""}. Toca para escribir`}
            className="flex h-14 min-w-0 flex-1 items-baseline justify-center gap-1 rounded-xl text-white focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none"
          >
            <span className="text-4xl font-bold tabular-nums">{value}</span>
            {unit && <span className="text-base font-medium text-slate-400">{unit}</span>}
          </button>
        )}
        <button type="button" aria-label={`Sumar ${step} ${unit ?? ""}`.trim()} className={btn} disabled={value >= max} onClick={() => set(value + step)}>
          <Plus className="size-6" />
        </button>
      </div>
    </div>
  );
}

/** Quick effort chips (Fácil=6, Bien=8, Duro=9, Al fallo=10 → RPE). Tap again to clear. */
export function EffortChips({ value, onChange }: { value: number | null; onChange: (rpe: number | null) => void }) {
  return (
    <div role="radiogroup" aria-label="¿Cómo fue?" className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">¿Cómo fue? (opcional)</span>
      <div className="grid grid-cols-4 gap-2">
        {EFFORT_CHIPS.map((chip) => {
          const checked = value === chip.rpe;
          return (
            <button
              key={chip.rpe}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => onChange(checked ? null : chip.rpe)}
              className={`h-11 rounded-full border text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none ${
                checked ? "border-lime-400 bg-lime-400 text-[#0a0f1a]" : "border-[#1f3157] bg-[#111c33] text-slate-300"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-white text-lg font-semibold text-[#0a0f1a] shadow-lg shadow-black/30 transition active:scale-[0.98] focus-visible:ring-4 focus-visible:ring-lime-300/60 focus-visible:outline-none disabled:bg-white/15 disabled:text-white/40 disabled:shadow-none"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  disabled,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#1f3157] bg-[#111c33] px-4 text-sm font-semibold text-slate-200 transition hover:border-[#2c4675] active:scale-[0.98] disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none ${className}`}
    >
      {children}
    </button>
  );
}

/** Fixed bottom area with a fade, like the onboarding's continue button. */
export function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 bg-gradient-to-t from-[#0e1a2e] via-[#0e1a2e]/95 to-transparent pt-8">
      <div className="pointer-events-auto mx-auto flex w-full max-w-xl flex-col gap-2 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}

/** Start/end illustrations (crossfade) and the steps on demand. */
export function CompactGuide({ name, images, instructions }: { name: string; images: string[]; instructions: string[] }) {
  const [open, setOpen] = useState(false);
  if (!images.length && !instructions.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {images.length > 0 && (
        <div className={`mx-auto w-full max-w-48 ${images.length === 2 ? "guide-frames" : "relative aspect-[3/2]"}`}>
          {images.map((path, i) => (
            <figure key={path} className="guide-frame overflow-hidden rounded-xl bg-white">
              <Image
                src={guideImageUrl(path)}
                alt={`${name}: ${i === 0 ? "posición inicial" : "posición final"}`}
                fill
                sizes="192px"
                className="object-contain"
              />
            </figure>
          ))}
        </div>
      )}
      {instructions.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-lime-300 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none"
          >
            <BookOpen className="size-4" /> {open ? "Ocultar pasos" : "Ver cómo se hace"}
            <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <ol className="flex flex-col gap-2 rounded-2xl border border-[#1f3157] bg-[#111c33] p-4 text-sm text-slate-200">
              {instructions.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lime-400/15 text-xs font-semibold text-lime-300">
                    {i + 1}
                  </span>
                  <span className="pt-0.5 leading-snug">{step}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
