import { ChevronRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { brand } from "@/brand";
import { IconTile } from "@/components/ui/IconTile";

/** Hoy, December–January: the entry to the member's TNT Wrapped (src/app/wrapped). */
export function WrappedBanner({ year }: { year: number }) {
  return (
    <Link href="/wrapped" className="card-hero card-interactive flex items-center gap-3 py-4">
      <IconTile icon={Sparkles} size="lg" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-eyebrow">
          Wrapped <span className="num">{year}</span>
        </span>
        <span className="t-headline mt-0.5">
          Mira tu Wrapped TNT <span className="num">{year}</span>
        </span>
        <span className="t-meta">Tu año en {brand.shortName}, en historias</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />
    </Link>
  );
}
