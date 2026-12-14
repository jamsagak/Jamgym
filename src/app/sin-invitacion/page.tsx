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
          title={tntDown ? "No pudimos comprobar tu membresía" : "Necesitas una membresía activa"}
        >
          {tntDown ? (
            <p>Ahora mismo no podemos consultar el sistema del gimnasio para confirmar que eres socio. Vuelve a intentarlo en unos minutos.</p>
          ) : (
            <>
              <p>
                La app de {brand.name} es solo para socios con una membresía activa. Las clases de prueba (demo) y los pases de invitado no
                incluyen la app.
              </p>
              <p>
                Si ya eres socio, entra con Google usando el correo que registraste en recepción, o elige «Entrar con mi correo» y te
                enviaremos un código. Si aun así no puedes, o quieres activar tu membresía, acércate a recepción.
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
