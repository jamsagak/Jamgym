"use client";

import { SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startNewCoachConversationAction } from "@/app/coach/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

/** Coach header → "Nueva conversación": confirms, then starts an empty chat. */
export function NewConversationButton() {
  const router = useRouter();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const start = () =>
    startTransition(async () => {
      const result = await startNewCoachConversationAction();
      if (!result.ok) {
        show({ variant: "error", title: result.error });
        return;
      }
      setConfirming(false);
      router.refresh();
    });

  return (
    <>
      <button type="button" onClick={() => setConfirming(true)} className="btn-icon hit-44 ml-auto size-10" aria-label="Nueva conversación">
        <SquarePen className="size-5" aria-hidden="true" />
      </button>
      {confirming && (
        <BottomSheet
          title="¿Empezar una conversación nueva?"
          subtitle="El chat queda vacío. El coach sigue conociendo tu perfil, tu rutina y tus entrenamientos. Los mensajes de más de 90 días se borran solos."
          onClose={() => setConfirming(false)}
        >
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-primary h-12" disabled={pending} onClick={start}>
              <SquarePen className="size-4" aria-hidden="true" /> {pending ? "Empezando…" : "Nueva conversación"}
            </button>
            <button type="button" className="btn-neutral h-12" onClick={() => setConfirming(false)}>
              Cancelar
            </button>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
