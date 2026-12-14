import { CalendarCheck, QrCode, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { IconTile } from "@/components/ui/IconTile";
import { ATTENDANCE_STREAK_EXPLANATION, weeksLabel } from "@/domain/attendance";
import { formatInteger } from "@/lib/formatNumber";
import { AttendanceGoalPicker } from "./AttendanceGoalPicker";
import { SegmentedProgress } from "./ProgressBar";

/** What the attendance UI needs (src/server/attendance getAttendance). Dates are never shown. */
export interface AttendanceCardData {
  hasVisits: boolean;
  totalVisits: number;
  visitsThisMonth: number;
  visitsThisWeek: number;
  weeklyGoal: number;
  currentWeekMet: boolean;
  streakWeeks: number;
  bestStreakWeeks: number;
  jokerAvailable: boolean;
}

const EMPTY_COPY =
  "Escanea tu QR en la entrada para empezar a contar tus visitas";

/** "Esta semana 2/3" with pips toward the goal. */
function ThisWeek({
  visits,
  goal,
  met,
}: {
  visits: number;
  goal: number;
  met: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="t-meta whitespace-nowrap">
        Esta semana{" "}
        <span
          className={`num font-semibold ${met ? "text-success" : "text-ink"}`}
        >
          {visits}/{goal}
        </span>
      </p>
      <SegmentedProgress
        value={visits}
        total={goal}
        label={`Visitas esta semana: ${visits} de ${goal}`}
      />
    </div>
  );
}

/**
 * Hoy: the attendance streak (weeks meeting the visits goal), a different streak from the
 * training one in the level strip, so it always carries its own explanation.
 */
export function AttendanceStrip({
  attendance,
}: {
  attendance: AttendanceCardData;
}) {
  if (!attendance.hasVisits) {
    return (
      <Link
        href="/acceso"
        className="card card-interactive flex items-center gap-3 py-3"
      >
        <IconTile icon={QrCode} tone="neutral" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-headline text-[15px]">Asistencia</span>
          <span className="t-meta">{EMPTY_COPY}</span>
        </span>
      </Link>
    );
  }
  const { streakWeeks, visitsThisWeek, weeklyGoal, currentWeekMet } =
    attendance;
  return (
    <section
      className="card flex items-center gap-3 py-3"
      aria-label="Asistencia al gym"
    >
      <IconTile
        icon={CalendarCheck}
        tone={streakWeeks > 0 ? "reward" : "neutral"}
      />
      <div className="min-w-0 flex-1">
        <p className="t-headline text-[15px]">
          Asistencia: <span className="num">{streakWeeks}</span>{" "}
          {streakWeeks === 1 ? "semana" : "semanas"}
        </p>
        <p className="t-meta">{ATTENDANCE_STREAK_EXPLANATION}</p>
      </div>
      <div className="w-24 shrink-0">
        <ThisWeek
          visits={visitsThisWeek}
          goal={weeklyGoal}
          met={currentWeekMet}
        />
      </div>
    </section>
  );
}

/** Perfil → Progreso: visits, the attendance streak, the month's joker and the weekly goal. */
export function AttendancePanel({
  attendance,
}: {
  attendance: AttendanceCardData;
}) {
  const {
    hasVisits,
    totalVisits,
    visitsThisMonth,
    streakWeeks,
    bestStreakWeeks,
    jokerAvailable,
  } = attendance;
  return (
    <div className="card flex flex-col gap-4">
      {hasVisits ? (
        <>
          <div className="flex items-start gap-3">
            <IconTile
              icon={CalendarCheck}
              tone={streakWeeks > 0 ? "reward" : "neutral"}
            />
            <div className="min-w-0 flex-1">
              <p className="t-headline text-[15px]">
                Asistencia:{" "}
                <span className="num">{weeksLabel(streakWeeks)}</span>
              </p>
              <p className="t-meta">{ATTENDANCE_STREAK_EXPLANATION}</p>
              <p className="t-meta mt-1 text-ink-2">
                <span className="num">{formatInteger(totalVisits)}</span>{" "}
                {totalVisits === 1 ? "visita" : "visitas"} ·{" "}
                <span className="num">{formatInteger(visitsThisMonth)}</span>{" "}
                este mes
                {bestStreakWeeks > streakWeeks && (
                  <>
                    {" · "}mejor racha{" "}
                    <span className="num">{weeksLabel(bestStreakWeeks)}</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <ThisWeek
            visits={attendance.visitsThisWeek}
            goal={attendance.weeklyGoal}
            met={attendance.currentWeekMet}
          />
          {streakWeeks > 0 && (
            <p
              className={`${jokerAvailable ? "chip-success" : "chip"} self-start`}
              title="Una semana sin cumplir tu meta por mes no corta tu racha"
            >
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              {jokerAvailable
                ? "Comodín del mes disponible"
                : "Comodín del mes usado"}
            </p>
          )}
        </>
      ) : (
        <div className="flex items-start gap-3">
          <IconTile icon={QrCode} tone="neutral" />
          <div className="min-w-0 flex-1">
            <p className="t-headline text-[15px]">Sin visitas todavía</p>
            <p className="t-meta">{EMPTY_COPY}</p>
            <Link href="/acceso" className="btn-ghost btn-sm mt-2 -ml-2">
              Ver mi QR
            </Link>
          </div>
        </div>
      )}
      <AttendanceGoalPicker goal={attendance.weeklyGoal} />
    </div>
  );
}
