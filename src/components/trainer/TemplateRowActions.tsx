"use client";

import { Copy, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteTemplateAction, duplicateTemplateAction } from "@/app/entrenador/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

/** Duplicate (any visible template) and delete (own templates, after a confirmation). */
export function TemplateRowActions({ id, name, mine }: { id: string; name: string; mine: boolean }) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);

  const duplicate = () =>
    startTransition(async () => {
      const result = await duplicateTemplateAction(id);
      if (!result.ok) return show({ variant: "error", title: result.error });
      show({ variant: "info", title: "Plantilla duplicada", description: `${name} (copia)` });
      router.push(`/entrenador/plantillas/${result.data.id}`);
    });

  const remove = () =>
    startTransition(async () => {
      const result = await deleteTemplateAction(id);
      if (!result.ok) return show({ variant: "error", title: result.error });
      setConfirming(false);
      show({ variant: "info", title: "Plantilla eliminada", description: name });
      router.push("/entrenador/plantillas");
      router.refresh();
    });

  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" disabled={pending} onClick={duplicate} aria-label={`Duplicar ${name}`} className="flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-raised">
        <Copy className="size-4" />
      </button>
      {mine && (
        <button
          type="button"
          disabled={pending}
          onClick={() => setConfirming(true)}
          aria-label={`Eliminar ${name}`}
          className="flex size-10 items-center justify-center rounded-xl text-danger hover:bg-raised"
        >
          <Trash2 className="size-4" />
        </button>
      )}
      {confirming && (
        <BottomSheet title={`¿Eliminar «${name}»?`} subtitle="Las rutinas que ya enviaste con ella no cambian." onClose={() => setConfirming(false)}>
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-primary h-12 bg-danger text-canvas hover:bg-danger/85" disabled={pending} onClick={remove}>
              <Trash2 className="size-4" /> Eliminar plantilla
            </button>
            <button type="button" className="btn-secondary h-12" onClick={() => setConfirming(false)}>
              Mantener
            </button>
          </div>
        </BottomSheet>
      )}
    </div>
  );
}
