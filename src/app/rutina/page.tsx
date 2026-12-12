import { CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Coffee, MessageCircle, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CycleCard } from "@/components/cycle/CycleCard";
import { RoutineProposals } from "@/components/routine/RoutineProposals";
import { SavedRoutines } from "@/components/routine/SavedRoutines";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { RecommendationSummary } from "@/components/training/RecommendationCard";
import { StartTrainingButton, TrainThisDayButton } from "@/components/training/TrainingEntry";
import { addDays } from "@/domain/dates";
import type { WeekDayStatus } from "@/domain/routineWeek";
import { today } from "@/server/clock";
import { getActiveRoutineTrainer, getWeekPlan, listSavedRoutines, type WeekPlanDay } from "@/server/routines/service";
import { listRoutineProposals } from "@/server/trainer/assignments";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { isCoachEnabled } from "@/ai/coach";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mi rutina" };

const SHORT_DAYS = ["", "L", "M", "X", "J", "V", "S", "D"] as const;
const WEEK_LABELS: Record<number, string> = { [-1]: "Semana pasada", 0: "Esta semana", 1: "Próxima semana" };

const STATUS: Record<WeekDayStatus, { label: string; chip: string; dot: string }> = {
  rest: { label: "Descanso", chip: "bg-raised text-muted", dot: "border-line bg-surface text-faint" },
  done: { label: "Completado", chip: "bg-success/15 text-success", dot: "border-success bg-success text-canvas" },
  partial: { label: "A medias", chip: "bg-warning/15 text-warning", dot: "border-warning bg-warning/20 text-warning" },
  today: { label: "Hoy", chip: "bg-brand/15 text-accent-soft", dot: "border-brand-strong bg-brand/20 text-ink" },
  missed: { label: "Pendiente", chip: "bg-warning/10 text-warning", dot: "border-warning/60 bg-surface text-warning" },
  upcoming: { label: "Próximo", chip: "bg-raised text-ink-2", dot: "border-dim bg-surface text-ink" },
  inactive: { label: "Antes de empezar", chip: "bg-raised text-faint", dot: "border-line bg-surface text-faint" },
};

function shortDate(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(d)}/${Number(m)}`;
}

const MAX_WEEK_OFFSET = 8;

function parseOffset(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.max(-MAX_WEEK_OFFSET, Math.min(MAX_WEEK_OFFSET, n)) : null;
}

export default async function RoutinePage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const user = await requireUser();
  const coachOn = isCoachEnabled() && coachEntitled(user);
  const date = today();
  const requested = parseOffset((await searchParams).semana);
  let offset = requested ?? 0;
  const [initialWeek, saved, proposals, trainer] = await Promise.all([
    getWeekPlan(user.id, date, addDays(date, offset * 7)),
    listSavedRoutines(user.id),
    listRoutineProposals(user.id),
    getActiveRoutineTrainer(user.id),
  ]);
  let week = initialWeek;
  // Nothing left to train this week (e.g. on Sunday): open next week by default.
  if (requested === null && week && !week.days.some((d) => d.status === "today" || d.status === "upcoming")) {
    offset = 1;
    week = await getWeekPlan(user.id, date, addDays(date, 7));
  }

  if (!week) {
    return (
      <main className="flex flex-col gap-5">
        <h1 className="text-2xl font-bold">Mi rutina</h1>
        <RoutineProposals proposals={proposals} />
        <div className="card flex flex-col gap-3">
          <p className="text-sm text-ink-2">
            {coachOn
              ? "Aún no tienes una rutina activa. Responde el cuestionario o pídele al coach que te arme una."
              : "Aún no tienes una rutina activa. Responde el cuestionario y te armamos una."}
          </p>
          <div className="flex gap-2">
            {coachOn && (
              <Link href="/coach" className="btn-primary flex-1">
                <MessageCircle className="size-4" /> Pedir rutina
              </Link>
            )}
            <Link href="/onboarding" className={`${coachOn ? "btn-secondary" : "btn-primary"} flex-1`}>
              Cuestionario
            </Link>
          </div>
        </div>
        <SavedRoutines routines={saved} />
      </main>
    );
  }

  const trainingDays = week.days.filter((d) => d.status !== "rest");
  const completed = trainingDays.filter((d) => d.status === "done").length;

  return (
    <main className="flex flex-col gap-5">
      <header>
        <div className="flex items-center justify-between gap-2">
          {offset > -MAX_WEEK_OFFSET ? (
            <Link href={`/rutina?semana=${offset - 1}`} aria-label="Semana anterior" className="p-1 text-muted">
              <ChevronLeft className="size-5" />
            </Link>
          ) : (
            <span className="w-7" />
          )}
          <p className="text-center text-sm text-muted">
            <span className="font-semibold text-ink">{WEEK_LABELS[offset] ?? "Semana"}</span> ·{" "}
            {shortDate(week.weekStart)} al {shortDate(week.weekEnd)}
          </p>
          {offset < MAX_WEEK_OFFSET ? (
            <Link href={`/rutina?semana=${offset + 1}`} aria-label="Semana siguiente" className="p-1 text-muted">
              <ChevronRight className="size-5" />
            </Link>
          ) : (
            <span className="w-7" />
          )}
        </div>
        <h1 className="mt-2 text-2xl font-bold">Mi rutina</h1>
        <p className="text-sm text-muted">{week.routineName}</p>
        {trainer && (
          <p className="chip mt-1 bg-brand/15 text-accent-soft">
            Rutina de tu entrenador{trainer.name ? ` ${trainer.name}` : ""}
          </p>
        )}
      </header>

      <RoutineProposals proposals={proposals} />

      <CycleCard cycle={week.cycle} />

      <section className="card flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="section-title mb-0">
            <CalendarDays className="size-4 text-accent" /> Calendario
          </h2>
          <span className="text-sm text-muted">
            {completed}/{trainingDays.length} entrenamientos
          </span>
        </div>
        <ol className="grid grid-cols-7 gap-1.5">
          {week.days.map((d) => (
            <li key={d.dayOfWeek}>
              <a
                href={`#dia-${d.dayOfWeek}`}
                aria-label={`${d.dayName}: ${STATUS[d.status].label}`}
                className={`flex aspect-square flex-col items-center justify-center rounded-xl border text-sm font-semibold ${
                  STATUS[d.status].dot
                } ${d.isToday ? "ring-2 ring-brand-strong/80 ring-offset-2 ring-offset-canvas" : ""}`}
              >
                {d.status === "done" ? <Check className="size-4" strokeWidth={3} /> : SHORT_DAYS[d.dayOfWeek]}
              </a>
            </li>
          ))}
        </ol>
      </section>

      <div className="flex flex-col gap-3">
        {week.days.map((d) => (
          <DayCard key={d.dayOfWeek} day={d} today={date} />
        ))}
      </div>

      <p className="text-center text-xs text-faint">
        Toca «Editar» en un día para cambiar, quitar, añadir u ordenar sus ejercicios.
      </p>
      {coachOn && (
        <Link href="/coach" className="btn-secondary">
          <MessageCircle className="size-4" /> Pedir cambios al coach
        </Link>
      )}
      <SavedRoutines routines={saved} />
    </main>
  );
}

function DayCard({ day, today }: { day: WeekPlanDay; today: string }) {
  const status = STATUS[day.status];

  if (day.status === "rest") {
    return (
      <section id={`dia-${day.dayOfWeek}`} className="flex items-center gap-3 rounded-2xl border border-surface px-4 py-3">
        <Coffee className="size-4 text-dim" />
        <p className="flex-1 text-sm text-faint">
          <span className="font-medium text-muted">{day.dayName}</span> · {shortDate(day.date)}
        </p>
        <span className={`chip ${status.chip}`}>{status.label}</span>
      </section>
    );
  }

  return (
    <section
      id={`dia-${day.dayOfWeek}`}
      className={`card flex scroll-mt-4 flex-col gap-1 ${day.isToday ? "border-brand-strong/60" : ""} ${
        day.status === "inactive" ? "opacity-60" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">
            {day.dayName} <span className="font-normal text-faint">· {shortDate(day.date)}</span>
          </h2>
          <p className="text-sm text-accent-soft">{day.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={`chip ${status.chip}`}>{status.label}</span>
          <Link
            href={`/rutina/editar?dia=${day.dayOfWeek}`}
            aria-label={`Editar ${day.dayName}`}
            className="-mr-2 flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-ink-2 hover:bg-raised hover:text-white"
          >
            <Pencil className="size-3.5" /> Editar
          </Link>
        </div>
      </div>
      <ul className="mt-1 flex flex-col divide-y divide-line">
        {day.items.map((item) => (
          <li key={item.exerciseId}>
            <Link
              href={`/ejercicios/${item.exerciseId}${day.isToday ? "#registrar" : ""}`}
              className="flex items-center gap-3 py-2.5"
            >
              <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm leading-snug font-medium">
                  {item.doneToday && <CheckCircle2 className="size-4 text-success" />}
                  {item.exerciseName}
                </p>
                <p className="text-xs text-muted">
                  {item.recommendation.type === "cardio" ? (
                    <RecommendationSummary rec={item.recommendation} />
                  ) : (
                    <>
                      {item.sets} series · {item.repMin}–{item.repMax} reps ·{" "}
                      <span className="text-accent-soft">
                        <RecommendationSummary rec={item.recommendation} />
                      </span>
                    </>
                  )}
                </p>
              </div>
              <ChevronRight className="size-4 text-dim" />
            </Link>
          </li>
        ))}
      </ul>
      {day.isToday ? (
        <div className="mt-2">
          <StartTrainingButton date={today} dayOfWeek={day.dayOfWeek} compact />
        </div>
      ) : (
        <TrainThisDayButton date={today} dayOfWeek={day.dayOfWeek} />
      )}
    </section>
  );
}
