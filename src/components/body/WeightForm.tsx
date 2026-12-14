"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { deleteBodyWeightAction, logBodyWeightAction, updateBodyWeightAction } from "@/app/cuerpo/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { FormError } from "@/components/ui/FormError";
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
 * weigh-in instead (BHC-03). It always renders inside a bottom sheet, so errors show inline (a
 * toast would sit behind the sheet's backdrop).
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
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const weightKg = Number(weight.replace(",", "."));
        setError(null);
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
            setError(result.error);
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
      {error && <FormError>{error}</FormError>}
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
 * confirmation, delete it (BHC-03). `children` is the row's content. `canDelete` is false for the
 * only weigh-in left, which can be corrected but not deleted.
 */
export function WeighInRow({
  entry,
  today,
  label,
  canDelete,
  children,
}: {
  entry: WeighInEntry;
  today: string;
  label: string;
  canDelete: boolean;
  children: React.ReactNode;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const confirmText = useId();
  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // The footer swaps between "Borrar registro" and the confirmation: move focus with it so it
  // never falls back to <body>.
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (confirming ? confirmRef : deleteRef).current?.focus();
  }, [confirming]);
  const toggleConfirm = (next: boolean) => {
    moveFocus.current = true;
    setError(null);
    setConfirming(next);
  };
  const close = () => {
    setOpen(false);
    setConfirming(false);
    setError(null);
  };
  const remove = () =>
    startTransition(async () => {
      setError(null);
      const result = await deleteBodyWeightAction(entry.id);
      if (!result.ok) {
        setError(result.error);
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
        aria-label={`${label}. ${canDelete ? "Corregir o borrar" : "Corregir"}`}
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
            !canDelete ? (
              <p className="t-meta text-center">Es tu único registro de peso: puedes corregirlo, pero no borrarlo.</p>
            ) : confirming ? (
              <div className="flex flex-col gap-2">
                <p id={confirmText} className="t-meta">
                  Se borra de tu historial y tu peso actual pasa a ser el registro más reciente que quede.
                </p>
                {error && <FormError>{error}</FormError>}
                <button
                  ref={confirmRef}
                  type="button"
                  onClick={remove}
                  disabled={pending}
                  aria-describedby={confirmText}
                  className="btn-secondary h-12 w-full text-base text-danger"
                >
                  <Trash2 className="size-4" aria-hidden="true" /> Sí, borrar este registro
                </button>
                <button type="button" onClick={() => toggleConfirm(false)} className="btn-ghost w-full">
                  Cancelar
                </button>
              </div>
            ) : (
              <button ref={deleteRef} type="button" onClick={() => toggleConfirm(true)} className="btn-ghost h-12 w-full text-base text-danger">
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

const SHEET_BUTTON = {
  header: { className: "btn-secondary btn-sm", icon: "size-4", label: "Registrar" },
  primary: { className: "btn-primary w-full", icon: "size-5", label: "Registrar mi peso" },
  inline: { className: "btn-primary w-full", icon: "size-5", label: "Registrar peso" },
} as const;

/**
 * Opens the weigh-in form in a bottom sheet. `header` is the compact header action; `primary`
 * is the large call to action used when there are no weigh-ins yet; `inline` is the full-width
 * button above the weigh-in history (the header one is easy to miss).
 */
export function WeightSheetButton({
  today,
  lastKg,
  variant = "header",
}: {
  today: string;
  lastKg: number | null;
  variant?: keyof typeof SHEET_BUTTON;
}) {
  const [open, setOpen] = useState(false);
  const look = SHEET_BUTTON[variant];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={look.className} aria-haspopup="dialog">
        <Plus className={look.icon} aria-hidden="true" />
        {look.label}
      </button>
      {open && (
        <BottomSheet title="Registrar peso" onClose={() => setOpen(false)}>
          <WeightForm today={today} lastKg={lastKg} onSaved={() => setOpen(false)} />
        </BottomSheet>
      )}
    </>
  );
}
