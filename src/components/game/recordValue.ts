import { localizeDecimals } from "@/lib/formatNumber";

/** Record codes carry the value as their last segment (`pr_weight:<exercise>:<kg>`). */
const RECORD_UNITS: [prefix: string, unit: string][] = [
  ["pr_weight:", "kg"],
  ["pr_e1rm:", "kg"],
  ["pr_cardio_duration:", "min"],
  ["pr_cardio_speed:", "km/h"],
];

/** The record value of a record achievement ("60 kg"), or null for any other achievement. */
export function recordValue(code: string): { value: string; unit: string } | null {
  const match = RECORD_UNITS.find(([prefix]) => code.startsWith(prefix));
  if (!match) return null;
  const raw = code.slice(code.lastIndexOf(":") + 1);
  if (!raw || Number.isNaN(Number(raw))) return null;
  return { value: localizeDecimals(raw), unit: match[1] };
}

/**
 * Short label of a record achievement for narrow tiles: the exercise name (titles end in
 * "… en <ejercicio>"), with "1RM" for estimated-strength records. Null when not a record.
 */
export function recordLabel(code: string, title: string): string | null {
  if (!recordValue(code)) return null;
  const at = title.indexOf(" en ");
  if (at < 0) return null;
  const name = title.slice(at + 4);
  return code.startsWith("pr_e1rm:") ? `1RM · ${name}` : name;
}
