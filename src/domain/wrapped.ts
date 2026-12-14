/**
 * TNT Wrapped: the member's year in review, shown as story slides. Pure: the server gathers
 * the year's numbers (src/server/wrapped), this module decides when the Wrapped is open,
 * which slides apply (a slide without data is skipped) and every line of copy.
 *
 * Window: from December 1 of year Y through January 31 of Y+1 the Wrapped covers calendar
 * year Y (dates are the app's calendar dates, `today()`).
 */
import { formatDecimal, formatInteger } from "@/lib/formatNumber";
import { weeksLabel } from "./attendance";
import { trainingStreak, type StreakInput } from "./streak";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "./types";

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------

/**
 * First year members get a Wrapped (owner decision): the app launched late in 2026, so the
 * first full year of data is 2027. Earlier years only open through the non-production preview.
 */
export const FIRST_WRAPPED_YEAR = 2027;

/** The Wrapped year open on `today` (YYYY-MM-DD): December → that year, January → the year before; otherwise null. */
export function wrappedYearFor(today: string): number | null {
  const [y, m] = today.split("-").map(Number);
  if (!y || !m) return null;
  const year = m === 12 ? y : m === 1 ? y - 1 : null;
  return year !== null && year >= FIRST_WRAPPED_YEAR ? year : null;
}

/** First and last calendar day of `year`. */
export function yearRange(year: number): { start: string; end: string } {
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

/** A `?year=` preview parameter: a plausible four-digit year, else null. */
export function parsePreviewYear(value: string | undefined): number | null {
  if (!value || !/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= 2000 && year <= 2100 ? year : null;
}

// ---------------------------------------------------------------------------
// Data (what the server gathers for one member and year)
// ---------------------------------------------------------------------------

export interface WrappedLift {
  exerciseName: string;
  weightKg: number;
  reps: number;
}

export interface WrappedData {
  year: number;
  visits: {
    /** Distinct gym visit dates in the year (TNT door check-ins). */
    total: number;
    /** Month (1..12) with the most visits; null without visits. */
    bestMonth: { month: number; visits: number } | null;
    /** Longest attendance streak inside the year, in weeks meeting the visits goal. */
    bestStreakWeeks: number;
  };
  training: {
    /** Distinct days with a logged workout. */
    days: number;
    /** Strength sets logged. */
    sets: number;
    cardioMinutes: number;
    /** Σ weight × reps over the strength sets with weight (bodyweight sets add nothing). */
    tonnageKg: number;
  };
  /** Exercise with the most sets. */
  favoriteExercise: { name: string; sets: number } | null;
  /** Muscle group with the most sets. */
  topMuscleGroup: { group: MuscleGroup; sets: number } | null;
  records: {
    /** Personal-record achievements earned in the year. */
    count: number;
    /** Heaviest set of the year. */
    heaviest: WrappedLift | null;
  };
  /** First and last weigh-in of the year (null without weigh-ins). */
  body: { startKg: number; endKg: number; weighIns: number; targetKg: number | null } | null;
  /** Longest training streak reached during the year (domain/streak.ts). */
  bestTrainingStreak: number;
  xp: {
    /** XP earned in the year: sets and cardio, achievements unlocked, gym visits. */
    earned: number;
    /** Player level today. */
    level: number;
  };
  /** Friend the member trained together with most (sessions where both logged). */
  partner: { name: string; sessions: number } | null;
}

/** Whether there is anything to recap: at least one workout or one gym visit. */
export function hasWrappedActivity(data: Pick<WrappedData, "training" | "visits">): boolean {
  return data.training.days > 0 || data.visits.total > 0;
}

// ---------------------------------------------------------------------------
// Copy helpers
// ---------------------------------------------------------------------------

export const MONTH_NAMES_ES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

/** "1 vez" / "12 veces" (thousands grouped). */
export function countLabel(n: number, one: string, many: string): string {
  return `${formatInteger(n)} ${Math.round(n) === 1 ? one : many}`;
}

/** Fun line for the year's gym visits, scaled to the number. */
export function visitsQuip(visits: number): string {
  if (visits >= 200) return "¿Vives aquí?";
  if (visits >= 100) return "Eres parte del mobiliario.";
  if (visits >= 50) return "Nada mal.";
  if (visits >= 20) return "Ya se te hizo costumbre.";
  return "Cada visita cuenta.";
}

/** Fun line for the year's training days. */
export function trainingQuip(days: number): string {
  if (days >= 150) return "Constancia de otro nivel.";
  if (days >= 50) return "La constancia te queda bien.";
  return "Cada entrenamiento suma.";
}

/** Fun line for the year's tonnage. */
export function tonnageQuip(kg: number): string {
  if (kg >= 100_000) return "Eres una grúa humana.";
  if (kg >= 10_000) return "Nivel titán.";
  if (kg >= 1_000) return "Pura fuerza.";
  return "Cada kilo suma.";
}

/** Kilos for people: under a ton "850 kg", then tons with one decimal ("2,4 toneladas"), whole from 100 t. */
export function formatTonnage(kg: number): { value: string; unit: string } {
  const safe = Number.isFinite(kg) && kg > 0 ? kg : 0;
  if (Math.round(safe) < 1000) return { value: formatInteger(safe), unit: "kg" };
  const tons = safe / 1000;
  const rounded = tons >= 100 ? Math.round(tons) : Math.round(tons * 10) / 10;
  return { value: tons >= 100 ? formatInteger(rounded) : formatDecimal(rounded), unit: rounded === 1 ? "tonelada" : "toneladas" };
}

/** Real reference weights (approximate adult averages), heaviest first. */
export const TONNAGE_REFERENCES = [
  { kg: 150_000, one: "una ballena azul", many: "ballenas azules" },
  { kg: 6_000, one: "un elefante africano", many: "elefantes africanos" },
  { kg: 1_500, one: "un auto", many: "autos" },
  { kg: 450, one: "un piano de cola", many: "pianos de cola" },
  { kg: 100, one: "un refrigerador", many: "refrigeradores" },
] as const;

/**
 * "Como levantar 8,7 elefantes africanos.": the heaviest reference the tonnage reaches, with
 * one decimal under 10 and whole numbers from there. Null under the lightest reference.
 */
export function tonnageComparison(kg: number): string | null {
  const ref = TONNAGE_REFERENCES.find((r) => kg >= r.kg);
  if (!ref) return null;
  const times = kg / ref.kg;
  const n = times < 10 ? Math.round(times * 10) / 10 : Math.round(times);
  if (n === 1) return `Como levantar ${ref.one}.`;
  return `Como levantar ${n < 10 ? formatDecimal(n) : formatInteger(n)} ${ref.many}.`;
}

/** "72,5 kg" */
const kgLabel = (kg: number) => `${formatDecimal(Math.round(kg * 10) / 10)} kg`;

/** Within this many kg of the target counts as reached (scales and water vary). */
export const TARGET_TOLERANCE_KG = 0.5;
/** A target this close to the starting weight means "keep it": reached when the year ends within 1 kg. */
const MAINTAIN_BAND_KG = 1;

/**
 * Whether the member reached their target weight by the end of the year, and how much of the
 * way from the year's first weigh-in they covered (0..1; null when the goal was to keep it).
 */
export function targetWeightStatus(startKg: number, endKg: number, targetKg: number): { reached: boolean; progress: number | null } {
  const wanted = targetKg - startKg;
  if (Math.abs(wanted) <= TARGET_TOLERANCE_KG) return { reached: Math.abs(endKg - targetKg) <= MAINTAIN_BAND_KG, progress: null };
  const reached = wanted < 0 ? endKg <= targetKg + TARGET_TOLERANCE_KG : endKg >= targetKg - TARGET_TOLERANCE_KG;
  const progress = Math.min(1, Math.max(0, (endKg - startKg) / wanted));
  return { reached, progress: reached ? 1 : progress };
}

/**
 * Longest training streak reached on any day of [from, to]: the streak counted with each
 * trained date of the range as "today" (it only grows on trained days).
 */
export function bestTrainingStreakInRange(input: Omit<StreakInput, "today">, from: string, to: string): number {
  let best = 0;
  const dates = [...new Set(input.trainedDates)].filter((d) => d >= from && d <= to).sort();
  const known = input.trainedDates.filter((d) => d <= to);
  for (const date of dates) {
    const streak = trainingStreak({ ...input, trainedDates: known, today: date });
    if (streak > best) best = streak;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Slides
// ---------------------------------------------------------------------------

export type WrappedSlideId = "intro" | "visits" | "training" | "tonnage" | "favorites" | "records" | "body" | "streaks" | "social" | "summary";

export interface WrappedStat {
  label: string;
  value: string;
}

/** One story: real text only (the UI only lays it out). */
export interface WrappedSlide {
  id: WrappedSlideId;
  eyebrow: string;
  title: string;
  /** The big number of the slide and its unit ("100" "visitas"). */
  hero?: { value: string; unit: string };
  /** Playful line under the number. */
  quip?: string;
  stats: WrappedStat[];
}

function visitsSlide(data: WrappedData, gym: string): WrappedSlide | null {
  const { total, bestMonth, bestStreakWeeks } = data.visits;
  if (total <= 0) return null;
  const stats: WrappedStat[] = [];
  if (bestMonth) {
    stats.push({ label: "Tu mejor mes", value: `${MONTH_NAMES_ES[bestMonth.month - 1] ?? ""} · ${countLabel(bestMonth.visits, "visita", "visitas")}` });
  }
  if (bestStreakWeeks > 0) stats.push({ label: "Tu mejor racha de asistencia", value: weeksLabel(bestStreakWeeks) });
  return {
    id: "visits",
    eyebrow: "Asistencia",
    title: `Visitaste ${gym} ${countLabel(total, "vez", "veces")} este año`,
    hero: { value: formatInteger(total), unit: total === 1 ? "visita" : "visitas" },
    quip: visitsQuip(total),
    stats,
  };
}

function trainingSlide(data: WrappedData): WrappedSlide | null {
  const { days, sets, cardioMinutes } = data.training;
  if (days <= 0) return null;
  const stats: WrappedStat[] = [];
  if (sets > 0) stats.push({ label: "Series de fuerza", value: formatInteger(sets) });
  if (cardioMinutes >= 1) stats.push({ label: "Cardio", value: `${formatInteger(cardioMinutes)} min` });
  return {
    id: "training",
    eyebrow: "Entrenamientos",
    title: `Entrenaste ${countLabel(days, "día", "días")} este año`,
    hero: { value: formatInteger(days), unit: days === 1 ? "día" : "días" },
    quip: trainingQuip(days),
    stats,
  };
}

function tonnageSlide(data: WrappedData): WrappedSlide | null {
  const kg = data.training.tonnageKg;
  if (!(kg >= 1)) return null;
  const tonnage = formatTonnage(kg);
  const comparison = tonnageComparison(kg);
  return {
    id: "tonnage",
    eyebrow: "Peso levantado",
    title: `Levantaste ${tonnage.value} ${tonnage.unit} en todo el año`,
    hero: tonnage,
    quip: tonnageQuip(kg),
    stats: comparison ? [{ label: "Para que te des una idea", value: comparison }] : [],
  };
}

function favoritesSlide(data: WrappedData): WrappedSlide | null {
  const { favoriteExercise: fav, topMuscleGroup: top } = data;
  if (!fav && !top) return null;
  const stats: WrappedStat[] = [];
  if (top) stats.push({ label: "Tu grupo más entrenado", value: `${MUSCLE_GROUP_LABELS[top.group]} · ${countLabel(top.sets, "serie", "series")}` });
  if (fav) {
    return {
      id: "favorites",
      eyebrow: "Tus favoritos",
      title: `Tu ejercicio del año: ${fav.name}`,
      hero: { value: formatInteger(fav.sets), unit: fav.sets === 1 ? "serie" : "series" },
      quip: "Una relación seria.",
      stats,
    };
  }
  return {
    id: "favorites",
    eyebrow: "Tus favoritos",
    title: `Lo que más entrenaste: ${MUSCLE_GROUP_LABELS[top!.group]}`,
    hero: { value: formatInteger(top!.sets), unit: top!.sets === 1 ? "serie" : "series" },
    quip: "Una relación seria.",
    stats: [],
  };
}

function recordsSlide(data: WrappedData): WrappedSlide | null {
  const { count, heaviest } = data.records;
  if (count <= 0 && !heaviest) return null;
  const stats: WrappedStat[] = heaviest
    ? [{ label: "Tu levantamiento más pesado", value: `${kgLabel(heaviest.weightKg)} × ${heaviest.reps} en ${heaviest.exerciseName}` }]
    : [];
  if (count > 0) {
    return {
      id: "records",
      eyebrow: "Récords",
      title: `Rompiste ${countLabel(count, "récord personal", "récords personales")}`,
      hero: { value: formatInteger(count), unit: count === 1 ? "récord" : "récords" },
      quip: "Le ganaste a tu yo de enero.",
      stats,
    };
  }
  return {
    id: "records",
    eyebrow: "Récords",
    title: `Tu levantamiento más pesado: ${heaviest!.exerciseName}`,
    hero: { value: formatDecimal(Math.round(heaviest!.weightKg * 10) / 10), unit: "kg" },
    quip: "Fuerza de verdad.",
    stats: [{ label: "Repeticiones", value: formatInteger(heaviest!.reps) }],
  };
}

function bodySlide(data: WrappedData): WrappedSlide | null {
  const body = data.body;
  // One weigh-in has no change to tell.
  if (!body || body.weighIns < 2) return null;
  const delta = Math.round((body.endKg - body.startKg) * 10) / 10;
  const status = body.targetKg !== null ? targetWeightStatus(body.startKg, body.endKg, body.targetKg) : null;
  const stats: WrappedStat[] = [
    { label: "Primer registro del año", value: kgLabel(body.startKg) },
    { label: "Último registro", value: kgLabel(body.endKg) },
  ];
  if (body.targetKg !== null) stats.push({ label: "Tu peso meta", value: kgLabel(body.targetKg) });

  let title: string;
  if (status?.reached) title = status.progress === null ? "Te mantuviste en tu peso meta" : "Llegaste a tu peso meta";
  else if (delta < 0) title = `Bajaste ${kgLabel(-delta)} este año`;
  else if (delta > 0) title = `Subiste ${kgLabel(delta)} este año`;
  else title = "Te mantuviste estable todo el año";

  let quip = "Tu cuerpo, tu ritmo.";
  if (status?.reached) quip = "Meta cumplida. Eso se celebra.";
  else if (status?.progress != null && status.progress >= 0.5) quip = "Ya recorriste más de la mitad del camino.";
  else if (status?.progress != null && status.progress > 0) quip = "Vas en la dirección que elegiste.";

  // No big number here: body weight is shown as quiet facts, never as a score.
  return { id: "body", eyebrow: "Tu cuerpo", title, quip, stats };
}

function streaksSlide(data: WrappedData): WrappedSlide | null {
  const { bestTrainingStreak: streak, xp } = data;
  if (streak <= 0 && xp.earned <= 0) return null;
  const stats: WrappedStat[] = [{ label: "Tu nivel hoy", value: `Nivel ${formatInteger(xp.level)}` }];
  if (streak > 0) stats.push({ label: "Tu mejor racha", value: countLabel(streak, "entrenamiento seguido", "entrenamientos seguidos") });
  if (xp.earned > 0) {
    return {
      id: "streaks",
      eyebrow: "Rachas y nivel",
      title: `Ganaste ${formatInteger(xp.earned)} XP este año`,
      hero: { value: formatInteger(xp.earned), unit: "XP" },
      quip: "Subiendo de nivel, literal.",
      stats,
    };
  }
  return {
    id: "streaks",
    eyebrow: "Rachas y nivel",
    title: `Tu mejor racha: ${countLabel(streak, "entrenamiento seguido", "entrenamientos seguidos")}`,
    hero: { value: formatInteger(streak), unit: streak === 1 ? "entrenamiento" : "entrenamientos" },
    quip: "Sin saltarte ningún día de tu rutina.",
    stats: stats.slice(0, 1),
  };
}

function socialSlide(data: WrappedData): WrappedSlide | null {
  const partner = data.partner;
  if (!partner || partner.sessions <= 0) return null;
  return {
    id: "social",
    eyebrow: "Tu dúo del año",
    title: `Entrenaste ${countLabel(partner.sessions, "vez", "veces")} con ${partner.name}`,
    hero: { value: formatInteger(partner.sessions), unit: partner.sessions === 1 ? "entreno juntos" : "entrenos juntos" },
    quip: "Juntos se entrena mejor.",
    stats: [],
  };
}

/** The top numbers for the closing grid (only the ones with data). */
export function summaryStats(data: WrappedData): WrappedStat[] {
  const stats: WrappedStat[] = [];
  if (data.visits.total > 0) stats.push({ label: "Visitas", value: formatInteger(data.visits.total) });
  if (data.training.days > 0) stats.push({ label: "Días entrenados", value: formatInteger(data.training.days) });
  if (data.training.tonnageKg >= 1) {
    const t = formatTonnage(data.training.tonnageKg);
    stats.push({ label: "Levantado", value: `${t.value} ${t.unit === "kg" ? "kg" : "t"}` });
  }
  if (data.records.count > 0) stats.push({ label: "Récords", value: formatInteger(data.records.count) });
  if (data.bestTrainingStreak > 0) stats.push({ label: "Mejor racha", value: formatInteger(data.bestTrainingStreak) });
  if (data.xp.earned > 0) stats.push({ label: "XP ganada", value: formatInteger(data.xp.earned) });
  return stats;
}

/**
 * Every slide that applies, in story order: intro, then each slide with data, then the
 * summary. Empty when there is nothing to recap (see hasWrappedActivity).
 */
export function buildWrappedSlides(data: WrappedData, gymName: string): WrappedSlide[] {
  if (!hasWrappedActivity(data)) return [];
  const middle = [
    visitsSlide(data, gymName),
    trainingSlide(data),
    tonnageSlide(data),
    favoritesSlide(data),
    recordsSlide(data),
    bodySlide(data),
    streaksSlide(data),
    socialSlide(data),
  ].filter((s): s is WrappedSlide => s !== null);
  return [
    {
      id: "intro",
      eyebrow: `Wrapped ${data.year}`,
      title: `Tu ${data.year} en ${gymName}`,
      quip: "Esto fue lo que lograste. Toca a la derecha para avanzar.",
      stats: [],
    },
    ...middle,
    {
      id: "summary",
      eyebrow: `Tu ${data.year} en resumen`,
      title: "Gracias por entrenar con nosotros",
      stats: summaryStats(data),
    },
  ];
}

/** Text for the share sheet (the link goes separately): only numbers with data. */
export function wrappedShareText(data: WrappedData, gymName: string): string {
  const parts: string[] = [];
  if (data.visits.total > 0) parts.push(countLabel(data.visits.total, "visita", "visitas"));
  if (data.training.days > 0) parts.push(countLabel(data.training.days, "día de entrenamiento", "días de entrenamiento"));
  if (data.training.tonnageKg >= 1) {
    const t = formatTonnage(data.training.tonnageKg);
    parts.push(`${t.value} ${t.unit} ${t.unit === "kg" ? "levantados" : t.unit === "tonelada" ? "levantada" : "levantadas"}`);
  }
  if (data.records.count > 0) parts.push(countLabel(data.records.count, "récord personal", "récords personales"));
  const head = `Mi ${data.year} en ${gymName}`;
  return parts.length ? `${head}: ${parts.join(", ")}. ¡Mira tu Wrapped!` : `${head}. ¡Mira tu Wrapped!`;
}
