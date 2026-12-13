"use client";

import { Mail, MailCheck } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { FormError } from "@/components/ui/FormError";
import { cancelEmailLoginAction, resendEmailLoginAction, startEmailLoginAction, verifyEmailLoginAction, type EmailCodeSent } from "./actions";

type Step = "closed" | "email" | "code";

export interface OpenEmailLogin {
  maskedDestination: string;
  resendAt: string;
  notice: string;
}

/** Seconds left until `at` (epoch ms), ticking every second while positive. */
function useSecondsUntil(at: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (at <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= at) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [at]);
  return Math.max(0, Math.ceil((at - now) / 1000));
}

const formatWait = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * "Entrar con mi correo": for TNT members without a Google account. Step 1 asks for the
 * email (always the same neutral answer, member or not); step 2 takes the 6-digit code TNT
 * emailed. The email and the code are sent only in server action bodies; the browser keeps
 * just an httpOnly cookie with a random id.
 */
export function EmailLoginFlow({ next, open }: { next: string; open: OpenEmailLogin | null }) {
  const [step, setStep] = useState<Step>(open ? "code" : "closed");
  const [email, setEmail] = useState("");
  const [masked, setMasked] = useState(open?.maskedDestination ?? "");
  const [notice, setNotice] = useState<string | null>(open?.notice ?? null);
  const [resendAt, setResendAt] = useState(() => (open ? Date.parse(open.resendAt) : 0));
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const resendIn = useSecondsUntil(resendAt);
  // Focus follows the step, but not on the first render of a reopened code step (no surprise scroll).
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (step === "email") emailInput.current?.focus();
    if (step === "code") codeInput.current?.focus();
  }, [step]);

  const codeSent = (data: EmailCodeSent) => {
    setMasked(data.maskedDestination);
    setNotice(data.notice);
    setResendAt(Date.parse(data.resendAt));
    setOtp("");
    setStep("code");
  };

  const backToEmail = (message: string | null) => {
    setOtp("");
    setNotice(null);
    setError(message);
    setStep("email");
  };

  if (step === "closed") {
    return (
      <>
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-hairline" />
          <span className="t-meta text-dim">o</span>
          <span className="h-px flex-1 bg-hairline" />
        </div>
        <button type="button" className="btn-secondary btn-lg w-full" onClick={() => setStep("email")}>
          <Mail className="size-5" aria-hidden="true" /> Entrar con mi correo
        </button>
      </>
    );
  }

  if (step === "email") {
    return (
      <form
        className="card flex w-full flex-col gap-4 p-5"
        aria-labelledby="email-login-title"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            setError(null);
            const result = await startEmailLoginAction(email);
            if (!result.ok) return setError(result.error);
            codeSent(result.data);
          });
        }}
      >
        <div className="flex flex-col gap-1">
          <h2 id="email-login-title" className="t-headline text-lg">
            Ingresa tu correo
          </h2>
          <p className="t-meta">Usa el correo que registraste en TNT. Te enviaremos un código de 6 dígitos para entrar.</p>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="label">Correo</span>
          <input
            ref={emailInput}
            className="input"
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
          />
        </label>
        {error && <FormError>{error}</FormError>}
        <button type="submit" className="btn-primary btn-lg w-full" disabled={pending || !email.trim()}>
          {pending ? "Enviando…" : "Enviar código"}
        </button>
        <button
          type="button"
          className="btn-ghost -mt-1 w-full"
          disabled={pending}
          onClick={() => {
            setError(null);
            setStep("closed");
          }}
        >
          Volver
        </button>
      </form>
    );
  }

  return (
    <form
      className="card flex w-full flex-col gap-4 p-5"
      aria-labelledby="email-code-title"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await verifyEmailLoginAction({ otp, next });
          // Success redirects (the action never returns ok).
          if (result.ok) return;
          if (result.restart) return backToEmail(result.error);
          setOtp("");
          setError(result.error);
          codeInput.current?.focus();
        });
      }}
    >
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-tint text-accent ring-1 ring-brand-line">
          <MailCheck className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <h2 id="email-code-title" className="t-headline text-lg">
          Escribe el código de 6 dígitos
        </h2>
      </div>
      {notice && (
        <p className="t-body text-muted" role="status">
          {notice}
        </p>
      )}
      {masked && (
        <p className="t-meta">
          Correo: <span className="font-semibold text-ink">{masked}</span>
        </p>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="label">Código</span>
        <input
          ref={codeInput}
          className="input num h-14 text-center text-2xl tracking-[0.5em]"
          name="otp"
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          aria-label="Código de 6 dígitos"
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <FormError>{error}</FormError>}
      <button type="submit" className="btn-primary btn-lg w-full" disabled={pending || otp.length !== 6}>
        {pending ? "Comprobando…" : "Entrar"}
      </button>
      <div className="-mt-1 flex flex-col gap-1">
        <button
          type="button"
          className="btn-ghost w-full"
          disabled={pending || resendIn > 0}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const result = await resendEmailLoginAction();
              if (!result.ok) return result.restart ? backToEmail(result.error) : setError(result.error);
              codeSent(result.data);
              codeInput.current?.focus();
            })
          }
        >
          {resendIn > 0 ? `Reenviar código en ${formatWait(resendIn)}` : "Reenviar código"}
        </button>
        <button
          type="button"
          className="btn-ghost w-full"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await cancelEmailLoginAction();
              backToEmail(null);
            })
          }
        >
          Usar otro correo
        </button>
      </div>
    </form>
  );
}
