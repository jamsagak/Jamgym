/** Spanish decimal formatting shared by every screen: "17,5" (never "17.5"), up to 2 decimals. */
export function formatDecimal(n: number): string {
  return n.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

/**
 * Whole numbers for people (XP, level points): rounded, thousands always grouped with a dot,
 * "1.234", "12.345", "1.627.370". Built by hand because es-ES leaves 4-digit numbers ungrouped
 * ("1234") and `useGrouping: "always"` is not supported by every browser we serve.
 */
export function formatInteger(n: number): string {
  const rounded = Math.round(n);
  if (!Number.isFinite(rounded)) return "0";
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return rounded < 0 ? `-${digits}` : digits;
}

/** Rewrites "17.5" inside stored text (achievement titles saved before the fix) as "17,5". */
export function localizeDecimals(text: string): string {
  return text.replace(/(\d)\.(\d)/g, "$1,$2");
}
