/**
 * Exercise how-to guides: illustrations from the free-exercise-db dataset
 * (https://github.com/yuhonas/free-exercise-db, public domain / Unlicense) plus
 * Spanish instructions written by us or by the coach. Pure TypeScript.
 */

export const GUIDE_DATASET_URL = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json";
export const GUIDE_IMAGE_BASE_URL = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/";
export const GUIDE_SOURCE_URL = "https://github.com/yuhonas/free-exercise-db";

/** free-exercise-db entry id, e.g. `Barbell_Squat`. */
export const GUIDE_REF_RE = /^[A-Za-z0-9_\-]+$/;
/** Image path relative to the dataset's `exercises/` folder, e.g. `Barbell_Squat/0.jpg`. Never a full URL. */
export const GUIDE_IMAGE_PATH_RE = /^[A-Za-z0-9_\-]+\/\d+\.jpg$/;

export interface ExerciseGuide {
  guideRef: string | null;
  guideImages: string[] | null;
  instructions: string[] | null;
  tips: string[] | null;
  commonMistakes: string[] | null;
}

export const GUIDE_FIELDS = ["guideRef", "guideImages", "instructions", "tips", "commonMistakes"] as const;

export function guideImageUrl(path: string): string {
  if (!GUIDE_IMAGE_PATH_RE.test(path)) throw new Error(`Invalid guide image path: ${path}`);
  return GUIDE_IMAGE_BASE_URL + path;
}

/** True when every image lives in the folder of `guideRef` (images and ref describe the same entry). */
export function imagesBelongToRef(guideRef: string | null | undefined, images: readonly string[]): boolean {
  if (images.length === 0) return true;
  if (!guideRef) return false;
  return images.every((path) => path.startsWith(`${guideRef}/`));
}

export function hasGuideContent(guide: Pick<ExerciseGuide, "guideImages" | "instructions">): boolean {
  return Boolean(guide.guideImages?.length || guide.instructions?.length);
}

/**
 * Fields of `seed` to write into `current`, only where `current` is NULL, so a
 * re-run never overwrites what the coach or the athlete saved. Images are tied
 * to their ref: they are only filled when the stored ref is empty or the same.
 */
export function guideBackfillPatch(current: ExerciseGuide, seed: ExerciseGuide): Partial<ExerciseGuide> {
  const patch: Partial<ExerciseGuide> = {};
  if (current.guideRef === null && seed.guideRef !== null) patch.guideRef = seed.guideRef;
  const refAfter = current.guideRef ?? seed.guideRef;
  if (current.guideImages === null && seed.guideImages !== null && refAfter === seed.guideRef) {
    patch.guideImages = seed.guideImages;
  }
  if (current.instructions === null && seed.instructions !== null) patch.instructions = seed.instructions;
  if (current.tips === null && seed.tips !== null) patch.tips = seed.tips;
  if (current.commonMistakes === null && seed.commonMistakes !== null) patch.commonMistakes = seed.commonMistakes;
  return patch;
}

// ---------------------------------------------------------------------------
// Dataset catalog search (used by the coach's find_exercise_guide tool)
// ---------------------------------------------------------------------------

export interface GuideCatalogEntry {
  id: string;
  name: string;
  primaryMuscles: string[];
  equipment: string | null;
  images: string[];
  /** Dataset category: strength, stretching, cardio, plyometrics, powerlifting… */
  category?: string | null;
}

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Keeps only well-formed entries from the raw dataset JSON; invalid image paths are dropped. */
export function parseGuideCatalog(raw: unknown): GuideCatalogEntry[] {
  if (!Array.isArray(raw)) throw new Error("Guide dataset is not an array");
  const entries: GuideCatalogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { id, name, primaryMuscles, equipment, images, category } = item as Record<string, unknown>;
    if (typeof id !== "string" || !GUIDE_REF_RE.test(id) || typeof name !== "string") continue;
    entries.push({
      id,
      name,
      primaryMuscles: isStringArray(primaryMuscles) ? primaryMuscles : [],
      equipment: typeof equipment === "string" ? equipment : null,
      images: isStringArray(images) ? images.filter((p) => GUIDE_IMAGE_PATH_RE.test(p) && p.startsWith(`${id}/`)) : [],
      category: typeof category === "string" ? category : null,
    });
  }
  return entries;
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Very small English stemmer: "curls" → "curl", "pushups" → "pushup". */
const stem = (token: string) => (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token);

const tokenize = (value: string) => normalize(value).split(" ").filter(Boolean).map(stem);

/** 0 = no match; higher is better. Rewards covering the query and names without extra words. */
export function scoreGuideEntry(name: string, query: string): number {
  const queryTokens = [...new Set(tokenize(query))];
  const nameTokens = tokenize(name);
  if (queryTokens.length === 0 || nameTokens.length === 0) return 0;

  const compactQuery = queryTokens.join("");
  const compactName = nameTokens.join("");
  if (compactName === compactQuery) return 120;

  const hits = queryTokens.filter((q) => nameTokens.some((n) => n === q || (q.length >= 4 && n.startsWith(q)))).length;
  const coverage = hits / queryTokens.length;
  if (coverage < 0.5) return compactName.includes(compactQuery) ? 40 : 0;
  const precision = Math.min(1, hits / nameTokens.length);
  return coverage * 70 + precision * 30;
}

export function searchGuideCatalog(entries: readonly GuideCatalogEntry[], query: string, limit = 5): GuideCatalogEntry[] {
  return entries
    .map((entry) => ({ entry, score: scoreGuideEntry(entry.name, query) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length)
    .slice(0, limit)
    .map((s) => s.entry);
}
