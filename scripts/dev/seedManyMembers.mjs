#!/usr/bin/env node
/**
 * LOCAL DEVELOPMENT ONLY: fills the dev database with ~1500 synthetic TNT members to try the
 * Juntos rankings (Amigos / Tu sede / Global) and the friends screens at scale.
 *
 *   node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/dev/seedManyMembers.mjs seed
 *   node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/dev/seedManyMembers.mjs clean
 *
 * Refuses to run unless DATABASE_URL points at the database "jamgym" on localhost and NODE_ENV
 * is not "production". Every person is fictional: names come from small first/last-name lists,
 * emails are sim-NNNN@example.test, TNT member ids are sim-member-NNNN and member codes SIMNNNN.
 * The branches are the real TNT branches (shown by district, as the app does).
 *
 * The viewer is the existing dev user (the first user created). `seed` links it to a fake TNT
 * member (when it has no active link), puts its home branch in the biggest district and gives
 * it visits so it lands at about #37 in "Tu sede" and #120 in "Global". Everything the seed
 * changes on the viewer is saved first in scripts/dev/.seed-state.json (gitignored) so `clean`
 * restores it exactly. `seed` cleans first, so running it twice is safe; `clean` is idempotent.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const STATE_FILE = join(dirname(fileURLToPath(import.meta.url)), ".seed-state.json");
const SIM_EMAIL_LIKE = "sim-%@example.test";
const SIM_MEMBER_LIKE = "sim-member-%";
const VIEWER_MEMBER_ID = "sim-member-viewer";
const TOTAL_MEMBERS = 1500;
/** The viewer's target places (competition rank) in the current month. */
const TARGET_SEDE_RANK = 37;
const TARGET_GLOBAL_RANK = 120;
/** The viewer's cached membership is dated this far ahead so the app never refreshes it from TNT (it would not find the fake member). */
const VIEWER_CACHE_AHEAD_DAYS = 45;

/** Real TNT branches (ids from the TNT repo). Members are spread with these weights. */
const BRANCHES = [
  { id: "9dd59672-1264-4c69-9bb7-8c1f9974debb", name: "TNT San Juan de Lurigancho", district: "San Juan de Lurigancho", members: 420 },
  { id: "gym_03", name: "TNT Los Olivos", district: "Los Olivos", members: 360 },
  { id: "gym_04", name: "TNT San Miguel", district: "San Miguel", members: 300 },
  { id: "gym_01", name: "TNT Santa Anita", district: "Santa Anita", members: 250 },
  { id: "gym_02", name: "TNT Santa Clara", district: "Santa Clara", members: 155 },
];
/** Members TNT gives no home branch (they appear in Global only). */
const NO_BRANCH_MEMBERS = TOTAL_MEMBERS - BRANCHES.reduce((sum, b) => sum + b.members, 0);
const VIEWER_BRANCH = BRANCHES[0];

const FIRST_NAMES = [
  "José", "María", "Lucía", "Andrés", "Sofía", "Martín", "Valeria", "Joaquín", "Camila", "Sebastián",
  "Ximena", "Renzo", "Milagros", "Ángel", "Rocío", "Jesús", "Fiorella", "Iván", "Nicolás", "Daniela",
  "Raúl", "Gabriela", "Óscar", "Mía", "Diego", "Antonella", "Héctor", "Romina", "Luis", "Ana",
  "Carlos", "Pilar", "Javier", "Inés", "Tomás", "Belén", "Álvaro", "Noemí", "Germán", "Zoe",
];
const LAST_NAMES = [
  "Quispe", "Huamán", "Mamani", "Flores", "Rodríguez", "García", "Pérez", "Chávez", "Vásquez", "Ramírez",
  "Gutiérrez", "Núñez", "Castañeda", "Ibáñez", "Zúñiga", "Sánchez", "Rojas", "Torres", "Díaz", "Mendoza",
  "Salazar", "Espinoza", "Cáceres", "León", "Ñahui", "Valdivia", "Paredes", "Cárdenas", "Aguilar", "Córdova",
];
const LONG_NAMES = [
  "María de los Ángeles Fernández-Castañeda Villanueva",
  "Juan Sebastián Alejandro Gutiérrez de la Torre",
  "Anaís Guadalupe Huamaní Quispe-Ccahuana",
  "Maximiliano Bartolomé Zúñiga Echevarría del Solar",
  "Ana",
  "Ñ",
];
const WORKOUT_TITLES = ["Pierna", "Empuje", "Tirón", "Full body", "Torso", "Glúteo y femoral", ""];

// ---------------------------------------------------------------------------
// Safety guard
// ---------------------------------------------------------------------------

function connect() {
  if (process.env.NODE_ENV === "production") fail("NODE_ENV is production: refusing to run.");
  const raw = process.env.DATABASE_URL;
  if (!raw) fail("DATABASE_URL is not set (run with --env-file-if-exists=.env).");
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail("DATABASE_URL is not a valid URL.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) fail("DATABASE_URL must point at localhost: refusing to run.");
  if (decodeURIComponent(url.pathname.replace(/^\//, "")) !== "jamgym") fail('DATABASE_URL must use the database "jamgym": refusing to run.');
  return postgres(raw, { max: 1, onnotice: () => {} });
}

function fail(message) {
  console.error(`[seedManyMembers] ${message}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Dates (the app's calendar: APP_TIMEZONE, else the machine's zone, like src/server/clock.ts)
// ---------------------------------------------------------------------------

const TIME_ZONE = process.env.APP_TIMEZONE || Intl.DateTimeFormat().resolvedOptions().timeZone;

function todayIso() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function isoOf(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addDaysIso(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261214);
const pick = (list) => list[Math.floor(rand() * list.length)];
const intBetween = (min, max) => min + Math.floor(rand() * (max - min + 1));
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
/** `count` distinct days out of 1..`days`. */
function sampleDays(days, count) {
  return shuffle(Array.from({ length: days }, (_, i) => i + 1))
    .slice(0, Math.min(count, days))
    .sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Synthetic members
// ---------------------------------------------------------------------------

/** Habit profiles: the chance of a gym visit on any given day. */
const PROFILES = [
  { p: 0.82, weight: 12 },
  { p: 0.5, weight: 35 },
  { p: 0.25, weight: 28 },
  { p: 0.08, weight: 15 },
  { p: 0, weight: 10 },
];
function pickProfile() {
  let roll = rand() * 100;
  for (const profile of PROFILES) {
    if ((roll -= profile.weight) < 0) return profile;
  }
  return PROFILES[PROFILES.length - 1];
}
const binomial = (n, p) => Array.from({ length: n }).reduce((sum) => sum + (rand() < p ? 1 : 0), 0);

function memberName(n) {
  if (n % 25 === 7) return null;
  if (n % 97 === 3) return LONG_NAMES[Math.floor(n / 97) % LONG_NAMES.length];
  const first = pick(FIRST_NAMES);
  if (n % 31 === 5) return first;
  const second = rand() < 0.25 ? ` ${pick(FIRST_NAMES)}` : "";
  return `${first}${second} ${pick(LAST_NAMES)} ${rand() < 0.6 ? pick(LAST_NAMES) : ""}`.trim();
}

function buildMembers(today) {
  const branchSlots = [...BRANCHES.flatMap((b) => Array(b.members).fill(b)), ...Array(NO_BRANCH_MEMBERS).fill(null)];
  const branches = shuffle(branchSlots);
  return branches.map((branch, i) => {
    const n = i + 1;
    const code = String(n).padStart(4, "0");
    const roll = rand();
    return {
      n,
      id: randomUUID(),
      email: `sim-${code}@example.test`,
      username: `sim_${code}`,
      name: memberName(n),
      memberId: `sim-member-${code}`,
      memberCode: `SIM${code}`,
      branch,
      profile: pickProfile(),
      logsWorkouts: rand() < 0.45,
      expired: roll < 0.03,
      optedOut: roll >= 0.03 && roll < 0.08,
      nobody: roll >= 0.08 && roll < 0.095,
      hidden: rand() < 0.05,
      avatar: rand() < 0.35,
      blocked: false,
      createdAt: new Date(Date.parse(`${today}T12:00:00Z`) - intBetween(5, 400) * 86_400_000 - intBetween(0, 86_399) * 1000),
    };
  });
}

function snapshotOf(m, today) {
  const homeGym = m.branch ? { id: m.branch.id, name: m.branch.name, address: null, district: m.branch.district } : null;
  const gymNames = m.branch ? [m.branch.name] : [];
  const current = m.expired
    ? { planName: "Plan Mensual", status: "expired", startDate: addDaysIso(today, -75), endDate: addDaysIso(today, -45), accessScope: "single_gym", gymNames }
    : { planName: m.n % 3 ? "Plan Anual" : "Plan Trimestral", status: "active", startDate: addDaysIso(today, -120), endDate: addDaysIso(today, 60 + (m.n % 200)), accessScope: "single_gym", gymNames };
  return {
    member: { id: m.memberId, code: m.memberCode, displayName: m.name ? m.name.split(/\s+/)[0] : "Socio", status: m.expired ? "inactive" : "active" },
    homeGym,
    membership: { isCurrent: !m.expired, blockReason: m.expired ? "expired" : "none", current, scheduled: null },
    freeze: null,
  };
}

/** Ranked by the sede/global rankings (mirrors src/server/together/gymRankings.ts eligibility). */
const eligible = (m) => !m.expired && !m.nobody && !m.optedOut && !m.blocked;

// ---------------------------------------------------------------------------
// Avatars (tiny abstract WebP squares, never a photo)
// ---------------------------------------------------------------------------

async function buildAvatarImages(count) {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    console.warn("[seedManyMembers] sharp is not available: members get no custom avatar.");
    return [];
  }
  const hues = Array.from({ length: count }, (_, i) => Math.round((i * 360) / count));
  return Promise.all(
    hues.map(async (hue, i) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},65%,35%)"/>
        </linearGradient></defs>
        <rect width="64" height="64" fill="url(#g)"/>
        <circle cx="32" cy="${24 + (i % 3)}" r="12" fill="rgba(255,255,255,0.85)"/>
        <rect x="12" y="40" width="40" height="30" rx="16" fill="rgba(255,255,255,0.85)"/>
      </svg>`;
      return sharp(Buffer.from(svg)).webp({ quality: 70 }).toBuffer();
    }),
  );
}

// ---------------------------------------------------------------------------
// Viewer state (saved before the seed touches it, restored by clean)
// ---------------------------------------------------------------------------

async function findViewer(sql) {
  const [viewer] = await sql`
    select id, username from users
    where email is null or email not like ${SIM_EMAIL_LIKE}
    order by (name is null) desc, created_at asc
    limit 1`;
  if (!viewer) fail("No dev user found: sign in once before seeding.");
  return viewer;
}

const ACHIEVEMENT_PATTERNS = ["visits:%", "attendance_streak:%", "ranking_%"];

async function captureViewerState(sql, viewerId) {
  const [userCols] = await sql`select visits_synced_at, visits_synced_through::text as visits_synced_through from users where id = ${viewerId}`;
  return {
    viewerId,
    seededAt: new Date().toISOString(),
    users: userCols,
    links: await sql`select * from tnt_member_links where user_id = ${viewerId}`,
    cache: await sql`select * from tnt_membership_cache where user_id = ${viewerId}`,
    visits: await sql`select visit_date::text as visit_date, created_at from gym_visits where user_id = ${viewerId}`,
    goals: await sql`select weekly_goal, effective_week::text as effective_week, created_at from attendance_goals where user_id = ${viewerId}`,
    achievementCodes: (
      await sql`select code from achievements where user_id = ${viewerId} and (code like ${ACHIEVEMENT_PATTERNS[0]} or code like ${ACHIEVEMENT_PATTERNS[1]} or code like ${ACHIEVEMENT_PATTERNS[2]})`
    ).map((r) => r.code),
  };
}

const toDate = (value) => (value == null ? null : new Date(value));

async function restoreViewer(tx, state) {
  const v = state.viewerId;
  await tx`update users set visits_synced_at = ${toDate(state.users.visits_synced_at)}, visits_synced_through = ${state.users.visits_synced_through} where id = ${v}`;

  await tx`delete from tnt_member_links where user_id = ${v}`;
  for (const l of state.links) {
    await tx`insert into tnt_member_links (id, user_id, tnt_member_id, member_code, method, linked_at, revoked_at)
      values (${l.id}, ${v}, ${l.tnt_member_id}, ${l.member_code}, ${l.method}, ${toDate(l.linked_at)}, ${toDate(l.revoked_at)})`;
  }

  await tx`delete from tnt_membership_cache where user_id = ${v}`;
  for (const c of state.cache) {
    await tx`insert into tnt_membership_cache (user_id, tnt_member_id, summary, fetched_at, last_error_at, home_gym_id, home_gym_name, home_gym_district)
      values (${v}, ${c.tnt_member_id}, ${tx.json(c.summary)}, ${toDate(c.fetched_at)}, ${toDate(c.last_error_at)}, ${c.home_gym_id}, ${c.home_gym_name}, ${c.home_gym_district})`;
  }

  await tx`delete from gym_visits where user_id = ${v}`;
  for (const row of state.visits) {
    await tx`insert into gym_visits (user_id, visit_date, created_at) values (${v}, ${row.visit_date}, ${toDate(row.created_at)})`;
  }

  await tx`delete from attendance_goals where user_id = ${v}`;
  for (const g of state.goals) {
    await tx`insert into attendance_goals (user_id, weekly_goal, effective_week, created_at) values (${v}, ${g.weekly_goal}, ${g.effective_week}, ${toDate(g.created_at)})`;
  }

  // Visit and ranking achievements the seeded visits unlocked while testing.
  await tx`delete from achievements where user_id = ${v}
    and (code like ${ACHIEVEMENT_PATTERNS[0]} or code like ${ACHIEVEMENT_PATTERNS[1]} or code like ${ACHIEVEMENT_PATTERNS[2]})
    and not (code = any(${state.achievementCodes}::text[]))`;
}

// ---------------------------------------------------------------------------
// clean
// ---------------------------------------------------------------------------

async function clean(sql) {
  const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : null;
  await sql.begin(async (tx) => {
    // Cascades: links, caches, visits, workouts (and sets), friendships, blocks, privacy, avatars, achievements.
    const removed = await tx`delete from users where email like ${SIM_EMAIL_LIKE} returning id`;
    await tx`delete from tnt_membership_cache where tnt_member_id like ${SIM_MEMBER_LIKE}`;
    await tx`delete from tnt_member_links where tnt_member_id like ${SIM_MEMBER_LIKE}`;
    if (state) await restoreViewer(tx, state);
    console.log(`clean: removed ${removed.length} synthetic members${state ? "; viewer restored from the saved state" : ""}.`);
    if (!state) console.log("clean: no saved state, so the viewer's own rows were left as they are (only sim- rows were removed).");
  });
  if (state) unlinkSync(STATE_FILE);
}

// ---------------------------------------------------------------------------
// seed
// ---------------------------------------------------------------------------

async function insertChunked(tx, table, rows, columns, size = 2000) {
  for (let i = 0; i < rows.length; i += size) {
    await tx`insert into ${tx(table)} ${tx(rows.slice(i, i + size), ...columns)}`;
  }
}

/**
 * Makes exactly `above` of `group` (eligible members, best first) score more visits than the
 * viewer (`v`) and the rest fewer, changing only those on the wrong side.
 */
function placeAround(group, above, v, days) {
  const sorted = [...group].sort((a, b) => b.visitsNow - a.visitsNow || a.n - b.n);
  sorted.forEach((m, i) => {
    if (i < above) {
      if (m.visitsNow <= v) m.visitsNow = intBetween(v + 1, days);
    } else if (m.visitsNow >= v) {
      m.visitsNow = Math.max(0, v - intBetween(1, 3));
    }
  });
}

async function seed(sql) {
  if (existsSync(STATE_FILE) || (await sql`select 1 from users where email like ${SIM_EMAIL_LIKE} limit 1`).length) {
    console.log("seed: previous seed found, cleaning it first.");
    await clean(sql);
  }

  const today = todayIso();
  const [year, month, day] = today.split("-").map(Number);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevDays = daysInMonth(prevYear, prevMonth);
  const monthStart = isoOf(year, month, 1);
  if (day < 2) console.warn("seed: it is the 1st of the month, so nobody can rank above the viewer yet; positions will be off.");

  const viewer = await findViewer(sql);
  const state = await captureViewerState(sql, viewer.id);
  const strengthExercises = (await sql`select id from exercises where owner_user_id is null and type = 'strength' order by slug`).map((r) => r.id);

  // --- Members and their raw habits ------------------------------------------------------
  const members = buildMembers(today);
  for (const m of members) {
    m.visitsNow = binomial(day, m.profile.p);
    // Last month: the same person with some drift.
    m.visitsPrev = binomial(prevDays, Math.min(0.95, Math.max(0, m.profile.p + (rand() - 0.5) * 0.2)));
  }

  // --- The viewer's social graph -----------------------------------------------------------
  const sede = (m) => m.branch?.id === VIEWER_BRANCH.id;
  const pool = shuffle(members);
  const blockedPicks = [pool.find((m) => sede(m) && m.profile.p >= 0.8 && !m.expired), pool.find((m) => !sede(m) && m.branch)];
  for (const m of blockedPicks) m.blocked = true;
  const free = pool.filter((m) => !m.blocked);
  const incoming = free.slice(0, 25);
  const outgoing = free.slice(25, 35);
  const friendCandidates = free.slice(35);

  // --- Place the viewer at about #37 (sede) and #120 (global) ------------------------------
  const [{ count: existingNow }] = await sql`
    select count(*)::int as count from gym_visits where user_id = ${viewer.id} and visit_date between ${monthStart} and ${today}`;
  const sedeEligible = members.filter((m) => sede(m) && eligible(m));
  const naturalSede = [...sedeEligible].sort((a, b) => b.visitsNow - a.visitsNow)[TARGET_SEDE_RANK - 1]?.visitsNow ?? 1;
  const v = Math.min(Math.max(naturalSede, existingNow, 1), Math.max(day - 1, 1));
  // Other people already in the dev database (not sim) who take part in the global ranking.
  const others = await sql`
    select l.user_id, coalesce((select count(*) from gym_visits gv where gv.user_id = l.user_id and gv.visit_date between ${monthStart} and ${today}), 0)::int as visits
    from tnt_member_links l
    join users u on u.id = l.user_id
    left join tnt_membership_cache c on c.user_id = l.user_id and c.tnt_member_id = l.tnt_member_id
    left join user_privacy p on p.user_id = l.user_id
    where l.revoked_at is null and l.user_id <> ${viewer.id} and coalesce(u.email, '') not like ${SIM_EMAIL_LIKE}
      and coalesce(c.summary -> 'membership' ->> 'isCurrent', 'true') <> 'false'
      and coalesce(p.activity_visibility, 'friends') <> 'nobody' and coalesce(p.show_in_gym_rankings, true)
      and not exists (select 1 from user_blocks b where (b.blocker_id = l.user_id and b.blocked_id = ${viewer.id}) or (b.blocker_id = ${viewer.id} and b.blocked_id = l.user_id))`;
  const othersAbove = others.filter((o) => o.visits > v).length;
  placeAround(sedeEligible, TARGET_SEDE_RANK - 1, v, day);
  placeAround(
    members.filter((m) => !sede(m) && eligible(m)),
    Math.max(0, TARGET_GLOBAL_RANK - TARGET_SEDE_RANK - othersAbove),
    v,
    day,
  );
  // Last month the viewer was mid-table (never #1, so no monthly win is awarded).
  const vPrev = Math.min(12, prevDays - 1);

  // --- Friends: a mix of branches, some of them near the top and some around the viewer -----
  const sedeTop = [...sedeEligible].sort((a, b) => b.visitsNow - a.visitsNow);
  const nearTop = new Set([...sedeTop.slice(0, 10).filter((_, i) => i % 3 === 1), ...sedeTop.slice(30, 45).filter((_, i) => i % 4 === 0)]);
  const globalTop = members.filter((m) => !sede(m) && eligible(m)).sort((a, b) => b.visitsNow - a.visitsNow);
  for (const m of globalTop.slice(0, 10).filter((_, i) => i % 4 === 2)) nearTop.add(m);
  const reserved = new Set([...incoming, ...outgoing, ...blockedPicks]);
  const friends = [...[...nearTop].filter((m) => !reserved.has(m)), ...friendCandidates.filter((m) => !nearTop.has(m))].slice(0, 150);

  // --- Rows ----------------------------------------------------------------------------------
  const avatarImages = await buildAvatarImages(24);
  const now = new Date();
  const userRows = members.map((m) => ({ id: m.id, name: m.name, email: m.email, username: m.username, image: null, created_at: m.createdAt }));
  const linkRows = members.map((m) => ({ user_id: m.id, tnt_member_id: m.memberId, member_code: m.memberCode, method: "email", linked_at: m.createdAt }));
  const cacheRows = members.map((m) => ({
    user_id: m.id,
    tnt_member_id: m.memberId,
    summary: sql.json(snapshotOf(m, today)),
    fetched_at: now,
    home_gym_id: m.branch?.id ?? null,
    home_gym_name: m.branch?.name ?? null,
    home_gym_district: m.branch?.district ?? null,
  }));
  const privacyRows = members
    .filter((m) => m.optedOut || m.nobody || m.hidden)
    .map((m) => ({ user_id: m.id, activity_visibility: m.nobody ? "nobody" : "friends", discoverable: !m.hidden, show_in_gym_rankings: !m.optedOut }));
  const avatarRows = avatarImages.length
    ? members.filter((m) => m.avatar).map((m) => {
        const bytes = avatarImages[m.n % avatarImages.length];
        return { user_id: m.id, bytes, byte_size: bytes.length, size: 64 };
      })
    : [];

  const visitRows = [];
  const workoutRows = [];
  for (const m of members) {
    const nowDays = sampleDays(day, m.visitsNow).map((d) => isoOf(year, month, d));
    const prevDates = sampleDays(prevDays, m.visitsPrev).map((d) => isoOf(prevYear, prevMonth, d));
    for (const date of [...prevDates, ...nowDays]) visitRows.push({ user_id: m.id, visit_date: date });
    if (!m.logsWorkouts || !strengthExercises.length) continue;
    // Trained days (the tie-break) on a subset of the visit days.
    for (const date of [...prevDates, ...nowDays]) {
      if (rand() < 0.6) workoutRows.push({ id: randomUUID(), user_id: m.id, performed_on: date, title: pick(WORKOUT_TITLES) });
    }
  }

  const ago = (days) => new Date(now.getTime() - days * 86_400_000);
  const friendshipRows = [
    ...friends.map((m, i) => {
      const createdAt = ago(intBetween(2, 300));
      return i % 2
        ? { requester_id: viewer.id, addressee_id: m.id, status: "accepted", created_at: createdAt, responded_at: new Date(createdAt.getTime() + 3_600_000) }
        : { requester_id: m.id, addressee_id: viewer.id, status: "accepted", created_at: createdAt, responded_at: new Date(createdAt.getTime() + 3_600_000) };
    }),
    ...incoming.map((m) => ({ requester_id: m.id, addressee_id: viewer.id, status: "pending", created_at: ago(rand() * 20), responded_at: null })),
    ...outgoing.map((m) => ({ requester_id: viewer.id, addressee_id: m.id, status: "pending", created_at: ago(rand() * 20), responded_at: null })),
  ];
  // The viewer may already have a friendship row with nobody seeded (only sim rows are added), so no pair clashes.
  const blockRows = blockedPicks.map((m) => ({ blocker_id: viewer.id, blocked_id: m.id }));

  // The viewer's visits: keep what exists, add dates until the targets are met.
  const existingDates = new Set(state.visits.map((r) => r.visit_date));
  const viewerVisitRows = [];
  const addViewerVisits = (y, mo, days, target, lastDay) => {
    const have = [...existingDates].filter((d) => d.startsWith(isoOf(y, mo, 1).slice(0, 8))).length;
    const candidates = shuffle(Array.from({ length: lastDay }, (_, i) => isoOf(y, mo, i + 1)).filter((d) => !existingDates.has(d)));
    for (const date of candidates.slice(0, Math.max(0, target - have))) viewerVisitRows.push({ user_id: viewer.id, visit_date: date });
  };
  addViewerVisits(year, month, day, v, day);
  addViewerVisits(prevYear, prevMonth, prevDays, vPrev, prevDays);

  // The viewer's TNT link and cached membership (home branch in the biggest district).
  const [activeLink] = state.links.filter((l) => l.revoked_at == null);
  const viewerMemberId = activeLink?.tnt_member_id ?? VIEWER_MEMBER_ID;
  const viewerSnapshot = snapshotOf(
    { n: 0, memberId: viewerMemberId, memberCode: activeLink?.member_code ?? "SIMVIEWER", name: "Socio Demo", branch: VIEWER_BRANCH, expired: false },
    today,
  );

  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  await sql.begin(async (tx) => {
    await insertChunked(tx, "users", userRows, ["id", "name", "email", "username", "image", "created_at"]);
    await insertChunked(tx, "tnt_member_links", linkRows, ["user_id", "tnt_member_id", "member_code", "method", "linked_at"]);
    await insertChunked(tx, "tnt_membership_cache", cacheRows, ["user_id", "tnt_member_id", "summary", "fetched_at", "home_gym_id", "home_gym_name", "home_gym_district"]);
    if (privacyRows.length) await insertChunked(tx, "user_privacy", privacyRows, ["user_id", "activity_visibility", "discoverable", "show_in_gym_rankings"]);
    if (avatarRows.length) await insertChunked(tx, "user_avatars", avatarRows, ["user_id", "bytes", "byte_size", "size"], 200);
    await insertChunked(tx, "gym_visits", visitRows, ["user_id", "visit_date"]);
    if (workoutRows.length) {
      await insertChunked(tx, "workouts", workoutRows, ["id", "user_id", "performed_on", "title"]);
      // One strength set per workout, logged at noon of its day (on time, so it counts as a trained day).
      await tx`
        insert into strength_sets (workout_id, exercise_id, set_number, weight_kg, reps, logged_at)
        select w.id, (${strengthExercises}::uuid[])[1 + abs(hashtext(w.id::text)) % ${strengthExercises.length}],
          1, 20 + abs(hashtext(w.id::text || 'w')) % 60, 6 + abs(hashtext(w.id::text || 'r')) % 7,
          (w.performed_on + time '12:00') at time zone ${TIME_ZONE}
        from workouts w join users u on u.id = w.user_id
        where u.email like ${SIM_EMAIL_LIKE}`;
    }
    await insertChunked(tx, "friendships", friendshipRows, ["requester_id", "addressee_id", "status", "created_at", "responded_at"]);
    await insertChunked(tx, "user_blocks", blockRows, ["blocker_id", "blocked_id"]);

    if (!activeLink) {
      await tx`insert into tnt_member_links (user_id, tnt_member_id, member_code, method) values (${viewer.id}, ${VIEWER_MEMBER_ID}, ${"SIMVIEWER"}, ${"email"})`;
    }
    const viewerCache = {
      user_id: viewer.id,
      tnt_member_id: viewerMemberId,
      summary: tx.json(viewerSnapshot),
      fetched_at: new Date(now.getTime() + VIEWER_CACHE_AHEAD_DAYS * 86_400_000),
      last_error_at: null,
      home_gym_id: VIEWER_BRANCH.id,
      home_gym_name: VIEWER_BRANCH.name,
      home_gym_district: VIEWER_BRANCH.district,
    };
    await tx`delete from tnt_membership_cache where user_id = ${viewer.id}`;
    await tx`insert into tnt_membership_cache ${tx(viewerCache)}`;
    if (viewerVisitRows.length) await insertChunked(tx, "gym_visits", viewerVisitRows, ["user_id", "visit_date"]);
  });

  await report(sql, viewer, { today, monthStart, friends: friends.length, incoming: incoming.length, outgoing: outgoing.length, blocks: blockRows.length, workouts: workoutRows.length, visits: visitRows.length });
}

// ---------------------------------------------------------------------------
// Report: counts per district and the viewer's places (same SQL rules as the app)
// ---------------------------------------------------------------------------

async function viewerPlace(sql, viewerId, monthStart, monthEnd, district) {
  const [row] = await sql`
    with eligible as (
      select l.user_id from tnt_member_links l
      left join tnt_membership_cache c on c.user_id = l.user_id and c.tnt_member_id = l.tnt_member_id
      left join user_privacy p on p.user_id = l.user_id
      where l.revoked_at is null
        and coalesce(c.summary -> 'membership' ->> 'isCurrent', 'true') <> 'false'
        and coalesce(p.activity_visibility, 'friends') <> 'nobody'
        and coalesce(p.show_in_gym_rankings, true)
        and not exists (select 1 from user_blocks b where (b.blocker_id = l.user_id and b.blocked_id = ${viewerId}) or (b.blocker_id = ${viewerId} and b.blocked_id = l.user_id))
        ${district ? sql`and lower(c.home_gym_district) = lower(${district})` : sql``}
    ),
    visits as (select user_id, count(*)::int as days from gym_visits where user_id in (select user_id from eligible) and visit_date between ${monthStart} and ${monthEnd} group by user_id),
    trained as (
      select w.user_id, count(distinct w.performed_on)::int as days from workouts w
      where w.user_id in (select user_id from eligible) and w.performed_on between ${monthStart} and ${monthEnd}
        and exists (select 1 from strength_sets s where s.workout_id = w.id and s.logged_at < ((w.performed_on + 2)::timestamp at time zone ${TIME_ZONE}))
      group by w.user_id
    ),
    ranked as (
      select e.user_id, coalesce(v.days, 0) as score,
        rank() over (order by coalesce(v.days, 0) desc, coalesce(t.days, 0) desc)::int as rank, count(*) over ()::int as total
      from eligible e left join visits v on v.user_id = e.user_id left join trained t on t.user_id = e.user_id
    )
    select rank, score, total from ranked where user_id = ${viewerId}`;
  return row ?? null;
}

async function report(sql, viewer, info) {
  const perDistrict = await sql`
    select coalesce(c.home_gym_district, '(sin sede)') as district, count(*)::int as members,
      count(*) filter (where (c.summary -> 'membership' ->> 'isCurrent') = 'false')::int as expired,
      count(*) filter (where p.show_in_gym_rankings = false)::int as opted_out
    from users u join tnt_membership_cache c on c.user_id = u.id left join user_privacy p on p.user_id = u.id
    where u.email like ${SIM_EMAIL_LIKE}
    group by 1 order by 2 desc`;
  const monthEnd = info.today;
  const sedePlace = await viewerPlace(sql, viewer.id, info.monthStart, monthEnd, VIEWER_BRANCH.district);
  const globalPlace = await viewerPlace(sql, viewer.id, info.monthStart, monthEnd, null);
  console.log(`seed: viewer ${viewer.id} (home sede ${VIEWER_BRANCH.district}).`);
  console.table(perDistrict);
  console.log(
    `seed: ${TOTAL_MEMBERS} members, ${info.visits} visits, ${info.workouts} workouts; viewer has ${info.friends} friends, ` +
      `${info.incoming} incoming and ${info.outgoing} outgoing requests, ${info.blocks} blocks.`,
  );
  console.log(`seed: viewer this month: Tu sede #${sedePlace?.rank} of ${sedePlace?.total} (${sedePlace?.score} visits), Global #${globalPlace?.rank} of ${globalPlace?.total}.`);
}

// ---------------------------------------------------------------------------

const command = process.argv[2];
if (command !== "seed" && command !== "clean") fail("Usage: seedManyMembers.mjs seed|clean");
const sql = connect();
try {
  const [{ db }] = await sql`select current_database() as db`;
  if (db !== "jamgym") fail('Connected database is not "jamgym": refusing to run.');
  if (command === "seed") await seed(sql);
  else await clean(sql);
} finally {
  await sql.end();
}
