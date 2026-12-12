import { ArrowLeft, CalendarDays, ChevronRight, Dumbbell, Eye, Flame, Lock, Scale, Trophy } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AchievementIcon } from "@/components/game/AchievementBadge";
import { PlayerCard } from "@/components/game/PlayerCard";
import { Avatar } from "@/components/social/Avatar";
import { CopyRoutineButton } from "@/components/social/CopyRoutineButton";
import { FriendActions } from "@/components/social/FriendActions";
import { CreateChallengeButton } from "@/components/together/CreateChallengeButton";
import { InviteToTrainSheet } from "@/components/together/InviteToTrainSheet";
import { formatAchievementDate } from "@/domain/achievementLog";
import { addDays, formatShortDate } from "@/domain/dates";
import { INVITE_HORIZON_DAYS } from "@/domain/together";
import { appTimeZone, today } from "@/server/clock";
import { getFriendProfile, type FriendProfileView } from "@/server/social/profile";
import { getCommonDays } from "@/server/together/commonDays";
import { requireUser } from "@/server/users/currentUser";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Amigo" };

function PrivateCard({ title, icon }: { title: string; icon: React.ReactNode }) {
  return (
    <section>
      <h2 className="section-title">
        {icon} {title}
      </h2>
      <p className="card flex items-center gap-2 text-sm text-muted">
        <Lock className="size-4 shrink-0 text-faint" /> Privado
      </p>
    </section>
  );
}

export default async function FriendProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const user = await requireUser();
  const { username } = await params;
  const profile = await getFriendProfile(user.id, decodeURIComponent(username));
  if (!profile) notFound();
  const { person, relation, access } = profile;
  const displayName = person.name || `@${person.username}`;
  const isFriendView = relation === "friends" || relation === "self";
  // Train together is offered to friends even when their activity is private (then no common days are visible).
  const common = relation === "friends" ? await getCommonDays(user.id, person.username) : null;
  const date = today();

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <Link href="/amigos" className="btn-secondary px-2 py-2" aria-label="Volver a Amigos">
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="truncate text-2xl font-bold">{relation === "self" ? "Tu perfil público" : "Perfil"}</h1>
      </header>

      {relation === "self" && (
        <p className="card flex items-start gap-2 border-info/30 text-sm text-info-soft">
          <Eye className="mt-0.5 size-4 shrink-0" /> Así te ven tus amigos. Cambia lo que compartes en Perfil → Privacidad.
        </p>
      )}

      <section className="card flex flex-col items-center gap-3 text-center">
        <Avatar name={person.name} username={person.username} image={person.image} size="lg" />
        <div>
          <p className="text-xl font-bold">{displayName}</p>
          <p className="text-sm text-muted">@{person.username}</p>
          {profile.stats && <p className="mt-1 text-xs text-faint">En {brand.shortName} desde el {formatShortDate(profile.stats.memberSince)}</p>}
        </div>
        <FriendActions username={person.username} displayName={displayName} relation={relation} requestId={profile.requestId} />
        {relation === "request_received" && <p className="text-xs text-muted">Te ha enviado una solicitud de amistad.</p>}
      </section>

      {common && (
        <section className="card flex flex-col gap-2">
          <h2 className="section-title mb-0">Entrenar juntos</h2>
          <div className="flex gap-2">
            <InviteToTrainSheet
              username={person.username}
              displayName={displayName}
              common={common}
              today={date}
              maxDate={addDays(date, INVITE_HORIZON_DAYS)}
            />
            <CreateChallengeButton username={person.username} displayName={displayName} />
          </div>
          {common.reason === "no_shared_routine" && <p className="text-xs text-muted">Sin días en común visibles.</p>}
        </section>
      )}

      {!isFriendView && (
        <p className="card flex items-center gap-2 text-sm text-muted">
          <Lock className="size-4 shrink-0 text-faint" />
          {relation === "blocking"
            ? "Has bloqueado a esta persona."
            : "Solo sus amigos pueden ver su actividad, sus logros y su rutina."}
        </p>
      )}

      {isFriendView && access.privateActivity && (
        <p className="card flex items-center gap-2 text-sm text-muted">
          <Lock className="size-4 shrink-0 text-faint" /> Su actividad es privada.
        </p>
      )}

      {profile.stats && (
        <>
          <PlayerCard name={displayName} progress={profile.stats.level} />
          <p className={`chip self-start ${profile.stats.streak > 0 ? "bg-amber-400/15 text-amber-200" : "text-muted"}`}>
            <Flame className="size-3.5" /> Racha: {profile.stats.streak}
          </p>
        </>
      )}

      {isFriendView && !access.privateActivity && <Sections profile={profile} self={relation === "self"} />}
    </main>
  );
}

function Sections({ profile, self }: { profile: FriendProfileView; self: boolean }) {
  const { person, access } = profile;
  const timeZone = appTimeZone();
  return (
    <>
      {access.achievements && profile.achievements ? (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="section-title">
              <Trophy className="size-4 text-amber-300" /> Logros
            </h2>
            {profile.achievements.total > 0 && (
              <Link href={`/amigos/${person.username}/logros`} className="mb-2 flex items-center text-xs text-muted hover:text-ink">
                Ver todos ({profile.achievements.total}) <ChevronRight className="size-3" />
              </Link>
            )}
          </div>
          {profile.achievements.recent.length ? (
            <ul className="card flex flex-col gap-2">
              {profile.achievements.recent.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-sm">
                  <AchievementIcon code={a.code} className="size-4 shrink-0 text-amber-300" />
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <time dateTime={a.unlockedAt.toISOString()} className="shrink-0 text-xs text-faint">
                    {formatAchievementDate(a.unlockedAt, timeZone)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card text-sm text-muted">Todavía no hay logros.</p>
          )}
        </section>
      ) : (
        <PrivateCard title="Logros" icon={<Trophy className="size-4 text-amber-300" />} />
      )}

      {access.workouts && profile.workouts ? (
        <section>
          <h2 className="section-title">
            <Dumbbell className="size-4 text-accent" /> Entrenamientos recientes
          </h2>
          {profile.workouts.recent.length ? (
            <ul className="card flex flex-col divide-y divide-line py-1">
              {profile.workouts.recent.map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{w.title}</span>
                    <span className="block text-xs text-faint">
                      {formatShortDate(w.date)} · {w.exercises} {w.exercises === 1 ? "ejercicio" : "ejercicios"}
                    </span>
                  </span>
                  {w.prs > 0 && (
                    <span className="chip shrink-0 bg-amber-400/15 text-amber-200">
                      <Trophy className="size-3" /> {w.prs} {w.prs === 1 ? "récord" : "récords"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="card text-sm text-muted">Todavía no ha registrado entrenamientos.</p>
          )}
          {profile.workouts.topPrs.length > 0 && (
            <div className="card mt-3 flex flex-col gap-2">
              <p className="label">Mejores marcas</p>
              <ul className="flex flex-col gap-1.5 text-sm">
                {profile.workouts.topPrs.map((p) => (
                  <li key={p.exerciseName} className="flex justify-between gap-2">
                    <span className="truncate">{p.exerciseName}</span>
                    <span className="shrink-0 font-semibold text-accent-soft">{p.weightKg} kg</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <PrivateCard title="Entrenamientos recientes" icon={<Dumbbell className="size-4 text-accent" />} />
      )}

      {access.routine ? (
        <section>
          <h2 className="section-title">
            <CalendarDays className="size-4 text-accent" /> Rutina activa
          </h2>
          {profile.routine ? (
            <div className="card flex flex-col gap-3">
              <p className="font-medium">{profile.routine.name}</p>
              <ul className="flex flex-col gap-3">
                {profile.routine.days.map((d) => (
                  <li key={d.dayOfWeek}>
                    <p className="text-sm font-semibold text-ink">
                      {d.dayName} <span className="font-normal text-muted">· {d.title}</span>
                    </p>
                    <ul className="mt-1 flex flex-col gap-0.5 text-sm text-ink-2">
                      {d.exercises.map((e, i) => (
                        <li key={`${d.dayOfWeek}-${i}`} className="flex justify-between gap-2">
                          <span className="truncate">
                            {e.name}
                            {e.custom && <span className="ml-1 text-xs text-faint">(personalizado)</span>}
                          </span>
                          <span className="shrink-0 text-faint">
                            {e.sets} × {e.repMin === e.repMax ? e.repMin : `${e.repMin}-${e.repMax}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
              {!self && <CopyRoutineButton username={person.username} routineName={profile.routine.name} />}
            </div>
          ) : (
            <p className="card text-sm text-muted">No tiene una rutina activa.</p>
          )}
        </section>
      ) : (
        <PrivateCard title="Rutina" icon={<CalendarDays className="size-4 text-accent" />} />
      )}

      {profile.bodyWeight && <WeightTrend data={profile.bodyWeight} />}
    </>
  );
}

function WeightTrend({ data }: { data: NonNullable<FriendProfileView["bodyWeight"]> }) {
  const { points, changeKg } = data;
  const last = points.at(-1);
  const values = points.map((p) => p.weightKg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const line = points
    .map((p, i) => `${points.length === 1 ? 50 : (i / (points.length - 1)) * 100},${30 - ((p.weightKg - min) / span) * 26 - 2}`)
    .join(" ");
  return (
    <section>
      <h2 className="section-title">
        <Scale className="size-4 text-accent" /> Tendencia de peso
      </h2>
      <div className="card flex flex-col gap-2">
        {last ? (
          <>
            <p className="text-sm text-ink-2">
              Último: <span className="font-semibold">{last.weightKg} kg</span>
              {changeKg !== null && (
                <span className="text-muted">
                  {" "}
                  · {changeKg > 0 ? "+" : ""}
                  {changeKg} kg en 90 días
                </span>
              )}
            </p>
            {points.length > 1 && (
              <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-16 w-full" aria-hidden="true">
                <polyline points={line} fill="none" className="stroke-brand-strong" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
          </>
        ) : (
          <p className="text-sm text-muted">Sin pesajes en los últimos 90 días.</p>
        )}
      </div>
    </section>
  );
}
