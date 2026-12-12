import Image from "next/image";
import { brand } from "@/brand";

/**
 * The gym's logo from the brand config. "full": wordmark with the secondary marks
 * ("DELUXE" / "GYM") underneath and an optional tagline (login, onboarding welcome).
 * "compact": the wordmark alone, for page headers.
 */
export function BrandLogo({
  variant = "full",
  width = 200,
  tagline = false,
  className = "",
}: {
  variant?: "full" | "compact";
  /** Wordmark width in px (the secondary row matches it). */
  width?: number;
  tagline?: boolean;
  className?: string;
}) {
  const { wordmark, secondary } = brand.logos;
  const height = Math.round((width * wordmark.height) / wordmark.width);

  if (variant === "compact") {
    return (
      <Image src={wordmark.src} alt={brand.name} width={width} height={height} unoptimized priority className={className} />
    );
  }

  // Secondary marks share the wordmark width, separated by a small gap, keeping their proportions.
  const gap = Math.round(width * 0.08);
  const totalSecondary = secondary.reduce((sum, mark) => sum + mark.width, 0);
  const scale = (width - gap * (secondary.length - 1)) / totalSecondary;

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div role="img" aria-label={brand.name} className="flex flex-col items-center">
        <Image src={wordmark.src} alt="" width={width} height={height} unoptimized priority />
        <div className="flex items-center" style={{ width, gap, marginTop: Math.round(width * 0.06) }}>
        {secondary.map((mark) => (
          <Image
            key={mark.src}
            src={mark.src}
            alt=""
            width={Math.round(mark.width * scale)}
            height={Math.round(mark.height * scale)}
            unoptimized
            priority
          />
          ))}
        </div>
      </div>
      {tagline && (
        <p className="mt-4 font-mono text-xs font-bold tracking-[0.25em] text-accent uppercase">{brand.tagline}</p>
      )}
    </div>
  );
}
