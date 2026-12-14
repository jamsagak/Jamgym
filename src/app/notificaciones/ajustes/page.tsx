import { PushSettingsPanel } from "@/components/push/PushSettings";
import { PageHeader } from "@/components/ui/PageHeader";
import { pushPublicKey } from "@/server/push/config";
import { getPushPreferences } from "@/server/push/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ajustes de notificaciones" };

/** Phone notification settings, reached from the gear of /notificaciones (same settings as Perfil). */
export default async function NotificationSettingsPage() {
  const user = await requireUser();
  const pushKey = pushPublicKey();
  const preferences = pushKey ? await getPushPreferences(user.id) : null;

  return (
    <main className="flex flex-col gap-8">
      <PageHeader title="Ajustes de notificaciones" back={{ fallback: "/notificaciones" }} />
      {pushKey && preferences ? (
        <PushSettingsPanel publicKey={pushKey} preferences={preferences} />
      ) : (
        <p className="t-meta">Las notificaciones en el celular no están disponibles por ahora. Los avisos siguen llegando a la campana.</p>
      )}
    </main>
  );
}
