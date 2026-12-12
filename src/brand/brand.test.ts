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
    for (const fg of ["ink", "ink2", "muted", "faint", "accent", "accentSoft", "success", "warning", "warningSoft", "danger", "info", "infoSoft", "phaseBase", "phaseLoad", "phasePeak", "phaseDeload", "reward", "rewardSoft", "heart"] as const) {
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

  it("gives the coach its branded persona in the static system prompt", () => {
    expect(COACH_SYSTEM_PROMPT).toContain(`"${brand.coachName}"`);
    expect(COACH_SYSTEM_PROMPT).toContain(brand.name);
  });
});
