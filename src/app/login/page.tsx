import Link from "next/link";
import { brand } from "@/brand";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { FormError } from "@/components/ui/FormError";
import { redirect } from "next/navigation";
import { authMode, isDevLoginEnabled, safeNextPath } from "@/lib/auth";
import { LINK_REQUIRED_PATH, MEMBERSHIP_BLOCKED_PATH, resolveCurrentUser } from "@/server/users/currentUser";
import { googleLogin } from "./actions";
import { DevLoginForm, PasswordLoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrar" };

const ERRORS: Record<string, string> = {
  AccessDenied: `Tu cuenta no tiene invitación para usar ${brand.name}.`,
  Configuration: "El inicio de sesión no está bien configurado en el servidor.",
};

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

  return (
    <main className="flex min-h-[80dvh] flex-col items-center justify-center gap-8">
      <div className="flex flex-col items-center gap-6 text-center">
        <h1 className="sr-only">{brand.name}</h1>
        <BrandLogo width={220} tagline />
        <p className="text-sm text-muted">
          {mode === "google"
            ? "Entra con tu cuenta de Google para continuar"
            : mode === "password"
              ? "Introduce tu contraseña para continuar"
              : "Inicio de sesión desactivado en este entorno"}
        </p>
      </div>

      {error && (
        <div className="card w-full max-w-sm border-danger/40">
          <FormError>{ERRORS[error] ?? "No se pudo iniciar sesión. Inténtalo de nuevo."}</FormError>
        </div>
      )}

      {mode === "google" && (
        <form action={googleLogin} className="w-full max-w-sm">
          <input type="hidden" name="next" value={next} />
          <button type="submit" className="btn-primary w-full">
            <GoogleIcon /> Continuar con Google
          </button>
        </form>
      )}
      {mode === "password" && <PasswordLoginForm next={next} />}
      {mode === "none" && devLogin && (
        <>
          <DevLoginForm />
          <Link href="/" className="text-sm text-muted hover:text-ink">
            Seguir como usuario local (propietario)
          </Link>
        </>
      )}
    </main>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  );
}
