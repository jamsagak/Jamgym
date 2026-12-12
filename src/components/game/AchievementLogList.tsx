import { Watch } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { FilterChips } from "@/components/ui/FilterChips";
import { ACHIEVEMENT_PAGE_SIZE, type AchievementCategory, type AchievementLog, type AchievementLogItem } from "@/domain/achievementLog";
import { AchievementBadge } from "./AchievementBadge";

/** Record codes carry the value as their last segment (`pr_weight:<exercise>:<kg>`). */
const RECORD_UNITS: [prefix: string, unit: string][] = [
  ["pr_weight:", "kg"],
  ["pr_e1rm:", "kg"],
  ["pr_cardio_duration:", "min"],
  ["pr_cardio_speed:", "km/h"],
];

/** The record value of a record achievement ("60 kg"), or null for any other achievement. */
export function recordValue(code: string): { value: string; unit: string } | null {
  const match = RECORD_UNITS.find(([prefix]) => code.startsWith(prefix));
  if (!match) return null;
  const raw = code.slice(code.lastIndexOf(":") + 1);
  if (!raw || Number.isNaN(Number(raw))) return null;
  return { value: raw.replace(".", ","), unit: match[1] };
}

/** Consecutive items grouped by day ("12 dic"; the year only when it is not the current one). */
function groupByDay(log: AchievementLog, currentYear: string): { label: string; items: AchievementLogItem[] }[] {
  const groups: { label: string; items: AchievementLogItem[] }[] = [];
  for (const item of log.months.flatMap((m) => m.items)) {
    const label = item.dateLabel.endsWith(` ${currentYear}`) ? item.dateLabel.slice(0, -currentYear.length - 1) : item.dateLabel;
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/**
 * Filter chips, the achievements grouped by day as medallion rows, and "Ver más".
 * Shared by Logros and a friend's Logros (read-only, same data shape).
 */
export function AchievementLogList({
  log,
  hrefFor,
  limit,
  currentYear,
  emptyText,
  details = true,
}: {
  log: AchievementLog;
  hrefFor: (category: AchievementCategory | null, limit?: number) => string;
  limit: number;
  currentYear: string;
  emptyText: string;
  /** Description and watch chip; off for a friend's log (descriptions are written to "tú"). */
  details?: boolean;
}) {
  const groups = groupByDay(log, currentYear);
  return (
    <>
      {log.categories.length > 1 && (
        <FilterChips
          label="Filtrar por categoría"
          active={log.category ?? "all"}
          items={[
            { key: "all", label: "Todos", href: hrefFor(null), count: log.total },
            ...log.categories.map((c) => ({ key: c.id, label: c.label, href: hrefFor(c.id), count: c.count })),
          ]}
        />
      )}

      {groups.length === 0 && <p className="card-quiet t-meta">{emptyText}</p>}

      {groups.map((group) => (
        <section key={group.label}>
          <h2 className="t-label mb-3">{group.label}</h2>
          <ul className="flex flex-col gap-2">
            {group.items.map((a) => {
              const record = recordValue(a.code);
              const meta: ReactNode =
                details && (a.description || a.fromWatch) ? (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {a.description && <span>{a.description}</span>}
                    {a.fromWatch && (
                      <span className="chip">
                        <Watch className="size-3" aria-hidden="true" /> Reloj
                      </span>
                    )}
                  </span>
                ) : undefined;
              return (
                <li key={a.id}>
                  <AchievementBadge
                    code={a.code}
                    title={a.title}
                    xp={a.xp}
                    meta={meta}
                    value={
                      record ? (
                        <>
                          {record.value}
                          <span className="t-meta ml-0.5 font-sans font-normal">{record.unit}</span>
                        </>
                      ) : undefined
                    }
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {log.hasMore && (
        <Link href={hrefFor(log.category, limit + ACHIEVEMENT_PAGE_SIZE)} scroll={false} className="btn-secondary">
          Ver más ({log.matching - limit} restantes)
        </Link>
      )}
    </>
  );
}
