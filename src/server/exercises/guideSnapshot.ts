/**
 * Bundled copy of the free-exercise-db catalog (public domain / Unlicense), used to
 * attach guide illustrations automatically without network access (exercise
 * creation and the startup backfill). Regenerate with `node scripts/sync-guide-catalog.mjs`.
 * Relative imports only: the seed bundles this file for the production container.
 */
import { GUIDE_IMAGE_PATH_RE, GUIDE_REF_RE, type GuideCatalogEntry } from "../../domain/exerciseGuide";
import rows from "./guideCatalogSnapshot.json";

type SnapshotRow = [id: string, name: string, category: string | null, equipment: string | null, primaryMuscles: string[], imageCount: number];

function decode([id, name, category, equipment, primaryMuscles, imageCount]: SnapshotRow): GuideCatalogEntry | null {
  if (!GUIDE_REF_RE.test(id)) return null;
  const images = Array.from({ length: imageCount }, (_, i) => `${id}/${i}.jpg`).filter((p) => GUIDE_IMAGE_PATH_RE.test(p));
  return { id, name, category, equipment, primaryMuscles, images };
}

let cache: GuideCatalogEntry[] | null = null;
let byId: Map<string, GuideCatalogEntry> | null = null;

export function guideCatalogSnapshot(): GuideCatalogEntry[] {
  cache ??= (rows as SnapshotRow[]).map(decode).filter((e): e is GuideCatalogEntry => e !== null);
  return cache;
}

export function snapshotEntry(id: string): GuideCatalogEntry | null {
  byId ??= new Map(guideCatalogSnapshot().map((e) => [e.id, e]));
  return byId.get(id) ?? null;
}
