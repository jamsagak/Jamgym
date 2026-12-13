import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nearestIndex, parseTypedNumber, WHEEL_SETTLE_MS, WheelScrollController, type WheelScrollState } from "./wheelScroll";

const ITEM = 48;
const VALUES = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70];

/** A scroll container whose scroll events are delivered by the test, like the browser does later. */
function fakeWheel() {
  return {
    scrollTop: 0,
    scrollTo({ top }: { top: number }) {
      this.scrollTop = top;
    },
  };
}

function setup(initial: number) {
  const state: WheelScrollState = { values: VALUES, value: initial, onChange: vi.fn((v: number) => (state.value = v)) };
  const controller = new WheelScrollController(ITEM, () => state);
  const el = fakeWheel();
  const indexOf = (v: number) => VALUES.indexOf(v);
  return { state, controller, el, indexOf };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("WheelScrollController", () => {
  it("keeps a value applied right after mount (the mount scroll is not the user picking the old value)", () => {
    const { state, controller, el, indexOf } = setup(65);
    controller.mount(el, indexOf(65));
    expect(el.scrollTop).toBe(indexOf(65) * ITEM);

    // The suggested target weight is applied before the browser delivers the mount scroll event.
    state.value = 68;
    controller.follow(el, indexOf(68));
    controller.onScroll(el);
    vi.advanceTimersByTime(WHEEL_SETTLE_MS * 3);

    expect(state.onChange).not.toHaveBeenCalled();
    expect(state.value).toBe(68);
    expect(el.scrollTop).toBe(indexOf(68) * ITEM);
  });

  it("keeps a value applied while the mount scroll event is still pending", () => {
    const { state, controller, el, indexOf } = setup(65);
    controller.mount(el, indexOf(65));
    // Mount scroll event arrives first, then the suggestion.
    controller.onScroll(el);
    state.value = 70;
    controller.follow(el, indexOf(70));
    controller.onScroll(el);
    vi.advanceTimersByTime(WHEEL_SETTLE_MS * 3);

    expect(state.onChange).not.toHaveBeenCalled();
    expect(state.value).toBe(70);
  });

  it("does not wait for a mount scroll that never comes when the wheel already sits on the value", () => {
    const { state, controller, el } = setup(60);
    controller.mount(el, 0);
    // The user drags straight away: the scroll is theirs and settles on 62.
    el.scrollTop = 2 * ITEM;
    controller.onScroll(el);
    vi.advanceTimersByTime(WHEEL_SETTLE_MS);
    expect(state.onChange).toHaveBeenCalledWith(62);
  });

  it("reports the item a user scroll settles on", () => {
    const { state, controller, el, indexOf } = setup(65);
    controller.mount(el, indexOf(65));
    controller.onScroll(el);
    controller.takeOver();
    el.scrollTop = indexOf(67) * ITEM + 10;
    expect(controller.onScroll(el)).toBe(indexOf(67));
    vi.advanceTimersByTime(WHEEL_SETTLE_MS - 1);
    expect(state.onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(state.onChange).toHaveBeenCalledWith(67);
  });

  it("does not move the wheel under the user's finger, and a click cancels the pending scroll", () => {
    const { state, controller, el, indexOf } = setup(65);
    controller.mount(el, indexOf(65));
    controller.onScroll(el);
    controller.takeOver();
    el.scrollTop = indexOf(66) * ITEM;
    controller.onScroll(el);
    controller.follow(el, indexOf(69));
    expect(el.scrollTop).toBe(indexOf(66) * ITEM);

    controller.cancelUserScroll();
    vi.advanceTimersByTime(WHEEL_SETTLE_MS * 2);
    expect(state.onChange).not.toHaveBeenCalled();
  });
});

describe("typing a value", () => {
  it("parses a decimal comma or point; anything else is not a number", () => {
    expect(parseTypedNumber("72,5")).toBe(72.5);
    expect(parseTypedNumber(" 180 ")).toBe(180);
    expect(parseTypedNumber("72.5")).toBe(72.5);
    expect(parseTypedNumber("")).toBeNull();
    expect(parseTypedNumber("abc")).toBeNull();
  });

  it("snaps to the closest value on the wheel, clamped to its ends", () => {
    const kg = [30, 30.5, 31, 31.5];
    expect(nearestIndex(kg, 30.7)).toBe(1);
    expect(nearestIndex(kg, 10)).toBe(0);
    expect(nearestIndex(kg, 999)).toBe(3);
  });
});
