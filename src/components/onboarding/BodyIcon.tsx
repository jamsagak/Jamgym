import { brand } from "@/brand";
import type { FocusArea } from "@/domain/types";

const BASE = brand.colors.lineStrong;
const ACCENT = brand.colors.brandStrong;

type Part =
  | "head"
  | "delts"
  | "chest"
  | "abs"
  | "upperArms"
  | "forearms"
  | "hips"
  | "thighs"
  | "calves"
  | "lats"
  | "glutes";

/** Which view and which parts light up per focus area. */
const HIGHLIGHT: Record<FocusArea, { view: "front" | "back"; parts: Part[] }> = {
  full_body: {
    view: "front",
    parts: ["delts", "chest", "abs", "upperArms", "forearms", "hips", "thighs", "calves"],
  },
  chest: { view: "front", parts: ["chest"] },
  back: { view: "back", parts: ["lats"] },
  arms: { view: "front", parts: ["upperArms", "forearms"] },
  shoulders: { view: "front", parts: ["delts"] },
  abs: { view: "front", parts: ["abs"] },
  legs: { view: "front", parts: ["thighs", "calves"] },
  glutes: { view: "back", parts: ["glutes"] },
};

/** Small original front/back silhouette with the focus area highlighted in the accent color. */
export function BodyIcon({ area, className = "h-14 w-9" }: { area: FocusArea; className?: string }) {
  const { view, parts } = HIGHLIGHT[area];
  const fill = (p: Part) => (parts.includes(p) ? ACCENT : BASE);
  return (
    <svg viewBox="0 0 40 64" className={className} aria-hidden focusable="false">
      <circle cx="20" cy="6.5" r="4.8" fill={fill("head")} />
      <rect x="18" y="10.5" width="4" height="3" rx="1" fill={BASE} />
      {/* Shoulders (deltoids) */}
      <circle cx="11.5" cy="16.5" r="3.6" fill={fill("delts")} />
      <circle cx="28.5" cy="16.5" r="3.6" fill={fill("delts")} />
      {view === "front" ? (
        <>
          {/* Chest */}
          <path d="M14 14h5.6v8.2c-2.6 0.4-4.6-0.4-5.6-2z" fill={fill("chest")} />
          <path d="M26 14h-5.6v8.2c2.6 0.4 4.6-0.4 5.6-2z" fill={fill("chest")} />
          {/* Abs */}
          <rect x="15.2" y="23.4" width="9.6" height="10.4" rx="2" fill={fill("abs")} />
          <path d="M15.2 35h9.6l-1 4.5h-7.6z" fill={fill("hips")} />
        </>
      ) : (
        <>
          {/* Back (lats and traps) */}
          <path d="M14 14h12l-1.4 19.5h-9.2z" fill={fill("lats")} />
          {/* Glutes */}
          <ellipse cx="17.3" cy="37.2" rx="3.1" ry="3" fill={fill("glutes")} />
          <ellipse cx="22.7" cy="37.2" rx="3.1" ry="3" fill={fill("glutes")} />
        </>
      )}
      {/* Arms */}
      <rect x="7.2" y="19.5" width="4" height="11" rx="2" fill={fill("upperArms")} />
      <rect x="28.8" y="19.5" width="4" height="11" rx="2" fill={fill("upperArms")} />
      <rect x="6.4" y="31.5" width="3.6" height="10" rx="1.8" fill={fill("forearms")} />
      <rect x="30" y="31.5" width="3.6" height="10" rx="1.8" fill={fill("forearms")} />
      {/* Legs */}
      <rect x="14.6" y="40.8" width="5" height="12" rx="2.4" fill={fill("thighs")} />
      <rect x="20.4" y="40.8" width="5" height="12" rx="2.4" fill={fill("thighs")} />
      <rect x="15.1" y="53.8" width="4" height="9.4" rx="2" fill={fill("calves")} />
      <rect x="20.9" y="53.8" width="4" height="9.4" rx="2" fill={fill("calves")} />
    </svg>
  );
}
