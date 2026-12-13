import Link from "next/link";
import type { ReactNode } from "react";
import { formatDecimal } from "@/lib/formatNumber";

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
  const content = (
    <>
      <p className="t-eyebrow">{label}</p>
      <p className="mt-2 flex items-baseline">
        <span className="num-display text-[28px] leading-none text-ink">{typeof value === "number" ? formatDecimal(value) : value}</span>
        {unit && <span className="t-meta ml-1">{unit}</span>}
      </p>
      {delta && <p className={`mt-2 ${delta.tone === "up" ? "chip-success" : "chip"}`}>{delta.text}</p>}
    </>
  );
  if (href) {
    return (
      <Link href={href} className="card card-interactive block">
        {content}
      </Link>
    );
  }
  return <div className="card">{content}</div>;
}
