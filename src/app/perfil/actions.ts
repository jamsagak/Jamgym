"use server";

/** Invitation management (admins) and the Google Health connection. The acting user comes from the session. */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { isHealthEnabled } from "@/server/health/config";
import { disconnectHealth } from "@/server/health/connection";
import { syncGoogleHealth, type SyncResult } from "@/server/health/sync";
import { grantTrainerManually, revokeTrainer } from "@/server/trainer/profiles";
import { requireUser } from "@/server/users/currentUser";
import { addInvite, removeInvite, setCoachAccess } from "@/server/users/service";
import type { ActionResult } from "../actions";

async function run(fn: (actor: Awaited<ReturnType<typeof requireUser>>) => Promise<unknown>): Promise<ActionResult> {
  const actor = await requireUser();
  try {
    await fn(actor);
    revalidatePath("/perfil");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function addInviteAction(email: string): Promise<ActionResult> {
  return run((actor) => addInvite(actor, String(email)));
}

export async function removeInviteAction(inviteId: string): Promise<ActionResult> {
  return run((actor) => removeInvite(actor, String(inviteId)));
}

export async function setCoachDisabledAction(userId: string, disabled: boolean): Promise<ActionResult> {
  return run((actor) => setCoachAccess(actor, String(userId), disabled ? "disabled" : "granted"));
}

// ---------------------------------------------------------------------------
// Google Health (any user, for their own connection)
// ---------------------------------------------------------------------------

export interface HealthSyncActionResult {
  status: SyncResult["status"];
  message: string;
  unlocked: SyncResult["unlocked"];
}

const SYNC_MESSAGES: Record<SyncResult["status"], string> = {
  ok: "Datos del reloj sincronizados.",
  partial: "Sincronizado en parte: algunos datos no se pudieron leer.",
  reconnect: "La conexión venció: toca Reconectar.",
  not_connected: "Google Health no está conectado.",
  throttled: "Ya se está sincronizando: espera un minuto.",
};

/** Google Health is turned off by the gym (server/health/config.ts isHealthEnabled). */
const HEALTH_OFF = "La conexión con el reloj no está disponible.";

export async function syncHealthNowAction(): Promise<ActionResult<HealthSyncActionResult>> {
  const user = await requireUser();
  if (!isHealthEnabled()) return { ok: false, error: HEALTH_OFF };
  try {
    const result = await syncGoogleHealth(user.id, "manual");
    revalidatePath("/", "layout");
    return { ok: true, data: { status: result.status, message: SYNC_MESSAGES[result.status], unlocked: result.unlocked } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function disconnectHealthAction(): Promise<ActionResult> {
  const user = await requireUser();
  if (!isHealthEnabled()) return { ok: false, error: HEALTH_OFF };
  try {
    await disconnectHealth(user.id);
    revalidatePath("/perfil");
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

// ---------------------------------------------------------------------------
// Trainers granted by hand (admins, for testing)
// ---------------------------------------------------------------------------

export async function grantTrainerAction(input: { email: string; tntStaffId: string; gymIds: string }): Promise<ActionResult> {
  return run((actor) =>
    grantTrainerManually(actor, {
      email: String(input?.email ?? ""),
      tntStaffId: String(input?.tntStaffId ?? ""),
      gymIds: String(input?.gymIds ?? "")
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean),
    }),
  );
}

export async function revokeTrainerAction(userId: string): Promise<ActionResult> {
  return run((actor) => revokeTrainer(actor, String(userId)));
}
