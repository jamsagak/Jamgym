/**
 * Usernames for the friends feature: unique, case-insensitive, 3–20 characters of
 * [a-z0-9_.]. Pure: the uniqueness check and the change rate limit live in the
 * server layer (src/server/social/usernames.ts).
 */

export const USERNAME_MIN = 3;
/** Search: shorter queries only match a username exactly; from this length they also match by prefix. */
export const SEARCH_PREFIX_MIN = 5;
export const USERNAME_MAX = 20;
/** A user may change their username once per this many days (the first change is free). */
export const USERNAME_CHANGE_DAYS = 30;

const USERNAME_RE = /^[a-z0-9_.]+$/;

/**
 * Words that cannot be a username: app routes (/amigos/<username> must never shadow
 * /amigos/agregar), roles that could be used to impersonate staff, and generic words.
 */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  "admin",
  "administrador",
  "administrator",
  "agregar",
  "amigos",
  "api",
  "app",
  "auth",
  "buscar",
  "coach",
  "cuerpo",
  "ejercicios",
  "entrenador",
  "entrenar",
  "enlace",
  "help",
  "hoy",
  "jamgym",
  "login",
  "logout",
  "logros",
  "me",
  "moderador",
  "moderator",
  "notificaciones",
  "null",
  "onboarding",
  "perfil",
  "privacidad",
  "root",
  "rutina",
  "settings",
  "sin-invitacion",
  "soporte",
  "solicitudes",
  "staff",
  "support",
  "system",
  "sistema",
  "undefined",
  "usuario",
  "yo",
]);

/** Trims and lowercases (usernames are stored and compared in lowercase). */
export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

export type UsernameCheck = { ok: true; username: string } | { ok: false; error: string };

/** Validates a username typed by a person (after normalization). Spanish error messages. */
export function validateUsername(raw: string): UsernameCheck {
  const username = normalizeUsername(raw);
  if (username.length < USERNAME_MIN) return { ok: false, error: `El usuario necesita al menos ${USERNAME_MIN} caracteres.` };
  if (username.length > USERNAME_MAX) return { ok: false, error: `El usuario puede tener como máximo ${USERNAME_MAX} caracteres.` };
  if (!USERNAME_RE.test(username)) {
    return { ok: false, error: "Usa solo letras sin tilde, números, punto y guion bajo (a-z, 0-9, . y _)." };
  }
  if (/^[._]|[._]$/.test(username)) return { ok: false, error: "El usuario no puede empezar ni terminar con punto o guion bajo." };
  if (/[._]{2}/.test(username)) return { ok: false, error: "No uses dos signos seguidos (.. o __)." };
  if (RESERVED_USERNAMES.has(username)) return { ok: false, error: "Ese nombre de usuario está reservado. Elige otro." };
  return { ok: true, username };
}

/**
 * Base for an automatically generated username, from the display name: accents
 * removed, lowercase, only [a-z0-9], cut to leave room for a numeric suffix.
 * Falls back to "atleta" (never derived from the email: emails are private).
 */
export function usernameBase(name: string | null | undefined): string {
  const cleaned = (name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  const base = cleaned.slice(0, USERNAME_MAX - 5);
  if (base.length < USERNAME_MIN || RESERVED_USERNAMES.has(base)) return "atleta";
  return base;
}

/**
 * Candidate usernames for `base`, in order: the base itself (unless it is the generic
 * fallback), then base + a number. `random` makes the generic fallback unguessable.
 */
export function usernameCandidates(base: string, count: number, random: () => number = Math.random): string[] {
  const list: string[] = [];
  if (base !== "atleta") list.push(base);
  for (let i = 0; list.length < count; i += 1) {
    const digits = i < 3 && base !== "atleta" ? String(i + 2) : String(Math.floor(1000 + random() * 9000));
    list.push(`${base}${digits}`.slice(0, USERNAME_MAX));
  }
  return list;
}

/** Days left before the next username change is allowed (0 = allowed now). */
export function usernameChangeWaitDays(lastChangedAt: Date | null, now: Date = new Date()): number {
  if (!lastChangedAt) return 0;
  const next = lastChangedAt.getTime() + USERNAME_CHANGE_DAYS * 24 * 60 * 60 * 1000;
  const remaining = next - now.getTime();
  return remaining > 0 ? Math.ceil(remaining / (24 * 60 * 60 * 1000)) : 0;
}

/** Display name rules (users.name): 1–40 characters, trimmed. */
export function validateDisplayName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Escribe tu nombre." };
  if (name.length > 40) return { ok: false, error: "El nombre puede tener como máximo 40 caracteres." };
  return { ok: true, name };
}
