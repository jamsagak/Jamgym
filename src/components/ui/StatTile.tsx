import Link from "next/link";
import type { ReactNode } from "react";
import { formatDecimal } from "@/lib/formatNumber";

/** Long figures ("1.627.370") step down so they fit a 3-column tile on a phone. */
function valueSize(shown: ReactNode): string {
  const length = typeof shown === "string" ? shown.length : 0;
  if (length > 8) return "text-lg";
  if (length > 6) return "text-[22px]";
  return "text-[28px]";
}

/** One stat card for a 2/3-column grid set by the caller: label, big number (decimal comma), optional delta. */
export function StatTile({
  label,
  value,
  unit,
  delta,
  href,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  delta?: { text: string; tone: "up" | "down" | "neutral" };
  href?: string;
}) {
  const shown = typeof value === "number" ? formatDecimal(value) : value;
  const content = (
    <>
      <p className="t-eyebrow">{label}</p>
      <p className="mt-2 flex min-w-0 items-baseline">
        <span className={`num-display leading-none text-ink ${valueSize(shown)}`}>{shown}</span>
        {unit && <span className="t-meta ml-1">{unit}</span>}
      </p>
      {delta && <p className={`mt-2 ${delta.tone === "up" ? "chip-success" : "chip"}`}>{delta.text}</p>}
    </>
  );
  if (href) {
    return (
      <Link href={href} className="card card-interactive block min-w-0">
        {content}
      </Link>
    );
  }
  return <div className="card min-w-0">{content}</div>;
}
