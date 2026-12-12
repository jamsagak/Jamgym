import { z } from "zod";
import { RoutineEditError } from "@/domain/routineEdit";

/** An error whose message is safe (and meant) to show to the athlete, in Spanish. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

/** Converts any thrown value into a Spanish message suitable for the UI or a tool result. */
export function toUserMessage(error: unknown): string {
  if (error instanceof UserFacingError || error instanceof RoutineEditError) return error.message;
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return `Datos inválidos — ${path}${issue?.message ?? "revisa el formulario"}`;
  }
  console.error(error);
  return "Algo salió mal. Inténtalo de nuevo.";
}

/**
 * True for a Postgres unique violation (SQLSTATE 23505). drizzle-orm wraps driver errors
 * in DrizzleQueryError, so the code may sit on the error itself or on its `cause`.
 */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return typeof e === "object" && e !== null && (e.code === "23505" || e.cause?.code === "23505");
}
