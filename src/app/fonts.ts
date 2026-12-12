import { Archivo, Space_Mono } from "next/font/google";

/**
 * Brand fonts (self-hosted at build time by next/font). Archivo is variable: the width
 * axis gives headings their semi-condensed look while body text stays at normal width.
 * Space Mono is for numbers (weights, reps, XP, timers, stats) via `font-mono` / `.num`.
 */
export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
  variable: "--font-archivo",
});

export const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--font-space-mono",
});
