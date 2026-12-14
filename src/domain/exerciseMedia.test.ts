import { describe, expect, it } from "vitest";
import { GUIDE_IMAGE_BASE_URL } from "./exerciseGuide";
import {
  exerciseThumbnail,
  maxBytesFor,
  mediaKindOf,
  mediaUrl,
  parseByteRange,
  resolveExerciseMedia,
  sniffMediaType,
  storedExtension,
  thumbnailSrc,
} from "./exerciseMedia";

const MEDIA = "11111111-1111-4111-8111-111111111111";
const POSTER = "22222222-2222-4222-8222-222222222222";
const GUIDE = ["Barbell_Squat/0.jpg", "Barbell_Squat/1.jpg"];

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
/** An ISO-BMFF file start: box size, "ftyp", major brand. */
const ftyp = (brand: string) => bytes([0, 0, 0, 0x20], "ftyp", brand, [0, 0, 2, 0], "isomiso2");

describe("sniffMediaType (magic bytes only)", () => {
  it("recognises photos, GIFs and videos", () => {
    expect(sniffMediaType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMediaType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffMediaType(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(sniffMediaType(bytes("GIF89a", [1, 0, 1, 0]))).toBe("image/gif");
    expect(sniffMediaType(bytes("GIF87a", [1, 0, 1, 0]))).toBe("image/gif");
    expect(sniffMediaType(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f]))).toBe("video/webm");
    for (const brand of ["isom", "mp41", "mp42", "avc1", "iso2", "M4V ", "dash"]) expect(sniffMediaType(ftyp(brand))).toBe("video/mp4");
    expect(sniffMediaType(ftyp("qt  "))).toBe("video/quicktime");
  });

  it("refuses everything else, whatever the name or declared type", () => {
    expect(sniffMediaType(bytes("<svg xmlns"))).toBeNull();
    expect(sniffMediaType(bytes("%PDF-1.7"))).toBeNull();
    expect(sniffMediaType(ftyp("heic"))).toBeNull(); // HEIC photo: not an accepted type
    expect(sniffMediaType(ftyp("3gp4"))).toBeNull();
    expect(sniffMediaType(bytes("GIF8"))).toBeNull();
    expect(sniffMediaType(new Uint8Array(0))).toBeNull();
  });

  it("kinds, limits and stored extensions", () => {
    expect(mediaKindOf("image/png")).toBe("image");
    expect(mediaKindOf("image/gif")).toBe("gif");
    expect(mediaKindOf("video/webm")).toBe("video");
    expect(maxBytesFor("image/gif")).toBe(15 * 1024 * 1024);
    expect(maxBytesFor("video/mp4")).toBe(100 * 1024 * 1024);
    expect(storedExtension("image/jpeg")).toBe("webp");
    expect(storedExtension("image/gif")).toBe("gif");
    expect(storedExtension("video/quicktime")).toBe("mov");
  });
});

describe("resolveExerciseMedia / exerciseThumbnail", () => {
  it("a custom image or GIF wins over the guide images, also as thumbnail", () => {
    for (const kind of ["image", "gif"] as const) {
      const fields = { guideImages: GUIDE, mediaId: MEDIA, mediaKind: kind };
      expect(resolveExerciseMedia(fields)).toEqual({ source: "custom", kind, url: `/api/media/${MEDIA}` });
      expect(exerciseThumbnail(fields)).toBe(`/api/media/${MEDIA}`);
    }
  });

  it("a video plays with its cover; thumbnails use the cover, else the guide image, never the video", () => {
    const withPoster = { guideImages: GUIDE, mediaId: MEDIA, mediaKind: "video" as const, posterMediaId: POSTER };
    expect(resolveExerciseMedia(withPoster)).toEqual({ source: "custom", kind: "video", url: `/api/media/${MEDIA}`, posterUrl: `/api/media/${POSTER}` });
    expect(exerciseThumbnail(withPoster)).toBe(`/api/media/${POSTER}`);
    expect(exerciseThumbnail({ ...withPoster, posterMediaId: null })).toBe(`${GUIDE_IMAGE_BASE_URL}Barbell_Squat/0.jpg`);
    expect(exerciseThumbnail({ guideImages: null, mediaId: MEDIA, mediaKind: "video" })).toBeNull();
  });

  it("guide illustrations (at most two, valid paths only), else nothing", () => {
    expect(resolveExerciseMedia({ guideImages: [...GUIDE, "Barbell_Squat/2.jpg"] })).toEqual({
      source: "guide",
      images: GUIDE.map((p) => GUIDE_IMAGE_BASE_URL + p),
    });
    expect(resolveExerciseMedia({ guideImages: ["https://evil.example/x.jpg"] })).toEqual({ source: "none" });
    expect(resolveExerciseMedia({ guideImages: null })).toEqual({ source: "none" });
    expect(exerciseThumbnail({ guideImages: [] })).toBeNull();
  });

  it("a media id whose row is gone (no kind) falls back to the guide images", () => {
    expect(resolveExerciseMedia({ guideImages: GUIDE, mediaId: MEDIA, mediaKind: null }).source).toBe("guide");
  });

  it("only uploaded demos and dataset images pass thumbnailSrc", () => {
    expect(thumbnailSrc(mediaUrl(MEDIA))).toEqual({ src: `/api/media/${MEDIA}`, custom: true });
    expect(thumbnailSrc("Barbell_Squat/0.jpg")).toEqual({ src: `${GUIDE_IMAGE_BASE_URL}Barbell_Squat/0.jpg`, custom: false });
    expect(thumbnailSrc(`${GUIDE_IMAGE_BASE_URL}Barbell_Squat/0.jpg`)?.custom).toBe(false);
    expect(thumbnailSrc("https://evil.example/a.jpg")).toBeNull();
    expect(thumbnailSrc("/api/media/../../etc/passwd")).toBeNull();
    expect(thumbnailSrc(`${GUIDE_IMAGE_BASE_URL}../x.jpg`)).toBeNull();
    expect(() => mediaUrl("../etc/passwd")).toThrow();
  });
});

describe("parseByteRange", () => {
  it("serves the whole file without a usable header", () => {
    expect(parseByteRange(null, 100)).toBeNull();
    expect(parseByteRange("items=0-1", 100)).toBeNull();
    expect(parseByteRange("bytes=0-1,5-6", 100)).toBeNull();
  });

  it("closed, open and suffix ranges, clamped to the file", () => {
    expect(parseByteRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseByteRange("bytes=10-", 100)).toEqual({ start: 10, end: 99 });
    expect(parseByteRange("bytes=90-500", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
  });

  it("unsatisfiable ranges answer 416", () => {
    expect(parseByteRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=5-2", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=-0", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=0-1", 0)).toBe("unsatisfiable");
  });
});
