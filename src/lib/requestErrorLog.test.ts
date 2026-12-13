import { describe, expect, it } from "vitest";
import { formatRequestError } from "./requestErrorLog";

describe("formatRequestError", () => {
  it("logs the error id, method, path without the query and the first line of the message", () => {
    const error = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432\n    at stack line"), { digest: "1234567890" });
    const line = formatRequestError(error, { path: "/amigos/ana?email=ana@example.com", method: "GET" }, { routePath: "/amigos/[username]", routeType: "render" });
    expect(line).toBe("[request-error] id=1234567890 GET /amigos/ana route=/amigos/[username] type=render Error: connect ECONNREFUSED 127.0.0.1:5432");
    expect(line).not.toContain("example.com");
    expect(line).not.toContain("stack line");
  });

  it("copes with errors without a digest and non-Error values, and caps the message", () => {
    expect(formatRequestError("boom", { path: "/", method: "POST" })).toBe("[request-error] id=none POST / Error: boom");
    const long = formatRequestError(new TypeError("x".repeat(500)), { path: "/perfil", method: "GET" }, { routePath: "/perfil" });
    expect(long).toBe(`[request-error] id=none GET /perfil TypeError: ${"x".repeat(200)}`);
  });
});
