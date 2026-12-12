import { Activity, CalendarDays, ClipboardList, Dumbbell, Flame, Link2, MapPin, Pencil, Plus, Trophy, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PhaseChip } from "@/components/cycle/PhaseChip";
import { BackButton } from "@/components/ui/BackButton";
import { formatShortDate } from "@/domain/dates";
import { accessGymsLabel, entryTodayChip } from "@/domain/trainerAccess";
import {
  ACTIVITY_LABELS,
  EQUIPMENT_ITEM_LABELS,
  EQUIPMENT_LABELS,
  EXPERIENCE_LABELS,
  FOCUS_AREA_LABELS,
  GOAL_LABELS,
  SEX_LABELS,
  type ActivityLevel,
  type EquipmentAccess,
  type EquipmentItem,
  type Experience,
  type FocusArea,
  type Goal,
  type Sex,
} from "@/domain/types";
import { UserFacingError } from "@/server/errors";
import { getTrainerMemberView, type TrainerMemberView } from "@/server/trainer/members";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requestMeta } from "@/server/trainer/requestMeta";
import { listTemplates } from "@/server/trainer/templates";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ficha del socio" };

const STATUS_CHIP: Record<string, { label: string; className: string }> = {
  proposed: { label: "Pendiente de respuesta", className: "bg-warning/15 text-warning" },
  accepted: { label: "Aceptada", className: "bg-success/15 text-success" },
  rejected: { label: "Rechazada", className: "bg-danger/15 text-danger" },
  pending_link: { label: "Se entregará al vincular", className: "bg-raised text-muted" },
};

const label = <K extends string>(map: Record<K, string>, value: string | null | undefined) => (value ? (map[value as K] ?? value) : "—");

function Fact({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted">{name}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

/** A member's card for a trainer: full training profile when they linked the app. Every open is audited. */
export default async function TrainerMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  const id = decodeURIComponent((await params).id);
  let view: TrainerMemberView | null = null;
  let error: string | null = trainer ? null : "Esta sección es para entrenadores de TNT.";
  if (trainer) {
    try {
      view = await getTrainerMemberView(trainer, id, await requestMeta());
    } catch (e) {
      if (!(e instanceof UserFacingError)) throw e;
      error = e.message;
    }
  }

  if (!view || !trainer) {
    return (
      <main className="flex flex-col gap-5">
        <header className="flex items-center gap-3">
          <BackButton fallback="/entrenador" />
          <h1 className="text-2xl font-bold">Ficha del socio</h1>
        </header>
        <p className="card text-sm text-muted">{error}</p>
      </main>
    );
  }

  const templates = await listTemplates(trainer);
  const { member, training } = view;
  const base = `/entrenador/socios/${encodeURIComponent(member.tntMemberId)}`;
  const p = training?.profile;
  const entry = entryTodayChip(member.membershipActive);
  const sedes = accessGymsLabel(member.accessGymNames);

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <BackButton fallback="/entrenador" />
        <h1 className="text-2xl font-bold">Ficha del socio</h1>
      </header>

      <section className="card flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-raised text-ink-2">
            <UserRound className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{p?.name || member.displayName}</p>
            <p className="truncate text-sm text-muted">
              <span className="num">{member.memberCode}</span>
              {member.homeGymName && <> · {member.homeGymName}</>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <span className={`chip ${entry.tone === "success" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{entry.label}</span>
          {member.memberUserId ? (
            <span className="chip text-muted">
              <Link2 className="size-3" /> Usa la app
            </span>
          ) : (
            <span className="chip text-faint">Sin app</span>
          )}
        </div>
        <p className="flex items-start gap-1 text-xs text-muted">
          <MapPin className="mt-0.5 size-3 shrink-0" />
          {sedes ? (
            <span title={member.accessGymNames.join(" · ")}>
              <span className="sr-only">Sedes de su plan: {member.accessGymNames.join(", ")}</span>
              <span aria-hidden="true">{sedes}</span>
            </span>
          ) : (
            <span>Sin plan vigente en TNT</span>
          )}
        </p>
      </section>

      {!training && (
        <p className="card text-sm text-ink-2">
          Este socio todavía no ha vinculado la app. Puedes prepararle una rutina: se la entregaremos cuando vincule su cuenta.
        </p>
      )}

      {training && p && (
        <>
          <section>
            <h2 className="section-title">
              <Activity className="size-4 text-accent" /> Perfil de entrenamiento
            </h2>
            <dl className="card grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact name="Edad" value={p.age ? `${p.age} años` : "—"} />
              <Fact name="Sexo" value={label(SEX_LABELS as Record<Sex, string>, p.sex)} />
              <Fact name="Altura" value={p.heightCm ? `${p.heightCm} cm` : "—"} />
              <Fact
                name="Peso"
                value={
                  p.weightKg ? (
                    <>
                      {p.weightKg} kg
                      {p.weightTrend.changeKg !== null && (
                        <span className="ml-1 text-xs text-muted">
                          ({p.weightTrend.changeKg > 0 ? "+" : ""}
                          {p.weightTrend.changeKg} kg en 90 días)
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )
                }
              />
              <Fact name="Grasa corporal" value={p.bodyFatPct ? `${p.bodyFatPct} %` : "—"} />
              <Fact name="Experiencia" value={label(EXPERIENCE_LABELS as Record<Experience, string>, p.experience)} />
              <Fact name="Actividad" value={label(ACTIVITY_LABELS as Record<ActivityLevel, string>, p.activityLevel)} />
              <Fact name="Sesión" value={p.sessionMinutes ? `${p.sessionMinutes} min` : "—"} />
              <Fact name="Objetivos" value={p.goals.map((g) => GOAL_LABELS[g as Goal] ?? g).join(", ") || "—"} />
              <Fact name="Enfoque" value={p.focusAreas.map((f) => FOCUS_AREA_LABELS[f as FocusArea] ?? f).join(", ") || "—"} />
              <Fact
                name="Equipo"
                value={
                  p.equipment.length
                    ? p.equipment.map((e) => EQUIPMENT_ITEM_LABELS[e as EquipmentItem] ?? e).join(", ")
                    : label(EQUIPMENT_LABELS as Record<EquipmentAccess, string>, p.equipmentAccess)
                }
              />
              <Fact name="Días" value={p.trainingDays.length ? p.trainingDays.map((d) => ["", "L", "M", "X", "J", "V", "S", "D"][d]).join(" ") : "—"} />
              <div className="col-span-2">
                <Fact name="Lesiones" value={p.injuries || "Ninguna indicada"} />
              </div>
            </dl>
          </section>

          <section className="grid grid-cols-2 gap-3">
            <div className="card flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <Flame className="size-3.5 text-warning" /> Racha
              </span>
              <span className="text-xl font-bold num">{training.streak}</span>
            </div>
            <div className="card flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <CalendarDays className="size-3.5 text-accent" /> Ciclo
              </span>
              {training.phase ? <PhaseChip phase={training.phase} className="self-start" /> : <span className="text-sm text-muted">—</span>}
            </div>
          </section>

          <section>
            <h2 className="section-title">
              <CalendarDays className="size-4 text-accent" /> Rutina actual
            </h2>
            {training.routine ? (
              <div className="card flex flex-col gap-2">
                <p className="font-medium">{training.routine.name}</p>
                <ul className="flex flex-col gap-1 text-sm">
                  {training.routine.days.map((d) => (
                    <li key={d.dayOfWeek}>
                      <span className="font-medium">{d.dayName}</span> <span className="text-muted">· {d.title}</span>
                      <span className="block text-xs text-faint">
                        {d.exercises.map((e) => `${e.exerciseName} ${e.sets}×${e.repMin}–${e.repMax}`).join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="card text-sm text-muted">Sin rutina activa.</p>
            )}
          </section>

          <section>
            <h2 className="section-title">
              <Dumbbell className="size-4 text-accent" /> Entrenamientos recientes
            </h2>
            {training.workouts.length ? (
              <ul className="card flex flex-col divide-y divide-line p-0">
                {training.workouts.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <span className="min-w-0 truncate">{w.title}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {formatShortDate(w.date)} · {w.exercises} ej.{w.prs > 0 && <> · {w.prs} PR</>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="card text-sm text-muted">Aún no ha registrado entrenamientos.</p>
            )}
          </section>

          {training.prs.length > 0 && (
            <section>
              <h2 className="section-title">
                <Trophy className="size-4 text-amber-300" /> Mejores marcas
              </h2>
              <ul className="card flex flex-col gap-1 text-sm">
                {training.prs.map((pr) => (
                  <li key={pr.exerciseName} className="flex justify-between gap-2">
                    <span className="truncate">{pr.exerciseName}</span>
                    <span className="num">{pr.weightKg} kg</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section>
        <h2 className="section-title">
          <ClipboardList className="size-4 text-accent" /> Preparar rutina
        </h2>
        <div className="card flex flex-col gap-2">
          <Link href={`${base}/rutina`} className="btn-secondary">
            <Plus className="size-4" /> Crear desde cero
          </Link>
          {templates.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {templates.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{t.name}</span>
                    <span className="block text-xs text-muted">
                      {t.days} {t.days === 1 ? "día" : "días"} · {EXPERIENCE_LABELS[t.level]} · {GOAL_LABELS[t.goal]}
                      {!t.mine && t.ownerName && <> · de {t.ownerName}</>}
                    </span>
                  </span>
                  <Link href={`${base}/rutina?plantilla=${t.id}`} className="btn-primary px-3 py-2 text-sm">
                    Asignar
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              Aún no tienes plantillas. <Link href="/entrenador/plantillas/nueva" className="text-accent underline">Crea una</Link>.
            </p>
          )}
        </div>
      </section>

      {view.sent.length > 0 && (
        <section>
          <h2 className="section-title">Rutinas enviadas</h2>
          <ul className="card flex flex-col divide-y divide-line p-0">
            {view.sent.map((r) => {
              const chip = STATUS_CHIP[r.status] ?? STATUS_CHIP.proposed!;
              return (
                <li key={r.id} className="flex items-center gap-2 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    <span className={`chip mt-1 ${chip.className}`}>{chip.label}</span>
                  </span>
                  {r.status === "proposed" && (
                    <Link href={`${base}/rutina?propuesta=${r.id}`} className="btn-secondary px-3 py-2 text-sm" aria-label={`Editar ${r.name}`}>
                      <Pencil className="size-4" />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="text-center text-xs text-faint">Las consultas y cambios en esta ficha quedan registrados. El chat del coach nunca es visible.</p>
    </main>
  );
}
