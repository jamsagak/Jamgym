import { Dumbbell, HeartPulse } from "lucide-react";
import Image from "next/image";
import { GUIDE_IMAGE_PATH_RE, guideImageUrl } from "@/domain/exerciseGuide";

const SIZES = { sm: "size-12", md: "size-14", lg: "size-16" } as const;
const PIXELS = { sm: 48, md: 56, lg: 64 } as const;

/**
 * Square list thumbnail: the exercise's first guide illustration (free-exercise-db) with the
 * brand duotone treatment, or a neutral icon when it has none. Decorative (the name is always next to it).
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
  // Only well-formed dataset paths ever reach next/image (never arbitrary URLs).
  if (image && GUIDE_IMAGE_PATH_RE.test(image)) {
    return (
      <span className={`${box} media-plate media-duotone block`}>
        <Image src={guideImageUrl(image)} alt="" width={PIXELS[size]} height={PIXELS[size]} loading="lazy" className="size-full object-cover" />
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
