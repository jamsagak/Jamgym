"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { logBodyWeightAction } from "@/app/cuerpo/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";

/** "Registrar peso": manual weigh-in (kg + date, today by default). */
export function WeightForm({ today, lastKg, onSaved }: { today: string; lastKg: number | null; onSaved?: () => void }) {
  const { show } = useToast();
  const router = useRouter();
  const [weight, setWeight] = useState(lastKg ? String(lastKg) : "");
  const [date, setDate] = useState(today);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const weightKg = Number(weight.replace(",", "."));
        startTransition(async () => {
          const result = await logBodyWeightAction({
            weightKg,
            measuredOn: date,
          });
          if (result.ok) {
            show({
              title: `Peso registrado: ${result.data.weightKg} kg`,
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
            type="number"
            inputMode="decimal"
            step="0.1"
            min="20"
            max="400"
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
        <Plus className="size-5" aria-hidden="true" /> Registrar peso
      </button>
    </form>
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
      {/* Portal: the primary button sits inside the hero card, whose isolated stacking context would trap the sheet. */}
      {open &&
        createPortal(
          <BottomSheet title="Registrar peso" onClose={() => setOpen(false)}>
            <WeightForm today={today} lastKg={lastKg} onSaved={() => setOpen(false)} />
          </BottomSheet>,
          document.body,
        )}
    </>
  );
}
