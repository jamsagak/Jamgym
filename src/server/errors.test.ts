import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toToolErrorMessage, toUserMessage, UserFacingError } from "./errors";
import { logBodyWeightSchema } from "./schemas";

const fail = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error("expected a validation error");
  return result.error;
};

describe("toUserMessage for validation errors", () => {
  it("names the field in Spanish and never shows the technical path or schema wording", () => {
    const error = fail(z.object({ sets: z.array(z.object({ reps: z.number().max(300) })) }), { sets: [{ reps: 500 }] });
    const message = toUserMessage(error);
    expect(message).toBe("Revisa las repeticiones: el máximo es 300.");
    expect(message).not.toMatch(/sets\.0|reps|<=|Datos inválidos/);
  });

  it("covers minimums, text length, decimals and unknown fields", () => {
    expect(toUserMessage(fail(z.object({ weightKg: z.number().min(0.5) }), { weightKg: 0 }))).toBe("Revisa el peso: el mínimo es 0,5.");
    expect(toUserMessage(fail(z.object({ name: z.string().min(1) }), { name: "" }))).toBe("Revisa el nombre: no puede quedar en blanco.");
    expect(toUserMessage(fail(z.object({ note: z.string().max(140) }), { note: "x".repeat(141) }))).toBe(
      "Revisa la nota: puede tener hasta 140 caracteres.",
    );
    expect(toUserMessage(fail(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), { date: "ayer" }))).toBe(
      "Revisa la fecha: el valor no es válido.",
    );
    expect(toUserMessage(fail(z.object({ clientSessionId: z.uuid() }), { clientSessionId: "x" }))).toBe("Revisa los valores ingresados.");
  });

  it("works with the app's real schemas", () => {
    const message = toUserMessage(fail(logBodyWeightSchema, { weightKg: 2000 }));
    expect(message).toMatch(/^Revisa el peso: el máximo es \d+\.$/);
  });

  it("keeps user-facing errors and hides unexpected ones", () => {
    expect(toUserMessage(new UserFacingError("Ya existe."))).toBe("Ya existe.");
    const original = console.error;
    console.error = () => {};
    try {
      expect(toUserMessage(new Error("db down"))).toBe("Algo salió mal. Inténtalo de nuevo.");
    } finally {
      console.error = original;
    }
  });

  it("gives the coach the field path so it can fix its own call", () => {
    const error = fail(z.object({ sets: z.array(z.object({ reps: z.number().max(300) })) }), { sets: [{ reps: 500 }] });
    expect(toToolErrorMessage(error)).toMatch(/^Revisa las repeticiones: el máximo es 300\. \(campo: sets\.0\.reps; /);
  });
});
