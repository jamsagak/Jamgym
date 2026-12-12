import { CalendarX2, MapPin, UserX, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { MembershipRecheck } from "@/components/tnt/MembershipRecheck";
import { StatusChip } from "@/components/tnt/StatusChip";
import { membershipBlockCopy, membershipBlockPlan, membershipRecheckLabel } from "@/domain/membershipGate";
import { formatTntDate } from "@/domain/tntMembership";
import { LINK_REQUIRED_PATH, requireSignedInUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membresía no vigente" };

/**
 * Blocking screen: TNT says the member's membership is not current (or it could not be
 * verified). Every other page sends blocked members here (requireUser). Their data is
 * kept; the re-check button ("Ya pagué…" only for payment reasons) asks TNT again.
 */
export default async function MembershipBlockedPage() {
  const current = await requireSignedInUser();
  if (current.status === "ok") redirect("/");
  if (current.status === "link-required") redirect(LINK_REQUIRED_PATH);

  const { reason, snapshot } = current;
  const sede = snapshot?.homeGym ?? null;
  const plan = membershipBlockPlan(reason, snapshot?.membership ?? null);
  const copy = membershipBlockCopy(reason, sede?.name ?? null, plan?.dateLabel === "Inicio" ? plan.date : null);
  const Icon = reason === "unverified" ? WifiOff : reason === "suspended" || reason === "member_inactive" ? UserX : CalendarX2;

  return (
    <main className="flex min-h-[80dvh] flex-col items-center justify-center gap-5 text-center">
      <div className="rounded-2xl bg-warning/15 p-4 text-warning">
        <Icon className="size-10" />
      </div>
      <h1 className="text-2xl font-bold">{copy.title}</h1>
      <p className="max-w-sm text-sm text-ink-2">{copy.body}</p>

      {sede && (
        <section className="card flex w-full max-w-sm items-start gap-3 text-left">
          <MapPin className="mt-0.5 size-5 shrink-0 text-accent" />
          <div>
            <p className="text-xs text-muted uppercase">Tu sede</p>
            <p className="font-semibold">{sede.name}</p>
            {(sede.address || sede.district) && <p className="text-sm text-muted">{[sede.address, sede.district].filter(Boolean).join(", ")}</p>}
          </div>
        </section>
      )}

      {plan && (
        <section className="card flex w-full max-w-sm items-center justify-between gap-3 text-left">
          <div className="min-w-0">
            <p className="truncate font-semibold">{plan.planName}</p>
            <p className="text-sm text-muted">
              {plan.dateLabel}: {formatTntDate(plan.date)}
            </p>
          </div>
          {plan.chip && <StatusChip {...plan.chip} />}
        </section>
      )}

      <div className="flex w-full max-w-sm flex-col gap-3">
        <MembershipRecheck label={membershipRecheckLabel(reason)} />
        <SignOutForm className="w-full" buttonClassName="btn-secondary w-full" />
      </div>
      <p className="max-w-sm text-xs text-faint">Tus entrenamientos, rutinas y progreso siguen guardados. Volverás a verlos en cuanto tu membresía esté vigente.</p>
    </main>
  );
}
