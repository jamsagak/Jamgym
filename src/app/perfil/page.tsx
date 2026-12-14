import { Award, Bell, ChevronDown, ClipboardList, Dumbbell, Library, Megaphone, Ruler, Shield, ShieldCheck, UserRound, UserRoundCog, Users, Weight } from "lucide-react";
import { coachModelConfig } from "@/ai/models";
import { CoachCostPanel } from "@/components/admin/CoachCostPanel";
import { InvitesPanel } from "@/components/admin/InvitesPanel";
import { TntLinksPanel } from "@/components/admin/TntLinksPanel";
import { TrainersPanel } from "@/components/admin/TrainersPanel";
import { TntCard } from "@/components/tnt/TntCard";
import { after } from "next/server";
import { AchievementIcon } from "@/components/game/AchievementBadge";
import { AttendancePanel } from "@/components/game/AttendanceCard";
import { PlayerCard, type HeroStat } from "@/components/game/PlayerCard";
import { GoogleHealthCard } from "@/components/health/GoogleHealthCard";
import { ProgressBar } from "@/components/game/ProgressBar";
import { DetailsRow } from "@/components/profile/DetailsRow";
import { formatAchievementDate } from "@/domain/achievementLog";
import { AvatarEditor } from "@/components/profile/AvatarEditor";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { TabTopBar } from "@/components/nav/TabTopBar";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { PushSettings } from "@/components/push/PushSettings";
import { IdentityForm, PrivacyForm } from "@/components/social/SocialSettings";
import { IconTile } from "@/components/ui/IconTile";
import { ListRow } from "@/components/ui/ListRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { goalsOf } from "@/domain/goals";
import type { EquipmentItem, FocusArea, Motivation } from "@/domain/types";
import { coachDailyLimit, isAuthEnabled, isDevLoginEnabled } from "@/lib/auth";
import { getProfile } from "@/server/athlete/service";
import { getAttendance, syncVisitsInBackground } from "@/server/attendance/service";
import { appTimeZone } from "@/server/clock";
import { getCoachCostReport } from "@/server/coach/usageEvents";
import { getAchievementTotals, getPlayerLevel, getSkills, listAchievements } from "@/server/gamification/service";
import { isHealthEnabled } from "@/server/health/config";
import { getHealthConnection } from "@/server/health/connection";
import { getFriendCounts } from "@/server/social/friends";
import { countUnreadNotifications } from "@/server/social/notifications";
import { getPrivacySettings } from "@/server/social/privacy";
import { pushPublicKey } from "@/server/push/config";
import { getPushPreferences } from "@/server/push/service";
import { getAccountIdentity } from "@/server/social/usernames";
import { getTntGateway } from "@/server/tnt/gateway";
import { getActiveLink } from "@/server/tnt/links";
import { getTrainerContext, listTrainers } from "@/server/trainer/profiles";
import { getAvatarState } from "@/server/users/avatars";
import { requireUser } from "@/server/users/currentUser";
import { listInvites, listUninvitedUsers } from "@/server/users/service";
import { formatDecimal, formatInteger } from "@/lib/formatNumber";

export const dynamic = "force-dynamic";
export const metadata = { title: "Perfil" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ health?: string }> }) {
  const user = await requireUser();
  const query = await searchParams;
  // Web Push is off without the VAPID variables: no section and no preferences lookup.
  const pushKey = pushPublicKey();
  // Google Health is turned off by the gym: no row and no connection lookup.
  const healthOn = isHealthEnabled();
  const [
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
    tntLink,
    trainer,
    trainers,
    uninvited,
    avatarState,
    attendance,
    pushPreferences,
  ] = await Promise.all([
    getProfile(user.id),
    getPlayerLevel(user.id),
    getSkills(user.id),
    listAchievements(user.id, 3),
    getAchievementTotals(user.id),
    user.isAdmin ? listInvites(user) : Promise.resolve([]),
    healthOn ? getHealthConnection(user.id) : Promise.resolve(null),
    user.isAdmin ? getCoachCostReport(user) : Promise.resolve(null),
    getFriendCounts(user.id),
    countUnreadNotifications(user.id),
    getAccountIdentity(user.id),
    getPrivacySettings(user.id),
    getActiveLink(user.id),
    getTrainerContext(user),
    user.isAdmin ? listTrainers(user) : Promise.resolve([]),
    user.isAdmin ? listUninvitedUsers(user) : Promise.resolve([]),
    getAvatarState(user.id),
    getAttendance(user.id),
    pushKey ? getPushPreferences(user.id) : Promise.resolve(null),
  ]);
  // Gym visits from TNT, after the response (throttled to one sync per 10 minutes).
  if (attendance) after(() => syncVisitsInBackground(user.id));
  const healthFlash = query.health;
  const tntState = getTntGateway().kind === "disabled" ? "disabled" : tntLink ? "linked" : "unlinked";
  const timeZone = appTimeZone();
  const canSignOut = isAuthEnabled() || isDevLoginEnabled();
  const role = user.isAdmin ? "Administrador" : trainer ? "Entrenador" : "Socio";
  // Presentation only: trained muscle groups first (stable order otherwise).
  const sortedSkills = [...skills].sort((a, b) => Number(b.xp > 0) - Number(a.xp > 0));
  const trainedSkills = skills.filter((s) => s.xp > 0).length;
  const stats: HeroStat[] = [
    { label: "Logros", value: achievementTotals.count },
    { label: "Amigos", value: friendCounts.friends },
    { label: "Grupos", value: trainedSkills, unit: `/${skills.length}` },
  ];

  return (
    <main className="flex flex-col gap-8">
      <TabTopBar current="perfil" profileName={profile.name} unread={unread} />
      <PageHeader title="Perfil" />

      <PlayerCard
        name={profile.name || user.name || ""}
        progress={player}
        person={{ username: identity.username, image: user.image }}
        role={
          <>
            {user.isAdmin && <ShieldCheck className="size-3.5" aria-hidden="true" />}
            {role}
          </>
        }
        stats={stats}
        avatarAction={
          <AvatarEditor
            name={profile.name || user.name || ""}
            username={identity.username}
            image={user.image}
            hasCustom={avatarState.hasCustom}
            hasGooglePhoto={avatarState.hasGooglePhoto}
          />
        }
      />

      <section>
        <SectionHeader title="Progreso" />
        <div className="list-group">
          <ListRow
            href="/logros"
            icon={Award}
            iconTone="reward"
            title="Logros"
            subtitle={
              achievementTotals.count > 0 ? (
                <>
                  <span className="num">{achievementTotals.count}</span> {achievementTotals.count === 1 ? "logro" : "logros"} ·{" "}
                  <span className="num">+{formatInteger(achievementTotals.xp)}</span> XP
                  {recentAchievements.length > 0 && (
                    <span className="sr-only">
                      . Recientes:{" "}
                      {recentAchievements.map((a) => `${a.title} (${formatAchievementDate(a.unlockedAt, timeZone)})`).join(", ")}
                    </span>
                  )}
                </>
              ) : (
                "Todavía no hay logros. ¡A entrenar!"
              )
            }
            trailing={
              recentAchievements.length > 0 ? (
                <span className="flex shrink-0 -space-x-2" aria-hidden="true">
                  {recentAchievements.map((a) => (
                    <span
                      key={a.id}
                      title={a.title}
                      className="flex size-8 items-center justify-center rounded-full ring-2 ring-surface"
                      style={{ backgroundImage: "var(--gradient-reward)" }}
                    >
                      <AchievementIcon code={a.code} className="size-4 text-reward" />
                    </span>
                  ))}
                </span>
              ) : undefined
            }
            chevron
          />
        </div>

        {attendance && (
          <>
            <div className="mt-6 mb-3 flex items-baseline justify-between gap-3">
              <h3 className="t-eyebrow">Asistencia al gym</h3>
              <p className="t-meta">Con tu QR de acceso</p>
            </div>
            <AttendancePanel attendance={attendance} />
          </>
        )}

        <div className="mt-6 mb-3 flex items-baseline justify-between gap-3">
          <h3 className="t-eyebrow">Habilidades</h3>
          <p className="t-meta">Sube entrenando cada grupo</p>
        </div>
        <ul className="grid grid-cols-3 gap-2">
          {sortedSkills.map((s) => (
            <li key={s.muscleGroup} className={`flex flex-col gap-1.5 p-3 ${s.xp > 0 ? "card" : "card-quiet"}`}>
              <span className={`t-meta truncate ${s.xp > 0 ? "text-ink-2" : "text-muted"}`}>{s.label}</span>
              <span className="flex items-baseline gap-1">
                <span className="t-eyebrow">Nv.</span>
                <span className={`num-display text-2xl leading-none ${s.xp > 0 ? "text-ink" : "text-muted"}`}>{s.level}</span>
              </span>
              {s.xp > 0 ? (
                <>
                  <ProgressBar ratio={s.ratio} className="mt-1 h-1" />
                  <span className="t-meta min-w-0 break-words">
                    <span className="num">{formatInteger(s.xp)}</span> XP
                  </span>
                </>
              ) : (
                <span className="t-meta text-faint">Sin empezar</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionHeader title="Social" />
        <div className="list-group">
          <ListRow
            href={friendCounts.pendingReceived > 0 ? "/amigos?tab=solicitudes" : "/amigos"}
            icon={UserRound}
            title="Amigos"
            subtitle={
              friendCounts.friends === 0
                ? "Busca a tus amigos o comparte tu enlace"
                : `${friendCounts.friends} ${friendCounts.friends === 1 ? "amigo" : "amigos"}`
            }
            trailing={
              friendCounts.pendingReceived > 0 ? (
                <span className="chip-brand shrink-0" aria-label={`${friendCounts.pendingReceived} solicitudes pendientes`}>
                  <span className="num">{friendCounts.pendingReceived}</span> {friendCounts.pendingReceived === 1 ? "solicitud" : "solicitudes"}
                </span>
              ) : undefined
            }
            chevron
          />
          <ListRow href="/juntos" icon={Users} title="Entrenar juntos" subtitle="Sesiones, ranking semanal y retos" chevron />
          <ListRow
            href="/notificaciones"
            icon={Bell}
            title="Notificaciones"
            trailing={
              unread > 0 ? (
                <span className="chip-brand num shrink-0" aria-label={`${unread} sin leer`}>
                  {unread > 9 ? "9+" : unread}
                </span>
              ) : undefined
            }
            chevron
          />
        </div>
      </section>

      <section>
        <SectionHeader title="Gimnasio" />
        <div className="list-group">
          <TntCard
            state={tntState}
            memberCode={tntLink?.memberCode ?? null}
          />
          {trainer && !user.isAdmin && (
            <ListRow href="/entrenador" icon={Dumbbell} title="Entrenador" subtitle="Socios, fichas y plantillas de rutinas" chevron />
          )}
        </div>
      </section>

      <section>
        <SectionHeader title="Cuerpo y salud" />
        <div className="list-group">
          <ListRow
            href="/cuerpo"
            icon={Weight}
            title="Cuerpo"
            subtitle={
              <>
                Peso
                {profile.bodyweightKg ? (
                  <>
                    {" · "}
                    <span className="num">{formatDecimal(profile.bodyweightKg)}</span> kg
                  </>
                ) : (
                  ""
                )}
                {healthOn ? ", pasos, sueño y pulso en reposo" : ""}
              </>
            }
            chevron
          />
          {health && (
            <GoogleHealthCard
              available={health.available}
              state={health.state}
              lastSyncAt={health.lastSyncAt}
              summary={health.summary}
              lastError={health.lastError}
              missingScopes={health.missingScopes.length}
              flash={healthFlash ?? null}
              isAdmin={user.isAdmin}
            />
          )}
        </div>
      </section>

      <section>
        <SectionHeader title="Ajustes" />
        <div className="list-group">
          <DetailsRow icon={UserRoundCog} title="Cuenta y usuario" subtitle={<span className="num">@{identity.username}</span>}>
            {user.email && (
              <p className="t-meta mb-4">
                Cuenta: <span className="text-ink-2">{user.email}</span>
              </p>
            )}
            <IdentityForm username={identity.username} displayName={identity.displayName} usernameWaitDays={identity.usernameWaitDays} />
          </DetailsRow>
          <DetailsRow
            icon={Shield}
            title="Privacidad"
            subtitle={privacy.activityVisibility === "nobody" ? "Tu actividad: nadie" : "Tu actividad: tus amigos"}
          >
            <PrivacyForm settings={privacy} username={identity.username} />
          </DetailsRow>
          {pushKey && pushPreferences && <PushSettings publicKey={pushKey} preferences={pushPreferences} />}
          <DetailsRow icon={Ruler} title="Datos físicos" subtitle="Objetivos, medidas, material y días">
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
          </DetailsRow>
          <InstallAppButton />
          <ListRow href="/onboarding?from=/perfil" icon={ClipboardList} title="Repetir cuestionario" chevron />
        </div>
      </section>

      {user.isAdmin && (
        <section>
          <SectionHeader title="Administración" />
          <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-card border border-hairline bg-surface px-4 py-3 shadow-card transition duration-(--dur-fast) select-none hover:bg-raised/60 [&::-webkit-details-marker]:hidden">
              <IconTile icon={ShieldCheck} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-headline text-[15px]">Panel de administración</span>
                <span className="t-meta truncate">Notificaciones, ejercicios, invitaciones, entrenadores, socios vinculados y costo del coach</span>
              </span>
              <ChevronDown
                className="size-5 shrink-0 text-dim group-open:rotate-180 motion-safe:transition-transform motion-safe:duration-(--dur-base)"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-6 flex flex-col gap-8">
              <div className="list-group">
                <ListRow
                  href="/admin/notificaciones"
                  icon={Megaphone}
                  title="Notificaciones a socios"
                  subtitle="Promociones, eventos y avisos"
                  chevron
                />
                <ListRow
                  href="/admin/ejercicios"
                  icon={Library}
                  title="Ejercicios y categorías"
                  subtitle="Agregar, editar y eliminar ejercicios, sus GIF, fotos y videos"
                  chevron
                />
                {trainer && <ListRow href="/entrenador" icon={Dumbbell} title="Entrenador" subtitle="Socios, fichas y plantillas de rutinas" chevron />}
              </div>
              <InvitesPanel
                coachDailyLimit={coachDailyLimit()}
                invites={invites.map((i) => ({
                  id: i.id,
                  email: i.email,
                  acceptedAt: i.acceptedAt?.toISOString() ?? null,
                  user: i.user && { id: i.user.id, name: i.user.name, coachDisabled: i.user.coachAccess !== "granted" },
                }))}
                uninvited={uninvited.map((u) => ({
                  id: u.id,
                  label: u.name || u.email || "Sin nombre",
                  email: u.email,
                  via: u.via,
                  coachDisabled: u.coachAccess !== "granted",
                }))}
              />
              <TrainersPanel
                trainers={trainers.map((t) => ({
                  userId: t.userId,
                  label: t.name || t.email || "Entrenador",
                  source: t.source,
                  tntStaffId: t.tntStaffId,
                  gymIds: t.gymIds,
                  active: t.active,
                }))}
              />
              <TntLinksPanel />
              {coachCost && <CoachCostPanel report={coachCost} models={coachModelConfig().models} />}
            </div>
          </details>
        </section>
      )}

      {canSignOut && <SignOutForm className="-mt-2" buttonClassName="btn-danger-quiet h-12 w-full" />}
    </main>
  );
}
