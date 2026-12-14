"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  ChevronDown,
  GripVertical,
  Minus,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { saveRoutineDayAction } from "@/app/actions";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { useToast } from "@/components/ui/Toast";
import {
  addExercise,
  dayProblem,
  moveExercise,
  removeExercise,
  renameDay,
  replaceExercise,
  RoutineEditError,
  ROUTINE_DAY_LIMITS,
  sameDay,
  updatePrescription,
  type DayExercise,
  type EditableDay,
} from "@/domain/routineEdit";
import type { EquipmentItem } from "@/domain/types";
import type { DayEditorData, PickerExercise } from "@/server/routines/editor";
import { BottomSheet } from "./BottomSheet";
import { ExercisePicker } from "./ExercisePicker";

type Picker = { mode: "replace"; index: number } | { mode: "add" };

/**
 * Edits one day of the active routine. Every change goes to an undo history and
 * nothing is written until "Guardar"; "Cancelar" discards everything.
 */
export function DayEditor({ data }: { data: DayEditorData }) {
  const router = useRouter();
  const { show } = useToast();
  const initial = useMemo<EditableDay>(
    () => ({ dayOfWeek: data.dayOfWeek, title: data.title, exercises: data.exercises }),
    [data.dayOfWeek, data.title, data.exercises],
  );
  return (
    <DayEditorCore
      initial={initial}
      catalog={data.picker.catalog}
      equipment={data.picker.equipment}
      names={data.names}
      eyebrow={`${data.dayName} · ${data.routineName}`}
      backLabel="Rutina"
      onLeave={() => router.push(`/rutina#dia-${data.dayOfWeek}`)}
      onSave={async (day) => {
        const result = await saveRoutineDayAction({
          routineId: data.routineId,
          dayOfWeek: day.dayOfWeek,
          title: day.title.trim(),
          exercises: day.exercises,
        });
        if (!result.ok) {
          show({ variant: "error", title: "No se pudo guardar", description: result.error });
          return false;
        }
        show({ variant: "info", title: "Rutina guardada", description: `${data.dayName}: ${result.data.title}` });
        router.push(`/rutina#dia-${data.dayOfWeek}`);
        router.refresh();
        return true;
      }}
    />
  );
}

/**
 * The day editor itself (routine day, trainer template day, routine for a member):
 * undo history, reorder, replace/add with the alternatives picker, sets and rep
 * ranges. Nothing is kept until `onSave` returns true; "Cancelar" asks before
 * discarding changes and calls `onLeave`.
 */
export function DayEditorCore({
  initial,
  catalog,
  equipment,
  names,
  eyebrow,
  heading = "Editar día",
  backLabel,
  saveLabel = "Guardar",
  onSave,
  onLeave,
}: {
  initial: EditableDay;
  catalog: PickerExercise[];
  equipment: EquipmentItem[] | null;
  names: Record<string, string>;
  eyebrow: string;
  heading?: string;
  backLabel: string;
  saveLabel?: string;
  /** Persists (or hands back) the day; true when it was accepted (the caller navigates). */
  onSave: (day: EditableDay) => Promise<boolean>;
  onLeave: () => void;
}) {
  const { show } = useToast();
  const [day, setDay] = useState<EditableDay>(initial);
  const [history, setHistory] = useState<EditableDay[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [saving, startSaving] = useTransition();
  const titleTyping = useRef(false);

  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);
  const nameOf = (id: string) => byId.get(id)?.name ?? names[id] ?? "Ejercicio";
  const dirty = !sameDay(day, initial);
  const problem = dayProblem(day);

  // Leaving the page (reload, close) with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /** Applies one undoable change; rule violations become a toast. */
  const apply = (fn: (d: EditableDay) => EditableDay, message?: string): boolean => {
    try {
      const next = fn(day);
      if (next === day) return false;
      setHistory((h) => [...h, day]);
      setDay(next);
      if (message) setAnnounce(message);
      return true;
    } catch (error) {
      if (error instanceof RoutineEditError) show({ variant: "error", title: error.message });
      else throw error;
      return false;
    }
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((h) => h.slice(0, -1));
    setDay(previous);
    setAnnounce("Cambio deshecho");
  };

  const move = (from: number, to: number) => {
    const name = nameOf(day.exercises[from]?.exerciseId ?? "");
    apply((d) => moveExercise(d, from, to), `${name}: posición ${Math.min(Math.max(to, 0), day.exercises.length - 1) + 1} de ${day.exercises.length}`);
  };

  const pick = (exercise: PickerExercise) => {
    if (!picker) return;
    if (picker.mode === "replace") {
      const current = day.exercises[picker.index];
      const currentType = (current && byId.get(current.exerciseId)?.type) ?? "strength";
      if (apply((d) => replaceExercise(d, picker.index, exercise, currentType), `Reemplazado por ${exercise.name}`)) setExpanded(exercise.id);
    } else if (apply((d) => addExercise(d, exercise, addPosition(d, exercise)), `${exercise.name} agregado`)) {
      setExpanded(exercise.id);
    }
    setPicker(null);
  };

  /** New strength work goes before the cardio that closes the day; cardio goes last. */
  const addPosition = (d: EditableDay, exercise: PickerExercise) => {
    let position = d.exercises.length;
    if (exercise.type === "cardio") return position;
    while (position > 0 && byId.get(d.exercises[position - 1]!.exerciseId)?.type === "cardio") position--;
    return position;
  };

  const cancel = () => {
    if (dirty) setDiscarding(true);
    else leave();
  };
  const leave = () => onLeave();

  const save = () =>
    startSaving(async () => {
      if (await onSave({ ...day, title: day.title.trim() })) setHistory([]);
    });

  const drag = useDragReorder(move);
  const replaceTarget = picker?.mode === "replace" ? byId.get(day.exercises[picker.index]?.exerciseId ?? "") : null;

  return (
    <main className="flex flex-col gap-8 pb-28">
      <header>
        <div className="mb-4 flex items-center justify-between gap-3">
          <button type="button" onClick={cancel} className="btn-icon" aria-label={backLabel}>
            <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" onClick={undo} disabled={!history.length} className="btn-ghost btn-sm disabled:opacity-40">
            <Undo2 className="size-4" aria-hidden="true" /> Deshacer
          </button>
        </div>
        <p className="t-eyebrow mb-1">{eyebrow}</p>
        <h1 className="t-display">{heading}</h1>
      </header>

      <label className="flex flex-col gap-1.5">
        <span className="label">Nombre del día</span>
        <input
          className="input"
          value={day.title}
          maxLength={ROUTINE_DAY_LIMITS.maxTitle}
          onFocus={() => (titleTyping.current = false)}
          onChange={(e) => {
            const title = e.target.value;
            // One undo step per editing burst, not per keystroke.
            if (!titleTyping.current) {
              titleTyping.current = true;
              apply((d) => renameDay(d, title));
            } else {
              setDay((d) => renameDay(d, title));
            }
          }}
          onBlur={() => (titleTyping.current = false)}
        />
      </label>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="t-label font-sans">Ejercicios</h2>
          <span className="t-meta text-xs">Arrastra ⠿ para ordenar</span>
        </div>
        <ol ref={drag.listRef} className="flex flex-col gap-2">
          {day.exercises.map((e, index) => (
            <ExerciseRow
              key={e.exerciseId}
              exercise={e}
              index={index}
              count={day.exercises.length}
              info={byId.get(e.exerciseId)}
              name={nameOf(e.exerciseId)}
              open={expanded === e.exerciseId}
              style={drag.styleFor(index)}
              dragging={drag.active?.from === index}
              handleProps={drag.handleProps(index)}
              onToggle={() => setExpanded((x) => (x === e.exerciseId ? null : e.exerciseId))}
              onMove={(to) => move(index, to)}
              onReplace={() => setPicker({ mode: "replace", index })}
              onRemove={() => setRemoving(index)}
              onPrescription={(patch) => apply((d) => updatePrescription(d, index, patch))}
            />
          ))}
        </ol>
        <button
          type="button"
          onClick={() => setPicker({ mode: "add" })}
          disabled={day.exercises.length >= ROUTINE_DAY_LIMITS.maxExercises}
          className="btn h-14 rounded-card border border-dashed border-line-strong text-sm text-ink-2 hover:border-ink-2/40 hover:bg-tint disabled:opacity-40"
        >
          <Plus className="size-5" aria-hidden="true" /> Agregar ejercicio
        </button>
      </section>

      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pt-10"
        style={{ background: "linear-gradient(to top, var(--brand-canvas) 70%, transparent)" }}
      >
        <div className="pointer-events-auto mx-auto flex max-w-xl flex-col gap-1.5 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {dirty && problem && <p className="t-meta text-center text-warning">{problem}</p>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={cancel} className="btn-secondary h-14 px-5" disabled={saving}>
              Cancelar
            </button>
            <button type="button" onClick={save} className="btn-primary btn-lg w-full" disabled={!dirty || !!problem || saving}>
              {saving ? "Guardando…" : saveLabel}
            </button>
          </div>
        </div>
      </div>

      {picker && (
        <ExercisePicker
          title={picker.mode === "replace" ? "Reemplazar ejercicio" : "Agregar ejercicio"}
          target={replaceTarget ?? null}
          catalog={catalog}
          equipment={equipment}
          excludeIds={day.exercises.map((x) => x.exerciseId)}
          onPick={pick}
          onClose={() => setPicker(null)}
        />
      )}

      {removing !== null && day.exercises[removing] && (
        <BottomSheet title={`¿Quitar ${nameOf(day.exercises[removing].exerciseId)}?`} subtitle="Puedes deshacerlo antes de guardar." onClose={() => setRemoving(null)}>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                const index = removing;
                const name = nameOf(day.exercises[index]!.exerciseId);
                setRemoving(null);
                apply((d) => removeExercise(d, index), `${name} quitado`);
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" /> Quitar del día
            </button>
            <button type="button" className="btn-neutral h-12 w-full" onClick={() => setRemoving(null)}>
              Mantener
            </button>
          </div>
        </BottomSheet>
      )}

      {discarding && (
        <BottomSheet title="¿Descartar los cambios?" subtitle="Tu rutina se queda como estaba." onClose={() => setDiscarding(false)}>
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-primary w-full" onClick={() => setDiscarding(false)}>
              Seguir editando
            </button>
            <button
              type="button"
              className="btn-secondary h-12 w-full"
              onClick={() => {
                setDiscarding(false);
                setDay(initial);
                setHistory([]);
                leave();
              }}
            >
              Descartar cambios
            </button>
          </div>
        </BottomSheet>
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

function ExerciseRow({
  exercise,
  index,
  count,
  info,
  name,
  open,
  style,
  dragging,
  handleProps,
  onToggle,
  onMove,
  onReplace,
  onRemove,
  onPrescription,
}: {
  exercise: DayExercise;
  index: number;
  count: number;
  info: PickerExercise | undefined;
  name: string;
  open: boolean;
  style: React.CSSProperties;
  dragging: boolean;
  handleProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  onToggle: () => void;
  onMove: (to: number) => void;
  onReplace: () => void;
  onRemove: () => void;
  onPrescription: (patch: Partial<Pick<DayExercise, "sets" | "repMin" | "repMax">>) => void;
}) {
  const cardio = info?.type === "cardio";
  const { minSets, maxSets, minReps, maxReps } = ROUTINE_DAY_LIMITS;
  const summary = cardio ? "Cardio · duración y ritmo los ajusta el plan" : `${exercise.sets} series · ${exercise.repMin}–${exercise.repMax} reps`;

  return (
    <li
      style={style}
      className={`rounded-card border bg-surface shadow-card ${dragging ? "relative z-10 border-line-strong bg-raised shadow-xl shadow-black/50" : "border-hairline"}`}
    >
      <div className="flex items-center gap-1 py-1.5 pr-1 pl-1">
        <button
          type="button"
          aria-label={`Reordenar ${name}, posición ${index + 1} de ${count}. Arrastra o usa las flechas arriba y abajo`}
          className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-faint select-none hover:text-ink-2 active:cursor-grabbing"
          {...handleProps}
        >
          <GripVertical className="size-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-control py-1 text-left">
          <ExerciseThumb image={info?.thumbnail} cardio={cardio} size="md" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-headline text-[15px] leading-snug">{name}</span>
            <span className="t-meta">{summary}</span>
          </span>
          <ChevronDown className={`size-5 shrink-0 text-dim motion-safe:transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {count > 1 && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Quitar ${name}`}
            className="flex size-11 shrink-0 items-center justify-center rounded-control text-dim hover:bg-danger/8 hover:text-danger"
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-3 border-t border-hairline px-4 pt-3 pb-4">
          {!cardio && (
            <div className="flex flex-col gap-2">
              <MiniStepper label="Series" value={exercise.sets} min={minSets} max={maxSets} onChange={(sets) => onPrescription({ sets })} />
              <MiniStepper label="Reps mínimas" value={exercise.repMin} min={minReps} max={maxReps} onChange={(repMin) => onPrescription({ repMin })} />
              <MiniStepper label="Reps máximas" value={exercise.repMax} min={minReps} max={maxReps} onChange={(repMax) => onPrescription({ repMax })} />
            </div>
          )}
          <div className="grid grid-cols-4 gap-2">
            <RowAction label="Subir" icon={<ArrowUp className="size-4" />} onClick={() => onMove(index - 1)} disabled={index === 0} />
            <RowAction label="Bajar" icon={<ArrowDown className="size-4" />} onClick={() => onMove(index + 1)} disabled={index === count - 1} />
            <RowAction label="Cambiar" icon={<ArrowLeftRight className="size-4" />} onClick={onReplace} />
            <RowAction label="Quitar" icon={<Trash2 className="size-4" />} onClick={onRemove} disabled={count <= 1} danger />
          </div>
        </div>
      )}
    </li>
  );
}

function RowAction({
  label,
  icon,
  onClick,
  disabled,
  danger = false,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`btn h-14 flex-col gap-0.5 rounded-control border border-hairline text-xs font-medium disabled:opacity-35 ${
        danger ? "bg-danger/8 text-danger hover:bg-danger/12" : "bg-raised text-ink hover:bg-overlay"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function MiniStepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const btn =
    "btn hit-44 size-10 rounded-control border border-hairline bg-raised text-ink hover:bg-overlay disabled:opacity-30";
  return (
    <div className="flex items-center gap-3">
      <span className="flex-1 text-body text-ink-2">{label}</span>
      <button type="button" className={btn} aria-label={`${label}: restar 1`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <span className="num-display w-9 text-center text-2xl text-ink" aria-live="polite" aria-label={`${label}: ${value}`}>
        {value}
      </span>
      <button type="button" className={btn} aria-label={`${label}: sumar 1`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drag to reorder (pointer events: mouse, touch and pen) + keyboard arrows
// ---------------------------------------------------------------------------

interface DragState {
  from: number;
  to: number;
  dy: number;
  /** Distance between two rows (height of the dragged row + gap). */
  step: number;
}

function useDragReorder(onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState<DragState | null>(null);
  const session = useRef<(DragState & { startY: number; rects: DOMRect[] }) | null>(null);

  const targetFor = (from: number, dy: number, rects: DOMRect[]): number => {
    const r = rects[from]!;
    const center = r.top + r.height / 2 + dy;
    let to = from;
    rects.forEach((other, i) => {
      const mid = other.top + other.height / 2;
      if (i < from && center < mid) to = Math.min(to, i);
      if (i > from && center > mid) to = Math.max(to, i);
    });
    return to;
  };

  const end = (commit: boolean) => {
    const s = session.current;
    session.current = null;
    setActive(null);
    if (commit && s && s.to !== s.from) onMove(s.from, s.to);
  };

  const handleProps = (index: number): React.ButtonHTMLAttributes<HTMLButtonElement> => ({
    onPointerDown: (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const items = listRef.current ? ([...listRef.current.children] as HTMLElement[]) : [];
      const rects = items.map((el) => el.getBoundingClientRect());
      const rect = rects[index];
      if (!rect) return;
      e.preventDefault();
      const gap = rects.length > 1 ? Math.max(0, rects[1]!.top - rects[0]!.bottom) : 0;
      const state = { from: index, to: index, dy: 0, step: rect.height + gap };
      session.current = { ...state, startY: e.clientY, rects };
      e.currentTarget.setPointerCapture(e.pointerId);
      setActive(state);
    },
    onPointerMove: (e) => {
      const s = session.current;
      if (!s) return;
      s.dy = e.clientY - s.startY;
      s.to = targetFor(s.from, s.dy, s.rects);
      setActive({ from: s.from, to: s.to, dy: s.dy, step: s.step });
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    onKeyDown: (e) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        onMove(index, index + (e.key === "ArrowUp" ? -1 : 1));
      }
    },
  });

  const styleFor = (index: number): React.CSSProperties => {
    if (!active) return {};
    const { from, to, dy, step } = active;
    if (index === from) return { transform: `translateY(${dy}px)`, transition: "none" };
    let shift = 0;
    if (from < to && index > from && index <= to) shift = -step;
    if (to < from && index >= to && index < from) shift = step;
    return { transform: `translateY(${shift}px)`, transition: "transform 150ms ease" };
  };

  return { listRef, active, handleProps, styleFor };
}
