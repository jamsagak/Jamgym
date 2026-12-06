"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

/**
 * Modal sheet anchored to the bottom (phone-first). Closes on the backdrop, the X
 * button or Escape, and returns focus to the element that opened it.
 */
export function BottomSheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  tall = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Fixed height (pickers), so the list does not jump while searching. */
  tall?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[70] flex items-end bg-black/60" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`mx-auto flex w-full max-w-xl flex-col rounded-t-3xl border-t border-zinc-800 bg-zinc-900 text-zinc-100 outline-none ${
          tall ? "h-[85dvh]" : "max-h-[85dvh]"
        }`}
      >
        <div className="flex items-start gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg leading-snug font-bold">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-zinc-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mt-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
        {footer && <div className="border-t border-zinc-800 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}

/** One full-width option in an action sheet. */
export function SheetAction({
  icon,
  label,
  detail,
  onClick,
  danger = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  detail?: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-lime-300/70 focus-visible:outline-none disabled:opacity-40 ${
        danger ? "text-red-300" : "text-zinc-100"
      }`}
    >
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${danger ? "bg-red-500/10" : "bg-zinc-800"}`}>{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{label}</span>
        {detail && <span className="text-sm text-zinc-400">{detail}</span>}
      </span>
    </button>
  );
}
