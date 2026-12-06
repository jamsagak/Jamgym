import { describe, expect, it } from "vitest";
import {
  equipmentAccessFromItems,
  equipmentItemsFromAccess,
  isAvailableWithEquipment,
  normalizeEquipment,
  normalizeFocusAreas,
} from "./equipment";
import { EQUIPMENT_ACCESS, EQUIPMENT_ITEMS } from "./types";

describe("equipment multi-select", () => {
  it("full gym expands to every item; otherwise canonical order without duplicates", () => {
    expect(normalizeEquipment(["full_gym"])).toEqual([...EQUIPMENT_ITEMS]);
    expect(normalizeEquipment(["machines", "dumbbells", "dumbbells"])).toEqual(["dumbbells", "machines"]);
  });

  it("filters exercises by item: bodyweight always, kettlebells and machines when chosen", () => {
    expect(isAvailableWithEquipment("Peso corporal", [])).toBe(true);
    expect(isAvailableWithEquipment("Ninguno", ["dumbbells"])).toBe(true);
    expect(isAvailableWithEquipment("Mancuernas", ["dumbbells"])).toBe(true);
    expect(isAvailableWithEquipment("Kettlebell", ["dumbbells"])).toBe(false);
    expect(isAvailableWithEquipment("Kettlebell", ["kettlebells"])).toBe(true);
    expect(isAvailableWithEquipment("Barra Z", ["barbell"])).toBe(true);
    expect(isAvailableWithEquipment("Polea", ["barbell"])).toBe(false);
    expect(isAvailableWithEquipment("Polea", ["machines"])).toBe(true);
    expect(isAvailableWithEquipment("Máquina", ["machines"])).toBe(true);
    expect(isAvailableWithEquipment("Cinta", ["machines"])).toBe(true);
    expect(isAvailableWithEquipment("Cinta", ["dumbbells", "barbell"])).toBe(false);
    expect(isAvailableWithEquipment("TRX", ["machines"])).toBe(false);
    expect(isAvailableWithEquipment("TRX", ["full_gym"])).toBe(true);
  });

  it("derives the legacy access level", () => {
    expect(equipmentAccessFromItems(["full_gym"])).toBe("full_gym");
    expect(equipmentAccessFromItems(["barbell", "machines"])).toBe("full_gym");
    expect(equipmentAccessFromItems(["barbell", "dumbbells"])).toBe("basic_gym");
    expect(equipmentAccessFromItems(["machines"])).toBe("basic_gym");
    expect(equipmentAccessFromItems(["dumbbells"])).toBe("home_dumbbells");
    expect(equipmentAccessFromItems(["kettlebells", "bodyweight"])).toBe("home_dumbbells");
    expect(equipmentAccessFromItems(["bodyweight"])).toBe("bodyweight");
    expect(equipmentAccessFromItems([])).toBe("bodyweight");
  });

  it("legacy access levels round-trip through the multi-select", () => {
    for (const access of EQUIPMENT_ACCESS) {
      expect(equipmentAccessFromItems(equipmentItemsFromAccess(access))).toBe(access);
    }
    expect(equipmentItemsFromAccess(null)).toEqual([]);
  });

  it("focus areas: full body is exclusive", () => {
    expect(normalizeFocusAreas(["glutes", "chest", "full_body"])).toEqual(["full_body"]);
    expect(normalizeFocusAreas(["glutes", "chest", "chest"])).toEqual(["chest", "glutes"]);
  });
});
