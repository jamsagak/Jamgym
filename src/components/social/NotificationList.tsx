"use client";

import { BellOff, CalendarCheck, CalendarPlus, CalendarX, CheckCheck, ClipboardList, CopyPlus, Flag, Megaphone, UserCheck, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/amigos/actions";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconTile } from "@/components/ui/IconTile";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { useToast } from "@/components/ui/Toast";
import { Avatar } from "./Avatar";

export interface NotificationItem {
  id: string;
  type:
    | "friend_request"
    | "friend_accepted"
    | "routine_copied"
    | "trainer_routine"
    | "session_invite"
    | "session_accepted"
    | "session_cancelled"
    | "session_declined"
    | "duo_completed"
    | "challenge_invite"
    | "challenge_accepted"
    | "announcement";
  read: boolean;
  /** Bold first line (the gym's announcements: their title). */
  headline: string | null;
  text: string;
  href: string;
  /** Relative time ("hace 2 h", "ayer", "12 dic"). */
  dateLabel: string;
  /** Created today (app time zone): goes under "Hoy", otherwise under "Antes". */
  isToday: boolean;
  actor: { username: string | null; name: string | null; image: string | null } | null;
}

const ICONS = {
  friend_request: UserPlus,
  friend_accepted: UserCheck,
  routine_copied: CopyPlus,
  trainer_routine: ClipboardList,
  session_invite: CalendarPlus,
  session_accepted: CalendarCheck,
  session_cancelled: CalendarX,
  session_declined: CalendarX,
  duo_completed: Users,
  challenge_invite: Flag,
  challenge_accepted: Flag,
  announcement: Megaphone,
} as const;

/** The actor's name in semibold inside the sentence (the text always starts from the same label). */
function Sentence({ text, actor }: { text: string; actor: NotificationItem["actor"] }) {
  const who = actor?.name ?? (actor?.username ? `@${actor.username}` : null);
  const at = who ? text.indexOf(who) : -1;
  if (!who || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className="font-semibold">{who}</span>
      {text.slice(at + who.length)}
    </>
  );
}

function NotificationRow({ n, dotSlot }: { n: NotificationItem; dotSlot: boolean }) {
  const Icon = ICONS[n.type];
  const router = useRouter();
  return (
    <li>
      <Link
        href={n.href}
        onClick={async (e) => {
          if (n.read || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          // Mark it read before navigating: a navigation discards a pending server action, and the
          // destination tab may come from the router cache, so the bell could keep counting it.
          // The action's revalidatePath clears that cache before the push.
          e.preventDefault();
          await markNotificationReadAction(n.id).catch(() => undefined);
          router.push(n.href);
        }}
        className={`flex min-h-16 items-center gap-3 px-4 py-3 transition duration-(--dur-fast) hover:bg-raised/60 active:bg-raised ${n.read ? "" : "bg-tint"}`}
      >
        {n.read ? (
          dotSlot && <span className="size-2 shrink-0" aria-hidden="true" />
        ) : (
          <span className="size-2 shrink-0 rounded-full bg-brand-strong">
            <span className="sr-only">Sin leer</span>
          </span>
        )}
        {n.actor?.username ? (
          <span className="relative shrink-0">
            <Avatar name={n.actor.name} username={n.actor.username} image={n.actor.image} />
            <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-overlay text-ink-2 ring-2 ring-surface">
              <Icon className="size-3" strokeWidth={2} aria-hidden="true" />
            </span>
          </span>
        ) : (
          <IconTile icon={Icon} size="lg" />
        )}
        <span className="min-w-0 flex-1">
          {n.headline && <span className="block text-[15px] font-semibold text-ink">{n.headline}</span>}
          <span className={`t-body block ${n.read ? "" : "text-ink"}`}>
            <Sentence text={n.text} actor={n.actor} />
          </span>
          <span className="t-meta mt-0.5 block">{n.dateLabel}</span>
        </span>
      </Link>
    </li>
  );
}

/** /notificaciones: "Hoy" and "Antes"; tap to open (marks it read), or "Marcar todas como leídas". */
export function NotificationList({ items }: { items: NotificationItem[] }) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const unread = items.filter((n) => !n.read).length;

  const markAll = () =>
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();
      if (result.ok) router.refresh();
      else show({ title: result.error, variant: "error" });
    });

  if (!items.length) {
    return (
      <section className="card">
        <EmptyState icon={BellOff} title="Todo al día" body="Aquí verás solicitudes, actividad de tus amigos y avisos del gym." />
      </section>
    );
  }

  const groups = [
    { key: "hoy", title: "Hoy", items: items.filter((n) => n.isToday) },
    { key: "antes", title: "Antes", items: items.filter((n) => !n.isToday) },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-8">
      {unread > 0 && (
        <button type="button" onClick={markAll} disabled={pending} className="btn-ghost btn-sm -my-3 -mr-2 self-end">
          <CheckCheck className="size-4" strokeWidth={1.75} /> Marcar todas como leídas
        </button>
      )}
      {groups.map((g) => (
        <section key={g.key}>
          <SectionHeader title={g.title} />
          <ul className="list-group">
            {g.items.map((n) => (
              <NotificationRow key={n.id} n={n} dotSlot={unread > 0} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
