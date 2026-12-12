import { Award, ChevronRight, ClipboardList, Scale, Smartphone, Swords } from "lucide-react";
import Link from "next/link";
import { coachModelConfig } from "@/ai/models";
import { CoachCostPanel } from "@/components/admin/CoachCostPanel";
import { InvitesPanel } from "@/components/admin/InvitesPanel";
import { AchievementIcon } from "@/components/game/AchievementBadge";
import { PlayerCard } from "@/components/game/PlayerCard";
import { GoogleHealthCard } from "@/components/health/GoogleHealthCard";
import { ProgressBar } from "@/components/game/ProgressBar";
import { AccountCard } from "@/components/profile/AccountCard";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { FriendsCard } from "@/components/social/FriendsCard";
import { NotificationBell } from "@/components/social/NotificationBell";
import { IdentityForm, PrivacyForm } from "@/components/social/SocialSettings";
import { formatAchievementDate } from "@/domain/achievementLog";
import { goalsOf } from "@/domain/goals";
import type { EquipmentItem, FocusArea, Motivation } from "@/domain/types";
import { coachDailyLimit, isAuthEnabled, isDevLoginEnabled } from "@/lib/auth";
import { getProfile } from "@/server/athlete/service";
import { getCoachCostReport } from "@/server/coach/usageEvents";
import { appTimeZone } from "@/server/clock";
import { getAchievementTotals, getPlayerLevel, getSkills, listAchievements } from "@/server/gamification/service";
import { getHealthConnection } from "@/server/health/connection";
import { getFriendCounts } from "@/server/social/friends";
import { countUnreadNotifications } from "@/server/social/notifications";
import { getPrivacySettings } from "@/server/social/privacy";
import { getAccountIdentity } from "@/server/social/usernames";
import { requireUser } from "@/server/users/currentUser";
import { listInvites } from "@/server/users/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perfil · Jamgym" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ health?: string }> }) {
  const user = await requireUser();
  const [
    { health: healthFlash },
    profile,
    player,
    skills,
    recentAchievements,
    achievementTotals,
    invites,
    health,
    coachCost,
    friendCounts,
    unread,
    identity,
    privacy,
  ] = await Promise.all([
    searchParams,
    getProfile(user.id),
    getPlayerLevel(user.id),
    getSkills(user.id),
    listAchievements(user.id, 3),
    getAchievementTotals(user.id),
    user.isAdmin ? listInvites(user) : Promise.resolve([]),
    getHealthConnection(user.id),
    user.isAdmin ? getCoachCostReport(user) : Promise.resolve(null),
    getFriendCounts(user.id),
    countUnreadNotifications(user.id),
    getAccountIdentity(user.id),
    getPrivacySettings(user.id),
  ]);
  const timeZone = appTimeZone();

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Perfil</h1>
        <NotificationBell unread={unread} />
      </header>

      <AccountCard
        name={user.name || profile.name || null}
        email={user.email}
        image={user.image}
        isAdmin={user.isAdmin}
        canSignOut={isAuthEnabled() || isDevLoginEnabled()}
      />

      <PlayerCard name={profile.name || user.name || ""} progress={player} />

      <FriendsCard friends={friendCounts.friends} pendingReceived={friendCounts.pendingReceived} />

      <Link href="/cuerpo" className="card flex items-center gap-3 hover:border-zinc-700">
        <Scale className="size-5 text-lime-300" />
        <span className="flex-1">
          <span className="block font-medium">Cuerpo</span>
          <span className="block text-sm text-zinc-400">
            Peso{profile.bodyweightKg ? ` · ${profile.bodyweightKg} kg` : ""}, pasos, sueño y pulso en reposo
          </span>
        </span>
        <ChevronRight className="size-4 text-zinc-500" />
      </Link>

      <section className="card flex flex-col gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          <Smartphone className="size-5 text-lime-300" /> App en tu teléfono
        </h2>
        <InstallAppButton />
      </section>

      <GoogleHealthCard
        available={health.available}
        state={health.state}
        lastSyncAt={health.lastSyncAt}
        summary={health.summary}
        lastError={health.lastError}
        missingScopes={health.missingScopes.length}
        flash={healthFlash ?? null}
      />

      <section>
        <h2 className="section-title">
          <Swords className="size-4 text-lime-300" /> Habilidades
        </h2>
        <ul className="card flex flex-col gap-3">
          {skills.map((s) => (
            <li key={s.muscleGroup}>
              <div className="flex justify-between text-sm">
                <span className="font-medium">{s.label}</span>
                <span className="text-zinc-400">
                  Nv. {s.level} · {s.xp} XP
                </span>
              </div>
              <ProgressBar ratio={s.ratio} className="mt-1 h-1.5" color={s.xp > 0 ? "bg-lime-400" : "bg-zinc-700"} />
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="section-title">
          <Award className="size-4 text-amber-300" /> Logros
        </h2>
        <Link href="/logros" className="card flex flex-col gap-3 hover:border-zinc-700">
          <span className="flex items-center justify-between text-sm">
            <span>
              <span className="font-semibold">{achievementTotals.count}</span>{" "}
              <span className="text-zinc-400">
                {achievementTotals.count === 1 ? "logro" : "logros"}
                {achievementTotals.count > 0 && <> · +{achievementTotals.xp} XP</>}
              </span>
            </span>
            <span className="flex items-center text-xs text-zinc-400">
              Ver todos <ChevronRight className="size-3" />
            </span>
          </span>
          {recentAchievements.length ? (
            <ul className="flex flex-col gap-2">
              {recentAchievements.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-sm">
                  <AchievementIcon code={a.code} className="size-4 shrink-0 text-amber-300" />
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <time dateTime={a.unlockedAt.toISOString()} className="shrink-0 text-xs text-zinc-500">
                    {formatAchievementDate(a.unlockedAt, timeZone)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-sm text-zinc-400">Todavía no hay logros. ¡A entrenar!</span>
          )}
        </Link>
      </section>

      <IdentityForm username={identity.username} displayName={identity.displayName} usernameWaitDays={identity.usernameWaitDays} />

      <PrivacyForm settings={privacy} username={identity.username} />

      <ProfileForm
        profile={{
          name: profile.name,
          goals: goalsOf(profile),
          experience: profile.experience,
          bodyweightKg: profile.bodyweightKg,
          daysPerWeek: profile.daysPerWeek,
          coachNotes: profile.coachNotes,
          birthYear: profile.birthYear,
          sex: profile.sex,
          heightCm: profile.heightCm,
          bodyFatPct: profile.bodyFatPct,
          activityLevel: profile.activityLevel,
          trainingDays: profile.trainingDays,
          sessionMinutes: profile.sessionMinutes,
          equipmentAccess: profile.equipmentAccess,
          equipment: profile.equipment as EquipmentItem[] | null,
          motivations: profile.motivations as Motivation[] | null,
          focusAreas: profile.focusAreas as FocusArea[] | null,
          targetWeightKg: profile.targetWeightKg,
          injuries: profile.injuries,
        }}
      />

      {user.isAdmin && (
        <InvitesPanel
          coachDailyLimit={coachDailyLimit()}
          invites={invites.map((i) => ({
            id: i.id,
            email: i.email,
            acceptedAt: i.acceptedAt?.toISOString() ?? null,
            user: i.user && { id: i.user.id, name: i.user.name, coachDisabled: i.user.coachDisabled },
          }))}
        />
      )}

      {coachCost && <CoachCostPanel report={coachCost} models={coachModelConfig().models} />}

      <Link href="/onboarding" className="btn-secondary">
        <ClipboardList className="size-4" /> Repetir cuestionario
      </Link>
    </main>
  );
}
