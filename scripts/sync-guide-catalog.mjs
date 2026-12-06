/**
 * Regenerates src/server/exercises/guideCatalogSnapshot.json, the compact copy of
 * free-exercise-db (https://github.com/yuhonas/free-exercise-db, public domain /
 * Unlicense) used to match exercises to guide illustrations without network access.
 *
 * Usage: node scripts/sync-guide-catalog.mjs
 * Row format: [id, name, category, equipment, primaryMuscles, imageCount]; images
 * are always `${id}/0.jpg` … `${id}/${imageCount - 1}.jpg`.
 */
import { writeFileSync } from "node:fs";

const URL = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json";
const OUT = new globalThis.URL("../src/server/exercises/guideCatalogSnapshot.json", import.meta.url);
const ID_RE = /^[A-Za-z0-9_\-]+$/;

const res = await fetch(URL, { signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`free-exercise-db responded ${res.status}`);
const raw = await res.json();

const rows = [];
for (const e of raw) {
  if (typeof e?.id !== "string" || !ID_RE.test(e.id) || typeof e.name !== "string") continue;
  const images = Array.isArray(e.images) ? e.images : [];
  // Only the standard sequential layout is supported by the compact format.
  const sequential = images.every((path, i) => path === `${e.id}/${i}.jpg`);
  rows.push([
    e.id,
    e.name,
    typeof e.category === "string" ? e.category : null,
    typeof e.equipment === "string" ? e.equipment : null,
    Array.isArray(e.primaryMuscles) ? e.primaryMuscles.filter((m) => typeof m === "string") : [],
    sequential ? images.length : 0,
  ]);
}
rows.sort((a, b) => a[0].localeCompare(b[0]));
writeFileSync(OUT, JSON.stringify(rows).replace(/\],\[/g, "],\n[") + "\n");
console.log(`[guide-catalog] wrote ${rows.length} entries`);
