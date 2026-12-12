import { CloudOff, MailQuestion } from "lucide-react";
import Link from "next/link";
import { auth } from "@/auth";
import { authSecret } from "@/lib/auth";
import { GateActions, GateBody, GateBrand, GateMessage, GateShell } from "@/components/gate/GateShell";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sin invitación" };

/** Public page for Google accounts that are not invited (or whose invitation was removed). */
export default async function NotInvitedPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const session = authSecret() ? await auth() : null;
  const tntDown = (await searchParams).motivo === "tnt";
  return (
    <GateShell>
      <GateBody className="gap-10">
        <GateBrand />
        <GateMessage
          icon={tntDown ? CloudOff : MailQuestion}
          tone="warning"
          title={tntDown ? "No pudimos comprobar tu membresía" : "Tu cuenta no tiene invitación"}
        >
          {tntDown ? (
            <p>Ahora mismo no podemos consultar el sistema del gimnasio para confirmar que eres socio. Vuelve a intentarlo en unos minutos.</p>
          ) : (
            <>
              <p>
                La app de {brand.name} es privada: pueden entrar los socios y el equipo del gimnasio con el email que registraron en
                recepción, y las personas invitadas.
              </p>
              <p>Si eres socio, pide en recepción que revisen tu email o pídele a quien te habló de la app que te invite.</p>
            </>
          )}
        </GateMessage>
      </GateBody>
      <GateActions>
        {session ? (
          <SignOutForm className="w-full" buttonClassName="btn-primary btn-lg w-full" label="Probar con otra cuenta" />
        ) : (
          <Link href="/login" className="btn-primary btn-lg w-full">
            Volver a intentarlo
          </Link>
        )}
      </GateActions>
    </GateShell>
  );
}
