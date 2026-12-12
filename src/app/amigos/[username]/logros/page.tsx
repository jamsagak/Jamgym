import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AchievementIcon } from "@/components/game/AchievementBadge";
import { ACHIEVEMENT_PAGE_SIZE, isAchievementCategory, type AchievementCategory } from "@/domain/achievementLog";
import { getFriendAchievementLog } from "@/server/social/profile";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logros de un amigo · Jamgym" };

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
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <Link href={`/amigos/${person.username}`} className="btn-secondary px-2 py-2" aria-label="Volver al perfil">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold">Logros de {person.name || `@${person.username}`}</h1>
          <p className="text-sm text-zinc-400">
            {log.total} {log.total === 1 ? "logro" : "logros"}
          </p>
        </div>
      </header>

      {log.categories.length > 1 && (
        <nav aria-label="Filtrar por categoría" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Link href={hrefFor(null)} aria-current={!category ? "page" : undefined} className={`chip shrink-0 ${!category ? "bg-lime-400 text-zinc-950" : ""}`}>
            Todos {log.total}
          </Link>
          {log.categories.map((c) => (
            <Link
              key={c.id}
              href={hrefFor(c.id)}
              aria-current={category === c.id ? "page" : undefined}
              className={`chip shrink-0 whitespace-nowrap ${category === c.id ? "bg-lime-400 text-zinc-950" : ""}`}
            >
              {c.label} {c.count}
            </Link>
          ))}
        </nav>
      )}

      {log.months.length === 0 && <p className="card text-sm text-zinc-400">No hay logros que mostrar.</p>}
      {log.months.map((month) => (
        <section key={month.key}>
          <h2 className="section-title">{month.label}</h2>
          <ul className="card flex flex-col divide-y divide-zinc-800 p-0">
            {month.items.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10">
                  <AchievementIcon code={a.code} className="size-5 text-amber-300" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{a.title}</p>
                    <span className="shrink-0 text-xs font-semibold text-amber-200">+{a.xp} XP</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-500">
                    <time dateTime={a.unlockedAt.toISOString()}>{a.dateLabel}</time>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {log.hasMore && (
        <Link href={hrefFor(category, limit + ACHIEVEMENT_PAGE_SIZE)} scroll={false} className="btn-secondary">
          Ver más ({log.matching - limit} restantes)
        </Link>
      )}
    </main>
  );
}
