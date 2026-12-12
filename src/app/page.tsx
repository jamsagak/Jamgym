import { CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Flame, MessageCircle, Scale, Sparkles, Trophy, Users } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { RecoveryCard } from "@/components/body/RecoveryCard";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { PhaseChip } from "@/components/cycle/PhaseChip";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { MissionList } from "@/components/game/MissionList";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { PlayerCard } from "@/components/game/PlayerCard";
import { FriendsTrainingTodayCard } from "@/components/social/FriendsTrainingToday";
import { MembershipCard } from "@/components/tnt/MembershipCard";
import { NotificationBell } from "@/components/social/NotificationBell";
import { RecommendationSummary } from "@/components/training/RecommendationCard";
import { StaleSessionBanner, StartTrainingButton } from "@/components/training/TrainingEntry";
import { addDays, DAY_NAMES_ES, isoDayOfWeek } from "@/domain/dates";
import { getProfile } from "@/server/athlete/service";
import { getRecoveryHint } from "@/server/body/metrics";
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
import { isCoachEnabled } from "@/ai/coach";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ rutina?: string }> }) {
  const user = await requireUser();
  const coachOn = isCoachEnabled() && coachEntitled(user);
  // Right after sign-in: if the email matched a TNT member, ask "¿Eres tú?" first (once per device).
  const dismissed = (await cookies()).get(LINK_PROMPT_COOKIE)?.value === "dismissed";
  if (await shouldPromptLink(user, dismissed)) redirect("/vincular");
  const profile = await getProfile(user.id);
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
  ]);
  const phase = cycle?.current ?? null;
  const tomorrowSession = upcomingTogether.find((s) => s.date === addDays(date, 1));

  // Rest day with an active routine: point to the next training day (wrapping to next week).
  const todayDow = isoDayOfWeek(date);
  const routineDays = [...(routine?.days ?? [])].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const nextDay = plan ? null : (routineDays.find((d) => d.dayOfWeek > todayDow) ?? routineDays[0] ?? null);

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-end justify-between gap-3">
        <div>
          <BrandLogo variant="compact" width={64} className="mb-3" />
          <p className="font-mono text-xs text-faint uppercase">
            {DAY_NAMES_ES[isoDayOfWeek(date)]} · {date}
          </p>
          <h1 className="text-2xl font-bold">Hoy</h1>
        </div>
        <div className="mb-1 flex items-center gap-2">
          {routine && (
            <p
              className={`chip ${streak > 0 ? "bg-amber-400/15 text-amber-200" : "text-muted"}`}
              title="Días de entrenamiento seguidos según tu rutina"
            >
              <Flame className="size-3.5" /> Racha: {streak}
            </p>
          )}
          <NotificationBell unread={unread} />
        </div>
      </header>

      <StaleSessionBanner date={date} />

      <MembershipCard view={membership} today={date} />

      {trainer && (
        <Link href="/entrenador" className="card flex items-center gap-3 py-3 hover:border-line-strong">
          <Users className="size-5 text-accent" aria-hidden="true" />
          <span className="flex-1 text-sm">
            <span className="font-medium">Socios</span>
            <span className="text-muted"> · fichas, rutinas y plantillas</span>
          </span>
          <ChevronRight className="size-4 text-faint" aria-hidden="true" />
        </Link>
      )}

      {proposals.length > 0 && (
        <Link href="/rutina#propuestas" className="card flex items-center gap-3 border-brand-strong/40 py-3 hover:border-brand-strong">
          <ClipboardList className="size-5 text-accent" aria-hidden="true" />
          <span className="flex-1 text-sm">
            <span className="font-medium">
              Tu entrenador{proposals[0]!.trainerName ? ` ${proposals[0]!.trainerName}` : ""} te preparó una rutina
            </span>
            <span className="block text-muted">Revísala y acéptala o recházala</span>
          </span>
          <ChevronRight className="size-4 text-faint" aria-hidden="true" />
        </Link>
      )}

      <PlayerCard name={profile.name || user.name || ""} progress={player} />

      {recovery && <RecoveryCard hint={recovery} link />}

      {rutina === "nueva" && routine && (
        <section className="card flex flex-col gap-2 border-brand-strong/40">
          <h2 className="section-title mb-0">
            <Sparkles className="size-4 text-accent" /> ¡Tu rutina está lista!
          </h2>
          <p className="text-sm text-ink-2">{routine.name}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {routine.days.map((d) => (
              <li key={d.dayOfWeek} className="flex justify-between gap-2">
                <span className="font-medium">{d.dayName}</span>
                <span className="text-right text-muted">
                  {d.title} · {d.exercises.length} ejercicios
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="flex items-center justify-between">
          <h2 className="section-title">
            <CalendarDays className="size-4 text-accent" /> Entrenamiento de hoy
          </h2>
          {routine && (
            <Link href="/rutina" className="mb-2 flex items-center text-xs text-muted hover:text-ink">
              Ver semana <ChevronRight className="size-3.5" />
            </Link>
          )}
        </div>
        {plan ? (
          <div className="card flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <p className="text-sm text-muted">
                {plan.routineName} · <span className="text-ink">{plan.title}</span>
              </p>
              <PhaseChip phase={plan.phase} />
            </div>
            {plan.phase.phase === "deload" && <p className="text-xs text-phase-deload">{plan.phase.explanation}</p>}
            <div className="mt-2">
              <StartTrainingButton date={date} dayOfWeek={todayDow} />
            </div>
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {plan.items.map((item) => (
                <li key={item.exerciseId} className="flex items-center gap-3 py-3">
                  <Link href={`/ejercicios/${item.exerciseId}`} className="shrink-0" aria-hidden="true" tabIndex={-1}>
                    <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 leading-snug font-medium">
                      {item.doneToday && <CheckCircle2 className="size-4 text-success" />}
                      {item.exerciseName}
                    </p>
                    <p className="text-sm text-accent-soft">
                      <RecommendationSummary rec={item.recommendation} />
                    </p>
                    <p className="text-xs text-faint">{item.recommendation.recommendation.reason}</p>
                  </div>
                  <Link href={`/ejercicios/${item.exerciseId}#registrar`} className="btn-secondary px-3 py-2 text-sm">
                    Registrar
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : nextDay ? (
          <div className="card flex flex-col gap-3">
            {phase && <PhaseChip phase={phase} className="self-start" />}
            <StartTrainingButton date={date} dayOfWeek={null} compact />
            <p className="text-sm text-ink-2">
              Hoy toca descanso: tus músculos crecen mientras te recuperas. Próximo entrenamiento:{" "}
              <span className="font-semibold text-ink">
                {nextDay.dayName} · {nextDay.title}
              </span>
              . Si te apetece, una caminata suave suma para tu cardio.
            </p>
            {coachOn && (
              <Link href="/coach" className="btn-secondary">
                <MessageCircle className="size-4" /> Hablar con el coach
              </Link>
            )}
          </div>
        ) : (
          <div className="card flex flex-col gap-3">
            <p className="text-sm text-ink-2">
              {coachOn
                ? "No tienes rutina para hoy. Pídele al coach que te arme una o registra un ejercicio suelto."
                : "No tienes rutina para hoy. Responde el cuestionario para armarla o registra un ejercicio suelto."}
            </p>
            <div className="flex gap-2">
              {coachOn ? (
                <Link href="/coach" className="btn-primary flex-1">
                  <MessageCircle className="size-4" /> Hablar con el coach
                </Link>
              ) : (
                <Link href="/onboarding" className="btn-primary flex-1">
                  <ClipboardList className="size-4" /> Cuestionario
                </Link>
              )}
              <Link href="/ejercicios" className="btn-secondary flex-1">
                Ejercicios
              </Link>
            </div>
          </div>
        )}
      </section>

      <FriendsTrainingTodayCard
        friends={friendsToday}
        tomorrow={tomorrowSession ? { name: tomorrowSession.person.name || `@${tomorrowSession.person.username}`, time: tomorrowSession.time } : null}
      />

      <MissionList missions={weekly.missions} />

      <Link href="/cuerpo" className="card flex items-center gap-3 py-3 hover:border-line-strong">
        <Scale className="size-5 text-accent" aria-hidden="true" />
        <span className="flex-1 text-sm">
          <span className="font-medium">Cuerpo</span>
          <span className="text-muted"> · peso, pasos y sueño</span>
        </span>
        <ChevronRight className="size-4 text-faint" aria-hidden="true" />
      </Link>

      <section>
        <div className="flex items-center justify-between">
          <h2 className="section-title">
            <Trophy className="size-4 text-amber-300" /> Últimos logros
          </h2>
          <Link href="/logros" className="flex items-center text-xs text-muted hover:text-ink">
            Ver todos <ChevronRight className="size-3" />
          </Link>
        </div>
        {achievements.length ? (
          <div className="flex flex-col gap-2">
            {achievements.map((a) => (
              <AchievementBadge key={a.id} code={a.code} title={a.title} xp={a.xp} />
            ))}
          </div>
        ) : (
          <p className="card text-sm text-muted">Registra tu primer entrenamiento para desbloquear logros.</p>
        )}
      </section>
    </main>
  );
}
