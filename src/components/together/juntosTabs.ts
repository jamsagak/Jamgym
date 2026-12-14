/**
 * Pure helpers for the "Entrenar juntos" screen: its two tabs (?tab=amigos) and the short
 * "today" status shown for a friend (avatar strip and friends list).
 */

export const JUNTOS_TABS = [
  { id: "entrenar", label: "Entrenar", href: "/juntos" },
  { id: "amigos", label: "Amigos", href: "/juntos?tab=amigos" },
] as const;

export type JuntosTab = (typeof JUNTOS_TABS)[number]["id"];

/** The tab named by the `tab` search param; anything unknown opens "Entrenar". */
export function parseJuntosTab(raw: string | string[] | undefined): JuntosTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return JUNTOS_TABS.find((t) => t.id === value)?.id ?? "entrenar";
}

/**
 * Link to the ranking `scope` of the "Tabla de posiciones" ("amigos" is the default and needs
 * no param), keeping the current `tab` param and jumping back to the ranking section.
 */
export function rankingScopeHref(scope: "amigos" | "sede" | "global", tab?: string | string[]): string {
  const params = new URLSearchParams();
  const current = Array.isArray(tab) ? tab[0] : tab;
  if (current) params.set("tab", current);
  if (scope !== "amigos") params.set("ranking", scope);
  const query = params.toString();
  return `/juntos${query ? `?${query}` : ""}#ranking`;
}

/** What the viewer may see of a friend's day (already filtered by their privacy settings). */
export interface FriendDayStatus {
  trained: boolean;
  sessionTime: string | null;
  dayTitle: string | null;
}

/** Lowercase status phrase ("ya entrenó hoy", "entrenan juntos a las 19:00", "toca Pierna"), or "". */
export function friendStatusText(f: FriendDayStatus): string {
  if (f.trained) return "ya entrenó hoy";
  if (f.sessionTime) return `entrenan juntos a las ${f.sessionTime}`;
  return f.dayTitle ? `toca ${f.dayTitle}` : "";
}

/**
 * Subtitle of a friend row: "@usuario" when a name is shown as the title, then today's status
 * (capitalized), joined with " · ". Undefined when there is nothing to add.
 */
export function friendRowSubtitle(person: { name: string | null; username: string }, status?: FriendDayStatus): string | undefined {
  const parts: string[] = [];
  if (person.name?.trim()) parts.push(`@${person.username}`);
  const text = status ? friendStatusText(status) : "";
  if (text) parts.push(text.charAt(0).toUpperCase() + text.slice(1));
  return parts.length ? parts.join(" · ") : undefined;
}
