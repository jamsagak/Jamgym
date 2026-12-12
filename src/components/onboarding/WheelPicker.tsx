"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const ITEM_H = 48;
const VISIBLE = 5;
const PAD = ((VISIBLE - 1) / 2) * ITEM_H;

function nearestIndex(values: readonly number[], value: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i]! - value) < Math.abs(values[best]! - value)) best = i;
  }
  return best;
}

/**
 * Scroll-snap wheel for numbers. Works as an ARIA spinbutton: arrow keys ±1,
 * PageUp/PageDown ±10, Home/End; touch/mouse scrolling snaps to an item; clicking an
 * item selects it.
 */
export function WheelPicker({
  values,
  value,
  onChange,
  format,
  label,
  unit,
}: {
  values: readonly number[];
  value: number;
  onChange: (value: number) => void;
  format: (value: number) => string;
  label: string;
  unit?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const index = nearestIndex(values, value);
  const [live, setLive] = useState(index);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** User is dragging/scrolling the wheel: external changes must not fight it. */
  const userScrolling = useRef(false);
  /** Target of a programmatic scroll in progress; its scroll events are not user input. */
  const expectedTop = useRef<number | null>(null);
  const latest = useRef({ values, value, onChange });
  latest.current = { values, value, onChange };

  // Initial position, without animation.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = index * ITEM_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow external changes (keyboard, clicks, unit toggle) unless the user is scrolling the wheel.
  useEffect(() => {
    setLive(index);
    const el = ref.current;
    if (!el || userScrolling.current) return;
    const top = index * ITEM_H;
    if (Math.abs(el.scrollTop - top) <= 1) return;
    expectedTop.current = top;
    // Instant: keyboard users get immediate feedback and fast key repeats never race an animation.
    el.scrollTo({ top, behavior: "auto" });
  }, [index]);

  useEffect(
    () => () => {
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { values: vals } = latest.current;
    setLive(Math.min(vals.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H))));
    if (expectedTop.current !== null) {
      if (Math.abs(el.scrollTop - expectedTop.current) <= 1) expectedTop.current = null;
      return;
    }
    userScrolling.current = true;
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      userScrolling.current = false;
      const { values: v, value: current, onChange: change } = latest.current;
      const picked = v[Math.min(v.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H)))];
      if (picked !== undefined && picked !== current) change(picked);
    }, 120);
  }, []);

  // Direct manipulation interrupts any programmatic scroll.
  const takeOver = () => {
    expectedTop.current = null;
  };

  function select(v: number | undefined) {
    if (v === undefined) return;
    userScrolling.current = false;
    if (settle.current) clearTimeout(settle.current);
    onChange(v);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 };
    let next: number | null = null;
    if (e.key in steps) next = index + steps[e.key]!;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = values.length - 1;
    if (next === null) return;
    e.preventDefault();
    select(values[Math.min(values.length - 1, Math.max(0, next))]);
  }

  return (
    <div className="relative mx-auto w-full max-w-60">
      {/* Selection band */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 rounded-control border border-hairline bg-raised shadow-[inset_0_1px_0_var(--color-highlight)]"
        style={{ top: PAD, height: ITEM_H }}
      />
      <div
        ref={ref}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={values[0]}
        aria-valuemax={values[values.length - 1]}
        aria-valuenow={values[index]}
        aria-valuetext={`${format(values[index] ?? value)}${unit ? ` ${unit}` : ""}`}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onWheel={takeOver}
        onTouchStart={takeOver}
        onPointerDown={takeOver}
        className="no-scrollbar relative snap-y snap-mandatory overflow-y-scroll overscroll-contain rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        style={{
          height: ITEM_H * VISIBLE,
          paddingTop: PAD,
          paddingBottom: PAD,
          // Fade the far items out without painting over the background.
          maskImage: "linear-gradient(180deg, transparent 0%, #000 30%, #000 70%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 30%, #000 70%, transparent 100%)",
        }}
      >
        {values.map((v, i) => {
          const distance = Math.abs(i - live);
          return (
            <div
              key={v}
              aria-hidden
              onClick={() => select(v)}
              className={`num-display flex snap-center items-baseline justify-center transition-[opacity,color] duration-150 select-none ${
                distance === 0
                  ? "text-[40px] text-ink"
                  : distance === 1
                    ? "text-[28px] text-muted opacity-80"
                    : "text-2xl text-faint opacity-50"
              }`}
              style={{ height: ITEM_H }}
            >
              {format(v)}
              {distance === 0 && unit && <span className="ml-1.5 font-sans text-base font-medium text-muted">{unit}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
