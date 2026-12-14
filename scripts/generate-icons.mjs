// Renders the app icons from the brand mark in src/brand/index.ts:
//   src/app/icon.svg                     favicon (rounded square)
//   public/icons/icon-192.png, -512.png  manifest "any" icons (rounded square, transparent corners)
//   public/icons/icon-maskable-512.png   manifest "maskable" icon (full bleed, mark inside the safe zone)
//   public/icons/apple-touch-icon.png    iOS home screen (full bleed: iOS rounds the corners itself)
//   public/icons/badge-96.png            push notification badge (Android status bar: white mark, transparent)
// Run after changing the brand: node scripts/generate-icons.mjs (Node 22.18+ / 23.6+: imports TypeScript directly)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { brand } from "../src/brand/index.ts";

const root = new URL("../", import.meta.url);
const file = (path) => fileURLToPath(new URL(path, root));

// The mark is a single-color SVG: keep its geometry, recolor it with the icon foreground.
const markSvg = await readFile(file(`public${brand.icon.mark}`), "utf8");
const viewBox = markSvg.match(/viewBox="([^"]+)"/)?.[1];
const inner = markSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/)?.[1];
if (!viewBox || !inner) throw new Error(`Could not read the mark ${brand.icon.mark}`);
const [, , markW, markH] = viewBox.split(/\s+/).map(Number);
const shapes = inner.replace(/\s(fill|stroke)="[^"]*"/g, "");

/** 512×512 icon: background (optionally rounded) with the mark centered at `widthRatio` of the canvas. */
function iconSvg({ rounded, widthRatio }) {
  const size = 512;
  const scale = (size * widthRatio) / markW;
  const x = (size - markW * scale) / 2;
  const y = (size - markH * scale) / 2;
  const radius = rounded ? ' rx="92"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${brand.name}">
  <rect width="${size}" height="${size}"${radius} fill="${brand.icon.background}"/>
  <g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})" fill="${brand.icon.foreground}">${shapes}</g>
</svg>
`;
}

// Maskable safe zone = circle of radius 40% (204.8 px). A 62%-wide mark keeps its corners
// at ~171 px from the center, so no launcher mask can clip it.
const rounded = iconSvg({ rounded: true, widthRatio: 0.815 });
const fullBleed = iconSvg({ rounded: false, widthRatio: 0.74 });
const maskable = iconSvg({ rounded: false, widthRatio: 0.62 });

/** Notification badge: only the mark, white on transparent (Android keeps the alpha and tints it). */
function badgeSvg() {
  const size = 96;
  const scale = (size * 0.86) / markW;
  const x = (size - markW * scale) / 2;
  const y = (size - markH * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
  <g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})" fill="#ffffff">${shapes}</g>
</svg>
`;
}

await writeFile(file("src/app/icon.svg"), rounded);
console.log("[icons] src/app/icon.svg");

await mkdir(file("public/icons/"), { recursive: true });
const outputs = [
  ["icon-192.png", 192, rounded],
  ["icon-512.png", 512, rounded],
  ["icon-maskable-512.png", 512, maskable],
  ["apple-touch-icon.png", 180, fullBleed],
  ["badge-96.png", 96, badgeSvg()],
];
for (const [name, size, svg] of outputs) {
  await sharp(Buffer.from(svg), { density: 300 }).resize(size, size).png().toFile(file(`public/icons/${name}`));
  console.log(`[icons] public/icons/${name} (${size}px)`);
}
