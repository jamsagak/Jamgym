import { SectionHeader } from "@/components/ui/SectionHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { RANKING_SCOPES, rankingMonthLabel, type RankingScope } from "@/domain/gymRankings";
import type { GymRanking as GymRankingData, GymRankingAccess } from "@/server/together/gymRankings";
import type { FriendsRanking as FriendsRankingData } from "@/server/together/ranking";
import { FriendsRanking } from "./FriendsRanking";
import { GymRanking } from "./GymRanking";
import { rankingScopeHref } from "./juntosTabs";

/** The subtitle under the month: what the selected ranking counts. */
function subtitle(scope: RankingScope, branch: string | null): string {
  if (scope === "sede") return `Días que fueron al gym este mes los socios de ${branch ?? "tu sede"}.`;
  if (scope === "global") return "Días que fueron al gym este mes los socios de todas las sedes.";
  return "Días que fuiste al gym este mes. Sin membresía TNT vinculada, cuentan tus días de entrenamiento.";
}

/**
 * "Tabla de posiciones": the monthly rankings (Amigos / Tu sede / Global) behind a segmented
 * control of links (?ranking=, server-rendered, keeping ?tab). "Tu sede" is labelled with the
 * viewer's branch district. With the TNT integration off only the friends ranking exists.
 */
export function RankingSection({
  scope,
  tab,
  access,
  friends,
  gym,
}: {
  scope: RankingScope;
  tab?: string | string[];
  access: GymRankingAccess;
  friends: FriendsRankingData;
  /** The selected sede or global ranking (null on "amigos"). */
  gym: GymRankingData | null;
}) {
  const branch = access.tnt === "linked" ? (access.branch?.label ?? null) : null;
  const monthLabel = rankingMonthLabel(gym?.state === "ok" ? gym.month.key : friends.month.key);
  const items = RANKING_SCOPES.map((s) => ({
    key: s.id,
    label: s.id === "sede" ? (branch ?? s.label) : s.label,
    href: rankingScopeHref(s.id, tab),
  }));

  return (
    <section id="ranking" className="scroll-mt-4">
      <SectionHeader title="Tabla de posiciones" />
      {access.tnt !== "disabled" && (
        <div className="mb-3">
          <SegmentedControl label="Ranking de la tabla de posiciones" active={scope} items={items} />
        </div>
      )}
      <div className="card flex flex-col gap-4 p-3">
        <div className="flex flex-col gap-1 px-1">
          <p className="t-eyebrow">{monthLabel}</p>
          <p className="t-meta">{subtitle(scope, branch)}</p>
        </div>
        {scope !== "amigos" && gym ? (
          <GymRanking
            ranking={gym}
            listed={access.tnt === "linked" && access.listed}
            membershipCurrent={access.tnt !== "linked" || access.membershipCurrent}
            trainer={access.tnt === "linked" && access.trainer}
            monthLabel={monthLabel}
          />
        ) : (
          <FriendsRanking ranking={friends} monthLabel={monthLabel} />
        )}
      </div>
    </section>
  );
}
