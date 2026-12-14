import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_BODY_MAX,
  CAMPAIGN_TITLE_MAX,
  campaignDraftError,
  campaignScheduleError,
  describeCampaignAudience,
  formatCampaignMoment,
  isCampaignTimeAllowed,
  normalizeCampaignDraft,
  parseCampaignAudience,
  sendNowError,
} from "./campaigns";

const now = { date: "2026-12-14", time: "12:00" };

describe("campaign draft", () => {
  it("requires a title and a message within the limits", () => {
    expect(campaignDraftError({ title: "  ", body: "x" })).toBe("Escribe un título.");
    expect(campaignDraftError({ title: "Promo", body: " " })).toBe("Escribe el mensaje.");
    expect(campaignDraftError({ title: "a".repeat(CAMPAIGN_TITLE_MAX + 1), body: "x" })).toMatch(/título puede tener hasta 50/);
    expect(campaignDraftError({ title: "Promo", body: "a".repeat(CAMPAIGN_BODY_MAX + 1) })).toMatch(/mensaje puede tener hasta 140/);
    expect(campaignDraftError({ title: "a".repeat(CAMPAIGN_TITLE_MAX), body: "a".repeat(CAMPAIGN_BODY_MAX) })).toBeNull();
  });

  it("links only inside the app", () => {
    const ok = (url: string | null) => campaignDraftError({ title: "Promo", body: "Hola", url });
    expect(ok(null)).toBeNull();
    expect(ok("")).toBeNull();
    expect(ok("/juntos#retos")).toBeNull();
    expect(ok("/membresia")).toBeNull();
    for (const bad of ["https://example.com", "//example.com", "javascript:alert(1)", "juntos", "/api/push/subscription", `/${"a".repeat(200)}`]) {
      expect(ok(bad)).toMatch(/sección de la app/);
    }
  });

  it("normalizes spaces and defaults the link to Hoy", () => {
    expect(normalizeCampaignDraft({ title: "  ¡Promo\n de   verano! ", body: " Trae a un amigo ", url: " " })).toEqual({
      title: "¡Promo de verano!",
      body: "Trae a un amigo",
      url: "/",
    });
  });
});

describe("campaign audience", () => {
  it("parses only the known shapes", () => {
    expect(parseCampaignAudience({ scope: "all" })).toEqual({ scope: "all", excludeTrainers: false });
    expect(parseCampaignAudience({ scope: "all", excludeTrainers: true })).toEqual({ scope: "all", excludeTrainers: true });
    expect(parseCampaignAudience({ scope: "district", district: "  San   Miguel " })).toEqual({ scope: "district", district: "San Miguel", excludeTrainers: false });
    for (const bad of [null, "all", {}, { scope: "district" }, { scope: "district", district: " " }, { scope: "users", userIds: ["x"] }, { scope: "district", district: "x".repeat(81) }]) {
      expect(parseCampaignAudience(bad)).toBeNull();
    }
  });

  it("describes who gets it", () => {
    expect(describeCampaignAudience({ scope: "all", excludeTrainers: false })).toBe("Todos los socios");
    expect(describeCampaignAudience({ scope: "district", district: "SAN MIGUEL", excludeTrainers: false })).toBe("Socios de San Miguel");
    expect(describeCampaignAudience({ scope: "district", district: "los olivos", excludeTrainers: true })).toBe("Socios de Los Olivos, sin entrenadores");
  });
});

describe("campaign timing", () => {
  it("never sends now during the quiet hours", () => {
    expect(sendNowError("12:00")).toBeNull();
    expect(sendNowError("07:00")).toBeNull();
    expect(sendNowError("20:59")).toBeNull();
    expect(sendNowError("21:00")).toMatch(/De 21:00 a 07:00/);
    expect(sendNowError("06:59")).toMatch(/Prográmala para las 07:00 o más tarde/);
  });

  it("schedules only between 07:00 and 20:30", () => {
    expect(isCampaignTimeAllowed("07:00")).toBe(true);
    expect(isCampaignTimeAllowed("20:30")).toBe(true);
    expect(isCampaignTimeAllowed("20:31")).toBe(false);
    expect(isCampaignTimeAllowed("06:55")).toBe(false);
    expect(isCampaignTimeAllowed("7:00")).toBe(false);
  });

  it("validates the scheduled moment", () => {
    expect(campaignScheduleError({ date: "2026-12-15", time: "10:00" }, now)).toBeNull();
    expect(campaignScheduleError({ date: "2026-12-14", time: "12:05" }, now)).toBeNull();
    expect(campaignScheduleError({ date: "2026-12-14", time: "12:04" }, now)).toMatch(/momento futuro/);
    expect(campaignScheduleError({ date: "2026-12-13", time: "10:00" }, now)).toMatch(/momento futuro/);
    expect(campaignScheduleError({ date: "2026-12-15", time: "22:00" }, now)).toMatch(/entre las 07:00 y las 20:30/);
    expect(campaignScheduleError({ date: "2027-01-13", time: "12:00" }, now)).toBeNull();
    expect(campaignScheduleError({ date: "2027-01-14", time: "12:00" }, now)).toMatch(/30 días/);
    expect(campaignScheduleError({ date: "2026-02-30", time: "10:00" }, now)).toBe("Elige una fecha y una hora.");
    expect(campaignScheduleError({ date: "", time: "" }, now)).toBe("Elige una fecha y una hora.");
  });

  it("formats when it goes out", () => {
    expect(formatCampaignMoment({ date: "2026-12-14", time: "10:00" }, "2026-12-14")).toBe("hoy a las 10:00");
    expect(formatCampaignMoment({ date: "2026-12-15", time: "18:30" }, "2026-12-14")).toBe("mañana a las 18:30");
    expect(formatCampaignMoment({ date: "2026-12-13", time: "09:00" }, "2026-12-14")).toBe("ayer a las 09:00");
    expect(formatCampaignMoment({ date: "2026-12-20", time: "09:00" }, "2026-12-14")).toBe("20 dic a las 09:00");
  });
});
