import { BatteryFull, BatteryLow, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { RecoveryHint } from "@/domain/recovery";

/** "Recuperación": shown only when today's sleep or resting HR exists (the hint is null otherwise). */
export function RecoveryCard({ hint, link = false }: { hint: RecoveryHint; link?: boolean }) {
  const lighter = hint.status === "lighter";
  const Icon = lighter ? BatteryLow : BatteryFull;
  const body = (
    <>
      <span
        aria-hidden="true"
        className={`flex size-11 shrink-0 items-center justify-center rounded-control ${
          lighter ? "bg-warning/12 text-warning" : "bg-success/12 text-success"
        }`}
      >
        <Icon className="size-5" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="t-eyebrow">Recuperación</p>
        <p className="t-headline mt-0.5 text-[15px]">{hint.title}</p>
        {hint.reasons.map((r) => (
          <p key={r} className="t-meta mt-0.5 text-ink-2">
            {r}
          </p>
        ))}
        <p className="t-meta mt-1">{hint.message}</p>
      </div>
      {link && <ChevronRight className="mt-3 size-5 shrink-0 text-dim" aria-hidden="true" />}
    </>
  );
  const className = `card flex items-start gap-3 ${lighter ? "border-warning/30" : ""}`;
  return link ? (
    <Link href="/cuerpo" className={`${className} card-interactive`}>
      {body}
    </Link>
  ) : (
    <section className={className}>{body}</section>
  );
}
