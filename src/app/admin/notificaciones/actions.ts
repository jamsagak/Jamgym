"use server";

/** Custom notifications (admins only): live audience count, create (send now / schedule), cancel. */
import { revalidatePath } from "next/cache";
import { toUserMessage } from "@/server/errors";
import { cancelCampaign, createCampaign, previewCampaignAudience, type CampaignInput } from "@/server/push/adminCampaigns";
import { isPushConfigured } from "@/server/push/config";
import { requireUser } from "@/server/users/currentUser";
import type { ActionResult } from "../../actions";

const PAGE = "/admin/notificaciones";
const SCHEDULE_NEEDS_PUSH = "Para programar, primero hay que configurar las notificaciones al celular. Puedes enviarla ahora.";

export async function previewCampaignAudienceAction(audience: unknown): Promise<ActionResult<{ recipients: number; phones: number }>> {
  const user = await requireUser();
  try {
    return { ok: true, data: await previewCampaignAudience(user, audience) };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export type CreateCampaignActionResult =
  | { status: "scheduled" }
  | { status: "sent"; recipients: number; sent: number; failed: number };

export async function createCampaignAction(input: CampaignInput): Promise<ActionResult<CreateCampaignActionResult>> {
  const user = await requireUser();
  // Scheduled campaigns go out with the push scheduler, which runs only with Web Push configured.
  if (user.isAdmin && input?.sendAt && !isPushConfigured()) return { ok: false, error: SCHEDULE_NEEDS_PUSH };
  try {
    const result = await createCampaign(user, {
      title: String(input?.title ?? ""),
      body: String(input?.body ?? ""),
      url: input?.url ? String(input.url) : null,
      audience: input?.audience,
      sendAt: input?.sendAt ? { date: String(input.sendAt.date), time: String(input.sendAt.time) } : null,
    });
    revalidatePath(PAGE);
    if (result.status === "sent") revalidatePath("/", "layout");
    return {
      ok: true,
      data: result.status === "sent" ? { status: "sent", recipients: result.recipients, sent: result.sent, failed: result.failed } : { status: "scheduled" },
    };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}

export async function cancelCampaignAction(campaignId: string): Promise<ActionResult> {
  const user = await requireUser();
  try {
    await cancelCampaign(user, String(campaignId));
    revalidatePath(PAGE);
    return { ok: true, data: undefined };
  } catch (error) {
    return { ok: false, error: toUserMessage(error) };
  }
}
