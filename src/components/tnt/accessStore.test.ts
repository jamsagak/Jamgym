import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_STORAGE_KEY, readAccessPassSnapshot, saveAccessPass, type StoredAccessPass } from "./accessStore";

const pass = (userId: string): StoredAccessPass => ({
  userId,
  memberName: "Ana",
  memberCode: "A123",
  statusLabel: "Activa",
  svg: "<svg></svg>",
  savedAt: "2026-12-01T10:00:00.000Z",
});

describe("saved access pass snapshot (TNT-02 blocking screen)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the device copy of this user only, with a stable identity while it does not change", () => {
    expect(readAccessPassSnapshot("u1")).toBeNull();
    saveAccessPass(pass("u1"));
    const first = readAccessPassSnapshot("u1");
    expect(first?.memberCode).toBe("A123");
    expect(readAccessPassSnapshot("u1")).toBe(first);
    // Someone else's copy on a shared phone is never shown.
    expect(readAccessPassSnapshot("u2")).toBeNull();
    saveAccessPass({ ...pass("u1"), memberCode: "B456" });
    expect(readAccessPassSnapshot("u1")?.memberCode).toBe("B456");
  });

  it("ignores broken or unsafe values and storage errors", () => {
    localStorage.setItem(ACCESS_STORAGE_KEY, "{not json");
    expect(readAccessPassSnapshot("u1")).toBeNull();
    localStorage.setItem(ACCESS_STORAGE_KEY, JSON.stringify({ ...pass("u1"), svg: "<script>" }));
    expect(readAccessPassSnapshot("u1")).toBeNull();
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
    });
    expect(readAccessPassSnapshot("u1")).toBeNull();
  });
});
