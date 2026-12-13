import { Sparkles } from "lucide-react";
import { tracksSpeedAndIncline } from "@/domain/cardio";
import { LOAD_LABEL_TEXT, loadLabel } from "@/domain/exerciseMetrics";
import type { Recommendation } from "@/server/progression/service";

const KIND_LABELS: Record<string, string> = {
  start: "Primera vez",
  increase: "Sube peso",
  deload: "Descarga",
  decrease: "Baja peso",
  add_reps: "Suma repeticiones",
  add_set: "Suma una serie",
  harder_variant: "Sube de nivel",
  reduce: "Reduce",
  repeat: "Repite",
  duration: "Más duración",
  speed: "Más velocidad",
  incline: "Más inclinación",
  maintain: "Mantén",
};

/**
 * "3 × 12 · 40 kg" / "3 × 30 s · peso corporal" / "20 min · 6 km/h · 2 %". With `mono`, only the numbers use the
 * Space Mono `.num` face; the words keep the surrounding font.
 */
export function RecommendationSummary({ rec, mono = false }: { rec: Recommendation; mono?: boolean }) {
  const num = mono ? "num" : undefined;
  if (rec.type === "cardio") {
    const r = rec.recommendation;
    // Only the treadmill has speed and incline; other machines are prescribed by time.
    if (!tracksSpeedAndIncline(rec.cardioType)) {
      return (
        <span>
          <span className={num}>{r.durationMin}</span> min
        </span>
      );
    }
    return (
      <span>
        <span className={num}>{r.durationMin}</span> min · <span className={num}>{r.speedKmh}</span> km/h · <span className={num}>{r.inclinePct}</span> %
      </span>
    );
  }
  const r = rec.recommendation;
  const load = loadLabel(r.weightKg, rec.bodyweight);
  return (
    <span>
      <span className={num}>
        {r.sets} × {r.targetReps}
      </span>
      {rec.timed ? " s" : ""} ·{" "}
      {load.kind === "kg" ? (
        <>
          <span className={num}>{load.kg}</span> kg
        </>
      ) : (
        LOAD_LABEL_TEXT[load.kind].toLowerCase()
      )}
    </span>
  );
}

export function RecommendationCard({ rec }: { rec: Recommendation }) {
  const kind = rec.recommendation.reasonCode;
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="t-eyebrow flex items-center gap-1.5 font-sans">
          <Sparkles className="size-3.5" aria-hidden="true" /> Próxima sesión
        </h2>
        <span className="chip">{KIND_LABELS[kind] ?? kind}</span>
      </div>
      <p className="mt-2 text-2xl font-extrabold text-ink">
        <RecommendationSummary rec={rec} mono />
      </p>
      <p className="t-meta mt-1">{rec.recommendation.reason}</p>
    </section>
  );
}
