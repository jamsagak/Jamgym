import { ChevronRight, IdCard, QrCode, WifiOff } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { IconTile } from "@/components/ui/IconTile";
import { daysLeftLabel, daysUntil, membershipStatusLabel } from "@/domain/tntMembership";
import type { MembershipView } from "@/server/tnt/membership";
import { StatusChip } from "./StatusChip";

/**
 * The member card in credit-card proportions: wordmark and status on top, name and plan at
 * the bottom left, member code at the bottom right. `preview` greys it out for gyms whose
 * TNT connection is not active yet.
 */
export function MemberCard({
  name,
  plan,
  code,
  status,
  photo,
  preview = false,
}: {
  name: string;
  plan?: string | null;
  code?: string | null;
  status?: ReactNode;
  /** The member's own TNT photo (Membresía only), shown like the photo on an ID card. */
  photo?: ReactNode;
  preview?: boolean;
}) {
  return (
    <div
      data-state={preview ? "preview" : undefined}
      className="card-hero member-card flex aspect-[1.586] w-full flex-col justify-between data-[state=preview]:opacity-70"
    >
      <div className="flex items-start justify-between gap-3">
        <BrandLogo variant="compact" width={88} />
        {status}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-end gap-3">
          {photo}
          <div className="min-w-0">
            <p className="t-title truncate text-[22px] leading-tight">{name}</p>
            {plan && <p className="t-meta truncate text-ink-2">{plan}</p>}
          </div>
        </div>
        {code && <p className="num shrink-0 text-sm tracking-widest text-ink-2">{code}</p>}
      </div>
    </div>
  );
}

/** Compact membership card on Hoy with the access-QR shortcut (secondary: Hoy's red CTA is training). */
export function MembershipCard({ view, today }: { view: MembershipView; today: string }) {
  if (view.state === "disabled") return null;
  if (view.state === "unlinked") {
    return (
      <div className="list-group">
        <Link
          href="/vincular"
          className="flex min-h-14 items-center gap-3 px-4 py-3 transition duration-(--dur-fast) hover:bg-raised/60 active:bg-raised"
        >
          <IconTile icon={IdCard} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-headline text-[15px]">¿Eres socio de TNT?</span>
            <span className="t-meta">Vincula tu membresía y tu QR de acceso</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />
        </Link>
      </div>
    );
  }
  const ok = view.state === "ok" ? view : null;
  const current = ok?.snapshot.membership.current ?? null;
  const status = ok ? membershipStatusLabel(current?.status ?? ok.snapshot.member.status) : null;
  const left = current ? daysLeftLabel(daysUntil(current.endDate, today)) : null;

  return (
    <section className="card flex flex-col gap-3">
      <Link href="/membresia" className="-m-1 flex min-h-11 items-center gap-3 rounded-control p-1">
        <IconTile icon={IdCard} />
        <span className="min-w-0 flex-1">
          <span className="t-headline block truncate text-[15px]">{current?.planName ?? "Mi membresía"}</span>
          <span className="t-meta block">
            {view.state === "ok"
              ? (left ?? ok?.snapshot.homeGym?.name ?? "Ver detalles")
              : view.state === "not_found"
                ? "No encontramos tu membresía: acércate a recepción"
                : "TNT no responde ahora mismo"}
          </span>
        </span>
        {status && <StatusChip {...status} />}
        {ok?.tntUnavailable && <WifiOff className="size-4 text-warning" aria-label="Datos guardados: TNT no responde" />}
        <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />
      </Link>
      {view.state !== "not_found" && (
        <Link href="/acceso" className="btn-secondary w-full">
          <QrCode className="size-5" aria-hidden="true" /> QR de acceso
        </Link>
      )}
    </section>
  );
}
