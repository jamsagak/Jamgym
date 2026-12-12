import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Centered empty/error state: glowing icon medallion, title, short body and an optional action. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  compact = false,
  titleAs: Title = "p",
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
  compact?: boolean;
  /** Heading level when the empty state is the page's main content. */
  titleAs?: "p" | "h1" | "h2";
}) {
  return (
    <div className={`flex flex-col items-center gap-3 text-center ${compact ? "py-5" : "py-8"}`}>
      <span className="relative flex size-16 items-center justify-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 size-32 -translate-x-1/2 -translate-y-1/2"
          style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--color-brand) 26%, transparent), transparent)" }}
        />
        <span className="relative flex size-16 items-center justify-center rounded-full bg-brand-tint text-accent ring-1 ring-brand-line">
          <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </span>
      <Title className="t-headline font-sans text-lg">{title}</Title>
      {body && <p className="t-meta max-w-[28ch]">{body}</p>}
      {action && <div className="mt-1 flex flex-col items-center gap-2">{action}</div>}
    </div>
  );
}
