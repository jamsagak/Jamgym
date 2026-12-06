/**
 * Automatic guide illustrations: picks free-exercise-db images for an exercise from
 * the bundled catalog snapshot, without AI or network. Used when an exercise is
 * created without a guide and by the startup backfill. Only images (and their ref)
 * are attached; Spanish instructions stay as they are.
 * Relative imports only: the seed bundles this file for the production container.
 */
import { matchExerciseGuide, type GuideMatchInput } from "../../domain/guideMatcher";
import { guideCatalogSnapshot, snapshotEntry } from "./guideSnapshot";

export interface AutoGuideImages {
  guideRef: string;
  guideImages: string[];
}

/**
 * Images for the exercise. With a stored `guideRef` the images come from that same
 * entry (never another one); without it, from the best confident match. Null when
 * there is no confident match or the entry has no images.
 */
export function autoGuideImages(input: GuideMatchInput & { guideRef?: string | null }): AutoGuideImages | null {
  const entry = input.guideRef ? snapshotEntry(input.guideRef) : matchExerciseGuide(input, guideCatalogSnapshot())?.entry;
  if (!entry?.images.length) return null;
  return { guideRef: entry.id, guideImages: entry.images.slice(0, 2) };
}
