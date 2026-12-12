import { MailQuestion } from "lucide-react";
import Link from "next/link";
import { auth } from "@/auth";
import { authSecret } from "@/lib/auth";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sin invitación" };

/** Public page for Google accounts that are not invited (or whose invitation was removed). */
export default async function NotInvitedPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const session = authSecret() ? await auth() : null;
  const tntDown = (await searchParams).motivo === "tnt";
  return (
    <main className="flex min-h-[80dvh] flex-col items-center justify-center gap-5 text-center">
      <div className="rounded-2xl bg-warning/15 p-4 text-warning">
        <MailQuestion className="size-10" />
      </div>
      <h1 className="text-2xl font-bold">{tntDown ? "No pudimos comprobar tu membresía" : "Tu cuenta no tiene invitación"}</h1>
      {tntDown ? (
        <p className="max-w-sm text-sm text-muted">
          Ahora mismo no podemos consultar el sistema del gimnasio para confirmar que eres socio. Vuelve a intentarlo en unos minutos.
        </p>
      ) : (
        <p className="max-w-sm text-sm text-muted">
          La app de {brand.name} es privada: pueden entrar los socios y el equipo del gimnasio con el email que registraron en recepción, y
          las personas invitadas. Si eres socio, pide en recepción que revisen tu email o pídele a quien te habló de la app que te invite.
        </p>
      )}
      {session ? (
        <SignOutForm className="w-full max-w-sm" buttonClassName="btn-secondary w-full" label="Cerrar sesión y probar con otra cuenta" />
      ) : (
        <Link href="/login" className="btn-secondary w-full max-w-sm">
          Volver a intentarlo
        </Link>
      )}
    </main>
  );
}
