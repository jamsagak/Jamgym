import { BadgeCheck, Link2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GateActions, GateBody, GateBrand, GateMessage, GateShell } from "@/components/gate/GateShell";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { BackButton } from "@/components/ui/BackButton";
import { LinkFlow } from "@/components/tnt/LinkFlow";
import { UserFacingError } from "@/server/errors";
import { getTntGateway } from "@/server/tnt/gateway";
import { getActiveLink, getLinkSuggestion, getOpenChallenge, type LinkSuggestion } from "@/server/tnt/links";
import { MEMBERSHIP_BLOCKED_PATH, requireSignedInUser } from "@/server/users/currentUser";
import { SkipLinkButton } from "@/components/tnt/SkipLinkButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vincular membresía" };

/**
 * Link the account to a TNT member: "¿Eres tú?" (email match) or member code + emailed
 * code. People who signed in as TNT members must link before using the app
 * (membership gate): for them there is no "Ahora no", only signing out.
 */
export default async function LinkPage() {
  const current = await requireSignedInUser();
  if (current.status === "membership-blocked") redirect(MEMBERSHIP_BLOCKED_PATH);
  const { user } = current;
  const required = current.status === "link-required";
  const topBar = required ? undefined : <BackButton fallback="/perfil" />;
  const header = (
    <header className="flex flex-col items-center gap-8 text-center">
      <GateBrand />
      <h1 className="t-title">Membresía TNT</h1>
    </header>
  );

  if (getTntGateway().kind === "disabled") {
    return (
      <GateShell topBar={topBar}>
        <GateBody className="gap-8">
          <GateBrand />
          <GateMessage icon={Link2} title="Membresía TNT">
            <p>La conexión con TNT todavía no está activa. Cuando lo esté, podrás vincular tu membresía desde aquí.</p>
          </GateMessage>
        </GateBody>
      </GateShell>
    );
  }

  const link = await getActiveLink(user.id);
  if (link) {
    return (
      <GateShell topBar={topBar}>
        <GateBody className="gap-8">
          <GateBrand />
          <GateMessage icon={BadgeCheck} tone="success" eyebrow="Membresía TNT" title="Tu cuenta ya está vinculada">
            <p>
              Socio <span className="num text-ink-2">{link.memberCode}</span>
            </p>
          </GateMessage>
        </GateBody>
        <GateActions>
          <Link href="/membresia" className="btn-primary btn-lg w-full">
            Ver mi membresía
          </Link>
        </GateActions>
      </GateShell>
    );
  }

  let suggestion: LinkSuggestion | null = null;
  let notice: string | null = null;
  try {
    suggestion = await getLinkSuggestion(user);
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    notice = error.message;
  }
  const challenge = await getOpenChallenge(user.id);

  return (
    <GateShell topBar={topBar}>
      <div className="anim-rise flex flex-1 flex-col gap-6 py-8">
        {header}
        {required && (
          <p className="t-body -mt-2 text-center text-balance text-muted">
            Para usar la app como socio, primero vincula tu cuenta con tu membresía. Así comprobamos que tu membresía está vigente.
          </p>
        )}
        <LinkFlow suggestion={suggestion} openChallenge={challenge?.maskedDestination ?? null} notice={notice} />
      </div>
      <GateActions>
        {required ? <SignOutForm className="w-full" buttonClassName="btn-ghost h-12 w-full" /> : <SkipLinkButton />}
      </GateActions>
    </GateShell>
  );
}
