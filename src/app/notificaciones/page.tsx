import { BackButton } from "@/components/ui/BackButton";
import { NotificationList } from "@/components/social/NotificationList";
import { formatAchievementDate } from "@/domain/achievementLog";
import { appTimeZone } from "@/server/clock";
import { listNotifications } from "@/server/social/notifications";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notificaciones · Jamgym" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await listNotifications(user.id);
  const timeZone = appTimeZone();

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-2">
        <BackButton fallback="/perfil" />
        <h1 className="text-2xl font-bold">Notificaciones</h1>
      </header>
      <NotificationList
        items={items.map((n) => ({
          id: n.id,
          type: n.type,
          read: n.read,
          text: n.text,
          href: n.href,
          dateLabel: formatAchievementDate(n.createdAt, timeZone),
          actor: n.actor,
        }))}
      />
    </main>
  );
}
