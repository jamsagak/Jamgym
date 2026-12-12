import { MailQuestion } from "lucide-react";
import Link from "next/link";
import { auth } from "@/auth";
import { authSecret } from "@/lib/auth";
import { logout } from "../login/actions";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sin invitación" };

/** Public page for Google accounts that are not invited (or whose invitation was removed). */
export default async function NotInvitedPage() {
  const session = authSecret() ? await auth() : null;
  return (
    <main className="flex min-h-[80dvh] flex-col items-center justify-center gap-5 text-center">
      <div className="rounded-2xl bg-warning/15 p-4 text-warning">
        <MailQuestion className="size-10" />
      </div>
      <h1 className="text-2xl font-bold">Tu cuenta no tiene invitación</h1>
      <p className="max-w-sm text-sm text-muted">
        La app de {brand.name} es privada y solo pueden entrar las personas invitadas. Pídele a quien te habló de la app que te invite con
        tu email de Google y vuelve a intentarlo.
      </p>
      {session ? (
        <form action={logout} className="w-full max-w-sm">
          <button type="submit" className="btn-secondary w-full">
            Cerrar sesión y probar con otra cuenta
          </button>
        </form>
      ) : (
        <Link href="/login" className="btn-secondary w-full max-w-sm">
          Volver a intentarlo
        </Link>
      )}
    </main>
  );
}
