"use client";

import { Check } from "lucide-react";

/** Navy card with a lime selected state. Wraps a real radio/checkbox, so it works with the keyboard. */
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
      className={`group flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border border-[#1f3157] bg-[#111c33] px-4 py-3.5 transition-colors has-[:checked]:border-lime-400 has-[:checked]:bg-lime-400/10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-300/70 hover:border-[#2c4675] ${
        disabled ? "cursor-not-allowed opacity-50" : ""
      }`}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} disabled={disabled} className="sr-only" />
      {icon && <span className="shrink-0">{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-base font-semibold text-white">{title}</span>
        {description && <span className="text-sm leading-snug text-slate-400">{description}</span>}
      </span>
      <span
        aria-hidden
        className={`flex size-6 shrink-0 items-center justify-center border-2 border-[#2c4675] text-[#0a0f1a] transition-colors group-has-[:checked]:border-lime-400 group-has-[:checked]:bg-lime-400 ${
          type === "radio" ? "rounded-full" : "rounded-md"
        }`}
      >
        <Check className="size-4 opacity-0 group-has-[:checked]:opacity-100" strokeWidth={3} />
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
      className={`flex cursor-pointer items-center justify-center rounded-full border border-[#1f3157] bg-[#111c33] font-semibold text-slate-300 transition-colors has-[:checked]:border-lime-400 has-[:checked]:bg-lime-400 has-[:checked]:text-[#0a0f1a] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lime-300/70 hover:border-[#2c4675] ${className}`}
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
