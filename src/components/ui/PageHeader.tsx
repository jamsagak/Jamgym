import type { ReactNode } from "react";
import { BackButton } from "./BackButton";

/**
 * Page title block: an optional row with the back button and an action, then the eyebrow,
 * the title (h1) and a subtitle.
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
  return (
    <header className="mb-6">
      {(back || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {back ? <BackButton fallback={back.fallback} label={back.label} /> : <span />}
          {action && <div className="flex items-center gap-2">{action}</div>}
        </div>
      )}
      {eyebrow && <p className="t-eyebrow mb-1">{eyebrow}</p>}
      <h1 className="t-display">{title}</h1>
      {subtitle && <p className="t-meta mt-1">{subtitle}</p>}
    </header>
  );
}
