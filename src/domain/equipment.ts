/**
 * Equipment rules. The onboarding asks for a multi-select of equipment items; the
 * legacy single `equipment_access` level is derived from it for compatibility (the
 * coach prompt and older rows still use it). Pure functions, no I/O.
 */
import {
  EQUIPMENT_ITEMS,
  FOCUS_AREAS,
  type EquipmentAccess,
  type EquipmentItem,
  type FocusArea,
} from "./types";

export const normalizeEquipmentName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Exercise equipment strings (free text, Spanish, normalized) that each item provides. */
const ITEM_EQUIPMENT: Record<Exclude<EquipmentItem, "full_gym">, ReadonlySet<string>> = {
  bodyweight: new Set(["", "peso corporal", "ninguno", "sin material"]),
  dumbbells: new Set(["mancuernas", "mancuerna", "banco"]),
  barbell: new Set(["barra", "barra z", "banco", "discos"]),
  kettlebells: new Set(["kettlebell", "kettlebells", "pesa rusa", "pesas rusas"]),
  // Machines, cables and the cardio machines found in a gym.
  machines: new Set(["maquina", "maquinas", "polea", "poleas", "multipower", "cinta", "bicicleta", "eliptica", "remo"]),
};

/** Sorted, unique items; `full_gym` expands to every item. */
export function normalizeEquipment(items: readonly EquipmentItem[]): EquipmentItem[] {
  const set = new Set(items);
  if (set.has("full_gym")) return [...EQUIPMENT_ITEMS];
  return EQUIPMENT_ITEMS.filter((i) => set.has(i));
}

/**
 * Whether an exercise (by its equipment string) can be done with these items.
 * Bodyweight exercises are always available; unknown equipment needs a full gym.
 */
export function isAvailableWithEquipment(equipment: string, items: readonly EquipmentItem[]): boolean {
  const e = normalizeEquipmentName(equipment);
  if (ITEM_EQUIPMENT.bodyweight.has(e)) return true;
  if (items.includes("full_gym")) return true;
  return items.some((item) => item !== "full_gym" && ITEM_EQUIPMENT[item].has(e));
}

/**
 * Legacy access level derived from the multi-select (documented mapping):
 * - `full_gym` selected, or machines together with a barbell → `full_gym`
 * - a barbell or machines (but not both) → `basic_gym`
 * - only dumbbells and/or kettlebells (plus bodyweight) → `home_dumbbells`
 * - only bodyweight (or nothing) → `bodyweight`
 */
export function equipmentAccessFromItems(items: readonly EquipmentItem[]): EquipmentAccess {
  const has = (i: EquipmentItem) => items.includes(i);
  if (has("full_gym") || (has("machines") && has("barbell"))) return "full_gym";
  if (has("barbell") || has("machines")) return "basic_gym";
  if (has("dumbbells") || has("kettlebells")) return "home_dumbbells";
  return "bodyweight";
}

/** Best-effort multi-select for rows that only have the legacy access level (pre-fills the forms). */
export function equipmentItemsFromAccess(access: EquipmentAccess | null): EquipmentItem[] {
  switch (access) {
    case "full_gym":
      return [...EQUIPMENT_ITEMS];
    case "basic_gym":
      return ["bodyweight", "dumbbells", "barbell"];
    case "home_dumbbells":
      return ["bodyweight", "dumbbells"];
    case "bodyweight":
      return ["bodyweight"];
    default:
      return [];
  }
}

/** Unique focus areas in canonical order; `full_body` wins over (and replaces) specific areas. */
export function normalizeFocusAreas(areas: readonly FocusArea[]): FocusArea[] {
  const set = new Set(areas);
  if (set.has("full_body")) return ["full_body"];
  return FOCUS_AREAS.filter((a) => set.has(a));
}
