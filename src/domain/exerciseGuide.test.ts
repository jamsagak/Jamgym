import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GUIDE_IMAGE_PATH_RE,
  guideBackfillPatch,
  guideImageUrl,
  hasGuideContent,
  imagesBelongToRef,
  parseGuideCatalog,
  searchGuideCatalog,
  type ExerciseGuide,
} from "./exerciseGuide";

// Trimmed copy of free-exercise-db's dist/exercises.json (real entries, no network).
const fixture: unknown = JSON.parse(readFileSync(new URL("../../tests/fixtures/free-exercise-db.sample.json", import.meta.url), "utf8"));
const catalog = parseGuideCatalog(fixture);
const ids = (query: string, limit?: number) => searchGuideCatalog(catalog, query, limit).map((e) => e.id);

describe("parseGuideCatalog", () => {
  it("keeps well-formed entries and drops invalid ids and image paths", () => {
    const parsed = parseGuideCatalog([
      { id: "Good_One", name: "Good One", primaryMuscles: ["chest"], equipment: "barbell", category: "strength", images: ["Good_One/0.jpg", "../etc/passwd", "https://evil.example/x.jpg", "Other/0.jpg"] },
      { id: "bad id/../", name: "Bad", images: [] },
      { id: "No_Name" },
      null,
      { id: "Null_Equipment", name: "Null Equipment", primaryMuscles: "nope", equipment: null, images: null },
    ]);
    expect(parsed).toEqual([
      { id: "Good_One", name: "Good One", primaryMuscles: ["chest"], equipment: "barbell", category: "strength", images: ["Good_One/0.jpg"] },
      { id: "Null_Equipment", name: "Null Equipment", primaryMuscles: [], equipment: null, category: null, images: [] },
    ]);
  });

  it("rejects a non-array payload", () => {
    expect(() => parseGuideCatalog({ exercises: [] })).toThrow();
  });

  it("parses the real dataset sample", () => {
    expect(catalog.length).toBeGreaterThan(40);
    expect(catalog.find((e) => e.id === "Fan_Bike")?.images).toEqual([]);
  });
});

describe("searchGuideCatalog", () => {
  it("ranks the canonical entry above longer variants", () => {
    expect(ids("barbell squat")[0]).toBe("Barbell_Squat");
    expect(ids("barbell squat")).toContain("Barbell_Squat_To_A_Bench");
    expect(ids("barbell bench press", 3)).toContain("Barbell_Bench_Press_-_Medium_Grip");
  });

  it("is case/punctuation-insensitive and handles simple plurals", () => {
    expect(ids("PUSH-UPS")).toContain("Pushups");
    expect(ids("pushup")[0]).toBe("Pushups");
    expect(ids("hammer curl")[0]).toBe("Hammer_Curls");
    expect(ids("lat pulldown")[0]).toBe("Wide-Grip_Lat_Pulldown");
  });

  it("finds by partial words and respects the limit", () => {
    expect(ids("goblet")).toEqual(["Goblet_Squat"]);
    expect(ids("squat", 2)).toHaveLength(2);
  });

  it("returns nothing for empty or unrelated queries", () => {
    expect(ids("")).toEqual([]);
    expect(ids("zumba")).toEqual([]);
  });
});

describe("guide helpers", () => {
  it("builds image URLs only from dataset paths", () => {
    expect(guideImageUrl("Barbell_Squat/0.jpg")).toBe(
      "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/Barbell_Squat/0.jpg",
    );
    for (const bad of ["https://evil.example/a.jpg", "../x/0.jpg", "Barbell_Squat/0.png", "Barbell Squat/0.jpg", "a/b/0.jpg"]) {
      expect(GUIDE_IMAGE_PATH_RE.test(bad)).toBe(false);
      expect(() => guideImageUrl(bad)).toThrow();
    }
  });

  it("checks that images belong to the guide ref", () => {
    expect(imagesBelongToRef("Plank", ["Plank/0.jpg", "Plank/1.jpg"])).toBe(true);
    expect(imagesBelongToRef("Plank", ["Pushups/0.jpg"])).toBe(false);
    expect(imagesBelongToRef("Plank", ["Plank_Extra/0.jpg"])).toBe(false);
    expect(imagesBelongToRef(null, ["Plank/0.jpg"])).toBe(false);
    expect(imagesBelongToRef(null, [])).toBe(true);
  });

  it("detects guide content", () => {
    expect(hasGuideContent({ guideImages: null, instructions: null })).toBe(false);
    expect(hasGuideContent({ guideImages: [], instructions: [] })).toBe(false);
    expect(hasGuideContent({ guideImages: null, instructions: ["Paso"] })).toBe(true);
  });
});

describe("guideBackfillPatch", () => {
  const seed: ExerciseGuide = {
    guideRef: "Plank",
    guideImages: ["Plank/0.jpg", "Plank/1.jpg"],
    instructions: ["Paso 1"],
    tips: ["Consejo"],
    commonMistakes: ["Error"],
  };
  const empty: ExerciseGuide = { guideRef: null, guideImages: null, instructions: null, tips: null, commonMistakes: null };

  it("fills every NULL field", () => {
    expect(guideBackfillPatch(empty, seed)).toEqual(seed);
  });

  it("never overwrites values that are already set (even empty lists)", () => {
    const current: ExerciseGuide = { ...empty, instructions: ["Mis pasos"], tips: [] };
    expect(guideBackfillPatch(current, seed)).toEqual({
      guideRef: "Plank",
      guideImages: seed.guideImages,
      commonMistakes: ["Error"],
    });
    expect(guideBackfillPatch(seed, seed)).toEqual({});
  });

  it("does not attach seed images to a different stored ref", () => {
    const current: ExerciseGuide = { ...empty, guideRef: "Push_Up_to_Side_Plank" };
    const patch = guideBackfillPatch(current, seed);
    expect(patch.guideRef).toBeUndefined();
    expect(patch.guideImages).toBeUndefined();
    expect(patch.instructions).toEqual(["Paso 1"]);
  });
});
