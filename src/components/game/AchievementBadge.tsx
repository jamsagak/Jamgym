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

export function AchievementBadge({
  code,
  title,
  xp,
  compact = false,
}: {
  code: string;
  title: string;
  xp: number;
  compact?: boolean;
}) {
  const Icon = iconFor(code);
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 ${
        compact ? "px-2.5 py-1.5 text-xs" : "p-3 text-sm"
      }`}
    >
      <Icon className={`${compact ? "size-4" : "size-5"} shrink-0 text-amber-300`} />
      <span className="flex-1 font-medium">{title}</span>
      <span className="shrink-0 text-xs font-semibold text-amber-200">+{xp} XP</span>
    </div>
  );
}
