import Link from "next/link";

interface SegmentItem {
  key: string;
  label: string;
  href?: string;
  count?: number;
}

/**
 * Pill segmented control. Items with `href` render as links (`aria-current`); otherwise as
 * tabs (`role="tablist"`, `aria-selected`) that call `onChange` (client parents only), or,
 * with `mode="toggle"`, as a group of pressed/unpressed buttons for a setting.
 * The active item is a red-tinted pill with a red outline; the count badge is solid red.
 */
export function SegmentedControl({
  items,
  active,
  onChange,
  label,
  mode = "tabs",
  disabled = false,
}: {
  items: SegmentItem[];
  active: string;
  onChange?: (key: string) => void;
  label?: string;
  mode?: "tabs" | "toggle";
  disabled?: boolean;
}) {
  const links = items.every((item) => item.href);
  // flex-auto: items share the extra width but never squeeze a longer label (with its count).
  const itemClass = (on: boolean) =>
    `t-meta flex min-h-11 flex-auto items-center justify-center rounded-full px-2.5 font-semibold whitespace-nowrap transition duration-(--dur-fast) disabled:opacity-60 ${
      on ? "bg-brand-tint-strong text-ink shadow-[inset_0_1px_0_var(--color-brand-edge)] ring-1 ring-brand-line ring-inset" : "text-muted hover:text-ink-2"
    }`;
  const count = (n?: number) =>
    n ? <span className="num ml-1.5 rounded-full bg-brand px-1.5 text-[11px] leading-4 text-on-brand">{n}</span> : null;
  const track = "flex rounded-full border border-hairline bg-surface p-1";

  if (links) {
    return (
      <nav aria-label={label} className={track}>
        {items.map((item) => (
          <Link key={item.key} href={item.href!} aria-current={item.key === active ? "page" : undefined} className={itemClass(item.key === active)}>
            {item.label}
            {count(item.count)}
          </Link>
        ))}
      </nav>
    );
  }
  const toggle = mode === "toggle";
  return (
    <div role={toggle ? "group" : "tablist"} aria-label={label} className={track}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role={toggle ? undefined : "tab"}
          aria-selected={toggle ? undefined : item.key === active}
          aria-pressed={toggle ? item.key === active : undefined}
          disabled={disabled}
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
