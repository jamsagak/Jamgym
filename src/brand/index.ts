/**
 * White-label brand layer: the single place that defines the gym's identity.
 *
 * Every screen reads these values (directly or through the CSS variables that
 * `brandCssVariables()` puts on <html>, which the Tailwind tokens in globals.css map
 * to semantic utilities such as `bg-brand`, `text-accent`, `bg-surface`, `text-ink`).
 * To rebrand for another gym: change this file, drop its logos in public/brand/<gym>/,
 * update `logos` and `qr.logo` below, and run `node scripts/generate-icons.mjs` (see README).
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

  /**
   * Branded access QR (src/components/tnt/brandedQr.ts): rounded data modules in
   * `moduleColor`, finder patterns framed in `finderColor`, and the logo in a cleared
   * zone in the middle. Keep `moduleColor` and `finderColor` dark: door readers need
   * strong contrast against the white `background`. Many door/access readers image mostly
   * in red (red LED or red-filtered mono sensors), so the RED channel of both colours must
   * stay at or below ~0x7a (122); a lighter red reads as "light" there and the finder is lost.
   * The brandedQr tests decode with the red channel only to guard this.
   * The logo is an inline copy of `logos.wordmarkBrand` (its viewBox size and path data),
   * because the QR is shown as a data-URL image, which cannot load other files.
   */
  qr: {
    background: "#ffffff",
    moduleColor: "#190305",
    finderColor: "#7a060a",
    logo: {
      source: "/brand/tnt/logo-tnt-red.svg",
      width: 173.967,
      height: 56.7973,
      color: "#cc0107",
      paths: [
        "M109.669 0C104.613 0 100.52 4.05498 100.52 9.05209V34.9412C100.52 36.5885 98.4601 37.3598 97.3576 36.1257L68.7705 4.03845C66.482 1.47103 63.1857 0 59.7278 0H1.80763C0.437856 0 -0.43078 1.44899 0.220697 2.63904L6.60183 14.3192C6.91922 14.8976 7.52615 15.2558 8.18876 15.2558H21.4466C22.4433 15.2558 23.2507 16.0546 23.2507 17.0408V55.0067C23.2507 55.9929 24.0581 56.7918 25.0548 56.7918H38.7024C39.6991 56.7918 40.5065 55.9929 40.5065 55.0067V17.0408C40.5065 16.0546 41.3139 15.2558 42.3106 15.2558H58.7757C59.3548 15.2558 59.9004 15.5312 60.2401 15.994C60.2735 16.0381 60.3125 16.0877 60.3515 16.1318L92.6024 52.2189C95.2027 55.1334 98.9445 56.7973 102.876 56.7973H113.784C114.78 56.7973 115.588 55.9984 115.588 55.0122V17.0408C115.588 16.0546 116.395 15.2558 117.392 15.2558H130.7C131.697 15.2558 132.504 16.0546 132.504 17.0408V55.0067C132.504 55.9929 133.311 56.7918 134.308 56.7918H147.738C148.735 56.7918 149.543 55.9929 149.543 55.0067V17.0408C149.543 16.0546 150.35 15.2558 151.347 15.2558H163.669C164.248 15.2558 164.799 14.9803 165.133 14.512L173.625 2.83188C174.482 1.64734 173.631 0 172.161 0H109.647L109.669 0Z",
        "M61.3476 56.7972H70.8247C71.8214 56.7972 72.6287 55.9983 72.6287 55.0066V33.74C72.6287 33.3268 72.484 32.9246 72.2167 32.605L60.7184 18.7377C60.2228 18.1371 59.2373 18.4897 59.2484 19.2666L59.5435 55.0231C59.5491 56.0038 60.3565 56.7972 61.3476 56.7972Z",
      ],
    },
  },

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
   *   use `accent`: the logo's own red hue (#CC0107, 358 deg) at full brightness, never a
   *   lighter salmon/coral (owner decision: red text must read as TNT red). It reaches
   *   4.5:1 on canvas and 4:1 on cards, so it is kept for bold labels, numbers and icons,
   *   never body copy. `accentSoft` is the near-white text on red plates and chips.
   * - `faint` (secondary small text) stays at 5:1 or better on every surface; `dim` is only
   *   for placeholders, disabled states and decorative strokes (3:1).
   * - `warningSoft` / `infoSoft` are pale tints for body text inside warning/info callouts.
   * - `phaseBase` / `phaseLoad` / `phasePeak` / `phaseDeload` color the mesocycle phases (bars,
   *   chips, text): a warm/neutral ramp (bone, sand, ember, steel) that stays on-brand and
   *   keeps brand red for the primary action.
   * - `overlay` / `track` are opaque elevation steps (nav, sheets; progress tracks).
   * - `reward` / `rewardSoft` / `rewardDeep` are the brass achievement colors; `heart` is for
   *   heart-rate and sleep accents; `qrPlate` is only the access QR's white plate.
   * - `danger` is deliberately pink-magenta (not red) so errors never look like the brand;
   *   error messages also carry an icon or explicit text.
   */
  colors: {
    brand: "#cc0107",
    brandStrong: "#e11209",
    brandDeep: "#8c0105",
    onBrand: "#ffffff",
    accent: "#f5101c",
    accentSoft: "#fdf0ef",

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

    phaseBase: "#d9d3c7",
    phaseLoad: "#f0a35e",
    phasePeak: "#ff7a45",
    phaseDeload: "#8aa0b4",

    // Elevation (opaque): bottom nav, sheets, popovers, install bar (above raised).
    overlay: "#1f1f1f",
    // Progress and ring tracks; visible on surface and raised.
    track: "#262626",
    // Reward (achievements, XP pills, streak flame): restrained brass, not yellow.
    reward: "#d9b26a",
    rewardSoft: "#f1dcae",
    rewardDeep: "#2a2110",
    // Heart-rate and sleep accents.
    heart: "#ff7a8a",
    // Access QR background plate ONLY (scanner contrast: must stay pure white).
    qrPlate: "#ffffff",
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
  /** Gradient fill under a line (fades to transparent). */
  area: brand.colors.brandStrong,
  /** Recommended range band (drawn at a very low opacity). */
  band: brand.colors.ink,
  /** Ring around highlighted points, so they read on top of the line. */
  pointRing: brand.colors.canvas,
} as const;
