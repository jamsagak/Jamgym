import { ArrowLeft, Award, Dumbbell, Watch } from "lucide-react";
import Link from "next/link";
import { AchievementIcon } from "@/components/game/AchievementBadge";
import { ACHIEVEMENT_PAGE_SIZE, isAchievementCategory, type AchievementCategory } from "@/domain/achievementLog";
import { getAchievementLog } from "@/server/gamification/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Logros · Jamgym" };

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
  const log = await getAchievementLog(user.id, { category, limit });

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <Link href="/perfil" className="btn-secondary px-2 py-2" aria-label="Volver a Perfil">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Logros</h1>
          {log.total > 0 && (
            <p className="text-sm text-zinc-400">
              {log.total} {log.total === 1 ? "logro" : "logros"} ·{" "}
              <span className="text-amber-200">+{log.totalXp} XP</span>
            </p>
          )}
        </div>
      </header>

      {log.total === 0 ? (
        <section className="card flex flex-col items-center gap-3 py-8 text-center">
          <Award className="size-10 text-amber-300/60" aria-hidden="true" />
          <p className="text-sm text-zinc-400">
            Todavía no hay logros. Registra un entrenamiento para desbloquear el primero.
          </p>
          <Link href="/entrenar" className="btn-primary">
            <Dumbbell className="size-4" /> Empezar a entrenar
          </Link>
        </section>
      ) : (
        <>
          {log.categories.length > 1 && (
            <nav aria-label="Filtrar por categoría" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              <FilterChip href={hrefFor(null)} active={!category} label="Todos" count={log.total} />
              {log.categories.map((c) => (
                <FilterChip
                  key={c.id}
                  href={hrefFor(c.id)}
                  active={category === c.id}
                  label={c.label}
                  count={c.count}
                />
              ))}
            </nav>
          )}

          {log.months.length === 0 && <p className="card text-sm text-zinc-400">No hay logros en esta categoría.</p>}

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
                      {a.description && <p className="text-sm text-zinc-400">{a.description}</p>}
                      <p className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
                        <time dateTime={a.unlockedAt.toISOString()}>{a.dateLabel}</time>
                        {a.fromWatch && (
                          <span className="chip px-2 py-0.5">
                            <Watch className="size-3" aria-hidden="true" /> Reloj
                          </span>
                        )}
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
        </>
      )}
    </main>
  );
}

function FilterChip({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`chip shrink-0 whitespace-nowrap ${active ? "bg-lime-400 text-zinc-950" : "hover:bg-zinc-700"}`}
    >
      {label} <span className={active ? "text-zinc-800" : "text-zinc-500"}>{count}</span>
    </Link>
  );
}
