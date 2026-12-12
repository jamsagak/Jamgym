import { CheckCircle2, ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import type { FriendTrainingToday } from "@/server/social/activity";
import { Avatar } from "./Avatar";

/** Hoy → "Amigos que entrenan hoy" (compact; the caller hides it when empty). */
export function FriendsTrainingTodayCard({ friends }: { friends: FriendTrainingToday[] }) {
  if (!friends.length) return null;
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="section-title">
          <Users className="size-4 text-accent" /> Amigos que entrenan hoy
        </h2>
        <Link href="/amigos" className="mb-2 flex items-center text-xs text-muted hover:text-ink">
          Amigos <ChevronRight className="size-3" />
        </Link>
      </div>
      <ul className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {friends.map((f) => (
          <li key={f.username} className="shrink-0">
            <Link href={`/amigos/${f.username}`} className="card flex w-36 flex-col items-center gap-1.5 p-3 text-center hover:border-line-strong">
              <Avatar name={f.name} username={f.username} image={f.image} />
              <span className="w-full truncate text-sm font-medium">{f.name || `@${f.username}`}</span>
              <span className={`flex w-full items-center justify-center gap-1 truncate text-xs ${f.trained ? "text-success" : "text-muted"}`}>
                {f.trained ? (
                  <>
                    <CheckCircle2 className="size-3 shrink-0" /> Ya entrenó
                  </>
                ) : f.sessionTime ? (
                  <span className="truncate">Entrenan juntos a las {f.sessionTime}</span>
                ) : (
                  <span className="truncate">Toca: {f.dayTitle}</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
