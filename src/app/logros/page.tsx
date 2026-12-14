import { Award, Dumbbell } from "lucide-react";
import Link from "next/link";
import { AchievementLogList } from "@/components/game/AchievementLogList";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { ACHIEVEMENT_PAGE_SIZE, isAchievementCategory, type AchievementCategory } from "@/domain/achievementLog";
import { formatInteger } from "@/lib/formatNumber";
import { today } from "@/server/clock";
import { getAchievementLog, getPlayerLevel } from "@/server/gamification/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logros" };

function hrefFor(category: AchievementCategory | null, limit?: number): string {
  const params = new URLSearchParams();
  if (category) params.set("categoria", category);
  if (limit && limit > ACHIEVEMENT_PAGE_SIZE) params.set("ver", String(limit));
  const query = params.toString();
  return query ? `/logros?${query}` : "/logros";
}

export default async function AchievementsPage({
  searchParams,
}: {
  searchParams: Promise<{ categoria?: string; ver?: string }>;
}) {
  const user = await requireUser();
  const { categoria, ver } = await searchParams;
  const category = isAchievementCategory(categoria) ? categoria : null;
  const requested = Number(ver);
  const limit = Number.isInteger(requested) && requested > ACHIEVEMENT_PAGE_SIZE ? requested : ACHIEVEMENT_PAGE_SIZE;
  const [log, player] = await Promise.all([getAchievementLog(user.id, { category, limit }), getPlayerLevel(user.id)]);
  // Strength and cardio records together (counts already in the log).
  const records = log.categories.filter((c) => c.id === "records" || c.id === "cardio").reduce((sum, c) => sum + c.count, 0);

  return (
    <main className="flex flex-col gap-8">
      <PageHeader title="Logros" back={{ fallback: "/perfil" }} />

      {log.total === 0 ? (
        <section className="card">
          <EmptyState
            icon={Award}
            title="Aún sin logros"
            body="Registra un entrenamiento para desbloquear el primero."
            action={
              <Link href="/entrenar" className="btn-primary">
                <Dumbbell className="size-5" strokeWidth={1.75} /> Empezar a entrenar
              </Link>
            }
          />
        </section>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            {/* Total XP, the same figure as Perfil and Hoy (achievement XP alone read as a contradiction). */}
            <StatTile label="XP total" value={formatInteger(player.xp)} />
            <StatTile label="Logros" value={formatInteger(log.total)} />
            <StatTile label="Récords" value={formatInteger(records)} />
          </div>
          <AchievementLogList
            log={log}
            hrefFor={hrefFor}
            limit={limit}
            currentYear={today().slice(0, 4)}
            emptyText="No hay logros en esta categoría."
          />
        </>
      )}
    </main>
  );
}
