import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { IconTile } from "@/components/ui/IconTile";

/**
 * A `.list-group` row that unfolds in place (native <details>): same look as ListRow,
 * with a chevron that rotates. Used to keep Perfil forms on the page without new routes.
 */
export function DetailsRow({
  icon,
  title,
  subtitle,
  trailing,
  id,
  defaultOpen = false,
  children,
}: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  id?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} open={defaultOpen || undefined} className="group scroll-mt-4">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 transition duration-(--dur-fast) select-none hover:bg-raised/60 active:bg-raised [&::-webkit-details-marker]:hidden">
        <IconTile icon={icon} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-headline text-[15px]">{title}</span>
          {subtitle && <span className="t-meta truncate">{subtitle}</span>}
        </span>
        {trailing}
        <ChevronDown
          className="size-5 shrink-0 text-dim group-open:rotate-180 motion-safe:transition-transform motion-safe:duration-(--dur-base)"
          aria-hidden="true"
        />
      </summary>
      <div className="px-4 pt-1 pb-4">{children}</div>
    </details>
  );
}
