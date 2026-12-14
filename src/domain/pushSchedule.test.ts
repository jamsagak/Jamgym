import { describe, expect, it } from "vitest";
import { isoDayOfWeek } from "./dates";
import { DEFAULT_PUSH_PREFERENCES, MAX_SCHEDULED_PUSHES_PER_DAY, type PushPreferences } from "./push";
import {
  dueSlots,
  inWindow,
  motivationWeekday,
  planScheduledPushes,
  scheduledDedupeKey,
  sentKey,
  type LocalClock,
  type ScheduleFacts,
} from "./pushSchedule";
import { MOTIVATION_PHRASES } from "./motivation";

/** Dates used below (2026): Monday 14 December, Thursday 17 December, Thursday 3 December. */
const MONDAY = "2026-12-14";
const THURSDAY = "2026-12-17";
const THURSDAY_THIRD = "2026-12-03";

/** A user id whose motivation day is not Monday nor Thursday (so it never interferes). */
const USER = (() => {
  for (let i = 0; ; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    if (![1, 4].includes(motivationWeekday(id))) return id;
  }
})();

const at = (date: string, time: string): LocalClock => ({ date, time });
const prefs = (patch: Partial<PushPreferences> = {}): PushPreferences => ({ ...DEFAULT_PUSH_PREFERENCES, ...patch });

function facts(patch: Partial<ScheduleFacts> = {}): ScheduleFacts {
  return {
    userId: USER,
    prefs: prefs(),
    todayPlan: { dayTitle: "Pierna", exerciseCount: 5, routineName: "Fuerza 4 días" },
    trainedToday: false,
    streak: 0,
    weekly: null,
    sentKeys: new Set(),
    sentTodayCount: 0,
    ...patch,
  };
}

describe("fixtures", () => {
  it("uses the weekdays the tests assume", () => {
    expect(isoDayOfWeek(MONDAY)).toBe(1);
    expect(isoDayOfWeek(THURSDAY)).toBe(4);
    expect(isoDayOfWeek(THURSDAY_THIRD)).toBe(4);
  });
});

describe("inWindow", () => {
  it("is open from the start for the given minutes", () => {
    expect(inWindow("07:00", "07:00", 60)).toBe(true);
    expect(inWindow("07:59", "07:00", 60)).toBe(true);
    expect(inWindow("08:00", "07:00", 60)).toBe(false);
    expect(inWindow("06:59", "07:00", 60)).toBe(false);
  });

  it("never opens during the quiet hours, even inside the window", () => {
    expect(inWindow("20:59", "20:00", 120)).toBe(true);
    expect(inWindow("21:00", "20:00", 120)).toBe(false);
    expect(inWindow("06:30", "06:00", 120)).toBe(false);
  });
});

describe("dueSlots", () => {
  it("is empty during the quiet hours", () => {
    for (const time of ["21:00", "23:59", "00:00", "05:00", "06:59"]) expect(dueSlots(at(MONDAY, time), prefs(), USER)).toEqual([]);
  });

  it("opens the training reminder at the person's morning time for an hour", () => {
    expect(dueSlots(at(MONDAY, "07:00"), prefs(), USER)).toEqual(["training_reminder"]);
    expect(dueSlots(at(MONDAY, "07:55"), prefs(), USER)).toEqual(["training_reminder"]);
    expect(dueSlots(at(MONDAY, "08:00"), prefs(), USER)).toEqual([]);
    expect(dueSlots(at(MONDAY, "09:00"), prefs({ morningTime: "09:30" }), USER)).toEqual([]);
    expect(dueSlots(at(MONDAY, "09:30"), prefs({ morningTime: "09:30" }), USER)).toEqual(["training_reminder"]);
  });

  it("opens the streak reminder from 19:00 until 20:30", () => {
    expect(dueSlots(at(MONDAY, "18:59"), prefs(), USER)).toEqual([]);
    expect(dueSlots(at(MONDAY, "19:00"), prefs(), USER)).toEqual(["streak_risk"]);
    expect(dueSlots(at(MONDAY, "20:25"), prefs(), USER)).toEqual(["streak_risk"]);
    expect(dueSlots(at(MONDAY, "20:30"), prefs(), USER)).toEqual([]);
  });

  it("opens the weekly goal only on Thursday from 18:00", () => {
    expect(dueSlots(at(MONDAY, "18:00"), prefs(), USER)).toEqual([]);
    expect(dueSlots(at(THURSDAY, "18:00"), prefs(), USER)).toEqual(["weekly_goal"]);
    expect(dueSlots(at(THURSDAY, "18:59"), prefs(), USER)).toEqual(["weekly_goal"]);
    expect(dueSlots(at(THURSDAY, "19:00"), prefs(), USER)).toEqual(["streak_risk"]);
  });

  it("opens the motivation push once a week on the person's own weekday at 10:00", () => {
    const day = motivationWeekday(USER);
    // The Monday 14 December week: the person's weekday is MONDAY + (day - 1).
    const date = `2026-12-${String(13 + day).padStart(2, "0")}`;
    expect(isoDayOfWeek(date)).toBe(day);
    expect(dueSlots(at(date, "10:00"), prefs(), USER)).toContain("motivation");
    expect(dueSlots(at(date, "12:00"), prefs(), USER)).not.toContain("motivation");
    const other = `2026-12-${String(13 + (day === 7 ? 1 : day + 1)).padStart(2, "0")}`;
    expect(dueSlots(at(other, "10:00"), prefs(), USER)).not.toContain("motivation");
  });

  it("spreads people over the weekdays", () => {
    const days = new Set(Array.from({ length: 200 }, (_, i) => motivationWeekday(`user-${i}`)));
    expect(days.size).toBe(7);
  });

  it("leaves out the kinds the person turned off", () => {
    expect(dueSlots(at(MONDAY, "07:00"), prefs({ trainingReminder: false }), USER)).toEqual([]);
    expect(dueSlots(at(MONDAY, "19:00"), prefs({ streakRisk: false }), USER)).toEqual([]);
    expect(dueSlots(at(THURSDAY, "18:00"), prefs({ weeklyGoal: false }), USER)).toEqual([]);
  });
});

describe("scheduledDedupeKey", () => {
  it("keys daily reminders by date and weekly ones by the ISO week's Monday", () => {
    expect(scheduledDedupeKey("training_reminder", THURSDAY)).toBe(THURSDAY);
    expect(scheduledDedupeKey("streak_risk", THURSDAY)).toBe(THURSDAY);
    expect(scheduledDedupeKey("weekly_goal", THURSDAY)).toBe(MONDAY);
    expect(scheduledDedupeKey("motivation", "2026-12-20")).toBe(MONDAY);
  });
});

describe("planScheduledPushes", () => {
  it("reminds of today's routine day with its exercises and routine name", () => {
    expect(planScheduledPushes(at(MONDAY, "07:00"), facts())).toEqual([
      { kind: "training_reminder", dedupeKey: MONDAY, title: "Hoy te toca Pierna", body: "5 ejercicios · Fuerza 4 días", url: "/" },
    ]);
    const one = planScheduledPushes(at(MONDAY, "07:00"), facts({ todayPlan: { dayTitle: "Brazos", exerciseCount: 1, routineName: "Mi rutina" } }));
    expect(one[0]?.body).toBe("1 ejercicio · Mi rutina");
  });

  it("sends no training reminder on a rest day, after training or once already sent", () => {
    expect(planScheduledPushes(at(MONDAY, "07:00"), facts({ todayPlan: null }))).toEqual([]);
    expect(planScheduledPushes(at(MONDAY, "07:00"), facts({ trainedToday: true }))).toEqual([]);
    expect(planScheduledPushes(at(MONDAY, "07:30"), facts({ sentKeys: new Set([sentKey("training_reminder", MONDAY)]) }))).toEqual([]);
  });

  it("warns about a streak of 3 or more on a scheduled day not trained yet", () => {
    const [push] = planScheduledPushes(at(MONDAY, "19:00"), facts({ streak: 5 }));
    expect(push).toMatchObject({ kind: "streak_risk", dedupeKey: MONDAY, title: "Te falta hoy para mantener tu racha de 5", url: "/" });
    expect(planScheduledPushes(at(MONDAY, "19:00"), facts({ streak: 2 }))).toEqual([]);
    expect(planScheduledPushes(at(MONDAY, "19:00"), facts({ streak: 5, trainedToday: true }))).toEqual([]);
    expect(planScheduledPushes(at(MONDAY, "19:00"), facts({ streak: 5, todayPlan: null }))).toEqual([]);
  });

  it("reminds of the weekly goal only while it can still be reached", () => {
    const weekly = (goal: number, visits: number, visitedToday = false) => facts({ weekly: { goal, visits, visitedToday } });
    // Thursday: today plus Friday, Saturday and Sunday are left.
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(4, 2))[0]).toMatchObject({
      kind: "weekly_goal",
      dedupeKey: MONDAY,
      title: "Te faltan 2 visitas para tu meta de la semana",
      body: "Tu meta: 4 días por semana. Aún estás a tiempo.",
    });
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(3, 2))[0]?.title).toBe("Te falta 1 visita para tu meta de la semana");
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(4, 0))[0]?.title).toBe("Te faltan 4 visitas para tu meta de la semana");
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(5, 0))).toEqual([]);
    // Visited today: only Friday to Sunday are left.
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(5, 1, true))).toEqual([]);
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(4, 1, true))[0]?.title).toBe("Te faltan 3 visitas para tu meta de la semana");
    expect(planScheduledPushes(at(THURSDAY, "18:00"), weekly(3, 3))).toEqual([]);
    expect(planScheduledPushes(at(THURSDAY, "18:00"), facts({ weekly: null }))).toEqual([]);
  });

  it("sends the weekly motivation only on a day nothing else was pushed", () => {
    const day = motivationWeekday(USER);
    const date = `2026-12-${String(13 + day).padStart(2, "0")}`;
    const rest = facts({ todayPlan: null });
    const [push] = planScheduledPushes(at(date, "10:00"), rest);
    expect(push).toMatchObject({ kind: "motivation", dedupeKey: MONDAY, title: "Tu motivación de la semana" });
    expect(MOTIVATION_PHRASES).toContain(push!.body);
    expect(planScheduledPushes(at(date, "10:05"), rest)[0]?.body).toBe(push!.body);
    expect(planScheduledPushes(at(date, "10:00"), facts({ todayPlan: null, sentTodayCount: 1 }))).toEqual([]);
    expect(planScheduledPushes(at(date, "10:00"), facts({ todayPlan: null, sentKeys: new Set([sentKey("motivation", MONDAY)]) }))).toEqual([]);
  });

  it(`never goes over ${MAX_SCHEDULED_PUSHES_PER_DAY} reminders a day, in priority order`, () => {
    // A late morning time (outside the picker, only to overlap two windows) on Thursday at 18:00:
    // the training reminder and the weekly goal are both due.
    const busy = facts({ prefs: prefs({ morningTime: "18:00" }), weekly: { goal: 4, visits: 2, visitedToday: false } });
    expect(planScheduledPushes(at(THURSDAY, "18:00"), busy).map((p) => p.kind)).toEqual(["training_reminder", "weekly_goal"]);
    expect(planScheduledPushes(at(THURSDAY, "18:00"), { ...busy, sentTodayCount: 1 }).map((p) => p.kind)).toEqual(["training_reminder"]);
    expect(planScheduledPushes(at(THURSDAY, "18:00"), { ...busy, sentTodayCount: 2 })).toEqual([]);
    // The streak reminder at 19:00 after two reminders already that day.
    expect(planScheduledPushes(at(THURSDAY, "19:00"), facts({ streak: 4, sentTodayCount: 2 }))).toEqual([]);
  });

  it("never plans a monthly ranking push (removed)", () => {
    for (const time of ["10:00", "12:00", "19:00"]) {
      const kinds = planScheduledPushes(at(THURSDAY_THIRD, time), facts({ streak: 4 })).map((p) => p.kind as string);
      expect(kinds).not.toContain("monthly_results");
    }
  });

  it("plans nothing during the quiet hours", () => {
    expect(planScheduledPushes(at(MONDAY, "21:00"), facts({ streak: 9 }))).toEqual([]);
    expect(planScheduledPushes(at(MONDAY, "06:30"), facts({ prefs: prefs({ morningTime: "07:00" }) }))).toEqual([]);
  });
});
