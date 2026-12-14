import Link from "next/link";
import type { ReactNode } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { Avatar } from "./Avatar";

/** The public bits of a person a row needs (no user id: rows may reach the client). */
export interface PersonRowData {
  username: string;
  name: string | null;
  image: string | null;
}

const displayName = (p: PersonRowData) => p.name?.trim() || `@${p.username}`;

/** A tappable person row (avatar, name and a subtitle) for a `.list-group`, linking to the profile. */
export function PersonLinkRow({ person, subtitle }: { person: PersonRowData; subtitle?: ReactNode }) {
  return (
    <ListRow
      href={`/amigos/${person.username}`}
      leading={<Avatar name={person.name} username={person.username} image={person.image} />}
      title={<span className="block truncate">{displayName(person)}</span>}
      subtitle={subtitle}
      chevron
    />
  );
}

/** A person with actions stacked under the name, so it is never squeezed on narrow screens. */
export function PersonActionRow({ person, children }: { person: PersonRowData; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3">
      <Link href={`/amigos/${person.username}`} className="flex min-h-11 min-w-0 items-center gap-3">
        <Avatar name={person.name} username={person.username} image={person.image} />
        <span className="flex min-w-0 flex-col">
          <span className="t-headline truncate text-[15px]">{displayName(person)}</span>
          {person.name?.trim() && <span className="t-meta num truncate">@{person.username}</span>}
        </span>
      </Link>
      {children}
    </li>
  );
}
