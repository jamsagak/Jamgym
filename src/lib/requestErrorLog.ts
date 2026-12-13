/**
 * One concise server log line per failed request (src/instrumentation.ts onRequestError),
 * keyed by the same id ("digest") the error screens show, so a member can quote it and the
 * line can be found in the server logs. Never the query string (it can carry personal
 * data) and only the first line of the message (no stack, no request body).
 */
export interface RequestErrorInfo {
  path: string;
  method: string;
}

export interface RequestErrorContext {
  routePath?: string;
  routeType?: string;
}

const MAX_MESSAGE = 200;

export function formatRequestError(error: unknown, request: RequestErrorInfo, context: RequestErrorContext = {}): string {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : "none";
  const raw = error instanceof Error ? error.message : String(error);
  const message = (raw.split("\n")[0] ?? "").slice(0, MAX_MESSAGE);
  const name = error instanceof Error ? error.name : "Error";
  const path = request.path.split("?")[0] ?? request.path;
  const route = context.routePath && context.routePath !== path ? ` route=${context.routePath}` : "";
  const type = context.routeType ? ` type=${context.routeType}` : "";
  return `[request-error] id=${digest} ${request.method} ${path}${route}${type} ${name}: ${message}`;
}
