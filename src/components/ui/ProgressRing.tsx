import { useId, type ReactNode } from "react";

/** Circular progress (brand gradient arc on a red-tinted track) with a center slot, e.g. the level. */
export function ProgressRing({
  ratio,
  size = 72,
  stroke = 6,
  children,
  label,
}: {
  ratio: number;
  size?: number;
  stroke?: number;
  children?: ReactNode;
  label: string;
}) {
  // useId output can contain characters that break url(#…) references.
  const gradientId = `ring-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const clamped = Math.min(1, Math.max(0, ratio));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: "var(--color-brand-deep)" }} />
            <stop offset="100%" style={{ stopColor: "var(--color-brand-strong)" }} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-track-brand" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-(--dur-progress)"
        />
      </svg>
      <span className="relative">{children}</span>
    </div>
  );
}
