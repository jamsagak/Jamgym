import Link from "next/link";

/**
 * Horizontally scrolling filter links. The active one is a red-tinted chip with a solid accent
 * outline (well above 3:1 on the canvas) and heavier text, so its state never rests on hue alone.
 */
export function FilterChips({
  items,
  active,
  label,
}: {
  items: { key: string; label: string; href: string; count?: number }[];
  active: string;
  label?: string;
}) {
  return (
    <nav aria-label={label} className="relative fade-x no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {items.map((item) => {
        const on = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={`t-meta hit-44 inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 whitespace-nowrap transition duration-(--dur-fast) ${
              on ? "border-accent bg-brand-tint-strong font-semibold text-ink" : "border-hairline font-medium text-ink-2 hover:bg-tint"
            }`}
          >
            {item.label}
            {item.count !== undefined && <span className={`num ml-1.5 ${on ? "text-accent-soft" : "text-muted"}`}>{item.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
