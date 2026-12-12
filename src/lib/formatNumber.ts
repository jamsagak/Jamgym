/** Spanish decimal formatting shared by every screen: "17,5" (never "17.5"), up to 2 decimals. */
export function formatDecimal(n: number): string {
  return n.toLocaleString("es-ES", { maximumFractionDigits: 2 });
}

/** Rewrites "17.5" inside stored text (achievement titles saved before the fix) as "17,5". */
export function localizeDecimals(text: string): string {
  return text.replace(/(\d)\.(\d)/g, "$1,$2");
}
