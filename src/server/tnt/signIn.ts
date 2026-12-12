/**
 * TNT work done at every sign-in: refresh what TNT says about the email (member /
 * staff) and grant, refresh or revoke the trainer role. Never blocks the sign-in:
 * when TNT is down nothing changes (the role is re-verified later, within 24 h).
 */
import { getDb } from "@/db/client";
import { syncTrainerFromStaff } from "../trainer/profiles";
import { getTntGateway } from "./gateway";
import { refreshTntIdentity } from "./identity";
import { isTntError } from "./port";

export async function syncTntOnSignIn(userId: string, email: string | null | undefined, now: Date = new Date()): Promise<void> {
  if (!email || getTntGateway().kind === "disabled") return;
  const db = getDb();
  try {
    const { staff } = await refreshTntIdentity(email, db, now);
    await syncTrainerFromStaff(userId, staff, db, now);
  } catch (error) {
    console.warn("[tnt] sign-in sync skipped:", isTntError(error) ? error.kind : "error");
  }
}
