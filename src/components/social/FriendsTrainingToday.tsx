import { CalendarClock, CheckCircle2, ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import type { FriendTrainingToday } from "@/server/social/activity";
import { Avatar } from "./Avatar";

/** Tomorrow's agreed session, shown as one line under the friends row. */
export interface TomorrowSession {
  name: string;
  /** Local `HH:MM`. */
  time: string;
}

/**
 * Hoy → "Amigos que entrenan hoy" (compact). Renders when there are friends training today
 * or a session agreed for tomorrow (titled "Próximo entreno juntos" when that is all it
 * shows); otherwise nothing.
 */
export function FriendsTrainingTodayCard({ friends, tomorrow = null }: { friends: FriendTrainingToday[]; tomorrow?: TomorrowSession | null }) {
  if (!friends.length && !tomorrow) return null;
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="section-title">
          <Users className="size-4 text-accent" /> {friends.length ? "Amigos que entrenan hoy" : "Próximo entreno juntos"}
        </h2>
        <Link href="/juntos#hoy" className="mb-2 flex items-center text-xs text-muted hover:text-ink">
          Entrenar juntos <ChevronRight className="size-3" />
        </Link>
      </div>
      {friends.length > 0 && (
        <ul className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {friends.map((f) => (
            <li key={f.username} className="shrink-0">
              <Link href={`/amigos/${f.username}`} className="card flex w-36 flex-col items-center gap-1.5 p-3 text-center hover:border-line-strong">
                <Avatar name={f.name} username={f.username} image={f.image} />
                <span className="w-full truncate text-sm font-medium">{f.name || `@${f.username}`}</span>
                {f.sessionTime && <span className="w-full truncate text-xs text-accent-soft">Entrenan juntos a las {f.sessionTime}</span>}
                <span className={`flex w-full items-center justify-center gap-1 truncate text-xs ${f.trained ? "text-success" : "text-muted"}`}>
                  {f.trained ? (
                    <>
                      <CheckCircle2 className="size-3 shrink-0" /> Ya entrenó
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
      {tomorrow && (
        <Link href="/juntos#sesiones" className={`card flex items-center gap-2 py-3 text-sm hover:border-line-strong ${friends.length ? "mt-2" : ""}`}>
          <CalendarClock className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            Mañana entrenas con <span className="font-medium">{tomorrow.name}</span> a las <span className="num">{tomorrow.time}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
        </Link>
      )}
    </section>
  );
}
