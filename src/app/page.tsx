import { ChevronRight, ClipboardList, MessageCircle, QrCode, Trophy, Users, Weight } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { RecoveryCard } from "@/components/body/RecoveryCard";
import { PhaseChip } from "@/components/cycle/PhaseChip";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { AttendanceStrip } from "@/components/game/AttendanceCard";
import { MissionList } from "@/components/game/MissionList";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { ExerciseRow } from "@/components/routine/ExerciseRow";
import { PlayerCard } from "@/components/game/PlayerCard";
import { PushOptInCard } from "@/components/push/PushOptInCard";
import { TabTopBar } from "@/components/nav/TabTopBar";
import { FriendsTrainingTodayCard } from "@/components/social/FriendsTrainingToday";
import { MembershipCard } from "@/components/tnt/MembershipCard";
import { StaleSessionBanner, StartTrainingButton } from "@/components/training/TrainingEntry";
import { WrappedBanner } from "@/components/wrapped/WrappedBanner";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRow } from "@/components/ui/ListRow";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { addDays, formatDayLabel, isoDayOfWeek } from "@/domain/dates";
import { getProfile } from "@/server/athlete/service";
import { getAttendance, syncVisitsInBackground } from "@/server/attendance/service";
import { getRecoveryHint } from "@/server/body/metrics";
import { pushPublicKey } from "@/server/push/config";
import { today } from "@/server/clock";
import { getPlayerLevel, getTrainingStreak, getWeeklyMissions, listAchievements } from "@/server/gamification/service";
import { getActiveRoutine, getCycleStatus, getTodayPlan } from "@/server/routines/service";
import { getFriendsTrainingToday } from "@/server/social/activity";
import { countUnreadNotifications } from "@/server/social/notifications";
import { LINK_PROMPT_COOKIE, shouldPromptLink } from "@/server/tnt/linkPrompt";
import { getMembership } from "@/server/tnt/membership";
import { listRoutineProposals } from "@/server/trainer/assignments";
import { getUpcomingTogether } from "@/server/together/invites";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { getWrappedBanner } from "@/server/wrapped/service";
import { isCoachEnabled } from "@/ai/coach";

export const dynamic = "force-dynamic";

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Thumbnails shown in the hero stack before the "+N" bubble. */
const HERO_THUMBS = 4;

export default async function HomePage({ searchParams }: { searchParams: Promise<{ rutina?: string }> }) {
  const user = await requireUser();
  const coachOn = isCoachEnabled() && coachEntitled(user);
  // Right after sign-in: if the email matched a TNT member, ask "¿Eres tú?" first (once per device).
  const dismissed = (await cookies()).get(LINK_PROMPT_COOKIE)?.value === "dismissed";
  const [promptLink, profile] = await Promise.all([shouldPromptLink(user, dismissed), getProfile(user.id)]);
  if (promptLink) redirect("/vincular");
  // First run: the questionnaire comes before everything else (other pages stay reachable).
  if (!profile.onboardingCompletedAt) redirect("/onboarding");

  const date = today();
  const [
    { rutina },
    player,
    weekly,
    plan,
    achievements,
    routine,
    streak,
    cycle,
    recovery,
    unread,
    friendsToday,
    membership,
    proposals,
    trainer,
    upcomingTogether,
    attendance,
    wrapped,
  ] = await Promise.all([
    searchParams,
    getPlayerLevel(user.id),
    getWeeklyMissions(user.id, date),
    getTodayPlan(user.id, date),
    listAchievements(user.id, 4),
    getActiveRoutine(user.id),
    getTrainingStreak(user.id, date),
    getCycleStatus(user.id, date),
    getRecoveryHint(user.id, date),
    countUnreadNotifications(user.id),
    getFriendsTrainingToday(user.id, date),
    getMembership(user.id, { schedule: (task) => after(task) }),
    listRoutineProposals(user.id),
    getTrainerContext(user),
    getUpcomingTogether(user.id),
    getAttendance(user.id, date),
    getWrappedBanner(user.id, date),
  ]);
  // Gym visits from TNT, after the response: the page shows what is stored and never waits.
  if (attendance) after(() => syncVisitsInBackground(user.id));
  const phase = cycle?.current ?? null;
  const pushKey = pushPublicKey();
  const tomorrowSession = upcomingTogether.find((s) => s.date === addDays(date, 1));

  // Rest day with an active routine: point to the next training day (wrapping to next week).
  const todayDow = isoDayOfWeek(date);
  const routineDays = [...(routine?.days ?? [])].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const nextDay = plan ? null : (routineDays.find((d) => d.dayOfWeek > todayDow) ?? routineDays[0] ?? null);

  return (
    <main>
      <TabTopBar profileName={profile.name} unread={unread} />
      <header className="mb-8 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="t-eyebrow mb-1">{capitalize(formatDayLabel(date, "header"))}</p>
          <h1 className="t-display">Hoy</h1>
        </div>
        {/* Same rule as the QR button in MembershipCard: only a linked member with a membership. */}
        {(membership.state === "ok" || membership.state === "unavailable") && (
          <Link href="/acceso" aria-label="QR de acceso" className="btn-secondary size-12 shrink-0 p-0">
            <QrCode className="size-6" aria-hidden="true" />
          </Link>
        )}
      </header>

      <div className="flex flex-col gap-8">
        <PlayerCard name={profile.name || user.name || ""} progress={player} variant="strip" streak={routine ? streak : undefined} />

        {attendance && <AttendanceStrip attendance={attendance} />}

        {/* December–January: the year's Wrapped, once there is something to recap. */}
        {wrapped && <WrappedBanner year={wrapped.year} />}

        <StaleSessionBanner date={date} />

        {proposals.length > 0 && (
          <div className="list-group">
            <ListRow
              href="/rutina#propuestas"
              icon={ClipboardList}
              title={`Tu entrenador${proposals[0]!.trainerName ? ` ${proposals[0]!.trainerName}` : ""} ${proposals[0]!.adjusted ? "ajustó tu rutina" : "te preparó una rutina"}`}
              subtitle="Revísala y acéptala o recházala"
              chevron
            />
          </div>
        )}

        {rutina === "nueva" && routine && (
          <section className="card flex flex-col gap-3">
            <div>
              <p className="t-eyebrow">¡Tu rutina está lista!</p>
              <p className="t-headline mt-1">{routine.name}</p>
            </div>
            <ul className="flex flex-col divide-y divide-hairline">
              {routine.days.map((d) => (
                <li key={d.dayOfWeek} className="flex justify-between gap-3 py-2 text-body">
                  <span className="font-medium text-ink">{d.dayName}</span>
                  <span className="t-meta text-right">
                    {d.title} · <span className="num">{d.exercises.length}</span> ejercicios
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-col gap-3">
          {plan ? (
            <section className="card-hero" aria-labelledby="hoy-sesion">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="t-eyebrow">Entrenamiento de hoy</p>
                <PhaseChip phase={plan.phase} />
              </div>
              <h2 id="hoy-sesion" className="t-title mt-2">
                {plan.title}
              </h2>
              <p className="t-meta mt-1 text-ink-2">
                {plan.routineName} · <span className="num">{plan.items.length}</span> {plan.items.length === 1 ? "ejercicio" : "ejercicios"}
              </p>
              {plan.phase.phase === "deload" && <p className="t-meta mt-1 text-phase-deload">{plan.phase.explanation}</p>}
              {plan.items.length > 0 && (
                <div className="mt-4 flex -space-x-3" aria-hidden="true">
                  {plan.items.slice(0, HERO_THUMBS).map((item) => (
                    <span key={item.exerciseId} className="block rounded-control ring-2 ring-canvas">
                      <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} />
                    </span>
                  ))}
                  {plan.items.length > HERO_THUMBS && (
                    <span className="num t-meta grid size-12 place-items-center rounded-control bg-overlay text-ink-2 ring-2 ring-canvas">
                      +{plan.items.length - HERO_THUMBS}
                    </span>
                  )}
                </div>
              )}
              <div className="mt-5">
                <StartTrainingButton date={date} dayOfWeek={todayDow} />
              </div>
            </section>
          ) : nextDay ? (
            <section className="card-hero" aria-labelledby="hoy-sesion">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="t-eyebrow">Descanso</p>
                {phase && <PhaseChip phase={phase} />}
              </div>
              <h2 id="hoy-sesion" className="t-title mt-2">
                Día de descanso
              </h2>
              <p className="t-body mt-1">Tus músculos crecen mientras te recuperas.</p>
              <Link
                href={`/rutina#dia-${nextDay.dayOfWeek}`}
                className="mt-4 flex min-h-14 items-center gap-3 rounded-control bg-tint px-4 py-2.5 transition duration-(--dur-fast) hover:bg-raised/70 active:scale-[0.99] motion-reduce:active:scale-100"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-eyebrow">Próximo</span>
                  <span className="t-headline truncate text-[15px]">
                    {nextDay.dayName} · {nextDay.title}
                  </span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />
              </Link>
              <p className="t-meta mt-3">Si quieres, una caminata suave suma para tu cardio.</p>
              <div className="mt-4 empty:hidden">
                <StartTrainingButton date={date} dayOfWeek={null} compact />
              </div>
              {coachOn && (
                <Link href="/coach" className="btn-ghost mt-2 w-full">
                  <MessageCircle className="size-4" aria-hidden="true" /> Hablar con el coach
                </Link>
              )}
            </section>
          ) : (
            <section className="card-hero flex flex-col gap-4">
              <div>
                <p className="t-eyebrow">Entrenamiento de hoy</p>
                <p className="t-body mt-2">
                  {coachOn
                    ? "No tienes rutina para hoy. Pídele al coach que te arme una o registra un ejercicio suelto."
                    : "No tienes rutina para hoy. Responde el cuestionario para armarla o registra un ejercicio suelto."}
                </p>
              </div>
              <div className="flex gap-2">
                {coachOn ? (
                  <Link href="/coach" className="btn-primary flex-1 px-4">
                    <MessageCircle className="size-4" aria-hidden="true" /> Hablar con el coach
                  </Link>
                ) : (
                  <Link href="/onboarding?from=/" className="btn-primary flex-1 px-4">
                    <ClipboardList className="size-4" aria-hidden="true" /> Cuestionario
                  </Link>
                )}
                <Link href="/ejercicios" className="btn-secondary h-12 flex-1">
                  Ejercicios
                </Link>
              </div>
            </section>
          )}

        </div>

        {/* Phone reminders: only when Web Push is configured (the card decides if this device needs it). */}
        {pushKey && <PushOptInCard publicKey={pushKey} />}

        <MembershipCard view={membership} today={date} />

        {recovery && <RecoveryCard hint={recovery} link />}

        {plan && plan.items.length > 0 && (
          <section>
            <SectionHeader title="Ejercicios" action={{ href: "/rutina", label: "Ver semana" }} />
            <div className="list-group">
              {plan.items.map((item) => (
                <ExerciseRow
                  key={item.exerciseId}
                  item={item}
                  href={`/ejercicios/${item.exerciseId}`}
                  reason
                  trailing={
                    <Link
                      href={`/ejercicios/${item.exerciseId}#registrar`}
                      className="btn-ghost btn-sm shrink-0"
                      aria-label={`Registrar ${item.exerciseName}`}
                    >
                      Registrar
                    </Link>
                  }
                />
              ))}
            </div>
          </section>
        )}

        <FriendsTrainingTodayCard
          friends={friendsToday}
          tomorrow={tomorrowSession ? { name: tomorrowSession.person.name || `@${tomorrowSession.person.username}`, time: tomorrowSession.time } : null}
        />

        <MissionList missions={weekly.missions} />

        <section>
          <SectionHeader title="Últimos logros" action={{ href: "/logros", label: "Ver todos" }} />
          {achievements.length ? (
            <ul className="relative fade-x no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {achievements.map((a) => (
                <li key={a.id} className="flex">
                  <AchievementBadge code={a.code} title={a.title} xp={a.xp} variant="tile" />
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <EmptyState compact icon={Trophy} title="Aún sin logros" body="Registra tu primer entrenamiento para desbloquear logros." />
            </div>
          )}
        </section>

        <div className="list-group">
          {trainer && <ListRow href="/entrenador" icon={Users} title="Socios" subtitle="Fichas, rutinas y plantillas" chevron />}
          <ListRow href="/cuerpo" icon={Weight} title="Cuerpo" subtitle="Peso, pasos y sueño" chevron />
        </div>
      </div>
    </main>
  );
}
