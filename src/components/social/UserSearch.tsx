"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { searchUsersAction, type PublicSearchResult } from "@/app/amigos/actions";
import { SEARCH_PREFIX_MIN, USERNAME_MIN } from "@/domain/username";
import { Avatar, PersonName } from "./Avatar";
import { FriendActions } from "./FriendActions";
import { FormError } from "@/components/ui/FormError";

const RELATION_LABELS: Partial<Record<PublicSearchResult["relation"], string>> = {
  friends: "Amigos",
  request_sent: "Solicitud enviada",
  request_received: "Te ha enviado una solicitud",
};

/** "Buscar": username search (exact from 3 characters, prefix from 5). Never by email. */
export function UserSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicSearchResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const normalized = query.trim().replace(/^@+/, "").toLowerCase();

  useEffect(() => {
    if (normalized.length < USERNAME_MIN) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await searchUsersAction(normalized);
      if (cancelled) return;
      if (result.ok) {
        setResults(result.data);
        setError(null);
      } else setError(result.error);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [normalized, version]);

  return (
    <div className="flex flex-col gap-3">
      <label className="relative block">
        <span className="sr-only">Buscar por nombre de usuario</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          type="search"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="@usuario"
          className="input pl-9"
        />
      </label>
      <p className="text-xs text-faint">
        Escribe el usuario completo, o al menos {SEARCH_PREFIX_MIN} letras del principio. También puedes compartir tu enlace personal.
      </p>
      {error && <FormError>{error}</FormError>}
      {results && results.length === 0 && <p className="card text-sm text-muted">No hay nadie con ese usuario.</p>}
      {results && results.length > 0 && (
        <ul className="card flex flex-col divide-y divide-line p-0">
          {results.map((r) => (
            // Actions go under the name: on a 375px screen a side-by-side button leaves the name a few letters.
            <li key={r.username} className="flex flex-col gap-2 px-4 py-3">
              <Link href={`/amigos/${r.username}`} className="flex min-w-0 items-center gap-3">
                <Avatar name={r.name} username={r.username} image={r.image} />
                <span className="flex min-w-0 flex-col">
                  <PersonName name={r.name} username={r.username} />
                  {RELATION_LABELS[r.relation] && <span className="text-xs text-accent">{RELATION_LABELS[r.relation]}</span>}
                </span>
              </Link>
              {r.relation === "none" && (
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation="none"
                  requestId={null}
                  compact
                  onChanged={() => setVersion((v) => v + 1)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

