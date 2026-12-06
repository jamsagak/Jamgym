import { Award, ClipboardList, Swords } from "lucide-react";
import Link from "next/link";
import { InvitesPanel } from "@/components/admin/InvitesPanel";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { PlayerCard } from "@/components/game/PlayerCard";
import { ProgressBar } from "@/components/game/ProgressBar";
import { AccountCard } from "@/components/profile/AccountCard";
import { ProfileForm } from "@/components/profile/ProfileForm";
import type { EquipmentItem, FocusArea, Motivation } from "@/domain/types";
import { coachDailyLimit, isAuthEnabled, isDevLoginEnabled } from "@/lib/auth";
import { getProfile } from "@/server/athlete/service";
import { getPlayerLevel, getSkills, listAchievements } from "@/server/gamification/service";
import { requireUser } from "@/server/users/currentUser";
import { listInvites } from "@/server/users/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perfil · Jamgym" };

export default async function ProfilePage() {
  const user = await requireUser();
  const [profile, player, skills, achievements, invites] = await Promise.all([
    getProfile(user.id),
    getPlayerLevel(user.id),
    getSkills(user.id),
    listAchievements(user.id),
    user.isAdmin ? listInvites(user) : Promise.resolve([]),
  ]);

  return (
    <main className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-bold">Perfil</h1>
      </header>

      <AccountCard
        name={user.name || profile.name || null}
        email={user.email}
        image={user.image}
        isAdmin={user.isAdmin}
        canSignOut={isAuthEnabled() || isDevLoginEnabled()}
      />

      <PlayerCard name={profile.name || user.name || ""} progress={player} />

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
          <Award className="size-4 text-amber-300" /> Logros ({achievements.length})
        </h2>
        {achievements.length ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {achievements.map((a) => (
              <AchievementBadge key={a.id} code={a.code} title={a.title} xp={a.xp} compact />
            ))}
          </div>
        ) : (
          <p className="card text-sm text-zinc-400">Todavía no hay logros. ¡A entrenar!</p>
        )}
      </section>

      <ProfileForm
        profile={{
          name: profile.name,
          goal: profile.goal,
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

      <Link href="/onboarding" className="btn-secondary">
        <ClipboardList className="size-4" /> Repetir cuestionario
      </Link>
    </main>
  );
}
