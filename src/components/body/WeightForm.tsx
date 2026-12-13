"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteBodyWeightAction, logBodyWeightAction, updateBodyWeightAction } from "@/app/cuerpo/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { formatDecimal } from "@/lib/formatNumber";

/** A weigh-in of the history, to correct or delete. */
export interface WeighInEntry {
  id: string;
  weightKg: number;
  measuredOn: string;
}

/**
 * "Registrar peso": manual weigh-in (kg + date, today by default). With `entry` it corrects that
 * weigh-in instead (BHC-03).
 */
export function WeightForm({
  today,
  lastKg,
  onSaved,
  entry,
}: {
  today: string;
  lastKg: number | null;
  onSaved?: () => void;
  entry?: WeighInEntry;
}) {
  const { show } = useToast();
  const router = useRouter();
  const initial = entry?.weightKg ?? lastKg;
  const [weight, setWeight] = useState(initial ? formatDecimal(initial).replace(/\./g, "") : "");
  const [date, setDate] = useState(entry?.measuredOn ?? today);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const weightKg = Number(weight.replace(",", "."));
        startTransition(async () => {
          const result = entry
            ? await updateBodyWeightAction({ id: entry.id, weightKg, measuredOn: date })
            : await logBodyWeightAction({ weightKg, measuredOn: date });
          if (result.ok) {
            show({
              title: `${entry ? "Peso corregido" : "Peso registrado"}: ${formatDecimal(result.data.weightKg)} kg`,
              variant: "info",
            });
            router.refresh();
            onSaved?.();
          } else {
            show({ title: result.error, variant: "error" });
          }
        });
      }}
    >
      <div className="flex gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="label">Peso (kg)</span>
          <input
            type="text"
            inputMode="decimal"
            pattern="[0-9]{2,3}([.,][0-9]{1,2})?"
            title="Un peso entre 20 y 400 kg, por ejemplo 75,5"
            required
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            className="input num"
            placeholder="75,5"
          />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="label">Fecha</span>
          <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary btn-lg w-full">
        {entry ? (
          "Guardar cambios"
        ) : (
          <>
            <Plus className="size-5" aria-hidden="true" /> Registrar peso
          </>
        )}
      </button>
    </form>
  );
}

/**
 * One row of the weigh-in history as a button: it opens the weigh-in to correct it or, after a
 * confirmation, delete it (BHC-03). `children` is the row's content.
 */
export function WeighInRow({ entry, today, label, children }: { entry: WeighInEntry; today: string; label: string; children: React.ReactNode }) {
  const { show } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const close = () => {
    setOpen(false);
    setConfirming(false);
  };
  const remove = () =>
    startTransition(async () => {
      const result = await deleteBodyWeightAction(entry.id);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Registro de peso borrado", variant: "info" });
      router.refresh();
      close();
    });
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`${label}. Corregir o borrar`}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-raised active:bg-raised"
      >
        {children}
        <Pencil className="size-4 shrink-0 text-muted" aria-hidden="true" />
      </button>
      {open && (
        <BottomSheet
          title="Corregir registro"
          subtitle={label}
          onClose={close}
          footer={
            confirming ? (
              <div className="flex flex-col gap-2">
                <p className="t-meta">Se borra de tu historial y tu peso actual pasa a ser el registro más reciente que quede.</p>
                <button type="button" onClick={remove} disabled={pending} className="btn-secondary h-12 w-full text-base text-danger">
                  <Trash2 className="size-4" aria-hidden="true" /> Sí, borrar este registro
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="btn-ghost w-full">
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} className="btn-ghost h-12 w-full text-base text-danger">
                <Trash2 className="size-4" aria-hidden="true" /> Borrar registro
              </button>
            )
          }
        >
          <WeightForm today={today} lastKg={entry.weightKg} entry={entry} onSaved={close} />
        </BottomSheet>
      )}
    </>
  );
}

/**
 * Opens the weigh-in form in a bottom sheet. `header` is the compact header action; `primary`
 * is the large call to action used when there are no weigh-ins yet.
 */
export function WeightSheetButton({
  today,
  lastKg,
  variant = "header",
}: {
  today: string;
  lastKg: number | null;
  variant?: "header" | "primary";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={variant === "primary" ? "btn-primary w-full" : "btn-secondary btn-sm"}
        aria-haspopup="dialog"
      >
        <Plus className={variant === "primary" ? "size-5" : "size-4"} aria-hidden="true" />
        {variant === "primary" ? "Registrar mi peso" : "Registrar"}
      </button>
      {open && (
        <BottomSheet title="Registrar peso" onClose={() => setOpen(false)}>
          <WeightForm today={today} lastKg={lastKg} onSaved={() => setOpen(false)} />
        </BottomSheet>
      )}
    </>
  );
}
