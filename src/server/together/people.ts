/**
 * People as shown in "Entrenar juntos" views. Client payloads never carry internal user
 * ids: every Together view type uses PublicPerson, never PersonCard.
 */
import { inArray } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { users } from "@/db/schema";
import type { PersonCard } from "../social/friends";
import { customAvatarColumns, personImage } from "../users/avatars";

export type PublicPerson = Omit<PersonCard, "userId">;

export function toPublicPerson(card: PersonCard): PublicPerson {
  return { username: card.username, name: card.name, image: card.image };
}

/** Public cards of `ids` in one query, keyed by user id (server-side only). */
export async function getPublicPeople(db: DbExecutor, ids: string[]): Promise<Map<string, PublicPerson>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db
    .select({ userId: users.id, username: users.username, name: users.name, image: users.image, ...customAvatarColumns })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.userId, toPublicPerson({ userId: r.userId, username: r.username ?? "", name: r.name, image: personImage(r) })]));
}
