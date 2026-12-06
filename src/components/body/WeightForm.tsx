"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { logBodyWeightAction } from "@/app/cuerpo/actions";
import { useToast } from "@/components/ui/Toast";

/** "Registrar peso": manual weigh-in (kg + date, today by default). */
export function WeightForm({ today, lastKg }: { today: string; lastKg: number | null }) {
  const { show } = useToast();
  const router = useRouter();
  const [weight, setWeight] = useState(lastKg ? String(lastKg) : "");
  const [date, setDate] = useState(today);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const weightKg = Number(weight.replace(",", "."));
        startTransition(async () => {
          const result = await logBodyWeightAction({ weightKg, measuredOn: date });
          if (result.ok) {
            show({ title: `Peso registrado: ${result.data.weightKg} kg`, variant: "info" });
            router.refresh();
          } else {
            show({ title: result.error, variant: "error" });
          }
        });
      }}
    >
      <h2 className="font-semibold">Registrar peso</h2>
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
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
            className="input"
            placeholder="75,5"
          />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="label">Fecha</span>
          <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
        </label>
      </div>
      <button type="submit" disabled={pending} className="btn-primary">
        <Plus className="size-4" /> Registrar peso
      </button>
    </form>
  );
}
