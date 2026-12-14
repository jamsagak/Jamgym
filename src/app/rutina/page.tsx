import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Coffee, MessageCircle, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CycleCard } from "@/components/cycle/CycleCard";
import { RoutineProposals } from "@/components/routine/RoutineProposals";
import { SavedRoutines } from "@/components/routine/SavedRoutines";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { ExerciseRow } from "@/components/routine/ExerciseRow";
import { StartTrainingButton, TrainThisDayButton } from "@/components/training/TrainingEntry";
import { EmptyState } from "@/components/ui/EmptyState";
import { preloadTabTopBar, TabTopBar } from "@/components/nav/TabTopBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { addDays, formatDayLabel } from "@/domain/dates";
import { startDayPhrase, type WeekDayStatus } from "@/domain/routineWeek";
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

/** Day status: label for screen readers and the day card chip (null = no chip). */
const STATUS: Record<WeekDayStatus, { label: string; chip: string | null }> = {
  rest: { label: "Descanso", chip: "chip" },
  done: { label: "Completado", chip: "chip-success" },
  partial: { label: "A medias", chip: "chip bg-warning/12 text-warning" },
  today: { label: "Hoy", chip: "chip-brand" },
  missed: { label: "Pendiente", chip: "chip bg-warning/10 text-warning" },
  upcoming: { label: "Próximo", chip: null },
  inactive: { label: "Antes de empezar", chip: "chip text-faint" },
};

/**
 * Week-strip pill per status: fill/border, text color and the marker under the date. Rest days
 * read quieter through no fill, no marker and a regular weight, never through low contrast.
 */
function pillStyle(status: WeekDayStatus): { box: string; marker: "dot" | "check" | "warn" | null } {
  switch (status) {
    case "rest":
      return { box: "border-transparent text-faint", marker: null };
    case "done":
      return { box: "border-success/30 bg-success/15 text-success", marker: "check" };
    case "partial":
    case "missed":
      return { box: "border-hairline bg-raised text-ink", marker: "warn" };
    case "inactive":
      return { box: "border-hairline bg-raised/50 text-faint", marker: null };
    default:
      return { box: "border-hairline bg-raised text-ink", marker: "dot" };
  }
}

/** "14–20 dic", or "28 dic–3 ene" across months. */
function weekRange(start: string, end: string): string {
  const startLabel = formatDayLabel(start, "short");
  const endLabel = formatDayLabel(end, "short");
  const [startDay, startMonth] = startLabel.split(" ");
  return startMonth === endLabel.split(" ")[1] ? `${startDay}–${endLabel}` : `${startLabel}–${endLabel}`;
}

const MAX_WEEK_OFFSET = 8;

function parseOffset(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.max(-MAX_WEEK_OFFSET, Math.min(MAX_WEEK_OFFSET, n)) : null;
}

export default async function RoutinePage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const user = await requireUser();
  preloadTabTopBar(user.id);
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
      <main>
        <TabTopBar />
        <PageHeader title="Mi rutina" />
        <div className="flex flex-col gap-8">
          <RoutineProposals proposals={proposals} />
          <div className="card">
            <EmptyState
              icon={CalendarDays}
              title="Arma tu rutina"
              body={
                coachOn
                  ? "Aún no tienes una rutina activa. Responde el cuestionario o pídele al coach que te arme una."
                  : "Aún no tienes una rutina activa. Responde el cuestionario y te armamos una."
              }
              action={
                <>
                  {coachOn && (
                    <Link href="/coach" className="btn-primary">
                      <MessageCircle className="size-4" aria-hidden="true" /> Pedir rutina
                    </Link>
                  )}
                  <Link href="/onboarding?from=/rutina" className={coachOn ? "btn-ghost" : "btn-primary"}>
                    Cuestionario
                  </Link>
                </>
              }
            />
          </div>
          <SavedRoutines routines={saved} />
        </div>
      </main>
    );
  }

  // Days before the routine started are not part of it: they never count as planned.
  const trainingDays = week.days.filter((d) => d.status !== "rest" && d.date >= week.routineStartedOn);
  const completed = trainingDays.filter((d) => d.status === "done").length;
  const beforeStart = trainingDays.length === 0 && week.days.some((d) => d.status !== "rest");
  // The one card that opens by default and carries the primary action: today's, else the next one.
  const focusDay =
    week.days.find((d) => d.isToday && d.status !== "rest")?.dayOfWeek ?? week.days.find((d) => d.status === "upcoming")?.dayOfWeek ?? null;

  return (
    <main>
      <TabTopBar />
      <PageHeader
        title="Mi rutina"
        subtitle={
          <>
            {week.routineName}
            {trainer && (
              <span className="chip ml-2 align-middle">Rutina de tu entrenador{trainer.name ? ` ${trainer.name}` : ""}</span>
            )}
          </>
        }
      />

      <div className="flex flex-col gap-8">
        <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 -my-2 glass-bar px-4 py-2 backdrop-blur-xl">
          <nav className="card p-3" aria-label="Semana">
            <div className="flex items-center justify-between gap-2">
              {offset > -MAX_WEEK_OFFSET ? (
                <Link href={`/rutina?semana=${offset - 1}`} aria-label="Semana anterior" className="btn-icon hit-44 size-9">
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </Link>
              ) : (
                <span className="size-9" />
              )}
              <div className="min-w-0 text-center">
                <p className="t-headline text-[15px]">{WEEK_LABELS[offset] ?? "Semana"}</p>
                <p className="t-meta">
                  <span className="num">{weekRange(week.weekStart, week.weekEnd)}</span> ·{" "}
                  {beforeStart ? (
                    week.planStartsOn ? (
                      `Tu plan empieza ${startDayPhrase(week.planStartsOn, date)}`
                    ) : (
                      "Antes de tu rutina"
                    )
                  ) : (
                    <>
                      <span className="num">
                        {completed}/{trainingDays.length}
                      </span>{" "}
                      entrenamientos
                    </>
                  )}
                </p>
              </div>
              {offset < MAX_WEEK_OFFSET ? (
                <Link href={`/rutina?semana=${offset + 1}`} aria-label="Semana siguiente" className="btn-icon hit-44 size-9">
                  <ChevronRight className="size-5" aria-hidden="true" />
                </Link>
              ) : (
                <span className="size-9" />
              )}
            </div>
            <ol className="mt-3 grid grid-cols-7 gap-1.5">
              {week.days.map((d) => {
                const pill = pillStyle(d.status);
                return (
                  <li key={d.dayOfWeek}>
                    <a
                      href={`#dia-${d.dayOfWeek}`}
                      aria-label={`${d.dayName} ${Number(d.date.slice(8))}: ${STATUS[d.status].label}`}
                      aria-current={d.isToday ? "date" : undefined}
                      className={`hit-44 flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-control border transition duration-(--dur-fast) active:scale-95 motion-reduce:active:scale-100 ${pill.box} ${
                        d.isToday ? "shadow-glow ring-2 ring-brand-strong" : ""
                      }`}
                    >
                      <span className={`text-eyebrow uppercase ${d.status === "rest" ? "font-normal" : "font-semibold"}`}>{SHORT_DAYS[d.dayOfWeek]}</span>
                      <span className="num text-sm leading-none">{Number(d.date.slice(8))}</span>
                      <span className="flex h-3 items-center" aria-hidden="true">
                        {pill.marker === "check" ? (
                          <Check className="size-3" strokeWidth={3} />
                        ) : pill.marker === "dot" ? (
                          <span className="size-1 rounded-full bg-ink-2" />
                        ) : pill.marker === "warn" ? (
                          <span className="size-1 rounded-full bg-warning" />
                        ) : null}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>

        <RoutineProposals proposals={proposals} />

        <CycleCard cycle={week.cycle} />

        <div className="flex flex-col gap-3">
          {week.days.map((d) => (
            <DayCard key={d.dayOfWeek} day={d} today={date} focus={d.dayOfWeek === focusDay} />
          ))}
        </div>

        {coachOn && (
          <Link href="/coach" className="btn-secondary">
            <MessageCircle className="size-4" aria-hidden="true" /> Pedir cambios al coach
          </Link>
        )}
        <SavedRoutines routines={saved} />
      </div>
    </main>
  );
}

const THUMBS = 3;

function DayCard({ day, today, focus }: { day: WeekPlanDay; today: string; focus: boolean }) {
  const status = STATUS[day.status];
  const dateLabel = formatDayLabel(day.date, "short");

  if (day.status === "rest") {
    return (
      <section id={`dia-${day.dayOfWeek}`} className="card-quiet flex min-h-14 scroll-mt-48 items-center gap-3 py-3">
        <Coffee className="size-5 shrink-0 text-muted" strokeWidth={1.75} aria-hidden="true" />
        <p className="t-meta flex-1">
          <span className="font-medium text-ink-2">{day.dayName}</span> · <span className="num">{dateLabel}</span>
          {day.isToday && <span className="text-ink-2"> · hoy</span>}
        </p>
        <span className="chip">{status.label}</span>
      </section>
    );
  }

  return (
    <details
      id={`dia-${day.dayOfWeek}`}
      open={focus}
      className={`${day.status === "inactive" ? "card-quiet" : "card"} group scroll-mt-48 p-0 ${day.isToday ? "border-brand-strong/40" : ""}`}
    >
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-card px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            <span className="t-eyebrow">
              {day.dayName} · <span className="num">{dateLabel}</span>
            </span>
            {status.chip && <span className={`${status.chip} h-5 px-2 text-[11px]`}>{status.label}</span>}
          </span>
          <span className="t-headline mt-0.5 truncate">{day.title}</span>
          <span className="t-meta">
            <span className="num">{day.items.length}</span> {day.items.length === 1 ? "ejercicio" : "ejercicios"}
          </span>
        </span>
        <span
          className={`flex shrink-0 -space-x-3 group-open:hidden max-[380px]:hidden ${day.status === "inactive" ? "opacity-60" : ""}`}
          aria-hidden="true"
        >
          {day.items.slice(0, THUMBS).map((item) => (
            <span key={item.exerciseId} className="block rounded-control ring-2 ring-canvas">
              <ExerciseThumb image={item.thumbnail} cardio={item.recommendation.type === "cardio"} />
            </span>
          ))}
        </span>
        <ChevronDown
          className="size-5 shrink-0 text-dim group-open:rotate-180 motion-safe:transition-transform motion-safe:duration-(--dur-base)"
          aria-hidden="true"
        />
      </summary>
      <div className="divide-y divide-hairline border-t border-hairline">
        {day.items.map((item) => (
          <ExerciseRow key={item.exerciseId} item={item} href={`/ejercicios/${item.exerciseId}${day.isToday ? "#registrar" : ""}`} />
        ))}
      </div>
      <div className="flex items-center gap-2 border-t border-hairline p-3">
        <Link href={`/rutina/editar?dia=${day.dayOfWeek}`} aria-label={`Editar ${day.dayName}`} className="btn-ghost btn-sm shrink-0">
          <Pencil className="size-4" aria-hidden="true" /> Editar día
        </Link>
        <div className="min-w-0 flex-1">
          {day.isToday ? (
            <StartTrainingButton date={today} dayOfWeek={day.dayOfWeek} compact />
          ) : (
            <TrainThisDayButton date={today} dayOfWeek={day.dayOfWeek} primary={focus} />
          )}
        </div>
      </div>
    </details>
  );
}
