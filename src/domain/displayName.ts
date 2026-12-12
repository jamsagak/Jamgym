/**
 * Short form of a person's name for compact UI (the account chip in the top bar): the
 * first word plus the initial of the last word, without a period ("Javier M"). The rest
 * of the user's casing is kept; only the first letter and the initial are capitalised.
 * Empty or blank names give null so callers can fall back to the username.
 */
export function shortDisplayName(name: string | null | undefined): string | null {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const firstWord = words[0]!;
  const first = firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
  if (words.length === 1) return first;
  const initial = Array.from(words[words.length - 1]!)[0]!.toUpperCase();
  return `${first} ${initial}`;
}
