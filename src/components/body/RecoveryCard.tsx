import { BatteryLow, BatteryFull, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { RecoveryHint } from "@/domain/recovery";

/** "Recuperación": shown only when today's sleep or resting HR exists (the hint is null otherwise). */
export function RecoveryCard({ hint, link = false }: { hint: RecoveryHint; link?: boolean }) {
  const lighter = hint.status === "lighter";
  const Icon = lighter ? BatteryLow : BatteryFull;
  const body = (
    <>
      <Icon className={`mt-0.5 size-5 shrink-0 ${lighter ? "text-amber-300" : "text-lime-300"}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs tracking-wide text-zinc-500 uppercase">Recuperación</p>
        <p className="font-medium">{hint.title}</p>
        {hint.reasons.map((r) => (
          <p key={r} className="text-sm text-zinc-300">
            {r}
          </p>
        ))}
        <p className="text-sm text-zinc-400">{hint.message}</p>
      </div>
      {link && <ChevronRight className="mt-1 size-4 shrink-0 text-zinc-500" aria-hidden="true" />}
    </>
  );
  const className = `card flex items-start gap-3 ${lighter ? "border-amber-400/40" : ""}`;
  return link ? (
    <Link href="/cuerpo" className={`${className} hover:border-zinc-700`}>
      {body}
    </Link>
  ) : (
    <section className={className}>{body}</section>
  );
}
