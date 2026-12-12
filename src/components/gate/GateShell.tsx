import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { brand } from "@/brand";

/**
 * Screens shown before or outside the app (login, no invitation, membership blocked,
 * linking): a full-height dark canvas over the app layout (these routes have no tab bar
 * or coach button, see navVisibility), centered on a narrow column that respects the
 * safe areas. Content grows in the middle; `GateActions` sits at the bottom, in thumb reach.
 * The layer stays below the install bar (z-30), which still shows on these screens.
 */
export function GateShell({ children, topBar }: { children: ReactNode; topBar?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-20 overflow-x-hidden overflow-y-auto overscroll-contain bg-canvas">
      <main className="relative isolate mx-auto flex min-h-full w-full max-w-md flex-col px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[calc(max(1.5rem,env(safe-area-inset-bottom))+var(--install-h))] has-[>.gate-actions]:pb-0">
        {topBar && <div className="flex min-h-11 items-center">{topBar}</div>}
        {children}
      </main>
    </div>
  );
}

/** The middle of a gate screen: vertically centered, grows to push the actions down. */
export function GateBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`anim-rise flex flex-1 flex-col items-center justify-center py-8 ${className}`}>{children}</div>;
}

/**
 * The bottom action stack: one primary action, then the quiet alternatives. Sticky, so the
 * primary action stays in thumb reach on short screens while the content scrolls behind a
 * canvas fade; it also clears the install bar (`--install-h`) and the home indicator.
 */
export function GateActions({ children }: { children: ReactNode }) {
  return (
    <div className="gate-actions anim-rise sticky bottom-0 -mx-6 flex flex-col gap-3 bg-linear-to-t from-canvas from-70% to-transparent px-6 pt-6 pb-[calc(max(1.5rem,env(safe-area-inset-bottom))+var(--install-h))]">
      {children}
    </div>
  );
}

/** The logo with the tagline and the screen's single warm brand glow behind it. */
export function GateBrand({ size = "sm" }: { size?: "lg" | "sm" }) {
  const width = size === "lg" ? 232 : 136;
  return (
    <div className="relative flex flex-col items-center">
      <span
        aria-hidden="true"
        className="gate-glow anim-glow pointer-events-none absolute top-1/2 left-1/2 -z-10 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ width: width * 2.2, height: width * 2.2 }}
      />
      <BrandLogo width={width} />
      <p className="t-eyebrow mt-4">{brand.tagline}</p>
    </div>
  );
}

const TONES = {
  neutral: "bg-brand-tint text-accent ring-brand-line",
  warning: "bg-warning/12 text-warning ring-warning/25",
  success: "bg-success/12 text-success ring-success/25",
} as const;

/** Status block: icon medallion, optional eyebrow, title and a calm body. */
export function GateMessage({
  icon: Icon,
  tone = "neutral",
  eyebrow,
  title,
  titleAs: Title = "h1",
  children,
}: {
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  eyebrow?: string;
  title: string;
  titleAs?: "h1" | "h2";
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <span className={`flex size-14 items-center justify-center rounded-full ring-1 ${TONES[tone]}`}>
        <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="flex flex-col items-center gap-1.5">
        {eyebrow && <p className="t-eyebrow">{eyebrow}</p>}
        <Title className="t-title text-balance">{title}</Title>
      </div>
      {children && <div className="t-body flex max-w-[34ch] flex-col gap-3 text-muted">{children}</div>}
    </div>
  );
}
