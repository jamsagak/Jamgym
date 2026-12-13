/**
 * Scroll bookkeeping of the WheelPicker, kept apart from React so it can be tested without a
 * DOM. It tells the wheel's own (programmatic) scrolls apart from the user's: only a user
 * scroll that settles on an item reports a new value.
 */

/** The part of the scroll container the controller touches. */
export interface WheelScrollElement {
  scrollTop: number;
  scrollTo(options: { top: number; behavior: ScrollBehavior }): void;
}

export interface WheelScrollState {
  values: readonly number[];
  value: number;
  onChange: (value: number) => void;
}

/** Quiet time after the last user scroll event before the wheel reads the picked item. */
export const WHEEL_SETTLE_MS = 120;

export class WheelScrollController {
  /** User is dragging/scrolling the wheel: external changes must not fight it. */
  private userScrolling = false;
  /** Target of a programmatic scroll in progress; its scroll events are not user input. */
  private expectedTop: number | null = null;
  private settle: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly itemHeight: number,
    /** Latest props, read when a scroll settles. */
    private readonly state: () => WheelScrollState,
  ) {}

  private indexAt(scrollTop: number): number {
    const last = this.state().values.length - 1;
    return Math.min(last, Math.max(0, Math.round(scrollTop / this.itemHeight)));
  }

  /**
   * Scrolls to `index` on the wheel's behalf. The browser fires a scroll event for it later,
   * possibly after the value changed again; marking the target first keeps that event from
   * reading as the user picking the old value (which used to revert a suggested value).
   */
  private scrollProgrammatically(el: WheelScrollElement, index: number, assign: boolean): void {
    const top = index * this.itemHeight;
    if (Math.abs(el.scrollTop - top) <= 1) return;
    this.expectedTop = top;
    if (assign) el.scrollTop = top;
    // Instant: keyboard users get immediate feedback and fast key repeats never race an animation.
    else el.scrollTo({ top, behavior: "auto" });
  }

  /** Initial position, without animation. */
  mount(el: WheelScrollElement, index: number): void {
    this.scrollProgrammatically(el, index, true);
  }

  /** Follows an external change (keyboard, clicks, a suggested value) unless the user is scrolling. */
  follow(el: WheelScrollElement, index: number): void {
    if (this.userScrolling) return;
    this.scrollProgrammatically(el, index, false);
  }

  /** Handles a scroll event; returns the item index now under the selection band. */
  onScroll(el: WheelScrollElement): number {
    const live = this.indexAt(el.scrollTop);
    if (this.expectedTop !== null) {
      if (Math.abs(el.scrollTop - this.expectedTop) <= 1) this.expectedTop = null;
      return live;
    }
    this.userScrolling = true;
    this.clearSettle();
    this.settle = setTimeout(() => {
      this.settle = null;
      this.userScrolling = false;
      const { values, value, onChange } = this.state();
      const picked = values[this.indexAt(el.scrollTop)];
      if (picked !== undefined && picked !== value) onChange(picked);
    }, WHEEL_SETTLE_MS);
    return live;
  }

  /** Direct manipulation (wheel, touch, pointer) interrupts any programmatic scroll. */
  takeOver(): void {
    this.expectedTop = null;
  }

  /** A value picked by click or keyboard wins over a scroll that has not settled yet. */
  cancelUserScroll(): void {
    this.userScrolling = false;
    this.clearSettle();
  }

  dispose(): void {
    this.clearSettle();
  }

  private clearSettle(): void {
    if (this.settle) clearTimeout(this.settle);
    this.settle = null;
  }
}

/** Index of the value closest to `value` (the first one on a tie). */
export function nearestIndex(values: readonly number[], value: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i]! - value) < Math.abs(values[best]! - value)) best = i;
  }
  return best;
}

/** A number typed into the wheel's field, with a decimal comma or point ("72,5" → 72.5); null when it is not one. */
export function parseTypedNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
