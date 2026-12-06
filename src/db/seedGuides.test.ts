import { describe, expect, it } from "vitest";
import { GUIDE_IMAGE_PATH_RE, imagesBelongToRef } from "../domain/exerciseGuide";
import { guideCatalogSnapshot } from "../server/exercises/guideSnapshot";
import { slugify } from "../server/exercises/slug";
import { SEED_EXERCISES } from "./seed";
import { SEED_GUIDES } from "./seedGuides";

// The bundled free-exercise-db catalog proves every ref and image path exists.
const byId = new Map(guideCatalogSnapshot().map((e) => [e.id, e]));

describe("seed guides", () => {
  it("cover every seeded exercise, and nothing else", () => {
    expect(Object.keys(SEED_GUIDES).sort()).toEqual(SEED_EXERCISES.map((e) => e.name).sort());
  });

  it("have unique slugs", () => {
    const slugs = SEED_EXERCISES.map((e) => slugify(e.name));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(Object.entries(SEED_GUIDES))("%s has a valid guide", (_name, guide) => {
    expect(guide.guideRef).toBeTruthy();
    const entry = byId.get(guide.guideRef!);
    expect(entry, `free-exercise-db id ${guide.guideRef}`).toBeDefined();
    for (const path of guide.guideImages ?? []) {
      expect(path).toMatch(GUIDE_IMAGE_PATH_RE);
      expect(entry?.images).toContain(path);
    }
    expect(imagesBelongToRef(guide.guideRef, guide.guideImages ?? [])).toBe(true);
    expect(guide.instructions?.length).toBeGreaterThanOrEqual(3);
    expect(guide.instructions?.length).toBeLessThanOrEqual(6);
    expect(guide.tips?.length).toBeGreaterThanOrEqual(2);
    expect(guide.tips?.length).toBeLessThanOrEqual(3);
    expect(guide.commonMistakes?.length).toBeGreaterThanOrEqual(2);
    expect(guide.commonMistakes?.length).toBeLessThanOrEqual(3);
    for (const line of [...guide.instructions!, ...guide.tips!, ...guide.commonMistakes!]) {
      expect(line.length).toBeGreaterThanOrEqual(3);
      expect(line.length).toBeLessThanOrEqual(300);
    }
  });
});
