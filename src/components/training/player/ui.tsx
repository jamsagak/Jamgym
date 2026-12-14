"use client";

import { BookOpen, ChevronDown, Minus, Plus } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";
import { ExerciseDemo } from "@/components/exercises/ExerciseDemo";
import { guideImageUrl } from "@/domain/exerciseGuide";
import type { ExerciseDisplayMedia } from "@/domain/exerciseMedia";
import { EFFORT_CHIPS } from "@/domain/training";
import { formatDecimal } from "@/lib/formatNumber";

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
    "flex size-14 shrink-0 items-center justify-center rounded-control border border-hairline bg-raised text-ink shadow-[inset_0_1px_0_var(--color-highlight)] transition duration-(--dur-fast) active:scale-95 disabled:text-dim disabled:shadow-none disabled:active:scale-100 motion-reduce:active:scale-100";

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="flex items-center gap-2 rounded-card border border-hairline bg-surface p-1.5 shadow-card">
        <button type="button" aria-label={`Restar ${step} ${unit ?? ""}`.trim()} className={btn} disabled={value <= min} onClick={() => set(value - step)}>
          <Minus className="size-6" aria-hidden="true" />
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
            className="num-display h-14 min-w-0 flex-1 rounded-control bg-canvas text-center text-[40px] text-ink outline-none focus:ring-2 focus:ring-brand-strong"
          />
        ) : (
          <button
            id={id}
            type="button"
            onClick={() => setEditing(true)}
            aria-label={`${label}: ${formatDecimal(value)}${unit ? ` ${unit}` : ""}. Toca para escribir`}
            className="flex h-14 min-w-0 flex-1 items-center justify-center gap-1 rounded-control text-ink"
          >
            <span className="num-display text-[40px] leading-none">{formatDecimal(value)}</span>
            {unit && <span className="t-meta self-end pb-1.5 font-medium">{unit}</span>}
          </button>
        )}
        <button type="button" aria-label={`Sumar ${step} ${unit ?? ""}`.trim()} className={btn} disabled={value >= max} onClick={() => set(value + step)}>
          <Plus className="size-6" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Quick effort chips (Fácil=6, Bien=8, Duro=9, Al fallo=10 → RPE). Tap again to clear. */
export function EffortChips({ value, onChange }: { value: number | null; onChange: (rpe: number | null) => void }) {
  return (
    <div role="radiogroup" aria-label="¿Cómo fue?" className="flex flex-col gap-1.5">
      <span className="label">¿Cómo fue? (opcional)</span>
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
              className={`h-11 rounded-full border text-sm font-semibold transition duration-(--dur-fast) active:scale-95 motion-reduce:active:scale-100 ${
                checked ? "border-transparent bg-ink text-canvas" : "border-hairline bg-surface text-ink-2 hover:bg-raised"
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
      className="btn-primary btn-lg w-full text-lg"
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
      className={`btn-secondary gap-1.5 text-sm ${className}`}
    >
      {children}
    </button>
  );
}

/** Fixed bottom area with a fade, like the onboarding's continue button. */
export function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/95 to-transparent pt-8">
      <div className="pointer-events-auto mx-auto flex w-full max-w-xl flex-col gap-2 px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}

/** The uploaded demo (video loops like a GIF) or the start/end illustrations (crossfade), and the steps on demand. */
export function CompactGuide({
  name,
  images,
  instructions,
  media,
}: {
  name: string;
  images: string[];
  instructions: string[];
  /** resolveExerciseMedia's result; an uploaded demo replaces the illustrations. */
  media?: ExerciseDisplayMedia;
}) {
  const [open, setOpen] = useState(false);
  const custom = media?.source === "custom" ? media : null;
  if (!custom && !images.length && !instructions.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {custom && <ExerciseDemo media={custom} name={name} sizes="240px" className="mx-auto max-w-60" />}
      {!custom && images.length > 0 && (
        <div className={`mx-auto w-full max-w-48 ${images.length === 2 ? "guide-frames" : "relative aspect-[3/2]"}`}>
          {images.map((path, i) => (
            <figure key={path} className="guide-frame media-plate overflow-hidden rounded-control">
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
            className="btn-ghost mx-auto text-sm"
          >
            <BookOpen className="size-4" aria-hidden="true" /> {open ? "Ocultar pasos" : "Ver cómo se hace"}
            <ChevronDown className={`size-4 motion-safe:transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
          {open && (
            <ol className="card flex flex-col gap-2.5 text-sm text-ink">
              {instructions.map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span className="num flex size-6 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-semibold text-ink-2">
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
