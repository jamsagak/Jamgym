"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/components/ui/useReducedMotion";
import type { ExerciseDisplayMedia } from "@/domain/exerciseMedia";

type CustomMedia = Extract<ExerciseDisplayMedia, { source: "custom" }>;

/**
 * An uploaded exercise demo, large (detail page, workout player): a video plays muted and in a
 * loop like a GIF (inline on iOS, only its metadata preloaded), a photo or GIF shows as is.
 * With reduced motion the video never starts by itself and shows its controls (it is started
 * from an effect, not the autoplay attribute, so the server HTML never plays it either).
 * A demo that fails to load (an admin replaced it while a session kept the old URL) is hidden
 * instead of showing a broken frame.
 * URLs come from resolveExerciseMedia (same-origin /api/media/<id> only).
 */
export function ExerciseDemo({ media, name, className = "", sizes = "(max-width: 640px) 100vw, 576px" }: { media: CustomMedia; name: string; className?: string; sizes?: string }) {
  const reducedMotion = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reducedMotion) video.pause();
    // Muted inline playback is allowed without a gesture; a refusal just leaves the poster.
    else void video.play().catch(() => undefined);
  }, [reducedMotion, media.url]);

  if (failedUrl === media.url) return null;
  const fail = () => setFailedUrl(media.url);

  if (media.kind === "video") {
    return (
      <video
        ref={videoRef}
        src={media.url}
        poster={media.posterUrl ?? undefined}
        controls={reducedMotion}
        muted
        loop
        playsInline
        preload="metadata"
        onError={fail}
        aria-label={`Demostración: ${name}`}
        className={`media-plate block aspect-[4/3] w-full rounded-card object-contain ${className}`}
      />
    );
  }
  return (
    <figure className={`media-plate relative aspect-[4/3] w-full overflow-hidden rounded-card ${className}`}>
      <Image src={media.url} alt={`Demostración: ${name}`} fill sizes={sizes} unoptimized onError={fail} className="object-contain" />
    </figure>
  );
}
