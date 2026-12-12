import type { StatusTone } from "@/domain/tntMembership";

const TONES: Record<StatusTone, string> = {
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-danger/12 text-danger",
  neutral: "bg-tint text-ink-2",
};

/** TNT's status as a chip (the label comes from TNT; the app never decides validity). */
export function StatusChip({ label, tone, className = "" }: { label: string; tone: StatusTone; className?: string }) {
  return <span className={`chip shrink-0 font-semibold ${TONES[tone]} ${className}`}>{label}</span>;
}
