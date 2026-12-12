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
    <section className="card border-brand-strong/30">
      <div className="flex items-center justify-between">
        <h2 className="section-title mb-0">
          <Sparkles className="size-4 text-accent" /> Próxima sesión
        </h2>
        <span className="chip bg-brand/15 text-accent-soft">{KIND_LABELS[kind] ?? kind}</span>
      </div>
      <p className="mt-2 text-2xl font-extrabold">
        <RecommendationSummary rec={rec} mono />
      </p>
      <p className="mt-1 text-sm text-muted">{rec.recommendation.reason}</p>
    </section>
  );
}
