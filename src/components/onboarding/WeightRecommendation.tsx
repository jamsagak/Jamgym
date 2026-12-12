"use client";

import { Check } from "lucide-react";
import type { WeightRecommendation } from "@/domain/plan";

const LB = 0.45359237;

/** Formats a kg range in the user's unit ("60–81 kg", "132–179 lbs"). */
function formatRange(r: { min: number; max: number }, unit: "kg" | "lbs"): string {
  const conv = (kg: number) => (unit === "kg" ? kg : Math.round(kg / LB));
  const lo = conv(r.min);
  const hi = conv(r.max);
  return `${lo === hi ? lo : `${lo}–${hi}`} ${unit}`;
}

function Row({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="min-w-0 text-sm leading-snug text-ink-2">
        {label}
        {children}
      </span>
      <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-ink num">{value}</span>
    </div>
  );
}

/**
 * "Tu peso recomendado": the levels of `recommendWeight` that could be computed. With
 * `onUse`, the milestone line is a button that applies the suggested target.
 */
export function WeightRecommendationCard({
  recommendation: r,
  unit = "kg",
  targetKg,
  onUse,
  bare = false,
}: {
  recommendation: WeightRecommendation;
  unit?: "kg" | "lbs";
  /** Current target, to mark the suggestion as applied. */
  targetKg?: number;
  onUse?: (kg: number) => void;
  /** Without its own card frame (inside another card). */
  bare?: boolean;
}) {
  const hasLevels = r.healthy || r.bodyFat || r.milestone;
  if (!hasLevels && r.notes.length === 0) return null;

  const suggested = r.suggestedTargetKg;
  const canUse = Boolean(onUse) && suggested !== null && r.milestone !== null && r.milestone.kind !== "maintain";
  const applied = canUse && targetKg === suggested;

  const body = (
    <>
      {!bare && <h2 className="t-label font-sans">Tu peso recomendado</h2>}
      <div className="flex flex-col gap-2.5">
        {r.healthy && <Row label={r.healthy.label} value={formatRange(r.healthy, unit)} />}
        {r.bodyFat && (
          <div>
            <Row label={r.bodyFat.label} value={formatRange(r.bodyFat, unit)}>
              {" "}
              <span className="ml-0.5 inline-block rounded-full bg-tint px-1.5 py-px align-[1px] text-[10px] font-semibold tracking-wide text-ink-2 uppercase">
                más precisa
              </span>
            </Row>
            <p className="t-meta mt-0.5">{r.bodyFat.note}</p>
          </div>
        )}
        {r.milestone &&
          (canUse ? (
            <button
              type="button"
              onClick={() => onUse!(suggested!)}
              aria-pressed={applied}
              className="-mx-2 flex flex-col gap-2 rounded-control border border-hairline bg-tint px-2 py-2 text-left transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:outline-none"
            >
              <Row label={r.milestone.label} value={formatRange(r.milestone, unit)} />
              <span
                className={`inline-flex min-h-8 items-center gap-1 self-start rounded-full px-3 text-xs font-semibold ${
                  applied ? "bg-success/12 text-success" : "bg-ink text-canvas"
                }`}
              >
                {applied ? (
                  <>
                    <Check className="size-3.5" strokeWidth={3} aria-hidden /> Usando{" "}
                    {formatRange({ min: suggested!, max: suggested! }, unit)}
                  </>
                ) : (
                  `Usar ${formatRange({ min: suggested!, max: suggested! }, unit)}`
                )}
              </span>
            </button>
          ) : (
            <Row label={r.milestone.label} value={formatRange(r.milestone, unit)} />
          ))}
      </div>
      {(r.healthy?.note || r.notes.length > 0) && (
        <div className="t-meta flex flex-col gap-1">
          {r.healthy?.note && <p>{r.healthy.note}</p>}
          {r.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}
      <p className="t-meta text-xs">{r.disclaimer}</p>
    </>
  );

  return bare ? (
    <div className="flex flex-col gap-2.5">{body}</div>
  ) : (
    <section aria-label="Tu peso recomendado" className="card flex flex-col gap-2.5">
      {body}
    </section>
  );
}
