import { describe, expect, it } from "vitest";
import { COACH_SYSTEM_PROMPT } from "./systemPrompt";
import { createCoachTools } from "./tools";

describe("coach tools", () => {
  it("expose the onboarding fields in update_athlete_profile (schemas convert to JSON Schema)", () => {
    const tools = createCoachTools({ unlocked: [] });
    const update = tools.find((t) => t.name === "update_athlete_profile");
    const schema = update && "input_schema" in update ? (update.input_schema as { properties?: object }) : {};
    const props = Object.keys(schema.properties ?? {});
    expect(props).toEqual(
      expect.arrayContaining(["birthYear", "sex", "heightCm", "bodyFatPct", "activityLevel", "trainingDays", "sessionMinutes", "equipmentAccess", "injuries"]),
    );
  });

  it("the static system prompt covers routine design from the guidelines", () => {
    expect(COACH_SYSTEM_PROMPT).toContain("Designing routines");
    expect(COACH_SYSTEM_PROMPT).toContain("trainingDays");
    expect(COACH_SYSTEM_PROMPT).not.toMatch(/\$\{/);
  });
});
