import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { brand } from "@/brand";
import { MIN_QR_VERSION, QUIET_ZONE, alignmentCenters, brandedQrMatrix, isFinder, logoZoneFor, renderBrandedQrSvg } from "./brandedQr";

type Decoder = "jsqr" | "zxing" | "zxing-red";

/**
 * Rasterizes the SVG (as a reader's camera would see the screen) and decodes it with a real
 * QR decoder: jsQR, and ZXing (the reference decoder most phone and embedded readers derive from).
 * "zxing-red" uses only the red channel as luminance, like red-LED / red-filtered door readers.
 */
function decode(svg: string, width: number, decoder: Decoder): string | null {
  const image = new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "#ffffff" }).render();
  if (decoder === "jsqr") {
    return jsQR(new Uint8ClampedArray(image.pixels), image.width, image.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  }
  const { pixels, width: w, height: h } = image;
  const luminance = new Uint8ClampedArray(w * h);
  for (let i = 0; i < luminance.length; i++) {
    luminance[i] =
      decoder === "zxing-red"
        ? pixels[4 * i]!
        : 0.299 * pixels[4 * i]! + 0.587 * pixels[4 * i + 1]! + 0.114 * pixels[4 * i + 2]!;
  }
  try {
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luminance, w, h)))).getText();
  } catch {
    return null;
  }
}

/** Softens the whole symbol (out-of-focus camera); stdDeviation is in modules. */
function blurred(svg: string, stdDeviation: number): string {
  const open = svg.match(/^<svg[^>]*>/)![0];
  const body = svg.slice(open.length, -"</svg>".length);
  return `${open}<defs><filter id="soft" x="0" y="0" width="1" height="1"><feGaussianBlur stdDeviation="${stdDeviation}"/></filter></defs><g filter="url(#soft)">${body}</g></svg>`;
}

// Synthetic payloads only (the repository is public): member-code shapes plus longer strings.
const PAYLOADS = [
  "0",
  "1",
  "007",
  "000123",
  "12345678",
  "99999999999",
  "ABCD1234EFGH5678IJKL",
  "TNT-ACCESS:0001234567:abcdefghijklmnopqrstuvwxyz:0123456789!?",
];

describe("renderBrandedQrSvg", () => {
  it.each(PAYLOADS)("decodes back to %j with jsQR and ZXing, from 200 to 1600 px wide", (payload) => {
    const svg = renderBrandedQrSvg(payload);
    for (const width of [200, 264, 330, 400, 512, 640, 800, 1024, 1600]) {
      expect(decode(svg, width, "jsqr"), `jsqr @ ${width}px`).toBe(payload);
      expect(decode(svg, width, "zxing"), `zxing @ ${width}px`).toBe(payload);
    }
  }, 20_000);

  it.each(["0", "007", "000123", "012345", "000999", "12345678", "99999999999"])(
    "decodes %j from the red channel only (red-LED / red-filtered door readers)",
    (payload) => {
      const svg = renderBrandedQrSvg(payload);
      for (const width of [264, 350, 400, 450, 500, 600]) {
        expect(decode(svg, width, "zxing-red"), `zxing-red @ ${width}px`).toBe(payload);
      }
    },
    20_000,
  );

  it.each(["007", "000123", "99999999999"])("still decodes %j when the camera image is soft", (payload) => {
    const svg = blurred(renderBrandedQrSvg(payload), 0.2);
    expect(decode(svg, 264, "zxing")).toBe(payload);
    expect(decode(svg, 600, "zxing")).toBe(payload);
  });

  it("uses at least version 4 and error correction H", () => {
    for (const payload of PAYLOADS) {
      const { version, size } = brandedQrMatrix(payload);
      expect(version).toBeGreaterThanOrEqual(MIN_QR_VERSION);
      expect(size).toBe(17 + 4 * version);
    }
    // Short member codes are padded up to exactly version 4 (33x33 modules).
    expect(brandedQrMatrix("007").version).toBe(4);
    expect(brandedQrMatrix("007").size).toBe(33);
  });

  it("returns a self-contained SVG string that never contains the payload as text", () => {
    for (const payload of ["007", "000123", "ABCD1234EFGH5678IJKL"]) {
      const svg = renderBrandedQrSvg(payload);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toMatch(/viewBox="0 0 41 41" width="410" height="410"/);
      expect(svg).toContain('shape-rendering="geometricPrecision"');
      expect(svg).not.toContain(payload);
      expect(svg).not.toMatch(/<(text|image|script|foreignObject|style)\b|href=|url\(/);
    }
  });

  it("draws three framed finder patterns in the brand colors", () => {
    const svg = renderBrandedQrSvg("007");
    const outer = [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="7" height="7" rx="0.9" fill="([^"]+)"\/>/g)];
    expect(outer.map((m) => [Number(m[1]), Number(m[2])])).toEqual([
      [QUIET_ZONE, QUIET_ZONE],
      [QUIET_ZONE + 33 - 7, QUIET_ZONE],
      [QUIET_ZONE, QUIET_ZONE + 33 - 7],
    ]);
    expect(outer.every((m) => m[3] === brand.qr.finderColor)).toBe(true);
    expect(svg.match(new RegExp(`width="5" height="5" rx="0.62" fill="${brand.qr.background}"`, "g"))).toHaveLength(3);
    expect(svg.match(new RegExp(`width="3" height="3" rx="0.46" fill="${brand.qr.moduleColor}"`, "g"))).toHaveLength(3);
  });

  it("draws the alignment patterns solid (dotted ones make jsQR misplace them on large rasters)", () => {
    expect(alignmentCenters(1)).toEqual([]);
    expect(alignmentCenters(4)).toEqual([[26, 26]]);
    expect(alignmentCenters(7)).toEqual([[22, 6], [6, 22], [22, 22], [38, 22], [22, 38], [38, 38]]);
    const svg = renderBrandedQrSvg("007");
    const x = 26 + QUIET_ZONE - 2;
    expect(svg).toContain(`<rect x="${x}" y="${x}" width="5" height="5" rx="0.62" fill="${brand.qr.moduleColor}"/>`);
    expect(svg).toContain(`<rect x="${x + 1}" y="${x + 1}" width="3" height="3" rx="0.46" fill="${brand.qr.background}"/>`);
  });

  it("reserves an 11x5 logo zone in the centre and draws the wordmark inside it", () => {
    expect(logoZoneFor(33)).toEqual({ x: 11, y: 14, width: 11, height: 5 });
    expect(logoZoneFor(25)).toEqual({ x: 8, y: 10, width: 9, height: 5 });
    const { logoZone } = brandedQrMatrix("000123");
    expect(logoZone).toEqual({ x: 11, y: 14, width: 11, height: 5 });

    const svg = renderBrandedQrSvg("000123");
    const group = svg.match(/<g transform="translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)" fill="([^"]+)">/);
    expect(group).not.toBeNull();
    const [tx, ty, scale] = [Number(group![1]), Number(group![2]), Number(group![3])];
    expect(group![4]).toBe(brand.qr.logo.color);
    // 1-module padding inside the zone, aspect ratio kept, centred.
    const box = { x: 11 + QUIET_ZONE + 1, y: 14 + QUIET_ZONE + 1, width: 9, height: 3 };
    const w = brand.qr.logo.width * scale;
    const h = brand.qr.logo.height * scale;
    expect(w).toBeLessThanOrEqual(box.width + 1e-3);
    expect(h).toBeLessThanOrEqual(box.height + 1e-3);
    expect(tx + w / 2).toBeCloseTo(box.x + box.width / 2, 2);
    expect(ty + h / 2).toBeCloseTo(box.y + box.height / 2, 2);
    for (const d of brand.qr.logo.paths) expect(svg).toContain(`<path d="${d}"/>`);
  });

  it("draws no data module inside the logo zone or over the finder patterns", () => {
    const svg = renderBrandedQrSvg("12345678");
    const { size, logoZone } = brandedQrMatrix("12345678");
    const d = svg.match(/<path fill="[^"]+" d="([^"]+)"\/>/)![1]!;
    const origins = [...d.matchAll(/M([\d.]+) ([\d.]+)/g)].map((m) => [
      Math.floor(Number(m[1])) - QUIET_ZONE,
      Math.floor(Number(m[2])) - QUIET_ZONE,
    ]);
    expect(origins.length).toBeGreaterThan(100);
    for (const [x, y] of origins as [number, number][]) {
      expect(isFinder(x, y, size)).toBe(false);
      expect(Math.abs(x - 26) <= 2 && Math.abs(y - 26) <= 2, `alignment pattern module ${x},${y}`).toBe(false);
      const inZone = x >= logoZone!.x && x < logoZone!.x + logoZone!.width && y >= logoZone!.y && y < logoZone!.y + logoZone!.height;
      expect(inZone).toBe(false);
    }
  });

  it("never clears a function pattern: from version 7 (centre alignment pattern) it drops the logo", () => {
    const long = "x".repeat(80);
    const { version, logoZone } = brandedQrMatrix(long);
    expect(version).toBeGreaterThanOrEqual(7);
    expect(logoZone).toBeNull();
    const svg = renderBrandedQrSvg(long);
    expect(svg).not.toContain("<g transform");
    expect(decode(svg, 400, "jsqr")).toBe(long);
    expect(decode(svg, 400, "zxing")).toBe(long);
  });

  it("rejects a style that is not plain colors and path data", () => {
    const style = { ...brand.qr, logo: brand.qr.logo };
    expect(() => renderBrandedQrSvg("007", { ...style, moduleColor: '#000"/><script>' })).toThrow();
    expect(() => renderBrandedQrSvg("007", { ...style, logo: { ...style.logo, paths: ['M0 0"/><image href="x'] } })).toThrow();
    expect(renderBrandedQrSvg("007", { ...style, logo: null })).not.toContain("<g transform");
  });

  it("keeps the inline logo in sync with the brand's wordmark file", () => {
    const file = readFileSync(fileURLToPath(new URL(`../../../public${brand.qr.logo.source}`, import.meta.url)), "utf8");
    expect(file).toContain(`viewBox="0 0 ${brand.qr.logo.width} ${brand.qr.logo.height}"`);
    const paths = [...file.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toEqual([...brand.qr.logo.paths]);
    expect(file.toLowerCase()).toContain(`fill="${brand.qr.logo.color}"`);
  });
});
