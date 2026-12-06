/**
 * Estimated one-rep max using the Epley formula: e1RM = w × (1 + reps / 30).
 * Returns 0 for bodyweight (w = 0) or invalid input.
 */
export function epley1RM(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  return weightKg * (1 + reps / 30);
}

/** Rounds to one decimal place, avoiding floating point noise in UI and achievement codes. */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
