/**
 * Kind of cardio machine or activity. Only the treadmill has a speed and an incline the app
 * can prescribe; everything else (bike, elliptical, rower, rope, stairs, walking outside...)
 * progresses by time alone. Pure.
 */
import { formatDecimal } from "@/lib/formatNumber";

export const CARDIO_TYPES = ["treadmill", "bike", "elliptical", "rower", "rope", "stairs", "other"] as const;
export type CardioType = (typeof CARDIO_TYPES)[number];

/** Spanish labels (admin exercise form). */
export const CARDIO_TYPE_LABELS: Record<CardioType, string> = {
  treadmill: "Caminadora (cinta)",
  bike: "Bicicleta",
  elliptical: "Elíptica",
  rower: "Remo",
  rope: "Saltar la cuerda",
  stairs: "Escaladora",
  other: "Otro",
};

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Ordered: the first rule that matches the name (then the equipment) wins. */
const RULES: [CardioType, RegExp][] = [
  ["treadmill", /\b(cinta|treadmill|caminadora|trotadora)\b/],
  ["bike", /\b(bici|bicicleta|spinning|ciclismo|cicloergometro|bike)\b/],
  ["elliptical", /\b(eliptica|elliptical)\b/],
  ["rower", /\b(remo|ergometro|rower|rowing)\b/],
  ["rope", /\b(cuerda|comba|saltar|jump rope)\b/],
  ["stairs", /\b(escaladora|escalera|escaleras|stair|stepper|step mill)\b/],
];

/** Cardio type from an exercise's name and equipment (Spanish free text); "other" when unknown. */
export function inferCardioType(name: string, equipment = ""): CardioType {
  for (const text of [normalize(name), normalize(equipment)]) {
    const hit = RULES.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  return "other";
}

/** The stored type, or the one inferred from the name for rows that predate the column. */
export function cardioTypeOf(e: { name: string; equipment?: string; cardioType?: CardioType | null }): CardioType {
  return e.cardioType ?? inferCardioType(e.name, e.equipment ?? "");
}

/** Only the treadmill has speed and incline settings to prescribe and log. */
export function tracksSpeedAndIncline(type: CardioType): boolean {
  return type === "treadmill";
}

/** "20 min · 6 km/h · 2 %" on the treadmill; "20 min" elsewhere (plus a speed only if one was logged). */
export function formatCardioSession(c: { durationMin: number; speedKmh: number; inclinePct: number }, tracksSpeed: boolean): string {
  const n = formatDecimal;
  if (tracksSpeed) return `${n(c.durationMin)} min · ${n(c.speedKmh)} km/h · ${n(c.inclinePct)} %`;
  return `${n(c.durationMin)} min${c.speedKmh > 0 ? ` · ${n(c.speedKmh)} km/h` : ""}${c.inclinePct > 0 ? ` · ${n(c.inclinePct)} %` : ""}`;
}
