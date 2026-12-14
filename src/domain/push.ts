/**
 * Web Push notifications (phone reminders): kinds, per-person preferences, quiet hours and the
 * daily cap. Pure: the server layer (src/server/push) supplies the app-time-zone clock.
 *
 * Privacy: a push lands on the lock screen. Titles and bodies only ever carry a first name, a
 * routine or day title, counts and links inside the app: never the access QR, the member code,
 * the DNI, the TNT photo, an email or anything health related.
 */

/** Automatic reminders, decided by the scheduler (src/domain/pushSchedule.ts). They share the daily cap. */
export const SCHEDULED_PUSH_KINDS = ["training_reminder", "streak_risk", "weekly_goal", "motivation"] as const;
export type ScheduledPushKind = (typeof SCHEDULED_PUSH_KINDS)[number];

/**
 * Every push kind. `social` = something a person did (friend request, invitation to train, a
 * trainer's routine, a challenge): sent at once. `promotions` = a message the gym sends from the
 * admin panel (campaigns): always on, there is no switch to turn it off (owner decision
 * 2026-12). `access` = the welcome right after the member's own door scan (always on, and the
 * only kind sent in the quiet hours: gyms open before 07:00). None counts toward the daily cap.
 */
export const PUSH_KINDS = [...SCHEDULED_PUSH_KINDS, "social", "promotions", "access"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export function isScheduledPushKind(kind: PushKind): kind is ScheduledPushKind {
  return (SCHEDULED_PUSH_KINDS as readonly string[]).includes(kind);
}

/** Kinds every person with notifications on receives: no preference switch can turn them off. */
export const ALWAYS_ON_PUSH_KINDS = ["promotions", "access"] as const;
export type AlwaysOnPushKind = (typeof ALWAYS_ON_PUSH_KINDS)[number];
/** Kinds a person can turn off one by one. */
export type OptionalPushKind = Exclude<PushKind, AlwaysOnPushKind>;

/** At most this many automatic reminders per person and app day (social pushes and campaigns excluded). */
export const MAX_SCHEDULED_PUSHES_PER_DAY = 2;

/** Quiet hours (app time zone, America/Lima): nothing is pushed from 21:00 to 07:00. */
export const QUIET_HOURS = { start: "21:00", end: "07:00" } as const;

/** Whether `time` (`HH:MM`, app time zone) falls in the quiet hours. */
export function isQuietHours(time: string): boolean {
  return time >= QUIET_HOURS.start || time < QUIET_HOURS.end;
}

/** Kinds sent in the quiet hours too: the answer to something the person just did themselves. */
export const QUIET_HOURS_EXEMPT_PUSH_KINDS = ["access"] as const;

/** Whether pushes of `kind` wait out the quiet hours. */
export function respectsQuietHours(kind: PushKind): boolean {
  return !(QUIET_HOURS_EXEMPT_PUSH_KINDS as readonly string[]).includes(kind);
}

/**
 * One person's push preferences (one switch per optional kind plus the morning reminder time).
 * Campaigns ("promotions") have no switch: they always reach whoever has notifications on.
 */
export interface PushPreferences {
  trainingReminder: boolean;
  streakRisk: boolean;
  weeklyGoal: boolean;
  social: boolean;
  motivation: boolean;
  /** `HH:MM` of the "Hoy te toca…" reminder (see MORNING_TIME_OPTIONS). */
  morningTime: string;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  trainingReminder: true,
  streakRisk: true,
  weeklyGoal: true,
  social: true,
  motivation: true,
  morningTime: "07:00",
};

/** A preference switch (every key but the morning time). */
export type PushPreferenceSwitch = Exclude<keyof PushPreferences, "morningTime">;

/** The preference switch that controls each optional kind. */
export const PREFERENCE_OF_KIND: Record<OptionalPushKind, PushPreferenceSwitch> = {
  training_reminder: "trainingReminder",
  streak_risk: "streakRisk",
  weekly_goal: "weeklyGoal",
  motivation: "motivation",
  social: "social",
};

function isAlwaysOnPushKind(kind: PushKind): kind is AlwaysOnPushKind {
  return (ALWAYS_ON_PUSH_KINDS as readonly string[]).includes(kind);
}

/** Whether the person allows pushes of `kind` (always-on kinds are always allowed). */
export function allowsKind(prefs: PushPreferences, kind: PushKind): boolean {
  return isAlwaysOnPushKind(kind) || prefs[PREFERENCE_OF_KIND[kind]];
}

/** The switches shown in the push settings (Perfil and Notificaciones → Ajustes), in order (Latin American Spanish, "tú"). */
export const PUSH_PREFERENCE_LABELS: ReadonlyArray<{ key: PushPreferenceSwitch; label: string; detail: string }> = [
  { key: "trainingReminder", label: "Recordatorio de entrenamiento", detail: "Los días de tu rutina, a la hora que elijas." },
  { key: "streakRisk", label: "Racha en riesgo", detail: "A las 19:00 si aún no entrenas y tu racha está en juego." },
  { key: "weeklyGoal", label: "Meta de la semana", detail: "Los jueves, si te faltan visitas al gym para tu meta." },
  { key: "social", label: "Amigos y entrenador", detail: "Solicitudes, invitaciones a entrenar, retos y rutinas de tu entrenador." },
  { key: "motivation", label: "Motivación", detail: "Una frase corta, como mucho una vez por semana." },
];

/** First and last morning reminder time offered (quiet hours end at 07:00). */
export const MORNING_TIME_MIN = "07:00";
export const MORNING_TIME_MAX = "12:00";

/** Every half hour from 07:00 to 12:00 (the morning reminder picker). */
export const MORNING_TIME_OPTIONS: readonly string[] = Array.from({ length: 11 }, (_, i) => {
  const minutes = 7 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** Whether `value` is a valid morning reminder time: `HH:MM`, minutes in steps of 5, 07:00–12:00. */
export function isValidMorningTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(":").map(Number) as [number, number];
  if (h > 23 || m > 59 || m % 5 !== 0) return false;
  return value >= MORNING_TIME_MIN && value <= MORNING_TIME_MAX;
}

/** A push ready to send. `dedupeKey` + `kind` make it unique per person (push_log). */
export interface PushMessage {
  kind: PushKind;
  /** Unique per person and kind: a date, an ISO week's Monday, a notification or campaign id. */
  dedupeKey: string;
  title: string;
  body: string;
  /** Path inside the app opened on tap (always same-origin, starts with "/"). */
  url: string;
  /**
   * Lock-screen tag (pushes with the same tag replace each other). Defaults to `kind:dedupeKey`;
   * set it when the dedupe key must stay on the server (e.g. it holds a TNT event id).
   */
  tag?: string;
}

/** Longest title and body sent (lock screens truncate long text anyway). */
export const PUSH_TITLE_MAX = 80;
export const PUSH_BODY_MAX = 180;

const clip = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** Only app paths: anything else (another site, `//host`, `javascript:`) becomes "/". */
export function safePushUrl(url: string): string {
  return /^\/(?!\/)[^\s\\]*$/.test(url) ? url : "/";
}

/**
 * The JSON the service worker (public/sw.js "push" handler) receives: title, body, url and a
 * tag (pushes of the same kind and key replace each other on the lock screen).
 */
export function pushPayload(message: PushMessage): string {
  return JSON.stringify({
    title: clip(message.title, PUSH_TITLE_MAX),
    body: clip(message.body, PUSH_BODY_MAX),
    url: safePushUrl(message.url),
    tag: message.tag ?? `${message.kind}:${message.dedupeKey}`,
  });
}

/** "1 ejercicio" / "2 ejercicios". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
