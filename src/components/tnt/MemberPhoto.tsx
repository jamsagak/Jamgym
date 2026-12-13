"use client";

import { UserRound } from "lucide-react";
import { useState } from "react";

/**
 * The member's own TNT photo on the Membresía card, like the photo on an ID card. The bytes
 * come from /api/tnt/photo, which only serves the session's own photo and is never cached.
 * Never rendered on Perfil, friend profiles or trainer views. Without bytes (no photo in
 * TNT, or TNT could not send it) a neutral placeholder keeps the card's layout.
 */
export function MemberPhoto({ show }: { show: boolean }) {
  const [failed, setFailed] = useState(false);
  if (show && !failed) {
    return (
      // Private, per-session bytes: a plain <img> (never the public image optimizer).
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/api/tnt/photo"
        alt="Tu foto de socio en TNT"
        width={64}
        height={80}
        className="h-20 w-16 shrink-0 rounded-control object-cover shadow-md ring-1 ring-highlight"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-20 w-16 shrink-0 items-center justify-center rounded-control border border-hairline bg-tint text-dim"
    >
      <UserRound className="size-7" />
    </span>
  );
}
