"use client";

import { Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { nearestIndex, WheelScrollController } from "./wheelScroll";

const ITEM_H = 48;

/**
 * Scroll-snap wheel for numbers. Works as an ARIA spinbutton: ArrowUp/ArrowDown ±1 step,
 * PageUp/PageDown ±10, Home/End (up always means a higher value); touch/mouse scrolling
 * snaps to an item and clicking an item selects it. The − / + buttons beside the wheel give
 * touch and screen-reader users 48 px targets that step the value, and with `parse` tapping
 * the selected value opens a numeric field to type it.
 */
export function WheelPicker({
  values,
  value,
  onChange,
  format,
  label,
  unit,
  parse,
  visible = 5,
}: {
  values: readonly number[];
  value: number;
  onChange: (value: number) => void;
  format: (value: number) => string;
  label: string;
  unit?: string;
  /** Turns typed text into a value; enables typing the number (tap the selected value). */
  parse?: (text: string) => number | null;
  /** Rows shown at once (odd). */
  visible?: 3 | 5;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const pad = ((visible - 1) / 2) * ITEM_H;
  const index = nearestIndex(values, value);
  const [live, setLive] = useState(index);
  const [editing, setEditing] = useState(false);
  /** Set when the typed field closes: focus goes back to the wheel. */
  const refocus = useRef(false);
  const latest = useRef({ values, value, onChange });
  latest.current = { values, value, onChange };
  const [scroll] = useState(() => new WheelScrollController(ITEM_H, () => latest.current));
  const valueText = (v: number) => `${format(v)}${unit ? ` ${unit}` : ""}`;

  // Initial position, without animation.
  useLayoutEffect(() => {
    if (ref.current) scroll.mount(ref.current, index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow external changes (keyboard, clicks, unit toggle, a suggested value) unless the user is scrolling the wheel.
  useEffect(() => {
    setLive(index);
    if (ref.current) scroll.follow(ref.current, index);
  }, [index, scroll]);

  useEffect(() => () => scroll.dispose(), [scroll]);

  useEffect(() => {
    if (editing || !refocus.current) return;
    refocus.current = false;
    ref.current?.focus();
  }, [editing]);

  function closeField(returnFocus = true) {
    refocus.current = returnFocus;
    setEditing(false);
  }

  const onScroll = useCallback(() => {
    if (ref.current) setLive(scroll.onScroll(ref.current));
  }, [scroll]);

  // Direct manipulation interrupts any programmatic scroll.
  const takeOver = () => scroll.takeOver();

  function select(v: number | undefined) {
    if (v === undefined) return;
    scroll.cancelUserScroll();
    onChange(v);
  }

  const stepBy = (delta: number) => select(values[Math.min(values.length - 1, Math.max(0, index + delta))]);

  function onKeyDown(e: React.KeyboardEvent) {
    // Spinbutton convention: up raises the value (values are in ascending order).
    const steps: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
    if (e.key in steps) {
      e.preventDefault();
      stepBy(steps[e.key]!);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      select(values[e.key === "Home" ? 0 : values.length - 1]);
    } else if (parse && e.key === "Enter") {
      e.preventDefault();
      setEditing(true);
    }
  }

  /** Applies the typed value. Enter returns focus to the wheel; leaving the field (blur) does not. */
  function commit(text: string, returnFocus: boolean) {
    if (!editing) return;
    closeField(returnFocus);
    const parsed = parse?.(text);
    if (parsed !== null && parsed !== undefined && Number.isFinite(parsed)) select(values[nearestIndex(values, parsed)]);
  }

  const stepButton = "btn-icon size-12 shrink-0 rounded-full border border-hairline bg-surface disabled:opacity-40";

  return (
    <div className="flex items-center justify-center gap-2">
      <button
        type="button"
        onClick={() => stepBy(-1)}
        disabled={index === 0}
        aria-label={`Bajar ${label.toLowerCase()}`}
        className={stepButton}
      >
        <Minus className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
      <div className="relative w-full max-w-48 min-w-0">
        {/* Selection band */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 rounded-control border border-hairline bg-raised shadow-[inset_0_1px_0_var(--color-highlight)]"
          style={{ top: pad, height: ITEM_H }}
        />
        <div
          ref={ref}
          role="spinbutton"
          tabIndex={0}
          aria-label={label}
          aria-describedby={hintId}
          aria-valuemin={values[0]}
          aria-valuemax={values[values.length - 1]}
          aria-valuenow={values[index]}
          aria-valuetext={valueText(values[index] ?? value)}
          onScroll={onScroll}
          onKeyDown={onKeyDown}
          onWheel={takeOver}
          onTouchStart={takeOver}
          onPointerDown={takeOver}
          className="no-scrollbar relative snap-y snap-mandatory overflow-y-scroll overscroll-contain rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          style={{
            height: ITEM_H * visible,
            paddingTop: pad,
            paddingBottom: pad,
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
                onClick={() => (i === index && parse ? setEditing(true) : select(v))}
                className={`num-display flex cursor-pointer snap-center items-baseline justify-center whitespace-nowrap transition-[opacity,color] duration-150 select-none ${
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
        {editing && parse && (
          <input
            autoFocus
            type="text"
            inputMode={values.some((v) => !Number.isInteger(v)) ? "decimal" : "numeric"}
            aria-label={unit ? `${label} en ${unit}` : label}
            defaultValue={format(values[index] ?? value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => commit(e.currentTarget.value, false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit(e.currentTarget.value, true);
              } else if (e.key === "Escape") {
                e.preventDefault();
                closeField();
              }
            }}
            className="num-display absolute inset-x-0 rounded-control border-2 border-brand-strong bg-surface text-center text-[32px] text-ink outline-none"
            style={{ top: pad, height: ITEM_H }}
          />
        )}
      </div>
      <button
        type="button"
        onClick={() => stepBy(1)}
        disabled={index === values.length - 1}
        aria-label={`Subir ${label.toLowerCase()}`}
        className={stepButton}
      >
        <Plus className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
      <p id={hintId} className="sr-only">
        {parse ? "Desliza, usa las flechas o los botones, o presiona Enter para escribir el número." : "Desliza, usa las flechas o los botones."}
      </p>
    </div>
  );
}
