import { ShieldCheck } from "lucide-react";
import { CampaignComposer } from "@/components/admin/campaigns/CampaignComposer";
import { CampaignHistory } from "@/components/admin/campaigns/CampaignHistory";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { appTimeZoneName, nowTime, today } from "@/server/clock";
import { countCampaignsOn, listCampaignDistricts, listCampaigns, previewCampaignAudience } from "@/server/push/adminCampaigns";
import { isPushConfigured } from "@/server/push/config";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notificaciones a socios" };

/** Admins: custom notifications (promotions, events, notices) and their history. Linked from Perfil → Administración. */
export default async function AdminNotificationsPage() {
  const user = await requireUser();
  if (!user.isAdmin) {
    return (
      <main>
        <PageHeader title="Notificaciones a socios" back={{ fallback: "/perfil", label: "Volver a Perfil" }} />
        <div className="card">
          <EmptyState icon={ShieldCheck} title="Solo para administradores" body="Esta sección es para el equipo que administra la app del gimnasio." />
        </div>
      </main>
    );
  }
  const now = new Date();
  const todayStr = today(now);
  const [districts, history, todayCount, initialCounts] = await Promise.all([
    listCampaignDistricts(user),
    listCampaigns(user, { now }),
    countCampaignsOn(todayStr),
    previewCampaignAudience(user, { scope: "all", excludeTrainers: false }),
  ]);

  return (
    <main>
      <PageHeader title="Notificaciones a socios" subtitle="Promociones, eventos y avisos" back={{ fallback: "/perfil", label: "Volver a Perfil" }} />
      <div className="flex flex-col gap-8">
        <CampaignComposer
          districts={districts}
          pushOn={isPushConfigured()}
          timeZone={appTimeZoneName()}
          serverNow={{ date: todayStr, time: nowTime(now) }}
          initialCounts={initialCounts}
          todayCount={todayCount}
        />
        <section>
          <SectionHeader title="Historial" />
          <CampaignHistory
            items={history.map((c) => ({
              id: c.id,
              title: c.title,
              body: c.body,
              audienceLabel: c.audienceLabel,
              status: c.status,
              statusLabel: c.statusLabel,
              when: c.when,
              recipientCount: c.recipientCount,
              sentCount: c.sentCount,
              failedCount: c.failedCount,
              canCancel: c.canCancel,
            }))}
          />
        </section>
      </div>
    </main>
  );
}
