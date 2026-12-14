import { Eye, Lock, Trophy } from "lucide-react";
import { notFound } from "next/navigation";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { PlayerCard, type HeroStat } from "@/components/game/PlayerCard";
import { CopyRoutineButton } from "@/components/social/CopyRoutineButton";
import { FriendActions } from "@/components/social/FriendActions";
import { CreateChallengeButton } from "@/components/together/CreateChallengeButton";
import { InviteToTrainSheet } from "@/components/together/InviteToTrainSheet";
import { IconTile } from "@/components/ui/IconTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { formatAchievementDate } from "@/domain/achievementLog";
import { addDays, formatDayLabel, formatShortDate } from "@/domain/dates";
import { INVITE_HORIZON_DAYS } from "@/domain/together";
import { appTimeZone, today } from "@/server/clock";
import { getFriendProfile, type FriendProfileView } from "@/server/social/profile";
import { getCommonDays } from "@/server/together/commonDays";
import { requireUser } from "@/server/users/currentUser";
import { brand } from "@/brand";
import { formatDecimal } from "@/lib/formatNumber";
import { streakUnit } from "@/domain/streak";

export const dynamic = "force-dynamic";
export const metadata = { title: "Amigo" };

/** "12,5" for display (data keeps the dot). */
const kg = formatDecimal;

/** A quiet locked/notice line with a neutral icon tile. */
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="card-quiet t-meta flex items-center gap-3 text-ink-2">
      <IconTile icon={Lock} />
      {children}
    </p>
  );
}

function PrivateCard({ title }: { title: string }) {
  return (
    <section>
      <SectionHeader title={title} />
      <Notice>Privado</Notice>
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

  const stats: HeroStat[] = [];
  if (profile.stats) {
    stats.push({ label: "Racha", value: profile.stats.streak, unit: streakUnit(profile.stats.streak) });
  }
  if (profile.achievements) stats.push({ label: "Logros", value: profile.achievements.total });

  return (
    <main className="flex flex-col gap-8">
      <PageHeader
        title={relation === "self" ? "Tu perfil público" : "Perfil"}
        back={{ fallback: "/amigos" }}
        action={
          relation === "friends" ? (
            <FriendActions username={person.username} displayName={displayName} relation={relation} requestId={profile.requestId} />
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3">
        {relation === "self" && (
          <p className="t-meta flex items-start gap-2 rounded-card border border-info/30 bg-info/10 p-3 text-info-soft">
            <Eye className="mt-px size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> Así te ven tus amigos. Cambia lo que compartes en Perfil →
            Privacidad.
          </p>
        )}

        <PlayerCard
          name={displayName}
          progress={profile.stats?.level ?? null}
          person={person}
          meta={profile.stats ? `En ${brand.shortName} desde el ${formatShortDate(profile.stats.memberSince)}` : undefined}
          stats={stats}
        >
          {relation !== "self" && relation !== "friends" && relation !== "blocked_by" ? (
            <div className="flex flex-col gap-2">
              <FriendActions username={person.username} displayName={displayName} relation={relation} requestId={profile.requestId} />
              {relation === "request_received" && <p className="t-meta">Te ha enviado una solicitud de amistad.</p>}
            </div>
          ) : null}
        </PlayerCard>
      </div>

      {common && (
        <section>
          <SectionHeader title="Entrenar juntos" />
          <div className="card flex flex-col gap-3">
            {/* Stacked so "Invitar a entrenar" never wraps to two lines at 375px. */}
            <div className="flex flex-col gap-2">
              <InviteToTrainSheet
                username={person.username}
                displayName={displayName}
                common={common}
                today={date}
                maxDate={addDays(date, INVITE_HORIZON_DAYS)}
                className="btn-primary w-full"
              />
              <CreateChallengeButton username={person.username} displayName={displayName} className="btn-secondary h-12 w-full" />
            </div>
            {common.reason === "no_shared_routine" && <p className="t-meta">Sin días en común visibles.</p>}
          </div>
        </section>
      )}

      {!isFriendView && (
        <Notice>
          {relation === "blocking" ? "Has bloqueado a esta persona." : "Solo sus amigos pueden ver su actividad, sus logros y su rutina."}
        </Notice>
      )}

      {isFriendView && access.privateActivity && <Notice>Su actividad es privada.</Notice>}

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
          <SectionHeader
            title="Logros"
            action={profile.achievements.total > 0 ? { href: `/amigos/${person.username}/logros`, label: `Ver todos (${profile.achievements.total})` } : undefined}
          />
          {profile.achievements.recent.length ? (
            <ul className="flex flex-col gap-2">
              {profile.achievements.recent.map((a) => (
                <li key={a.id}>
                  <AchievementBadge
                    code={a.code}
                    title={a.title}
                    xp={a.xp}
                    meta={<time dateTime={a.unlockedAt.toISOString()}>{formatAchievementDate(a.unlockedAt, timeZone)}</time>}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="card-quiet t-meta">Todavía no hay logros.</p>
          )}
        </section>
      ) : (
        <PrivateCard title="Logros" />
      )}

      {access.workouts && profile.workouts ? (
        <section>
          <SectionHeader title="Entrenamientos recientes" />
          {profile.workouts.recent.length ? (
            <ul className="list-group">
              {profile.workouts.recent.map((w) => (
                <li key={w.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="t-headline block truncate text-[15px]">{w.title}</span>
                    <span className="t-meta block">
                      <span className="num">{formatDayLabel(w.date, "short")}</span> · <span className="num">{w.exercises}</span>{" "}
                      {w.exercises === 1 ? "ejercicio" : "ejercicios"}
                    </span>
                  </span>
                  {w.prs > 0 && (
                    <span className="chip-reward shrink-0">
                      <Trophy className="size-3" aria-hidden="true" /> <span className="num">{w.prs}</span> {w.prs === 1 ? "récord" : "récords"}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="card-quiet t-meta">Todavía no ha registrado entrenamientos.</p>
          )}
          {profile.workouts.topPrs.length > 0 && (
            <div className="mt-3">
              <p className="t-eyebrow mb-2">Mejores marcas</p>
              <ul className="list-group">
                {profile.workouts.topPrs.map((p) => (
                  <li key={p.exerciseName} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5">
                    <span className="t-body truncate text-ink">{p.exerciseName}</span>
                    <span className="flex shrink-0 items-baseline gap-1">
                      <span className="num-display text-lg leading-none text-ink">{kg(p.weightKg)}</span>
                      <span className="t-meta">kg</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <PrivateCard title="Entrenamientos recientes" />
      )}

      {access.routine ? (
        <section>
          <SectionHeader title="Rutina activa" />
          {profile.routine ? (
            <div className="card flex flex-col gap-4">
              <p className="t-headline">{profile.routine.name}</p>
              <ul className="flex flex-col gap-4">
                {profile.routine.days.map((d) => (
                  <li key={d.dayOfWeek} className="flex flex-col gap-1.5">
                    <p className="flex items-baseline gap-1.5">
                      <span className="t-eyebrow">{d.dayName}</span>
                      <span className="t-meta truncate">· {d.title}</span>
                    </p>
                    <ul className="flex flex-col divide-y divide-hairline rounded-control bg-tint">
                      {d.exercises.map((e, i) => (
                        <li key={`${d.dayOfWeek}-${i}`} className="flex items-center justify-between gap-2 px-3 py-2 text-meta">
                          <span className="truncate text-ink">
                            {e.name}
                            {e.custom && <span className="ml-1 text-muted">(personalizado)</span>}
                          </span>
                          <span className="num shrink-0 text-ink-2">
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
            <p className="card-quiet t-meta">No tiene una rutina activa.</p>
          )}
        </section>
      ) : (
        <PrivateCard title="Rutina" />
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
      <SectionHeader title="Tendencia de peso" />
      <div className="card flex flex-col gap-3">
        {last ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <p className="flex items-baseline gap-1">
                <span className="t-eyebrow mr-1">Último</span>
                <span className="num-display text-[28px] leading-none text-ink">{kg(last.weightKg)}</span>
                <span className="t-meta">kg</span>
              </p>
              {changeKg !== null && (
                <span className="chip num">
                  {changeKg > 0 ? "+" : ""}
                  {kg(changeKg)} kg · 90 días
                </span>
              )}
            </div>
            {points.length > 1 && (
              <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-16 w-full" aria-hidden="true">
                <polyline points={line} fill="none" className="stroke-brand-strong" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
          </>
        ) : (
          <p className="t-meta">Sin pesajes en los últimos 90 días.</p>
        )}
      </div>
    </section>
  );
}
