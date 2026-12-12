import { ChevronRight, IdCard, QrCode, WifiOff } from "lucide-react";
import Link from "next/link";
import { daysLeftLabel, daysUntil, membershipStatusLabel } from "@/domain/tntMembership";
import type { MembershipView } from "@/server/tnt/membership";
import { StatusChip } from "./StatusChip";

/** Compact membership card on Hoy with the prominent access-QR button. */
export function MembershipCard({ view, today }: { view: MembershipView; today: string }) {
  if (view.state === "disabled") return null;
  if (view.state === "unlinked") {
    return (
      <Link href="/vincular" className="card flex items-center gap-3 py-3 hover:border-line-strong">
        <IdCard className="size-5 text-accent" aria-hidden="true" />
        <span className="flex-1 text-sm">
          <span className="font-medium">¿Eres socio de TNT?</span>
          <span className="text-muted"> Vincula tu membresía y tu QR de acceso</span>
        </span>
        <ChevronRight className="size-4 text-faint" aria-hidden="true" />
      </Link>
    );
  }
  const ok = view.state === "ok" ? view : null;
  const current = ok?.snapshot.membership.current ?? null;
  const status = ok ? membershipStatusLabel(current?.status ?? ok.snapshot.member.status) : null;
  const left = current ? daysLeftLabel(daysUntil(current.endDate, today)) : null;

  return (
    <section className="card flex flex-col gap-3">
      <Link href="/membresia" className="flex items-center gap-3">
        <IdCard className="size-5 shrink-0 text-accent" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{current?.planName ?? "Mi membresía"}</span>
          <span className="block text-xs text-muted">
            {view.state === "ok"
              ? (left ?? ok?.snapshot.homeGym?.name ?? "Ver detalles")
              : view.state === "not_found"
                ? "No encontramos tu membresía: acércate a recepción"
                : "TNT no responde ahora mismo"}
          </span>
        </span>
        {status && <StatusChip {...status} />}
        {ok?.tntUnavailable && <WifiOff className="size-4 text-warning" aria-label="Datos guardados: TNT no responde" />}
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
      </Link>
      {view.state !== "not_found" && (
        <Link href="/acceso" className="btn-primary h-12">
          <QrCode className="size-5" /> QR de acceso
        </Link>
      )}
    </section>
  );
}
