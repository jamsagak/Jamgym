import { CloudOff, MailQuestion } from "lucide-react";
import Link from "next/link";
import { auth } from "@/auth";
import { authSecret } from "@/lib/auth";
import { GateActions, GateBody, GateBrand, GateMessage, GateShell } from "@/components/gate/GateShell";
import { SignOutForm } from "@/components/profile/SignOutForm";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sin acceso" };

/** Public page for accounts that may not use the app (not a member, not invited, or the invitation was removed). */
export default async function NotInvitedPage({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const session = authSecret() ? await auth() : null;
  const tntDown = (await searchParams).motivo === "tnt";
  return (
    <GateShell>
      <GateBody className="gap-8">
        <GateBrand />
        <GateMessage
          icon={tntDown ? CloudOff : MailQuestion}
          tone="warning"
          title={tntDown ? "No pudimos comprobar tu membresía" : "Esta cuenta no tiene acceso"}
        >
          {tntDown ? (
            <p>Ahora mismo no podemos consultar el sistema del gimnasio para confirmar que eres socio. Vuelve a intentarlo en unos minutos.</p>
          ) : (
            <>
              <p>
                La app de {brand.name} es privada: pueden entrar los socios y el equipo del gimnasio con el correo que registraron en
                recepción, y las personas invitadas.
              </p>
              <p>
                Si eres socio, entra con Google usando ese correo, o elige «Entrar con mi correo» y te enviaremos un código. Si aun así no
                puedes, pide en recepción que revisen tu correo o pídele a quien te habló de la app que te invite.
              </p>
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
