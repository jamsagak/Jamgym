/**
 * Short motivational phrases for the weekly "motivation" push. Latin American Spanish with
 * "tú", about consistency, effort and enjoying training: never about weight, body shape or
 * guilt. Pure: the scheduler picks one by week and person (stable, so a retried tick never
 * changes the text).
 */

export const MOTIVATION_PHRASES: readonly string[] = [
  "Un entrenamiento a la vez. Eso es todo lo que necesitas hoy.",
  "La constancia le gana al talento cuando el talento no aparece.",
  "No tiene que ser perfecto. Tiene que ser hoy.",
  "Cada serie cuenta, aunque nadie la vea.",
  "Tu yo de la próxima semana te lo va a agradecer.",
  "Empieza con el calentamiento. El resto viene solo.",
  "Los días difíciles también suman. Sobre todo esos.",
  "Diez minutos son mejor que cero. Arranca y ve cómo te sientes.",
  "Lo importante no es la velocidad, es no detenerte.",
  "Hoy es buen día para superar tu marca de la semana pasada.",
  "Entrenar también es cuidarte la cabeza. Date ese espacio.",
  "Tu mejor competencia eres tú de hace un mes.",
  "La disciplina es elegir lo que quieres a largo plazo.",
  "Pequeños avances, todas las semanas. Así se construye.",
  "Respira, ajusta la técnica y dale. Tú puedes.",
  "El primer paso es llegar al gym. Ese ya lo conoces.",
  "No cuentes los días: haz que los días cuenten.",
  "Descansar también es parte del plan. Volver, también.",
  "Una buena sesión cambia todo el día.",
  "Lo que hoy te cuesta, en un mes te sale natural.",
  "Celebra cada avance, por pequeño que sea.",
  "Tu rutina te está esperando. Ve por ella.",
  "Fuerza es volver después de un mal día.",
  "Hazlo por cómo te vas a sentir al terminar.",
  "Sumar es sumar: una visita más esta semana ya es ganar.",
  "La energía que buscas aparece cuando empiezas a moverte.",
  "Hoy entrenas tú, mañana te lo agradece tu cuerpo.",
  "Cada repetición bien hecha es una victoria.",
  "Invita a un amigo: entrenar juntos se pasa volando.",
  "No hace falta motivación todos los días. Hace falta hábito.",
];

/** Small stable hash of a string (FNV-1a, 32-bit): spreads people over days and phrases. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** The phrase for `userId` in the week starting `weekStart` (stable for that pair). */
export function motivationPhrase(userId: string, weekStart: string): string {
  return MOTIVATION_PHRASES[stableHash(`${userId}:${weekStart}`) % MOTIVATION_PHRASES.length]!;
}
