/**
 * Scale simulation of the Juntos rankings and friends features against a real Postgres (runs
 * only with TEST_DATABASE_URL; the database is wiped). TNT itself is never called: links,
 * membership snapshots (with their branch columns) and visits are stored rows, and a stub
 * gateway only marks the integration as on.
 *
 * Population (deterministic PRNG, synthetic people only: generated names, @example.test emails):
 * ~2950 TNT-linked members spread unevenly over the five real TNT branches, shown by district
 * (San Miguel the largest), plus one HYPOTHETICAL second branch in the San Miguel district
 * (district spelled "SAN MIGUEL") to prove that two branches of one district share a table,
 * ~200 app users without a link, visits for December 2026 from 0 to 31 days (many ties, a few
 * max-attendance), some November / January visits around the month boundaries, on-time and
 * late-logged workouts (trained days break ties), ~5% opted out of the gym rankings, ~3% with
 * activity "nobody", revoked and re-linked links, lapsed memberships, missing snapshots, and
 * friends graphs (viewers with 0, 1, 50 and 300 friends, 40 pending requests received, sent
 * and declined requests, blocks both ways, one accepted friendship that survived a block), and a
 * handful of trainers (active trainer_profiles rows, a revoked one, a trainer viewer), who never
 * take part in any ranking.
 *
 * Every ranking is compared with an independent JS reference computed over the same seeded
 * data. Tests whose name starts with "BUG" assert the correct behavior and fail on purpose
 * while the bug exists. Timings, query counts and EXPLAIN findings are printed at the end
 * (and written to SIM_REPORT_FILE when set).
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { isNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type postgresType from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { truncateTables } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const TEST_URL = process.env.TEST_DATABASE_URL;

/** Rankings are read on the last day of December 2026 (Lima), so the whole month counts. */
const DEC = "2026-12-31";
/** The last finished month seen from these dates: November (from December) and December (from January). */
const IN_DECEMBER = "2026-12-05";
const IN_JANUARY = "2027-01-03";
/** Median budget of each read on a local database. */
const BUDGET_MS = 300;

// ---------------------------------------------------------------------------
// Branches: the real TNT branches (ids and districts from the TNT repo), plus one hypothetical
// second branch in the San Miguel district.
// ---------------------------------------------------------------------------

interface Branch {
  id: string;
  name: string;
  address: string;
  district: string | null;
}

const SAN_MIGUEL: Branch = { id: "gym_04", name: "TNT San Miguel", address: "Dirección de prueba 4", district: "San Miguel" };
const SANTA_ANITA: Branch = { id: "gym_01", name: "TNT Santa Anita", address: "Dirección de prueba 1", district: "Santa Anita" };
const SANTA_CLARA: Branch = { id: "gym_02", name: "TNT Santa Clara", address: "Dirección de prueba 2", district: "Santa Clara" };
const LOS_OLIVOS: Branch = { id: "gym_03", name: "TNT Los Olivos", address: "Dirección de prueba 3", district: "Los Olivos" };
const SJL: Branch = {
  id: "9dd59672-1264-4c69-9bb7-8c1f9974debb",
  name: "TNT San Juan de Lurigancho",
  address: "Dirección de prueba 5",
  district: "San Juan de Lurigancho",
};
/** Hypothetical: a second branch in the San Miguel district, district stored with other casing. */
const SAN_MIGUEL_ANNEX: Branch = { id: "gym_sm_annex_sim", name: "TNT San Miguel Anexo", address: "Dirección de prueba 6", district: "SAN MIGUEL" };

/** Uneven spread of the general population (null = linked, TNT gave no branch yet). */
const BRANCH_PLAN: [Branch | null, number][] = [
  [SAN_MIGUEL, 1050],
  [SJL, 640],
  [LOS_OLIVOS, 540],
  [SANTA_ANITA, 390],
  [SANTA_CLARA, 240],
  [SAN_MIGUEL_ANNEX, 60],
  [null, 10],
];
const UNLINKED_USERS = 200;

// ---------------------------------------------------------------------------
// Synthetic people
// ---------------------------------------------------------------------------

const FIRST = ["Ana", "Luis", "Carla", "Jorge", "Rosa", "Miguel", "Lucía", "Diego", "Valeria", "Carlos", "Sofía", "José", "Camila", "Juan", "Daniela", "Pedro", "Gabriela", "Renzo", "Andrea", "Kevin"];
const COMPOUND_FIRST = ["María José", "Juan Carlos", "José Luis", "Ana Lucía", "Luis Miguel"];
const LAST = ["Quispe", "Flores", "Sánchez", "Rodríguez", "García", "Mamani", "Ramírez", "Torres", "Huamán", "Chávez", "Vargas", "Rojas", "Castillo", "Mendoza", "Díaz"];

type LinkState = "active" | "revoked" | "relinked" | "none";
type CacheState = "ok" | "lapsed" | "missing";
/** Trainer role: "active" never takes part in rankings; "revoked" takes part again. */
type TrainerState = "none" | "active" | "revoked";

interface Sim {
  key: string;
  id: string;
  username: string;
  name: string | null;
  email: string;
  branch: Branch | null;
  link: LinkState;
  cache: CacheState;
  activity: "friends" | "nobody";
  showInGym: boolean;
  discoverable: boolean;
  shareRoutine: boolean;
  shareWorkouts: boolean;
  visits: string[];
  workouts: { date: string; late: boolean }[];
  trainer: TrainerState;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const dec = (d: number) => `2026-12-${pad(d)}`;
const nov = (d: number) => `2026-11-${pad(d)}`;
const jan = (d: number) => `2027-01-${pad(d)}`;
const ascii = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

interface Month {
  start: string;
  end: string;
  key: string;
}
function monthOf(date: string): Month {
  const [y, m] = date.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(last)}`, key: `${y}-${pad(m)}` };
}
const inMonth = (d: string, m: Month) => d >= m.start && d <= m.end;

// ---------------------------------------------------------------------------
// Independent reference
// ---------------------------------------------------------------------------

/**
 * Non-friend label: first word + initial of the next word; "Socio" without a name, or when the
 * name is really a handle (the email local part, any case, or anything with a digit or an "@").
 */
function expectedMask(name: string | null, email: string): string {
  const trimmed = (name ?? "").trim();
  if (trimmed.toLowerCase() === email.split("@")[0]!.toLowerCase() || /[0-9@]/.test(trimmed)) return "Socio";
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (!words[0]) return "Socio";
  const initial = words[1]?.match(/\p{L}/u)?.[0];
  return initial ? `${words[0]} ${initial.toLocaleUpperCase("es")}.` : words[0];
}

/** One spelling per district: Spanish title case, particles lowercase ("San Juan de Lurigancho"). */
function expectedDistrict(district: string): string {
  const particles = ["de", "del", "la", "las", "los", "y", "e"];
  return district
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && particles.includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

interface Graph {
  accepted: Set<string>;
  pending: Map<string, { from: string; to: string }>;
  declined: Set<string>;
  blocks: Set<string>;
}
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

class Reference {
  readonly byId = new Map<string, Sim>();
  constructor(
    readonly members: Sim[],
    readonly graph: Graph,
  ) {
    for (const m of members) this.byId.set(m.id, m);
  }

  blocked(a: string, b: string): boolean {
    return this.graph.blocks.has(`${a}>${b}`) || this.graph.blocks.has(`${b}>${a}`);
  }

  friendsOf(id: string): string[] {
    const out: string[] = [];
    for (const k of this.graph.accepted) {
      const [x, y] = k.split("|") as [string, string];
      const other = x === id ? y : y === id ? x : null;
      if (other && !this.blocked(x, y)) out.push(other);
    }
    return out;
  }

  linked = (m: Sim) => m.link === "active" || m.link === "relinked";
  visitDays = (m: Sim, month: Month) => new Set(m.visits.filter((d) => inMonth(d, month))).size;
  trainedDays = (m: Sim, month: Month) => new Set(m.workouts.filter((w) => !w.late && inMonth(w.date, month)).map((w) => w.date)).size;

  /** The viewer's sede as getGymRankingAccess reads it (snapshot of the active link). */
  viewerBranch(v: Sim): Branch | null {
    return this.linked(v) && v.cache !== "missing" && v.branch ? v.branch : null;
  }

  listed = (m: Sim) => m.activity !== "nobody" && m.showInGym;
  /** Trainers (active role) never take part in any ranking. */
  trainer = (m: Sim) => m.trainer === "active";

  gym(viewerId: string, scope: "sede" | "global", date: string) {
    const viewer = this.byId.get(viewerId)!;
    const month = monthOf(date);
    const vb = this.viewerBranch(viewer);
    const friends = new Set(this.friendsOf(viewerId));
    const sameSede = (m: Sim) => {
      if (!vb) return false;
      if (m.cache === "missing" || !m.branch) return false;
      if (m.branch.id === vb.id) return true;
      return !!vb.district && !!m.branch.district && m.branch.district.toLowerCase() === vb.district.toLowerCase();
    };
    const eligible = this.members.filter(
      (m) =>
        this.linked(m) &&
        m.cache !== "lapsed" &&
        this.listed(m) &&
        !this.trainer(m) &&
        !this.blocked(m.id, viewerId) &&
        (scope === "global" || sameSede(m)),
    );
    const scored = eligible.map((m) => ({ m, score: this.visitDays(m, month), trained: this.trainedDays(m, month) }));
    const better = (a: { score: number; trained: number }, b: { score: number; trained: number }) =>
      a.score > b.score || (a.score === b.score && a.trained > b.trained);
    // Rank = 1 + number strictly better (standard competition ranking).
    const sortedKeys = scored.map((s) => [s.score, s.trained] as const).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const rankOf = (s: { score: number; trained: number }) => {
      let lo = 0;
      let hi = sortedKeys.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const k = sortedKeys[mid]!;
        if (better({ score: k[0], trained: k[1] }, s)) lo = mid + 1;
        else hi = mid;
      }
      return lo + 1;
    };
    const rows = scored.map((s) => {
      const self = s.m.id === viewerId;
      const friend = !self && friends.has(s.m.id);
      const known = self || friend;
      return {
        id: s.m.id,
        username: s.m.username,
        rank: rankOf(s),
        count: s.score,
        self,
        friend,
        name: known ? s.m.name?.trim() || `@${s.m.username}` : expectedMask(s.m.name, s.m.email),
        district:
          scope === "global"
            ? s.m.cache === "missing" || !s.m.branch
              ? null
              : (s.m.branch.district?.trim() ? expectedDistrict(s.m.branch.district) : null) || s.m.branch.name.trim() || null
            : null,
      };
    });
    rows.sort((a, b) => a.rank - b.rank || (a.username < b.username ? -1 : a.username > b.username ? 1 : 0) || (a.id < b.id ? -1 : 1));
    const strip = (r: (typeof rows)[number]) => ({ rank: r.rank, count: r.count, self: r.self, friend: r.friend, name: r.name, district: r.district });
    const mine = rows.find((r) => r.self);
    return {
      branchLabel: vb ? (vb.district?.trim() ? expectedDistrict(vb.district) : null) || vb.name : null,
      total: rows.length,
      top: rows.slice(0, 10).map(strip),
      viewer: mine ? strip(mine) : null,
      rows,
    };
  }

  friendsRanking(viewerId: string, date: string) {
    const month = monthOf(date);
    const sharing = this.friendsOf(viewerId).filter((id) => {
      const m = this.byId.get(id)!;
      return m.activity !== "nobody" && m.shareWorkouts && m.shareRoutine && !this.trainer(m);
    });
    if (!sharing.length) return [];
    // A trainer viewer sees their friends ranked without a row of their own.
    const ids = this.trainer(this.byId.get(viewerId)!) ? sharing : [viewerId, ...sharing];
    const scored = ids.map((id) => {
      const m = this.byId.get(id)!;
      const visits = this.linked(m) ? this.visitDays(m, month) : null;
      const trained = this.trainedDays(m, month);
      return { key: `${m.username}\u0000${id}`, username: m.username, self: id === viewerId, score: visits ?? trained, trained, metric: visits === null ? "workouts" : "visits" };
    });
    const cmp = (a: (typeof scored)[number], b: (typeof scored)[number]) => b.score - a.score || b.trained - a.trained;
    scored.sort((a, b) => cmp(a, b) || (a.key < b.key ? -1 : 1));
    const ranks: number[] = [];
    scored.forEach((s, i) => ranks.push(i > 0 && cmp(scored[i - 1]!, s) === 0 ? ranks[i - 1]! : i + 1));
    return scored.map((s, i) => [s.username, ranks[i]!, s.score, s.metric, s.self] as const);
  }

  /** Sede / global "Puesto 1" the claimant should get for the month of `monthDate`. */
  expectedGymWins(claimantId: string, monthDate: string): string[] {
    const m = this.byId.get(claimantId)!;
    if (!this.linked(m) || !this.listed(m) || this.trainer(m)) return [];
    const key = monthOf(monthDate).key;
    const wins: string[] = [];
    for (const scope of ["sede", "global"] as const) {
      if (scope === "sede" && !this.viewerBranch(m)) continue;
      const g = this.gym(claimantId, scope, monthDate);
      if (g.viewer && g.viewer.rank === 1 && g.viewer.count >= 1 && g.total >= 3) {
        wins.push(`${scope === "sede" ? "ranking_month_branch_1" : "ranking_month_global_1"}:${key}`);
      }
    }
    return wins.sort();
  }
}

// ---------------------------------------------------------------------------
// Population
// ---------------------------------------------------------------------------

function buildPopulation() {
  const rng = mulberry32(20261214);
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;
  const sample = (n: number, max: number) => {
    const days = Array.from({ length: max }, (_, i) => i + 1);
    for (let i = days.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [days[i], days[j]] = [days[j]!, days[i]!];
    }
    return days.slice(0, n).sort((a, b) => a - b);
  };
  const members: Sim[] = [];
  let seq = 0;

  function person(): { name: string | null; username: string } {
    seq += 1;
    const r = rng();
    let name: string | null;
    let base: string;
    if (r < 0.03) {
      name = null;
      base = "socio";
    } else if (r < 0.06) {
      name = pick(FIRST);
      base = ascii(name).slice(0, 6);
    } else {
      const first = r < 0.26 ? pick(COMPOUND_FIRST) : pick(FIRST);
      const last = pick(LAST);
      name = rng() < 0.5 ? `${first} ${last} ${pick(LAST)}` : `${first} ${last}`;
      base = ascii(first).slice(0, 6) + ascii(last).slice(0, 6);
    }
    return { name, username: `${base}${pad(seq, 4)}` };
  }

  function make(key: string, branch: Branch | null, overrides: Partial<Sim> = {}): Sim {
    const p = person();
    const m: Sim = {
      key,
      id: randomUUID(),
      username: p.username,
      name: p.name,
      email: `${p.username}@example.test`,
      branch,
      link: "active",
      cache: "ok",
      activity: "friends",
      showInGym: true,
      discoverable: true,
      shareRoutine: true,
      shareWorkouts: true,
      visits: [],
      workouts: [],
      trainer: "none",
      ...overrides,
    };
    members.push(m);
    return m;
  }

  function randomActivity(m: Sim, maxVisits = 30) {
    const r = rng();
    const n = r < 0.2 ? 0 : r < 0.5 ? int(1, 4) : r < 0.8 ? int(5, 12) : r < 0.96 ? int(13, 24) : int(25, maxVisits);
    m.visits = sample(n, 31).map(dec);
    if (rng() < 0.3) m.visits.push(...sample(int(1, 6), 29).map(nov));
    if (rng() < 0.15) m.visits.push(nov(30));
    if (rng() < 0.2) m.visits.push(jan(1), jan(2));
    if (rng() < 0.45) {
      for (const d of sample(int(0, Math.min(12, Math.max(1, n))), 31)) {
        m.workouts.push({ date: dec(d), late: rng() < 0.07 });
        if (rng() < 0.1) m.workouts.push({ date: dec(d), late: false });
      }
      if (rng() < 0.1) m.workouts.push({ date: nov(30), late: false });
    }
  }

  for (const [branch, count] of BRANCH_PLAN) {
    for (let i = 0; i < count; i++) {
      const r = rng();
      const link: LinkState = r < 0.01 ? "revoked" : r < 0.016 ? "relinked" : "active";
      const c = rng();
      const cache: CacheState = link === "revoked" ? (c < 0.5 ? "ok" : "missing") : c < 0.005 ? "missing" : c < 0.025 ? "lapsed" : "ok";
      const m = make("general", branch, {
        link,
        cache,
        activity: rng() < 0.03 ? "nobody" : "friends",
        showInGym: rng() >= 0.05,
        discoverable: rng() >= 0.04,
        shareRoutine: rng() >= 0.03,
        shareWorkouts: rng() >= 0.03,
      });
      randomActivity(m);
    }
  }
  for (let i = 0; i < UNLINKED_USERS; i++) {
    const m = make("unlinked", null, { link: "none", cache: "missing" });
    // Old visits from an earlier link and some workouts: only trained days count (friends ranking).
    randomActivity(m);
  }

  const days = (n: number, f = dec) => Array.from({ length: n }, (_, i) => f(i + 1));
  const onTime = (n: number) => days(n).map((date) => ({ date, late: false }));
  const s = {
    // Max attendance: champA and champB tie at #1 globally (31 visits, 10 trained days).
    champA: make("champA", SAN_MIGUEL, { visits: days(31), workouts: onTime(10) }),
    champB: make("champB", SJL, { visits: days(31), workouts: onTime(10) }),
    maxLO: make("maxLO", LOS_OLIVOS, { visits: days(31), workouts: onTime(5) }),
    maxSA: make("maxSA", SANTA_ANITA, { visits: days(31), workouts: onTime(5) }),
    // Would be #1 everywhere if they were not excluded.
    hiddenOptOut: make("hiddenOptOut", SAN_MIGUEL, { visits: days(31), workouts: onTime(20), showInGym: false }),
    hiddenNobody: make("hiddenNobody", SAN_MIGUEL, { visits: days(31), workouts: onTime(20), activity: "nobody" }),
    hiddenLapsed: make("hiddenLapsed", SJL, { visits: days(31), workouts: onTime(20), cache: "lapsed" }),
    hiddenRevoked: make("hiddenRevoked", LOS_OLIVOS, { visits: days(31), workouts: onTime(20), link: "revoked" }),
    // Blocks V300 (hidden from V300 only); 30 visits, 20 trained days.
    blocker: make("blocker", SAN_MIGUEL, { visits: days(30), workouts: onTime(20) }),
    // Email-login member without a TNT name: users.name is the email local part (nameFromEmail).
    emailNamed: make("emailNamed", SANTA_CLARA, { visits: days(31) }),
    // November leaders (the general population has at most 7 November visits).
    novChamp: make("novChamp", SANTA_ANITA, { visits: days(25, nov) }),
    novRunner: make("novRunner", SAN_MIGUEL, { visits: days(20, nov) }),
    // Month boundaries: Nov 30, Dec 1, Dec 31 and Jan 1.
    boundary: make("boundary", SAN_MIGUEL, { visits: [nov(30), dec(1), dec(31), jan(1)] }),
    // Viewers.
    v0: make("v0", SAN_MIGUEL, { visits: [3, 6, 9, 12, 15, 18, 21].map(dec) }),
    v1: make("v1", SAN_MIGUEL, { visits: days(9), workouts: onTime(2) }),
    v50: make("v50", LOS_OLIVOS, { visits: days(14) }),
    v300: make("v300", SAN_MIGUEL, { visits: days(16), workouts: onTime(3) }),
    vBottom: make("vBottom", SAN_MIGUEL, { visits: [] }),
    vLapsed: make("vLapsed", SAN_MIGUEL, { visits: days(10), cache: "lapsed" }),
    vOptOut: make("vOptOut", SAN_MIGUEL, { visits: days(10), showInGym: false }),
    vAnnex: make("vAnnex", SAN_MIGUEL_ANNEX, { visits: days(8) }),
    vNoBranch: make("vNoBranch", null, { visits: days(4) }),
    vUnlinked: make("vUnlinked", null, { link: "none", cache: "missing" }),
  };
  s.emailNamed.name = s.emailNamed.username;
  s.emailNamed.email = `${s.emailNamed.username}@example.test`;

  // ---- Friends graph -------------------------------------------------------
  const graph: Graph = { accepted: new Set(), pending: new Map(), declined: new Set(), blocks: new Set() };
  const used = new Set<string>();
  const accept = (a: Sim, b: Sim) => {
    const k = pairKey(a.id, b.id);
    if (used.has(k) || a.id === b.id) return false;
    used.add(k);
    graph.accepted.add(k);
    return true;
  };
  const request = (from: Sim, to: Sim) => {
    const k = pairKey(from.id, to.id);
    if (used.has(k) || from.id === to.id) return false;
    used.add(k);
    graph.pending.set(k, { from: from.id, to: to.id });
    return true;
  };
  const decline = (from: Sim, to: Sim) => {
    const k = pairKey(from.id, to.id);
    if (used.has(k)) return false;
    used.add(k);
    graph.declined.add(`${from.id}>${to.id}`);
    return true;
  };
  const block = (blocker: Sim, blocked: Sim) => {
    used.add(pairKey(blocker.id, blocked.id));
    graph.blocks.add(`${blocker.id}>${blocked.id}`);
  };

  const general = members.filter((m) => m.key === "general" || m.key === "unlinked");
  const viewers = new Set([s.v0, s.v1, s.v50, s.v300, s.vBottom, s.vLapsed, s.vOptOut, s.vAnnex, s.vNoBranch, s.vUnlinked].map((m) => m.id));

  // Search fixtures: the first "carlo…" usernames of the search order become a friend, a
  // pending sender and a blocked person of v300.
  const carlos = general
    .filter((m) => m.username.startsWith("carlo"))
    .sort((a, b) => a.username.length - b.username.length || (a.username < b.username ? -1 : 1));
  const [searchFriend, searchPending, searchBlocked] = carlos as [Sim, Sim, Sim];
  accept(s.v300, searchFriend);
  request(searchPending, s.v300);
  block(s.v300, searchBlocked);

  // v1: one friend, the San Miguel leader.
  accept(s.v1, s.champA);
  // v300: 300 friends (champA among them), from every branch and the unlinked users.
  accept(s.v300, s.champA);
  let n300 = 2;
  while (n300 < 300) if (accept(s.v300, pick(general))) n300 += 1;
  // 40 pending received, 10 sent, 3 declined.
  let received = 1;
  while (received < 40) if (request(pick(general), s.v300)) received += 1;
  let sent = 0;
  while (sent < 10) if (request(s.v300, pick(general))) sent += 1;
  let declined = 0;
  while (declined < 3) if (decline(pick(general), s.v300)) declined += 1;
  // Blocks: v300 blocks maxLO and five more; the blocker and two others block v300.
  block(s.v300, s.maxLO);
  for (let i = 0; i < 5; i++) {
    const m = pick(general);
    if (!used.has(pairKey(m.id, s.v300.id))) block(s.v300, m);
  }
  block(s.blocker, s.v300);
  for (let i = 0; i < 2; i++) {
    const m = pick(general);
    if (!used.has(pairKey(m.id, s.v300.id))) block(m, s.v300);
  }
  // Defence in depth: an accepted friendship survived a block by the friend.
  const survivor = general.find((m) => !used.has(pairKey(m.id, s.v300.id)))!;
  accept(survivor, s.v300);
  block(survivor, s.v300);
  // v50: 50 friends, Los Olivos.
  let n50 = 0;
  while (n50 < 50) if (accept(s.v50, pick(general))) n50 += 1;
  // The rest of the gym: random friendships, requests and blocks among general members.
  let edges = 0;
  while (edges < 2500) {
    const a = pick(general);
    const b = pick(general);
    if (!viewers.has(a.id) && !viewers.has(b.id) && accept(a, b)) edges += 1;
  }
  for (let i = 0; i < 300; i++) request(pick(general), pick(general));
  for (let i = 0; i < 60; i++) {
    const a = pick(general);
    const b = pick(general);
    if (a.id !== b.id) block(a, b);
  }

  // ---- Trainers (after the graph, so the rest of the seeded population stays the same) --------
  // Would be #1 of San Miguel and global (31 visits, 30 trained days) if trainers took part.
  const trainerTop = make("trainerTop", SAN_MIGUEL, { visits: days(31), workouts: onTime(30), trainer: "active" });
  // Would beat novChamp in November.
  const novTrainer = make("novTrainer", SANTA_ANITA, { visits: days(28, nov), trainer: "active" });
  // A revoked trainer takes part again (20 visits: below the max-attendance group).
  const trainerRevoked = make("trainerRevoked", SJL, { visits: days(20), workouts: onTime(4), trainer: "revoked" });
  // A trainer viewer with friends: sees the rankings without a row of their own.
  const vTrainer = make("vTrainer", SAN_MIGUEL, { visits: days(27), workouts: onTime(6), trainer: "active" });
  accept(vTrainer, s.champA);
  accept(vTrainer, trainerTop);
  let nTrainer = 0;
  for (const m of general) {
    if (nTrainer >= 12) break;
    if (!viewers.has(m.id) && accept(vTrainer, m)) nTrainer += 1;
  }
  // A few general members are trainers (deterministic picks, no extra randomness), among them
  // friends of v300 and v50 so the friends rankings leave them out too.
  const friendOf = (viewer: Sim, skip: number) =>
    general.filter((m) => m.activity === "friends" && m.shareRoutine && m.shareWorkouts && graph.accepted.has(pairKey(m.id, viewer.id)))[skip];
  for (const m of [general[101], general[702], general[1303], general[1904], general[2505], friendOf(s.v300, 3), friendOf(s.v300, 40), friendOf(s.v50, 2)]) {
    if (m && m.id !== searchFriend.id) m.trainer = "active";
  }
  if (general[2806]) general[2806].trainer = "revoked";

  return {
    members,
    s: { ...s, trainerTop, novTrainer, trainerRevoked, vTrainer },
    graph,
    search: { searchFriend, searchPending, searchBlocked },
  };
}

// ---------------------------------------------------------------------------

interface Timing {
  label: string;
  medianMs: number;
  maxMs: number;
  queries: number;
}

describe.skipIf(!TEST_URL)("rankings and friends at gym scale (simulation, real database)", () => {
  let db: import("@/db/client").Db;
  let closeDb: () => Promise<void>;
  let rawSql: postgresType.Sql;
  let gym: typeof import("@/server/together/gymRankings");
  let ranking: typeof import("@/server/together/ranking");
  let friendsMod: typeof import("@/server/social/friends");
  let activity: typeof import("@/server/social/activity");
  let gatewayModule: typeof import("@/server/tnt/gateway");
  let pop: ReturnType<typeof buildPopulation>;
  let ref: Reference;

  let queryCount = 0;
  let capture: { text: string; params: unknown[] }[] | null = null;
  const report = {
    population: {} as Record<string, unknown>,
    timings: [] as Timing[],
    queryCounts: {} as Record<string, unknown>,
    explain: {} as Record<string, unknown>,
    lists: {} as Record<string, unknown>,
    notes: [] as string[],
  };

  async function measure<T>(label: string, fn: () => Promise<T>, runs = 5): Promise<{ median: number; queries: number; result: T }> {
    await fn();
    const times: number[] = [];
    let queries = 0;
    let result!: T;
    for (let i = 0; i < runs; i++) {
      const q0 = queryCount;
      const t0 = performance.now();
      result = await fn();
      times.push(performance.now() - t0);
      queries = queryCount - q0;
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(runs / 2)]!;
    report.timings.push({ label, medianMs: Math.round(median * 10) / 10, maxMs: Math.round(times.at(-1)! * 10) / 10, queries });
    return { median, queries, result };
  }

  async function countQueries(fn: () => Promise<unknown>): Promise<number> {
    const q0 = queryCount;
    await fn();
    return queryCount - q0;
  }

  async function okRanking(viewerId: string, scope: "sede" | "global", date = DEC) {
    const result = await gym.getGymRanking(viewerId, scope, date);
    if (result.state !== "ok") throw new Error(`expected a ranking, got ${result.state}`);
    return result;
  }

  const actual = (e: { rank: number; count: number; self: boolean; friend: boolean; name: string; district: string | null }) => ({
    rank: e.rank,
    count: e.count,
    self: e.self,
    friend: e.friend,
    name: e.name,
    district: e.district,
  });

  async function insertChunked<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>, size = 2000) {
    for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_URL;
    process.env.APP_TIMEZONE = "America/Lima";
    const postgres = (await import("postgres")).default;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const schema = await import("@/db/schema");
    // Our own pool, installed as the app singleton, so every query the app sends is counted.
    const g = globalThis as unknown as { __jamgymDb?: unknown; __jamgymSql?: postgresType.Sql };
    await g.__jamgymSql?.end({ timeout: 5 });
    rawSql = postgres(TEST_URL!, {
      max: 5,
      onnotice: () => {},
      debug: (_connection, query, parameters) => {
        queryCount += 1;
        capture?.push({ text: query, params: [...(parameters as unknown[])] });
      },
    });
    g.__jamgymSql = rawSql;
    g.__jamgymDb = drizzle(rawSql, { schema });
    const client = await import("@/db/client");
    closeDb = client.closeDb;
    db = client.getDb();
    await migrate(db, { migrationsFolder: "./drizzle" });
    await truncateTables();
    await (await import("@/db/seed")).seed();

    gym = await import("@/server/together/gymRankings");
    ranking = await import("@/server/together/ranking");
    friendsMod = await import("@/server/social/friends");
    activity = await import("@/server/social/activity");
    gatewayModule = await import("@/server/tnt/gateway");
    gatewayModule.setTntGatewayForTests({ kind: "test" } as unknown as import("@/server/tnt/port").TntGateway);

    const [exercise] = await db.select({ id: schema.exercises.id }).from(schema.exercises).where(isNull(schema.exercises.ownerUserId)).limit(1);
    const exerciseId = exercise!.id;

    const t0 = performance.now();
    pop = buildPopulation();
    ref = new Reference(pop.members, pop.graph);
    const { members, graph } = pop;

    await insertChunked(
      members.map((m) => ({ id: m.id, email: m.email, name: m.name, username: m.username })),
      (c) => db.insert(schema.users).values(c),
    );
    const links: (typeof schema.tntMemberLinks.$inferInsert)[] = [];
    const caches: (typeof schema.tntMembershipCache.$inferInsert)[] = [];
    const longAgo = new Date("2026-06-01T00:00:00Z");
    for (const [i, m] of members.entries()) {
      if (m.link === "none") continue;
      const activeId = `sim-${i}`;
      if (m.link === "relinked") links.push({ userId: m.id, tntMemberId: `sim-${i}-old`, memberCode: `SIMOLD${i}`, method: "email", revokedAt: longAgo });
      links.push({ userId: m.id, tntMemberId: activeId, memberCode: `SIM${i}`, method: "email", revokedAt: m.link === "revoked" ? longAgo : null });
      if (m.cache === "missing") continue;
      const isCurrent = m.cache !== "lapsed";
      caches.push({
        userId: m.id,
        tntMemberId: activeId,
        summary: {
          member: { id: activeId, code: `SIM${i}`, displayName: "Socio de prueba", status: isCurrent ? "active" : "expired" },
          homeGym: m.branch,
          membership: { isCurrent, current: null, scheduled: null },
          freeze: null,
        } as never,
        fetchedAt: new Date(),
        homeGymId: m.branch?.id ?? null,
        homeGymName: m.branch?.name ?? null,
        homeGymDistrict: m.branch?.district ?? null,
      });
    }
    await insertChunked(links, (c) => db.insert(schema.tntMemberLinks).values(c));
    await insertChunked(caches, (c) => db.insert(schema.tntMembershipCache).values(c), 1000);
    await insertChunked(
      members.flatMap((m) => [...new Set(m.visits)].map((visitDate) => ({ userId: m.id, visitDate }))),
      (c) => db.insert(schema.gymVisits).values(c),
      5000,
    );
    const workouts = members.flatMap((m) => m.workouts.map((w) => ({ id: randomUUID(), userId: m.id, performedOn: w.date, late: w.late })));
    await insertChunked(
      workouts.map((w) => ({ id: w.id, userId: w.userId, performedOn: w.performedOn })),
      (c) => db.insert(schema.workouts).values(c),
      3000,
    );
    await insertChunked(
      workouts.map((w) => {
        const logged = new Date(`${w.performedOn}T17:00:00Z`);
        if (w.late) logged.setUTCDate(logged.getUTCDate() + 5);
        return { workoutId: w.id, exerciseId, setNumber: 1, weightKg: 20, reps: 8, loggedAt: logged };
      }),
      (c) => db.insert(schema.strengthSets).values(c),
      2000,
    );
    const privacyRows = members
      .filter((m) => m.activity !== "friends" || !m.showInGym || !m.discoverable || !m.shareRoutine || !m.shareWorkouts)
      .map((m) => ({
        userId: m.id,
        activityVisibility: m.activity,
        showInGymRankings: m.showInGym,
        discoverable: m.discoverable,
        shareRoutine: m.shareRoutine,
        shareWorkouts: m.shareWorkouts,
      }));
    await insertChunked(privacyRows, (c) => db.insert(schema.userPrivacy).values(c));
    await insertChunked(
      members
        .filter((m) => m.trainer !== "none")
        .map((m) => ({ userId: m.id, source: "admin" as const, revokedAt: m.trainer === "revoked" ? longAgo : null })),
      (c) => db.insert(schema.trainerProfiles).values(c),
    );
    const respondedAt = new Date("2026-10-01T12:00:00Z");
    const friendshipRows: (typeof schema.friendships.$inferInsert)[] = [
      ...[...graph.accepted].map((k) => {
        const [a, b] = k.split("|") as [string, string];
        return { requesterId: a, addresseeId: b, status: "accepted" as const, respondedAt };
      }),
      ...[...graph.pending.values()].map((p) => ({ requesterId: p.from, addresseeId: p.to, status: "pending" as const })),
      ...[...graph.declined].map((k) => {
        const [from, to] = k.split(">") as [string, string];
        return { requesterId: from, addresseeId: to, status: "declined" as const, respondedAt };
      }),
    ];
    await insertChunked(friendshipRows, (c) => db.insert(schema.friendships).values(c));
    await insertChunked(
      [...graph.blocks].map((k) => {
        const [blockerId, blockedId] = k.split(">") as [string, string];
        return { blockerId, blockedId };
      }),
      (c) => db.insert(schema.userBlocks).values(c).onConflictDoNothing(),
    );
    await rawSql`analyze`;

    const linkedMembers = members.filter((m) => ref.linked(m));
    report.population = {
      seedMs: Math.round(performance.now() - t0),
      users: members.length,
      tntLinkedActive: linkedMembers.length,
      byBranch: Object.fromEntries(
        [SAN_MIGUEL, SJL, LOS_OLIVOS, SANTA_ANITA, SANTA_CLARA, SAN_MIGUEL_ANNEX].map((b) => [b.name, linkedMembers.filter((m) => m.branch?.id === b.id).length]),
      ),
      decemberVisitRows: members.reduce((n, m) => n + ref.visitDays(m, monthOf(DEC)), 0),
      workouts: workouts.length,
      lateWorkouts: workouts.filter((w) => w.late).length,
      optedOut: members.filter((m) => !m.showInGym).length,
      activityNobody: members.filter((m) => m.activity === "nobody").length,
      revoked: members.filter((m) => m.link === "revoked").length,
      relinked: members.filter((m) => m.link === "relinked").length,
      lapsed: members.filter((m) => m.cache === "lapsed" && ref.linked(m)).length,
      missingSnapshot: members.filter((m) => m.cache === "missing" && ref.linked(m)).length,
      trainersActive: members.filter((m) => m.trainer === "active").length,
      trainersRevoked: members.filter((m) => m.trainer === "revoked").length,
      friendships: graph.accepted.size,
      pending: graph.pending.size,
      blocks: graph.blocks.size,
    };
  }, 180_000);

  afterAll(async () => {
    const text = JSON.stringify(report, null, 2);
    console.log(`\n===== SIMULATION REPORT =====\n${text}\n=============================`);
    if (process.env.SIM_REPORT_FILE) writeFileSync(process.env.SIM_REPORT_FILE, text);
    gatewayModule?.setTntGatewayForTests(null);
    await closeDb?.();
  });

  // -------------------------------------------------------------------------
  describe("correctness against the reference", () => {
    const sampleViewers = () => {
      const { s, members } = pop;
      const rng = mulberry32(7);
      const randoms = members.filter((m) => m.key === "general" && ref.viewerBranch(m) && ref.listed(m) && m.cache === "ok");
      const picked = Array.from({ length: 25 }, () => randoms[Math.floor(rng() * randoms.length)]!);
      return [s.v0, s.v1, s.v300, s.v50, s.vBottom, s.vOptOut, s.vAnnex, s.champA, s.champB, s.blocker, ...picked];
    };

    it("Tu sede: top 10, competition ranks, viewer row and total match for 35 viewers", async () => {
      for (const v of sampleViewers()) {
        const expected = ref.gym(v.id, "sede", DEC);
        const result = await okRanking(v.id, "sede");
        expect({ who: v.key, branch: result.branch, total: result.total, top: result.top.map(actual), viewer: result.viewer && actual(result.viewer) }).toEqual({
          who: v.key,
          branch: expected.branchLabel,
          total: expected.total,
          top: expected.top,
          viewer: expected.viewer,
        });
        // Non-friends never carry a username.
        expect(result.top.filter((e) => !e.self && !e.friend).every((e) => e.username === null)).toBe(true);
      }
    }, 60_000);

    it("Global: top 10, ranks, districts, viewer row and total match for 35 viewers (blocks differ per viewer)", async () => {
      for (const v of sampleViewers()) {
        const expected = ref.gym(v.id, "global", DEC);
        const result = await okRanking(v.id, "global");
        expect({ who: v.key, total: result.total, top: result.top.map(actual), viewer: result.viewer && actual(result.viewer) }).toEqual({
          who: v.key,
          total: expected.total,
          top: expected.top,
          viewer: expected.viewer,
        });
      }
    }, 60_000);

    it("the max-attendance tie and the exclusions at the top of the global ranking", async () => {
      const { s } = pop;
      const result = await okRanking(s.v0.id, "global");
      // champA (San Miguel) and champB (SJL) tie at #1; maxLO and maxSA share #3; the opted-out,
      // "nobody", lapsed and revoked members with more trained days are nowhere.
      // Inside a tie rows follow the username, so the districts are compared as a set.
      expect(result.top.slice(0, 4).map((e) => [e.rank, e.count])).toEqual([
        [1, 31],
        [1, 31],
        [3, 31],
        [3, 31],
      ]);
      expect(new Set(result.top.slice(0, 2).map((e) => e.district))).toEqual(new Set(["San Miguel", "San Juan de Lurigancho"]));
      expect(new Set(result.top.slice(2, 4).map((e) => e.district))).toEqual(new Set(["Los Olivos", "Santa Anita"]));
      expect(result.top[4]).toMatchObject({ rank: 5, count: 31, district: "Santa Clara" });
      // v300 blocked maxLO and is blocked by the blocker: both disappear from v300's view only.
      const v300 = await okRanking(s.v300.id, "global");
      expect(v300.total).toBe(ref.gym(s.v300.id, "global", DEC).total);
      expect(v300.total).toBeLessThan(result.total);
      // maxLO is gone for v300, so maxSA is alone at #3 and the Santa Clara member is #4.
      expect(v300.top.slice(0, 4).map((e) => [e.rank, e.count])).toEqual([
        [1, 31],
        [1, 31],
        [3, 31],
        [4, 31],
      ]);
    });

    it("district grouping: the second San Miguel branch shares one table; other districts stay apart", async () => {
      const { s } = pop;
      const main = await okRanking(s.v0.id, "sede");
      const annex = await okRanking(s.vAnnex.id, "sede");
      expect(main.total).toBe(annex.total);
      expect(main.top.map((e) => [e.rank, e.count])).toEqual(annex.top.map((e) => [e.rank, e.count]));
      const lo = await okRanking(s.v50.id, "sede");
      expect(lo.branch).toBe("Los Olivos");
      expect(lo.total).toBe(ref.gym(s.v50.id, "sede", DEC).total);
      // One canonical label per district, whatever casing each branch stored ("SAN MIGUEL").
      expect(main.branch).toBe("San Miguel");
      expect(annex.branch).toBe("San Miguel");
    });

    it("'Puesto X de Y' for viewers far down and tied", async () => {
      const { s } = pop;
      for (const v of [s.v0, s.vBottom, s.v1]) {
        const result = await okRanking(v.id, "sede");
        const expected = ref.gym(v.id, "sede", DEC);
        expect(result.viewer).toMatchObject({ rank: expected.viewer!.rank, count: expected.viewer!.count, self: true });
        const tiedWith = expected.rows.filter((r) => r.rank === expected.viewer!.rank).length;
        report.notes.push(`${v.key}: Puesto ${result.viewer!.rank} de ${result.total} (tied with ${tiedWith - 1} others)`);
      }
      // The bottom: everyone with 0 visits and 0 trained days shares the last rank.
      const bottom = await okRanking(s.vBottom.id, "sede");
      const lastRank = Math.max(...ref.gym(s.vBottom.id, "sede", DEC).rows.map((r) => r.rank));
      expect(bottom.viewer).toMatchObject({ rank: lastRank, count: 0 });
    });

    it("viewers without a branch, without a link, opted out", async () => {
      const { s } = pop;
      expect(await gym.getGymRanking(s.vNoBranch.id, "sede", DEC)).toEqual({ scope: "sede", state: "no_branch" });
      expect((await okRanking(s.vNoBranch.id, "global")).viewer).toMatchObject({ self: true, district: null });
      expect(await gym.getGymRanking(s.vUnlinked.id, "global", DEC)).toEqual({ scope: "global", state: "unlinked" });
      const optOut = await okRanking(s.vOptOut.id, "sede");
      expect(optOut.viewer).toBeNull();
    });

    it("masked names for non-friends, real names for friends; no ids, emails, member codes or branch ids in the payload", async () => {
      const { s, members } = pop;
      for (const scope of ["sede", "global"] as const) {
        const result = await okRanking(s.v300.id, scope);
        const json = JSON.stringify(result);
        expect(json).not.toContain("@example.test");
        expect(json).not.toMatch(/"SIM\d|sim-\d|gym_0|gym_sm_annex|9dd59672/);
        for (const m of members) expect(json).not.toContain(m.id);
        const friends = result.top.filter((e) => e.friend);
        // champA is v300's friend and #1 of San Miguel and global.
        expect(friends.some((e) => e.username === s.champA.username)).toBe(true);
      }
      // Duplicate masked labels in the global top 10 seen by v0 (UX: several "Juan C." in one list).
      const global = await okRanking(s.v0.id, "global");
      const labels = global.top.filter((e) => !e.self && !e.friend).map((e) => e.name);
      report.notes.push(`Global top 10 masked labels (v0): ${JSON.stringify(labels)}; duplicates: ${labels.length - new Set(labels).size}`);
    });

    it("BUG (privacy): a non-friend's masked name never shows the email local part", async () => {
      // emailNamed signed in by email without a TNT member name, so users.name = email local part
      // (src/server/auth/emailLogin.ts findOrCreateMemberUser → nameFromEmail). maskedName keeps a
      // one-word name whole, so every member of every branch sees it in the global top 10.
      const { s } = pop;
      const result = await okRanking(s.v0.id, "global");
      const row = result.top.find((e) => e.count === 31 && e.district === "Santa Clara");
      expect(row).toBeDefined();
      expect(row!.name).not.toBe(s.emailNamed.email.split("@")[0]);
      expect(row!.name).toBe("Socio");
    });

    it("BUG (UX): a lapsed viewer who is still 'listed' gets no row and no explanation", async () => {
      // getGymRankingAccess does not check summary.membership.isCurrent, so listed is true, while
      // the ranking query drops lapsed members: GymRanking.tsx shows neither "Tú: Puesto X de Y"
      // nor the privacy notice (it only explains a missing row when listed is false).
      const { s } = pop;
      const access = await gym.getGymRankingAccess(s.vLapsed.id);
      const result = await gym.getGymRanking(s.vLapsed.id, "sede", DEC, undefined, access);
      if (result.state !== "ok" || access.tnt !== "linked") throw new Error("expected an ok ranking");
      expect(result.viewer !== null || !access.listed).toBe(true);
      // The page explains why: the membership is not current (not the privacy notice).
      expect(access).toMatchObject({ listed: false, membershipCurrent: false });
      expect(await gym.gymRankingPlace(s.vLapsed.id, "sede", result.month)).toBeNull();
    });

    it("trainers are in no ranking (rows, totals, own row); a revoked trainer takes part again", async () => {
      const { s, members } = pop;
      const trainerIds = new Set(members.filter((m) => ref.trainer(m)).map((m) => m.id));
      expect(trainerIds.size).toBeGreaterThanOrEqual(8);
      for (const [viewer, scope] of [
        [s.v0, "global"],
        [s.v0, "sede"],
        [s.v300, "global"],
      ] as const) {
        const expected = ref.gym(viewer.id, scope, DEC);
        expect(expected.rows.some((r) => trainerIds.has(r.id))).toBe(false);
        expect((await okRanking(viewer.id, scope)).total).toBe(expected.total);
      }
      // A trainer viewer: the same table, no own row, no place.
      for (const scope of ["sede", "global"] as const) {
        const result = await okRanking(s.vTrainer.id, scope);
        const expected = ref.gym(s.vTrainer.id, scope, DEC);
        expect({ total: result.total, top: result.top.map(actual), viewer: result.viewer }).toEqual({ total: expected.total, top: expected.top, viewer: null });
        expect(await gym.gymRankingPlace(s.vTrainer.id, scope, result.month)).toBeNull();
      }
      expect(await gym.getGymRankingAccess(s.vTrainer.id)).toMatchObject({ listed: false, trainer: true });
      expect(await gym.gymRankingPlace(s.trainerTop.id, "global", monthOf(DEC))).toBeNull();
      // The revoked trainer is ranked like any member.
      const revoked = ref.gym(s.trainerRevoked.id, "global", DEC).viewer!;
      expect(await gym.gymRankingPlace(s.trainerRevoked.id, "global", monthOf(DEC))).toMatchObject({ rank: revoked.rank, score: revoked.count });
    }, 30_000);

    it("friends ranking with 0, 1, 50 and 300 friends matches the reference", async () => {
      const { s } = pop;
      const tuple = (e: { person: { username: string }; rank: number; count: number; metric: string; self: boolean }) =>
        [e.person.username, e.rank, e.count, e.metric, e.self] as const;
      for (const v of [s.v0, s.v1, s.v50, s.v300, s.vTrainer]) {
        const result = await ranking.getFriendsRanking(v.id, DEC);
        expect({ who: v.key, viewerIsTrainer: result.viewerIsTrainer }).toEqual({ who: v.key, viewerIsTrainer: ref.trainer(v) });
        const expected = ref.friendsRanking(v.id, DEC);
        const ranked = expected.length >= 2;
        // Only the top 10 and the viewer's own row leave the server, however many friends.
        expect({ who: v.key, total: result.total, rows: result.entries.map(tuple), viewer: result.viewer && tuple(result.viewer) }).toEqual({
          who: v.key,
          total: ranked ? expected.length : 0,
          rows: ranked ? expected.slice(0, 10) : [],
          viewer: ranked ? (expected.find((r) => r[4]) ?? null) : null,
        });
      }
      const v300 = await ranking.getFriendsRanking(s.v300.id, DEC);
      expect(v300.entries).toHaveLength(10);
      report.lists.friendsRankingEntriesV300 = v300.entries.length;
      report.lists.friendsRankingPayloadBytesV300 = JSON.stringify(v300).length;
    }, 30_000);
  });

  // -------------------------------------------------------------------------
  describe("month boundaries and monthly wins", () => {
    it("Nov 30 counts in November, Dec 1 and Dec 31 in December, Jan 1 in January", async () => {
      const { s } = pop;
      const find = (r: Awaited<ReturnType<typeof okRanking>>) => ref.gym(s.v0.id, "sede", r.month.start).rows.find((x) => x.username === s.boundary.username);
      for (const [date, count] of [
        ["2026-11-30", 1],
        ["2026-12-01", 2],
        [DEC, 2],
        ["2027-01-01", 1],
      ] as const) {
        const result = await okRanking(s.v0.id, "sede", date);
        expect(find(result)?.count).toBe(count);
        const expected = ref.gym(s.v0.id, "sede", date);
        expect({ date, total: result.total, top: result.top.map(actual) }).toEqual({ date, total: expected.total, top: expected.top });
      }
      // The global ranking of January (only Jan 1–2 visits so far) and of November.
      for (const date of ["2027-01-01", "2026-11-15"]) {
        const result = await okRanking(s.v300.id, "global", date);
        const expected = ref.gym(s.v300.id, "global", date);
        expect({ date, total: result.total, top: result.top.map(actual), viewer: result.viewer && actual(result.viewer) }).toEqual({
          date,
          total: expected.total,
          top: expected.top,
          viewer: expected.viewer,
        });
      }
    });

    const gymCodes = (unlocked: { code: string }[]) =>
      unlocked
        .map((a) => a.code)
        .filter((c) => c.startsWith("ranking_month_branch_1:") || c.startsWith("ranking_month_global_1:"))
        .sort();

    it("December → January: the tied global winners, each sede winner, nobody else; awarded once", async () => {
      const { s, members } = pop;
      const top = ref.gym(s.v0.id, "global", "2026-12-15").rows.slice(0, 15).map((r) => ref.byId.get(r.id)!);
      const rng = mulberry32(99);
      const linked = members.filter((m) => m.key === "general" && ref.linked(m));
      const randoms = Array.from({ length: 12 }, () => linked[Math.floor(rng() * linked.length)]!);
      const claimants = [
        ...new Set([
          s.champA,
          s.champB,
          s.maxLO,
          s.maxSA,
          s.emailNamed,
          s.blocker,
          s.hiddenOptOut,
          s.hiddenNobody,
          s.hiddenLapsed,
          s.hiddenRevoked,
          s.v0,
          s.v300,
          s.vAnnex,
          s.trainerTop,
          s.vTrainer,
          s.trainerRevoked,
          ...top,
          ...randoms,
        ]),
      ];
      const t0 = performance.now();
      for (const c of claimants) {
        const unlocked = await ranking.claimLastMonthRankingWins(c.id, IN_JANUARY);
        expect({ who: `${c.key}:${c.username}`, codes: gymCodes(unlocked) }).toEqual({ who: `${c.key}:${c.username}`, codes: ref.expectedGymWins(c.id, "2026-12-15") });
      }
      report.timings.push({ label: "claimLastMonthRankingWins (avg per claimant)", medianMs: Math.round((performance.now() - t0) / claimants.length), maxMs: 0, queries: 0 });
      expect(ref.expectedGymWins(s.champA.id, "2026-12-15")).toEqual(["ranking_month_branch_1:2026-12", "ranking_month_global_1:2026-12"]);
      expect(ref.expectedGymWins(s.champB.id, "2026-12-15")).toEqual(["ranking_month_branch_1:2026-12", "ranking_month_global_1:2026-12"]);
      expect(ref.expectedGymWins(s.maxLO.id, "2026-12-15")).toEqual(["ranking_month_branch_1:2026-12"]);
      // trainerTop had the best December of all but trainers never win.
      expect(ref.expectedGymWins(s.trainerTop.id, "2026-12-15")).toEqual([]);
      // Awarded once.
      expect(gymCodes(await ranking.claimLastMonthRankingWins(s.champA.id, IN_JANUARY))).toEqual([]);
      const rows = await rawSql<{ n: number }[]>`select count(*)::int as n from achievements where user_id = ${s.champA.id} and code in ('ranking_month_branch_1:2026-12', 'ranking_month_global_1:2026-12')`;
      expect(rows[0]!.n).toBe(2);
    }, 90_000);

    it("November (claimed in December): the November leaders only", async () => {
      const { s } = pop;
      for (const c of [s.novTrainer, s.novChamp, s.novRunner, s.champA, s.boundary, s.v0]) {
        const unlocked = await ranking.claimLastMonthRankingWins(c.id, IN_DECEMBER);
        expect({ who: c.key, codes: gymCodes(unlocked) }).toEqual({ who: c.key, codes: ref.expectedGymWins(c.id, "2026-11-15") });
      }
      // novTrainer had more November visits, but trainers never win: novChamp is #1.
      expect(ref.expectedGymWins(s.novTrainer.id, "2026-11-15")).toEqual([]);
      expect(ref.expectedGymWins(s.novChamp.id, "2026-11-15")).toEqual(["ranking_month_branch_1:2026-11", "ranking_month_global_1:2026-11"]);
      expect(ref.expectedGymWins(s.novRunner.id, "2026-11-15")).toEqual(["ranking_month_branch_1:2026-11"]);
    }, 30_000);
  });

  // -------------------------------------------------------------------------
  describe("friends tab, search and lists", () => {
    it("Juntos 'Amigos' loaders with 300 friends and 40 pending requests: correct, and how big", async () => {
      const { s } = pop;
      const friends = await friendsMod.listFriends(s.v300.id);
      const expectedFriends = ref
        .friendsOf(s.v300.id)
        .map((id) => ref.byId.get(id)!.username)
        .sort();
      expect(friends.map((f) => f.username)).toEqual(expectedFriends);
      expect(friends).toHaveLength(300);
      const requests = await friendsMod.listFriendRequests(s.v300.id);
      const expectedReceived = [...pop.graph.pending.values()].filter((p) => p.to === s.v300.id && !ref.blocked(p.from, p.to)).length;
      expect(requests.received).toHaveLength(expectedReceived);
      expect(requests.sent).toHaveLength(10);
      const counts = await friendsMod.getFriendCounts(s.v300.id);
      expect(counts).toEqual({ friends: 300, pendingReceived: expectedReceived });
      const today = await activity.getFriendsTrainingToday(s.v300.id, DEC, 500);
      report.lists.juntosAmigosTab = {
        friendsRendered: friends.length,
        receivedRequestsRendered: requests.received.length,
        sentRequests: requests.sent.length,
        friendsTodayRows: today.length,
        friendsPayloadBytes: JSON.stringify(friends).length,
        bounded: false,
      };
    });

    it("username search with 3000+ users: order, exclusions and relations match the reference", async () => {
      const { s, members, search } = pop;
      friendsMod.searchRateLimiter.reset();
      const results = await friendsMod.searchUsers(s.v300.id, "carlo");
      const lapsedLinked = (m: Sim) => ref.linked(m) && m.cache === "lapsed";
      const expected = members
        .filter((m) => m.id !== s.v300.id && m.username.startsWith("carlo") && m.discoverable && !ref.blocked(m.id, s.v300.id) && !lapsedLinked(m))
        .sort((a, b) => a.username.length - b.username.length || (a.username < b.username ? -1 : 1))
        .slice(0, 10);
      const relation = (m: Sim) => {
        const k = pairKey(m.id, s.v300.id);
        if (pop.graph.accepted.has(k)) return "friends";
        const p = pop.graph.pending.get(k);
        if (p) return p.from === s.v300.id ? "request_sent" : "request_received";
        return "none";
      };
      expect(results.map((r) => [r.username, r.relation, r.requestId !== null])).toEqual(
        expected.map((m) => [m.username, relation(m), relation(m).startsWith("request")]),
      );
      expect(results.map((r) => r.username)).toContain(search.searchFriend.username);
      expect(results.map((r) => r.username)).not.toContain(search.searchBlocked.username);
    });

    it("BUG (perf): username search runs a constant number of queries, not 1 + 2–3 per result", async () => {
      const { s, search } = pop;
      friendsMod.searchRateLimiter.reset();
      const one = await countQueries(() => friendsMod.searchUsers(s.v300.id, search.searchFriend.username));
      friendsMod.searchRateLimiter.reset();
      const ten = await countQueries(() => friendsMod.searchUsers(s.v300.id, "carlo"));
      report.queryCounts.searchUsers = { oneResult: one, tenResults: ten };
      expect(ten).toBe(one);
    });
  });

  // -------------------------------------------------------------------------
  describe("performance", () => {
    it("every ranking and friends read stays within budget at ~3000 members", async () => {
      const { s } = pop;
      const checks: [string, () => Promise<unknown>][] = [
        ["getGymRanking sede (San Miguel, ~1100)", () => gym.getGymRanking(s.v0.id, "sede", DEC)],
        ["getGymRanking sede (v300, 300 friends, blocks)", () => gym.getGymRanking(s.v300.id, "sede", DEC)],
        ["getGymRanking global (~2950)", () => gym.getGymRanking(s.v0.id, "global", DEC)],
        ["getGymRanking global (v300)", () => gym.getGymRanking(s.v300.id, "global", DEC)],
        ["getGymRankingAccess", () => gym.getGymRankingAccess(s.v300.id)],
        ["getFriendsRanking (300 friends)", () => ranking.getFriendsRanking(s.v300.id, DEC)],
        ["getFriendsRanking (50 friends)", () => ranking.getFriendsRanking(s.v50.id, DEC)],
        ["listFriends (300)", () => friendsMod.listFriends(s.v300.id)],
        ["listFriendRequests (40 received)", () => friendsMod.listFriendRequests(s.v300.id)],
        ["getFriendCounts", () => friendsMod.getFriendCounts(s.v300.id)],
        ["getFriendsTrainingToday (300, limit 500)", () => activity.getFriendsTrainingToday(s.v300.id, DEC, 500)],
        [
          "searchUsers prefix 'carlo' (10 results)",
          async () => {
            friendsMod.searchRateLimiter.reset();
            return friendsMod.searchUsers(s.v300.id, "carlo");
          },
        ],
      ];
      const slow: string[] = [];
      for (const [label, fn] of checks) {
        const { median } = await measure(label, fn);
        if (median > BUDGET_MS) slow.push(`${label}: ${Math.round(median)} ms`);
      }
      expect(slow).toEqual([]);
    }, 90_000);

    it("query counts do not grow with the number of friends (no N+1)", async () => {
      const { s } = pop;
      const per = async (fn: (id: string) => Promise<unknown>) => ({
        f1: await countQueries(() => fn(s.v1.id)),
        f50: await countQueries(() => fn(s.v50.id)),
        f300: await countQueries(() => fn(s.v300.id)),
      });
      const counts = {
        getFriendsRanking: await per((id) => ranking.getFriendsRanking(id, DEC)),
        getGymRankingSede: await per((id) => gym.getGymRanking(id, "sede", DEC)),
        getGymRankingGlobal: await per((id) => gym.getGymRanking(id, "global", DEC)),
        listFriends: await per((id) => friendsMod.listFriends(id)),
        listFriendRequests: await per((id) => friendsMod.listFriendRequests(id)),
        getFriendsTrainingToday: await per((id) => activity.getFriendsTrainingToday(id, DEC, 500)),
      };
      Object.assign(report.queryCounts, counts);
      for (const [name, c] of Object.entries(counts)) {
        expect({ name, f50: c.f50, f300: c.f300 }).toEqual({ name, f50: c.f1, f300: c.f1 });
      }
    }, 30_000);

    it("EXPLAIN of the sede and global queries", async () => {
      const { s } = pop;
      type PlanNode = {
        "Node Type": string;
        "Relation Name"?: string;
        "Index Name"?: string;
        "Actual Total Time"?: number;
        "Actual Loops"?: number;
        "Actual Rows"?: number;
        "Plan Rows"?: number;
        Plans?: PlanNode[];
      };
      const hot = (n: PlanNode, out: { node: string; ms: number; loops: number; rows: number; estRows: number }[] = []) => {
        out.push({
          node: `${n["Node Type"]}${n["Relation Name"] ? ` on ${n["Relation Name"]}` : ""}${n["Index Name"] ? ` using ${n["Index Name"]}` : ""}`,
          ms: Math.round((n["Actual Total Time"] ?? 0) * (n["Actual Loops"] ?? 1) * 10) / 10,
          loops: n["Actual Loops"] ?? 1,
          rows: n["Actual Rows"] ?? 0,
          estRows: n["Plan Rows"] ?? 0,
        });
        for (const c of n.Plans ?? []) hot(c, out);
        return out;
      };
      const walk = (n: PlanNode, out: string[]) => {
        out.push(`${n["Node Type"]}${n["Relation Name"] ? ` on ${n["Relation Name"]}` : ""}${n["Index Name"] ? ` using ${n["Index Name"]}` : ""}`);
        for (const c of n.Plans ?? []) walk(c, out);
        return out;
      };
      const total = (n: PlanNode) => (n["Actual Total Time"] ?? 0) * (n["Actual Loops"] ?? 1);
      const exclusive = (n: PlanNode, out: { node: string; selfMs: number; loops: number }[] = []) => {
        const own = total(n) - (n.Plans ?? []).reduce((sum, c) => sum + total(c), 0);
        out.push({ node: hot({ ...n, Plans: [] })[0]!.node, selfMs: Math.round(own * 10) / 10, loops: n["Actual Loops"] ?? 1 });
        for (const c of n.Plans ?? []) exclusive(c, out);
        return out;
      };
      for (const scope of ["sede", "global"] as const) {
        capture = [];
        await gym.getGymRanking(s.v300.id, scope, DEC);
        const captured = capture;
        capture = null;
        const topQuery = captured.find((q) => q.text.includes("eligible as") && q.text.includes("r.pos <="));
        expect(topQuery).toBeDefined();
        const [plan] = await rawSql.unsafe<{ "QUERY PLAN": [{ Plan: PlanNode; "Execution Time": number; "Planning Time": number }] }[]>(
          `explain (analyze, buffers, format json) ${topQuery!.text}`,
          topQuery!.params as never[],
        );
        const root = plan!["QUERY PLAN"][0];
        const nodes = walk(root.Plan, []);
        const scans = nodes.filter((n) => / on /.test(n));
        report.explain[scope] = {
          executionMs: Math.round(root["Execution Time"] * 10) / 10,
          planningMs: Math.round(root["Planning Time"] * 10) / 10,
          scans: [...new Set(scans)],
          seqScans: [...new Set(scans.filter((n) => n.startsWith("Seq Scan")))],
          // Scan nodes by total time (time x loops): where a misestimate turns into repeated scans.
          // Nodes by their own time (minus their children): where the time really goes.
          hottestNodes: exclusive(root.Plan)
            .sort((a, b) => b.selfMs - a.selfMs)
            .slice(0, 6),
          slowestScans: hot(root.Plan)
            .filter((n) => n.node.includes(" on "))
            .sort((a, b) => b.ms - a.ms)
            .slice(0, 6),
          // Planner estimate vs actual rows of the ranked participants (rank() window).
          rankedRows: (({ rows, estRows }) => ({ actual: rows, estimated: estRows }))(hot(root.Plan).find((n) => n.node === "WindowAgg") ?? { rows: 0, estRows: 0 }),
          rankingQueriesPerCall: captured.filter((q) => q.text.includes("eligible as")).length,
        };
        expect(root["Execution Time"]).toBeLessThan(BUDGET_MS);
        // Top 10 and the viewer's row come from one ranking query.
        expect(captured.filter((q) => q.text.includes("eligible as"))).toHaveLength(1);
      }
    }, 30_000);
  });
});
