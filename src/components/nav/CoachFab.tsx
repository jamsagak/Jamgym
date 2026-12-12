import { isCoachEnabled } from "@/ai/coach";
import { getCurrentUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { CoachFabButton } from "./CoachFabButton";

/**
 * Floating shortcut to the AI coach. Rendered only for people who may use the coach
 * (admins and explicitly granted users), so members never see an entry point to it.
 */
export async function CoachFab() {
  if (!isCoachEnabled()) return null;
  const user = await getCurrentUser();
  if (!user || !coachEntitled(user)) return null;
  return <CoachFabButton />;
}
