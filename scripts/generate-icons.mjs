// Renders the PWA icons in public/icons from src/app/icon.svg.
// Run after changing the SVG: node scripts/generate-icons.mjs
import { mkdir, readFile } from "node:fs/promises";
import sharp from "sharp";

const svg = await readFile(new URL("../src/app/icon.svg", import.meta.url));
const outDir = new URL("../public/icons/", import.meta.url);
await mkdir(outDir, { recursive: true });

// The artwork is full-bleed with the dumbbell inside the maskable safe zone,
// so the same image works for "any" and "maskable" purposes.
const sizes = { "icon-192.png": 192, "icon-512.png": 512, "apple-touch-icon.png": 180 };
for (const [name, size] of Object.entries(sizes)) {
  await sharp(svg, { density: 300 }).resize(size, size).png().toFile(new URL(name, outDir).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  console.log(`[icons] ${name} (${size}px)`);
}
