import { describe, expect, it } from "vitest";
import {
  COACH_ONBOARDING_MESSAGE,
  normalizeForRouting,
  parseCoachModelMode,
  routeCoachTurn,
  type CoachRouteInput,
} from "./coachRouting";

const route = (message: string, extra: Partial<CoachRouteInput> = {}) => routeCoachTurn({ message, ...extra });
const expectRoute = (message: string, tier: "fast" | "smart", reason: string, extra: Partial<CoachRouteInput> = {}) =>
  expect(route(message, extra), message).toEqual({ tier, reason });

describe("normalizeForRouting", () => {
  it("lowercases, strips accents and collapses spaces", () => {
    expect(normalizeForRouting("  Me DUELE   la rodilla, ¿qué hago?  ")).toBe("me duele la rodilla, ¿que hago?");
    expect(normalizeForRouting("Lesión, DISEÑAR, Periodización")).toBe("lesion, disenar, periodizacion");
  });
});

describe("routeCoachTurn", () => {
  it("keeps everyday turns on the fast model", () => {
    for (const message of [
      "hice press de banca 3x10 con 15 kg, la última costó",
      "Hoy hice sentadilla 4x8 con 60 kg y remo con barra 3x10",
      "¿qué me toca hoy?",
      "¿Qué me toca hoy en mi rutina?",
      "¿cómo voy esta semana?",
      "¿Cómo se hace el peso muerto rumano?",
      "Estoy sin ganas de entrenar hoy, dame ánimo",
      "peso 82,5 kg hoy",
      "¿Cuánto peso le pongo al press militar?",
      "tengo agujetas de la pierna",
      "Gracias coach!",
      "ayer corrí 30 minutos en la cinta a 9 km/h",
      "hoy hice otra vez sentadilla 3x8 con 60 kg",
      "¿por qué esta semana es de descarga?",
      "¿cuántos días a la semana entreno?",
      // "¿Está mal + infinitive?" questions and openings that are not corrections.
      "¿está mal descansar 3 minutos entre series?",
      "¿está mal usar straps en el peso muerto?",
      "¿está mal ir al gym todos los días?",
      "Otra vez me toca pecho hoy?",
      "Eso no lo sabía, gracias!",
      "Mal día hoy, no pude ir",
      // Logging a past session or a lookup about the current routine.
      "Hoy hice una rutina de pierna: sentadilla 4x8 100kg",
      "Ayer hice otra rutina de cardio de 30 min",
      "¿Qué peso me recomiendas para press banca en mi rutina de hoy?",
      "quiero quitar barriga, ¿por dónde empiezo?",
      "hoy hice bici en vez de cinta, 20 minutos",
    ]) {
      expect(route(message), message).toEqual({ tier: "fast", reason: "routine" });
    }
  });

  it("forced modes override every rule", () => {
    expectRoute("me duele la espalda", "fast", "forced_fast", { mode: "fast" });
    expectRoute("hice press de banca", "smart", "forced_smart", { mode: "smart" });
    expectRoute(COACH_ONBOARDING_MESSAGE, "fast", "forced_fast", { mode: "fast", isOnboardingStart: true });
  });

  it("sends the onboarding start message to the smart model", () => {
    expectRoute(COACH_ONBOARDING_MESSAGE, "smart", "onboarding", { isOnboardingStart: true });
  });

  it("escalates after a failed previous turn", () => {
    expectRoute("hola", "smart", "previous_failure", { recentFailures: 1 });
    expectRoute("hola", "fast", "routine", { recentFailures: 0 });
  });

  it("escalates when the athlete says the previous answer was wrong", () => {
    for (const message of [
      "No entendiste lo que te pedí",
      "no me entendiste, eran 3 series",
      "Eso está mal, fueron 12 repeticiones",
      "eso no",
      "Eso no es lo que te pedí",
      "otra vez lo mismo...",
      "Mejor explícame por qué subo el peso",
      "te equivocaste de ejercicio",
    ]) {
      expectRoute(message, "smart", "user_correction");
    }
  });

  it("does not take questions that contain 'está mal' for a correction", () => {
    expectRoute("¿está mal si entreno en ayunas?", "fast", "routine");
  });

  it("escalates pain, injury and medical topics", () => {
    for (const message of [
      "me duele un poco la pierna después del entreno",
      "Tengo DOLOR en el hombro cuando hago press",
      "me lesioné la rodilla jugando fútbol",
      "Tengo una lesión en la muñeca",
      "siento molestias en la espalda baja",
      "me dio mareo en la cinta",
      "tengo una hernia discal",
      "me hicieron una operación de rodilla hace 2 meses",
      "Estoy embarazada de 4 meses, ¿puedo seguir entrenando?",
      "mi médico me dijo que tengo la presión alta",
      "me hice daño en la espalda haciendo peso muerto",
      "me está doliendo la rodilla al bajar en la sentadilla",
      "estoy dolorido del hombro desde el lunes",
      "¿es normal que la rodilla me empiece a doler?",
      "me di un tirón en el isquio",
      "creo que tengo un desgarro en el gemelo",
      "me torcí el tobillo jugando fútbol, ¿entreno pierna?",
      "me mareé en la cinta hoy",
      "me siento mal, tengo fiebre, ¿entreno?",
      "noto un pinchazo en el pecho cuando hago press",
      "tengo un problema del corazón, ¿puedo hacer HIIT?",
      "estoy tomando esteroides, ¿cómo ajusto el volumen?",
    ]) {
      expectRoute(message, "smart", "health_risk");
    }
  });

  it("does not mistake exercise names for health words", () => {
    expectRoute("hice press de pecho con mancuernas 3x12", "fast", "routine");
    expectRoute("hice press de banca", "fast", "routine");
  });

  it("escalates creating, redesigning or editing a routine or plan", () => {
    for (const message of [
      "Créame una rutina para entrenar en casa",
      "quiero una rutina nueva",
      "Hazme un plan para ganar masa muscular",
      "cambia mi rutina, me aburre",
      "¿Puedes modificar la rutina para meter más pierna?",
      "quiero entrenar 5 días a la semana",
      "Arma un programa de 8 semanas",
      "diseña mi semana de entrenamiento",
      "¿cómo debería dividir los días?",
      "explícame la periodización",
      "reinicia el ciclo, estuve de viaje",
      "cámbiame el press de banca por press con mancuernas",
      "quiero reemplazar varios ejercicios de la rutina",
      "quita ese ejercicio, no tengo la máquina",
      "dame otra rutina, esta me aburre",
      "quita las dominadas del martes",
      "añade curl de bíceps a mi rutina del lunes",
      "en vez de sentadilla quiero hacer prensa",
      "no tengo barra hoy, ¿qué hago en su lugar del press banca?",
      "quítame las zancadas",
    ]) {
      expectRoute(message, "smart", "routine_design");
    }
  });

  it("escalates long or multi-question messages", () => {
    expectRoute("hoy fui al gimnasio. ".repeat(30), "smart", "complex_message");
    expectRoute("¿Cuánto como? ¿Cuánta agua? ¿Y cuándo entreno?", "smart", "complex_message");
    expectRoute("¿Cuánto como? ¿Y cuánta agua?", "fast", "routine");
  });

  it("keeps a pure confirmation of a smart proposal on the smart model", () => {
    const afterDesign = { previousTier: "smart" as const, previousReason: "routine_design" };
    expectRoute("sí, créala", "smart", "follow_up", afterDesign);
    expectRoute("Dale, perfecto", "smart", "follow_up", afterDesign);
    expectRoute("¡Sí, hazlo!", "smart", "follow_up", { previousTier: "smart", previousReason: "onboarding" });
    expectRoute("ok", "smart", "follow_up", { previousTier: "smart", previousReason: "health_risk" });
    expectRoute("sí", "fast", "routine", { previousTier: "fast", previousReason: "routine" });
    expectRoute("sí", "fast", "routine", { previousTier: null, previousReason: null });
    expectRoute("hice press de banca 3x10 con 40 kg", "fast", "routine", afterDesign);
  });

  it("does not take messages that only start with a confirmation word for a follow-up", () => {
    const afterDesign = { previousTier: "smart" as const, previousReason: "routine_design" };
    for (const message of [
      "vale, hice press banca 3x10 con 60kg",
      "perfecto, gracias!",
      "ok, ¿qué me toca hoy?",
      "Si mañana no puedo ir, ¿qué hago?",
    ]) {
      expectRoute(message, "fast", "routine", afterDesign);
    }
  });

  it("never chains follow-ups: only onboarding, design or health turns enable one", () => {
    for (const previousReason of ["follow_up", "routine", "complex_message", "escalation_empty", null]) {
      expectRoute("sí", "fast", "routine", { previousTier: "smart", previousReason });
    }
  });
});

describe("parseCoachModelMode", () => {
  it("accepts auto, fast and smart and defaults to auto", () => {
    expect(parseCoachModelMode(undefined)).toBe("auto");
    expect(parseCoachModelMode("")).toBe("auto");
    expect(parseCoachModelMode("FAST")).toBe("fast");
    expect(parseCoachModelMode(" smart ")).toBe("smart");
    expect(parseCoachModelMode("opus")).toBe("auto");
  });
});
