import { Link2, MapPin, Trophy } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";
import { gymBoardRows, placeLabel, TRAINER_RANKING_NOTE, visitDaysLabel, type GymRankingScope } from "@/domain/gymRankings";
import type { GymRanking as GymRankingData, GymRankingEntry } from "@/server/together/gymRankings";
import { shortPersonLabel } from "./format";
import { RankingList, RankingPodium, ViewerOutsideRow, type BoardRow } from "./RankingBoard";

function toRow(e: GymRankingEntry, scope: GymRankingScope, index: number): BoardRow {
  const linked = e.friend && e.username ? e.username : null;
  return {
    // Masked people carry no identity, so their key is their position in the list.
    key: e.self ? "self" : linked ? `friend:${linked}` : `row:${index}`,
    rank: e.rank,
    count: e.count,
    countLabel: visitDaysLabel(e.count),
    self: e.self,
    label: e.self ? "Tú" : e.name,
    shortLabel: e.self ? "Tú" : linked ? shortPersonLabel({ name: e.name, username: linked }) : e.name,
    href: linked ? `/amigos/${linked}` : null,
    avatar: { name: e.name, seed: e.username ?? e.name, image: e.image },
    detail: scope === "global" ? e.district : null,
  };
}

/**
 * "Tu sede" / "Global" ranking: the top three on a podium, the list down to the tenth, and the
 * viewer's own row below it when they are further down ("Puesto 37 de 210"). Without a TNT
 * link it explains how to join instead; a viewer left out is told why (the trainer role, a
 * membership that is not current, or their privacy). Display only (server component).
 */
export function GymRanking({
  ranking,
  listed,
  membershipCurrent,
  trainer,
  monthLabel,
}: {
  ranking: GymRankingData;
  listed: boolean;
  membershipCurrent: boolean;
  /** The viewer is a trainer: they never take part in rankings. */
  trainer: boolean;
  monthLabel: string;
}) {
  if (ranking.state === "unlinked" || ranking.state === "disabled") {
    return (
      <EmptyState
        icon={Link2}
        title="Vincula tu membresía TNT"
        body="Con tu membresía vinculada compites por días de gym con los socios de tu sede y de todas las sedes."
        action={
          ranking.state === "unlinked" ? (
            <Link href="/vincular" className="btn-secondary btn-sm">
              <Link2 className="size-4" strokeWidth={1.75} aria-hidden="true" /> Vincular membresía
            </Link>
          ) : undefined
        }
        compact
      />
    );
  }
  if (ranking.state === "no_branch") {
    return (
      <EmptyState
        icon={MapPin}
        title="Aún no tenemos tu sede"
        body="Todavía no sabemos cuál es tu sede principal. Abre tu membresía para actualizar tus datos."
        action={
          <Link href="/membresia" className="btn-secondary btn-sm">
            Ver mi membresía
          </Link>
        }
        compact
      />
    );
  }

  const top = ranking.top.map((e, i) => toRow(e, ranking.scope, i));
  const viewer = ranking.viewer ? toRow(ranking.viewer, ranking.scope, -1) : null;
  const { podium, rest, viewerOutside } = gymBoardRows(top, viewer);
  const where = ranking.scope === "sede" ? `de ${ranking.branch ?? "tu sede"}` : "global";

  return (
    <>
      {ranking.viewer ? (
        <p className="t-meta px-1">
          Tú: <span className="font-semibold text-ink">{placeLabel(ranking.viewer.rank, ranking.total)}</span>
        </p>
      ) : trainer ? (
        <p className="t-meta px-1">{TRAINER_RANKING_NOTE}</p>
      ) : !membershipCurrent ? (
        <p className="t-meta px-1">
          Tu membresía no está vigente: cuando la renueves vuelves a aparecer en el ranking.{" "}
          <Link href="/membresia" className="font-semibold text-ink-2 underline">
            Ver mi membresía
          </Link>
        </p>
      ) : (
        !listed && (
          <p className="t-meta px-1">
            No apareces en este ranking (privacidad).{" "}
            <Link href="/perfil" className="font-semibold text-ink-2 underline">
              Cambiar en Perfil
            </Link>
          </p>
        )
      )}

      {top.length === 0 ? (
        <EmptyState icon={Trophy} title="Aún sin socios en esta tabla" body="Aparecen cuando los socios vinculan su membresía TNT." compact />
      ) : (
        <>
          <RankingPodium rows={podium} max={top[0]!.count} label={`Podio ${where}: ${monthLabel}`} />
          {rest.length > 0 && <RankingList rows={rest} label={`Resto del top ${where}`} />}
          {viewerOutside && <ViewerOutsideRow row={viewerOutside} />}
        </>
      )}

      <p className="t-meta px-1">
        Si no son tus amigos, ves su primer nombre y una inicial. Las visitas de cada socio se actualizan cuando abre la app.
      </p>
    </>
  );
}
