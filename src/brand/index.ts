/**
 * White-label brand layer: the single place that defines the gym's identity.
 *
 * Every screen reads these values (directly or through the CSS variables that
 * `brandCssVariables()` puts on <html>, which the Tailwind tokens in globals.css map
 * to semantic utilities such as `bg-brand`, `text-accent`, `bg-surface`, `text-ink`).
 * To rebrand for another gym: change this file, drop its logos in public/brand/<gym>/,
 * update `logos` below, and run `node scripts/generate-icons.mjs` (see README).
 *
 * Keep this file free of imports and non-erasable TypeScript: scripts/generate-icons.mjs
 * imports it directly with Node's type stripping.
 */

export const brand = {
  /** Full product name (metadata, manifest, login). */
  name: "TNT Deluxe Gym",
  /** Home-screen label (manifest short_name, iOS title). */
  shortName: "TNT Deluxe",
  tagline: "Detona tu potencial",
  description: "La app de TNT Deluxe Gym: registra tus entrenamientos, sube de nivel y entrena con tu coach con IA.",
  /** Persona of the AI coach (system prompt and chat UI). */
  coachName: "Coach TNT",
  website: "https://tntdeluxe.com",

  logos: {
    /** Main wordmark for dark backgrounds. */
    wordmark: { src: "/brand/tnt/logo-tnt.svg", width: 174, height: 57, alt: "TNT" },
    /** Wordmark in the brand color (for light backgrounds or accents). */
    wordmarkBrand: { src: "/brand/tnt/logo-tnt-red.svg", width: 174, height: 57, alt: "TNT" },
    /** Secondary marks shown under the wordmark ("DELUXE" / "GYM"). */
    secondary: [
      { src: "/brand/tnt/logo-deluxe.svg", width: 108, height: 13, alt: "Deluxe" },
      { src: "/brand/tnt/logo-gym.svg", width: 58, height: 13, alt: "Gym" },
    ],
  },

  /**
   * The only app icon source: scripts/generate-icons.mjs recolors `mark` (a single-color SVG)
   * with `foreground` on `background` and writes src/app/icon.svg and public/icons/*.
   */
  icon: { background: "#e30613", foreground: "#ffffff", mark: "/brand/tnt/logo-tnt.svg" },

  /** Browser chrome / splash screen color (manifest theme_color and background_color). */
  themeColor: "#08090a",

  fonts: {
    /** next/font/google families wired in src/app/fonts.ts. */
    display: "Archivo",
    mono: "Space Mono",
  },

  /**
   * Color palette. Contrast (WCAG 2.x) was checked against canvas/surface/raised:
   * - `brand` is a fill color (buttons, bars, badges) with `onBrand` text (5.9:1).
   *   It is too dark for small text on the dark surfaces (3.1:1), so red text and icons
   *   use `accent` (5.5:1 or better) and chip text uses `accentSoft`.
   * - `faint` (secondary small text) stays at 5:1 or better on every surface; `dim` is only
   *   for placeholders, disabled states and decorative strokes (3:1).
   * - `warningSoft` / `infoSoft` are pale tints for body text inside warning/info callouts.
   * - `phaseBase` / `phasePeak` / `phaseDeload` color the mesocycle phases (bars, chips, text).
   * - `danger` is deliberately pink-magenta (not red) so errors never look like the brand;
   *   error messages also carry an icon or explicit text.
   */
  colors: {
    brand: "#cc0107",
    brandStrong: "#e11209",
    brandDeep: "#8c0105",
    onBrand: "#ffffff",
    accent: "#ff5a4f",
    accentSoft: "#ff8f87",

    canvas: "#08090a",
    surface: "#141414",
    raised: "#1c1c1c",
    line: "#2a2a2a",
    lineStrong: "#3a3a3a",

    ink: "#f5f4f2",
    ink2: "#dcdad4",
    muted: "#a8a49d",
    faint: "#8f8b84",
    dim: "#6b6862",

    success: "#5cc48a",
    warning: "#f5b83d",
    warningSoft: "#fde7b0",
    danger: "#ff5c93",
    info: "#38bdf8",
    infoSoft: "#bae6fd",

    phaseBase: "#38bdf8",
    phasePeak: "#fb923c",
    phaseDeload: "#a78bfa",
  },
} as const;

export type BrandColor = keyof typeof brand.colors;

const kebab = (key: string): string => key.replace(/([a-z])([A-Z0-9])/g, "$1-$2").toLowerCase();

/**
 * CSS custom properties for every brand color (`--brand-<name>`), applied on <html>.
 * globals.css maps them to Tailwind tokens (`--color-<name>`), so utilities like
 * `bg-brand/15` keep working with opacity modifiers.
 */
export function brandCssVariables(): Record<string, string> {
  return Object.fromEntries(Object.entries(brand.colors).map(([key, value]) => [`--brand-${kebab(key)}`, value]));
}

/** Hex colors for SVG charts (Recharts props cannot read CSS variables reliably). */
export const chartColors = {
  line: brand.colors.brandStrong,
  dot: brand.colors.brandStrong,
  bar: brand.colors.brand,
  secondary: brand.colors.info,
  grid: brand.colors.line,
  axis: brand.colors.faint,
  tooltipBg: brand.colors.surface,
  tooltipBorder: brand.colors.lineStrong,
  tooltipLabel: brand.colors.muted,
  tooltipText: brand.colors.ink,
} as const;
