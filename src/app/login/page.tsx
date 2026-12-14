import Link from "next/link";
import { brand } from "@/brand";
import { GateActions, GateBody, GateBrand, GateShell } from "@/components/gate/GateShell";
import { FormError } from "@/components/ui/FormError";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { EMAIL_LOGIN_COOKIE } from "@/domain/emailLogin";
import { authMode, isDevLoginEnabled, safeNextPath } from "@/lib/auth";
import { EMAIL_LOGIN_MESSAGES, getOpenEmailLogin } from "@/server/auth/emailLogin";
import { LINK_REQUIRED_PATH, MEMBERSHIP_BLOCKED_PATH, resolveCurrentUser } from "@/server/users/currentUser";
import { googleLogin } from "./actions";
import { EmailLoginFlow, type OpenEmailLogin } from "./EmailLoginFlow";
import { DevLoginForm, PasswordLoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar" };

const ERRORS: Record<string, string> = {
  AccessDenied: `Necesitas una membresía activa en ${brand.name} para entrar a la app.`,
  Configuration: "El inicio de sesión no está bien configurado en el servidor.",
  OAuthAccountNotLinked: "Ese correo ya tiene una cuenta en la app. Elige «Entrar con mi correo» y te enviaremos un código, o entra con la cuenta de Google que usaste antes.",
  CredentialsSignin: "No pudimos completar el ingreso. Pide un código nuevo e inténtalo otra vez.",
  Verification: "El enlace o el código ya no es válido. Inténtalo de nuevo.",
};

/** The open "Entrar con mi correo" challenge of this browser (cookie id only), to reopen the code step. */
async function openEmailLogin(): Promise<OpenEmailLogin | null> {
  const open = await getOpenEmailLogin((await cookies()).get(EMAIL_LOGIN_COOKIE)?.value).catch(() => null);
  return open ? { ...open, notice: EMAIL_LOGIN_MESSAGES.sent } : null;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next: rawNext, error } = await searchParams;
  const next = safeNextPath(rawNext);
  const mode = authMode();
  const devLogin = isDevLoginEnabled();

  const current = await resolveCurrentUser();
  // Already signed in (or no auth configured in production): nothing to do here.
  if (current.status === "ok" && (mode !== "none" || !devLogin)) redirect(next);
  if (current.status === "no-access") redirect("/sin-invitacion");
  // Signed in but gated by the membership: straight to linking / the blocking screen
  // (development keeps the page so another test user can sign in).
  if (mode !== "none" || !devLogin) {
    if (current.status === "link-required") redirect(LINK_REQUIRED_PATH);
    if (current.status === "membership-blocked") redirect(MEMBERSHIP_BLOCKED_PATH);
  }

  const emailLogin = mode === "google" ? await openEmailLogin() : null;

  return (
    <GateShell>
      <h1 className="sr-only">{brand.name}</h1>
      <GateBody>
        <GateBrand size="lg" />
      </GateBody>

      <GateActions>
        <p className="t-body mb-1 text-center text-muted">
          {mode === "google"
            ? "Entra con Google o con el correo que registraste en TNT"
            : mode === "password"
              ? "Ingresa tu contraseña para continuar"
              : "Inicio de sesión desactivado en este entorno"}
        </p>

        {error && (
          <div className="rounded-control border border-danger/30 bg-danger/10 px-4 py-3">
            <FormError>{ERRORS[error] ?? "No se pudo iniciar sesión. Inténtalo de nuevo."}</FormError>
          </div>
        )}

        {mode === "google" && (
          <form action={googleLogin} className="w-full">
            <input type="hidden" name="next" value={next} />
            {/* Google's light button (white pill, dark label, full-color logo): the screen's primary action. */}
            <button
              type="submit"
              className="btn btn-lg w-full rounded-full bg-ink px-6 text-canvas shadow-card hover:bg-ink-2 active:brightness-95"
            >
              <GoogleIcon /> Continuar con Google
            </button>
          </form>
        )}
        {mode === "google" && <EmailLoginFlow next={next} open={emailLogin} />}
        {mode === "password" && <PasswordLoginForm next={next} />}
        {mode === "none" && devLogin && (
          <>
            <DevLoginForm />
            <Link href="/" className="btn-ghost w-full text-center">
              Seguir como usuario local (propietario)
            </Link>
          </>
        )}
      </GateActions>
    </GateShell>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}
