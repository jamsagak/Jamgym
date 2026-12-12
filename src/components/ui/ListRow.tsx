import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { IconTile, type Tone } from "./IconTile";

/**
 * One row of a `.list-group`: optional icon tile (or any leading node), title, subtitle and
 * trailing content. With `href` it is a link, with `onClick` a button, otherwise static.
 */
export function ListRow({
  href,
  onClick,
  icon,
  iconTone = "neutral",
  leading,
  title,
  subtitle,
  trailing,
  chevron = false,
}: {
  href?: string;
  onClick?: () => void;
  icon?: LucideIcon;
  iconTone?: Tone;
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
}) {
  const content = (
    <>
      {icon ? <IconTile icon={icon} tone={iconTone} /> : leading}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="t-headline text-[15px]">{title}</span>
        {subtitle && <span className="t-meta truncate">{subtitle}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight className="size-5 shrink-0 text-dim" aria-hidden="true" />}
    </>
  );
  const base = "flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left";
  const interactive = `${base} transition duration-(--dur-fast) hover:bg-raised/60 active:bg-raised`;
  if (href) {
    return (
      <Link href={href} className={interactive}>
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={interactive}>
        {content}
      </button>
    );
  }
  return <div className={base}>{content}</div>;
}
