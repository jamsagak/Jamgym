import { BadgeCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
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
  const header = (
    <header className="flex items-center gap-3">
      {!required && <BackButton fallback="/perfil" />}
      <h1 className="text-2xl font-bold">Membresía TNT</h1>
    </header>
  );

  if (getTntGateway().kind === "disabled") {
    return (
      <main className="flex flex-col gap-5">
        {header}
        <p className="card text-sm text-muted">La conexión con TNT todavía no está activa. Cuando lo esté, podrás vincular tu membresía desde aquí.</p>
      </main>
    );
  }

  const link = await getActiveLink(user.id);
  if (link) {
    return (
      <main className="flex flex-col gap-5">
        {header}
        <div className="card flex flex-col gap-3">
          <p className="flex items-center gap-2 font-medium">
            <BadgeCheck className="size-5 text-success" /> Tu cuenta ya está vinculada
          </p>
          <p className="text-sm text-muted">
            Socio <span className="num">{link.memberCode}</span>
          </p>
          <Link href="/membresia" className="btn-primary">
            Ver mi membresía
          </Link>
        </div>
      </main>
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
    <main className="flex flex-col gap-5">
      {header}
      {required && (
        <p className="card text-sm text-ink-2">
          Para usar la app como socio, primero vincula tu cuenta con tu membresía. Así comprobamos que tu membresía está vigente.
        </p>
      )}
      <LinkFlow suggestion={suggestion} openChallenge={challenge?.maskedDestination ?? null} notice={notice} />
      {required ? <SignOutForm className="flex justify-center" buttonClassName="inline-flex items-center gap-1.5 text-sm text-muted underline" /> : <SkipLinkButton />}
    </main>
  );
}
