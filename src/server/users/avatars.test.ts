/**
 * Avatar re-encoding with sharp (no database): square WebP ≤ 512 px, centre crop, EXIF
 * orientation applied, every bit of metadata dropped. All images are generated here
 * (solid colours and simple shapes), never real photos.
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { AvatarUploadRejected, encodeAvatar } from "./avatars";

/** A solid-colour image of `width`×`height` in `format`, optionally with EXIF. */
async function synthetic(width: number, height: number, format: "jpeg" | "png" | "webp", exif?: Record<string, string>, orientation?: number) {
  let image = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } });
  if (format === "jpeg") {
    image = image.jpeg();
    if (exif) image = image.withExif({ IFD0: exif });
    if (orientation) image = image.withMetadata({ orientation });
  } else if (format === "png") image = image.png();
  else image = image.webp();
  return new Uint8Array(await image.toBuffer());
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (e: unknown) => (e instanceof AvatarUploadRejected ? e.code : "other"),
  );

describe("encodeAvatar", () => {
  it("re-encodes JPEG, PNG and WebP into a square WebP of at most 512 px", async () => {
    for (const format of ["jpeg", "png", "webp"] as const) {
      const { bytes, size } = await encodeAvatar(await synthetic(1600, 900, format));
      const meta = await sharp(bytes).metadata();
      expect(meta).toMatchObject({ format: "webp", width: 512, height: 512 });
      expect(size).toBe(512);
    }
  });

  it("keeps small images at their size (square crop of the short side, never upscaled)", async () => {
    const { bytes, size } = await encodeAvatar(await synthetic(300, 120, "png"));
    expect(size).toBe(120);
    expect(await sharp(bytes).metadata()).toMatchObject({ width: 120, height: 120 });
  });

  it("strips EXIF (author, GPS-like tags, orientation) and applies the orientation first", async () => {
    const upload = await synthetic(800, 400, "jpeg", { Artist: "synthetic-artist", Copyright: "synthetic-gps-12.34" }, 6);
    expect((await sharp(upload).metadata()).exif).toBeTruthy();
    const { bytes } = await encodeAvatar(upload);
    const meta = await sharp(bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(Buffer.from(bytes).toString("latin1")).not.toMatch(/synthetic-artist|synthetic-gps/);
  });

  it("refuses empty, oversized, unsupported and undecodable uploads", async () => {
    expect(await rejection(encodeAvatar(new Uint8Array(0)))).toBe("empty");
    expect(await rejection(encodeAvatar(new Uint8Array(8 * 1024 * 1024 + 1).fill(0xff)))).toBe("too_big");
    const gif = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } }).gif().toBuffer());
    expect(await rejection(encodeAvatar(gif))).toBe("unsupported");
    // A PNG signature followed by garbage.
    expect(await rejection(encodeAvatar(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5])))).toBe("unreadable");
    // Magic bytes of one type, decoded as another (a polyglot): refused.
    const png = await synthetic(10, 10, "png");
    const disguised = new Uint8Array([0xff, 0xd8, 0xff, ...png]);
    expect(["unsupported", "unreadable"]).toContain(await rejection(encodeAvatar(disguised)));
  });
});
