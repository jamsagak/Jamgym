import { CalendarX2, IdCard, MapPin, UserX, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GateActions, GateBody, GateBrand, GateMessage, GateShell } from "@/components/gate/GateShell";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { ForgetSavedAccessQr } from "@/components/tnt/ForgetSavedAccessQr";
import { MembershipRecheck } from "@/components/tnt/MembershipRecheck";
import { SavedAccessQr } from "@/components/tnt/SavedAccessQr";
import { StatusChip } from "@/components/tnt/StatusChip";
import { IconTile } from "@/components/ui/IconTile";
import { membershipBlockCopy, membershipBlockPlan, membershipRecheckLabel } from "@/domain/membershipGate";
import { formatTntDate } from "@/domain/tntMembership";
import { LINK_REQUIRED_PATH, requireSignedInUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membresía no vigente" };

/**
 * Blocking screen: TNT says the member's membership is not current (or it could not be
 * verified). Every other page sends blocked members here (requireUser). Their data is
 * kept; the re-check button ("Ya pagué…" only for payment reasons) asks TNT again.
 * When TNT could not be reached ("unverified"), the QR saved on the device is shown too;
 * for every other reason the device forgets its saved QR.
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
    <GateShell>
      <GateBody className="gap-8">
        <GateBrand />
        <GateMessage icon={Icon} tone="warning" title={copy.title}>
          <p>{copy.body}</p>
        </GateMessage>

        {/* TNT unreachable past the grace window: the QR saved on this phone can still open the door.
            TNT said the membership is not current: the phone forgets its saved QR. */}
        {reason === "unverified" ? <SavedAccessQr userId={current.user.id} /> : <ForgetSavedAccessQr />}

        {(sede || plan) && (
          <div className="list-group w-full text-left">
            {sede && (
              <section className="flex items-start gap-3 px-4 py-3">
                <IconTile icon={MapPin} />
                <div className="min-w-0">
                  <p className="t-eyebrow">Tu sede</p>
                  <p className="t-headline mt-0.5 text-[15px]">{sede.name}</p>
                  {(sede.address || sede.district) && <p className="t-meta">{[sede.address, sede.district].filter(Boolean).join(", ")}</p>}
                </div>
              </section>
            )}
            {plan && (
              <section className="flex min-h-14 items-center gap-3 px-4 py-3">
                <IconTile icon={IdCard} />
                <div className="min-w-0 flex-1">
                  <p className="t-headline truncate text-[15px]">{plan.planName}</p>
                  <p className="t-meta">
                    {plan.dateLabel}: {formatTntDate(plan.date)}
                  </p>
                </div>
                {plan.chip && <StatusChip {...plan.chip} />}
              </section>
            )}
          </div>
        )}
      </GateBody>

      <GateActions>
        <MembershipRecheck label={membershipRecheckLabel(reason)} />
        <SignOutForm className="w-full" buttonClassName="btn-ghost h-12 w-full" />
        <p className="t-meta mt-2 text-center text-balance text-faint">
          Tus entrenamientos, rutinas y progreso siguen guardados. Volverás a verlos en cuanto tu membresía esté vigente.
        </p>
      </GateActions>
    </GateShell>
  );
}
