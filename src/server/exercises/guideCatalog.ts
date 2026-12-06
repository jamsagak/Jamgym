/**
 * Server-side access to the free-exercise-db catalog (public domain / Unlicense),
 * used by the coach to pick illustrations for an exercise guide. The ~1 MB JSON is
 * fetched once and cached in memory; failures are cached briefly so an offline
 * server does not retry on every tool call.
 */
import {
  GUIDE_DATASET_URL,
  parseGuideCatalog,
  searchGuideCatalog,
  type GuideCatalogEntry,
} from "@/domain/exerciseGuide";
import { UserFacingError } from "../errors";

const TTL_MS = 12 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 60 * 1000;
const TIMEOUT_MS = 10_000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface GuideCatalogOptions {
  fetch?: Fetch;
  now?: () => number;
}

interface CacheState {
  entries: GuideCatalogEntry[] | null;
  expiresAt: number;
  failedUntil: number;
  inflight: Promise<GuideCatalogEntry[]> | null;
}

const state: CacheState = { entries: null, expiresAt: 0, failedUntil: 0, inflight: null };

export const GUIDE_CATALOG_UNAVAILABLE =
  "No pude consultar el catálogo de imágenes ahora mismo. Guarda la guía solo con texto (sin guideRef ni imágenes) e inténtalo más tarde.";

/** Test hook: forget the cached catalog. */
export function resetGuideCatalogCache(): void {
  Object.assign(state, { entries: null, expiresAt: 0, failedUntil: 0, inflight: null });
}

async function download(fetchImpl: Fetch): Promise<GuideCatalogEntry[]> {
  const res = await fetchImpl(GUIDE_DATASET_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`free-exercise-db responded ${res.status}`);
  const entries = parseGuideCatalog(await res.json());
  if (entries.length === 0) throw new Error("free-exercise-db returned no entries");
  return entries;
}

export async function loadGuideCatalog(opts: GuideCatalogOptions = {}): Promise<GuideCatalogEntry[]> {
  const now = (opts.now ?? Date.now)();
  if (state.entries && now < state.expiresAt) return state.entries;
  if (now < state.failedUntil) {
    // Serve stale data if we have it; otherwise fail fast.
    if (state.entries) return state.entries;
    throw new UserFacingError(GUIDE_CATALOG_UNAVAILABLE);
  }
  if (!state.inflight) {
    state.inflight = download(opts.fetch ?? fetch)
      .then((entries) => {
        state.entries = entries;
        state.expiresAt = now + TTL_MS;
        state.failedUntil = 0;
        return entries;
      })
      .finally(() => {
        state.inflight = null;
      });
  }
  try {
    return await state.inflight;
  } catch (error) {
    state.failedUntil = now + FAILURE_TTL_MS;
    console.warn("[guide-catalog] download failed:", error instanceof Error ? error.message : error);
    if (state.entries) return state.entries;
    throw new UserFacingError(GUIDE_CATALOG_UNAVAILABLE);
  }
}

export async function findExerciseGuides(query: string, limit = 5, opts: GuideCatalogOptions = {}): Promise<GuideCatalogEntry[]> {
  const q = query.trim();
  if (!q) return [];
  return searchGuideCatalog(await loadGuideCatalog(opts), q, limit);
}
