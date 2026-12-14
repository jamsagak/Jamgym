import { ClipboardList, Link2, MapPin, Pencil, Plus, Trophy, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PhaseChip } from "@/components/cycle/PhaseChip";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { Avatar } from "@/components/social/Avatar";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { StatTile } from "@/components/ui/StatTile";
import { formatDayLabel } from "@/domain/dates";
import { accessGymsLabel, entryTodayChip } from "@/domain/trainerAccess";
import { routineEditTarget, type RoutineEditTarget } from "@/domain/trainerRoutineDraft";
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
import { formatDecimal } from "@/lib/formatNumber";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ficha del socio" };

const STATUS_CHIP: Record<string, { label: string; className: string }> = {
  proposed: { label: "Pendiente de respuesta", className: "bg-warning/12 text-warning" },
  accepted: { label: "Aceptada", className: "bg-success/12 text-success" },
  rejected: { label: "Rechazada", className: "bg-danger/12 text-danger" },
  pending_link: { label: "Se entregará al vincular", className: "bg-tint text-muted" },
  expired: { label: "Venció sin entregarse", className: "bg-tint text-muted" },
};

const label = <K extends string>(map: Record<K, string>, value: string | null | undefined) => (value ? (map[value as K] ?? value) : "—");

function Fact({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="t-eyebrow">{name}</dt>
      <dd className="mt-1 text-body text-ink">{value}</dd>
    </div>
  );
}

/** "Editar rutina": edits this trainer's unanswered proposal when there is one (never a second one), else the active routine. */
function EditRoutineButton({ base, target }: { base: string; target: Exclude<RoutineEditTarget, null> }) {
  const href = target.kind === "proposal" ? `${base}/rutina?propuesta=${target.id}` : `${base}/rutina?ajustar=1`;
  return (
    <div className="flex flex-col gap-2">
      <Link href={href} className="btn-secondary w-full">
        <Pencil className="size-4" aria-hidden="true" /> {target.kind === "proposal" ? "Editar propuesta pendiente" : "Editar rutina"}
      </Link>
      <p className="t-meta px-1 text-xs">
        {target.kind === "proposal" ? (
          <>
            Ya le enviaste «{target.name}» y aún no la responde: editarás esa propuesta, no se enviará otra.
          </>
        ) : (
          "Le llegará como propuesta: su rutina cambia solo cuando la acepte."
        )}
      </p>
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
      <main>
        <PageHeader title="Ficha del socio" back={{ fallback: "/entrenador", label: "Volver a Socios" }} />
        <div className="card">
          <EmptyState compact icon={UserRound} title="Ficha no disponible" body={error ?? undefined} />
        </div>
      </main>
    );
  }

  const templates = await listTemplates(trainer);
  const { member, training } = view;
  const base = `/entrenador/socios/${encodeURIComponent(member.tntMemberId)}`;
  const p = training?.profile;
  const entry = entryTodayChip(member.membershipActive);
  const sedes = accessGymsLabel(member.accessGymNames);
  const editTarget = training ? routineEditTarget(view.sent, training.routine !== null) : null;

  return (
    <main>
      <PageHeader title="Ficha del socio" back={{ fallback: "/entrenador", label: "Volver a Socios" }} />
      <div className="flex flex-col gap-8">
        <section className="card-hero flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Avatar name={p?.name || member.displayName} username={member.memberCode} image={view.image} size="story" />
            <div className="min-w-0 flex-1">
              <p className="t-title truncate text-[22px] leading-tight">{p?.name || member.displayName}</p>
              <p className="t-meta truncate">
                <span className="num">{member.memberCode}</span>
                {member.homeGymName && <> · {member.homeGymName}</>}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className={entry.tone === "success" ? "chip-success" : "chip bg-warning/12 text-warning"}>{entry.label}</span>
            {member.memberUserId ? (
              <span className="chip">
                <Link2 className="size-3" aria-hidden="true" /> Usa la app
              </span>
            ) : (
              <span className="chip text-muted">Sin app</span>
            )}
          </div>
          <p className="t-meta flex items-start gap-1.5 text-ink-2">
            <MapPin className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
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
          <p className="card t-body">
            Este socio todavía no ha vinculado la app. Puedes prepararle una rutina: se la entregaremos cuando vincule su cuenta.
          </p>
        )}

        {training && p && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <StatTile label="Racha" value={training.streak} />
              <div className="card">
                <p className="t-eyebrow">Ciclo</p>
                <div className="mt-2">{training.phase ? <PhaseChip phase={training.phase} /> : <span className="t-meta">—</span>}</div>
              </div>
            </div>

            <section>
              <SectionHeader title="Perfil de entrenamiento" />
              <dl className="card grid grid-cols-2 gap-x-4 gap-y-4">
                <Fact
                  name="Edad"
                  value={
                    p.age ? (
                      <>
                        <span className="num">{p.age}</span> años
                      </>
                    ) : (
                      "—"
                    )
                  }
                />
                <Fact name="Sexo" value={label(SEX_LABELS as Record<Sex, string>, p.sex)} />
                <Fact
                  name="Altura"
                  value={
                    p.heightCm ? (
                      <>
                        <span className="num">{p.heightCm}</span> cm
                      </>
                    ) : (
                      "—"
                    )
                  }
                />
                <Fact
                  name="Peso"
                  value={
                    p.weightKg ? (
                      <>
                        <span className="num">{formatDecimal(p.weightKg)}</span> kg
                        {p.weightTrend.changeKg !== null && (
                          <span className="t-meta ml-1">
                            (
                            <span className="num">
                              {p.weightTrend.changeKg > 0 ? "+" : ""}
                              {formatDecimal(p.weightTrend.changeKg)}
                            </span>{" "}
                            kg en 90 días)
                          </span>
                        )}
                      </>
                    ) : (
                      "—"
                    )
                  }
                />
                <Fact
                  name="Grasa corporal"
                  value={
                    p.bodyFatPct ? (
                      <>
                        <span className="num">{formatDecimal(p.bodyFatPct)}</span> %
                      </>
                    ) : (
                      "—"
                    )
                  }
                />
                <Fact name="Experiencia" value={label(EXPERIENCE_LABELS as Record<Experience, string>, p.experience)} />
                <Fact name="Actividad" value={label(ACTIVITY_LABELS as Record<ActivityLevel, string>, p.activityLevel)} />
                <Fact
                  name="Sesión"
                  value={
                    p.sessionMinutes ? (
                      <>
                        <span className="num">{p.sessionMinutes}</span> min
                      </>
                    ) : (
                      "—"
                    )
                  }
                />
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
                <Fact
                  name="Días"
                  value={p.trainingDays.length ? p.trainingDays.map((d) => ["", "L", "M", "X", "J", "V", "S", "D"][d]).join(" ") : "—"}
                />
                <div className="col-span-2">
                  <Fact name="Lesiones" value={p.injuries || "Ninguna indicada"} />
                </div>
              </dl>
            </section>

            <section>
              <SectionHeader title="Rutina actual" />
              <div className="flex flex-col gap-3">
                {training.routine ? (
                  <div className="card p-0">
                    <p className="t-headline px-4 pt-4 pb-1">{training.routine.name}</p>
                    {[...training.routine.days]
                      .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
                      .map((d) => (
                        <div key={d.dayOfWeek} className="pt-2">
                          <p className="px-4 pt-2 pb-1">
                            <span className="t-eyebrow block">{d.dayName}</span>
                            <span className="t-headline block truncate text-[15px]">{d.title}</span>
                          </p>
                          <ul className="divide-y divide-hairline">
                            {d.exercises.map((e, i) => {
                              const media = training.routineMedia[e.exerciseId];
                              return (
                                <li key={`${e.exerciseId}-${i}`} className="flex min-h-14 items-center gap-3 px-4 py-2">
                                  <ExerciseThumb image={media?.thumbnail} cardio={media?.cardio} />
                                  <span className="min-w-0 flex-1 truncate text-body text-ink">{e.exerciseName}</span>
                                  {media?.cardio ? (
                                    <span className="t-meta shrink-0">Cardio</span>
                                  ) : (
                                    <span className="num shrink-0 font-semibold text-ink">
                                      {e.sets} × {e.repMin}–{e.repMax}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    <div className="h-2" aria-hidden="true" />
                  </div>
                ) : (
                  <p className="card t-meta">Sin rutina activa.</p>
                )}
                {editTarget && <EditRoutineButton base={base} target={editTarget} />}
              </div>
            </section>

            <section>
              <SectionHeader title="Entrenamientos recientes" />
              {training.workouts.length ? (
                <ul className="list-group">
                  {training.workouts.map((w) => (
                    <li key={w.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
                      <span className="t-headline min-w-0 truncate text-[15px]">{w.title}</span>
                      <span className="t-meta shrink-0">
                        {formatDayLabel(w.date, "short")} · <span className="num">{w.exercises}</span> ej.
                        {w.prs > 0 && (
                          <>
                            {" "}
                            <span className="chip-brand ml-1">
                              <span className="num">{w.prs}</span> PR
                            </span>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="card t-meta">Aún no ha registrado entrenamientos.</p>
              )}
            </section>

            {training.prs.length > 0 && (
              <section>
                <SectionHeader title="Mejores marcas" />
                <ul className="list-group">
                  {training.prs.map((pr) => (
                    <li key={pr.exerciseName} className="flex min-h-12 items-center gap-3 px-4 py-2.5">
                      <Trophy className="size-4 shrink-0 text-reward" strokeWidth={1.75} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-body text-ink">{pr.exerciseName}</span>
                      <span className="num font-bold text-ink">{formatDecimal(pr.weightKg)} kg</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <section>
          <SectionHeader title="Preparar rutina" />
          <div className="flex flex-col gap-3">
            <Link href={`${base}/rutina`} className="btn-primary btn-lg w-full">
              <Plus className="size-5" aria-hidden="true" /> Crear desde cero
            </Link>
            {templates.length ? (
              <ul className="list-group">
                {templates.map((t) => (
                  <li key={t.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-control bg-tint text-ink-2"
                      aria-hidden="true"
                    >
                      <ClipboardList className="size-5" strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="t-headline block truncate text-[15px]">{t.name}</span>
                      <span className="t-meta block truncate">
                        <span className="num">{t.days}</span> {t.days === 1 ? "día" : "días"} · {EXPERIENCE_LABELS[t.level]} ·{" "}
                        {GOAL_LABELS[t.goal]}
                        {!t.mine && t.ownerName && <> · de {t.ownerName}</>}
                      </span>
                    </span>
                    <Link href={`${base}/rutina?plantilla=${t.id}`} className="btn-secondary btn-sm shrink-0">
                      Asignar
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="t-meta px-1">
                Aún no tienes plantillas.{" "}
                <Link href="/entrenador/plantillas/nueva" className="text-ink underline underline-offset-2">
                  Crea una
                </Link>
                .
              </p>
            )}
          </div>
        </section>

        {view.sent.length > 0 && (
          <section>
            <SectionHeader title="Rutinas enviadas" />
            <ul className="list-group">
              {view.sent.map((r) => {
                const chip = STATUS_CHIP[r.status] ?? STATUS_CHIP.proposed!;
                return (
                  <li key={r.id} className="flex min-h-16 items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="t-headline block truncate text-[15px]">{r.name}</span>
                      <span className={`chip mt-1 ${chip.className}`}>{chip.label}</span>
                    </span>
                    {r.status === "proposed" && (
                      <Link href={`${base}/rutina?propuesta=${r.id}`} className="btn-icon hit-44 size-9" aria-label={`Editar ${r.name}`}>
                        <Pencil className="size-4" aria-hidden="true" />
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p className="t-meta text-center text-xs">
          Las consultas y cambios en esta ficha quedan registrados. El chat del coach nunca es visible.
        </p>
      </div>
    </main>
  );
}
