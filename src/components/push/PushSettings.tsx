"use client";

import { BellRing } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { pushDeviceStatusAction, updatePushPreferencesAction } from "@/app/notificaciones/actions";
import { DetailsRow } from "@/components/profile/DetailsRow";
import { IosInstallGuide } from "@/components/pwa/IosInstallGuide";
import { iosInstallBrowser } from "@/components/pwa/installStore";
import { Toggle } from "@/components/social/SocialSettings";
import { useToast } from "@/components/ui/Toast";
import { MORNING_TIME_OPTIONS, PUSH_PREFERENCE_LABELS, type PushPreferences } from "@/domain/push";
import { currentSubscription, pushSupport, subscribePush, unsubscribePush, type PushSupport } from "./pushClient";

type DeviceState = "loading" | "on" | "off";

interface PushSettingsProps {
  publicKey: string;
  preferences: PushPreferences;
}

/**
 * State of the push settings: THIS device's subscription (subscribe / unsubscribe) and the
 * person's preferences (server side, they apply to every device of the person).
 */
function usePushSettings({ publicKey, preferences: initial }: PushSettingsProps) {
  const { show } = useToast();
  const [support, setSupport] = useState<PushSupport>("unsupported");
  const [device, setDevice] = useState<DeviceState>("loading");
  const [prefs, setPrefs] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const s = pushSupport();
      setSupport(s);
      const subscription = await currentSubscription().catch(() => null);
      let on = false;
      if (subscription) {
        const status = await pushDeviceStatusAction(subscription.endpoint).catch(() => null);
        on = Boolean(status?.ok && status.data.subscribed);
      }
      if (!cancelled) setDevice(on ? "on" : "off");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleDevice = async (value: boolean) => {
    setBusy(true);
    if (value) {
      const result = await subscribePush(publicKey);
      setSupport(pushSupport());
      if (result === "subscribed") setDevice("on");
      else if (result === "denied") show({ title: "Notificaciones bloqueadas", description: "Actívalas en los ajustes del navegador para este sitio.", variant: "error" });
      else show({ title: "No se pudieron activar", description: "Inténtalo de nuevo en un momento.", variant: "error" });
    } else {
      const ok = await unsubscribePush();
      if (ok) setDevice("off");
      else show({ title: "No se pudieron desactivar", description: "Inténtalo de nuevo en un momento.", variant: "error" });
    }
    setBusy(false);
  };

  const update = (patch: Partial<PushPreferences>) =>
    startTransition(async () => {
      const previous = prefs;
      setPrefs({ ...prefs, ...patch });
      const result = await updatePushPreferencesAction(patch);
      if (result.ok) setPrefs(result.data);
      else {
        setPrefs(previous);
        show({ title: result.error, variant: "error" });
      }
    });

  const status =
    device === "loading" ? "…" : device === "on" ? "Activadas en este celular" : support === "ios-install" ? "Instala la app para recibirlas" : "Desactivadas en este celular";

  return { support, device, prefs, pending, busy, toggleDevice, update, status };
}

type PushSettingsState = ReturnType<typeof usePushSettings>;

/** The settings themselves: the device switch, one switch per kind and the morning time. */
function PushSettingsBody({ state }: { state: PushSettingsState }) {
  const { support, device, prefs, pending, busy, toggleDevice, update } = state;
  const [guide, setGuide] = useState(false);
  const browser = typeof window !== "undefined" ? iosInstallBrowser(window.navigator.userAgent, window.navigator.maxTouchPoints) : null;

  if (support === "ios-install") {
    return (
      <div className="flex flex-col gap-3">
        <p className="t-meta">En iPhone, las notificaciones llegan solo a la app instalada en tu pantalla de inicio. Instálala y actívalas desde ahí.</p>
        {browser && (
          <button type="button" className="btn-secondary btn-sm self-start" onClick={() => setGuide(true)}>
            Cómo instalarla
          </button>
        )}
        {guide && browser && <IosInstallGuide browser={browser} onClose={() => setGuide(false)} />}
      </div>
    );
  }
  if (support === "unsupported") {
    return <p className="t-meta">Este navegador no puede recibir notificaciones. Prueba con la app instalada o con Chrome.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <Toggle
        label="Recibir en este celular"
        detail={
          support === "denied"
            ? "Las bloqueaste en el navegador: actívalas en los ajustes del navegador para este sitio."
            : "Recordatorios y avisos aunque la app esté cerrada. Nunca de 21:00 a 07:00."
        }
        checked={device === "on"}
        disabled={busy || device === "loading" || (support === "denied" && device !== "on")}
        onChange={(v) => void toggleDevice(v)}
      />
      <p className="label mt-3">Qué quieres recibir</p>
      <div className="flex flex-col divide-y divide-hairline">
        {PUSH_PREFERENCE_LABELS.map(({ key, label, detail }) => (
          <Toggle key={key} label={label} detail={detail} checked={prefs[key]} disabled={pending} onChange={(v) => update({ [key]: v })} />
        ))}
      </div>
      <label className="mt-3 flex flex-col gap-1.5">
        <span className="label">Hora del recordatorio de entrenamiento</span>
        <select className="input" value={prefs.morningTime} disabled={pending || !prefs.trainingReminder} onChange={(e) => update({ morningTime: e.target.value })}>
          {[...new Set([...MORNING_TIME_OPTIONS, prefs.morningTime])].sort().map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <p className="t-meta mt-3">Las promociones y avisos del gym te llegan siempre que tengas las notificaciones activadas.</p>
      <p className="t-meta mt-1">Los avisos de la app siguen en Notificaciones aunque apagues estos.</p>
    </div>
  );
}

/** Perfil → "Notificaciones en el celular" (a `.list-group` row that unfolds the settings). */
export function PushSettings(props: PushSettingsProps) {
  const state = usePushSettings(props);
  return (
    <DetailsRow icon={BellRing} title="Notificaciones en el celular" subtitle={state.status}>
      <PushSettingsBody state={state} />
    </DetailsRow>
  );
}

/** Notificaciones → Ajustes (the gear of the bell's page): the same settings in a card. */
export function PushSettingsPanel(props: PushSettingsProps) {
  const state = usePushSettings(props);
  return (
    <section className="card flex flex-col gap-3" aria-labelledby="push-settings-title">
      <div>
        <h2 id="push-settings-title" className="t-headline text-[15px]">
          Notificaciones en el celular
        </h2>
        <p className="t-meta">{state.status}</p>
      </div>
      <PushSettingsBody state={state} />
    </section>
  );
}
