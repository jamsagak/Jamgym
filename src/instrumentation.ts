import { formatRequestError, type RequestErrorContext } from "@/lib/requestErrorLog";

/**
 * Next.js calls this for every server error (render, route handler, server action,
 * middleware). One concise line with the error id the error screens show; no external
 * monitoring service.
 */
export async function onRequestError(error: unknown, request: { path: string; method: string }, context: RequestErrorContext): Promise<void> {
  console.error(formatRequestError(error, request, context));
}
