import { BatteryLow, BatteryFull, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { RecoveryHint } from "@/domain/recovery";

/** "Recuperación": shown only when today's sleep or resting HR exists (the hint is null otherwise). */
export function RecoveryCard({ hint, link = false }: { hint: RecoveryHint; link?: boolean }) {
  const lighter = hint.status === "lighter";
  const Icon = lighter ? BatteryLow : BatteryFull;
  const body = (
    <>
      <Icon className={`mt-0.5 size-5 shrink-0 ${lighter ? "text-warning" : "text-success"}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs tracking-wide text-faint uppercase">Recuperación</p>
        <p className="font-medium">{hint.title}</p>
        {hint.reasons.map((r) => (
          <p key={r} className="text-sm text-ink-2">
            {r}
          </p>
        ))}
        <p className="text-sm text-muted">{hint.message}</p>
      </div>
      {link && <ChevronRight className="mt-1 size-4 shrink-0 text-faint" aria-hidden="true" />}
    </>
  );
  const className = `card flex items-start gap-3 ${lighter ? "border-warning/40" : ""}`;
  return link ? (
    <Link href="/cuerpo" className={`${className} hover:border-line-strong`}>
      {body}
    </Link>
  ) : (
    <section className={className}>{body}</section>
  );
}
