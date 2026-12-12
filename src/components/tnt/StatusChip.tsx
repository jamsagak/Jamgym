import type { StatusTone } from "@/domain/tntMembership";

const TONES: Record<StatusTone, string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
  neutral: "bg-raised text-ink-2",
};

/** TNT's status as a chip (the label comes from TNT; the app never decides validity). */
export function StatusChip({ label, tone, className = "" }: { label: string; tone: StatusTone; className?: string }) {
  return <span className={`chip ${TONES[tone]} ${className}`}>{label}</span>;
}
