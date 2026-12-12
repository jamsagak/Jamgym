import Link from "next/link";

/** Horizontally scrolling filter links; the active one is a solid bone chip. */
export function FilterChips({ items, active, label }: { items: { key: string; label: string; href: string }[]; active: string; label?: string }) {
  return (
    <nav aria-label={label} className="fade-x no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {items.map((item) => {
        const on = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={`t-meta hit-44 inline-flex h-9 shrink-0 items-center rounded-full border px-3.5 font-medium transition duration-(--dur-fast) ${
              on ? "border-transparent bg-ink text-canvas" : "border-hairline text-ink-2 hover:bg-tint"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
