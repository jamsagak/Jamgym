"use client";

import { ChevronLeft, Share2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { brand } from "@/brand";
import { useToast } from "@/components/ui/Toast";
import type { WrappedSlide } from "@/domain/wrapped";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * TNT Wrapped as full-screen stories: progress bars on top, tap the right two thirds (or
 * "Siguiente", or →) to advance and the left third (or ←) to go back, Esc or the X to close.
 * No auto-advance: every slide waits for the member. Each slide is real text, announced
 * through a polite live region while focus stays on the controls; the dialog keeps Tab inside.
 */
export function WrappedStories({ year, slides, shareText }: { year: number; slides: WrappedSlide[]; shareText: string }) {
  const router = useRouter();
  const { show } = useToast();
  const [index, setIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const last = slides.length - 1;
  const slide = slides[Math.min(index, last)]!;
  const isLast = index >= last;

  const go = useCallback((delta: number) => setIndex((i) => Math.min(last, Math.max(0, i + delta))), [last]);
  const close = useCallback(() => router.push("/"), [router]);

  // Focus the dialog on open and keep the page behind it still.
  useEffect(() => {
    dialogRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab" && dialogRef.current) {
        // Focus trap: the page behind (tab bar included) stays out of reach.
        const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (!items.length) return;
        const first = items[0]!;
        const end = items.at(-1)!;
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialogRef.current)) {
          e.preventDefault();
          end.focus();
        } else if (!e.shiftKey && (active === end || !dialogRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, close]);

  /** Tap zones: left third goes back, the rest goes forward. */
  const onTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    go(e.clientX - rect.left < rect.width / 3 ? -1 : 1);
  };

  const share = async () => {
    const url = `${window.location.origin}/wrapped`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Wrapped ${year} · ${brand.shortName}`, text: shareText, url });
        return;
      } catch (error) {
        // Cancelled by the person: nothing to do. Any other failure falls back to copying.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareText} ${url}`);
      show({ title: "Texto copiado. Pégalo donde quieras compartirlo.", variant: "info" });
    } catch {
      show({ title: "No se pudo copiar el texto.", variant: "error" });
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Tu Wrapped ${year}`}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-canvas outline-none"
    >
      {/* Decorative brand glow behind the stories. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(120% 70% at 0% 0%, color-mix(in oklab, var(--color-brand) 34%, transparent), transparent 65%), radial-gradient(90% 60% at 100% 100%, color-mix(in oklab, var(--color-brand-deep) 45%, transparent), transparent 70%)",
        }}
      />

      <header className="mx-auto w-full max-w-xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex gap-1" aria-hidden="true">
          {slides.map((s, i) => (
            <span key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-track">
              <span
                className="block h-full origin-left rounded-full bg-brand-strong transition-transform duration-(--dur-base) motion-reduce:transition-none"
                style={{ transform: `scaleX(${i <= index ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="t-eyebrow">
            {brand.shortName} · Wrapped <span className="num">{year}</span>
          </p>
          <Link href="/" className="btn-icon" aria-label="Cerrar Wrapped y volver a Hoy">
            <X className="size-5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      {/* Tap zones over the slide (keyboard and screen readers use the buttons below). */}
      <div className="mx-auto flex w-full max-w-xl flex-1 cursor-pointer flex-col overflow-y-auto select-none" onClick={onTap}>
        {/* The live region stays mounted (a region inserted with its content is not announced); the slide inside is keyed. */}
        <div aria-live="polite" aria-atomic="true" className="flex flex-1 flex-col">
          <section key={index} className="anim-rise flex flex-1 flex-col justify-center gap-4 px-6 py-6">
            <p className="sr-only">
              Historia {index + 1} de {slides.length}
            </p>
            <p className="t-eyebrow">{slide.eyebrow}</p>
            {slide.id === "intro" && (
              <p className="num-display anim-pop text-[6.5rem] leading-[0.85] text-accent" aria-hidden="true">
                {year}
              </p>
            )}
            {slide.hero && (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="num-display anim-pop text-[5.5rem] leading-[0.9] text-accent">{slide.hero.value}</span>
                <span className="t-headline text-ink-2">{slide.hero.unit}</span>
              </p>
            )}
            <h2 className={slide.id === "intro" || slide.id === "summary" ? "t-display" : "t-title"}>{slide.title}</h2>
            {slide.quip && <p className="t-headline text-ink-2">{slide.quip}</p>}

            {slide.stats.length > 0 &&
              (slide.id === "summary" ? (
                <dl className="mt-2 grid grid-cols-2 gap-2">
                  {slide.stats.map((s) => (
                    <div key={s.label} className="card flex flex-col gap-1 py-3">
                      <dt className="t-meta">{s.label}</dt>
                      <dd className="num-display text-3xl text-ink">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <dl className="list-group mt-2">
                  {slide.stats.map((s) => (
                    <div key={s.label} className="flex flex-col gap-0.5 px-4 py-3">
                      <dt className="t-meta">{s.label}</dt>
                      <dd className="t-headline">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              ))}
          </section>
        </div>
      </div>

      <footer className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-icon size-12 aria-disabled:opacity-40"
            aria-label="Historia anterior"
            aria-disabled={index === 0}
            onClick={() => go(-1)}
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          {/* One button for "next" and "share", so focus stays put when the last story arrives. */}
          <button type="button" className="btn-primary flex-1" onClick={isLast ? share : () => go(1)}>
            {isLast ? (
              <>
                <Share2 className="size-5" strokeWidth={1.75} aria-hidden="true" /> Compartir
              </>
            ) : (
              "Siguiente"
            )}
          </button>
        </div>
        {isLast && (
          <Link href="/" className="btn-ghost w-full">
            Volver a Hoy
          </Link>
        )}
      </footer>
    </div>
  );
}
