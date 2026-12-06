"use client";

import {
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Dumbbell,
  Flame,
  Footprints,
  Gauge,
  Medal,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useState } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import type { PhaseTarget } from "@/domain/periodization";
import { MUSCLE_GROUP_LABELS } from "@/domain/types";
import type { SessionSummary, TrainingItem, TrainingPlan } from "@/server/training/service";
import { useNow } from "./hooks";
import { fmtKg, formatClock, type CardioEntry, type ExerciseProgress, type SessionTotals, type TrainingSession } from "./session";
import { ExerciseMenu, ReplacedNote, SkippedList, type TodayChangesApi } from "./TodayChanges";
import { BottomBar, CompactGuide, EffortChips, GhostButton, PrimaryButton, Stepper } from "./ui";

function prescription(item: TrainingItem): string {
  if (item.cardio) return `${item.cardio.durationMin} min · ${item.cardio.speedKmh} km/h · ${item.cardio.inclinePct} %`;
  const s = item.strength!;
  const weight = s.bodyweight && !s.weightKg ? "peso corporal" : s.weightKg === null ? "elige peso" : fmtKg(s.weightKg);
  return `${s.sets} × ${s.targetReps} · ${weight}`;
}

function Title({ eyebrow, title, subtitle }: { eyebrow?: string; title: string; subtitle?: string }) {
  return (
    <div>
      {eyebrow && <p className="text-sm font-semibold tracking-wide text-lime-300 uppercase">{eyebrow}</p>}
      <h1 className="mt-1 text-[1.7rem] leading-tight font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1.5 text-base text-slate-400">{subtitle}</p>}
    </div>
  );
}

/** This week's effort target; in deload weeks, also why the session is lighter. */
function PhaseNote({ phase, compact = false }: { phase: PhaseTarget; compact?: boolean }) {
  const tone = phase.deload ? "border-violet-400/40 bg-violet-400/10 text-violet-100" : "border-[#1f3157] bg-[#111c33] text-slate-200";
  return (
    <div className={`flex items-start gap-2.5 rounded-2xl border px-4 ${compact ? "py-2.5" : "py-3"} text-sm ${tone}`}>
      <Gauge className={`mt-0.5 size-4 shrink-0 ${phase.deload ? "text-violet-300" : "text-lime-300"}`} aria-hidden />
      <div className="flex flex-col gap-0.5">
        {!compact && <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">{phase.title}</p>}
        <p className="font-medium">{phase.effort}</p>
        {!compact && phase.note && <p className="text-slate-300">{phase.note}</p>}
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
        <div className="grid grid-cols-3 gap-2">
          <Stat icon={<Clock className="size-4" />} label="Duración" value={`~${plan.estimatedMinutes} min`} />
          <Stat icon={<Dumbbell className="size-4" />} label="Ejercicios" value={String(plan.items.length)} />
          <Stat icon={<Flame className="size-4" />} label="Racha" value={String(plan.streak)} />
        </div>

        <PhaseNote phase={plan.phase} />

        {other && (
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm">
            <p className="text-amber-100">
              Ya tienes otro entrenamiento en curso hoy: <span className="font-semibold">{other.title}</span>. Si empiezas este, el
              progreso sin guardar de aquel se descarta (lo ya guardado se queda en tu historial).
            </p>
            <GhostButton onClick={onResumeOther}>Continuar {other.title}</GhostButton>
          </div>
        )}

        {doneToday > 0 && (
          <p className="rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3 text-sm text-slate-300">
            Hoy ya registraste {doneToday} de estos ejercicios. Puedes repetirlos o saltarlos durante el entrenamiento.
          </p>
        )}

        <ol className="flex flex-col gap-2">
          <li className="flex items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3">
            <Footprints className="size-5 shrink-0 text-lime-300" />
            <div className="flex-1">
              <p className="font-semibold">Calentamiento</p>
              <p className="text-sm text-slate-400">~{plan.warmUp.minutes} min · específico para este día</p>
            </div>
          </li>
          {plan.items.map((item, i) => (
            <li key={item.exerciseId} className="flex items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] px-3 py-2.5">
              <span className="relative block shrink-0">
                <ExerciseThumb image={item.guide.images[0]} cardio={item.type === "cardio"} placeholderClassName="bg-[#1a2a4a] text-slate-400" />
                <span className="absolute -top-1.5 -left-1.5 flex size-5 items-center justify-center rounded-full bg-[#1a2a4a] text-[11px] font-semibold text-slate-200 ring-2 ring-[#111c33]">
                  {i + 1}
                </span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold">
                  {item.name}
                  {item.doneToday && <CheckCircle2 className="size-4 text-lime-300" aria-label="Hecho hoy" />}
                </p>
                <p className="text-sm text-lime-200">{prescription(item)}</p>
                <ReplacedNote today={today} item={item} />
              </div>
              <button
                type="button"
                onClick={() => setMenuFor(item)}
                disabled={today.busy}
                aria-label={`Opciones de ${item.name}`}
                className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/5 hover:text-white focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none disabled:opacity-40"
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

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-[#1f3157] bg-[#111c33] p-3">
      <span className="flex items-center gap-1 text-xs font-medium text-slate-400">
        {icon} {label}
      </span>
      <span className="text-lg font-bold tabular-nums">{value}</span>
    </div>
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
            <h2 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">Series de aproximación</h2>
            <p className="-mt-1 text-sm text-slate-400">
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
        <button type="button" onClick={() => onDone(true)} className="h-10 text-sm font-medium text-slate-400 hover:text-slate-200">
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
      <label className="group flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3 transition-colors has-[:checked]:border-lime-400/60 has-[:checked]:bg-lime-400/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-300/70">
        <input type="checkbox" checked={checked} onChange={() => onToggle(id)} className="sr-only" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`font-semibold ${checked ? "text-slate-300 line-through decoration-lime-400/60" : "text-white"}`}>{title}</span>
          <span className="text-sm text-slate-400">{detail}</span>
        </span>
        <span
          aria-hidden
          className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-[#2c4675] text-[#0a0f1a] group-has-[:checked]:border-lime-400 group-has-[:checked]:bg-lime-400"
        >
          <Check className="size-4 opacity-0 group-has-[:checked]:opacity-100" strokeWidth={3} />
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
        <p className="text-sm font-semibold tracking-wide text-lime-300 uppercase">
          Ejercicio {position} de {total} · {MUSCLE_GROUP_LABELS[item.muscleGroup]}
        </p>
        <h1 className="mt-1 text-2xl leading-tight font-bold tracking-tight">{item.name}</h1>
      </div>
      <CompactGuide name={item.name} images={item.guide.images} instructions={item.guide.instructions} />
    </div>
  );
}

function DoneSets({ progress }: { progress: ExerciseProgress }) {
  if (!progress.sets.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Series hechas">
      {progress.sets.map((s, i) => (
        <li key={i} className="flex items-center gap-1 rounded-full bg-lime-400/15 px-2.5 py-1 text-xs font-semibold text-lime-200">
          <Check className="size-3.5" strokeWidth={3} /> {s.weightKg > 0 ? `${fmtKg(s.weightKg)} × ${s.reps}` : `${s.reps} reps`}
        </li>
      ))}
    </ul>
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
}) {
  const s = item.strength!;
  const step = item.incrementKg > 0 ? item.incrementKg : 2.5;
  const { draft } = progress;

  if (progress.status !== "pending") {
    const skipped = progress.status === "skipped";
    return (
      <>
        <div className="flex flex-col gap-5">
          <ExerciseHeader item={item} position={position} total={total} />
          <div className="flex flex-col gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] p-4">
            <p className="flex items-center gap-2 font-semibold">
              {skipped ? <SkipForward className="size-5 text-slate-400" /> : <CheckCircle2 className="size-5 text-lime-300" />}
              {skipped ? "Ejercicio saltado" : `Hecho: ${progress.sets.length} series`}
            </p>
            <DoneSets progress={progress} />
          </div>
        </div>
        <BottomBar>
          <PrimaryButton onClick={onNext}>Siguiente</PrimaryButton>
          <div className="grid grid-cols-2 gap-2">
            {skipped ? <GhostButton onClick={onRedo}>Hacerlo ahora</GhostButton> : <GhostButton onClick={onExtraSet}><Plus className="size-4" /> Serie extra</GhostButton>}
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
          <p className="text-3xl font-black tabular-nums" aria-live="polite">
            Serie {setNumber} <span className="text-slate-500">de {progress.targetSets}</span>
          </p>
          <p className="pb-1 text-sm text-slate-400">
            {s.repMin}–{s.repMax} reps
          </p>
        </div>
        <DoneSets progress={progress} />
        {s.weightKg === null && !s.bodyweight ? (
          <p className="rounded-2xl border border-sky-400/30 bg-sky-400/10 px-4 py-3 text-sm text-sky-100">
            Primera vez: elige un peso que te deje unas {s.targetReps} repeticiones con 2–3 en reserva.
          </p>
        ) : (
          <p className="-mt-2 text-sm text-slate-400">{s.reason}</p>
        )}
        <PhaseNote phase={phase} compact />
        <Stepper
          label={s.bodyweight ? "Lastre (kg)" : "Peso (kg)"}
          value={draft.weightKg}
          step={step}
          unit="kg"
          onChange={(weightKg) => onDraft({ weightKg })}
        />
        <Stepper label="Repeticiones" value={draft.reps} step={1} min={1} max={300} onChange={(reps) => onDraft({ reps })} />
        <EffortChips value={draft.rpe} onChange={(rpe) => onDraft({ rpe })} />
      </div>
      <BottomBar>
        <PrimaryButton onClick={onSetDone} disabled={draft.reps < 1}>
          <Check className="size-6" strokeWidth={3} /> Serie hecha
        </PrimaryButton>
        <div className="grid grid-cols-3 gap-2">
          <GhostButton onClick={onBack} disabled={!canGoBack}>
            <ChevronLeft className="size-4" /> Anterior
          </GhostButton>
          <GhostButton onClick={onAddSet}>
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
          <p className="flex items-center gap-2 rounded-2xl border border-[#1f3157] bg-[#111c33] p-4 font-semibold">
            {skipped ? <SkipForward className="size-5 text-slate-400" /> : <CheckCircle2 className="size-5 text-lime-300" />}
            {skipped || !progress.cardio
              ? "Ejercicio saltado"
              : `Hecho: ${progress.cardio.durationMin} min · ${progress.cardio.speedKmh} km/h · ${progress.cardio.inclinePct} %`}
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
        <div className="flex items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] p-3">
          <Timer className="size-5 shrink-0 text-lime-300" />
          <span className="flex-1 text-3xl font-bold tabular-nums" aria-label="Cronómetro">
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
            <button type="button" aria-label="Reiniciar cronómetro" onClick={() => setWatch({ startedAt: null, accumulatedMs: 0 })} className="p-2 text-slate-400">
              <RotateCcw className="size-4" />
            </button>
          )}
        </div>
        <Stepper label="Duración (min)" value={entry.durationMin} step={1} min={0.5} max={600} unit="min" onChange={(durationMin) => set({ durationMin })} />
        <Stepper label="Velocidad (km/h)" value={entry.speedKmh} step={0.5} max={40} unit="km/h" onChange={(speedKmh) => set({ speedKmh })} />
        <Stepper label="Inclinación (%)" value={entry.inclinePct} step={1} max={40} unit="%" onChange={(inclinePct) => set({ inclinePct })} />
        <EffortChips value={entry.rpe} onChange={(rpe) => set({ rpe })} />
        <p className="text-xs text-slate-500">{c.reason}</p>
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

const RING = 2 * Math.PI * 110;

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
        <p className="text-sm font-semibold tracking-wide text-lime-300 uppercase">Descanso</p>
        <div className="relative size-64">
          <svg viewBox="0 0 240 240" className="size-full -rotate-90" aria-hidden>
            <circle cx="120" cy="120" r="110" fill="none" stroke="#1a2a4a" strokeWidth="12" />
            <circle
              cx="120"
              cy="120"
              r="110"
              fill="none"
              stroke="#a3e635"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={RING * (1 - fraction)}
              className="transition-[stroke-dashoffset] duration-200 ease-linear motion-reduce:transition-none"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-7xl font-black tabular-nums" role="timer" aria-live="off" aria-label={`Quedan ${remaining} segundos`}>
              {formatClock(remaining)}
            </span>
          </div>
        </div>
        <div className="grid w-full grid-cols-2 gap-2">
          <GhostButton onClick={onAdd} className="h-12 text-base">
            +15 s
          </GhostButton>
          <GhostButton onClick={onSkip} className="h-12 text-base">
            Saltar <SkipForward className="size-4" />
          </GhostButton>
        </div>
        <div className="w-full rounded-2xl border border-[#1f3157] bg-[#111c33] p-4 text-left">
          <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Siguiente</p>
          <p className="mt-1 text-lg font-semibold">{nextLabel}</p>
          <p className="text-sm text-lime-200">{nextDetail}</p>
        </div>
        <button
          type="button"
          onClick={onToggleSound}
          aria-pressed={sound}
          className="flex items-center gap-2 rounded-full px-3 py-2 text-sm text-slate-400 hover:text-slate-200"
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
  onRetry,
  onFinish,
  finishing,
}: {
  session: TrainingSession;
  totals: SessionTotals;
  summary: SessionSummary | null;
  loading: boolean;
  error: string | null;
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
          <span className="flex size-16 items-center justify-center rounded-full bg-lime-400 text-[#0a0f1a] shadow-lg shadow-lime-400/20">
            <Check className="size-9" strokeWidth={3} />
          </span>
          <h1 className="text-[1.7rem] leading-tight font-bold tracking-tight">
            {nothing ? "Entrenamiento terminado" : "¡Entrenamiento completado!"}
          </h1>
          <p className="text-slate-400">{session.title}</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Stat icon={<Clock className="size-4" />} label="Tiempo" value={formatClock(elapsed)} />
          <Stat icon={<Dumbbell className="size-4" />} label="Series" value={String(summary?.totalSets ?? totals.sets)} />
          <Stat icon={<Medal className="size-4" />} label="Volumen" value={fmtKg(summary?.volumeKg ?? totals.volumeKg)} />
          <Stat icon={<Trophy className="size-4" />} label="XP ganada" value={summary ? `+${summary.xpGained}` : loading ? "…" : "—"} />
        </div>

        {streak > 0 && (
          <p className="flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-amber-100">
            <Flame className="size-6 shrink-0 text-amber-300" />
            <span>
              Racha de <span className="font-bold">{streak}</span> {streak === 1 ? "entrenamiento" : "entrenamientos"} seguidos
            </span>
          </p>
        )}

        {error && (
          <div className="flex flex-col gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-100">
            <p>No se pudo guardar todo: {error}</p>
            <GhostButton onClick={onRetry}>Reintentar</GhostButton>
          </div>
        )}

        {(records.length > 0 || others.length > 0) && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">Desbloqueado hoy</h2>
            <ul className="flex flex-col gap-2">
              {[...records, ...others].map((a) => (
                <li key={a.code} className="flex items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3">
                  {a.record ? <Trophy className="size-5 shrink-0 text-amber-300" /> : <Medal className="size-5 shrink-0 text-lime-300" />}
                  <span className="flex-1 text-sm font-medium">{a.title}</span>
                  <span className="text-xs font-semibold text-lime-300">+{a.xp} XP</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {summary?.nextSession && (
          <div className="rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3">
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Próxima sesión</p>
            <p className="mt-1 font-semibold">
              {summary.nextSession.dayName} · {summary.nextSession.title}
            </p>
            <p className="text-sm text-slate-400">{summary.nextSession.exercises} ejercicios</p>
          </div>
        )}

        {!nothing && (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">¿Cómo te sentiste? (opcional)</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Con energía, la última serie costó, me molestó el hombro…"
              className="rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3 text-base text-white outline-none placeholder:text-slate-500 focus:border-lime-400"
            />
          </label>
        )}
      </div>
      <BottomBar>
        <PrimaryButton onClick={() => onFinish(notes)} disabled={finishing || (loading && !nothing)}>
          {finishing ? "Guardando…" : "Terminar"}
        </PrimaryButton>
      </BottomBar>
    </>
  );
}
