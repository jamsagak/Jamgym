import { CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Coffee, MessageCircle, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CycleCard } from "@/components/cycle/CycleCard";
import { SavedRoutines } from "@/components/routine/SavedRoutines";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { RecommendationSummary } from "@/components/training/RecommendationCard";
import { StartTrainingButton, TrainThisDayButton } from "@/components/training/TrainingEntry";
import { addDays } from "@/domain/dates";
import type { WeekDayStatus } from "@/domain/routineWeek";
import { today } from "@/server/clock";
import { getWeekPlan, listSavedRoutines, type WeekPlanDay } from "@/server/routines/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mi rutina · Jamgym" };

const SHORT_DAYS = ["", "L", "M", "X", "J", "V", "S", "D"] as const;
const WEEK_LABELS: Record<number, string> = { [-1]: "Semana pasada", 0: "Esta semana", 1: "Próxima semana" };

const STATUS: Record<WeekDayStatus, { label: string; chip: string; dot: string }> = {
  rest: { label: "Descanso", chip: "bg-zinc-800 text-zinc-400", dot: "border-zinc-800 bg-zinc-900 text-zinc-600" },
  done: { label: "Completado", chip: "bg-lime-400/15 text-lime-200", dot: "border-lime-400 bg-lime-400 text-zinc-950" },
  partial: { label: "A medias", chip: "bg-amber-400/15 text-amber-200", dot: "border-amber-400 bg-amber-400/20 text-amber-200" },
  today: { label: "Hoy", chip: "bg-sky-400/15 text-sky-200", dot: "border-sky-400 bg-sky-400/20 text-sky-100" },
  missed: { label: "Pendiente", chip: "bg-red-500/10 text-red-300", dot: "border-red-500/60 bg-zinc-900 text-red-300" },
  upcoming: { label: "Próximo", chip: "bg-zinc-800 text-zinc-300", dot: "border-zinc-600 bg-zinc-900 text-zinc-200" },
  inactive: { label: "Antes de empezar", chip: "bg-zinc-800 text-zinc-500", dot: "border-zinc-800 bg-zinc-900 text-zinc-500" },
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
  const date = today();
  const requested = parseOffset((await searchParams).semana);
  let offset = requested ?? 0;
  const [initialWeek, saved] = await Promise.all([getWeekPlan(user.id, date, addDays(date, offset * 7)), listSavedRoutines(user.id)]);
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
        <div className="card flex flex-col gap-3">
          <p className="text-sm text-zinc-300">
            Aún no tienes una rutina activa. Responde el cuestionario o pídele al coach que te arme una.
          </p>
          <div className="flex gap-2">
            <Link href="/coach" className="btn-primary flex-1">
              <MessageCircle className="size-4" /> Pedir rutina
            </Link>
            <Link href="/onboarding" className="btn-secondary flex-1">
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
            <Link href={`/rutina?semana=${offset - 1}`} aria-label="Semana anterior" className="p-1 text-zinc-400">
              <ChevronLeft className="size-5" />
            </Link>
          ) : (
            <span className="w-7" />
          )}
          <p className="text-center text-sm text-zinc-400">
            <span className="font-semibold text-zinc-200">{WEEK_LABELS[offset] ?? "Semana"}</span> ·{" "}
            {shortDate(week.weekStart)} al {shortDate(week.weekEnd)}
          </p>
          {offset < MAX_WEEK_OFFSET ? (
            <Link href={`/rutina?semana=${offset + 1}`} aria-label="Semana siguiente" className="p-1 text-zinc-400">
              <ChevronRight className="size-5" />
            </Link>
          ) : (
            <span className="w-7" />
          )}
        </div>
        <h1 className="mt-2 text-2xl font-bold">Mi rutina</h1>
        <p className="text-sm text-zinc-400">{week.routineName}</p>
      </header>

      <CycleCard cycle={week.cycle} />

      <section className="card flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="section-title mb-0">
            <CalendarDays className="size-4 text-lime-300" /> Calendario
          </h2>
          <span className="text-sm text-zinc-400">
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
                } ${d.isToday ? "ring-2 ring-sky-400/70 ring-offset-2 ring-offset-zinc-950" : ""}`}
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

      <p className="text-center text-xs text-zinc-500">
        Toca «Editar» en un día para cambiar, quitar, añadir u ordenar sus ejercicios.
      </p>
      <Link href="/coach" className="btn-secondary">
        <MessageCircle className="size-4" /> Pedir cambios al coach
      </Link>
      <SavedRoutines routines={saved} />
    </main>
  );
}

function DayCard({ day, today }: { day: WeekPlanDay; today: string }) {
  const status = STATUS[day.status];

  if (day.status === "rest") {
    return (
      <section id={`dia-${day.dayOfWeek}`} className="flex items-center gap-3 rounded-2xl border border-zinc-900 px-4 py-3">
        <Coffee className="size-4 text-zinc-600" />
        <p className="flex-1 text-sm text-zinc-500">
          <span className="font-medium text-zinc-400">{day.dayName}</span> · {shortDate(day.date)}
        </p>
        <span className={`chip ${status.chip}`}>{status.label}</span>
      </section>
    );
  }

  return (
    <section
      id={`dia-${day.dayOfWeek}`}
      className={`card flex scroll-mt-4 flex-col gap-1 ${day.isToday ? "border-sky-400/50" : ""} ${
        day.status === "inactive" ? "opacity-60" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">
            {day.dayName} <span className="font-normal text-zinc-500">· {shortDate(day.date)}</span>
          </h2>
          <p className="text-sm text-lime-200">{day.title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={`chip ${status.chip}`}>{status.label}</span>
          <Link
            href={`/rutina/editar?dia=${day.dayOfWeek}`}
            aria-label={`Editar ${day.dayName}`}
            className="-mr-2 flex h-9 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <Pencil className="size-3.5" /> Editar
          </Link>
        </div>
      </div>
      <ul className="mt-1 flex flex-col divide-y divide-zinc-800">
        {day.items.map((item) => (
          <li key={item.exerciseId}>
            <Link
              href={`/ejercicios/${item.exerciseId}${day.isToday ? "#registrar" : ""}`}
              className="flex items-center gap-3 py-2.5"
            >
              <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm leading-snug font-medium">
                  {item.doneToday && <CheckCircle2 className="size-4 text-lime-300" />}
                  {item.exerciseName}
                </p>
                <p className="text-xs text-zinc-400">
                  {item.recommendation.type === "cardio" ? (
                    <RecommendationSummary rec={item.recommendation} />
                  ) : (
                    <>
                      {item.sets} series · {item.repMin}–{item.repMax} reps ·{" "}
                      <span className="text-lime-200">
                        <RecommendationSummary rec={item.recommendation} />
                      </span>
                    </>
                  )}
                </p>
              </div>
              <ChevronRight className="size-4 text-zinc-600" />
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
