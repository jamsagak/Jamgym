"use client";

import { Dumbbell, HeartPulse } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { thumbnailSrc } from "@/domain/exerciseMedia";

const SIZES = { sm: "size-12", md: "size-14", lg: "size-16" } as const;
const PIXELS = { sm: 48, md: 56, lg: 64 } as const;

/**
 * Square list thumbnail: the exercise's uploaded demo image (or the cover of its video), or its
 * first guide illustration (free-exercise-db) with the brand duotone treatment, or a neutral
 * icon when it has none. `image` is what exerciseThumbnail (domain/exerciseMedia.ts) resolved;
 * a video is never loaded here. Decorative (the name is always next to it). An image that fails
 * to load (a demo an admin replaced while a session kept its old URL) falls back to the icon.
 */
export function ExerciseThumb({
  image,
  cardio = false,
  size = "sm",
  placeholderClassName = "bg-raised text-faint ring-1 ring-inset ring-hairline",
}: {
  image: string | null | undefined;
  cardio?: boolean;
  size?: keyof typeof SIZES;
  placeholderClassName?: string;
}) {
  const box = `${SIZES[size]} shrink-0 overflow-hidden rounded-control`;
  // Only uploaded demos and well-formed dataset images ever reach next/image (never arbitrary URLs).
  const source = thumbnailSrc(image);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (source && failedSrc !== source.src) {
    return (
      <span className={`${box} media-plate block ${source.custom ? "" : "media-duotone"}`}>
        <Image
          src={source.src}
          alt=""
          width={PIXELS[size]}
          height={PIXELS[size]}
          loading="lazy"
          // Uploaded demos are already sized WebP / GIF files served with a long cache.
          unoptimized={source.custom}
          onError={() => setFailedSrc(source.src)}
          className="size-full object-cover"
        />
      </span>
    );
  }
  const Icon = cardio ? HeartPulse : Dumbbell;
  return (
    <span className={`${box} flex items-center justify-center ${placeholderClassName}`} aria-hidden="true">
      <Icon className="size-5" strokeWidth={1.75} />
    </span>
  );
}
