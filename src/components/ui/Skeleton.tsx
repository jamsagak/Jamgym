import { BrandLogo } from "@/components/brand/BrandLogo";

/** Shimmering placeholder block (decorative). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

/**
 * Route-level loading placeholder: header, hero and three rows. `topBar` adds TabTopBar's
 * row (the real logo, the account chip and the bell as placeholders) for the bottom-nav
 * tabs, so their content does not jump down when the page arrives.
 */
export function SkeletonPage({ topBar = false }: { topBar?: boolean }) {
  return (
    <div role="status" className="flex flex-col gap-8">
      <span className="sr-only">Cargando…</span>
      {topBar && (
        // Same box as TabTopBar: 16px above the page header inside this gap-8 column.
        <div className="-mb-4 flex items-center justify-between gap-3">
          <BrandLogo variant="compact" width={72} className="shrink-0" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-11 w-32 rounded-full" />
            <Skeleton className="size-11 rounded-full" />
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-40" />
      </div>
      <Skeleton className="h-48 rounded-hero" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    </div>
  );
}
