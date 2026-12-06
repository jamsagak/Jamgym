import { CheckCircle2, Target } from "lucide-react";
import type { Mission } from "@/domain/missions";
import { ProgressBar } from "./ProgressBar";

export function MissionList({ missions }: { missions: Mission[] }) {
  return (
    <section>
      <h2 className="section-title">
        <Target className="size-4 text-sky-300" /> Misiones semanales
      </h2>
      <ul className="card flex flex-col gap-3">
        {missions.map((m) => (
          <li key={m.id}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className={`flex items-center gap-1.5 font-medium ${m.completed ? "text-lime-300" : ""}`}>
                {m.completed && <CheckCircle2 className="size-4" />}
                {m.title}
              </span>
              <span className="text-xs text-zinc-400">
                {m.progress}/{m.target} · +{m.xp} XP
              </span>
            </div>
            <ProgressBar
              ratio={m.target ? m.progress / m.target : 0}
              color={m.completed ? "bg-lime-400" : "bg-sky-400"}
              className="mt-1.5 h-1.5"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
