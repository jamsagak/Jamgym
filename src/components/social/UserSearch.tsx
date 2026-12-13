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
  request_received: "Te envió una solicitud",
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
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-dim" strokeWidth={1.75} aria-hidden="true" />
        <input
          type="search"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="@usuario"
          className="input pl-11"
        />
      </label>
      <p className="t-meta">
        Escribe el usuario completo, o al menos {SEARCH_PREFIX_MIN} letras del principio. También puedes compartir tu enlace personal.
      </p>
      {error && <FormError>{error}</FormError>}
      {results && results.length === 0 && <p className="card-quiet t-meta">No hay nadie con ese usuario.</p>}
      {results && results.length > 0 && (
        <ul className="list-group">
          {results.map((r) => (
            // Actions go under the name: on a 375px screen a side-by-side button leaves the name a few letters.
            <li key={r.username} className="flex flex-col gap-3 px-4 py-3">
              <Link href={`/amigos/${r.username}`} className="flex min-h-11 min-w-0 items-center gap-3">
                <Avatar name={r.name} username={r.username} image={r.image} />
                <PersonName name={r.name} username={r.username} className="flex-1" />
                {RELATION_LABELS[r.relation] && <span className="chip shrink-0">{RELATION_LABELS[r.relation]}</span>}
              </Link>
              {(r.relation === "none" || r.relation === "request_received") && (
                <FriendActions
                  username={r.username}
                  displayName={r.name || `@${r.username}`}
                  relation={r.relation}
                  requestId={r.requestId}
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

