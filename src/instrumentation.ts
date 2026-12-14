import { formatRequestError, type RequestErrorContext } from "@/lib/requestErrorLog";

/**
 * Runs once when the server starts. Node.js runtime only (never in middleware/edge): starts the
 * Web Push scheduler (src/server/push/scheduler.ts), which stays off without the VAPID variables,
 * in tests or with PUSH_SCHEDULER=off.
 */
export async function register(): Promise<void> {
  // This exact form lets the edge build drop the import (NEXT_RUNTIME is inlined per runtime).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startPushScheduler } = await import("./server/push/scheduler");
    startPushScheduler();
  }
}

/**
 * Next.js calls this for every server error (render, route handler, server action,
 * middleware). One concise line with the error id the error screens show; no external
 * monitoring service.
 */
export async function onRequestError(error: unknown, request: { path: string; method: string }, context: RequestErrorContext): Promise<void> {
  console.error(formatRequestError(error, request, context));
}
