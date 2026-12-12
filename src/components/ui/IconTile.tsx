import type { LucideIcon } from "lucide-react";

export type Tone = "neutral" | "brand" | "reward" | "success";

const TONES: Record<Tone, string> = {
  neutral: "bg-tint text-ink-2",
  brand: "bg-brand-tint text-accent ring-1 ring-brand-line/60 ring-inset",
  reward: "bg-reward/12 text-reward",
  success: "bg-success/12 text-success",
};

/**
 * Rounded square holding a section/list icon. Decorative: the label is always next to it.
 * Defaults to the red brand plate; semantic tones (reward, success) keep their meaning.
 */
export function IconTile({ icon: Icon, tone = "brand", size = "md" }: { icon: LucideIcon; tone?: Tone; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-control ${size === "lg" ? "size-11" : "size-9"} ${TONES[tone]}`}
    >
      <Icon className="size-5" strokeWidth={1.75} />
    </span>
  );
}
