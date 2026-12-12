import { ChevronRight } from "lucide-react";
import Link from "next/link";

/** Quiet uppercase section label with an optional "see all" link (44px target, no extra height). */
export function SectionHeader({ title, action, id }: { title: string; action?: { href: string; label: string }; id?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="t-label">
        {title}
      </h2>
      {action && (
        <Link
          href={action.href}
          className="t-meta -my-3 -mr-2 inline-flex min-h-11 items-center gap-0.5 px-2 text-ink-2 transition-colors hover:text-ink"
        >
          {action.label}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
