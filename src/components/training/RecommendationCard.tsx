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

export function RecommendationSummary({ rec }: { rec: Recommendation }) {
  if (rec.type === "cardio") {
    const r = rec.recommendation;
    return (
      <span>
        {r.durationMin} min · {r.speedKmh} km/h · {r.inclinePct} %
      </span>
    );
  }
  const r = rec.recommendation;
  return (
    <span>
      {r.sets} × {r.targetReps} {r.weightKg === null ? "· peso a elegir" : `· ${r.weightKg} kg`}
    </span>
  );
}

export function RecommendationCard({ rec }: { rec: Recommendation }) {
  const kind = rec.recommendation.reasonCode;
  return (
    <section className="card border-lime-400/30">
      <div className="flex items-center justify-between">
        <h2 className="section-title mb-0">
          <Sparkles className="size-4 text-lime-300" /> Próxima sesión
        </h2>
        <span className="chip bg-lime-400/15 text-lime-200">{KIND_LABELS[kind] ?? kind}</span>
      </div>
      <p className="mt-2 text-2xl font-black">
        <RecommendationSummary rec={rec} />
      </p>
      <p className="mt-1 text-sm text-zinc-400">{rec.recommendation.reason}</p>
    </section>
  );
}
