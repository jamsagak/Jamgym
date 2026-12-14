/**
 * Routine activation history without a database: a fake executor returns the rows each table
 * would give, so the merge of `routines` columns and `routine_periods` is checked in isolation.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DbExecutor } from "@/db/client";
import { routinePeriods, routines, type RoutineDay } from "@/db/schema";
import { getPastRoutinePeriods, keepFinishedPeriod } from "./repository";

const day = (dayOfWeek: number): RoutineDay => ({ dayOfWeek, title: `Día ${dayOfWeek}`, exercises: [] });
const MWF = [day(1), day(3), day(5)];
const TTS = [day(2), day(4), day(6)];
const at = (date: string) => new Date(`${date}T12:00:00Z`);

function fakeDb(rows: { routines?: unknown[]; periods?: unknown[] }) {
  const inserted: unknown[] = [];
  const db = {
    select: () => ({
      from: (table: unknown) => ({
        where: async () => (table === routines ? (rows.routines ?? []) : table === routinePeriods ? (rows.periods ?? []) : []),
      }),
    }),
    insert: (table: unknown) => ({
      values: async (values: unknown) => {
        expect(table).toBe(routinePeriods);
        inserted.push(values);
      },
    }),
  };
  return { db: db as unknown as DbExecutor, inserted };
}

let timeZone: string | undefined;
beforeEach(() => {
  timeZone = process.env.APP_TIMEZONE;
  process.env.APP_TIMEZONE = "UTC";
});
afterEach(() => {
  if (timeZone === undefined) delete process.env.APP_TIMEZONE;
  else process.env.APP_TIMEZONE = timeZone;
});

describe("getPastRoutinePeriods", () => {
  it("merges each routine's latest period with the earlier ones kept on re-activation, newest first", async () => {
    // A: 03-02 → 03-10 (kept in routine_periods), B: 03-10 → 03-16, A active again since 03-16.
    const { db } = fakeDb({
      routines: [{ days: TTS, activatedAt: null, createdAt: at("2026-03-10"), deactivatedAt: at("2026-03-16") }],
      periods: [{ days: MWF, activatedAt: at("2026-03-02"), deactivatedAt: at("2026-03-10") }],
    });
    expect(await getPastRoutinePeriods(db, "u")).toEqual([
      { days: TTS, from: "2026-03-10", until: "2026-03-16" },
      { days: MWF, from: "2026-03-02", until: "2026-03-10" },
    ]);
  });

  it("drops periods that did not last a full day", async () => {
    const { db } = fakeDb({
      routines: [{ days: TTS, activatedAt: at("2026-03-10"), createdAt: at("2026-01-01"), deactivatedAt: at("2026-03-10") }],
      periods: [{ days: MWF, activatedAt: new Date("2026-03-02T08:00:00Z"), deactivatedAt: new Date("2026-03-02T20:00:00Z") }],
    });
    expect(await getPastRoutinePeriods(db, "u")).toEqual([]);
  });
});

describe("keepFinishedPeriod", () => {
  const routine = { id: "r1", userId: "u", days: MWF, createdAt: at("2026-03-02") };

  it("keeps the routine's finished period (from its activation, else its creation)", async () => {
    const { db, inserted } = fakeDb({});
    await keepFinishedPeriod(db, { ...routine, activatedAt: null, deactivatedAt: at("2026-03-10") });
    await keepFinishedPeriod(db, { ...routine, activatedAt: at("2026-04-01"), deactivatedAt: at("2026-04-20") });
    expect(inserted).toEqual([
      { userId: "u", routineId: "r1", days: MWF, activatedAt: at("2026-03-02"), deactivatedAt: at("2026-03-10") },
      { userId: "u", routineId: "r1", days: MWF, activatedAt: at("2026-04-01"), deactivatedAt: at("2026-04-20") },
    ]);
  });

  it("keeps nothing when the routine was never replaced or the period was shorter than a day", async () => {
    const { db, inserted } = fakeDb({});
    await keepFinishedPeriod(db, { ...routine, activatedAt: null, deactivatedAt: null });
    await keepFinishedPeriod(db, { ...routine, activatedAt: at("2026-04-01"), deactivatedAt: at("2026-03-10") });
    // Activated again the same day it was replaced: no full day to keep.
    await keepFinishedPeriod(db, { ...routine, activatedAt: new Date("2026-04-01T08:00:00Z"), deactivatedAt: new Date("2026-04-01T20:00:00Z") });
    expect(inserted).toEqual([]);
  });
});
