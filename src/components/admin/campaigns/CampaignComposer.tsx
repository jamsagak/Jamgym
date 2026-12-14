"use client";

import { CalendarClock, Moon, Send, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createCampaignAction, previewCampaignAudienceAction } from "@/app/admin/notificaciones/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { Toggle } from "@/components/social/SocialSettings";
import { FormError } from "@/components/ui/FormError";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import {
  CAMPAIGN_BODY_MAX,
  CAMPAIGN_DESTINATIONS,
  CAMPAIGN_FIRST_TIME,
  CAMPAIGN_LAST_TIME,
  CAMPAIGN_TITLE_MAX,
  campaignDraftError,
  campaignScheduleError,
  describeCampaignAudience,
  formatCampaignMoment,
  MAX_CAMPAIGNS_PER_DAY,
  sendNowError,
  type CampaignAudience,
} from "@/domain/campaigns";
import { CampaignPreview } from "./CampaignPreview";

export interface DistrictOption {
  district: string;
  label: string;
  members: number;
}

type When = "now" | "later";
const CUSTOM = "custom";

/** `YYYY-MM-DD` and `HH:MM` now in `timeZone` (the app's, America/Lima). */
function localNow(timeZone: string): { date: string; time: string } {
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  return { date, time };
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-PE")} ${n === 1 ? one : many}`;

/**
 * Admin → "Notificaciones a socios": write a short message, pick where it leads and who gets it
 * (live count), see how it looks on a phone, then send it now or schedule it (app time zone).
 * Both paths ask for confirmation. Night (21:00–07:00) disables "Enviar ahora".
 */
export function CampaignComposer({
  districts,
  pushOn,
  timeZone,
  serverNow,
  initialCounts,
  todayCount,
}: {
  districts: DistrictOption[];
  /** Web Push configured: phone pushes and scheduling available. */
  pushOn: boolean;
  timeZone: string;
  serverNow: { date: string; time: string };
  initialCounts: { recipients: number; phones: number };
  /** Campaigns already counted today (scheduled or sent). */
  todayCount: number;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [destination, setDestination] = useState<string>(CAMPAIGN_DESTINATIONS[0].key);
  const [customPath, setCustomPath] = useState("/");
  const [scope, setScope] = useState<"all" | "district">("all");
  const [district, setDistrict] = useState(districts[0]?.district ?? "");
  const [excludeTrainers, setExcludeTrainers] = useState(false);
  const [when, setWhen] = useState<When>("now");
  const [date, setDate] = useState(serverNow.date);
  const [time, setTime] = useState("10:00");
  const [now, setNow] = useState(serverNow);
  const [counts, setCounts] = useState(initialCounts);
  const [counting, setCounting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The night lock follows the real clock while the page stays open.
  useEffect(() => {
    const update = () => setNow(localNow(timeZone));
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, [timeZone]);

  const audience: CampaignAudience | null = useMemo(
    () => (scope === "all" ? { scope: "all", excludeTrainers } : district ? { scope: "district", district, excludeTrainers } : null),
    [scope, district, excludeTrainers],
  );

  // Live recipient count (debounced; the first render already has the "everyone" count).
  useEffect(() => {
    if (!audience) return;
    let cancelled = false;
    setCounting(true);
    const id = setTimeout(async () => {
      const result = await previewCampaignAudienceAction(audience).catch(() => null);
      if (cancelled) return;
      setCounting(false);
      if (result?.ok) setCounts(result.data);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [audience]);

  const url = destination === CUSTOM ? customPath.trim() : (CAMPAIGN_DESTINATIONS.find((d) => d.key === destination)?.path ?? "/");
  const nightError = sendNowError(now.time);
  const limitReached = when === "now" && todayCount >= MAX_CAMPAIGNS_PER_DAY;
  const scheduleError = when === "later" ? campaignScheduleError({ date, time }, now) : null;
  const draftError = campaignDraftError({ title, body, url });
  const blocker = draftError ?? (!audience ? "Elige una sede." : when === "now" ? nightError : scheduleError);
  const maxDate = useMemo(() => {
    const d = new Date(`${now.date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 30);
    return d.toISOString().slice(0, 10);
  }, [now.date]);

  const review = () => {
    setError(blocker);
    if (!blocker && !limitReached) setConfirm(true);
  };

  const submit = () =>
    startTransition(async () => {
      const result = await createCampaignAction({
        title,
        body,
        url,
        audience,
        sendAt: when === "later" ? { date, time } : null,
      });
      if (!result.ok) {
        setConfirm(false);
        setError(result.error);
        return;
      }
      setConfirm(false);
      setError(null);
      setTitle("");
      setBody("");
      if (result.data.status === "sent") {
        show({
          variant: "info",
          title: "Notificación enviada",
          description: `${plural(result.data.recipients, "persona la verá", "personas la verán")} en la app${pushOn ? ` · ${plural(result.data.sent, "celular", "celulares")}` : ""}.`,
        });
      } else {
        show({ variant: "info", title: "Notificación programada", description: `Saldrá ${formatCampaignMoment({ date, time }, now.date)}.` });
      }
      router.refresh();
    });

  const audienceLabel = audience ? describeCampaignAudience(audience) : "";
  const reach = counting ? "Contando…" : `${plural(counts.recipients, "persona", "personas")}${pushOn ? ` · ${counts.phones.toLocaleString("es-PE")} con el celular activado` : ""}`;

  return (
    <section className="flex flex-col gap-6">
      <div className="card flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="flex items-baseline justify-between">
            <span className="label">Título</span>
            <span className="t-meta num">
              {title.length}/{CAMPAIGN_TITLE_MAX}
            </span>
          </span>
          <input
            className="input"
            value={title}
            maxLength={CAMPAIGN_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ej.: ¡Promo de diciembre!"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="flex items-baseline justify-between">
            <span className="label">Mensaje</span>
            <span className="t-meta num">
              {body.length}/{CAMPAIGN_BODY_MAX}
            </span>
          </span>
          <textarea
            className="input min-h-24 py-3"
            value={body}
            maxLength={CAMPAIGN_BODY_MAX}
            rows={3}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Ej.: Trae a un amigo gratis esta semana. Pregunta en recepción."
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label">Al tocarla, abre</span>
          <select className="input" value={destination} onChange={(e) => setDestination(e.target.value)}>
            {CAMPAIGN_DESTINATIONS.map((d) => (
              <option key={d.key} value={d.key}>
                {d.label}
              </option>
            ))}
            <option value={CUSTOM}>Otra sección de la app…</option>
          </select>
        </label>
        {destination === CUSTOM && (
          <label className="flex flex-col gap-1.5">
            <span className="label">Ruta dentro de la app</span>
            <input
              className="input"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder="/juntos#retos"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <span className="t-meta">Empieza con / (por ejemplo /logros). No se permiten enlaces a otros sitios.</span>
          </label>
        )}
      </div>

      <div className="card flex flex-col gap-3">
        <span className="label">Para quién</span>
        <SegmentedControl
          label="Para quién"
          items={[
            { key: "all", label: "Todos" },
            { key: "district", label: "Por sede" },
          ]}
          active={scope}
          onChange={(k) => setScope(k as "all" | "district")}
        />
        {scope === "district" &&
          (districts.length ? (
            <select className="input" value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="Sede">
              {districts.map((d) => (
                <option key={d.district} value={d.district}>
                  {d.label} ({plural(d.members, "socio", "socios")})
                </option>
              ))}
            </select>
          ) : (
            <p className="t-meta">Aún no hay socios vinculados con sede.</p>
          ))}
        <Toggle label="Excluir entrenadores" checked={excludeTrainers} onChange={setExcludeTrainers} />
        <p className="flex items-center gap-2 border-t border-hairline pt-3 text-[15px] text-ink" aria-live="polite">
          <Users className="size-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Llegará a <span className="font-semibold">{reach}</span>
          </span>
        </p>
        <p className="t-meta">Llega a la campana de cada socio y, si activó las notificaciones, también a su celular.</p>
      </div>

      <div className="flex flex-col gap-3">
        <span className="label">Así se verá en el celular</span>
        <CampaignPreview title={title} body={body} />
      </div>

      <div className="card flex flex-col gap-3">
        <span className="label">Cuándo</span>
        <SegmentedControl
          label="Cuándo"
          items={[
            { key: "now", label: "Enviar ahora" },
            ...(pushOn ? [{ key: "later", label: "Programar" }] : []),
          ]}
          active={when}
          onChange={(k) => setWhen(k as When)}
        />
        {when === "now" && nightError && (
          <p className="flex items-start gap-2 t-meta">
            <Moon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            {nightError}
          </p>
        )}
        {when === "later" && (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="label">Fecha</span>
              <input type="date" className="input" min={now.date} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label">Hora</span>
              <input
                type="time"
                className="input"
                min={CAMPAIGN_FIRST_TIME}
                max={CAMPAIGN_LAST_TIME}
                step={300}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
            <p className="t-meta col-span-2">
              Entre las {CAMPAIGN_FIRST_TIME} y las {CAMPAIGN_LAST_TIME} (hora de Lima). De noche no se envían notificaciones.
            </p>
          </div>
        )}
        {!pushOn && <p className="t-meta">Las notificaciones al celular no están configuradas: por ahora solo llegará a la campana de la app.</p>}
        <p className="t-meta">
          Hoy: {Math.min(todayCount, MAX_CAMPAIGNS_PER_DAY)} de {MAX_CAMPAIGNS_PER_DAY} notificaciones.
          {limitReached && " Llegaste al máximo de hoy: prográmala para otro día."}
        </p>
        {error && <FormError>{error}</FormError>}
        <button type="button" className="btn-primary w-full" disabled={pending || limitReached || (when === "now" && Boolean(nightError))} onClick={review}>
          {when === "now" ? <Send className="size-4" aria-hidden="true" /> : <CalendarClock className="size-4" aria-hidden="true" />}
          {when === "now" ? "Enviar ahora" : "Programar"}
        </button>
      </div>

      {confirm && audience && (
        <BottomSheet
          title={when === "now" ? `¿Enviar a ${plural(counts.recipients, "persona", "personas")}?` : "¿Programar la notificación?"}
          subtitle={
            when === "now"
              ? `Se enviará a ${plural(counts.recipients, "persona", "personas")}${pushOn ? ` (${counts.phones} con el celular activado)` : ""}. No se puede deshacer.`
              : `Saldrá ${formatCampaignMoment({ date, time }, now.date)} a ${audienceLabel.charAt(0).toLowerCase()}${audienceLabel.slice(1)}. Puedes cancelarla antes.`
          }
          onClose={() => setConfirm(false)}
          footer={
            <div className="flex gap-2">
              <button type="button" className="btn-neutral flex-1" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button type="button" className="btn-primary flex-1" disabled={pending} onClick={submit}>
                {when === "now" ? "Enviar" : "Programar"}
              </button>
            </div>
          }
        >
          <div className="flex flex-col gap-3 pb-2">
            <CampaignPreview title={title} body={body} />
            <p className="t-meta">
              {audienceLabel} · abre {destination === CUSTOM ? url : CAMPAIGN_DESTINATIONS.find((d) => d.key === destination)?.label}
            </p>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
