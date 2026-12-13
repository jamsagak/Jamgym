/**
 * How-to guides for the seeded exercises, keyed by exercise name (see seed.ts).
 *
 * Images: free-exercise-db by yuhonas (https://github.com/yuhonas/free-exercise-db),
 * released into the public domain under the Unlicense. `ref` is the dataset entry
 * id; every id and its `0.jpg` (start) / `1.jpg` (end) image was checked against
 * dist/exercises.json and the hosted files. Spanish texts are our own.
 */
import type { ExerciseGuide } from "../domain/exerciseGuide";

interface GuideText {
  steps: string[];
  tips: string[];
  mistakes: string[];
}

/** A dataset entry with the usual start (0.jpg) and end (1.jpg) images. */
const guide = (ref: string, { steps, tips, mistakes }: GuideText): ExerciseGuide => ({
  guideRef: ref,
  guideImages: [`${ref}/0.jpg`, `${ref}/1.jpg`],
  instructions: steps,
  tips,
  commonMistakes: mistakes,
});

export const SEED_GUIDES: Record<string, ExerciseGuide> = {
  // Chest
  "Press de banca": guide("Barbell_Bench_Press_-_Medium_Grip", {
    steps: [
      "Acuéstate en el banco con los ojos bajo la barra y los pies firmes en el suelo.",
      "Agarra la barra algo más ancho que los hombros y junta las escápulas.",
      "Saca la barra del soporte y colócala sobre el pecho con los brazos extendidos.",
      "Baja controlando hasta rozar la parte baja del pecho, con los codos a unos 45°.",
      "Empuja hacia arriba hasta extender los brazos sin despegar la espalda alta del banco.",
    ],
    tips: [
      "Mantén las muñecas rectas, con la barra sobre el talón de la mano.",
      "Usa un compañero o los topes de seguridad cuando vayas pesado.",
    ],
    mistakes: [
      "Rebotar la barra en el pecho.",
      "Abrir los codos a 90°, que carga de más el hombro.",
      "Levantar los glúteos del banco para empujar más peso.",
    ],
  }),
  "Press inclinado con mancuernas": guide("Incline_Dumbbell_Press", {
    steps: [
      "Ajusta el banco a 30–45° y siéntate con una mancuerna sobre cada muslo.",
      "Acuéstate llevando las mancuernas a la altura del pecho, con las palmas hacia delante.",
      "Empuja hacia arriba y ligeramente hacia dentro hasta extender los brazos.",
      "Baja despacio hasta sentir el estiramiento en el pecho y repite.",
    ],
    tips: [
      "Junta las escápulas y mantén el pecho alto durante toda la serie.",
      "Una inclinación de 30° suele bastar para enfatizar la parte alta del pecho.",
    ],
    mistakes: [
      "Poner el banco demasiado vertical: se convierte en un press de hombros.",
      "Chocar las mancuernas arriba y perder la tensión.",
      "Bajar sin control y con los codos muy abiertos.",
    ],
  }),
  "Aperturas en polea": guide("Cable_Crossover", {
    steps: [
      "Coloca las poleas en alto y agarra un estribo con cada mano.",
      "Da un paso al frente, inclina un poco el torso y flexiona levemente los codos.",
      "Junta las manos delante del pecho describiendo un arco amplio.",
      "Aprieta el pecho un segundo y vuelve despacio hasta sentir el estiramiento.",
    ],
    tips: [
      "Mantén el mismo ángulo de codo en todo el recorrido: es un abrazo, no un press.",
      "Usa un peso que te permita controlar la vuelta.",
    ],
    mistakes: [
      "Doblar y estirar los codos, convirtiéndolo en un press.",
      "Dejar que el peso tire de los brazos hacia atrás de golpe.",
      "Encoger los hombros hacia las orejas.",
    ],
  }),
  Flexiones: guide("Pushups", {
    steps: [
      "Apoya las manos algo más abiertas que los hombros y extiende las piernas.",
      "Forma una línea recta de la cabeza a los talones apretando abdomen y glúteos.",
      "Baja el pecho hasta casi tocar el suelo, con los codos a unos 45° del cuerpo.",
      "Empuja el suelo hasta extender los brazos sin perder la línea del cuerpo.",
    ],
    tips: [
      "Si aún no puedes hacerlas completas, apoya las manos en un banco o las rodillas.",
      "Piensa en alejar el suelo de ti al subir.",
    ],
    mistakes: [
      "Dejar caer la cadera o levantarla en pico.",
      "Hacer medio recorrido.",
      "Adelantar la cabeza en lugar de bajar el pecho.",
    ],
  }),
  // Back
  "Peso muerto": guide("Barbell_Deadlift", {
    steps: [
      "Ponte con los pies a la anchura de la cadera y la barra sobre la mitad del pie.",
      "Flexiona cadera y rodillas y agarra la barra justo por fuera de las piernas.",
      "Pecho arriba, espalda neutra y brazos estirados: tensa el cuerpo antes de tirar.",
      "Empuja el suelo con las piernas y extiende la cadera, con la barra pegada al cuerpo.",
      "Termina de pie, sin hiperextender la espalda, y baja con el mismo camino.",
    ],
    tips: [
      "Inspira y aprieta el abdomen antes de cada repetición.",
      "La barra debe subir y bajar en línea recta, rozando las piernas.",
    ],
    mistakes: [
      "Redondear la zona lumbar.",
      "Subir primero la cadera y tirar solo con la espalda.",
      "Alejar la barra del cuerpo.",
    ],
  }),
  "Remo con barra": guide("Bent_Over_Barbell_Row", {
    steps: [
      "Toma la barra con agarre prono a la anchura de los hombros.",
      "Flexiona un poco las rodillas e inclina el torso hacia delante con la espalda recta.",
      "Tira de la barra hacia el abdomen llevando los codos hacia atrás.",
      "Aprieta las escápulas arriba y baja controlando hasta estirar los brazos.",
    ],
    tips: [
      "Mantén el torso fijo; el movimiento está en los brazos y las escápulas.",
      "Mira al suelo unos metros por delante para mantener el cuello neutro.",
    ],
    mistakes: [
      "Usar impulso de la cadera para subir la barra.",
      "Redondear la espalda.",
      "Incorporarse cada vez más a lo largo de la serie.",
    ],
  }),
  "Jalón al pecho": guide("Wide-Grip_Lat_Pulldown", {
    steps: [
      "Ajusta el rodillo para fijar los muslos y agarra la barra algo más ancho que los hombros.",
      "Siéntate con el pecho alto y una ligera inclinación hacia atrás.",
      "Tira de la barra hasta la parte alta del pecho llevando los codos hacia abajo.",
      "Sube controlando hasta estirar los brazos por completo.",
    ],
    tips: [
      "Inicia el movimiento bajando las escápulas, antes de doblar los codos.",
      "Piensa en llevar los codos a los bolsillos.",
    ],
    mistakes: [
      "Echarse muy atrás y balancearse para bajar la barra.",
      "Llevar la barra detrás de la nuca.",
      "No estirar los brazos arriba.",
    ],
  }),
  "Remo en polea baja": guide("Seated_Cable_Rows", {
    steps: [
      "Siéntate con los pies en la plataforma y las rodillas ligeramente flexionadas.",
      "Agarra el maneral con la espalda recta y los brazos estirados.",
      "Tira hacia el abdomen llevando los codos pegados al cuerpo.",
      "Junta las escápulas un segundo y vuelve despacio hasta estirar los brazos.",
    ],
    tips: [
      "El torso se queda casi quieto: no lo uses como palanca.",
      "Saca pecho al final del tirón.",
    ],
    mistakes: [
      "Balancear el torso adelante y atrás.",
      "Encoger los hombros hacia las orejas.",
      "Redondear la espalda al volver.",
    ],
  }),
  Dominadas: guide("Pullups", {
    steps: [
      "Cuélgate de la barra con agarre prono algo más ancho que los hombros.",
      "Activa las escápulas bajándolas y aprieta abdomen y glúteos.",
      "Tira hasta que la barbilla pase la barra, llevando los codos hacia abajo.",
      "Baja controlando hasta estirar los brazos casi por completo.",
    ],
    tips: [
      "Si aún no te salen, usa una banda elástica o una máquina asistida.",
      "Mantén las piernas quietas para no balancearte.",
    ],
    mistakes: [
      "Hacer medio recorrido sin estirar los brazos.",
      "Usar impulso con las piernas.",
      "Estirar el cuello para pasar la barbilla.",
    ],
  }),
  // Shoulders
  "Press militar": guide("Standing_Military_Press", {
    steps: [
      "De pie, con los pies a la anchura de la cadera, apoya la barra sobre la parte alta del pecho.",
      "Agarra la barra algo más ancho que los hombros, con los codos ligeramente adelantados.",
      "Aprieta glúteos y abdomen y empuja la barra en vertical por encima de la cabeza.",
      "Mete la cabeza bajo la barra arriba y baja controlando hasta el pecho.",
    ],
    tips: [
      "Aparta la cara hacia atrás al subir para que la barra suba recta.",
      "Bloquea el tronco como si fueras a recibir un golpe en el abdomen.",
    ],
    mistakes: [
      "Arquear mucho la zona lumbar.",
      "Empujar la barra hacia delante en lugar de hacia arriba.",
      "Ayudarse con las piernas.",
    ],
  }),
  "Elevaciones laterales": guide("Side_Lateral_Raise", {
    steps: [
      "De pie, con una mancuerna en cada mano a los lados del cuerpo.",
      "Flexiona un poco los codos e inclina el torso levemente hacia delante.",
      "Eleva los brazos hacia los lados hasta la altura de los hombros.",
      "Baja despacio sin dejar que las mancuernas toquen el cuerpo.",
    ],
    tips: [
      "Guía el movimiento con los codos, no con las manos.",
      "Es un ejercicio de peso ligero: prioriza el control.",
    ],
    mistakes: [
      "Balancear el cuerpo para subir el peso.",
      "Subir por encima de los hombros encogiendo el trapecio.",
      "Usar demasiado peso.",
    ],
  }),
  "Face pull": guide("Face_Pull", {
    steps: [
      "Coloca la polea a la altura de la cara con una cuerda y agárrala con las palmas hacia dentro.",
      "Da un paso atrás hasta tener los brazos estirados y el cable en tensión.",
      "Tira de la cuerda hacia la cara separando las manos y llevando los codos altos.",
      "Aprieta la parte posterior de los hombros y vuelve despacio.",
    ],
    tips: [
      "Termina con las manos a los lados de las orejas, como en una pose de doble bíceps.",
      "Usa poco peso: trabaja hombro posterior y manguito rotador.",
    ],
    mistakes: [
      "Tirar hacia el pecho con los codos bajos, como un remo.",
      "Echarse hacia atrás para mover más peso.",
      "Encoger los hombros.",
    ],
  }),
  "Press de hombros con mancuernas": guide("Dumbbell_Shoulder_Press", {
    steps: [
      "Siéntate en un banco con respaldo vertical y una mancuerna en cada mano.",
      "Sube las mancuernas a la altura de los hombros con las palmas hacia delante.",
      "Empuja hacia arriba hasta casi extender los brazos.",
      "Baja controlando hasta la altura de las orejas y repite.",
    ],
    tips: [
      "Mantén la espalda apoyada y el abdomen firme.",
      "Los antebrazos deben quedar verticales en todo momento.",
    ],
    mistakes: [
      "Arquear la espalda para empujar.",
      "Bajar muy poco las mancuernas.",
      "Chocar las mancuernas arriba.",
    ],
  }),
  // Arms
  "Curl con barra": guide("Barbell_Curl", {
    steps: [
      "De pie, agarra la barra con las palmas hacia arriba a la anchura de los hombros.",
      "Pega los codos a los costados y mantén el torso recto.",
      "Flexiona los codos y sube la barra hasta la altura del pecho.",
      "Aprieta el bíceps arriba y baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "Solo se mueven los antebrazos: los codos no avanzan.",
      "Baja en unos dos segundos para aprovechar la fase excéntrica.",
    ],
    mistakes: [
      "Balancear la espalda para subir la barra.",
      "Adelantar los codos al final del movimiento.",
      "No estirar los brazos abajo.",
    ],
  }),
  "Curl martillo": guide("Hammer_Curls", {
    steps: [
      "De pie, con una mancuerna en cada mano y las palmas mirándose entre sí.",
      "Pega los codos a los costados.",
      "Sube las mancuernas sin girar las muñecas hasta la altura de los hombros.",
      "Baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "Puedes alternar brazos para concentrarte en cada repetición.",
      "Mantén las muñecas firmes y en línea con el antebrazo.",
    ],
    mistakes: [
      "Balancear el cuerpo.",
      "Separar los codos del torso.",
      "Girar las palmas hacia arriba, que lo convierte en un curl normal.",
    ],
  }),
  "Extensión de tríceps con cuerda": guide("Triceps_Pushdown_-_Rope_Attachment", {
    steps: [
      "Coloca la cuerda en la polea alta y agárrala con las palmas enfrentadas.",
      "Pega los codos a los costados e inclina ligeramente el torso.",
      "Extiende los codos hacia abajo separando los extremos de la cuerda al final.",
      "Vuelve despacio hasta que los antebrazos queden algo por encima de la horizontal.",
    ],
    tips: [
      "Los codos son una bisagra fija: no los muevas hacia delante ni atrás.",
      "Aprieta el tríceps un segundo abajo.",
    ],
    mistakes: [
      "Usar el peso del cuerpo para empujar.",
      "Despegar los codos del cuerpo.",
      "Subir demasiado y perder la tensión.",
    ],
  }),
  Fondos: guide("Dips_-_Triceps_Version", {
    steps: [
      "Sujétate en las paralelas con los brazos extendidos y el cuerpo vertical.",
      "Baja flexionando los codos, pegados al cuerpo, hasta que formen unos 90°.",
      "Mantén el torso lo más vertical posible para enfatizar el tríceps.",
      "Empuja hasta extender los brazos sin bloquear de golpe.",
    ],
    tips: [
      "Usa una banda o la máquina asistida si aún no completas las repeticiones.",
      "Lleva los hombros abajo y atrás durante todo el ejercicio.",
    ],
    mistakes: [
      "Bajar demasiado y forzar la parte delantera del hombro.",
      "Abrir los codos hacia fuera.",
      "Balancear las piernas para subir.",
    ],
  }),
  "Press francés": guide("EZ-Bar_Skullcrusher", {
    steps: [
      "Acuéstate en un banco con la barra Z sobre el pecho y los brazos estirados.",
      "Inclina un poco los brazos hacia la cabeza y mantenlos fijos.",
      "Flexiona los codos y baja la barra hacia la frente o justo por detrás de la cabeza.",
      "Extiende los codos para volver arriba.",
    ],
    tips: [
      "Solo se mueven los antebrazos; los codos apuntan al techo.",
      "Empieza con poco peso: el codo es una articulación delicada.",
    ],
    mistakes: [
      "Abrir los codos hacia los lados.",
      "Convertirlo en un press moviendo los hombros.",
      "Bajar rápido y sin control cerca de la cara.",
    ],
  }),
  "Fondos en banco": guide("Bench_Dips", {
    steps: [
      "Siéntate en el borde de un banco y apoya las manos junto a la cadera.",
      "Adelanta los pies y saca la cadera del banco con los brazos estirados.",
      "Flexiona los codos hacia atrás y baja la cadera hasta unos 90°.",
      "Empuja con las manos hasta estirar los brazos.",
    ],
    tips: [
      "Mantén la espalda cerca del banco.",
      "Con las rodillas flexionadas es más fácil; con las piernas estiradas, más difícil.",
    ],
    mistakes: [
      "Bajar demasiado y forzar los hombros.",
      "Abrir los codos hacia fuera.",
      "Empujar con las piernas en lugar de con los brazos.",
    ],
  }),
  // Legs & glutes
  Sentadilla: guide("Barbell_Squat", {
    steps: [
      "Apoya la barra sobre la parte alta de la espalda, no sobre el cuello.",
      "Separa los pies a la anchura de los hombros con las puntas algo abiertas.",
      "Inspira, aprieta el abdomen y baja llevando la cadera atrás y las rodillas hacia fuera.",
      "Baja hasta que el muslo quede al menos paralelo al suelo con la espalda neutra.",
      "Empuja el suelo con todo el pie para subir.",
    ],
    tips: [
      "Las rodillas deben seguir la dirección de las puntas de los pies.",
      "Usa los topes de seguridad del rack cuando vayas pesado.",
    ],
    mistakes: [
      "Juntar las rodillas al subir.",
      "Levantar los talones del suelo.",
      "Redondear la espalda en la parte baja.",
    ],
  }),
  Prensa: guide("Leg_Press", {
    steps: [
      "Siéntate con la espalda y la cadera bien apoyadas en el respaldo.",
      "Coloca los pies en la plataforma a la anchura de los hombros.",
      "Quita los seguros y baja la plataforma flexionando las rodillas hacia el pecho.",
      "Empuja con todo el pie hasta casi extender las piernas.",
    ],
    tips: [
      "Baja solo hasta donde la cadera no se despegue del asiento.",
      "Vuelve a poner los seguros al terminar la serie.",
    ],
    mistakes: [
      "Bloquear las rodillas de golpe arriba.",
      "Despegar la zona lumbar del respaldo al bajar.",
      "Dejar que las rodillas se vayan hacia dentro.",
    ],
  }),
  Zancadas: guide("Dumbbell_Lunges", {
    steps: [
      "De pie, con una mancuerna en cada mano a los lados del cuerpo.",
      "Da un paso largo al frente con una pierna.",
      "Baja hasta que ambas rodillas formen unos 90°, sin que la de atrás toque el suelo.",
      "Empuja con el talón delantero para volver y repite con la otra pierna.",
    ],
    tips: [
      "Mantén el torso erguido y la mirada al frente.",
      "Si pierdes el equilibrio, separa un poco más los pies hacia los lados.",
    ],
    mistakes: [
      "Dar un paso demasiado corto.",
      "Dejar que la rodilla delantera se vaya hacia dentro.",
      "Inclinar el torso hacia delante.",
    ],
  }),
  "Extensión de cuádriceps": guide("Leg_Extensions", {
    steps: [
      "Ajusta la máquina para que la rodilla quede alineada con el eje y el rodillo sobre el tobillo.",
      "Siéntate con la espalda apoyada y agarra las asas.",
      "Extiende las piernas hasta casi estirarlas.",
      "Aprieta el cuádriceps un segundo y baja despacio.",
    ],
    tips: [
      "Controla especialmente la bajada.",
      "Mantén la cadera pegada al asiento.",
    ],
    mistakes: [
      "Dar patadas con impulso.",
      "Levantar la cadera del asiento.",
      "Dejar caer el peso de golpe.",
    ],
  }),
  "Curl femoral": guide("Lying_Leg_Curls", {
    steps: [
      "Acuéstate boca abajo en la máquina con el rodillo justo por encima de los talones.",
      "Alinea las rodillas con el eje de la máquina y agarra las asas.",
      "Flexiona las rodillas llevando los talones hacia los glúteos.",
      "Aprieta arriba y baja despacio hasta casi estirar las piernas.",
    ],
    tips: [
      "Mantén la cadera pegada al banco durante todo el movimiento.",
      "Baja en unos dos o tres segundos.",
    ],
    mistakes: [
      "Levantar la cadera para ayudarte.",
      "Hacer el movimiento con impulso.",
      "No completar el recorrido.",
    ],
  }),
  "Peso muerto rumano": guide("Romanian_Deadlift", {
    steps: [
      "De pie, con la barra en las manos a la altura de los muslos y los pies a la anchura de la cadera.",
      "Flexiona un poco las rodillas y mantenlas así.",
      "Lleva la cadera hacia atrás y baja la barra pegada a las piernas con la espalda recta.",
      "Baja hasta sentir el estiramiento en los isquios (por debajo de las rodillas) y vuelve extendiendo la cadera.",
    ],
    tips: [
      "Es una bisagra de cadera, no una sentadilla.",
      "Aprieta los glúteos al subir.",
    ],
    mistakes: [
      "Redondear la espalda para bajar más.",
      "Doblar demasiado las rodillas.",
      "Alejar la barra de las piernas.",
    ],
  }),
  "Elevación de talones": guide("Standing_Calf_Raises", {
    steps: [
      "Colócate en la máquina con los hombros bajo los apoyos y las puntas sobre el borde.",
      "Deja bajar los talones hasta sentir el estiramiento en los gemelos.",
      "Sube de puntillas lo más alto posible.",
      "Aguanta un segundo arriba y baja despacio.",
    ],
    tips: [
      "Mantén las rodillas casi estiradas pero sin bloquear.",
      "Haz una pausa abajo para evitar el rebote.",
    ],
    mistakes: [
      "Rebotar y acortar el recorrido.",
      "Doblar las rodillas para ayudarte.",
      "Ir demasiado rápido.",
    ],
  }),
  "Hip thrust": guide("Barbell_Hip_Thrust", {
    steps: [
      "Siéntate en el suelo con la parte alta de la espalda apoyada en un banco.",
      "Coloca la barra sobre la cadera, con una almohadilla, y flexiona las rodillas con los pies en el suelo.",
      "Empuja con los talones y eleva la cadera hasta alinear tronco y muslos.",
      "Aprieta los glúteos un segundo arriba y baja controlando.",
    ],
    tips: [
      "Arriba, las espinillas deben quedar verticales.",
      "Mete un poco la barbilla y mira al frente, no al techo.",
    ],
    mistakes: [
      "Arquear la zona lumbar en lugar de extender la cadera.",
      "Empujar con las puntas de los pies.",
      "Hacer medio recorrido.",
    ],
  }),
  // Core
  Plancha: guide("Plank", {
    steps: [
      "Apoya los antebrazos en el suelo con los codos bajo los hombros.",
      "Estira las piernas y apóyate en las puntas de los pies.",
      "Forma una línea recta de la cabeza a los talones apretando abdomen y glúteos.",
      "Mantén la posición respirando con normalidad durante el tiempo marcado.",
    ],
    tips: [
      "Mejor 20 segundos perfectos que 60 con mala postura.",
      "Imagina que acercas los codos a los pies para activar más el abdomen.",
    ],
    mistakes: [
      "Dejar caer la cadera.",
      "Subir la cadera en pico.",
      "Contener la respiración.",
    ],
  }),
  "Crunch en polea": guide("Cable_Crunch", {
    steps: [
      "Arrodíllate frente a la polea alta y agarra la cuerda a los lados de la cabeza.",
      "Lleva la cadera ligeramente atrás y mantenla fija.",
      "Flexiona el tronco llevando los codos hacia los muslos, redondeando la espalda.",
      "Vuelve despacio hasta estirar el abdomen.",
    ],
    tips: [
      "El movimiento sale del abdomen, no de la cadera.",
      "Exhala al bajar.",
    ],
    mistakes: [
      "Sentarse sobre los talones moviendo la cadera.",
      "Tirar con los brazos.",
      "Usar tanto peso que pierdes el control.",
    ],
  }),
  // Home / bodyweight friendly
  "Remo a una mano con mancuerna": guide("One-Arm_Dumbbell_Row", {
    steps: [
      "Apoya una mano y la rodilla del mismo lado en un banco, con la espalda recta.",
      "Sujeta la mancuerna con la otra mano y el brazo estirado.",
      "Tira de la mancuerna hacia la cadera llevando el codo pegado al cuerpo.",
      "Baja controlando hasta estirar el brazo y repite; luego cambia de lado.",
    ],
    tips: [
      "Piensa en llevar el codo hacia el bolsillo trasero.",
      "Mantén los hombros paralelos al suelo.",
    ],
    mistakes: [
      "Girar el torso para subir la mancuerna.",
      "Redondear la espalda.",
      "Tirar con el bíceps en lugar de con la espalda.",
    ],
  }),
  "Sentadilla goblet": guide("Goblet_Squat", {
    steps: [
      "Sujeta una mancuerna (o kettlebell) en vertical pegada al pecho.",
      "Separa los pies a la anchura de los hombros con las puntas algo abiertas.",
      "Baja entre las piernas manteniendo el pecho alto y la espalda recta.",
      "Llega lo más abajo posible sin despegar los talones y sube empujando el suelo.",
    ],
    tips: [
      "Usa los codos para empujar las rodillas hacia fuera abajo.",
      "Es ideal para aprender la técnica de la sentadilla.",
    ],
    mistakes: [
      "Separar el peso del pecho.",
      "Levantar los talones.",
      "Dejar que las rodillas se vayan hacia dentro.",
    ],
  }),
  "Peso muerto rumano con mancuernas": guide("Stiff-Legged_Dumbbell_Deadlift", {
    steps: [
      "De pie, con una mancuerna en cada mano delante de los muslos.",
      "Flexiona un poco las rodillas y mantenlas así.",
      "Lleva la cadera atrás y baja las mancuernas pegadas a las piernas con la espalda recta.",
      "Baja hasta notar el estiramiento en los isquios y vuelve extendiendo la cadera.",
    ],
    tips: [
      "Mantén las mancuernas cerca de las piernas en todo el recorrido.",
      "Aprieta los glúteos al subir.",
    ],
    mistakes: [
      "Redondear la espalda.",
      "Convertirlo en una sentadilla doblando mucho las rodillas.",
      "Bajar más allá de lo que permite tu flexibilidad.",
    ],
  }),
  "Sentadilla con peso corporal": guide("Bodyweight_Squat", {
    steps: [
      "De pie, con los pies a la anchura de los hombros y los brazos al frente.",
      "Lleva la cadera atrás y abajo como si te sentaras en una silla.",
      "Baja hasta que los muslos queden paralelos al suelo con el pecho alto.",
      "Sube empujando con todo el pie.",
    ],
    tips: [
      "Mantén el peso repartido en todo el pie, no solo en las puntas.",
      "Si te cuesta, baja hasta una silla y levántate.",
    ],
    mistakes: [
      "Juntar las rodillas.",
      "Levantar los talones.",
      "Inclinar demasiado el torso hacia delante.",
    ],
  }),
  "Puente de glúteo": guide("Butt_Lift_Bridge", {
    steps: [
      "Acuéstate boca arriba con las rodillas flexionadas y los pies apoyados cerca de los glúteos.",
      "Deja los brazos a los lados con las palmas hacia abajo.",
      "Empuja con los talones y eleva la cadera hasta alinear hombros, cadera y rodillas.",
      "Aprieta los glúteos un segundo y baja despacio.",
    ],
    tips: [
      "Para hacerlo más difícil, hazlo a una pierna o con peso sobre la cadera.",
      "Mantén el abdomen firme.",
    ],
    mistakes: [
      "Arquear la zona lumbar al subir.",
      "Empujar con las puntas de los pies.",
      "Bajar de golpe.",
    ],
  }),
  "Remo invertido": guide("Inverted_Row", {
    steps: [
      "Colócate bajo una barra fija a la altura de la cadera (o una mesa firme).",
      "Agárrala algo más ancho que los hombros y cuélgate con el cuerpo recto y los talones apoyados.",
      "Tira del pecho hacia la barra juntando las escápulas.",
      "Baja controlando hasta estirar los brazos.",
    ],
    tips: [
      "Cuanto más horizontal esté el cuerpo, más difícil.",
      "Flexiona las rodillas para hacerlo más fácil.",
    ],
    mistakes: [
      "Dejar caer la cadera.",
      "Adelantar la cabeza hacia la barra.",
      "Hacer medio recorrido.",
    ],
  }),
  // Cardio (the outdoor walk uses the closest outdoor image: trail running/walking)
  "Caminata al aire libre": guide("Trail_Running_Walking", {
    steps: [
      "Elige un recorrido seguro y un calzado cómodo con buena sujeción.",
      "Empieza 5 minutos a ritmo suave para calentar.",
      "Camina con el torso erguido, la mirada al frente y braceo natural.",
      "Mantén un ritmo en el que puedas hablar pero no cantar, y baja el ritmo al final.",
    ],
    tips: [
      "Lleva agua si vas a caminar más de 30 minutos o hace calor.",
      "En cuestas, acorta el paso.",
    ],
    mistakes: [
      "Salir demasiado rápido y no poder mantener el ritmo.",
      "Mirar al suelo con los hombros encogidos.",
      "Usar calzado sin sujeción.",
    ],
  }),
  "Caminata en cinta": guide("Walking_Treadmill", {
    steps: [
      "Súbete con la cinta parada y engancha la llave de seguridad a la ropa.",
      "Empieza a velocidad baja y ve subiendo hasta un ritmo cómodo.",
      "Camina erguido en el centro de la cinta con braceo natural.",
      "Si usas inclinación, súbela poco a poco y baja el ritmo al final.",
    ],
    tips: [
      "Cambia una sola variable cada vez: velocidad, inclinación o duración.",
      "Usa las barras solo para subir y bajar.",
    ],
    mistakes: [
      "Agarrarse a las barras con inclinación alta.",
      "Caminar pegado al frontal de la cinta.",
      "Bajarse con la cinta en marcha.",
    ],
  }),
  "Correr en cinta": guide("Running_Treadmill", {
    steps: [
      "Engancha la llave de seguridad y calienta 5 minutos caminando.",
      "Sube la velocidad poco a poco hasta tu ritmo de carrera.",
      "Corre con pasos cortos, apoyando el pie bajo el cuerpo, y el torso erguido.",
      "Termina con unos minutos caminando para volver a la calma.",
    ],
    tips: [
      "Un 1 % de inclinación se parece más a correr en la calle.",
      "Respira de forma rítmica y relaja los hombros.",
    ],
    mistakes: [
      "Dar zancadas demasiado largas apoyando de talón muy por delante.",
      "Mirar los pies.",
      "Empezar a correr sin calentar.",
    ],
  }),
  "Bicicleta estática": guide("Bicycling_Stationary", {
    steps: [
      "Ajusta el sillín a la altura de la cadera estando de pie junto a la bici.",
      "Siéntate: abajo, la rodilla debe quedar casi estirada.",
      "Pedalea 5 minutos suave para calentar y luego sube la resistencia.",
      "Mantén el tronco estable y relaja los hombros; termina con pedaleo suave.",
    ],
    tips: [
      "Ajusta la resistencia para mantener unas 70–90 pedaladas por minuto.",
      "Alinea las rodillas con los pies.",
    ],
    mistakes: [
      "Llevar el sillín demasiado bajo, que carga las rodillas.",
      "Balancear la cadera sobre el sillín.",
      "Pedalear sin resistencia y rebotar.",
    ],
  }),
  "Elíptica": guide("Elliptical_Trainer", {
    steps: [
      "Súbete con los pies bien apoyados en los pedales y agarra las asas.",
      "Empieza a pedalear suave y elige la resistencia.",
      "Empuja y tira de las asas coordinando brazos y piernas.",
      "Mantén el torso erguido y termina con unos minutos suaves.",
    ],
    tips: [
      "Apoya todo el pie para repartir la carga.",
      "Pedalear hacia atrás de vez en cuando cambia el estímulo.",
    ],
    mistakes: [
      "Apoyarse demasiado en las asas.",
      "Ir de puntillas.",
      "Encorvarse hacia delante.",
    ],
  }),

  // -------------------------------------------------------------------------
  // Library: machines, cables and common variations
  // -------------------------------------------------------------------------

  // Chest
  "Press de pecho en máquina": guide("Leverage_Chest_Press", {
    steps: [
      "Ajusta el asiento para que las asas queden a la altura de la mitad del pecho.",
      "Siéntate con la espalda apoyada en el respaldo y los pies firmes en el suelo.",
      "Agarra las asas y empuja hacia delante hasta extender los brazos sin bloquear los codos.",
      "Vuelve despacio hasta sentir el estiramiento en el pecho, sin que las placas choquen.",
    ],
    tips: [
      "Mantén las escápulas juntas y el pecho alto durante toda la serie.",
      "Es una buena opción para acercarte al fallo con seguridad, sin necesidad de compañero.",
    ],
    mistakes: [
      "Despegar la espalda del respaldo para empujar.",
      "Colocar el asiento tan bajo que las asas quedan a la altura del cuello.",
      "Dejar caer el peso de golpe en la vuelta.",
    ],
  }),
  "Press inclinado en máquina": guide("Leverage_Incline_Chest_Press", {
    steps: [
      "Ajusta el asiento para que las asas queden a la altura de la parte alta del pecho.",
      "Apoya la espalda en el respaldo inclinado y agarra las asas.",
      "Empuja hacia arriba y al frente hasta casi extender los brazos.",
      "Baja controlando hasta notar el estiramiento en el pecho y repite.",
    ],
    tips: [
      "Lleva los codos un poco por debajo de la línea de los hombros.",
      "Exhala al empujar y toma aire al bajar.",
    ],
    mistakes: [
      "Encoger los hombros hacia las orejas.",
      "Bloquear los codos de golpe arriba.",
      "Hacer medio recorrido con demasiado peso.",
    ],
  }),
  "Press inclinado con barra": guide("Barbell_Incline_Bench_Press_-_Medium_Grip", {
    steps: [
      "Ajusta el banco a 30–45° y acuéstate con los ojos bajo la barra.",
      "Agarra la barra algo más ancho que los hombros y junta las escápulas.",
      "Saca la barra y colócala sobre la parte alta del pecho con los brazos extendidos.",
      "Baja controlando hasta rozar la parte alta del pecho.",
      "Empuja hacia arriba hasta extender los brazos sin despegar la espalda del banco.",
    ],
    tips: [
      "Mantén los pies firmes y las muñecas rectas.",
      "Usa topes de seguridad o un compañero cuando vayas pesado.",
    ],
    mistakes: [
      "Rebotar la barra en el pecho.",
      "Bajar la barra hacia el abdomen, como en el press plano.",
      "Arquear tanto la espalda que el ejercicio se vuelve plano.",
    ],
  }),
  "Press de banca con mancuernas": guide("Dumbbell_Bench_Press", {
    steps: [
      "Siéntate en el banco con una mancuerna sobre cada muslo.",
      "Acuéstate llevando las mancuernas a los lados del pecho, con las palmas hacia delante.",
      "Empuja hacia arriba hasta extender los brazos, acercando un poco las mancuernas.",
      "Baja despacio hasta sentir el estiramiento en el pecho y repite.",
    ],
    tips: [
      "Junta las escápulas y mantén los pies firmes en el suelo.",
      "Para terminar, apoya las mancuernas en los muslos al incorporarte, no las sueltes a los lados.",
    ],
    mistakes: [
      "Abrir los codos a 90°, que carga de más el hombro.",
      "Chocar las mancuernas arriba y perder la tensión.",
      "Bajar sin control.",
    ],
  }),
  "Aperturas con mancuernas": guide("Dumbbell_Flyes", {
    steps: [
      "Acuéstate en un banco plano con las mancuernas sobre el pecho y las palmas enfrentadas.",
      "Flexiona ligeramente los codos y mantén ese ángulo todo el ejercicio.",
      "Abre los brazos en arco hasta sentir el estiramiento en el pecho.",
      "Vuelve a juntar las mancuernas sobre el pecho con el mismo arco.",
    ],
    tips: [
      "Piensa en abrazar un árbol: el movimiento sale del hombro, no del codo.",
      "Usa un peso moderado; aquí importa el control.",
    ],
    mistakes: [
      "Estirar del todo los codos, que carga la articulación.",
      "Bajar demasiado y forzar el hombro.",
      "Convertirlo en un press doblando y estirando los codos.",
    ],
  }),
  Contractora: guide("Butterfly", {
    steps: [
      "Ajusta el asiento para que los brazos queden paralelos al suelo al agarrar las asas.",
      "Siéntate con la espalda apoyada y los codos ligeramente flexionados.",
      "Junta las asas delante del pecho apretando el pecho un segundo.",
      "Vuelve despacio hasta sentir el estiramiento, sin dejar que el peso descanse.",
    ],
    tips: [
      "Mantén los hombros bajos y el pecho alto.",
      "Controla la vuelta: es la parte que más estira el pecho.",
    ],
    mistakes: [
      "Despegar la espalda del respaldo.",
      "Abrir demasiado y forzar el hombro.",
      "Hacer el movimiento con impulso.",
    ],
  }),

  // Back
  "Remo sentado en máquina": guide("Leverage_Iso_Row", {
    steps: [
      "Ajusta el asiento para que las asas queden a la altura del pecho y apoya el pecho en el soporte.",
      "Agarra las asas con los brazos estirados.",
      "Tira de las asas hacia el torso llevando los codos hacia atrás y juntando las escápulas.",
      "Haz una breve pausa y vuelve despacio hasta estirar los brazos.",
    ],
    tips: [
      "Inicia el movimiento juntando las escápulas, no doblando los brazos.",
      "Mantén el pecho pegado al soporte durante toda la serie.",
    ],
    mistakes: [
      "Echar el torso hacia atrás para mover más peso.",
      "Encoger los hombros hacia las orejas.",
      "Soltar el peso de golpe en la vuelta.",
    ],
  }),
  "Jalón agarre cerrado": guide("Close-Grip_Front_Lat_Pulldown", {
    steps: [
      "Ajusta el rodillo para fijar los muslos y agarra la barra con las manos a la anchura de los hombros o algo menos.",
      "Siéntate con el pecho alto y una ligera inclinación hacia atrás.",
      "Tira de la barra hacia la parte alta del pecho llevando los codos hacia abajo.",
      "Aprieta la espalda un segundo y sube despacio hasta estirar los brazos.",
    ],
    tips: [
      "Piensa en llevar los codos a los bolsillos.",
      "Con agarre de triángulo (V) el movimiento es el mismo.",
    ],
    mistakes: [
      "Balancear el torso hacia atrás para bajar la barra.",
      "Tirar solo con los brazos.",
      "Subir de golpe y perder la tensión.",
    ],
  }),
  "Jalón con brazos rectos": guide("Straight-Arm_Pulldown", {
    steps: [
      "Coloca una barra recta en la polea alta y agárrala con las manos a la anchura de los hombros.",
      "Da un paso atrás e inclina un poco el torso con los brazos casi estirados.",
      "Baja la barra en arco hasta los muslos sin doblar los codos.",
      "Aprieta los dorsales y vuelve despacio hasta la altura de la cabeza.",
    ],
    tips: [
      "Mantén el abdomen firme para que el torso no se mueva.",
      "También puedes hacerlo con cuerda.",
    ],
    mistakes: [
      "Doblar los codos y convertirlo en un jalón de tríceps.",
      "Balancear el cuerpo para bajar la barra.",
      "Encoger los hombros.",
    ],
  }),
  "Dominada asistida": guide("Band_Assisted_Pull-Up", {
    steps: [
      "Pasa una banda elástica por la barra de dominadas y apoya una rodilla o un pie en el lazo (en la máquina, arrodíllate en la plataforma).",
      "Agarra la barra algo más ancho que los hombros con las palmas hacia delante.",
      "Tira hacia arriba llevando los codos hacia el cuerpo hasta pasar la barbilla por encima de la barra.",
      "Baja despacio hasta estirar los brazos y repite.",
    ],
    tips: [
      "Progresa usando una banda más fina o menos contrapeso en la máquina.",
      "Empieza cada repetición bajando los hombros, lejos de las orejas.",
    ],
    mistakes: [
      "Dejarse caer de golpe al bajar.",
      "Hacer medio recorrido.",
      "Balancear las piernas para subir.",
    ],
  }),
  "Dominadas supinas": guide("Chin-Up", {
    steps: [
      "Cuélgate de la barra con las palmas hacia ti y las manos a la anchura de los hombros.",
      "Aprieta el abdomen y baja los hombros, lejos de las orejas.",
      "Tira hasta pasar la barbilla por encima de la barra, llevando los codos hacia el cuerpo.",
      "Baja controlando hasta estirar los brazos.",
    ],
    tips: [
      "Este agarre implica más el bíceps que la dominada prona.",
      "Si aún no llegas a las repeticiones, usa una banda de asistencia.",
    ],
    mistakes: [
      "Balancearse o patalear para subir.",
      "No estirar los brazos abajo.",
      "Adelantar la cabeza para llegar a la barra.",
    ],
  }),
  "Remo con mancuernas en banco inclinado": guide("Dumbbell_Incline_Row", {
    steps: [
      "Ajusta un banco a unos 30–45° y acuéstate boca abajo con el pecho apoyado.",
      "Deja colgar una mancuerna en cada mano con las palmas enfrentadas.",
      "Tira de las mancuernas hacia los lados del cuerpo juntando las escápulas.",
      "Haz una pausa arriba y baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "El banco sostiene el torso, así que no carga la zona lumbar.",
      "Mantén el cuello neutro, mirando hacia abajo.",
    ],
    mistakes: [
      "Despegar el pecho del banco para subir más peso.",
      "Encoger los hombros en lugar de llevar los codos atrás.",
      "Bajar de golpe.",
    ],
  }),
  "Remo en T": guide("T-Bar_Row_with_Handle", {
    steps: [
      "Fija un extremo de la barra en una esquina o soporte y carga el otro extremo.",
      "Colócate sobre la barra, flexiona rodillas y cadera y agarra el asa con la espalda recta.",
      "Con el torso inclinado y fijo, tira del peso hacia la parte alta del abdomen.",
      "Aprieta las escápulas y baja controlando hasta estirar los brazos.",
    ],
    tips: [
      "Usa discos pequeños para que el recorrido sea más largo.",
      "Mantén el pecho arriba y el abdomen firme.",
    ],
    mistakes: [
      "Redondear la espalda.",
      "Usar impulso de piernas y cadera para subir el peso.",
      "Incorporarse cada vez más durante la serie.",
    ],
  }),
  Hiperextensiones: guide("Hyperextensions_Back_Extensions", {
    steps: [
      "Colócate boca abajo en el banco de hiperextensiones con los tobillos bajo los rodillos.",
      "Ajusta el apoyo para que la cadera quede libre y puedas doblarte por la cintura.",
      "Cruza los brazos sobre el pecho y baja el torso con la espalda recta.",
      "Sube contrayendo glúteos y zona lumbar hasta quedar en línea con las piernas.",
    ],
    tips: [
      "Para progresar, sujeta un disco contra el pecho.",
      "Haz el movimiento lento y controlado.",
    ],
    mistakes: [
      "Subir por encima de la línea del cuerpo y arquear la espalda.",
      "Hacerlo con impulso.",
      "Redondear la espalda al bajar.",
    ],
  }),
  "Encogimientos con mancuernas": guide("Dumbbell_Shrug", {
    steps: [
      "De pie, sujeta una mancuerna en cada mano a los lados del cuerpo.",
      "Con los brazos estirados, sube los hombros hacia las orejas lo más alto que puedas.",
      "Aguanta un segundo arriba.",
      "Baja despacio hasta estirar los trapecios.",
    ],
    tips: [
      "Sube en vertical; no hace falta girar los hombros.",
      "Mantén la cabeza neutra, sin adelantar el cuello.",
    ],
    mistakes: [
      "Doblar los codos para ayudarte.",
      "Rotar los hombros en círculo.",
      "Hacer repeticiones cortas y rápidas.",
    ],
  }),

  // Shoulders
  "Press de hombros en máquina": guide("Leverage_Shoulder_Press", {
    steps: [
      "Ajusta el asiento para que las asas queden a la altura de los hombros.",
      "Siéntate con la espalda apoyada y agarra las asas con las palmas hacia delante.",
      "Empuja hacia arriba hasta casi extender los brazos.",
      "Baja controlando hasta la altura de los hombros y repite.",
    ],
    tips: [
      "Mantén el abdomen firme y la espalda pegada al respaldo.",
      "No hace falta bloquear los codos arriba.",
    ],
    mistakes: [
      "Arquear la zona lumbar para empujar.",
      "Bajar tan poco que el recorrido queda a medias.",
      "Encoger los hombros.",
    ],
  }),
  "Pájaros con mancuernas": guide("Reverse_Flyes", {
    steps: [
      "Sujeta una mancuerna en cada mano e inclina el torso hacia delante con la espalda recta.",
      "Deja colgar las mancuernas bajo el pecho con los codos ligeramente flexionados.",
      "Abre los brazos hacia los lados hasta la altura de los hombros.",
      "Baja despacio a la posición inicial.",
    ],
    tips: [
      "Usa poco peso: trabaja el deltoides posterior, un músculo pequeño.",
      "Puedes apoyar el pecho en un banco inclinado para no cargar la espalda.",
    ],
    mistakes: [
      "Juntar las escápulas de más y convertirlo en un remo.",
      "Balancear el torso para subir las mancuernas.",
      "Redondear la espalda.",
    ],
  }),
  "Pájaros en máquina": guide("Reverse_Machine_Flyes", {
    steps: [
      "Coloca las asas en la posición trasera y ajusta el asiento para que queden a la altura de los hombros.",
      "Siéntate mirando al respaldo, con el pecho apoyado, y agarra las asas.",
      "Abre los brazos hacia atrás en arco, con los codos ligeramente flexionados.",
      "Vuelve despacio hasta que las asas casi se junten.",
    ],
    tips: [
      "El movimiento sale del hombro; los brazos no se doblan.",
      "Haz una pausa breve atrás para notar el deltoides posterior.",
    ],
    mistakes: [
      "Despegar el pecho del soporte.",
      "Usar demasiado peso y encoger los hombros.",
      "Dejar que el peso vuelva de golpe.",
    ],
  }),
  "Elevaciones frontales": guide("Front_Dumbbell_Raise", {
    steps: [
      "De pie, sujeta una mancuerna en cada mano delante de los muslos.",
      "Con los codos ligeramente flexionados, sube los brazos al frente hasta la altura de los hombros.",
      "Aguanta un instante arriba.",
      "Baja despacio a la posición inicial.",
    ],
    tips: [
      "Puedes alternar brazos para controlar mejor el movimiento.",
      "Mantén el abdomen firme para no balancear el cuerpo.",
    ],
    mistakes: [
      "Subir por encima de los hombros.",
      "Echarse hacia atrás para subir el peso.",
      "Bajar los brazos de golpe.",
    ],
  }),
  "Remo al mentón": guide("Upright_Barbell_Row", {
    steps: [
      "De pie, agarra la barra con las palmas hacia ti y las manos a la anchura de los hombros.",
      "Con la barra pegada al cuerpo, súbela llevando los codos hacia arriba y hacia fuera.",
      "Para cuando los codos lleguen a la altura de los hombros.",
      "Baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "Un agarre algo más ancho suele ser más cómodo para el hombro.",
      "Los codos siempre van por encima de las muñecas.",
    ],
    mistakes: [
      "Subir los codos por encima de los hombros si notas molestias.",
      "Balancear el cuerpo.",
      "Agarrar la barra demasiado estrecho.",
    ],
  }),
  "Press Arnold": guide("Arnold_Dumbbell_Press", {
    steps: [
      "Siéntate con la espalda apoyada y sujeta las mancuernas delante del pecho con las palmas hacia ti.",
      "Empuja hacia arriba mientras giras las muñecas para que las palmas acaben mirando al frente.",
      "Extiende los brazos sobre la cabeza sin bloquear los codos.",
      "Baja deshaciendo el giro hasta la posición inicial.",
    ],
    tips: [
      "Haz el giro de forma fluida durante la subida.",
      "Usa algo menos de peso que en el press de hombros normal.",
    ],
    mistakes: [
      "Arquear la zona lumbar.",
      "Girar las muñecas de golpe al final.",
      "Bajar demasiado rápido.",
    ],
  }),

  // Arms
  "Curl en polea": guide("Standing_Biceps_Cable_Curl", {
    steps: [
      "Coloca una barra en la polea baja y agárrala con las palmas hacia arriba a la anchura de los hombros.",
      "De pie, con el torso erguido, pega los codos a los costados.",
      "Sube la barra doblando los codos hasta contraer el bíceps.",
      "Baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "La polea mantiene la tensión en todo el recorrido: controla la bajada.",
      "Solo se mueven los antebrazos.",
    ],
    mistakes: [
      "Adelantar los codos al subir.",
      "Balancear el torso.",
      "No estirar del todo los brazos abajo.",
    ],
  }),
  "Curl predicador": guide("Preacher_Curl", {
    steps: [
      "Siéntate en el banco Scott con la parte trasera de los brazos apoyada en el cojín.",
      "Agarra la barra con las palmas hacia arriba y los brazos casi estirados.",
      "Sube la barra doblando los codos hasta que los antebrazos queden casi verticales.",
      "Baja despacio hasta casi estirar los brazos.",
    ],
    tips: [
      "La barra Z suele ser más cómoda para las muñecas.",
      "No bloquees del todo los codos abajo para proteger la articulación.",
    ],
    mistakes: [
      "Despegar los brazos del cojín.",
      "Dejar caer el peso al bajar.",
      "Levantar los hombros para ayudarte.",
    ],
  }),
  "Curl concentrado": guide("Concentration_Curls", {
    steps: [
      "Siéntate en un banco con las piernas abiertas y una mancuerna en una mano.",
      "Apoya la parte trasera del brazo en la cara interna del muslo, con el brazo estirado.",
      "Sube la mancuerna hacia el hombro doblando solo el codo.",
      "Aprieta el bíceps arriba y baja despacio. Termina las repeticiones y cambia de brazo.",
    ],
    tips: [
      "Mantén el brazo fijo contra el muslo durante todo el movimiento.",
      "Gira un poco el meñique hacia arriba al final para contraer más.",
    ],
    mistakes: [
      "Mover el torso para subir la mancuerna.",
      "Hacer medio recorrido.",
      "Bajar de golpe.",
    ],
  }),
  "Curl inclinado con mancuernas": guide("Incline_Dumbbell_Curl", {
    steps: [
      "Ajusta un banco a unos 45° y siéntate con la espalda apoyada.",
      "Deja colgar los brazos con una mancuerna en cada mano y las palmas hacia delante.",
      "Sube las mancuernas doblando los codos, sin moverlos hacia delante.",
      "Baja despacio hasta estirar del todo los brazos.",
    ],
    tips: [
      "La inclinación estira más el bíceps: usa menos peso que de pie.",
      "Mantén los hombros apoyados en el respaldo.",
    ],
    mistakes: [
      "Adelantar los codos al subir.",
      "Despegar la cabeza y los hombros del banco.",
      "Recortar el recorrido abajo.",
    ],
  }),
  "Curl con mancuernas": guide("Dumbbell_Bicep_Curl", {
    steps: [
      "De pie, sujeta una mancuerna en cada mano con los brazos estirados y las palmas hacia delante.",
      "Pega los codos a los costados.",
      "Sube las mancuernas doblando los codos hasta contraer el bíceps.",
      "Baja despacio hasta estirar los brazos.",
    ],
    tips: [
      "Puedes alternar brazos si te cuesta mantener la técnica.",
      "Exhala al subir y toma aire al bajar.",
    ],
    mistakes: [
      "Balancear el cuerpo para subir el peso.",
      "Separar los codos del cuerpo.",
      "Bajar sin control.",
    ],
  }),
  "Extensión de tríceps con barra": guide("Triceps_Pushdown", {
    steps: [
      "Coloca una barra recta o en V en la polea alta y agárrala con las palmas hacia abajo.",
      "Pega los codos a los costados con el torso ligeramente inclinado.",
      "Empuja la barra hacia abajo hasta estirar los brazos.",
      "Sube despacio hasta que los antebrazos queden paralelos al suelo.",
    ],
    tips: [
      "Solo se mueven los antebrazos; los codos no se despegan.",
      "Aprieta el tríceps un segundo abajo.",
    ],
    mistakes: [
      "Separar los codos del cuerpo.",
      "Echar el cuerpo encima de la barra para bajar más peso.",
      "Subir las manos por encima del pecho.",
    ],
  }),
  "Extensión de tríceps sobre la cabeza": guide("Standing_Dumbbell_Triceps_Extension", {
    steps: [
      "De pie o sentado, sujeta una mancuerna con las dos manos por encima de la cabeza.",
      "Con los codos apuntando al frente, baja la mancuerna por detrás de la cabeza.",
      "Baja hasta sentir el estiramiento del tríceps.",
      "Extiende los brazos para volver arriba, moviendo solo los antebrazos.",
    ],
    tips: [
      "Mantén el abdomen firme para no arquear la espalda.",
      "Sujeta la mancuerna por el disco superior, con las palmas hacia arriba.",
    ],
    mistakes: [
      "Abrir mucho los codos.",
      "Arquear la zona lumbar.",
      "Bajar tan rápido que la mancuerna rebota.",
    ],
  }),
  "Patada de tríceps": guide("Tricep_Dumbbell_Kickback", {
    steps: [
      "Apoya una mano y una rodilla en un banco, con la espalda recta y una mancuerna en la otra mano.",
      "Sube el codo hasta que el brazo quede pegado al cuerpo y paralelo al suelo.",
      "Extiende el codo llevando la mancuerna hacia atrás hasta estirar el brazo.",
      "Vuelve despacio hasta que el antebrazo cuelgue en vertical. Al terminar, cambia de brazo.",
    ],
    tips: [
      "El brazo queda fijo; solo se mueve el antebrazo.",
      "Usa poco peso y aprieta arriba.",
    ],
    mistakes: [
      "Balancear la mancuerna con impulso.",
      "Dejar caer el codo durante la serie.",
      "Redondear la espalda.",
    ],
  }),
  "Press de banca agarre cerrado": guide("Close-Grip_Barbell_Bench_Press", {
    steps: [
      "Acuéstate en el banco y agarra la barra con las manos a la anchura de los hombros.",
      "Saca la barra y colócala sobre el pecho con los brazos extendidos.",
      "Baja la barra hacia la parte baja del pecho con los codos pegados al cuerpo.",
      "Empuja hasta extender los brazos.",
    ],
    tips: [
      "No hace falta juntar mucho las manos: a la anchura de los hombros basta.",
      "Mantén las muñecas rectas sobre los codos.",
    ],
    mistakes: [
      "Agarrar la barra demasiado estrecho, que fuerza las muñecas.",
      "Abrir los codos hacia fuera.",
      "Rebotar la barra en el pecho.",
    ],
  }),
  "Fondos en máquina": guide("Dip_Machine", {
    steps: [
      "Siéntate en la máquina, elige el peso y agarra las asas.",
      "Pega los codos a los costados, flexionados a unos 90°.",
      "Empuja las asas hacia abajo hasta casi extender los brazos.",
      "Sube despacio hasta la posición inicial.",
    ],
    tips: [
      "Mantén una ligera flexión abajo para no perder la tensión del tríceps.",
      "Exhala al empujar.",
    ],
    mistakes: [
      "Separar los codos del cuerpo.",
      "Encoger los hombros.",
      "Dejar que el peso suba de golpe.",
    ],
  }),

  // Legs & glutes
  "Sentadilla búlgara": guide("Split_Squat_with_Dumbbells", {
    steps: [
      "Colócate de espaldas a un banco y apoya el empeine de un pie sobre él.",
      "Sujeta una mancuerna en cada mano a los lados del cuerpo.",
      "Baja flexionando la rodilla delantera hasta que el muslo quede casi paralelo al suelo.",
      "Empuja con el talón delantero para subir. Termina las repeticiones y cambia de pierna.",
    ],
    tips: [
      "Deja el pie delantero lo bastante adelantado para que la rodilla no se vaya muy por delante.",
      "Inclinar un poco el torso hacia delante implica más el glúteo.",
    ],
    mistakes: [
      "Dejar que la rodilla delantera se meta hacia dentro.",
      "Empujar con la pierna de atrás.",
      "Poner el pie delantero demasiado cerca del banco.",
    ],
  }),
  "Sentadilla frontal": guide("Front_Barbell_Squat", {
    steps: [
      "Apoya la barra sobre la parte delantera de los hombros, con los codos altos.",
      "Separa los pies a la anchura de los hombros con las puntas algo abiertas.",
      "Baja flexionando rodillas y cadera, con el torso lo más vertical posible.",
      "Baja hasta que los muslos queden al menos paralelos al suelo.",
      "Sube empujando el suelo y manteniendo los codos altos.",
    ],
    tips: [
      "Si te falta movilidad de muñeca, cruza los brazos sobre la barra.",
      "Mantén el pecho alto durante todo el movimiento.",
    ],
    mistakes: [
      "Dejar caer los codos y que la barra ruede hacia delante.",
      "Redondear la espalda alta.",
      "Levantar los talones.",
    ],
  }),
  "Sentadilla hack": guide("Hack_Squat", {
    steps: [
      "Colócate en la máquina con la espalda apoyada y los hombros bajo las almohadillas.",
      "Pon los pies en la plataforma a la anchura de los hombros.",
      "Quita los seguros y baja flexionando las rodillas hasta unos 90° o algo más.",
      "Empuja la plataforma con todo el pie para subir sin bloquear las rodillas.",
    ],
    tips: [
      "Pies más altos implican más glúteo; más bajos, más cuádriceps.",
      "Pon los seguros al terminar la serie.",
    ],
    mistakes: [
      "Despegar los talones de la plataforma.",
      "Dejar que las rodillas se metan hacia dentro.",
      "Bloquear las rodillas de golpe arriba.",
    ],
  }),
  "Zancadas hacia atrás": guide("Dumbbell_Rear_Lunge", {
    steps: [
      "De pie, sujeta una mancuerna en cada mano a los lados del cuerpo.",
      "Da un paso largo hacia atrás con una pierna.",
      "Baja hasta que la rodilla de atrás casi toque el suelo.",
      "Empuja con el talón delantero para volver a la posición inicial y alterna las piernas.",
    ],
    tips: [
      "Suele ser más cómoda para las rodillas que la zancada hacia delante.",
      "Mantén el torso erguido y el abdomen firme.",
    ],
    mistakes: [
      "Dar un paso demasiado corto.",
      "Dejar que la rodilla delantera se meta hacia dentro.",
      "Inclinar el torso en exceso.",
    ],
  }),
  "Step-up con mancuernas": guide("Dumbbell_Step_Ups", {
    steps: [
      "Colócate frente a un banco o cajón estable con una mancuerna en cada mano.",
      "Apoya un pie entero sobre el banco.",
      "Sube empujando con el talón de esa pierna hasta quedar de pie sobre el banco.",
      "Baja controlando con la misma pierna. Termina las repeticiones y cambia.",
    ],
    tips: [
      "Elige una altura en la que la rodilla quede a unos 90° al apoyar el pie.",
      "Evita impulsarte con la pierna de abajo.",
    ],
    mistakes: [
      "Usar un banco demasiado alto.",
      "Apoyar solo la punta del pie.",
      "Dejar caer el cuerpo al bajar.",
    ],
  }),
  "Curl femoral sentado": guide("Seated_Leg_Curl", {
    steps: [
      "Ajusta la máquina para que las rodillas queden alineadas con el eje de giro.",
      "Siéntate con la espalda apoyada, el rodillo bajo los gemelos y la almohadilla sobre los muslos.",
      "Lleva los talones hacia abajo y atrás doblando las rodillas todo lo que puedas.",
      "Vuelve despacio hasta casi estirar las piernas.",
    ],
    tips: [
      "Haz una pausa breve en la contracción.",
      "Agarra las asas para mantener la cadera fija.",
    ],
    mistakes: [
      "Despegar la cadera del asiento.",
      "Dejar que el peso vuelva de golpe.",
      "Hacer medio recorrido.",
    ],
  }),
  "Aductores en máquina": guide("Thigh_Adductor", {
    steps: [
      "Siéntate en la máquina con las piernas abiertas y la cara interna de las rodillas contra los apoyos.",
      "Apoya la espalda y agarra las asas.",
      "Junta las piernas apretando la cara interna de los muslos.",
      "Vuelve despacio a la apertura inicial.",
    ],
    tips: [
      "Empieza con una apertura cómoda y amplíala poco a poco.",
      "Mantén el torso quieto.",
    ],
    mistakes: [
      "Abrir más de lo que te permite la movilidad.",
      "Soltar el peso de golpe al abrir.",
      "Inclinarse hacia delante para ayudarte.",
    ],
  }),
  "Elevación de talones sentado": guide("Seated_Calf_Raise", {
    steps: [
      "Siéntate en la máquina con la parte delantera de los pies sobre el escalón y las rodillas bajo la almohadilla.",
      "Quita el seguro y baja los talones hasta notar el estiramiento.",
      "Sube los talones lo más alto que puedas.",
      "Aguanta un segundo arriba y baja despacio.",
    ],
    tips: [
      "Sentado trabajas más el sóleo, la parte profunda del gemelo.",
      "Usa todo el recorrido, abajo y arriba.",
    ],
    mistakes: [
      "Rebotar abajo.",
      "Hacer repeticiones muy cortas.",
      "Empujar con los brazos.",
    ],
  }),
  "Buenos días": guide("Good_Morning", {
    steps: [
      "Coloca la barra sobre la parte alta de la espalda, como en una sentadilla.",
      "Separa los pies a la anchura de la cadera y flexiona un poco las rodillas.",
      "Echa la cadera hacia atrás e inclina el torso con la espalda recta hasta casi quedar paralelo al suelo.",
      "Sube extendiendo la cadera hasta quedar de pie.",
    ],
    tips: [
      "Empieza con poco peso: es un ejercicio de técnica.",
      "Baja solo hasta donde puedas mantener la espalda recta.",
    ],
    mistakes: [
      "Redondear la espalda.",
      "Doblar demasiado las rodillas y convertirlo en una sentadilla.",
      "Usar demasiado peso.",
    ],
  }),
  "Abductores en máquina": guide("Thigh_Abductor", {
    steps: [
      "Siéntate en la máquina con la cara externa de las rodillas contra los apoyos.",
      "Apoya la espalda y agarra las asas.",
      "Abre las piernas empujando hacia fuera.",
      "Aguanta un segundo y vuelve despacio sin que las placas choquen.",
    ],
    tips: [
      "Inclinar un poco el torso hacia delante implica más el glúteo.",
      "Controla la vuelta.",
    ],
    mistakes: [
      "Hacerlo con impulso.",
      "Usar tanto peso que el recorrido es mínimo.",
      "Despegar la cadera del asiento.",
    ],
  }),
  "Patada de glúteo en polea": guide("One-Legged_Cable_Kickback", {
    steps: [
      "Coloca una tobillera en la polea baja y ajústala a un tobillo.",
      "Ponte de cara a la máquina, agarrado al soporte, con el abdomen firme.",
      "Lleva la pierna hacia atrás apretando el glúteo, sin arquear la espalda.",
      "Vuelve despacio. Termina las repeticiones y cambia de pierna.",
    ],
    tips: [
      "Mantén la rodilla ligeramente flexionada.",
      "Aprieta el glúteo un segundo atrás.",
    ],
    mistakes: [
      "Arquear la zona lumbar para subir más la pierna.",
      "Balancear la pierna con impulso.",
      "Girar la cadera.",
    ],
  }),
  "Swing con kettlebell": guide("One-Arm_Kettlebell_Swings", {
    steps: [
      "Coloca la kettlebell un poco por delante de los pies, separados algo más que la cadera.",
      "Agárrala con una o dos manos, echa la cadera atrás y llévala entre las piernas.",
      "Extiende la cadera con fuerza para impulsar la kettlebell hasta la altura del pecho.",
      "Deja que baje entre las piernas echando la cadera atrás y encadena la siguiente repetición.",
    ],
    tips: [
      "La fuerza sale de la cadera y los glúteos; los brazos solo guían.",
      "Aprieta glúteos y abdomen arriba.",
    ],
    mistakes: [
      "Convertirlo en una sentadilla doblando mucho las rodillas.",
      "Subir la kettlebell con los brazos.",
      "Redondear la espalda al bajar.",
    ],
  }),
  "Puente de glúteo a una pierna": guide("Single_Leg_Glute_Bridge", {
    steps: [
      "Acuéstate boca arriba con una rodilla flexionada y el pie apoyado; estira la otra pierna.",
      "Pon los brazos a los lados del cuerpo.",
      "Empuja con el talón apoyado y sube la cadera hasta alinearla con el muslo.",
      "Aguanta un segundo y baja despacio. Termina las repeticiones y cambia de pierna.",
    ],
    tips: [
      "Mantén la cadera nivelada, sin que se incline hacia un lado.",
      "Si es muy difícil, empieza con el puente a dos piernas.",
    ],
    mistakes: [
      "Arquear la zona lumbar arriba.",
      "Empujar con la punta del pie.",
      "Dejar caer la cadera de un lado.",
    ],
  }),

  // Core
  "Elevación de piernas colgado": guide("Hanging_Leg_Raise", {
    steps: [
      "Cuélgate de una barra con los brazos estirados y el cuerpo quieto.",
      "Aprieta el abdomen.",
      "Sube las piernas estiradas hasta que queden paralelas al suelo o más.",
      "Baja despacio sin balancearte.",
    ],
    tips: [
      "Si aún no puedes con las piernas estiradas, sube las rodillas al pecho.",
      "Inclina un poco la pelvis hacia arriba al final para implicar más el abdomen.",
    ],
    mistakes: [
      "Balancearse para subir las piernas.",
      "Bajar de golpe.",
      "Tirar solo con la cadera sin activar el abdomen.",
    ],
  }),
  "Elevación de piernas acostado": guide("Flat_Bench_Lying_Leg_Raise", {
    steps: [
      "Acuéstate boca arriba en un banco o en el suelo con las piernas estiradas.",
      "Pon las manos bajo los glúteos o agárrate al banco.",
      "Sube las piernas casi estiradas hasta que formen 90° con el suelo.",
      "Baja despacio sin que los pies toquen el suelo.",
    ],
    tips: [
      "Mantén la zona lumbar pegada al banco durante todo el movimiento.",
      "Flexiona un poco las rodillas si notas tensión en la espalda baja.",
    ],
    mistakes: [
      "Arquear la espalda al bajar las piernas.",
      "Hacerlo rápido con impulso.",
      "Dejar caer las piernas.",
    ],
  }),
  "Crunch abdominal": guide("Crunches", {
    steps: [
      "Acuéstate boca arriba con las rodillas flexionadas y los pies apoyados.",
      "Coloca las manos a los lados de la cabeza o cruzadas sobre el pecho.",
      "Despega los hombros del suelo contrayendo el abdomen.",
      "Aguanta un instante y baja despacio.",
    ],
    tips: [
      "Piensa en acercar las costillas a la cadera; no hace falta subir mucho.",
      "Exhala al subir.",
    ],
    mistakes: [
      "Tirar del cuello con las manos.",
      "Subir con impulso.",
      "Despegar la zona lumbar del suelo.",
    ],
  }),
  "Crunch inverso": guide("Reverse_Crunch", {
    steps: [
      "Acuéstate boca arriba con las manos a los lados o bajo los glúteos.",
      "Sube las piernas con las rodillas flexionadas a 90°.",
      "Lleva las rodillas hacia el pecho despegando la cadera del suelo.",
      "Baja despacio hasta la posición inicial.",
    ],
    tips: [
      "El movimiento es corto: la clave es enrollar la pelvis.",
      "Exhala al subir las rodillas.",
    ],
    mistakes: [
      "Balancear las piernas con impulso.",
      "Dejar caer la cadera de golpe.",
      "Empujar con las manos.",
    ],
  }),
  "Plancha lateral": guide("Side_Bridge", {
    steps: [
      "Acuéstate de lado apoyado en el antebrazo, con el codo bajo el hombro.",
      "Estira las piernas y apoya un pie sobre el otro.",
      "Sube la cadera hasta formar una línea recta de la cabeza a los pies.",
      "Aguanta el tiempo indicado y cambia de lado.",
    ],
    tips: [
      "Si es muy difícil, apoya la rodilla de abajo.",
      "Aprieta glúteos y abdomen para no hundir la cadera.",
    ],
    mistakes: [
      "Dejar caer la cadera.",
      "Girar el torso hacia el suelo.",
      "Apoyar el codo lejos del hombro.",
    ],
  }),
  "Rueda abdominal": guide("Ab_Roller", {
    steps: [
      "Arrodíllate en el suelo y apoya la rueda delante de ti con las dos manos.",
      "Aprieta el abdomen y los glúteos.",
      "Rueda hacia delante despacio, estirando el cuerpo hasta donde puedas mantener la espalda recta.",
      "Vuelve contrayendo el abdomen hasta la posición inicial.",
    ],
    tips: [
      "Empieza con recorridos cortos y alárgalos poco a poco.",
      "Toma aire al ir hacia delante y exhala al volver.",
    ],
    mistakes: [
      "Arquear la zona lumbar.",
      "Ir más lejos de lo que puedes controlar.",
      "Volver tirando con los brazos o la cadera.",
    ],
  }),
  "Giros rusos": guide("Russian_Twist", {
    steps: [
      "Siéntate en el suelo con las rodillas flexionadas y los pies apoyados o sujetos.",
      "Inclina el torso hacia atrás con la espalda recta, formando una V con los muslos.",
      "Junta las manos delante del pecho con los brazos estirados.",
      "Gira el torso hacia un lado y luego hacia el otro de forma controlada.",
    ],
    tips: [
      "Para hacerlo más difícil, sujeta un disco o despega los pies del suelo.",
      "El giro sale del torso, no solo de los brazos.",
    ],
    mistakes: [
      "Redondear la espalda.",
      "Mover solo los brazos.",
      "Girar demasiado rápido.",
    ],
  }),
  "Pallof press": guide("Pallof_Press", {
    steps: [
      "Coloca un estribo en la polea a la altura del pecho y ponte de lado a la máquina.",
      "Agarra el estribo con las dos manos y aléjate hasta notar la tensión del cable.",
      "Con los pies a la anchura de la cadera, lleva las manos al centro del pecho.",
      "Extiende los brazos al frente sin dejar que el cable te gire, aguanta y vuelve.",
    ],
    tips: [
      "Es un ejercicio de anti-rotación: el torso no se mueve.",
      "Haz las mismas repeticiones con cada lado.",
    ],
    mistakes: [
      "Dejar que el cable gire el torso.",
      "Usar tanto peso que pierdes la postura.",
      "Arquear la espalda.",
    ],
  }),

  // Cardio
  "Remo ergómetro": guide("Rowing_Stationary", {
    steps: [
      "Siéntate en el remo, sujeta los pies con las cintas y agarra el mango.",
      "Empuja primero con las piernas, manteniendo los brazos estirados.",
      "Cuando las piernas casi se estiren, inclina un poco el torso atrás y tira del mango hacia el abdomen.",
      "Vuelve en orden inverso: brazos, torso y por último piernas.",
    ],
    tips: [
      "La mayor parte de la fuerza sale de las piernas.",
      "Mantén un ritmo constante, unas 20–28 paladas por minuto.",
    ],
    mistakes: [
      "Tirar solo con los brazos.",
      "Redondear la espalda.",
      "Doblar las rodillas antes de que el mango pase sobre ellas al volver.",
    ],
  }),
  "Saltar la cuerda": guide("Rope_Jumping", {
    steps: [
      "Sujeta la cuerda por las asas con los codos cerca del cuerpo.",
      "Gira la cuerda con las muñecas, no con los brazos.",
      "Salta lo justo para que pase la cuerda, aterrizando sobre la parte delantera del pie.",
      "Mantén un ritmo cómodo y descansa cuando lo necesites.",
    ],
    tips: [
      "Ajusta la cuerda: las asas deben llegar a las axilas al pisar el centro.",
      "Empieza con intervalos cortos, por ejemplo 30 segundos saltando y 30 de descanso.",
    ],
    mistakes: [
      "Saltar demasiado alto.",
      "Aterrizar con los talones.",
      "Girar la cuerda con los hombros.",
    ],
  }),
  Escaladora: guide("Stairmaster", {
    steps: [
      "Súbete a la máquina y agarra las asas solo para mantener el equilibrio.",
      "Elige un nivel suave para empezar.",
      "Sube los escalones apoyando todo el pie, con el torso erguido.",
      "Ajusta la velocidad para mantener el esfuerzo y termina con unos minutos suaves.",
    ],
    tips: [
      "Es exigente: unos minutos equivalen a mucho más tiempo caminando.",
      "Mantén las rodillas alineadas con los pies.",
    ],
    mistakes: [
      "Apoyar el peso del cuerpo en las asas.",
      "Encorvarse hacia delante.",
      "Ir de puntillas.",
    ],
  }),
};
