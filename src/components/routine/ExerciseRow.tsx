import { CheckCircle2, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { formatDecimal, localizeDecimals } from "@/lib/formatNumber";
import type { TodayPlanItem } from "@/server/routines/service";

const kg = formatDecimal;

/** "3 × 12" + a neutral weight chip ("Elige peso" / "17,5 kg"), or "10 min · 4 km/h · 2 %" for cardio. */
export function PrescriptionLine({ item }: { item: Pick<TodayPlanItem, "recommendation"> }) {
  const rec = item.recommendation;
  if (rec.type === "cardio") {
    const r = rec.recommendation;
    return (
      <span className="num text-ink-2">
        {kg(r.durationMin)} min · {kg(r.speedKmh)} km/h · {kg(r.inclinePct)} %
      </span>
    );
  }
  const r = rec.recommendation;
  return (
    <span className="flex items-center gap-2">
      <span className="num font-semibold text-ink">
        {r.sets} × {r.targetReps}
      </span>
      {r.weightKg === null ? <span className="chip">Elige peso</span> : <span className="chip num">{kg(r.weightKg)} kg</span>}
    </span>
  );
}

/**
 * One exercise of a routine day (Hoy, Mi rutina), for use inside a `.list-group` or a divided
 * list. Without `trailing` the whole row links to the exercise; with it, the thumbnail and
 * text link and the trailing action stays separate. `reason` adds the progression note (why
 * the weight or reps changed) under the prescription.
 */
export function ExerciseRow({
  item,
  href,
  trailing,
  reason = false,
}: {
  item: TodayPlanItem;
  href: string;
  trailing?: ReactNode;
  reason?: boolean;
}) {
  const body = (
    <>
      <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} size="md" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-headline flex items-center gap-1.5 text-[15px] leading-snug">
          {item.doneToday && <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Hecho hoy" />}
          <span className="min-w-0">{item.exerciseName}</span>
        </span>
        <span className="t-meta">
          <PrescriptionLine item={item} />
        </span>
        {reason && <span className="t-meta text-faint">{localizeDecimals(item.recommendation.recommendation.reason)}</span>}
      </span>
    </>
  );
  if (trailing) {
    return (
      <div className="flex min-h-14 items-center gap-3 px-4 py-3">
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">
          {body}
        </Link>
        {trailing}
      </div>
    );
  }
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center gap-3 px-4 py-3 transition duration-(--dur-fast) hover:bg-raised/60 active:bg-raised"
    >
      {body}
      <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />
    </Link>
  );
}
