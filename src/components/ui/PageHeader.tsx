import type { ReactNode } from "react";
import { BackButton } from "./BackButton";

/**
 * Page title block: an optional row with the back button and the action, then the eyebrow,
 * the title (h1) and a subtitle. Without a back button the action sits beside the title.
 */
export function PageHeader({
  title,
  eyebrow,
  back,
  action,
  subtitle,
}: {
  title: string;
  eyebrow?: ReactNode;
  back?: { fallback: string; label?: string };
  action?: ReactNode;
  subtitle?: ReactNode;
}) {
  const heading = (
    <div className="min-w-0">
      {eyebrow && <p className="t-eyebrow mb-1">{eyebrow}</p>}
      <h1 className="t-display">{title}</h1>
      {subtitle && <p className="t-meta mt-1">{subtitle}</p>}
    </div>
  );
  // Without a back button the action sits beside the title instead of on its own row.
  if (!back) {
    return (
      <header className="mb-6 flex items-end justify-between gap-3">
        {heading}
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
    );
  }
  return (
    <header className="mb-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <BackButton fallback={back.fallback} label={back.label} />
        {action && <div className="flex items-center gap-2">{action}</div>}
      </div>
      {heading}
    </header>
  );
}
