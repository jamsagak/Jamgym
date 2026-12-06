import { describe, expect, it } from "vitest";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import { COACH_SYSTEM_PROMPT } from "./systemPrompt";
import { createCoachTools } from "./tools";

describe("coach tools", () => {
  it("expose the onboarding fields in update_athlete_profile (schemas convert to JSON Schema)", () => {
    const tools = createCoachTools({ unlocked: [] });
    const update = tools.find((t) => t.name === "update_athlete_profile");
    const schema = update && "input_schema" in update ? (update.input_schema as { properties?: object }) : {};
    const props = Object.keys(schema.properties ?? {});
    expect(props).toEqual(
      expect.arrayContaining(["birthYear", "sex", "heightCm", "bodyFatPct", "activityLevel", "trainingDays", "sessionMinutes", "equipmentAccess", "injuries", "equipment", "motivations", "focusAreas", "targetWeightKg"]),
    );
  });

  it("the static system prompt covers routine design from the guidelines", () => {
    expect(COACH_SYSTEM_PROMPT).toContain("Designing routines");
    expect(COACH_SYSTEM_PROMPT).toContain("trainingDays");
    expect(COACH_SYSTEM_PROMPT).toContain("focusAreas");
    expect(COACH_SYSTEM_PROMPT).toContain("motivations");
    expect(COACH_SYSTEM_PROMPT).toContain("weightGoal");
    expect(COACH_SYSTEM_PROMPT).toContain("weightRecommendation");
    expect(COACH_SYSTEM_PROMPT).not.toMatch(/\$\{/);
  });

  it("expose guide tools whose image paths are restricted to dataset paths", () => {
    const tools = createCoachTools({ unlocked: [] });
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["find_exercise_guide", "get_exercise_guide", "update_exercise_guide"]));

    for (const name of ["create_exercise", "update_exercise_guide"]) {
      const tool = tools.find((t) => t.name === name);
      const schema = (tool && "input_schema" in tool ? tool.input_schema : {}) as {
        properties?: Record<string, unknown>;
      };
      const props = schema.properties ?? {};
      expect(Object.keys(props)).toEqual(expect.arrayContaining(["guideRef", "guideImages", "instructions", "tips", "commonMistakes"]));
      // The image path pattern may live in $defs; it must be present in the schema sent to Claude.
      expect(JSON.stringify(schema)).toContain(JSON.stringify(GUIDE_IMAGE_PATH_RE.source).slice(1, -1));
    }
  });

  it("expose the mesocycle restart tool last (stable order for prompt caching) and explain the phases", () => {
    const names = createCoachTools({ unlocked: [] }).map((t) => t.name);
    expect(names.at(-1)).toBe("restart_mesocycle");
    expect(COACH_SYSTEM_PROMPT).toContain("Periodization");
    expect(COACH_SYSTEM_PROMPT).toContain("Descarga");
    expect(COACH_SYSTEM_PROMPT).toContain("Never push a beginner to failure");
  });

  it("the system prompt covers Markdown formatting and exercise guides", () => {
    expect(COACH_SYSTEM_PROMPT).toContain("Markdown");
    expect(COACH_SYSTEM_PROMPT).toContain("find_exercise_guide");
    expect(COACH_SYSTEM_PROMPT).toContain("get_exercise_guide");
  });
});
