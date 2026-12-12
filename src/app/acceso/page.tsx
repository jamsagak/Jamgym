import type { Metadata } from "next";
import { AccessQr } from "@/components/tnt/AccessQr";
import { getAccessPass } from "@/server/tnt/membership";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Acceso" };

/**
 * Access QR. Every online open asks TNT again (an unlinked or deleted member loses the
 * QR at once); offline, the service worker's offline page shows the device's copy.
 */
export default async function AccessPage() {
  const user = await requireUser();
  const pass = await getAccessPass(user.id);
  return <AccessQr pass={pass} userId={user.id} />;
}
