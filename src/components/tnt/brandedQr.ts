import QRCode from "qrcode";
import { brand } from "@/brand";

/**
 * Branded access QR: the gym's QR style (rounded modules, framed finder patterns and the
 * wordmark in the middle) as a self-contained SVG string. Pure and synchronous, so it runs
 * on the device (/acceso) and in tests alike.
 *
 * Scannability first (this QR opens the gym door):
 * - Error correction H (30%) absorbs the modules cleared for the logo.
 * - The symbol is at least version 4 (33x33 modules), so the 11x5 logo zone is ~5% of it.
 * - The logo zone only ever clears data modules. If it would cover a function pattern
 *   (the centre alignment pattern from version 7 up), the QR is drawn without the logo.
 * - The payload only becomes modules: it never appears as text in the SVG, and nothing
 *   caller-provided is interpolated into the markup (only computed numbers and the
 *   validated brand style).
 */

export const MIN_QR_VERSION = 4;
/** Quiet zone around the symbol, in modules (the QR spec minimum). */
export const QUIET_ZONE = 4;
/** Pixels per module for the SVG's intrinsic width/height (it scales as a vector anyway). */
const PX_PER_MODULE = 10;
/** Inset of each data module on every side, and its corner radius (in modules). */
const MODULE_GAP = 0.09;
const MODULE_RADIUS = 0.22;
const LOGO_ZONE_HEIGHT = 5;
/** Padding between the logo zone edge and the logo (in modules). */
const LOGO_PADDING = 1;

export interface QrBrandStyle {
  background: string;
  moduleColor: string;
  finderColor: string;
  logo: { width: number; height: number; color: string; paths: readonly string[] } | null;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrandedQrMatrix {
  version: number;
  /** Symbol size in modules (without the quiet zone). */
  size: number;
  isDark: (x: number, y: number) => boolean;
  /** Centres of the alignment patterns (drawn solid, like the finders). */
  alignments: Array<[number, number]>;
  /** Logo zone in symbol coordinates, or null when it would cover a function pattern. */
  logoZone: Rect | null;
}

/** The three 7x7 finder patterns (top-left, top-right, bottom-left). */
export function isFinder(x: number, y: number, size: number): boolean {
  return (x <= 6 && y <= 6) || (x >= size - 7 && y <= 6) || (x <= 6 && y >= size - 7);
}

/**
 * Centres of the alignment patterns (version 2+), skipping the three that would overlap
 * the finder patterns. Same table as the QR spec (ISO/IEC 18004 Annex E).
 */
export function alignmentCenters(version: number): Array<[number, number]> {
  if (version < 2) return [];
  const size = 17 + 4 * version;
  const count = Math.floor(version / 7) + 2;
  const step = size === 145 ? 26 : Math.ceil((size - 13) / (2 * count - 2)) * 2;
  const positions = [size - 7];
  for (let i = 1; i < count - 1; i++) positions.push(positions[i - 1]! - step);
  positions.push(6);
  positions.reverse();
  const last = positions.length - 1;
  const centers: Array<[number, number]> = [];
  positions.forEach((cy, i) =>
    positions.forEach((cx, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      centers.push([cx, cy]);
    }),
  );
  return centers;
}

/** Centred zone reserved for the logo: 11x5 modules (9x5 on symbols under 33 modules). */
export function logoZoneFor(size: number): Rect {
  const width = size >= 33 ? 11 : 9;
  return {
    x: Math.floor((size - width) / 2),
    y: Math.floor((size - LOGO_ZONE_HEIGHT) / 2),
    width,
    height: LOGO_ZONE_HEIGHT,
  };
}

const inRect = (x: number, y: number, r: Rect): boolean => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

/** Encodes the payload with error correction H at version max(4, minimal). */
export function brandedQrMatrix(payload: string): BrandedQrMatrix {
  const minimal = QRCode.create(payload, { errorCorrectionLevel: "H" });
  const qr = minimal.version >= MIN_QR_VERSION ? minimal : QRCode.create(payload, { errorCorrectionLevel: "H", version: MIN_QR_VERSION });
  const { modules } = qr;
  const size = modules.size;
  const zone = logoZoneFor(size);
  let zoneHasFunctionPattern = false;
  for (let y = zone.y; y < zone.y + zone.height; y++) {
    for (let x = zone.x; x < zone.x + zone.width; x++) {
      if (modules.isReserved(y, x)) zoneHasFunctionPattern = true;
    }
  }
  return {
    version: qr.version,
    size,
    isDark: (x, y) => modules.get(y, x) === 1,
    alignments: alignmentCenters(qr.version),
    logoZone: zoneHasFunctionPattern ? null : zone,
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;

function assertStyle(style: QrBrandStyle): void {
  for (const color of [style.background, style.moduleColor, style.finderColor, ...(style.logo ? [style.logo.color] : [])]) {
    if (!HEX_COLOR.test(color)) throw new Error(`Invalid QR color: ${color}`);
  }
  if (style.logo) {
    const { width, height, paths } = style.logo;
    if (!(width > 0 && height > 0) || paths.length === 0 || !paths.every((d) => PATH_DATA.test(d))) {
      throw new Error("Invalid QR logo");
    }
  }
}

/** Short decimal for SVG attributes (computed numbers only). */
const num = (value: number): string => String(Number(value.toFixed(4)));

/** One rounded data module as a path segment, starting at its top-left corner (x, y). */
function modulePath(x: number, y: number): string {
  const s = 1 - 2 * MODULE_GAP;
  const r = MODULE_RADIUS;
  const edge = num(s - 2 * r);
  const R = num(r);
  return (
    `M${num(x + MODULE_GAP + r)} ${num(y + MODULE_GAP)}` +
    `h${edge}a${R} ${R} 0 0 1 ${R} ${R}v${edge}a${R} ${R} 0 0 1 -${R} ${R}` +
    `h-${edge}a${R} ${R} 0 0 1 -${R} -${R}v-${edge}a${R} ${R} 0 0 1 ${R} -${R}z`
  );
}

function finder(x: number, y: number, style: QrBrandStyle): string {
  return (
    `<rect x="${x}" y="${y}" width="7" height="7" rx="0.9" fill="${style.finderColor}"/>` +
    `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="0.62" fill="${style.background}"/>` +
    `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="0.46" fill="${style.moduleColor}"/>`
  );
}

const defaultStyle: QrBrandStyle = {
  background: brand.qr.background,
  moduleColor: brand.qr.moduleColor,
  finderColor: brand.qr.finderColor,
  logo: brand.qr.logo,
};

/**
 * Renders the branded QR as an SVG string (viewBox in modules, quiet zone included).
 * The string starts with "<svg" (the device copy in accessStore and the offline page in
 * public/sw.js rely on it) and loads nothing external, so it works as a data-URL image.
 */
export function renderBrandedQrSvg(payload: string, style: QrBrandStyle = defaultStyle): string {
  assertStyle(style);
  const { size, isDark, alignments, logoZone } = brandedQrMatrix(payload);
  const total = size + 2 * QUIET_ZONE;
  const logo = logoZone && style.logo;

  const inAlignment = (x: number, y: number): boolean => alignments.some(([cx, cy]) => Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2);
  let modules = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isDark(x, y) || isFinder(x, y, size) || inAlignment(x, y) || (logo && inRect(x, y, logoZone))) continue;
      modules += modulePath(x + QUIET_ZONE, y + QUIET_ZONE);
    }
  }

  // Alignment patterns: solid 5x5 ring with a regular module in the middle. Drawn as
  // separate dots, their rounded corners make some decoders (jsQR) misplace them.
  let alignmentMarkup = "";
  for (const [cx, cy] of alignments) {
    const x = cx + QUIET_ZONE;
    const y = cy + QUIET_ZONE;
    alignmentMarkup +=
      `<rect x="${x - 2}" y="${y - 2}" width="5" height="5" rx="0.62" fill="${style.moduleColor}"/>` +
      `<rect x="${x - 1}" y="${y - 1}" width="3" height="3" rx="0.46" fill="${style.background}"/>` +
      `<path fill="${style.moduleColor}" d="${modulePath(x, y)}"/>`;
  }

  const finders =
    finder(QUIET_ZONE, QUIET_ZONE, style) + finder(QUIET_ZONE + size - 7, QUIET_ZONE, style) + finder(QUIET_ZONE, QUIET_ZONE + size - 7, style);

  let logoMarkup = "";
  if (logo) {
    const box = {
      x: logoZone.x + QUIET_ZONE + LOGO_PADDING,
      y: logoZone.y + QUIET_ZONE + LOGO_PADDING,
      width: logoZone.width - 2 * LOGO_PADDING,
      height: logoZone.height - 2 * LOGO_PADDING,
    };
    const scale = Math.min(box.width / logo.width, box.height / logo.height);
    const tx = box.x + (box.width - logo.width * scale) / 2;
    const ty = box.y + (box.height - logo.height * scale) / 2;
    logoMarkup =
      `<g transform="translate(${num(tx)} ${num(ty)}) scale(${num(scale)})" fill="${logo.color}">` +
      logo.paths.map((d) => `<path d="${d}"/>`).join("") +
      `</g>`;
  }

  const px = total * PX_PER_MODULE;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${px}" height="${px}" shape-rendering="geometricPrecision">` +
    `<rect width="${total}" height="${total}" fill="${style.background}"/>` +
    `<path fill="${style.moduleColor}" d="${modules}"/>` +
    alignmentMarkup +
    finders +
    logoMarkup +
    `</svg>`
  );
}
