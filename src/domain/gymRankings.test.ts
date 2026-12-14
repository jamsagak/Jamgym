import { describe, expect, it } from "vitest";
import {
  branchLabel,
  districtLabel,
  earnsMonthlyWin,
  GYM_RANKING_TOP,
  gymBoardRows,
  isHandleLikeName,
  isRankingWinCode,
  lastFinishedMonth,
  maskedName,
  MASKED_FALLBACK_NAME,
  monthlyWinAchievement,
  MONTHLY_WIN_XP,
  parseRankingScope,
  placeLabel,
  rankingMonth,
  rankingMonthLabel,
  visitDaysLabel,
} from "./gymRankings";

describe("parseRankingScope", () => {
  it("reads amigos, sede and global; anything else (old week/month links too) is amigos", () => {
    expect(parseRankingScope("sede")).toBe("sede");
    expect(parseRankingScope("global")).toBe("global");
    expect(parseRankingScope(["global", "sede"])).toBe("global");
    expect(parseRankingScope("amigos")).toBe("amigos");
    expect(parseRankingScope(undefined)).toBe("amigos");
    expect(parseRankingScope("")).toBe("amigos");
    expect(parseRankingScope("mes")).toBe("amigos");
    expect(parseRankingScope("semana")).toBe("amigos");
    expect(parseRankingScope("SEDE")).toBe("amigos");
    expect(parseRankingScope([])).toBe("amigos");
  });
});

describe("rankingMonth", () => {
  it("is the calendar month containing today", () => {
    expect(rankingMonth("2026-12-13")).toEqual({ start: "2026-12-01", end: "2026-12-31", key: "2026-12" });
    expect(rankingMonth("2026-12-01")).toEqual({ start: "2026-12-01", end: "2026-12-31", key: "2026-12" });
    expect(rankingMonth("2027-02-28")).toEqual({ start: "2027-02-01", end: "2027-02-28", key: "2027-02" });
    expect(rankingMonth("2028-02-29")).toEqual({ start: "2028-02-01", end: "2028-02-29", key: "2028-02" });
    expect(rankingMonth("2026-04-30")).toEqual({ start: "2026-04-01", end: "2026-04-30", key: "2026-04" });
  });
});

describe("lastFinishedMonth", () => {
  it("is the month before the current one, from any day of it", () => {
    const november = { start: "2026-11-01", end: "2026-11-30", key: "2026-11" };
    expect(lastFinishedMonth("2026-12-01")).toEqual(november);
    expect(lastFinishedMonth("2026-12-31")).toEqual(november);
  });

  it("December is the finished month in January (crosses the year)", () => {
    expect(lastFinishedMonth("2027-01-01")).toEqual({ start: "2026-12-01", end: "2026-12-31", key: "2026-12" });
    expect(lastFinishedMonth("2027-01-31").key).toBe("2026-12");
    expect(lastFinishedMonth("2028-03-01")).toEqual({ start: "2028-02-01", end: "2028-02-29", key: "2028-02" });
  });
});

describe("rankingMonthLabel", () => {
  it("is the capitalized month and the year", () => {
    expect(rankingMonthLabel("2026-12")).toBe("Diciembre 2026");
    expect(rankingMonthLabel("2027-01")).toBe("Enero 2027");
    expect(rankingMonthLabel("2027-09")).toBe("Septiembre 2027");
  });
});

describe("branchLabel", () => {
  it("names a branch by its district, never the brand; the branch name only without a district", () => {
    expect(branchLabel({ district: "San Miguel", name: "Gimnasio Ejemplo Deluxe" })).toBe("San Miguel");
    expect(branchLabel({ district: "  Los Olivos ", name: "Sede Norte" })).toBe("Los Olivos");
    expect(branchLabel({ district: null, name: "Sede Norte" })).toBe("Sede Norte");
    expect(branchLabel({ district: " ", name: "Sede Norte" })).toBe("Sede Norte");
    expect(branchLabel({ district: null, name: null })).toBeNull();
    expect(branchLabel(null)).toBeNull();
  });

  it("one spelling per district, whatever casing each branch stored", () => {
    expect(branchLabel({ district: "SAN MIGUEL", name: "Sede Anexo" })).toBe("San Miguel");
    expect(branchLabel({ district: "san miguel", name: null })).toBe("San Miguel");
    // The branch name is shown as TNT gives it.
    expect(branchLabel({ district: null, name: "SEDE NORTE" })).toBe("SEDE NORTE");
  });
});

describe("districtLabel", () => {
  it("Spanish title case with lowercase particles", () => {
    expect(districtLabel("SAN JUAN DE LURIGANCHO")).toBe("San Juan de Lurigancho");
    expect(districtLabel("san juan de lurigancho")).toBe("San Juan de Lurigancho");
    expect(districtLabel("  los   OLIVOS ")).toBe("Los Olivos");
    expect(districtLabel("VILLA MARÍA DEL TRIUNFO")).toBe("Villa María del Triunfo");
    expect(districtLabel("SANTIAGO DE SURCO")).toBe("Santiago de Surco");
    expect(districtLabel("CARMEN DE LA LEGUA Y REYNOSO")).toBe("Carmen de la Legua y Reynoso");
    expect(districtLabel("ÁNCASH")).toBe("Áncash");
  });

  it("a particle that starts the name is capitalized; hyphenated words each", () => {
    expect(districtLabel("LA VICTORIA")).toBe("La Victoria");
    expect(districtLabel("LOS OLIVOS")).toBe("Los Olivos");
    expect(districtLabel("el agustino")).toBe("El Agustino");
    expect(districtLabel("san martín-de porres")).toBe("San Martín-De Porres");
  });

  it("blank or missing → null", () => {
    expect(districtLabel("   ")).toBeNull();
    expect(districtLabel(null)).toBeNull();
    expect(districtLabel(undefined)).toBeNull();
  });
});

describe("maskedName", () => {
  it("first name and the initial of the next word", () => {
    expect(maskedName("Javier Martínez")).toBe("Javier M.");
    expect(maskedName("Javier Martínez López")).toBe("Javier M.");
    expect(maskedName("  lucía   ávila ")).toBe("lucía Á.");
    expect(maskedName("Ana")).toBe("Ana");
  });

  it("skips symbols in the second word and falls back without a name", () => {
    expect(maskedName("Ana (prueba)")).toBe("Ana P.");
    expect(maskedName(null)).toBe(MASKED_FALLBACK_NAME);
    expect(maskedName("   ")).toBe(MASKED_FALLBACK_NAME);
  });

  it("a name that is really a handle never shows, not even masked", () => {
    // Email-code sign-in saved the email local part as the name (flagged by SQL).
    expect(maskedName("analucramire", true)).toBe(MASKED_FALLBACK_NAME);
    expect(maskedName("Ana Ramírez", true)).toBe(MASKED_FALLBACK_NAME);
    // Digits or an "@" anywhere: a handle, not a name.
    expect(maskedName("analucramire3140")).toBe(MASKED_FALLBACK_NAME);
    expect(maskedName("Ana 123")).toBe(MASKED_FALLBACK_NAME);
    expect(maskedName("ana@correo.test")).toBe(MASKED_FALLBACK_NAME);
    expect(maskedName("Ana Ramírez", false)).toBe("Ana R.");
  });
});

describe("isHandleLikeName", () => {
  it("the email local part, digits or an @", () => {
    expect(isHandleLikeName("Ana", true)).toBe(true);
    expect(isHandleLikeName("juan.perez92")).toBe(true);
    expect(isHandleLikeName("juan@x")).toBe(true);
    expect(isHandleLikeName("Juan Pérez")).toBe(false);
  });
});

describe("labels", () => {
  it("place and visit days", () => {
    expect(placeLabel(37, 210)).toBe("Puesto 37 de 210");
    expect(visitDaysLabel(1)).toBe("1 visita");
    expect(visitDaysLabel(0)).toBe("0 visitas");
    expect(visitDaysLabel(12)).toBe("12 visitas");
  });
});

describe("gymBoardRows", () => {
  const row = (rank: number, self = false) => ({ rank, self });
  const top = (n: number, selfAt?: number) => Array.from({ length: n }, (_, i) => row(i + 1, i + 1 === selfAt));

  it("top three on the podium, the rest of the top in the list", () => {
    const { podium, rest, viewerOutside } = gymBoardRows(top(GYM_RANKING_TOP, 5), row(5, true));
    expect(podium.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(rest.map((r) => r.rank)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(viewerOutside).toBeNull();
  });

  it("the viewer outside the top shows apart, after the tenth", () => {
    const me = row(37, true);
    const { podium, rest, viewerOutside } = gymBoardRows(top(GYM_RANKING_TOP), me);
    expect(podium).toHaveLength(3);
    expect(rest).toHaveLength(7);
    expect(viewerOutside).toBe(me);
  });

  it("never lists more than the top, keeps ties as read, and works with few people or no viewer", () => {
    expect(gymBoardRows(top(14), null).rest).toHaveLength(7);
    const tied = [row(1), row(1), row(1), row(1, true)];
    expect(gymBoardRows(tied, tied[3]!)).toEqual({ podium: tied.slice(0, 3), rest: [tied[3]], viewerOutside: null });
    expect(gymBoardRows(top(2, 2), row(2, true))).toEqual({ podium: [row(1), row(2, true)], rest: [], viewerOutside: null });
    expect(gymBoardRows([], null)).toEqual({ podium: [], rest: [], viewerOutside: null });
  });
});

describe("monthly wins", () => {
  it("rank 1 (ties too) with a score of at least 1 and enough people", () => {
    expect(earnsMonthlyWin("amigos", { rank: 1, score: 3, participants: 2 })).toBe(true);
    expect(earnsMonthlyWin("sede", { rank: 1, score: 1, participants: 3 })).toBe(true);
    expect(earnsMonthlyWin("global", { rank: 1, score: 9, participants: 500 })).toBe(true);
  });

  it("nothing below #1, at zero, with too few people or without a place", () => {
    expect(earnsMonthlyWin("amigos", { rank: 2, score: 3, participants: 5 })).toBe(false);
    expect(earnsMonthlyWin("amigos", { rank: 1, score: 0, participants: 5 })).toBe(false);
    expect(earnsMonthlyWin("amigos", { rank: 1, score: 3, participants: 1 })).toBe(false);
    expect(earnsMonthlyWin("sede", { rank: 1, score: 3, participants: 2 })).toBe(false);
    expect(earnsMonthlyWin("global", { rank: 1, score: 3, participants: 2 })).toBe(false);
    expect(earnsMonthlyWin("global", null)).toBe(false);
  });

  it("idempotent codes per ranking and month, Spanish titles, modest XP", () => {
    expect(monthlyWinAchievement("amigos", "2026-11")).toEqual({
      code: "ranking_month_friends_1:2026-11",
      title: "Puesto 1 entre amigos · Noviembre 2026",
      description: expect.stringContaining("noviembre 2026"),
      xp: MONTHLY_WIN_XP.amigos,
      exerciseId: null,
    });
    expect(monthlyWinAchievement("sede", "2026-12", "San Miguel")).toMatchObject({
      code: "ranking_month_branch_1:2026-12",
      title: "Puesto 1 en San Miguel · Diciembre 2026",
    });
    expect(monthlyWinAchievement("sede", "2026-12").title).toBe("Puesto 1 en tu sede · Diciembre 2026");
    expect(monthlyWinAchievement("global", "2026-12")).toMatchObject({
      code: "ranking_month_global_1:2026-12",
      title: "Puesto 1 de todas las sedes · Diciembre 2026",
    });
    for (const xp of Object.values(MONTHLY_WIN_XP)) expect(xp).toBeLessThanOrEqual(100);
  });

  it("ranking win codes: the monthly ones and the earlier weekly one", () => {
    expect(isRankingWinCode("ranking_month_friends_1:2026-11")).toBe(true);
    expect(isRankingWinCode("ranking_month_global_1:2026-11")).toBe(true);
    expect(isRankingWinCode("ranking_week_1:2026-W50")).toBe(true);
    expect(isRankingWinCode("streak:3")).toBe(false);
  });
});
