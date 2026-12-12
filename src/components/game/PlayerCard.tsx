import type { ReactNode } from "react";
import { Avatar } from "@/components/social/Avatar";
import { ProgressRing } from "@/components/ui/ProgressRing";
import type { LevelProgress } from "@/domain/xp";
import { ProgressBar } from "./ProgressBar";

export interface HeroStat {
  label: string;
  value: ReactNode;
  unit?: string;
}

/**
 * Level and XP. `strip` (Hoy) is a slim row with the level ring and the XP bar; `hero`
 * (Perfil, friend profiles) is the identity card: avatar inside the level ring, name,
 * @usuario, role, XP bar and a few compact stats.
 */
export function PlayerCard({
  name,
  progress,
  variant = "hero",
  person,
  role,
  meta,
  stats,
  children,
}: {
  name: string;
  progress: LevelProgress | null;
  variant?: "strip" | "hero";
  /** Hero: avatar source and @usuario. */
  person?: { username: string; image: string | null };
  /** Hero: role chip (e.g. "Administrador"). */
  role?: ReactNode;
  /** Hero: one extra meta line under the name. */
  meta?: ReactNode;
  /** Hero: compact stats, only from data already on the page (none = no grid). */
  stats?: HeroStat[];
  /** Hero: actions under the card content. */
  children?: ReactNode;
}) {
  if (variant === "strip") {
    if (!progress) return null;
    const toNext = Math.max(0, progress.needed - progress.current);
    return (
      <section className="card-quiet flex items-center gap-3 py-3" aria-label="Tu nivel">
        <ProgressRing
          ratio={progress.ratio}
          size={44}
          stroke={4}
          label={`Nivel ${progress.level}: ${progress.current} de ${progress.needed} XP`}
        >
          <span className="num-display text-lg leading-none text-accent">{progress.level}</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="t-headline text-[15px]">Nivel {progress.level}</p>
            <p className="t-meta">
              <span className="num">{toNext}</span> XP para subir
            </p>
          </div>
          <ProgressBar ratio={progress.ratio} className="mt-2 h-1.5" spark />
        </div>
      </section>
    );
  }

  const displayName = name || "Atleta";
  const avatar = (
    <Avatar name={displayName} username={person?.username ?? displayName} image={person?.image ?? null} size="lg" ring={progress ? undefined : "brand"} />
  );
  const shownStats = stats?.slice(0, 3) ?? [];

  return (
    <section className="card-hero flex flex-col gap-5" aria-label={`Perfil de ${displayName}`}>
      <div className="flex items-center gap-4">
        {progress ? (
          <div className="relative shrink-0 pb-2.5">
            <ProgressRing
              ratio={progress.ratio}
              size={96}
              stroke={6}
              label={`Nivel ${progress.level}: ${progress.current} de ${progress.needed} XP`}
            >
              {avatar}
            </ProgressRing>
            {/* Opaque backing so the ring never shows through the translucent chip. */}
            <span className="absolute bottom-0 left-1/2 -translate-x-1/2 rounded-full bg-raised">
              <span className="chip-brand num whitespace-nowrap">Nv. {progress.level}</span>
            </span>
          </div>
        ) : (
          <div className="shrink-0 p-1">{avatar}</div>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="t-title truncate">{displayName}</h2>
          {person && <p className="t-meta num truncate">@{person.username}</p>}
          {role && <p className="chip mt-2">{role}</p>}
          {meta && <p className="t-meta mt-2">{meta}</p>}
        </div>
      </div>

      {progress && (
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-ink">
              <span className="num-display text-xl leading-none text-accent">{progress.current}</span>
              <span className="t-meta">/{progress.needed} XP</span>
            </p>
            <p className="t-meta">
              Hacia el nivel <span className="num">{progress.level + 1}</span>
            </p>
          </div>
          <ProgressBar ratio={progress.ratio} className="mt-2 h-2" spark />
          <p className="t-meta mt-2">
            <span className="num">{progress.xp}</span> XP totales
          </p>
        </div>
      )}

      {shownStats.length > 0 && (
        <dl className={`grid gap-2 ${shownStats.length === 1 ? "grid-cols-1" : shownStats.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {shownStats.map((s) => (
            <div key={s.label} className="min-w-0 rounded-control border border-hairline bg-tint px-3 py-2.5">
              <dt className="t-eyebrow truncate tracking-[0.06em]">{s.label}</dt>
              <dd className="mt-1 flex items-baseline gap-1">
                <span className="num-display text-2xl leading-none text-ink">{s.value}</span>
                {s.unit && <span className="t-meta">{s.unit}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {children}
    </section>
  );
}
