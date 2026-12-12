import { Award, Flag, Flame, Handshake, Medal, Target, Trophy, TrendingUp, Users } from "lucide-react";

function iconFor(code: string) {
  if (code.startsWith("pr_")) return Trophy;
  // Train together ("duos:" does not start with "duo:", so the order between them does not matter).
  if (code.startsWith("duo:")) return Users;
  if (code.startsWith("duos:")) return Handshake;
  if (code.startsWith("challenge:")) return Flag;
  if (code.startsWith("skill_level")) return TrendingUp;
  if (code.startsWith("mission")) return Target;
  if (code.startsWith("week_") || code.startsWith("streak")) return Flame;
  if (code.startsWith("workouts")) return Medal;
  return Award;
}

export function AchievementIcon({ code, className }: { code: string; className?: string }) {
  const Icon = iconFor(code);
  return <Icon className={className} aria-hidden="true" />;
}

/** Brass medallion holding the achievement icon. */
function Medallion({ code, size }: { code: string; size: "sm" | "md" | "lg" }) {
  const Icon = iconFor(code);
  const box = size === "lg" ? "size-12" : size === "sm" ? "size-7" : "size-10";
  return (
    <span
      aria-hidden="true"
      className={`flex ${box} shrink-0 items-center justify-center rounded-full ring-1 ring-reward/40`}
      style={{ backgroundImage: "var(--gradient-reward)" }}
    >
      <Icon className={`${size === "sm" ? "size-4" : "size-5"} text-reward`} strokeWidth={1.75} />
    </span>
  );
}

/**
 * An achievement: a neutral row (default), a compact inline row (chat), or a tile for
 * horizontal strips. Reward color only on the medallion and the XP chip.
 */
export function AchievementBadge({
  code,
  title,
  xp,
  compact = false,
  variant = "row",
}: {
  code: string;
  title: string;
  xp: number;
  compact?: boolean;
  variant?: "row" | "tile";
}) {
  if (variant === "tile") {
    return (
      <div className="card flex w-28 shrink-0 flex-col items-center gap-2 p-3 text-center">
        <Medallion code={code} size="lg" />
        <span className="t-meta line-clamp-2 text-ink-2">{title}</span>
        <span className="chip-reward num">+{xp} XP</span>
      </div>
    );
  }
  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-control border border-hairline bg-surface px-2.5 py-1.5 text-xs">
        <Medallion code={code} size="sm" />
        <span className="flex-1 font-medium text-ink">{title}</span>
        <span className="chip-reward num">+{xp} XP</span>
      </div>
    );
  }
  return (
    <div className="card flex items-center gap-3 p-3">
      <Medallion code={code} size="md" />
      <span className="t-headline flex-1 text-[15px]">{title}</span>
      <span className="chip-reward num shrink-0">+{xp} XP</span>
    </div>
  );
}
