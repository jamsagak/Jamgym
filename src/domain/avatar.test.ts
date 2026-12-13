import { describe, expect, it } from "vitest";
import { AVATAR_SIDE, AVATAR_UPLOAD_MAX_BYTES, avatarPath, avatarSideFor, avatarUrlFor, checkAvatarUpload, isAvatarId } from "./avatar";
import { sniffImageType } from "./imageType";

/** Synthetic headers (magic numbers + filler), never real photos. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 1, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);
const ID = "3f2b8c1e-6a4d-4e0f-9b7a-1c2d3e4f5a6b";

describe("checkAvatarUpload: the bytes decide, never the declared type", () => {
  it("accepts JPEG, PNG and WebP by their magic numbers", () => {
    expect(checkAvatarUpload(JPEG)).toEqual({ ok: true, type: "image/jpeg" });
    expect(checkAvatarUpload(PNG)).toEqual({ ok: true, type: "image/png" });
    expect(checkAvatarUpload(WEBP)).toEqual({ ok: true, type: "image/webp" });
  });

  it("refuses empty, oversized and anything else (GIF, SVG, HTML, HEIC, truncated headers)", () => {
    expect(checkAvatarUpload(new Uint8Array(0))).toEqual({ ok: false, error: "empty" });
    const big = new Uint8Array(AVATAR_UPLOAD_MAX_BYTES + 1);
    big.set(JPEG);
    expect(checkAvatarUpload(big)).toEqual({ ok: false, error: "too_big" });
    const exact = new Uint8Array(AVATAR_UPLOAD_MAX_BYTES);
    exact.set(JPEG);
    expect(checkAvatarUpload(exact).ok).toBe(true);
    for (const text of ["GIF89a......", "<svg xmlns='http://www.w3.org/2000/svg'/>", "<!doctype html>", "\0\0\0\x18ftypheic"]) {
      expect(checkAvatarUpload(new TextEncoder().encode(text))).toEqual({ ok: false, error: "unsupported" });
    }
    expect(checkAvatarUpload(PNG.subarray(0, 5))).toEqual({ ok: false, error: "unsupported" });
    expect(sniffImageType(new TextEncoder().encode("RIFF....AVI "))).toBeNull();
  });
});

describe("avatarSideFor: square centre crop, at most 512 px, never upscaled", () => {
  it("uses the short side, capped", () => {
    expect(avatarSideFor(4032, 3024)).toBe(AVATAR_SIDE);
    expect(avatarSideFor(300, 800)).toBe(300);
    expect(avatarSideFor(512, 512)).toBe(512);
    expect(avatarSideFor(1, 1)).toBe(1);
  });
});

describe("avatarUrlFor: custom avatar → Google photo → letter fallback", () => {
  it("a custom avatar wins and is named by its public id and version (never a user id)", () => {
    expect(avatarUrlFor({ image: "https://lh3.googleusercontent.com/a/x", customAvatarId: ID, customAvatarVersion: 4 })).toBe(`/api/avatars/${ID}?v=4`);
    expect(avatarPath(ID, 1)).toBe(`/api/avatars/${ID}?v=1`);
  });

  it("without a custom avatar: the Google photo, else null (Avatar draws the initial)", () => {
    expect(avatarUrlFor({ image: "https://lh3.googleusercontent.com/a/x" })).toBe("https://lh3.googleusercontent.com/a/x");
    expect(avatarUrlFor({ image: "https://lh3.googleusercontent.com/a/x", customAvatarId: null, customAvatarVersion: null })).toBe(
      "https://lh3.googleusercontent.com/a/x",
    );
    expect(avatarUrlFor({ image: null })).toBeNull();
    expect(avatarUrlFor({ image: "" })).toBeNull();
  });

  it("ignores a malformed custom id or version", () => {
    expect(avatarUrlFor({ image: null, customAvatarId: "../../etc", customAvatarVersion: 1 })).toBeNull();
    expect(avatarUrlFor({ image: null, customAvatarId: ID, customAvatarVersion: 0 })).toBeNull();
    expect(isAvatarId(ID)).toBe(true);
    expect(isAvatarId("nope")).toBe(false);
  });
});
