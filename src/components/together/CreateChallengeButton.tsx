"use client";

import { Flag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createChallengeAction } from "@/app/juntos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { CHALLENGE_WEEK_OPTIONS, CHALLENGE_XP_PER_WEEK } from "@/domain/together";

/** "Retar": challenge a friend to follow their own plan for 2 or 4 weeks in a row. */
export function CreateChallengeButton({
  username,
  displayName,
  label = "Retar",
  className = "btn-secondary flex-1",
}: {
  username: string;
  displayName: string;
  label?: string;
  className?: string;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState<number>(CHALLENGE_WEEK_OPTIONS[0]);
  const [pending, startTransition] = useTransition();

  const create = () =>
    startTransition(async () => {
      const result = await createChallengeAction(username, weeks);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Reto enviado", description: `Empieza el lunes si ${displayName} lo acepta.`, variant: "info" });
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Flag className="size-4" /> {label}
      </button>
      {open && (
        <BottomSheet
          title={`Retar a ${displayName}`}
          subtitle="Cada uno cumple su propio plan: los días de su rutina, cada semana. No hay ganador ni perdedor."
          onClose={() => setOpen(false)}
          footer={
            <button type="button" className="btn-primary w-full" disabled={pending} onClick={create}>
              <Flag className="size-4" /> Enviar reto
            </button>
          }
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="label">Duración</p>
              <div role="radiogroup" aria-label="Duración del reto" className="grid grid-cols-2 gap-2">
                {CHALLENGE_WEEK_OPTIONS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={weeks === w}
                    onClick={() => setWeeks(w)}
                    className={`rounded-control border px-3 py-3 text-center transition duration-(--dur-fast) ${
                      weeks === w ? "border-brand-strong bg-brand/10 text-ink" : "border-hairline bg-raised text-ink-2 hover:bg-overlay"
                    }`}
                  >
                    <span className="block font-semibold">{w} semanas</span>
                    <span className="num block text-xs text-muted">+{w * CHALLENGE_XP_PER_WEEK} XP al cumplirlo</span>
                  </button>
                ))}
              </div>
            </div>
            <p className="t-meta">
              Empieza el lunes después de que acepte. Tu objetivo semanal son los días de tu rutina actual. {displayName} verá si cumples
              cada semana y tu objetivo solo si compartes tus entrenamientos y tu rutina.
            </p>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
