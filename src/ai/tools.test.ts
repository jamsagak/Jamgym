import { describe, expect, it } from "vitest";
import { GUIDE_IMAGE_PATH_RE } from "@/domain/exerciseGuide";
import { COACH_SYSTEM_PROMPT } from "./systemPrompt";
import { createCoachTools, MUTATING_COACH_TOOLS } from "./tools";

const CTX = { userId: "00000000-0000-4000-8000-000000000001", isAdmin: false, unlocked: [], mutations: [] };

describe("coach tools", () => {
  it("expose the onboarding fields in update_athlete_profile (schemas convert to JSON Schema)", () => {
    const tools = createCoachTools(CTX);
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
    const tools = createCoachTools(CTX);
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

  it("append new tools at the end (stable order for prompt caching) and explain the phases", () => {
    const names = createCoachTools(CTX).map((t) => t.name);
    expect(names.slice(-3)).toEqual(["restart_mesocycle", "edit_routine", "log_body_weight"]);
    expect(COACH_SYSTEM_PROMPT).toContain("Periodization");
    expect(COACH_SYSTEM_PROMPT).toContain("Descarga");
    expect(COACH_SYSTEM_PROMPT).toContain("Never push a beginner to failure");
  });

  it("the system prompt covers Markdown formatting and exercise guides", () => {
    expect(COACH_SYSTEM_PROMPT).toContain("Markdown");
    expect(COACH_SYSTEM_PROMPT).toContain("find_exercise_guide");
    expect(COACH_SYSTEM_PROMPT).toContain("get_exercise_guide");
  });

  it("expose edit_routine over the routine service and tell the coach the athlete can edit on Rutina", () => {
    const tool = createCoachTools(CTX).find((t) => t.name === "edit_routine");
    const schema = (tool && "input_schema" in tool ? tool.input_schema : {}) as { properties?: Record<string, unknown> };
    expect(Object.keys(schema.properties ?? {})).toEqual(
      expect.arrayContaining(["dayOfWeek", "operation", "exerciseId", "newExerciseId", "position", "sets", "repMin", "repMax", "title"]),
    );
    expect(COACH_SYSTEM_PROMPT).toContain("edit_routine");
    expect(COACH_SYSTEM_PROMPT).toContain("Editar");
  });

  it("expose log_body_weight and tell the coach how to use watch data without diagnosing", () => {
    const tool = createCoachTools(CTX).find((t) => t.name === "log_body_weight");
    const schema = (tool && "input_schema" in tool ? tool.input_schema : {}) as { properties?: Record<string, unknown> };
    expect(Object.keys(schema.properties ?? {})).toEqual(expect.arrayContaining(["weightKg", "measuredOn"]));
    expect(COACH_SYSTEM_PROMPT).toContain("Watch data");
    expect(COACH_SYSTEM_PROMPT).toContain("never diagnose");
  });

  it("flag the data-changing tools (a failed turn that ran one is never auto-retried)", () => {
    const names = createCoachTools(CTX).map((t) => t.name);
    for (const name of MUTATING_COACH_TOOLS) expect(names).toContain(name);
    const readOnly = names.filter((name) => !MUTATING_COACH_TOOLS.has(name));
    expect(readOnly.sort()).toEqual(
      [
        "find_exercise",
        "find_exercise_guide",
        "get_active_routine",
        "get_athlete_summary",
        "get_exercise_guide",
        "get_exercise_history",
        "get_recommendation",
        "list_exercises",
      ].sort(),
    );
  });
});
