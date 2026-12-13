import type { Metadata } from "next";
import { AccessQr } from "@/components/tnt/AccessQr";
import { firstNameOf } from "@/components/tnt/accessWatch";
import type { WelcomeInfo } from "@/components/tnt/AccessWelcome";
import { isoDayOfWeek } from "@/domain/dates";
import { getProfile } from "@/server/athlete/service";
import { today } from "@/server/clock";
import { getActiveRoutine } from "@/server/routines/service";
import { parseDevAccessScenario } from "@/server/tnt/accessEvents";
import { getTntGateway } from "@/server/tnt/gateway";
import { getAccessPass } from "@/server/tnt/membership";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Acceso" };

/**
 * Access QR. Every online open asks TNT again (an unlinked or deleted member loses the
 * QR at once): a render replayed by the client router cache is refreshed by AccessQr
 * (renderId); offline, the service worker's offline page shows the device's copy.
 * The welcome after the door scan needs the member's first name and today's planned
 * session (if any). `?demo=denegado|sin-foto|foto-vencida|sin-contrato` previews a denial, with the development fake TNT only.
 */
export default async function AccessPage({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const user = await requireUser();
  const date = today();
  const [pass, profile, routine, { demo }] = await Promise.all([getAccessPass(user.id), getProfile(user.id), getActiveRoutine(user.id), searchParams]);
  const day = routine?.days.find((d) => d.dayOfWeek === isoDayOfWeek(date)) ?? null;
  const welcome: WelcomeInfo = {
    firstName: firstNameOf(profile.name) ?? firstNameOf(user.name),
    today: day ? { date, dayOfWeek: day.dayOfWeek, title: day.title } : null,
    demo: getTntGateway().kind === "dev-fake" && parseDevAccessScenario(demo) ? demo : undefined,
  };
  return <AccessQr pass={pass} userId={user.id} welcome={welcome} renderId={crypto.randomUUID()} />;
}
