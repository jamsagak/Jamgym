import { eq, isNull, or, type SQL } from "drizzle-orm";
import { exercises } from "@/db/schema";

/** Exercises a user can see and use: the global library plus their own. */
export function exerciseVisibleTo(userId: string): SQL {
  return or(isNull(exercises.ownerUserId), eq(exercises.ownerUserId, userId))!;
}
