"use client";

import { Minus, Plus, Save } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { logWorkoutAction } from "@/app/actions";
import { OFFLINE_MESSAGE } from "@/components/training/player/sync";
import { useToast } from "@/components/ui/Toast";
import { earliestLogDate } from "@/domain/logRules";
import { formatDecimal, formatInteger } from "@/lib/formatNumber";

interface SetRow {
  weightKg: string;
  reps: string;
  rpe: string;
}

export interface LogFormProps {
  /** `timed`: a hold whose "reps" are seconds. `tracksSpeed`: treadmill (other cardio is logged by time). */
  exercise: { id: string; name: string; type: "strength" | "cardio"; timed?: boolean; tracksSpeed?: boolean };
  today: string;
  strengthDefaults?: { sets: number; weightKg: number | null; reps: number };
  cardioDefaults?: { durationMin: number; speedKmh: number; inclinePct: number };
}

const toNum = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export function LogForm({ exercise, today, strengthDefaults, cardioDefaults }: LogFormProps) {
  const { show, showAchievements } = useToast();
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(today);
  // One id per submitted content: resending the same form after a lost response finds the saved
  // workout instead of logging it twice. Editing the form in between draws a new id, so the
  // changed values are saved instead of being taken for the earlier attempt.
  const attempt = useRef<{ id: string; payload: string } | null>(null);

  const initialRows = Array.from({ length: strengthDefaults?.sets ?? 3 }, () => ({
    // No extra load (bodyweight): leave the field empty; it saves as 0.
    weightKg: strengthDefaults?.weightKg ? formatDecimal(strengthDefaults.weightKg) : "",
    reps: strengthDefaults?.reps.toString() ?? "",
    rpe: "",
  }));
  const [rows, setRows] = useState<SetRow[]>(initialRows);
  const [cardio, setCardio] = useState({
    durationMin: cardioDefaults ? formatDecimal(cardioDefaults.durationMin) : "",
    speedKmh: cardioDefaults ? formatDecimal(cardioDefaults.speedKmh) : "",
    inclinePct: cardioDefaults ? formatDecimal(cardioDefaults.inclinePct) : "",
    distanceKm: "",
    rpe: "",
  });

  const updateRow = (i: number, patch: Partial<SetRow>) =>
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const base = { performedOn: date };
    const input =
      exercise.type === "strength"
        ? {
            ...base,
            strength: [
              {
                exerciseId: exercise.id,
                sets: rows
                  .filter((r) => r.reps.trim() !== "")
                  .map((r) => ({ weightKg: toNum(r.weightKg) ?? 0, reps: Number(r.reps), rpe: toNum(r.rpe) })),
              },
            ],
          }
        : {
            ...base,
            cardio: [
              {
                exerciseId: exercise.id,
                durationMin: toNum(cardio.durationMin) ?? 0,
                speedKmh: toNum(cardio.speedKmh) ?? 0,
                inclinePct: toNum(cardio.inclinePct) ?? 0,
                distanceKm: toNum(cardio.distanceKm),
                rpe: toNum(cardio.rpe),
              },
            ],
          };

    const payload = JSON.stringify(input);
    if (attempt.current?.payload !== payload) attempt.current = { id: crypto.randomUUID(), payload };
    const clientId = attempt.current.id;

    startTransition(async () => {
      let result: Awaited<ReturnType<typeof logWorkoutAction>>;
      try {
        result = await logWorkoutAction(input, clientId);
      } catch {
        show({ variant: "error", title: "Sin conexión", description: OFFLINE_MESSAGE });
        return;
      }
      if (!result.ok) {
        show({ variant: "error", title: "No se pudo guardar", description: result.error });
        return;
      }
      if (attempt.current?.id === clientId) attempt.current = null;
      if (result.data.alreadySaved) {
        show({ variant: "info", title: "Ya estaba guardado", description: "No se registró dos veces." });
        return;
      }
      show({ variant: "info", title: "Entrenamiento guardado", description: `+${formatInteger(result.data.xpGained)} XP` });
      showAchievements(result.data.unlocked);
    });
  }

  return (
    <form id="registrar" onSubmit={submit} className="card flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="t-label font-sans">Registrar</h2>
        <input
          type="date"
          value={date}
          min={earliestLogDate(today)}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          className="input w-auto py-1 text-sm"
          aria-label="Fecha"
        />
      </div>

      {exercise.type === "strength" ? (
        <>
          <div className="grid grid-cols-[2rem_1fr_1fr_1fr] gap-2 text-center">
            <span className="label">#</span>
            <span className="label">Kg</span>
            <span className="label">{exercise.timed ? "Seg." : "Reps"}</span>
            <span className="label">RPE</span>
            {rows.map((row, i) => (
              <Row key={i} index={i} row={row} timed={exercise.timed ?? false} onChange={(patch) => updateRow(i, patch)} />
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => setRows((r) => [...r, { ...(r[r.length - 1] ?? { weightKg: "", reps: "", rpe: "" }) }])}
            >
              <Plus className="size-4" /> Serie
            </button>
            <button
              type="button"
              className="btn-secondary flex-1"
              disabled={rows.length <= 1}
              onClick={() => setRows((r) => r.slice(0, -1))}
            >
              <Minus className="size-4" /> Quitar
            </button>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Minutos" value={cardio.durationMin} onChange={(v) => setCardio({ ...cardio, durationMin: v })} />
          {exercise.tracksSpeed !== false && (
            <>
              <Field label="Velocidad (km/h)" value={cardio.speedKmh} onChange={(v) => setCardio({ ...cardio, speedKmh: v })} />
              <Field label="Inclinación (%)" value={cardio.inclinePct} onChange={(v) => setCardio({ ...cardio, inclinePct: v })} />
            </>
          )}
          <Field label="Distancia (km)" value={cardio.distanceKm} onChange={(v) => setCardio({ ...cardio, distanceKm: v })} />
          <Field label="RPE (1-10)" value={cardio.rpe} onChange={(v) => setCardio({ ...cardio, rpe: v })} />
        </div>
      )}

      <button type="submit" disabled={pending} className="btn-primary">
        <Save className="size-4" /> {pending ? "Guardando…" : "Guardar"}
      </button>
    </form>
  );
}

function Row({
  index,
  row,
  timed,
  onChange,
}: {
  index: number;
  row: SetRow;
  timed: boolean;
  onChange: (patch: Partial<SetRow>) => void;
}) {
  return (
    <>
      <span className="self-center text-sm text-faint">{index + 1}</span>
      <input
        inputMode="decimal"
        className="input text-center"
        value={row.weightKg}
        placeholder="0"
        aria-label={`Kg serie ${index + 1}`}
        onChange={(e) => onChange({ weightKg: e.target.value })}
      />
      <input
        inputMode="numeric"
        className="input text-center"
        value={row.reps}
        placeholder={timed ? "30" : "10"}
        aria-label={`${timed ? "Segundos" : "Repeticiones"} serie ${index + 1}`}
        onChange={(e) => onChange({ reps: e.target.value })}
      />
      <input
        inputMode="decimal"
        className="input text-center"
        value={row.rpe}
        placeholder="—"
        aria-label={`RPE serie ${index + 1}`}
        onChange={(e) => onChange({ rpe: e.target.value })}
      />
    </>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="label">{label}</span>
      <input inputMode="decimal" className="input" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
