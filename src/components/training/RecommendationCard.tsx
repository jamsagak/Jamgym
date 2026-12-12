import { Sparkles } from "lucide-react";
import type { Recommendation } from "@/server/progression/service";

const KIND_LABELS: Record<string, string> = {
  start: "Primera vez",
  increase: "Sube peso",
  deload: "Descarga",
  decrease: "Baja peso",
  add_reps: "Suma repeticiones",
  reduce: "Reduce",
  repeat: "Repite",
  duration: "Más duración",
  speed: "Más velocidad",
  incline: "Más inclinación",
  maintain: "Mantén",
};

/**
 * "3 × 12 · 40 kg" / "20 min · 6 km/h · 2 %". With `mono`, only the numbers use the
 * Space Mono `.num` face; the words keep the surrounding font.
 */
export function RecommendationSummary({ rec, mono = false }: { rec: Recommendation; mono?: boolean }) {
  const num = mono ? "num" : undefined;
  if (rec.type === "cardio") {
    const r = rec.recommendation;
    return (
      <span>
        <span className={num}>{r.durationMin}</span> min · <span className={num}>{r.speedKmh}</span> km/h · <span className={num}>{r.inclinePct}</span> %
      </span>
    );
  }
  const r = rec.recommendation;
  return (
    <span>
      <span className={num}>
        {r.sets} × {r.targetReps}
      </span>{" "}
      {r.weightKg === null ? (
        "· peso a elegir"
      ) : (
        <>
          · <span className={num}>{r.weightKg}</span> kg
        </>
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
