/**
 * When Hoy sends a signed-in person to "¿Eres tú?" (/vincular): TNT is on, they are not
 * linked, the cached TNT lookup of their email found a member, and they did not say
 * "No soy yo" / "Ahora no" on this device (cookie).
 */
import { getActiveLink } from "./links";
import { getCachedTntIdentity } from "./identity";
import { getTntGateway } from "./gateway";

/** Cookie that stops the "¿Eres tú?" redirect on this device. */
export const LINK_PROMPT_COOKIE = "jamgym_tnt_link_prompt";

export async function shouldPromptLink(user: { id: string; email: string | null }, dismissed: boolean): Promise<boolean> {
  if (dismissed || !user.email || getTntGateway().kind === "disabled") return false;
  const identity = await getCachedTntIdentity(user.email);
  if (!identity?.memberId) return false;
  return !(await getActiveLink(user.id));
}
