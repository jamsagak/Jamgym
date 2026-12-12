"use client";

import { Check } from "lucide-react";

/**
 * TNT option card: dark surface with a hairline border; when selected, a red-tinted card,
 * red icon tile and a check that pops in. Wraps a real radio/checkbox, so it works with the keyboard.
 */
export function OptionCard({
  type,
  name,
  checked,
  onChange,
  title,
  description,
  icon,
  disabled = false,
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <label
      className={`group flex min-h-16 cursor-pointer items-center gap-3 rounded-card border border-hairline bg-surface px-4 py-3.5 shadow-card transition duration-(--dur-fast) hover:border-line-strong active:scale-[0.99] has-[:checked]:border-brand-strong has-[:checked]:bg-brand/6 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70 motion-reduce:active:scale-100 ${
        disabled ? "cursor-not-allowed opacity-50" : ""
      }`}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} disabled={disabled} className="sr-only" />
      {icon && (
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-control bg-raised text-muted transition-colors group-has-[:checked]:bg-brand/15 group-has-[:checked]:text-accent"
        >
          {icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="t-headline text-base">{title}</span>
        {description && <span className="t-meta">{description}</span>}
      </span>
      <span
        aria-hidden
        className={`flex size-6 shrink-0 items-center justify-center border-2 border-line-strong text-on-brand transition-colors group-has-[:checked]:border-brand-strong group-has-[:checked]:bg-brand-strong ${
          type === "radio" ? "rounded-full" : "rounded-md"
        }`}
      >
        {checked && <Check className="anim-pop size-4" strokeWidth={3} />}
      </span>
    </label>
  );
}

/** Small pill radio/checkbox (session length, units, weekdays). */
export function Chip({
  type,
  name,
  checked,
  onChange,
  children,
  label,
  className = "",
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
  /** Accessible name when the visible text is an abbreviation. */
  label?: string;
  className?: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface font-semibold text-ink-2 transition duration-(--dur-fast) hover:border-line-strong active:scale-95 has-[:checked]:border-transparent has-[:checked]:bg-ink has-[:checked]:text-canvas has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/70 motion-reduce:active:scale-100 ${className}`}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} className="sr-only" aria-label={label} />
      <span aria-hidden={label ? true : undefined}>{children}</span>
    </label>
  );
}

/** Group wrapper with an accessible name (role radiogroup for single choice). */
export function OptionGroup({
  label,
  single,
  className = "flex flex-col gap-3",
  children,
}: {
  label: string;
  single: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role={single ? "radiogroup" : "group"} aria-label={label} className={className}>
      {children}
    </div>
  );
}
