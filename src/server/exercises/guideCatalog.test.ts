import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserFacingError } from "../errors";
import { findExerciseGuides, GUIDE_CATALOG_UNAVAILABLE, loadGuideCatalog, resetGuideCatalogCache } from "./guideCatalog";

const sample = readFileSync(new URL("../../../tests/fixtures/free-exercise-db.sample.json", import.meta.url), "utf8");
const okFetch = () => vi.fn(async () => new Response(sample, { status: 200, headers: { "content-type": "application/json" } }));

describe("guide catalog (fetched dataset, in-memory cache)", () => {
  beforeEach(() => resetGuideCatalogCache());

  it("downloads once and serves later searches from memory", async () => {
    const fetch = okFetch();
    const first = await findExerciseGuides("barbell squat", 3, { fetch, now: () => 0 });
    const second = await findExerciseGuides("leg press", 3, { fetch, now: () => 1000 });
    expect(first[0]?.id).toBe("Barbell_Squat");
    expect(first[0]?.images).toEqual(["Barbell_Squat/0.jpg", "Barbell_Squat/1.jpg"]);
    expect(second[0]?.id).toBe("Leg_Press");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("shares one download between concurrent calls", async () => {
    const fetch = okFetch();
    await Promise.all([loadGuideCatalog({ fetch, now: () => 0 }), loadGuideCatalog({ fetch, now: () => 0 })]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refreshes after the TTL", async () => {
    const fetch = okFetch();
    await loadGuideCatalog({ fetch, now: () => 0 });
    await loadGuideCatalog({ fetch, now: () => 13 * 60 * 60 * 1000 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("fails gracefully offline with a user-facing message, and backs off", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(findExerciseGuides("squat", 5, { fetch, now: () => 0 })).rejects.toThrow(UserFacingError);
    await expect(findExerciseGuides("squat", 5, { fetch, now: () => 5_000 })).rejects.toThrow(GUIDE_CATALOG_UNAVAILABLE);
    expect(fetch).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("treats HTTP errors as unavailable and serves stale data when it has it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await loadGuideCatalog({ fetch: okFetch(), now: () => 0 });
    const failing = vi.fn(async () => new Response("nope", { status: 503 }));
    const stale = await findExerciseGuides("plank", 1, { fetch: failing, now: () => 13 * 60 * 60 * 1000 });
    expect(stale[0]?.id).toBe("Plank");
    expect(failing).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("does not download for an empty query", async () => {
    const fetch = okFetch();
    expect(await findExerciseGuides("   ", 5, { fetch })).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });
});
