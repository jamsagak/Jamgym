import { CalendarClock, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { ListRow } from "@/components/ui/ListRow";
import { SectionHeader } from "@/components/ui/SectionHeader";
import type { FriendTrainingToday } from "@/server/social/activity";
import { Avatar } from "./Avatar";

/** Tomorrow's agreed session, shown as one line under the friends row. */
export interface TomorrowSession {
  name: string;
  /** Local `HH:MM`. */
  time: string;
}

const firstName = (f: FriendTrainingToday) => f.name?.trim().split(/\s+/)[0] || `@${f.username}`;

/** "Beto ya entrenó hoy", "Beto y Carla ya entrenaron", "Beto ya entrenó · Carla entrena hoy". */
function summaryTitle(friends: FriendTrainingToday[]): string {
  const trained = friends.filter((f) => f.trained).map(firstName);
  const pending = friends.filter((f) => !f.trained).map(firstName);
  if (!pending.length) return trained.length === 1 ? `${trained[0]} ya entrenó hoy` : `${trained.join(" y ")} ya entrenaron`;
  if (!trained.length) return pending.length === 1 ? `${pending[0]} entrena hoy` : `${pending.join(" y ")} entrenan hoy`;
  return `${trained.join(" y ")} ya entrenó · ${pending.join(" y ")} entrena hoy`;
}

function summarySubtitle(friends: FriendTrainingToday[]) {
  const session = friends.find((f) => f.sessionTime);
  if (session) {
    return (
      <>
        Entrenan juntos a las <span className="num">{session.sessionTime}</span>
      </>
    );
  }
  const only = friends.length === 1 ? friends[0] : undefined;
  return only && !only.trained && only.dayTitle ? `Toca: ${only.dayTitle}` : undefined;
}

/**
 * Hoy → "Amigos que entrenan hoy" (compact). Renders when there are friends training today
 * or a session agreed for tomorrow (titled "Próximo entreno juntos" when that is all it
 * shows); otherwise nothing. One or two friends fit in a single row; three or more scroll.
 */
export function FriendsTrainingTodayCard({ friends, tomorrow = null }: { friends: FriendTrainingToday[]; tomorrow?: TomorrowSession | null }) {
  if (!friends.length && !tomorrow) return null;
  const carousel = friends.length >= 3;
  const tomorrowRow = tomorrow && (
    <ListRow
      href="/juntos#sesiones"
      icon={CalendarClock}
      title={
        <>
          Mañana entrenas con <span className="font-semibold">{tomorrow.name}</span>
        </>
      }
      subtitle={
        <>
          A las <span className="num">{tomorrow.time}</span>
        </>
      }
      chevron
    />
  );

  return (
    <section>
      <SectionHeader
        title={friends.length ? "Amigos que entrenan hoy" : "Próximo entreno juntos"}
        action={carousel ? { href: "/juntos#hoy", label: "Entrenar juntos" } : undefined}
      />
      {carousel && (
        <ul className="relative fade-x no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
          {friends.map((f) => (
            <li key={f.username} className="shrink-0">
              <Link
                href={`/amigos/${f.username}`}
                className="card card-interactive flex w-28 flex-col items-center gap-1.5 p-3 text-center"
              >
                <Avatar name={f.name} username={f.username} image={f.image} ring={f.trained ? "success" : undefined} />
                <span className="mt-1 w-full truncate text-sm font-semibold text-ink">{firstName(f)}</span>
                {f.sessionTime && (
                  <span className="t-meta w-full truncate text-ink-2">
                    Juntos <span className="num">{f.sessionTime}</span>
                  </span>
                )}
                <span className={`t-meta flex w-full items-center justify-center gap-1 truncate ${f.trained ? "text-success" : ""}`}>
                  {f.trained ? (
                    <>
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" /> Ya entrenó
                    </>
                  ) : f.dayTitle ? (
                    <span className="truncate">Toca: {f.dayTitle}</span>
                  ) : f.sessionTime ? (
                    <span className="truncate">Todavía no entrena</span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {(!carousel && friends.length > 0) || tomorrowRow ? (
        <div className={`list-group ${carousel ? "mt-3" : ""}`}>
          {!carousel && friends.length > 0 && (
            <ListRow
              href="/juntos#hoy"
              leading={
                <span className="flex shrink-0 -space-x-2">
                  {friends.map((f) => (
                    <Avatar key={f.username} name={f.name} username={f.username} image={f.image} size="sm" ring={f.trained ? "success" : undefined} />
                  ))}
                </span>
              }
              title={summaryTitle(friends)}
              subtitle={summarySubtitle(friends)}
              chevron
            />
          )}
          {tomorrowRow}
        </div>
      ) : null}
    </section>
  );
}
