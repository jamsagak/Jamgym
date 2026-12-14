/**
 * "Entrar con mi correo" against a real Postgres (runs only with TEST_DATABASE_URL; the
 * database is wiped). TNT is never called: the real HttpTntGateway talks to an in-memory
 * fake of the contract (auth/email-challenge, link/verify, members/:id/summary) through a
 * mocked fetch. Auth.js itself is replaced by a signIn that runs exactly what the
 * "email-code" provider's authorize() runs (completeEmailLogin).
 *
 * Covers: member email → code → signed in and linked; a non-member gets the same answer
 * and can never sign in; wrong codes (row deleted after 5); expiry; a consumed id cannot
 * be replayed; forged proofs; a member already linked to a Google account signs into it
 * only when that account's email received the code (otherwise refused);
 * case-insensitive email matching; an account linked to a different member is refused;
 * the database rate limits; an older TNT without the route; cookie flags; and that emails
 * and codes are never logged or kept.
 */
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRow } from "@/db/schema";
import { createTestUser, truncateTables } from "./helpers";

const fake = vi.hoisted(() => {
  class FakeAuthError extends Error {
    code?: string;
  }
  class RedirectSignal extends Error {
    constructor(readonly to: string) {
      super("NEXT_REDIRECT");
    }
  }
  return {
    FakeAuthError,
    RedirectSignal,
    signedIn: null as { id: string; email: string | null } | null,
    signInCalls: [] as Record<string, unknown>[],
    cookies: new Map<string, { value: string; options: Record<string, unknown> }>(),
    deleted: [] as unknown[],
    ip: "203.0.113.7",
  };
});

vi.mock("next-auth", () => ({ AuthError: fake.FakeAuthError }));
vi.mock("@/auth", () => ({
  EMAIL_CODE_PROVIDER: "email-code",
  EMAIL_CODE_REFUSED: "refused",
  signOut: async () => {},
  /** What Auth.js does with the "email-code" Credentials provider (src/auth.ts). */
  signIn: async (provider: string, options: Record<string, unknown>) => {
    fake.signInCalls.push({ provider, ...options });
    const { completeEmailLogin, EmailLoginRefusedError } = await import("@/server/auth/emailLogin");
    let user;
    try {
      user = await completeEmailLogin({ challengeId: options.challengeId, proof: options.proof });
    } catch (error) {
      if (error instanceof EmailLoginRefusedError) {
        const refused = new fake.FakeAuthError("CredentialsSignin");
        refused.code = "refused";
        throw refused;
      }
      throw error;
    }
    if (!user) throw new fake.FakeAuthError("CredentialsSignin");
    fake.signedIn = { id: user.id, email: user.email };
    throw new fake.RedirectSignal(String(options.redirectTo));
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.66, 203.0.113.7", "x-real-ip": fake.ip, "user-agent": "vitest-agent" }),
  cookies: async () => ({
    get: (name: string) => (fake.cookies.has(name) ? { name, value: fake.cookies.get(name)!.value } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => fake.cookies.set(name, { value, options }),
    delete: (arg: string | { name: string }) => {
      fake.deleted.push(arg);
      fake.cookies.delete(typeof arg === "string" ? arg : arg.name);
    },
  }),
}));

const TEST_URL = process.env.TEST_DATABASE_URL;
const CODE = "123456";
const COOKIE = "jamgym_login_challenge";

// ---------------------------------------------------------------------------
// In-memory TNT (contract shapes), reached through fetch
// ---------------------------------------------------------------------------

interface FakeMember {
  id: string;
  code: string;
  email: string;
  displayName: string;
  eligible: boolean;
}

const tnt = {
  members: [] as FakeMember[],
  challenges: new Map<string, string>(),
  calls: [] as string[],
  bodies: [] as string[],
  mode: "ok" as "ok" | "no_route" | "rate_limited" | "down" | "summary_down",
  reset() {
    this.members = [
      { id: "m-ana", code: "TNT0001", email: "Ana@Example.com", displayName: "Ana T.", eligible: true },
      { id: "m-dani", code: "TNT0004", email: "dani.tnt@example.com", displayName: "Dani T.", eligible: true },
      { id: "m-old", code: "TNT0009", email: "exsocio@example.com", displayName: "Ex S.", eligible: false },
    ];
    this.challenges.clear();
    this.calls = [];
    this.bodies = [];
    this.mode = "ok";
  },
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const PREFIX = "/api/integrations/jamgym/v1/";

async function fakeTntFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (!url.pathname.startsWith(PREFIX)) return new Response("404 Not Found", { status: 404 });
  const path = url.pathname.slice(PREFIX.length);
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  tnt.calls.push(`${init?.method ?? "GET"} ${path}`);
  if (init?.body) tnt.bodies.push(String(init.body));
  if ((init?.headers as Record<string, string>)["x-tnt-jamgym-secret"] !== "test-integration-secret") return json(401, {});
  if (tnt.mode === "down") return json(503, {});
  if (path === "auth/email-challenge") {
    if (tnt.mode === "no_route") return new Response("Cannot POST", { status: 404 });
    if (tnt.mode === "rate_limited") return json(429, { error: "too_many_requests" });
    const email = String(body.email ?? "");
    // TNT: lower(members.email) = email AND eligible; anyone else gets the same answer and a dead id.
    const m = tnt.members.find((x) => x.email.toLowerCase() === email && x.eligible);
    const challengeId = crypto.randomUUID();
    if (m) tnt.challenges.set(challengeId, m.id);
    return json(200, { challengeId, channel: "email", maskedDestination: `${email.slice(0, 1)}***@${email.split("@")[1]}`, expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
  }
  if (path === "link/verify") {
    const memberId = tnt.challenges.get(body.challengeId);
    if (!memberId || body.otp !== CODE) return json(400, { error: "invalid_or_expired" });
    tnt.challenges.delete(body.challengeId);
    return json(200, { memberId });
  }
  const summary = /^members\/([^/]+)\/summary$/.exec(path);
  if (summary) {
    if (tnt.mode === "summary_down") return json(503, {});
    const m = tnt.members.find((x) => x.id === decodeURIComponent(summary[1]!));
    if (!m) return json(404, { error: "not_found" });
    return json(200, {
      member: { id: m.id, code: m.code, displayName: m.displayName, status: "active" },
      homeGym: { id: "g1", name: "Sede Uno", address: null, district: null },
      membership: { isCurrent: true, blockReason: "none", current: null, scheduled: null },
      freeze: null,
      access: { qrPayload: m.code, qrFormat: "text" },
    });
  }
  if (path === "members/resolve-email" || path === "staff/resolve-email") return json(404, { error: "not_found" });
  return json(404, {});
}

describe.skipIf(!TEST_URL)("email sign-in (real database, mocked TNT)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let httpGateway: typeof import("@/server/tnt/httpGateway");
  let breakerModule: typeof import("@/server/tnt/circuitBreaker");
  let emailLogin: typeof import("@/server/auth/emailLogin");
  let actions: typeof import("@/app/login/actions");
  let users: typeof import("@/server/users/service");
  let links: typeof import("@/server/tnt/links");
  let breaker: import("@/server/tnt/circuitBreaker").CircuitBreaker;
  const consoleLines: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    gatewayModule = await import("@/server/tnt/gateway");
    httpGateway = await import("@/server/tnt/httpGateway");
    breakerModule = await import("@/server/tnt/circuitBreaker");
    emailLogin = await import("@/server/auth/emailLogin");
    actions = await import("@/app/login/actions");
    users = await import("@/server/users/service");
    links = await import("@/server/tnt/links");
  });

  afterAll(async () => {
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  beforeEach(async () => {
    tnt.reset();
    fake.signedIn = null;
    fake.signInCalls = [];
    fake.cookies.clear();
    fake.deleted = [];
    fake.ip = "203.0.113.7";
    consoleLines.length = 0;
    vi.stubEnv("AUTH_GOOGLE_ID", "test-google-id");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "test-google-secret");
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }
    await truncateTables("login_challenges, rate_limit_events, tnt_identity_checks, invites");
    await db.execute(sql.raw("delete from users"));
    breaker = breakerModule.createCircuitBreaker({ threshold: 3 });
    gatewayModule.setTntGatewayForTests(
      new httpGateway.HttpTntGateway({
        baseUrl: "http://tnt.test",
        secret: "test-integration-secret",
        fetch: fakeTntFetch as typeof fetch,
        timeoutMs: 500,
        retryDelayMs: 1,
        breaker,
        log: (m) => consoleLines.push(m),
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const rowCount = async (table: string) => Number((await db.execute<{ n: string }>(sql.raw(`select count(*)::text as n from ${table}`)))[0]!.n);
  const userCount = () => rowCount("users");
  const cookieId = () => fake.cookies.get(COOKIE)?.value;

  /** The verify action; success is the redirect Auth.js would answer with. */
  async function enterCode(otp: string, next?: string) {
    try {
      return await actions.verifyEmailLoginAction({ otp, next });
    } catch (error) {
      if (error instanceof fake.RedirectSignal) return { redirected: error.to };
      throw error;
    }
  }

  async function activeLinkOf(userId: string) {
    return links.getActiveLink(userId);
  }

  // -------------------------------------------------------------------------

  it("member email → code → signed in, account created and linked (method email); the row and cookie are gone", async () => {
    const sent = await actions.startEmailLoginAction("  ANA@example.com ");
    expect(sent).toEqual({
      ok: true,
      data: { maskedDestination: "a***@example.com", resendAt: expect.any(String), notice: emailLogin.EMAIL_LOGIN_MESSAGES.sent },
    });
    // TNT got the normalised email, in the body only.
    expect(tnt.bodies).toContain(JSON.stringify({ email: "ana@example.com" }));
    const id = cookieId()!;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const result = await enterCode(CODE, "/membresia");
    expect(result).toEqual({ redirected: "/membresia" });
    // authorize() got only the opaque id and the server-side proof.
    expect(Object.keys(fake.signInCalls[0]!).sort()).toEqual(["challengeId", "proof", "provider", "redirectTo"]);
    expect(fake.signInCalls[0]).toMatchObject({ provider: "email-code", challengeId: id });

    const user = (await users.getUserById(fake.signedIn!.id))!;
    expect(user.email).toBe("ana@example.com");
    expect(user.name).toBe("Ana T.");
    expect(user.emailVerified).toBeInstanceOf(Date);
    expect(await activeLinkOf(user.id)).toMatchObject({ tntMemberId: "m-ana", memberCode: "TNT0001", method: "email" });
    // Later requests: hasAccess admits them through the active link.
    expect(await users.hasAccess(user)).toBe(true);
    expect(await rowCount("login_challenges")).toBe(0);
    expect(cookieId()).toBeUndefined();
    expect(fake.deleted).toContainEqual({ name: COOKIE, path: "/login" });
  });

  it("a member without a TNT name gets an unnamed account (never the email's local part)", async () => {
    tnt.members[0]!.displayName = "   ";
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE)).toEqual({ redirected: expect.any(String) });
    const user = (await users.getUserById(fake.signedIn!.id))!;
    expect(user.email).toBe("ana@example.com");
    expect(user.name).toBeNull();
  });

  it("an unsafe `next` is replaced by /", async () => {
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE, "//evil.example.com")).toEqual({ redirected: "/" });
  });

  it("non-member: the same answer, and no code ever signs in; nothing is created", async () => {
    const member = await actions.startEmailLoginAction("ana@example.com");
    fake.cookies.clear();
    for (const email of ["nadie@example.com", "exsocio@example.com"]) {
      const answer = await actions.startEmailLoginAction(email);
      expect(answer.ok).toBe(true);
      if (!answer.ok || !member.ok) return;
      expect(answer.data.notice).toBe(member.data.notice);
      expect(Object.keys(answer.data).sort()).toEqual(Object.keys(member.data).sort());
      expect(answer.data.maskedDestination).toBe(`${email[0]}***@example.com`);
      for (const otp of [CODE, "000000", "999999"]) {
        const r = await enterCode(otp);
        expect("redirected" in r).toBe(false);
      }
    }
    expect(fake.signedIn).toBeNull();
    expect(await userCount()).toBe(0);
    expect(await rowCount("tnt_member_links")).toBe(0);
  });

  it("wrong code 5 times → the row is deleted and the person goes back to the email step", async () => {
    await actions.startEmailLoginAction("ana@example.com");
    for (let i = 1; i <= 4; i += 1) {
      expect(await enterCode("000000")).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.wrongCode, restart: false });
    }
    expect(await enterCode("000000")).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.tooManyAttempts, restart: true });
    expect(await rowCount("login_challenges")).toBe(0);
    expect(cookieId()).toBeUndefined();
    // Even the right code is useless now.
    expect(await enterCode(CODE)).toMatchObject({ ok: false, restart: true });
    expect(fake.signedIn).toBeNull();
  });

  it("parallel guesses cannot exceed the 5 attempts", async () => {
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null });
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => emailLogin.verifyEmailLoginCode(started.challengeId, "000000")));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(tnt.calls.filter((c) => c === "POST link/verify").length).toBeLessThanOrEqual(5);
  });

  it("a malformed code does not use an attempt", async () => {
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null });
    await expect(emailLogin.verifyEmailLoginCode(started.challengeId, "12ab")).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.codeFormat);
    const [row] = await db.execute<{ attempts: number }>(sql`select attempts from login_challenges`);
    expect(row!.attempts).toBe(0);
  });

  it("expired: the code is refused and the row deleted; expired rows are cleaned up when new ones are created", async () => {
    const t0 = new Date();
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null }, t0);
    const later = new Date(t0.getTime() + 11 * 60_000);
    await expect(emailLogin.verifyEmailLoginCode(started.challengeId, CODE, later)).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.expired);
    expect(await rowCount("login_challenges")).toBe(0);

    await emailLogin.startEmailLogin({ email: "dani.tnt@example.com", ip: null }, t0);
    await emailLogin.startEmailLogin({ email: "nadie@example.com", ip: null }, later);
    const left = await db.execute<{ email: string }>(sql`select email from login_challenges`);
    expect(left.map((r) => r.email)).toEqual(["nadie@example.com"]);
  });

  it("the verified proof expires quickly and works only once (no replay); a forged proof never works", async () => {
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null });
    // Unverified: no proof works.
    expect(await emailLogin.completeEmailLogin({ challengeId: started.challengeId, proof: "x".repeat(43) })).toBeNull();
    const { proof } = await emailLogin.verifyEmailLoginCode(started.challengeId, CODE);
    expect(await emailLogin.completeEmailLogin({ challengeId: started.challengeId, proof: proof.replace(/.$/, (c) => (c === "A" ? "B" : "A")) })).toBeNull();
    const user = await emailLogin.completeEmailLogin({ challengeId: started.challengeId, proof });
    expect(user?.email).toBe("ana@example.com");
    expect(await emailLogin.completeEmailLogin({ challengeId: started.challengeId, proof })).toBeNull();
    // The code cannot be checked again either.
    await expect(emailLogin.verifyEmailLoginCode(started.challengeId, CODE)).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.expired);

    const again = await emailLogin.startEmailLogin({ email: "dani.tnt@example.com", ip: null });
    const verified = await emailLogin.verifyEmailLoginCode(again.challengeId, CODE);
    const tooLate = new Date(Date.now() + 3 * 60_000);
    expect(await emailLogin.completeEmailLogin({ challengeId: again.challengeId, proof: verified.proof }, tooLate)).toBeNull();
  });

  it("a member already linked to a Google account with the SAME email signs into that account", async () => {
    const googleUser = await createTestUser("Ana@Example.com");
    await links.createLink(googleUser, { id: "m-ana", code: "TNT0001" }, "otp");
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE)).toEqual({ redirected: "/" });
    expect(fake.signedIn!.id).toBe(googleUser);
    expect(await userCount()).toBe(1);
    expect(await rowCount("tnt_member_links")).toBe(1);
  });

  it("a member linked to an account with a DIFFERENT email is refused: TNT's (unverified) email never opens it", async () => {
    // e.g. TNT staff changed the member's email to a mailbox they control.
    const googleUser = await createTestUser("ana.google@example.com");
    await links.createLink(googleUser, { id: "m-ana", code: "TNT0001" }, "otp");
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE)).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.refused, restart: true });
    expect(fake.signedIn).toBeNull();
    expect(await userCount()).toBe(1);
    expect(await activeLinkOf(googleUser)).toMatchObject({ tntMemberId: "m-ana" });
    expect(await rowCount("tnt_member_links")).toBe(1);
    expect(await rowCount("login_challenges")).toBe(0);
  });

  it("matches the existing account by lower(email): no duplicate through case differences", async () => {
    const existing = await createTestUser("Ana@Example.COM");
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE)).toEqual({ redirected: "/" });
    expect(fake.signedIn!.id).toBe(existing);
    expect(await userCount()).toBe(1);
    expect(await activeLinkOf(existing)).toMatchObject({ tntMemberId: "m-ana", method: "email" });
    // Google later (any casing) finds the same row through the adapter's case-insensitive lookup.
    expect((await users.getUserByEmail("ANA@example.com"))?.id).toBe(existing);
  });

  it("an account linked to a DIFFERENT member is refused with a neutral message; nothing changes", async () => {
    const ana = await createTestUser("ana@example.com");
    await links.createLink(ana, { id: "m-dani", code: "TNT0004" }, "otp");
    await actions.startEmailLoginAction("ana@example.com");
    expect(await enterCode(CODE)).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.refused, restart: true });
    expect(fake.signedIn).toBeNull();
    expect(await activeLinkOf(ana)).toMatchObject({ tntMemberId: "m-dani" });
    expect(await rowCount("tnt_member_links")).toBe(1);
    expect(await rowCount("login_challenges")).toBe(0);
  });

  it("rate limits: a new code for the same email after 60 s, at most 5 per hour (member or not); 20 per IP per hour", async () => {
    const t0 = new Date();
    const at = (s: number) => new Date(t0.getTime() + s * 1000);
    for (const email of ["ana@example.com", "nadie@example.com"]) {
      await emailLogin.startEmailLogin({ email, ip: null }, at(0));
      await expect(emailLogin.startEmailLogin({ email, ip: null }, at(30))).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.resendTooSoon);
      for (let i = 1; i <= 4; i += 1) await emailLogin.startEmailLogin({ email, ip: null }, at(i * 61));
      // The wait is the real one: the oldest code leaves the hour window 54 minutes later.
      await expect(emailLogin.startEmailLogin({ email, ip: null }, at(6 * 61))).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.waitMinutes(54));
      // The window rolls: an hour after the first one, a new code is possible again.
      await emailLogin.startEmailLogin({ email, ip: null }, at(3601));
    }

    await truncateTables("rate_limit_events, login_challenges");
    for (let i = 0; i < 20; i += 1) await emailLogin.startEmailLogin({ email: `persona${i}@example.com`, ip: "198.51.100.9" }, at(i));
    await expect(emailLogin.startEmailLogin({ email: "otra@example.com", ip: "198.51.100.9" }, at(30))).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.waitMinutes(60));
    await emailLogin.startEmailLogin({ email: "otra@example.com", ip: "198.51.100.10" }, at(31));

    // The buckets are HMACs: no email or IP in the table.
    const buckets = (await db.execute<{ bucket: string }>(sql`select bucket from rate_limit_events`)).map((r) => r.bucket).join("\n");
    expect(buckets).not.toContain("@");
    expect(buckets).not.toContain("198.51.100");
  });

  it("the action limits per client IP from X-Real-IP (not the forgeable X-Forwarded-For)", async () => {
    fake.ip = "192.0.2.50";
    for (let i = 0; i < 20; i += 1) expect((await actions.startEmailLoginAction(`p${i}@example.com`)).ok).toBe(true);
    expect(await actions.startEmailLoginAction("p20@example.com")).toEqual({ ok: false, error: expect.stringMatching(/^Pediste varios códigos seguidos\. Vuelve a intentarlo en \d+ minutos\.$/) });
    fake.ip = "192.0.2.51";
    expect((await actions.startEmailLoginAction("p20@example.com")).ok).toBe(true);
  });

  it("TNT 429 → the wait message; an older TNT without the route → the friendly error, and the breaker stays closed", async () => {
    tnt.mode = "rate_limited";
    expect(await actions.startEmailLoginAction("ana@example.com")).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.wait });
    tnt.mode = "no_route";
    for (const email of ["a1@example.com", "a2@example.com", "a3@example.com", "a4@example.com"]) {
      expect(await actions.startEmailLoginAction(email)).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.unavailable });
    }
    expect(breaker.state()).toBe("closed");
    tnt.mode = "down";
    expect(await actions.startEmailLoginAction("a5@example.com")).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.unavailable });
    expect(cookieId()).toBeUndefined();
    expect(await rowCount("login_challenges")).toBe(0);
  });

  it("TNT down while checking the code: the attempt is given back", async () => {
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null });
    tnt.mode = "down";
    await expect(emailLogin.verifyEmailLoginCode(started.challengeId, CODE)).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.verifyUnavailable);
    const [row] = await db.execute<{ attempts: number }>(sql`select attempts from login_challenges`);
    expect(row!.attempts).toBe(0);
    tnt.mode = "ok";
    const { proof } = await emailLogin.verifyEmailLoginCode(started.challengeId, CODE);
    expect((await emailLogin.completeEmailLogin({ challengeId: started.challengeId, proof }))?.email).toBe("ana@example.com");
  });

  it("without the member summary a new account cannot be linked: the person starts again (nothing created)", async () => {
    const started = await emailLogin.startEmailLogin({ email: "ana@example.com", ip: null });
    tnt.mode = "summary_down";
    await expect(emailLogin.verifyEmailLoginCode(started.challengeId, CODE)).rejects.toThrow(emailLogin.EMAIL_LOGIN_MESSAGES.signInFailed);
    expect(await rowCount("login_challenges")).toBe(0);
    expect(await userCount()).toBe(0);
  });

  it("cookie: only a random id, httpOnly, Secure, SameSite=Lax, /login, short-lived; resend reuses the server-side email", async () => {
    await actions.startEmailLoginAction("ana@example.com");
    const cookie = fake.cookies.get(COOKIE)!;
    expect(cookie.value).toMatch(/^[0-9a-f-]{36}$/);
    expect(cookie.value).not.toContain("ana");
    expect(cookie.options).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/login", maxAge: 15 * 60 });
    expect(await emailLogin.getOpenEmailLogin(cookie.value)).toEqual({ maskedDestination: "a***@example.com", resendAt: expect.any(String) });

    // Too soon for another code.
    expect(await actions.resendEmailLoginAction()).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.resendTooSoon, restart: false });
    await db.execute(sql`update rate_limit_events set created_at = created_at - interval '2 minutes'`);
    const resent = await actions.resendEmailLoginAction();
    expect(resent.ok).toBe(true);
    expect(fake.cookies.get(COOKIE)!.value).not.toBe(cookie.value);
    // One open row per email: the earlier one is gone.
    expect(await rowCount("login_challenges")).toBe(1);
    expect(await enterCode(CODE)).toEqual({ redirected: "/" });

    // "Usar otro correo" forgets the row and the cookie.
    await actions.startEmailLoginAction("dani.tnt@example.com");
    await actions.cancelEmailLoginAction();
    expect(cookieId()).toBeUndefined();
    expect(await rowCount("login_challenges")).toBe(0);
  });

  it("without a cookie (or with a forged one) the code step asks to start again", async () => {
    expect(await enterCode(CODE)).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.expired, restart: true });
    fake.cookies.set(COOKIE, { value: "ana@example.com", options: {} });
    expect(await enterCode(CODE)).toMatchObject({ ok: false, restart: true });
    expect(tnt.calls).not.toContain("POST link/verify");
  });

  it("only in Google mode", async () => {
    vi.stubEnv("AUTH_GOOGLE_ID", "");
    expect(await actions.startEmailLoginAction("ana@example.com")).toEqual({ ok: false, error: emailLogin.EMAIL_LOGIN_MESSAGES.unavailable });
    expect(tnt.calls).toEqual([]);
  });

  it("emails and codes are never logged, and nothing but the masked email reaches the client", async () => {
    const started = await actions.startEmailLoginAction("ana@example.com");
    expect(JSON.stringify(started)).not.toContain("ana@example.com");
    await enterCode("000000");
    tnt.mode = "down";
    await enterCode(CODE);
    await actions.startEmailLoginAction("dani.tnt@example.com");
    tnt.mode = "ok";
    await enterCode(CODE);
    const logs = consoleLines.join("\n");
    for (const secret of ["ana@example.com", "dani.tnt@example.com", CODE, "000000"]) expect(logs).not.toContain(secret);
  });

  it("access on later requests comes from the TNT link (hasAccess unchanged): unlinking ends it", async () => {
    await actions.startEmailLoginAction("ana@example.com");
    await enterCode(CODE);
    const row = (await users.getUserById(fake.signedIn!.id)) as UserRow;
    expect(await users.hasAccess(row)).toBe(true);
    await links.unlinkTnt(row.id);
    // Without the link (and TNT not finding the email as an active member), access ends.
    expect(await users.hasAccess(row)).toBe(false);
  });
});
