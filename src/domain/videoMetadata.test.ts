import { describe, expect, it } from "vitest";
import { isMetadataBox, readBoxHeader, scrubMetadataBoxes } from "./videoMetadata";

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

function box(type: string, ...children: (number[] | Uint8Array)[]): Uint8Array {
  const payload = children.flatMap((c) => [...c]);
  const size = 8 + payload.length;
  return new Uint8Array([(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff, ...ascii(type), ...payload]);
}

const XMP_UUID = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];
const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe("readBoxHeader", () => {
  it("reads 32-bit, 64-bit and to-the-end sizes; refuses boxes that do not fit", () => {
    expect(readBoxHeader(box("free", [1, 2]), 0, 10)).toEqual({ type: "free", headerSize: 8, size: 10 });
    const large = new Uint8Array([0, 0, 0, 1, ...ascii("mdat"), 0, 0, 0, 0, 0, 0, 0, 20, 1, 2, 3, 4]);
    expect(readBoxHeader(large, 0, 20)).toEqual({ type: "mdat", headerSize: 16, size: 20 });
    expect(readBoxHeader(new Uint8Array([0, 0, 0, 0, ...ascii("mdat")]), 0, 500)).toEqual({ type: "mdat", headerSize: 8, size: 500 });
    expect(readBoxHeader(box("free", [1, 2]), 0, 9)).toBeNull();
    expect(readBoxHeader(new Uint8Array([0, 0, 0, 4, ...ascii("free")]), 0, 8)).toBeNull();
    expect(readBoxHeader(new Uint8Array(4), 0, 4)).toBeNull();
  });

  it("XMP uuid boxes are metadata, other uuid boxes are not", () => {
    const xmp = box("uuid", XMP_UUID, ascii("<x:xmpmeta/>"));
    expect(isMetadataBox(xmp, 0, readBoxHeader(xmp, 0, xmp.length)!)).toBe(true);
    const other = box("uuid", new Array(16).fill(1));
    expect(isMetadataBox(other, 0, readBoxHeader(other, 0, other.length)!)).toBe(false);
  });
});

describe("scrubMetadataBoxes", () => {
  it("frees udta / meta / XMP under moov and trak, keeps everything else byte for byte and in place", () => {
    const mvhd = box("mvhd", [9, 9, 9, 9]);
    const tkhd = box("tkhd", [7, 7]);
    const moov = box(
      "moov",
      mvhd,
      box("udta", box("©xyz", ascii("+40.4168-003.7038/"))),
      box("meta", ascii("com.apple.quicktime.location.ISO6709")),
      box("trak", tkhd, box("udta", ascii("iPhone 15 Pro"))),
      box("uuid", XMP_UUID, ascii("<exif:GPSLatitude>")),
    );
    const before = text(moov);
    expect(before).toContain("+40.4168");
    expect(scrubMetadataBoxes(moov, 8, moov.length)).toBe(4);
    const after = text(moov);
    expect(moov).toHaveLength(before.length);
    for (const secret of ["+40.4168", "ISO6709", "iPhone", "GPSLatitude", "udta", "meta"]) expect(after).not.toContain(secret);
    // Untouched boxes keep their bytes and offsets.
    expect(text(moov.subarray(8, 8 + mvhd.length))).toBe(text(mvhd));
    expect(after).toContain(text(tkhd));
    expect(after.split("free")).toHaveLength(5);
  });

  it("nothing to scrub → 0; a child that overflows its parent → null", () => {
    const clean = box("moov", box("mvhd", [1]), box("trak", box("tkhd", [2])));
    expect(scrubMetadataBoxes(clean, 8, clean.length)).toBe(0);
    const broken = box("moov", [0, 0, 0, 0x40, ...ascii("trak"), 1, 2]);
    expect(scrubMetadataBoxes(broken, 8, broken.length)).toBeNull();
  });
});
