"use client";

import { UserRound } from "lucide-react";
import { useState } from "react";
import type { StatusTone } from "@/domain/tntMembership";

const LINE_TONES: Record<StatusTone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-muted",
};

/** Shown while there are no bytes (no photo in TNT, or TNT could not send it). */
function Placeholder() {
  return (
    <span aria-hidden="true" className="flex h-16 w-14 shrink-0 items-center justify-center rounded-control border border-hairline bg-tint text-dim">
      <UserRound className="size-6" />
    </span>
  );
}

/**
 * Perfil → "Tu foto de socio": the member's own TNT photo and TNT's status of it. Only on
 * the member's own Perfil (the image comes from /api/tnt/photo, which serves the session's
 * own photo and is never cached). Never rendered on friend profiles or trainer views.
 */
export function MemberPhotoRow({ line, tone, showPhoto }: { line: string; tone: StatusTone; showPhoto: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex min-h-14 w-full items-center gap-3 px-4 py-3">
      {showPhoto && !failed ? (
        // Private, per-session bytes: a plain <img> (never the public image optimizer).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/api/tnt/photo"
          alt="Tu foto de socio en TNT"
          width={56}
          height={64}
          className="h-16 w-14 shrink-0 rounded-control object-cover ring-1 ring-hairline"
          onError={() => setFailed(true)}
        />
      ) : (
        <Placeholder />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-headline text-[15px]">Tu foto de socio</span>
        <span className={`t-meta ${LINE_TONES[tone]}`}>{line}</span>
        {showPhoto && <span className="t-meta text-faint">Solo tú la ves en la app.</span>}
      </span>
    </div>
  );
}
