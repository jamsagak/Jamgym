/**
 * Horizontal progress bar. The default fill is the brand progress gradient; pass `color`
 * (e.g. `bg-success`) for a semantic override (it gets a neutral track). `spark` adds a glowing dot at the fill's end (XP).
 */
export function ProgressBar({
  ratio,
  color,
  className = "h-2",
  spark = false,
}: {
  ratio: number;
  color?: string;
  className?: string;
  spark?: boolean;
}) {
  const pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  return (
    <div
      className={`relative w-full rounded-full ${color ? "bg-track" : "bg-track-brand"} ${className}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="anim-grow-x relative h-full" style={{ width: `${pct}%` }}>
        <div
          className={`h-full rounded-full shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-ink)_20%,transparent)] ${color ?? ""}`}
          style={color ? undefined : { backgroundImage: "var(--gradient-progress)" }}
        />
        {spark && pct > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-1/2 right-0 size-2.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-strong shadow-glow"
          />
        )}
      </div>
    </div>
  );
}

/** Pips for small totals (≤ 7), e.g. sessions this week. */
export function SegmentedProgress({ value, total, label }: { value: number; total: number; label?: string }) {
  const done = Math.min(total, Math.max(0, value));
  return (
    <div
      className="flex gap-1"
      role="progressbar"
      aria-label={label}
      aria-valuenow={done}
      aria-valuemin={0}
      aria-valuemax={total}
    >
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < done ? "bg-brand-strong" : "bg-track-brand"}`} />
      ))}
    </div>
  );
}
