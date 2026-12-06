/**
 * Automatic sync, fired by the client after the app loads (never blocks rendering). The
 * service throttles it to once per hour per user and is a no-op without a connection.
 */
import { NextResponse } from "next/server";
import { isHealthAvailable } from "@/server/health/config";
import { syncGoogleHealth } from "@/server/health/sync";
import { getCurrentUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (!isHealthAvailable()) return NextResponse.json({ status: "not_connected" });
  try {
    const result = await syncGoogleHealth(user.id, "auto");
    return NextResponse.json({ status: result.status, imported: Object.values(result.summary).some((s) => s && s.imported > 0) });
  } catch (error) {
    console.error("[google-health] auto sync failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
