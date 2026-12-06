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
      "Túmbate en el banco con los ojos bajo la barra y los pies firmes en el suelo.",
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
      "Túmbate llevando las mancuernas a la altura del pecho, con las palmas hacia delante.",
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
      "Coge la barra con agarre prono a la anchura de los hombros.",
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
      "Túmbate en un banco con la barra Z sobre el pecho y los brazos estirados.",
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
      "Túmbate boca abajo en la máquina con el rodillo justo por encima de los talones.",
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
      "Coge la mancuerna con la otra mano y el brazo estirado.",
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
      "Túmbate boca arriba con las rodillas flexionadas y los pies apoyados cerca de los glúteos.",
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
};
