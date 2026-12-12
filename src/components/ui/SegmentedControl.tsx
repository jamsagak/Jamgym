import Link from "next/link";

interface SegmentItem {
  key: string;
  label: string;
  href?: string;
  count?: number;
}

/**
 * Pill segmented control. Items with `href` render as links (`aria-current`); otherwise as
 * tabs (`role="tablist"`, `aria-selected`) that call `onChange` (client parents only).
 * The active item is raised, never red; red is only the optional count badge.
 */
export function SegmentedControl({ items, active, onChange, label }: { items: SegmentItem[]; active: string; onChange?: (key: string) => void; label?: string }) {
  const links = items.every((item) => item.href);
  const itemClass = (on: boolean) =>
    `t-meta flex min-h-11 flex-1 items-center justify-center rounded-full px-3 font-semibold transition duration-(--dur-fast) ${
      on ? "bg-raised text-ink shadow-[inset_0_1px_0_var(--color-highlight)]" : "text-muted hover:text-ink-2"
    }`;
  const count = (n?: number) =>
    n ? <span className="num ml-1.5 rounded-full bg-brand px-1.5 text-[11px] leading-4 text-on-brand">{n}</span> : null;

  if (links) {
    return (
      <nav aria-label={label} className="flex rounded-full border border-hairline bg-surface p-1">
        {items.map((item) => (
          <Link key={item.key} href={item.href!} aria-current={item.key === active ? "page" : undefined} className={itemClass(item.key === active)}>
            {item.label}
            {count(item.count)}
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <div role="tablist" aria-label={label} className="flex rounded-full border border-hairline bg-surface p-1">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={item.key === active}
          onClick={onChange ? () => onChange(item.key) : undefined}
          className={itemClass(item.key === active)}
        >
          {item.label}
          {count(item.count)}
        </button>
      ))}
    </div>
  );
}
