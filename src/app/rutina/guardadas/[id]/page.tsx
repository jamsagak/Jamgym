import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SavedRoutineActions } from "@/components/routine/SavedRoutineActions";
import { PageHeader } from "@/components/ui/PageHeader";
import { getOwnRoutine } from "@/server/routines/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rutina guardada" };

/** `/rutina/guardadas/<id>`: a saved routine's days, with "Editar día", "Usar", rename and delete. */
export default async function SavedRoutinePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const routine = await getOwnRoutine(user.id, id);
  // The active routine has its own page; anything else (not theirs, deleted, a proposal) is not found.
  if (!routine || !routine.saved) redirect("/rutina");
  const daysLabel = `${routine.days.length} ${routine.days.length === 1 ? "día" : "días"} por semana`;

  return (
    <main>
      <PageHeader title={routine.name} eyebrow="Rutina guardada" subtitle={daysLabel} back={{ fallback: "/rutina", label: "Volver a Mi rutina" }} />
      <div className="flex flex-col gap-8">
        <ul className="flex flex-col gap-3">
          {routine.days.map((d) => (
            <li key={d.dayOfWeek} id={`dia-${d.dayOfWeek}`} className="card flex scroll-mt-24 flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="t-eyebrow">{d.dayName}</p>
                  <p className="t-headline truncate">{d.title}</p>
                </div>
                <Link
                  href={`/rutina/guardadas/${routine.id}/editar?dia=${d.dayOfWeek}`}
                  aria-label={`Editar ${d.dayName}`}
                  className="btn-ghost btn-sm shrink-0"
                >
                  <Pencil className="size-4" aria-hidden="true" /> Editar día
                </Link>
              </div>
              <ul className="flex flex-col divide-y divide-hairline rounded-control bg-tint">
                {d.exercises.map((e) => (
                  <li key={e.exerciseId} className="flex items-center justify-between gap-2 px-3 py-2 text-meta">
                    <span className="truncate text-ink">{e.exerciseName}</span>
                    <span className="num shrink-0 text-ink-2">
                      {e.sets} × {e.repMin === e.repMax ? e.repMin : `${e.repMin}-${e.repMax}`}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <SavedRoutineActions routine={{ id: routine.id, name: routine.name }} />
      </div>
    </main>
  );
}
