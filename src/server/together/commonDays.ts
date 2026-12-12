/**
 * "Días en común" for the invite sheet: weekdays both friends train in their active
 * routines, plus the next dates on those weekdays. Weekday numbers only, never titles.
 */
import { getDb } from "@/db/client";
import { commonTrainingDays, upcomingDatesForWeekdays } from "@/domain/together";
import { today } from "../clock";
import { getActiveRoutineRow } from "../routines/repository";
import { getViewerAccess } from "../social/access";
import { requireTarget } from "../social/friends";

export interface CommonDays {
  /** ISO weekdays (1 = Monday … 7 = Sunday), sorted. */
  days: number[];
  /** Next dates (`YYYY-MM-DD`, today included) on those weekdays, within the invite horizon. */
  suggestions: string[];
  reason: "ok" | "no_shared_routine" | "no_routine";
}

export async function getCommonDays(viewerId: string, username: string): Promise<CommonDays> {
  const targetId = await requireTarget(viewerId, String(username ?? ""));
  const db = getDb();
  const { relation, access } = await getViewerAccess(viewerId, targetId, db);
  if (relation !== "friends" || !access.routine) return { days: [], suggestions: [], reason: "no_shared_routine" };
  const [mine, theirs] = await Promise.all([getActiveRoutineRow(db, viewerId), getActiveRoutineRow(db, targetId)]);
  if (!mine) return { days: [], suggestions: [], reason: "no_routine" };
  if (!theirs) return { days: [], suggestions: [], reason: "no_shared_routine" };
  const days = commonTrainingDays(
    mine.days.map((d) => d.dayOfWeek),
    theirs.days.map((d) => d.dayOfWeek),
  );
  return { days, suggestions: upcomingDatesForWeekdays(days, today()), reason: "ok" };
}
