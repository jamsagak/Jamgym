import { Settings } from "lucide-react";
import Link from "next/link";
import { NotificationList } from "@/components/social/NotificationList";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatRelative } from "@/domain/dates";
import { appTimeZone, today } from "@/server/clock";
import { pushPublicKey } from "@/server/push/config";
import { listNotifications } from "@/server/social/notifications";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notificaciones" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await listNotifications(user.id);
  const now = new Date();
  const todayKey = today(now);
  // The gear opens the phone notification settings (only when Web Push is configured).
  const pushOn = pushPublicKey() !== null;

  return (
    <main className="flex flex-col gap-8">
      <PageHeader
        title="Notificaciones"
        back={{ fallback: "/" }}
        action={
          pushOn ? (
            <Link href="/notificaciones/ajustes" className="btn-icon hover:text-ink" aria-label="Ajustes de notificaciones" title="Ajustes de notificaciones">
              <Settings className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </Link>
          ) : undefined
        }
      />
      <NotificationList
        items={items.map((n) => ({
          id: n.id,
          type: n.type,
          read: n.read,
          headline: n.headline,
          text: n.text,
          href: n.href,
          dateLabel: formatRelative(n.createdAt, now, appTimeZone()),
          isToday: today(n.createdAt) === todayKey,
          actor: n.actor,
        }))}
      />
    </main>
  );
}
