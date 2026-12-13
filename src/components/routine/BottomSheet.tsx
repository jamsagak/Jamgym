"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab / Shift+Tab inside the modal panel (wraps from the last control to the first and back). */
function trapFocus(e: KeyboardEvent, panel: HTMLElement): void {
  const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!items.length) {
    e.preventDefault();
    panel.focus();
    return;
  }
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const active = document.activeElement;
  const inside = active instanceof Node && panel.contains(active);
  if (e.shiftKey && (!inside || active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || active === last)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Modal sheet anchored to the bottom (phone-first). Closes on the backdrop, the X
 * button or Escape, keeps keyboard focus inside while open, and returns focus to the
 * element that opened it. Rendered in a
 * portal on <body> so an isolated ancestor (hero cards) can never trap it under the
 * tab bar or the coach button.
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
      else if (e.key === "Tab" && panelRef.current) trapFocus(e, panelRef.current);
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

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end bg-scrim backdrop-blur-sm" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`anim-sheet mx-auto flex w-full max-w-xl flex-col rounded-t-hero border-t border-hairline bg-overlay text-ink shadow-card outline-none ${
          tall ? "h-[85dvh]" : "max-h-[85dvh]"
        }`}
      >
        <span aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong" />
        <div className="flex items-start gap-3 px-5 pt-3 pb-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="t-headline text-lg">
              {title}
            </h2>
            {subtitle && <p className="t-meta">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="btn-icon -mr-1">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
        {footer && <div className="border-t border-hairline px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
    document.body,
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
      className={`flex min-h-14 w-full items-center gap-3 rounded-control px-3 py-2.5 text-left transition duration-(--dur-fast) hover:bg-raised active:bg-raised disabled:opacity-40 ${
        danger ? "text-danger" : "text-ink"
      }`}
    >
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-control ${danger ? "bg-danger/10" : "bg-tint text-ink-2"}`}>{icon}</span>
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{label}</span>
        {detail && <span className="t-meta">{detail}</span>}
      </span>
    </button>
  );
}
