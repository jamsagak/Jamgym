import { notFound } from "next/navigation";
import { AchievementLogList } from "@/components/game/AchievementLogList";
import { PageHeader } from "@/components/ui/PageHeader";
import { ACHIEVEMENT_PAGE_SIZE, isAchievementCategory, type AchievementCategory } from "@/domain/achievementLog";
import { today } from "@/server/clock";
import { getFriendAchievementLog } from "@/server/social/profile";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logros de un amigo" };

/** A friend's achievements, as their privacy settings allow (read-only). */
export default async function FriendAchievementsPage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ categoria?: string; ver?: string }>;
}) {
  const user = await requireUser();
  const [{ username: rawUsername }, { categoria, ver }] = await Promise.all([params, searchParams]);
  const username = decodeURIComponent(rawUsername);
  const category = isAchievementCategory(categoria) ? categoria : null;
  const requested = Number(ver);
  const limit = Number.isInteger(requested) && requested > ACHIEVEMENT_PAGE_SIZE ? requested : ACHIEVEMENT_PAGE_SIZE;
  const result = await getFriendAchievementLog(user.id, username, { category, limit });
  if (!result) notFound();
  const { person, log } = result;
  const base = `/amigos/${person.username}/logros`;
  const hrefFor = (c: AchievementCategory | null, more?: number) => {
    const params = new URLSearchParams();
    if (c) params.set("categoria", c);
    if (more && more > ACHIEVEMENT_PAGE_SIZE) params.set("ver", String(more));
    const q = params.toString();
    return q ? `${base}?${q}` : base;
  };

  return (
    <main className="flex flex-col gap-8">
      <PageHeader
        title={`Logros de ${person.name || `@${person.username}`}`}
        back={{ fallback: `/amigos/${person.username}` }}
        subtitle={
          <>
            <span className="num">{log.total}</span> {log.total === 1 ? "logro" : "logros"}
          </>
        }
      />
      <AchievementLogList log={log} hrefFor={hrefFor} limit={limit} currentYear={today().slice(0, 4)} emptyText="No hay logros que mostrar." details={false} />
    </main>
  );
}
