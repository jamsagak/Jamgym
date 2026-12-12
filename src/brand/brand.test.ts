import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COACH_SYSTEM_PROMPT } from "@/ai/systemPrompt";
import { brand, brandCssVariables } from "./index";

const SRC = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

const luminance = (hex: string): number => {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** `fg` at `alpha` (0..1) composited over the opaque `bg`, as the browser paints a translucent fill. */
const over = (fg: string, alpha: number, bg: string): string => {
  const rgb = (hex: string) => [16, 8, 0].map((shift) => (Number.parseInt(hex.slice(1), 16) >> shift) & 255);
  const [f, b] = [rgb(fg), rgb(bg)];
  return `#${f.map((c, i) => Math.round(c * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
};
/** CSS `color-mix(in oklab, a p, b)` of two opaque colors (sRGB alpha compositing does not apply). */
const mixOklab = (a: string, p: number, b: string): string => {
  const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const fromLinear = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const toOklab = (hex: string): [number, number, number] => {
    const [r, g, b] = [16, 8, 0].map((shift) => toLinear(((Number.parseInt(hex.slice(1), 16) >> shift) & 255) / 255)) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [x, y] = [toOklab(a), toOklab(b)];
  const [L, A, B] = x.map((v, i) => v * p + y[i]! * (1 - p)) as [number, number, number];
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, fromLinear(c))) * 255).toString(16).padStart(2, "0")).join("")}`;
};
const hue = (hex: string): number => {
  const [r, g, b] = [16, 8, 0].map((shift) => ((Number.parseInt(hex.slice(1), 16) >> shift) & 255) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("brand", () => {
  it("has no user-facing legacy product name in src/ (internal identifiers stay lowercase)", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          const code = line.trim();
          if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
          // The product name as users see it ("Jamgym", "JAMGYM") must never appear in code.
          const productName = /jamgym/gi;
          for (const match of code.matchAll(productName)) {
            const at = match.index ?? 0;
            const word = match[0];
            // Allowed: lowercase internal identifiers (storage keys "jamgym:…", "jamgym.…",
            // cookies "jamgym_…", globals "__jamgym…", the reserved username, HKDF salts "jamgym"
            // and HKDF info labels "jamgym … v1").
            const before = code.slice(Math.max(0, at - 2), at);
            const after = code.charAt(at + word.length);
            const quotedWord = before.endsWith('"') && after === '"';
            const hkdfLabel = /^jamgym [a-z ]+ v\d"/.test(code.slice(at));
            // TNT integration contract names (not user-facing): env var and API base path.
            const tntContract = /^JAMGYM_INTEGRATION_SECRET\b/.test(code.slice(at)) || code.slice(Math.max(0, at - 14), at) === "/integrations/";
            const internal =
              tntContract || (word === "jamgym" && (/^[:._-]$/.test(after) || before.endsWith("__") || quotedWord || hkdfLabel));
            if (!internal) offenders.push(`${relative(SRC, file)}:${i + 1}: ${code.slice(0, 120)}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });

  it("exposes every color as a CSS variable that globals.css maps to a Tailwind token", () => {
    const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const vars = brandCssVariables();
    expect(Object.keys(vars)).toHaveLength(Object.keys(brand.colors).length);
    for (const name of Object.keys(vars)) {
      expect(css, name).toContain(`var(${name})`);
    }
  });

  it("keeps text colors at WCAG AA (4.5:1) on every dark surface", () => {
    const { canvas, surface, raised } = brand.colors;
    for (const fg of ["ink", "ink2", "muted", "faint", "accentSoft", "success", "warning", "warningSoft", "danger", "info", "infoSoft", "phaseBase", "phaseLoad", "phasePeak", "phaseDeload", "reward", "rewardSoft", "heart"] as const) {
      for (const bg of [canvas, surface, raised]) {
        expect(contrast(brand.colors[fg], bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(brand.colors.onBrand, brand.colors.brand)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.colors.onBrand, brand.colors.brandStrong)).toBeGreaterThanOrEqual(4.5);
    // Danger and success fills carry dark text.
    expect(contrast(brand.colors.canvas, brand.colors.danger)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(brand.colors.canvas, brand.colors.success)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps accent as the TNT logo red: same hue, saturated, readable for bold labels and icons", () => {
    // Owner decision: red text must read as TNT red (#CC0107), not a lighter salmon. No red of
    // that hue reaches 4.5:1 on every surface, so accent is AA on the canvas and at least 4:1
    // on cards; it is reserved for bold labels, numbers and icons, never body copy.
    const logoHue = hue("#cc0107");
    const distance = Math.abs(hue(brand.colors.accent) - logoHue);
    expect(Math.min(distance, 360 - distance)).toBeLessThanOrEqual(4);
    const channel = (shift: number) => (Number.parseInt(brand.colors.accent.slice(1), 16) >> shift) & 255;
    expect(channel(8)).toBeLessThanOrEqual(40); // no green lift, which is what turns red into salmon
    const { canvas, surface, raised, overlay } = brand.colors;
    expect(contrast(brand.colors.accent, canvas)).toBeGreaterThanOrEqual(4.5);
    for (const bg of [surface, raised, overlay]) {
      expect(contrast(brand.colors.accent, bg), `accent on ${bg}`).toBeGreaterThanOrEqual(3.8);
    }
  });

  it("keeps red text and labels at AA on the derived brand-red plates and active pills", () => {
    const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const mix = (token: string): number => {
      const match = css.match(new RegExp(`--color-${token}: color-mix\\(in oklab, var\\(--brand-brand\\) (\\d+)%, transparent\\)`));
      expect(match, token).not.toBeNull();
      return Number(match![1]) / 100;
    };
    const { brand: red, canvas, surface, raised, overlay } = brand.colors;
    // Icon plates, secondary buttons, empty-state medallions (brand-tint); active segments,
    // filter chips, chip-brand and the bottom-nav pill (brand-tint-strong).
    for (const token of ["brand-tint", "brand-tint-strong"]) {
      for (const base of [canvas, surface, raised, overlay]) {
        const plate = over(red, mix(token), base);
        for (const fg of ["ink", "accentSoft"] as const) {
          expect(contrast(brand.colors[fg], plate), `${fg} on ${token} over ${base}`).toBeGreaterThanOrEqual(4.5);
        }
        // Red icons and bold labels on red plates: UI-component contrast (WCAG 1.4.11).
        expect(contrast(brand.colors.accent, plate), `accent on ${token} over ${base}`).toBeGreaterThanOrEqual(3);
      }
    }
    // The active tab label is bold accent text on the translucent nav bar.
    expect(contrast(brand.colors.accent, overlay)).toBeGreaterThanOrEqual(3.8);
    // Hero eyebrows and stats sit on the hero's red corner glow: check its strongest point.
    const heroGlow = css.match(/--gradient-hero:\s*radial-gradient\([^,]+, color-mix\(in oklab, var\(--brand-brand\) (\d+)%/);
    expect(heroGlow).not.toBeNull();
    const heroPeak = over(red, Number(heroGlow![1]) / 100, raised);
    for (const fg of ["ink", "ink2", "muted", "accentSoft"] as const) {
      expect(contrast(brand.colors[fg], heroPeak), `${fg} on the hero glow`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(brand.colors.accent, heroPeak), "accent on the hero glow").toBeGreaterThanOrEqual(3);
  });

  it("keeps red progress fills at 3:1 against the red-tinted track (WCAG 1.4.11)", () => {
    const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
    const match = css.match(/--color-track-brand: color-mix\(in oklab, var\(--brand-([a-z-]+)\) (\d+)%, var\(--brand-([a-z-]+)\)\)/);
    expect(match, "track-brand mix").not.toBeNull();
    const color = (kebab: string): string => {
      const key = kebab.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) as keyof typeof brand.colors;
      expect(brand.colors[key], kebab).toBeDefined();
      return brand.colors[key];
    };
    const track = mixOklab(color(match![1]!), Number(match![2]) / 100, color(match![3]!));
    // Done pips, the ring arc's end and the bar's leading edge are brandStrong.
    expect(contrast(brand.colors.brandStrong, track), `brandStrong on ${track}`).toBeGreaterThanOrEqual(3);
    // Still reads as a dark red, not a rust brown or a grey.
    const [r, g] = [16, 8].map((shift) => (Number.parseInt(track.slice(1), 16) >> shift) & 255) as [number, number];
    expect(r).toBeGreaterThanOrEqual(g * 2);
  });

  it("keeps danger visibly apart from brand red (pink-magenta, not another red)", () => {
    const distance = Math.abs(hue(brand.colors.danger) - hue(brand.colors.brand));
    expect(Math.min(distance, 360 - distance)).toBeGreaterThanOrEqual(15);
    // Magenta lean: a strong blue channel next to the red one (brand red has almost none).
    const channel = (hex: string, shift: number) => (Number.parseInt(hex.slice(1), 16) >> shift) & 255;
    expect(channel(brand.colors.danger, 0) / channel(brand.colors.danger, 16)).toBeGreaterThanOrEqual(0.5);
  });

  it("gives the coach its branded persona in the static system prompt", () => {
    expect(COACH_SYSTEM_PROMPT).toContain(`"${brand.coachName}"`);
    expect(COACH_SYSTEM_PROMPT).toContain(brand.name);
  });
});
