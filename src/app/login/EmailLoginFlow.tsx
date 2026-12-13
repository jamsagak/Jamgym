"use client";

import { Mail, MailCheck } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { FormError } from "@/components/ui/FormError";
import { cancelEmailLoginAction, resendEmailLoginAction, startEmailLoginAction, verifyEmailLoginAction, type EmailCodeSent } from "./actions";

type Step = "closed" | "email" | "code";
/** Which action the running transition belongs to, so only the clicked button shows it. */
type Busy = "send" | "verify" | "resend" | "cancel";

/** The resend deadline (epoch ms) and the client time it was set at. */
interface Deadline {
  at: number;
  from: number;
}

export interface OpenEmailLogin {
  maskedDestination: string;
  resendAt: string;
  notice: string;
}

/**
 * Seconds left until `deadline.at`, ticking every second while positive. The last tick can
 * be older than the deadline itself (a previous countdown, or the mount), so the count
 * starts from when the deadline was set: a new deadline never flashes an inflated time.
 */
function useSecondsUntil({ at, from }: Deadline): number {
  const [tick, setTick] = useState(from);
  useEffect(() => {
    if (at <= Date.now()) return;
    const timer = setInterval(() => {
      setTick(Date.now());
      if (Date.now() >= at) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [at]);
  return Math.max(0, Math.ceil((at - Math.max(tick, from)) / 1000));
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
  const [resendAt, setResendAt] = useState<Deadline>(() => ({ at: open ? Date.parse(open.resendAt) : 0, from: Date.now() }));
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<Busy | null>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const resendIn = useSecondsUntil(resendAt);
  const noticeId = useId();
  const destinationId = useId();
  const isBusy = (action: Busy) => pending && busy === action;
  const run = (action: Busy, task: () => Promise<void>) => {
    setBusy(action);
    startTransition(task);
  };
  // Focus follows the step, but not on the first render of a reopened code step (no surprise scroll).
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (step === "closed") openButton.current?.focus();
    if (step === "email") emailInput.current?.focus();
    if (step === "code") codeInput.current?.focus();
  }, [step]);

  const codeSent = (data: EmailCodeSent) => {
    setMasked(data.maskedDestination);
    setNotice(data.notice);
    setResendAt({ at: Date.parse(data.resendAt), from: Date.now() });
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
        <button ref={openButton} type="button" className="btn-secondary btn-lg w-full" onClick={() => setStep("email")}>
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
          run("send", async () => {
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
          {isBusy("send") ? "Enviando…" : "Enviar código"}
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
        run("verify", async () => {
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
      {/* Mounted already filled, so a live region alone may stay silent: the code input,
          which takes focus, names the notice and the address through aria-describedby. */}
      {notice && (
        <p id={noticeId} className="t-body text-muted" role="status">
          {notice}
        </p>
      )}
      {masked && (
        <p id={destinationId} className="t-meta">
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
          // No maxLength: the browser would cut a pasted " 123456" or "Tu código es 123456"
          // before the digits are picked out here.
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          aria-label="Código de 6 dígitos"
          aria-describedby={[notice ? noticeId : null, masked ? destinationId : null].filter(Boolean).join(" ") || undefined}
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <FormError>{error}</FormError>}
      <button type="submit" className="btn-primary btn-lg w-full" disabled={pending || otp.length !== 6}>
        {isBusy("verify") ? "Comprobando…" : "Entrar"}
      </button>
      <div className="-mt-1 flex flex-col gap-1">
        <button
          type="button"
          className="btn-ghost w-full"
          disabled={pending || resendIn > 0}
          onClick={() =>
            run("resend", async () => {
              setError(null);
              const result = await resendEmailLoginAction();
              if (!result.ok) return result.restart ? backToEmail(result.error) : setError(result.error);
              codeSent(result.data);
              codeInput.current?.focus();
            })
          }
        >
          {isBusy("resend") ? "Enviando…" : resendIn > 0 ? `Reenviar código en ${formatWait(resendIn)}` : "Reenviar código"}
        </button>
        <button
          type="button"
          className="btn-ghost w-full"
          disabled={pending}
          onClick={() =>
            run("cancel", async () => {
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
