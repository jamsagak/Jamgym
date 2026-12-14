/** How many friends the Juntos "Amigos" tab shows before "Ver todos (N)". */
export const FRIENDS_PREVIEW = 10;
/** How many received requests the Juntos "Amigos" tab shows before "Ver todas (N)". */
export const REQUESTS_PREVIEW = 3;

/**
 * The friends shown in the Juntos preview: first those with something today (`withToday`,
 * already in their order: session partners, then who trained, then the rest), then the
 * others by username (`byUsername`, the start of the alphabetical friends list), without
 * repeats, at most `max`.
 *
 * Only facts the viewer may already see decide the order (the same status lines shown under
 * each row), so a friend who does not share their workouts is never moved up or down by
 * activity they keep private. `byUsername` must hold at least `max` people who are not in
 * `withToday` when the user has that many friends: reading `2 * max` alphabetical rows is
 * always enough, because at most `max` of them can repeat a `withToday` person.
 */
export function friendsPreview<T extends { username: string }>(withToday: readonly T[], byUsername: readonly T[], max = FRIENDS_PREVIEW): T[] {
  const shown: T[] = [];
  const seen = new Set<string>();
  for (const person of [...withToday, ...byUsername]) {
    if (shown.length >= max) break;
    if (seen.has(person.username)) continue;
    seen.add(person.username);
    shown.push(person);
  }
  return shown;
}

/** Label of a "see all" link: the total in parentheses once the preview hides someone. */
export function seeAllLabel(label: string, total: number, shown: number): string {
  return total > shown ? `${label} (${total})` : label;
}
