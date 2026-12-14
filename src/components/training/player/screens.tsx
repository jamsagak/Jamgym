"use client";

import {
  Check,
  CheckCircle2,
  ChevronLeft,
  Flame,
  Footprints,
  Gauge,
  Medal,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Timer,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import { useState } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { IconTile } from "@/components/ui/IconTile";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { StatTile } from "@/components/ui/StatTile";
import type { PhaseTarget } from "@/domain/periodization";
import { formatCardioSession } from "@/domain/cardio";
import { LOAD_LABEL_TEXT, loadLabel, repUnit, repWord } from "@/domain/exerciseMetrics";
import { MAX_HOLD_SECONDS, MAX_REPS, MAX_SET_WEIGHT_KG, MAX_SETS_PER_EXERCISE_PER_DAY, strengthSetError } from "@/domain/logRules";
import { streakUnit } from "@/domain/streak";
import { MUSCLE_GROUP_LABELS } from "@/domain/types";
import type { SessionSummary, TrainingItem, TrainingPlan } from "@/server/training/service";
import { formatInteger } from "@/lib/formatNumber";
import { useNow } from "./hooks";
import { OFFLINE_MESSAGE } from "./sync";
import { fmtKg, formatClock, type CardioEntry, type ExerciseProgress, type SessionTotals, type SetEntry, type TrainingSession } from "./session";
import { ExerciseMenu, ReplacedNote, SkippedList, type TodayChangesApi } from "./TodayChanges";
import { BottomBar, CompactGuide, EffortChips, GhostButton, PrimaryButton, Stepper } from "./ui";

/** "3 × 12" + a neutral load chip, or "10 min · 4 km/h · 2 %" ("20 min" off the treadmill; digits in Space Mono only). */
function Prescription({ item }: { item: TrainingItem }) {
  if (item.cardio) {
    return <span className="num text-ink-2">{formatCardioSession(item.cardio, item.cardio.tracksSpeed)}</span>;
  }
  const s = item.strength!;
  const load = loadLabel(s.weightKg, s.bodyweight);
  return (
    <span className="flex items-center gap-2">
      <span className="num font-semibold text-ink">
        {s.sets} × {s.targetReps}
        {s.timed ? " s" : ""}
      </span>
      {load.kind === "kg" ? <span className="chip num">{fmtKg(load.kg)}</span> : <span className="chip">{LOAD_LABEL_TEXT[load.kind]}</span>}
    </span>
  );
}

function Title({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: string }) {
  return (
    <div>
      {eyebrow && <p className="t-eyebrow">{eyebrow}</p>}
      <h1 className="t-title mt-1.5">{title}</h1>
      {subtitle && <p className="t-body mt-1.5">{subtitle}</p>}
    </div>
  );
}

/** This week's effort target; in deload weeks, also why the session is lighter. */
function PhaseNote({ phase, compact = false }: { phase: PhaseTarget; compact?: boolean }) {
  const tone = phase.deload ? "border-phase-deload/40 bg-phase-deload/10 text-ink" : "border-hairline bg-surface text-ink";
  return (
    <div className={`flex items-start gap-2.5 rounded-control border px-4 ${compact ? "py-2.5" : "py-3"} text-sm ${tone}`}>
      <Gauge className={`mt-0.5 size-4 shrink-0 ${phase.deload ? "text-phase-deload" : "text-muted"}`} aria-hidden />
      <div className="flex flex-col gap-0.5">
        {!compact && <p className="t-eyebrow">{phase.title}</p>}
        <p className="font-medium">{phase.effort}</p>
        {!compact && phase.note && <p className="text-ink-2">{phase.note}</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Preview
// ---------------------------------------------------------------------------

export function PreviewScreen({
  plan,
  today,
  other,
  onStart,
  onResumeOther,
}: {
  plan: TrainingPlan;
  today: TodayChangesApi;
  other: TrainingSession | null;
  onStart: () => void;
  onResumeOther: () => void;
}) {
  const [menuFor, setMenuFor] = useState<TrainingItem | null>(null);
  const doneToday = plan.items.filter((i) => i.doneToday).length;
  return (
    <>
      <div className="flex flex-col gap-5">
        <Title
          eyebrow={`${plan.dayName} · ${plan.routineName}`}
          title={plan.title}
          subtitle={plan.isToday ? undefined : "Lo entrenas hoy: se registrará con la fecha de hoy."}
        />
        <div className="grid grid-cols-3 gap-3">
          <StatTile label="Duración" value={`~${plan.estimatedMinutes}`} unit="min" />
          <StatTile label="Ejercicios" value={plan.items.length} />
          <StatTile label="Racha" value={plan.streak} />
        </div>

        <PhaseNote phase={plan.phase} />

        {other && (
          <div className="flex flex-col gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="text-warning-soft">
              Ya tienes otro entrenamiento en curso hoy: <span className="font-semibold">{other.title}</span>. Si empiezas este, el
              progreso sin guardar de aquel se descarta (lo ya guardado se queda en tu historial).
            </p>
            <GhostButton onClick={onResumeOther}>Continuar {other.title}</GhostButton>
          </div>
        )}

        {doneToday > 0 && (
          <p className="t-body rounded-card border border-hairline bg-surface px-4 py-3">
            Hoy ya registraste {doneToday} de estos ejercicios. Puedes repetirlos o saltarlos durante el entrenamiento.
          </p>
        )}

        <ol className="list-group">
          <li className="flex min-h-16 items-center gap-3 px-4 py-3">
            <IconTile icon={Footprints} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="t-headline text-[15px]">Calentamiento</p>
              <p className="t-meta">
                ~<span className="num">{plan.warmUp.minutes}</span> min · específico para este día
              </p>
            </div>
          </li>
          {plan.items.map((item, i) => (
            <li key={item.exerciseId} className="flex min-h-16 items-center gap-3 py-3 pr-2 pl-4">
              <span className="relative block shrink-0">
                <ExerciseThumb image={item.guide.thumbnail ?? item.guide.images[0]} cardio={item.type === "cardio"} size="md" />
                <span className="num absolute -top-1.5 -left-1.5 flex size-5 items-center justify-center rounded-full bg-overlay text-[11px] font-semibold text-ink ring-2 ring-surface">
                  {i + 1}
                </span>
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="t-headline flex items-center gap-1.5 text-[15px] leading-snug">
                  {item.name}
                  {item.doneToday && <CheckCircle2 className="size-4 shrink-0 text-success" aria-label="Hecho hoy" />}
                </p>
                <p className="t-meta">
                  <Prescription item={item} />
                </p>
                <ReplacedNote today={today} item={item} />
              </div>
              <button
                type="button"
                onClick={() => setMenuFor(item)}
                disabled={today.busy}
                aria-label={`Opciones de ${item.name}`}
                className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-tint hover:text-ink disabled:text-dim"
              >
                <MoreHorizontal className="size-5" />
              </button>
            </li>
          ))}
        </ol>
        <SkippedList today={today} />
      </div>
      {menuFor && <ExerciseMenu today={today} item={menuFor} onClose={() => setMenuFor(null)} />}
      <BottomBar>
        <PrimaryButton onClick={onStart} disabled={plan.items.length === 0 || today.busy}>
          <Play className="size-5 fill-current" /> Empezar
        </PrimaryButton>
      </BottomBar>
    </>
  );
}

// ---------------------------------------------------------------------------
// 2. Warm-up
// ---------------------------------------------------------------------------

export function WarmUpScreen({
  plan,
  checked,
  onToggle,
  onDone,
}: {
  plan: Pick<TrainingPlan, "warmUp">;
  checked: string[];
  onToggle: (id: string) => void;
  onDone: (skipped: boolean) => void;
}) {
  const { cardio, drills, rampUp } = plan.warmUp;
  const items = [
    { id: "cardio", title: cardio.name, detail: cardio.detail },
    ...drills.map((d) => ({ id: d.id, title: d.name, detail: d.detail })),
  ];
  const all = [...items.map((i) => i.id), ...(rampUp?.sets.map((_, i) => `ramp-${i}`) ?? [])];
  const allDone = all.every((id) => checked.includes(id));

  return (
    <>
      <div className="flex flex-col gap-5">
        <Title eyebrow="Calentamiento" title="Prepara el cuerpo" subtitle={`~${plan.warmUp.minutes} min, pensado para lo que vas a entrenar hoy.`} />
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <CheckRow key={item.id} id={item.id} title={item.title} detail={item.detail} checked={checked.includes(item.id)} onToggle={onToggle} />
          ))}
        </ul>
        {rampUp && (
          <section className="flex flex-col gap-2">
            <h2 className="t-label">Series de aproximación</h2>
            <p className="t-meta -mt-1">
              {rampUp.exerciseName}, antes de tus series de {fmtKg(rampUp.workingWeightKg)}. Descansa lo justo entre ellas.
            </p>
            <ul className="flex flex-col gap-2">
              {rampUp.sets.map((set, i) => (
                <CheckRow
                  key={i}
                  id={`ramp-${i}`}
                  title={`${fmtKg(set.weightKg)} × ${set.reps}`}
                  detail={`≈${Math.round(set.pct * 100)} % del peso de trabajo`}
                  checked={checked.includes(`ramp-${i}`)}
                  onToggle={onToggle}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
      <BottomBar>
        <PrimaryButton onClick={() => onDone(false)}>{allDone ? "¡A entrenar!" : "Listo, a entrenar"}</PrimaryButton>
        <button type="button" onClick={() => onDone(true)} className="btn-ghost w-full text-sm">
          Saltar calentamiento
        </button>
      </BottomBar>
    </>
  );
}

function CheckRow({
  id,
  title,
  detail,
  checked,
  onToggle,
}: {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <li>
      <label className="group flex min-h-16 cursor-pointer items-center gap-3 rounded-card border border-hairline bg-surface px-4 py-3 shadow-card transition-colors duration-(--dur-base) has-[:checked]:border-success/40 has-[:checked]:bg-success/10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
        <input type="checkbox" checked={checked} onChange={() => onToggle(id)} className="sr-only" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`t-headline text-[15px] ${checked ? "text-ink-2 line-through decoration-success/60" : ""}`}>{title}</span>
          <span className="t-meta">{detail}</span>
        </span>
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-dim text-canvas group-has-[:checked]:border-success group-has-[:checked]:bg-success"
        >
          <Check className="size-4 opacity-0 group-has-[:checked]:opacity-100 group-has-[:checked]:motion-safe:animate-[pop-in_var(--dur-base)_var(--ease-out-quart)]" strokeWidth={3} />
        </span>
      </label>
    </li>
  );
}

// ---------------------------------------------------------------------------
// 3. Exercise
// ---------------------------------------------------------------------------

interface ExerciseHeaderProps {
  item: TrainingItem;
  position: number;
  total: number;
}

function ExerciseHeader({ item, position, total }: ExerciseHeaderProps) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="t-eyebrow">
          Ejercicio {position} de {total} · {MUSCLE_GROUP_LABELS[item.muscleGroup]}
        </p>
        <h1 className="t-title mt-1.5">{item.name}</h1>
      </div>
      <CompactGuide name={item.name} images={item.guide.images} instructions={item.guide.instructions} media={item.guide.media} />
    </div>
  );
}

const setLabel = (s: SetEntry, timed: boolean) =>
  s.weightKg > 0 ? `${fmtKg(s.weightKg)} × ${s.reps}${timed ? " s" : ""}` : `${s.reps} ${repUnit(timed)}`;

/** The sets logged so far; tapping one opens it to fix a typo or delete it (TR-13). */
function DoneSets({ progress, timed = false, onOpen }: { progress: ExerciseProgress; timed?: boolean; onOpen?: (index: number) => void }) {
  if (!progress.sets.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-wrap gap-1.5" aria-label="Series hechas">
        {progress.sets.map((s, i) => (
          <li key={s.key ?? i}>
            <button
              type="button"
              onClick={() => onOpen?.(i)}
              disabled={!onOpen}
              aria-label={`Serie ${i + 1}: ${setLabel(s, timed)}. Toca para corregirla o borrarla`}
              className="chip-success anim-pop h-9 font-semibold transition active:scale-95 disabled:active:scale-100 motion-reduce:active:scale-100"
            >
              <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> <span className="num">{setLabel(s, timed)}</span>
              {onOpen && <Pencil className="size-3 opacity-70" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
      {onOpen && <p className="t-meta text-xs">¿Te equivocaste? Toca una serie para corregirla o borrarla.</p>}
    </div>
  );
}

/** Fix a logged set: weight, reps and effort, or delete it (asks once before deleting). */
function EditSetSheet({
  item,
  set,
  number,
  onSave,
  onDelete,
  onClose,
}: {
  item: TrainingItem;
  set: SetEntry;
  number: number;
  onSave: (values: Pick<SetEntry, "weightKg" | "reps" | "rpe">) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const s = item.strength!;
  const [draft, setDraft] = useState({ weightKg: set.weightKg, reps: set.reps, rpe: set.rpe });
  const [confirming, setConfirming] = useState(false);
  const implausible = strengthSetError(draft, s.bests ?? { maxWeightKg: null, maxE1rm: null }, { exerciseName: item.name, timed: s.timed });
  return (
    <BottomSheet
      title={`Corregir serie ${number}`}
      subtitle={item.name}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          <PrimaryButton onClick={() => onSave(draft)} disabled={draft.reps < 1 || !!implausible}>
            <Check className="size-5" strokeWidth={3} /> Guardar cambios
          </PrimaryButton>
          {confirming ? (
            <button type="button" onClick={onDelete} className="btn-secondary h-12 w-full text-base text-danger">
              <Trash2 className="size-4" aria-hidden="true" /> Sí, borrar la serie {number}
            </button>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="btn-ghost h-12 w-full text-base text-danger">
              <Trash2 className="size-4" aria-hidden="true" /> Borrar serie
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        <Stepper
          label={s.bodyweight ? "Lastre (kg)" : "Peso (kg)"}
          value={draft.weightKg}
          step={item.incrementKg > 0 ? item.incrementKg : 2.5}
          max={MAX_SET_WEIGHT_KG}
          unit="kg"
          onChange={(weightKg) => setDraft((d) => ({ ...d, weightKg }))}
        />
        <Stepper
          label={s.timed ? "Segundos" : "Repeticiones"}
          value={draft.reps}
          step={s.timed ? 5 : 1}
          min={1}
          max={s.timed ? MAX_HOLD_SECONDS : MAX_REPS}
          unit={s.timed ? "s" : undefined}
          onChange={(reps) => setDraft((d) => ({ ...d, reps }))}
        />
        {implausible && (
          <p role="alert" className="rounded-control border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
            {implausible}
          </p>
        )}
        <EffortChips value={draft.rpe} onChange={(rpe) => setDraft((d) => ({ ...d, rpe }))} />
        {confirming && <p className="t-meta">Si ya estaba guardada, se borra también de tu historial y se descuenta lo que sumó.</p>}
      </div>
    </BottomSheet>
  );
}

export function StrengthScreen({
  item,
  phase,
  progress,
  position,
  total,
  canGoBack,
  onDraft,
  onSetDone,
  onAddSet,
  onSkip,
  onBack,
  onExtraSet,
  onNext,
  onRedo,
  onEditSet,
  onDeleteSet,
}: ExerciseHeaderProps & {
  phase: PhaseTarget;
  progress: ExerciseProgress;
  canGoBack: boolean;
  onDraft: (patch: Partial<ExerciseProgress["draft"]>) => void;
  onSetDone: () => void;
  onAddSet: () => void;
  onSkip: () => void;
  onBack: () => void;
  onExtraSet: () => void;
  onNext: () => void;
  onRedo: () => void;
  onEditSet: (index: number, values: Pick<SetEntry, "weightKg" | "reps" | "rpe">) => void;
  onDeleteSet: (index: number) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const editingSet = editing !== null ? progress.sets[editing] : undefined;
  const editSheet = editingSet && editing !== null && (
    <EditSetSheet
      item={item}
      set={editingSet}
      number={editing + 1}
      onClose={() => setEditing(null)}
      onSave={(values) => {
        onEditSet(editing, values);
        setEditing(null);
      }}
      onDelete={() => {
        onDeleteSet(editing);
        setEditing(null);
      }}
    />
  );
  const s = item.strength!;
  const step = item.incrementKg > 0 ? item.incrementKg : 2.5;
  const { draft } = progress;
  // A typo (or 1000 kg × 300) is caught here, before the set enters the save queue.
  const implausible = strengthSetError(draft, s.bests ?? { maxWeightKg: null, maxE1rm: null }, {
    exerciseName: item.name,
    timed: s.timed,
  });

  if (progress.status !== "pending") {
    const skipped = progress.status === "skipped";
    return (
      <>
        <div className="flex flex-col gap-5">
          <ExerciseHeader item={item} position={position} total={total} />
          <div className="card flex flex-col gap-3">
            <p className="t-headline flex items-center gap-2">
              {skipped ? <SkipForward className="size-5 text-muted" /> : <CheckCircle2 className="size-5 text-success" />}
              {skipped ? "Ejercicio saltado" : `Hecho: ${progress.sets.length} series`}
            </p>
            <DoneSets progress={progress} timed={s.timed} onOpen={setEditing} />
          </div>
        </div>
        {editSheet}
        <BottomBar>
          <PrimaryButton onClick={onNext}>Siguiente</PrimaryButton>
          <div className="grid grid-cols-2 gap-2">
            {skipped ? <GhostButton onClick={onRedo}>Hacerlo ahora</GhostButton> : <GhostButton onClick={onExtraSet} disabled={progress.sets.length >= MAX_SETS_PER_EXERCISE_PER_DAY}><Plus className="size-4" /> Serie extra</GhostButton>}
            <GhostButton onClick={onBack} disabled={!canGoBack}>
              <ChevronLeft className="size-4" /> Anterior
            </GhostButton>
          </div>
        </BottomBar>
      </>
    );
  }

  const setNumber = progress.sets.length + 1;
  return (
    <>
      <div className="flex flex-col gap-5 pb-16">
        <ExerciseHeader item={item} position={position} total={total} />
        <div className="flex items-end justify-between gap-2">
          <p className="font-display text-[32px] leading-none font-extrabold [font-stretch:75%]" aria-live="polite">
            Serie <span className="num-display">{setNumber}</span> <span className="text-muted">de {progress.targetSets}</span>
          </p>
          <p className="t-meta pb-0.5">
            <span className="num">
              {s.repMin}–{s.repMax}
            </span>{" "}
            {repUnit(s.timed)}
          </p>
        </div>
        <DoneSets progress={progress} timed={s.timed} onOpen={setEditing} />
        {editSheet}
        {s.weightKg === null && !s.bodyweight ? (
          <p className="rounded-control border border-info/30 bg-info/10 px-4 py-3 text-sm text-info-soft">
            Primera vez: elige un peso que te deje unas {s.targetReps} {repWord(s.timed)} con 2–3 en reserva.
          </p>
        ) : (
          <p className="t-meta -mt-2">{s.reason}</p>
        )}
        <PhaseNote phase={phase} compact />
        <Stepper
          label={s.bodyweight ? "Lastre (kg)" : "Peso (kg)"}
          value={draft.weightKg}
          step={step}
          max={MAX_SET_WEIGHT_KG}
          unit="kg"
          onChange={(weightKg) => onDraft({ weightKg })}
        />
        <Stepper
          label={s.timed ? "Segundos" : "Repeticiones"}
          value={draft.reps}
          step={s.timed ? 5 : 1}
          min={1}
          max={s.timed ? MAX_HOLD_SECONDS : MAX_REPS}
          unit={s.timed ? "s" : undefined}
          onChange={(reps) => onDraft({ reps })}
        />
        {implausible && (
          <p role="alert" className="rounded-control border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
            {implausible}
          </p>
        )}
        <EffortChips value={draft.rpe} onChange={(rpe) => onDraft({ rpe })} />
      </div>
      <BottomBar>
        <PrimaryButton onClick={onSetDone} disabled={draft.reps < 1 || !!implausible}>
          <Check className="size-6" strokeWidth={3} /> Serie hecha
        </PrimaryButton>
        <div className="grid grid-cols-3 gap-2">
          <GhostButton onClick={onBack} disabled={!canGoBack}>
            <ChevronLeft className="size-4" /> Anterior
          </GhostButton>
          <GhostButton onClick={onAddSet} disabled={progress.targetSets >= MAX_SETS_PER_EXERCISE_PER_DAY}>
            <Plus className="size-4" /> Serie
          </GhostButton>
          <GhostButton onClick={onSkip}>
            Saltar <SkipForward className="size-4" />
          </GhostButton>
        </div>
      </BottomBar>
    </>
  );
}

export function CardioScreen({
  item,
  phase,
  progress,
  position,
  total,
  canGoBack,
  onDone,
  onSkip,
  onBack,
  onNext,
  onRedo,
}: ExerciseHeaderProps & {
  phase: PhaseTarget;
  progress: ExerciseProgress;
  canGoBack: boolean;
  onDone: (entry: CardioEntry) => void;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  onRedo: () => void;
}) {
  const c = item.cardio!;
  const [entry, setEntry] = useState<CardioEntry>(
    () => progress.cardio ?? { durationMin: c.durationMin, speedKmh: c.speedKmh, inclinePct: c.inclinePct, rpe: null },
  );
  // Optional stopwatch (timestamps, so it keeps counting with the screen off).
  const [watch, setWatch] = useState<{ startedAt: number | null; accumulatedMs: number }>({ startedAt: null, accumulatedMs: 0 });
  const now = useNow(watch.startedAt !== null, 500);
  const elapsedMs = watch.accumulatedMs + (watch.startedAt !== null ? now - watch.startedAt : 0);

  if (progress.status !== "pending") {
    const skipped = progress.status === "skipped";
    return (
      <>
        <div className="flex flex-col gap-5">
          <ExerciseHeader item={item} position={position} total={total} />
          <p className="card t-headline flex items-center gap-2">
            {skipped ? <SkipForward className="size-5 text-muted" /> : <CheckCircle2 className="size-5 text-success" />}
            {skipped || !progress.cardio
              ? "Ejercicio saltado"
              : `Hecho: ${formatCardioSession(progress.cardio, c.tracksSpeed)}`}
          </p>
        </div>
        <BottomBar>
          <PrimaryButton onClick={onNext}>Siguiente</PrimaryButton>
          <div className="grid grid-cols-2 gap-2">
            {skipped ? <GhostButton onClick={onRedo}>Hacerlo ahora</GhostButton> : <span />}
            <GhostButton onClick={onBack} disabled={!canGoBack}>
              <ChevronLeft className="size-4" /> Anterior
            </GhostButton>
          </div>
        </BottomBar>
      </>
    );
  }

  const set = (patch: Partial<CardioEntry>) => setEntry((e) => ({ ...e, ...patch }));
  return (
    <>
      <div className="flex flex-col gap-5 pb-16">
        <ExerciseHeader item={item} position={position} total={total} />
        <div className="card flex items-center gap-3 p-3">
          <Timer className="size-5 shrink-0 text-muted" aria-hidden="true" />
          <span className="num-display flex-1 text-[32px] leading-none" aria-label="Cronómetro">
            {formatClock(elapsedMs / 1000)}
          </span>
          {watch.startedAt === null ? (
            <GhostButton onClick={() => setWatch((w) => ({ ...w, startedAt: Date.now() }))} className="px-3">
              <Play className="size-4" /> {elapsedMs > 0 ? "Seguir" : "Iniciar"}
            </GhostButton>
          ) : (
            <GhostButton
              onClick={() =>
                setWatch((w) => ({ startedAt: null, accumulatedMs: w.accumulatedMs + (w.startedAt ? Date.now() - w.startedAt : 0) }))
              }
              className="px-3"
            >
              <Pause className="size-4" /> Pausa
            </GhostButton>
          )}
          {watch.startedAt === null && elapsedMs >= 30_000 && (
            <GhostButton onClick={() => set({ durationMin: Math.max(0.5, Math.round(elapsedMs / 30_000) / 2) })} className="px-3">
              Usar
            </GhostButton>
          )}
          {watch.startedAt === null && elapsedMs > 0 && (
            <button type="button" aria-label="Reiniciar cronómetro" onClick={() => setWatch({ startedAt: null, accumulatedMs: 0 })} className="btn-ghost size-11 px-0 text-muted">
              <RotateCcw className="size-4" />
            </button>
          )}
        </div>
        <Stepper label="Duración (min)" value={entry.durationMin} step={1} min={0.5} max={600} unit="min" onChange={(durationMin) => set({ durationMin })} />
        {c.tracksSpeed && (
          <>
            <Stepper label="Velocidad (km/h)" value={entry.speedKmh} step={0.5} max={40} unit="km/h" onChange={(speedKmh) => set({ speedKmh })} />
            <Stepper label="Inclinación (%)" value={entry.inclinePct} step={1} max={40} unit="%" onChange={(inclinePct) => set({ inclinePct })} />
          </>
        )}
        <EffortChips value={entry.rpe} onChange={(rpe) => set({ rpe })} />
        <p className="t-meta">{c.reason}</p>
        {phase.deload && <PhaseNote phase={phase} compact />}
      </div>
      <BottomBar>
        <PrimaryButton onClick={() => onDone(entry)} disabled={!(entry.durationMin > 0)}>
          <Check className="size-6" strokeWidth={3} /> Hecho
        </PrimaryButton>
        <div className="grid grid-cols-2 gap-2">
          <GhostButton onClick={onBack} disabled={!canGoBack}>
            <ChevronLeft className="size-4" /> Anterior
          </GhostButton>
          <GhostButton onClick={onSkip}>
            Saltar <SkipForward className="size-4" />
          </GhostButton>
        </div>
      </BottomBar>
    </>
  );
}

// ---------------------------------------------------------------------------
// Rest timer
// ---------------------------------------------------------------------------

export function RestScreen({
  endsAt,
  totalSec,
  nextLabel,
  nextDetail,
  sound,
  onToggleSound,
  onAdd,
  onSkip,
}: {
  endsAt: number;
  totalSec: number;
  nextLabel: string;
  nextDetail: string;
  sound: boolean;
  onToggleSound: () => void;
  onAdd: () => void;
  onSkip: () => void;
}) {
  const now = useNow(true, 200);
  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const fraction = totalSec > 0 ? Math.min(1, Math.max(0, (endsAt - now) / (totalSec * 1000))) : 0;

  return (
    <>
      <div className="flex flex-col items-center gap-6 pt-2 text-center">
        <p className="t-eyebrow">Descanso</p>
        <ProgressRing ratio={fraction} size={224} stroke={10} label="Descanso restante">
          <span
            className="num-display block text-[64px] leading-none text-ink"
            role="timer"
            aria-live="off"
            aria-label={`Quedan ${remaining} segundos`}
          >
            {formatClock(remaining)}
          </span>
        </ProgressRing>
        <div className="grid w-full grid-cols-2 gap-2">
          <GhostButton onClick={onAdd} className="h-12 text-base">
            +15 s
          </GhostButton>
          <GhostButton onClick={onSkip} className="h-12 text-base">
            Saltar <SkipForward className="size-4" />
          </GhostButton>
        </div>
        <div className="card w-full text-left">
          <p className="t-eyebrow">Siguiente</p>
          <p className="t-headline mt-1">{nextLabel}</p>
          <p className="t-meta text-ink-2">{nextDetail}</p>
        </div>
        <button
          type="button"
          onClick={onToggleSound}
          aria-pressed={sound}
          className="btn-ghost text-sm text-muted hover:text-ink"
        >
          {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />} Aviso sonoro {sound ? "activado" : "desactivado"}
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 4. Finish
// ---------------------------------------------------------------------------

export function FinishScreen({
  session,
  totals,
  summary,
  loading,
  error,
  offline,
  onRetry,
  onFinish,
  finishing,
}: {
  session: TrainingSession;
  totals: SessionTotals;
  summary: SessionSummary | null;
  loading: boolean;
  error: string | null;
  /** No connection: the summary is local and "Terminar" saves the session later. */
  offline: boolean;
  onRetry: () => void;
  onFinish: (notes: string) => void;
  finishing: boolean;
}) {
  const [notes, setNotes] = useState("");
  const elapsed = ((session.finishedAt ?? Date.now()) - session.startedAt) / 1000;
  const nothing = totals.sets === 0 && !session.progress.some((p) => p.cardio);
  const records = summary?.achievements.filter((a) => a.record) ?? [];
  const others = summary?.achievements.filter((a) => !a.record) ?? [];
  const streak = summary?.streak ?? session.streakBefore;

  return (
    <>
      <div className="flex flex-col gap-5 pb-24">
        <div className="onb-step flex flex-col items-center gap-3 pt-2 text-center">
          <span
            className="anim-pop flex size-16 items-center justify-center rounded-full text-on-brand shadow-glow ring-1 ring-highlight"
            style={{ backgroundImage: "var(--gradient-cta)" }}
          >
            <Check className="size-9" strokeWidth={3} aria-hidden="true" />
          </span>
          <h1 className="t-title">{nothing ? "Entrenamiento terminado" : "¡Entrenamiento completado!"}</h1>
          <p className="t-body">{session.title}</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <StatTile label="Tiempo" value={formatClock(elapsed)} />
          <StatTile label="Series" value={summary?.totalSets ?? totals.sets} />
          <StatTile label="Volumen" value={Math.round((summary?.volumeKg ?? totals.volumeKg) * 100) / 100} unit="kg" />
          <StatTile label="XP ganada" value={summary ? `+${formatInteger(summary.xpGained)}` : loading ? "…" : "—"} />
        </div>

        {streak > 0 && (
          <p className="flex items-center gap-3 rounded-card border border-reward/30 bg-reward/12 px-4 py-3 text-reward-soft">
            <Flame className="size-6 shrink-0 text-reward" aria-hidden="true" />
            <span>
              Racha de <span className="font-bold">{streak}</span> {streakUnit(streak)} {streak === 1 ? "seguido" : "seguidos"}
            </span>
          </p>
        )}

        {offline && !error && (
          <p className="flex items-start gap-3 rounded-card border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-soft">
            <WifiOff className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              <span className="font-semibold">Sin conexión.</span> {OFFLINE_MESSAGE} Puedes terminar ahora.
            </span>
          </p>
        )}

        {error && (
          <div className="flex flex-col gap-2 rounded-card border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
            <p>No se pudo guardar todo: {error}</p>
            <GhostButton onClick={onRetry}>Reintentar</GhostButton>
          </div>
        )}

        {(records.length > 0 || others.length > 0) && (
          <section className="flex flex-col gap-2">
            <h2 className="t-label">Desbloqueado hoy</h2>
            <ul className="flex flex-col gap-2">
              {[...records, ...others].map((a) => (
                <li key={a.code} className={`card anim-rise flex items-center gap-3 p-3 ${a.record ? "shadow-glow" : ""}`}>
                  <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-full ring-1 ring-reward/40"
                    style={{ backgroundImage: "var(--gradient-reward)" }}
                  >
                    {a.record ? <Trophy className="size-5 text-reward" strokeWidth={1.75} /> : <Medal className="size-5 text-reward" strokeWidth={1.75} />}
                  </span>
                  <span className="t-headline min-w-0 flex-1 text-[15px]">{a.title}</span>
                  {a.record && <span className="chip-brand shrink-0">Récord</span>}
                  <span className="chip-reward num shrink-0">+{formatInteger(a.xp)} XP</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {summary?.nextSession && (
          <div className="card">
            <p className="t-eyebrow">Próxima sesión</p>
            <p className="t-headline mt-1">
              {summary.nextSession.dayName} · {summary.nextSession.title}
            </p>
            <p className="t-meta">
              <span className="num">{summary.nextSession.exercises}</span> ejercicios
            </p>
          </div>
        )}

        {!nothing && (
          <label className="flex flex-col gap-1.5">
            <span className="label">¿Cómo te sentiste? (opcional)</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Con energía, la última serie costó, me molestó el hombro…"
              className="input"
            />
          </label>
        )}
      </div>
      <BottomBar>
        <PrimaryButton onClick={() => onFinish(notes)} disabled={finishing}>
          {finishing ? "Guardando…" : "Terminar"}
        </PrimaryButton>
      </BottomBar>
    </>
  );
}
