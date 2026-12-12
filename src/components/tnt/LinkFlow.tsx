"use client";

import { BadgeCheck, MailCheck, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  cancelOtpChallengeAction,
  confirmEmailLinkAction,
  dismissLinkPromptAction,
  startOtpChallengeAction,
  verifyOtpChallengeAction,
} from "@/app/vincular/actions";
import { FormError } from "@/components/ui/FormError";
import { useToast } from "@/components/ui/Toast";
import { DOCUMENT_TYPE_LABELS, DOCUMENT_TYPES, type DocumentType } from "@/domain/tntLink";
import type { LinkSuggestion } from "@/server/tnt/links";

type Step = "confirm" | "form" | "otp";

/**
 * Linking flow: "¿Eres tú?" when the email matched a TNT member, else (or after "No
 * soy yo") member code + document → 6-digit code emailed by TNT. The document number
 * lives only in this form until it is sent; it is cleared right after.
 */
export function LinkFlow({ suggestion, openChallenge, notice }: { suggestion: LinkSuggestion | null; openChallenge: string | null; notice: string | null }) {
  const router = useRouter();
  const { show } = useToast();
  const [step, setStep] = useState<Step>(openChallenge ? "otp" : suggestion ? "confirm" : "form");
  const [masked, setMasked] = useState(openChallenge ?? "");
  const [code, setCode] = useState("");
  const [documentType, setDocumentType] = useState<DocumentType>("dni");
  const [documentNumber, setDocumentNumber] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Back on the form to get another code: the document number must be typed again.
  const [restarted, setRestarted] = useState(false);
  const [pending, startTransition] = useTransition();

  /** The QR promise only when the gate lets the member in; otherwise the blocking screen explains why. */
  const linked = ({ membershipAllowed }: { membershipAllowed: boolean }) => {
    if (membershipAllowed) {
      show({ variant: "info", title: "Membresía vinculada", description: "Ya tienes tu QR de acceso y tu membresía en la app." });
      router.push("/membresia");
    } else {
      show({ variant: "info", title: "Cuenta vinculada" });
      router.replace("/membresia-no-vigente");
    }
    router.refresh();
  };

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      await fn();
    });

  if (step === "confirm" && suggestion) {
    return (
      <section className="card flex flex-col items-center gap-4 text-center">
        <div className="flex size-16 items-center justify-center rounded-full bg-brand/15 text-accent">
          <UserRound className="size-8" />
        </div>
        <h2 className="text-2xl font-bold">¿Eres tú?</h2>
        <p className="text-lg">
          <span className="font-semibold">
            {suggestion.firstName} {suggestion.lastInitial ? `${suggestion.lastInitial}.` : ""}
          </span>{" "}
          · <span className="text-muted">{suggestion.homeGymName}</span>
        </p>
        <p className="text-sm text-muted">Tu email de Google coincide con un socio de TNT. Vincúlalo para ver tu membresía y tu QR de acceso.</p>
        {error && <FormError>{error}</FormError>}
        <button
          type="button"
          className="btn-primary h-12 w-full"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const result = await confirmEmailLinkAction();
              if (!result.ok) return setError(result.error);
              linked(result.data);
            })
          }
        >
          <BadgeCheck className="size-5" /> Sí, soy yo
        </button>
        <button
          type="button"
          className="btn-secondary h-12 w-full"
          disabled={pending}
          onClick={() =>
            run(async () => {
              await dismissLinkPromptAction();
              setStep("form");
            })
          }
        >
          No soy yo
        </button>
      </section>
    );
  }

  if (step === "otp") {
    return (
      <form
        className="card flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const result = await verifyOtpChallengeAction(otp);
            if (!result.ok) return setError(result.error);
            linked(result.data);
          });
        }}
      >
        <MailCheck className="size-8 text-accent" />
        <h2 className="text-xl font-bold">Revisa tu correo</h2>
        <p className="text-sm text-ink-2">
          TNT envió un código de 6 dígitos a <span className="font-semibold">{masked}</span>.
        </p>
        <label className="flex flex-col gap-1.5">
          <span className="label">Código</span>
          <input
            className="input h-14 text-center text-2xl tracking-[0.5em] num"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            aria-label="Código de 6 dígitos"
          />
        </label>
        {error && <FormError>{error}</FormError>}
        <button type="submit" className="btn-primary h-12" disabled={pending || otp.length !== 6}>
          {pending ? "Comprobando…" : "Vincular"}
        </button>
        <button
          type="button"
          className="text-sm text-muted underline"
          onClick={() =>
            run(async () => {
              await cancelOtpChallengeAction();
              setOtp("");
              setRestarted(true);
              setStep("form");
            })
          }
        >
          Volver a introducir mis datos
        </button>
      </form>
    );
  }

  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const result = await startOtpChallengeAction({ code, documentType, documentNumber });
          // The document number is not kept once sent.
          setDocumentNumber("");
          if (!result.ok) return setError(result.error);
          setMasked(result.data.maskedDestination);
          setStep("otp");
        });
      }}
    >
      <h2 className="text-xl font-bold">Vincula con tu código de socio</h2>
      {notice && <p className="text-sm text-warning">{notice}</p>}
      {restarted && <p className="text-sm text-warning">Escribe de nuevo tu documento para recibir otro código.</p>}
      <p className="text-sm text-muted">Te enviaremos un código al email que tienes registrado en TNT.</p>
      <label className="flex flex-col gap-1.5">
        <span className="label">Código de socio</span>
        <input
          className="input h-12 uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Aparece en tu carné"
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={24}
          required
        />
      </label>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="label">Documento</span>
          <select className="input h-12" value={documentType} onChange={(e) => setDocumentType(e.target.value as DocumentType)}>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label">Número</span>
          <input
            className="input h-12 num"
            value={documentNumber}
            onChange={(e) => setDocumentNumber(e.target.value)}
            inputMode={documentType === "dni" ? "numeric" : "text"}
            autoComplete="off"
            maxLength={16}
            required
          />
        </label>
      </div>
      {error && <FormError>{error}</FormError>}
      <button type="submit" className="btn-primary h-12" disabled={pending || !code.trim() || !documentNumber.trim()}>
        {pending ? "Enviando…" : "Enviarme el código"}
      </button>
      <p className="text-xs text-faint">Tu documento solo se usa para que TNT te identifique: la app no lo guarda.</p>
    </form>
  );
}
