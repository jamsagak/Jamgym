"use client";

import { useEffect } from "react";
import { clearAccessPass } from "./accessStore";

/**
 * Forgets the access QR saved on this device as soon as it mounts. Rendered on the blocking
 * screen when TNT says the membership is not current, so a blocked member's phone (or a
 * shared one) no longer shows a QR offline. Not used for "unverified" (TNT unreachable),
 * where the saved QR is the member's way in.
 */
export function ForgetSavedAccessQr() {
  useEffect(() => clearAccessPass(), []);
  return null;
}
