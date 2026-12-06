"use client";

import { ArrowLeftRight, BookmarkPlus, SkipForward, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getTodayTrainingPlanAction, saveRoutineDayAction } from "@/app/actions";
import { BottomSheet, SheetAction } from "@/components/routine/BottomSheet";
import { ExercisePicker } from "@/components/routine/ExercisePicker";
import { useToast } from "@/components/ui/Toast";
import { applySessionChanges, RoutineEditError, withReplacement, type SessionChange } from "@/domain/routineEdit";
import type { ExercisePickerData, PickerExercise } from "@/server/routines/editor";
import type { TrainingItem, TrainingPlan } from "@/server/training/service";

/** A today-only change; `saved` once it was also written to the routine. */
export interface TodayChange {
  change: SessionChange;
  saved: boolean;
}

const storageKey = (plan: Pick<TrainingPlan, "date" | "dayOfWeek">) => `jamgym:training-today:${plan.date}:${plan.dayOfWeek}`;

function readStored(plan: TrainingPlan): SessionChange[] {
  try {
    const raw = window.localStorage.getItem(storageKey(plan));
    const parsed = raw ? (JSON.parse(raw) as { routineId?: string; changes?: SessionChange[] }) : null;
    return parsed?.routineId === plan.routineId && Array.isArray(parsed.changes) ? parsed.changes : [];
  } catch {
    return [];
  }
}

function writeStored(plan: TrainingPlan, changes: SessionChange[]) {
  try {
    if (changes.length) window.localStorage.setItem(storageKey(plan), JSON.stringify({ routineId: plan.routineId, changes }));
    else window.localStorage.removeItem(storageKey(plan));
  } catch {
    // Storage unavailable: the changes just don't survive a reload.
  }
}

const unsaved = (changes: TodayChange[]) => changes.filter((c) => !c.saved).map((c) => c.change);

/**
 * Today-only replacements and skips in the player's preview. The routine is not
 * touched: the plan is rebuilt on the server for the changed exercise list, and the
 * changes survive a reload (localStorage) until the session starts. Each change can
 * also be saved to the routine ("Guardar el cambio en mi rutina").
 */
export function useTodayChanges(initialPlan: TrainingPlan, picker: ExercisePickerData) {
  const { show } = useToast();
  const [plan, setPlan] = useState(initialPlan);
  const [changes, setChanges] = useState<TodayChange[]>([]);
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(picker.catalog.map((c) => [c.id, c])), [picker.catalog]);

  /** Rebuilds the plan for `next` (unsaved changes on top of `base`) and commits both on success. */
  const commit = useCallback(
    async (next: TodayChange[], base: TrainingPlan) => {
      let exercises;
      try {
        exercises = applySessionChanges(base.routineExercises, unsaved(next));
      } catch (error) {
        if (error instanceof RoutineEditError) show({ variant: "error", title: error.message });
        else throw error;
        return false;
      }
      setBusy(true);
      const result = await getTodayTrainingPlanAction(base.dayOfWeek, exercises);
      setBusy(false);
      if (!result.ok) {
        show({ variant: "error", title: "No se pudo cambiar el ejercicio", description: result.error });
        return false;
      }
      setPlan(result.data);
      setChanges(next);
      writeStored(result.data, unsaved(next));
      return true;
    },
    [show],
  );

  // Restore today-only changes made before a reload (once: later server refreshes keep the local state).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const stored = readStored(initialPlan);
    if (stored.length) void commit(stored.map((change) => ({ change, saved: false })), initialPlan);
  }, [initialPlan, commit]);

  const replace = (item: TrainingItem, next: PickerExercise) =>
    commit(
      // Saved changes are already part of the routine; only unsaved ones are rewritten.
      [
        ...changes.filter((c) => c.saved),
        ...withReplacement(unsaved(changes), item.exerciseId, item.type, next).map((change) => ({ change, saved: false })),
      ],
      plan,
    );

  const skip = (item: TrainingItem) => {
    // Skipping a replacement for today: drop the replacement and skip the routine's exercise.
    const replaced = changes.find((c) => !c.saved && c.change.kind === "replace" && c.change.to.id === item.exerciseId);
    const exerciseId = replaced?.change.kind === "replace" ? replaced.change.fromId : item.exerciseId;
    return commit([...changes.filter((c) => c !== replaced), { change: { kind: "skip", exerciseId }, saved: false }], plan);
  };

  const undo = (entry: TodayChange) => commit(changes.filter((c) => c !== entry), plan);

  const saveToRoutine = async (entry: TodayChange) => {
    let exercises;
    try {
      exercises = applySessionChanges(plan.routineExercises, [entry.change]);
    } catch (error) {
      if (error instanceof RoutineEditError) show({ variant: "error", title: error.message });
      else throw error;
      return;
    }
    setBusy(true);
    const result = await saveRoutineDayAction({ routineId: plan.routineId, dayOfWeek: plan.dayOfWeek, title: plan.title, exercises });
    setBusy(false);
    if (!result.ok) {
      show({ variant: "error", title: "No se pudo guardar en tu rutina", description: result.error });
      return;
    }
    const routineExercises = result.data.exercises.map(({ exerciseId, sets, repMin, repMax }) => ({ exerciseId, sets, repMin, repMax }));
    const next = changes.map((c) => (c === entry ? { ...c, saved: true } : c));
    setPlan((p) => ({ ...p, routineExercises }));
    setChanges(next);
    writeStored(plan, unsaved(next));
    show({ variant: "info", title: "Guardado en tu rutina", description: `${plan.dayName}: a partir de ahora será así.` });
  };

  /** The change behind an item of today's list (a replacement), if any. */
  const changeFor = (item: TrainingItem) =>
    changes.find((c) => c.change.kind === "replace" && c.change.to.id === item.exerciseId) ?? null;

  const skipped = changes.filter((c) => c.change.kind === "skip");
  const nameOf = (id: string) => byId.get(id)?.name ?? "Ejercicio";
  const clearStored = () => writeStored(plan, []);

  return { plan, changes, skipped, busy, replace, skip, undo, saveToRoutine, changeFor, nameOf, clearStored, picker };
}

export type TodayChangesApi = ReturnType<typeof useTodayChanges>;

/** "…" menu of an exercise in the preview, and the alternatives picker it opens. */
export function ExerciseMenu({ today, item, onClose }: { today: TodayChangesApi; item: TrainingItem; onClose: () => void }) {
  const [picking, setPicking] = useState(false);
  const entry = today.changeFor(item);
  const pending = entry && !entry.saved ? entry : null;
  const target = today.picker.catalog.find((c) => c.id === item.exerciseId) ?? {
    id: item.exerciseId,
    name: item.name,
    type: item.type,
    muscleGroup: item.muscleGroup,
    equipment: item.equipment,
    thumbnail: item.guide.images[0] ?? null,
    repMin: item.strength?.repMin ?? 1,
    repMax: item.strength?.repMax ?? 1,
    targetSets: item.strength?.sets ?? 1,
  };

  if (picking) {
    return (
      <ExercisePicker
        title="Reemplazar solo hoy"
        target={target}
        catalog={today.picker.catalog}
        equipment={today.picker.equipment}
        excludeIds={today.plan.items.map((i) => i.exerciseId)}
        onPick={(next) => {
          onClose();
          void today.replace(item, next);
        }}
        onClose={onClose}
      />
    );
  }

  const run = (fn: () => Promise<unknown>) => {
    onClose();
    void fn();
  };

  return (
    <BottomSheet title={item.name} subtitle="Los cambios de aquí son solo para hoy." onClose={onClose}>
      <div className="flex flex-col gap-1">
        <SheetAction icon={<ArrowLeftRight className="size-4" />} label="Reemplazar solo hoy" detail="Elige una alternativa parecida" onClick={() => setPicking(true)} />
        <SheetAction
          icon={<SkipForward className="size-4" />}
          label="Saltar hoy"
          detail={today.plan.items.length <= 1 ? "Es el único ejercicio del día" : "No se hará en esta sesión"}
          disabled={today.plan.items.length <= 1}
          onClick={() => run(() => today.skip(item))}
        />
        {pending && pending.change.kind === "replace" && (
          <>
            <SheetAction
              icon={<BookmarkPlus className="size-4" />}
              label="Guardar el cambio en mi rutina"
              detail={`${item.name} en lugar de ${today.nameOf(pending.change.fromId)} a partir de ahora`}
              onClick={() => run(() => today.saveToRoutine(pending))}
            />
            <SheetAction
              icon={<Undo2 className="size-4" />}
              label="Deshacer el cambio"
              detail={`Volver a ${today.nameOf(pending.change.fromId)}`}
              onClick={() => run(() => today.undo(pending))}
            />
          </>
        )}
      </div>
    </BottomSheet>
  );
}

/** Small line under a replaced exercise in the preview. */
export function ReplacedNote({ today, item }: { today: TodayChangesApi; item: TrainingItem }) {
  const entry = today.changeFor(item);
  if (!entry || entry.change.kind !== "replace") return null;
  if (entry.saved) return <p className="text-xs text-lime-300">Guardado en tu rutina</p>;
  const change = entry.change;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="text-xs text-amber-200">Solo hoy · en lugar de {today.nameOf(change.fromId)}</p>
      <button
        type="button"
        disabled={today.busy}
        onClick={() => void today.saveToRoutine(entry)}
        className="text-xs font-semibold text-lime-300 underline-offset-2 hover:underline disabled:opacity-40"
      >
        Guardar el cambio en mi rutina
      </button>
    </div>
  );
}

/** Exercises skipped today, with "Restaurar" and "Guardar el cambio en mi rutina". */
export function SkippedList({ today }: { today: TodayChangesApi }) {
  if (!today.skipped.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">Saltados hoy</h2>
      <ul className="flex flex-col gap-2">
        {today.skipped.map((entry) => {
          const id = entry.change.kind === "skip" ? entry.change.exerciseId : "";
          return (
            <li key={id} className="flex flex-col gap-2 rounded-2xl border border-dashed border-[#1f3157] px-4 py-3">
              <p className="text-sm text-slate-300">
                <span className="font-semibold text-white">{today.nameOf(id)}</span>
                {entry.saved ? " · quitado de tu rutina" : " · solo hoy"}
              </p>
              {!entry.saved && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <button type="button" disabled={today.busy} onClick={() => void today.undo(entry)} className="text-xs font-semibold text-slate-200 hover:underline disabled:opacity-40">
                    Restaurar
                  </button>
                  <button type="button" disabled={today.busy} onClick={() => void today.saveToRoutine(entry)} className="text-xs font-semibold text-lime-300 hover:underline disabled:opacity-40">
                    Guardar el cambio en mi rutina
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
