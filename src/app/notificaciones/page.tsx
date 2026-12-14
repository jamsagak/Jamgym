import { NotificationList } from "@/components/social/NotificationList";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatRelative } from "@/domain/dates";
import { appTimeZone, today } from "@/server/clock";
import { listNotifications } from "@/server/social/notifications";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notificaciones" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await listNotifications(user.id);
  const now = new Date();
  const todayKey = today(now);

  return (
    <main className="flex flex-col gap-8">
      <PageHeader title="Notificaciones" back={{ fallback: "/" }} />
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
