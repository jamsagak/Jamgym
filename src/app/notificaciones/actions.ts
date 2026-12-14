"use server";

/** Phone notifications (Web Push) of the signed-in person: this device's state and the preferences. */
import { revalidatePath } from "next/cache";
import type { PushPreferences } from "@/domain/push";
import { toUserMessage } from "@/server/errors";
import { isPushConfigured } from "@/server/push/config";
import { isDeviceSubscribed, updatePushPreferences } from "@/server/push/service";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../actions";

const PUSH_OFF = "Las notificaciones en el celular no están disponibles.";

/** Whether this device (its push endpoint) is subscribed for the signed-in person. */
export async function pushDeviceStatusAction(endpoint: string | null): Promise<ActionResult<{ subscribed: boolean }>> {
  const user = await requireUser();
  if (!isPushConfigured()) return { ok: false, error: PUSH_OFF };
  try {
    return { ok: true, data: { subscribed: endpoint ? await isDeviceSubscribed(user.id, String(endpoint)) : false } };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

/**
 * Changes some preferences (switches per kind, morning time). Returns the saved preferences.
 * There is no `promotions` key: gym promotions and events cannot be turned off.
 */
export async function updatePushPreferencesAction(patch: Partial<PushPreferences>): Promise<ActionResult<PushPreferences>> {
  const user = await requireUser();
  try {
    const saved = await updatePushPreferences(user.id, patch);
    revalidatePath("/perfil");
    revalidatePath("/notificaciones/ajustes");
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
