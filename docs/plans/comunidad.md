# Plan: Comunidad en TNT Deluxe Gym

> Estado: plan aprobado como referencia; todavía no se inicia. Sin código. Fecha: 2026-12-14.
>
> Decisiones del dueño (2026-12-14): la comunidad es **global** (toda TNT) desde el inicio, no solo amigos; los socios **no** eliminan su cuenta desde la app; las fotos **no se aprueban ni se moderan antes**: se publican al instante y los Términos advierten que subir fotos prohibidas puede llevar a la expulsión del gym; si una foto se denuncia o un admin la ve, el admin la elimina y el motivo le llega al socio por correo.

## 1. Resumen

Comunidad es un muro dentro de la app donde los socios comparten su entreno terminado, estados de texto y fotos, y se dan "Fuerza" 💪 y comentarios. Solo participan socios con membresía TNT vigente. Por eso es una red cerrada y más fácil de cuidar que una red abierta.

La construimos **por fases chicas** porque una red social trae riesgos nuevos: acoso, fotos indebidas, menores de edad y datos personales. Cada fase sale sola y ya trae su parte de seguridad. La primera fase no tiene texto libre ni fotos, así que casi no necesita moderación. La comunidad es global desde el inicio: cada socio ve **Toda TNT · Mi sede · Amigos**, y cada publicación puede limitarse a amigos o a su sede.

**Lo que NO haremos:** feed infinito ni ordenado por algoritmo, contadores públicos de likes, estadísticas falsas, XP por publicar, reposts, mensajes directos ni publicación automática de tus entrenos. El entreno sigue siendo lo primero: la app abre en Hoy, no en el muro.

## 2. Lo que ya tenemos y se reutiliza

| Ya existe | Cómo lo usa Comunidad |
|---|---|
| Amigos, solicitudes y bloqueos | Define quién ve tus publicaciones. Un bloqueo oculta todo en ambos sentidos. |
| Ajustes de privacidad (compartir entrenos, logros, peso, aparecer en búsquedas) | Las tarjetas de entreno y logros respetan lo que ya elegiste. |
| Campana de notificaciones y push (con horario silencioso 21–07) | Avisos de comentarios y de "Fuerza", agrupados, con su propio interruptor "Comunidad". |
| Pestaña Juntos | Comunidad entra como tercera sub-pestaña: **Entrenar · Comunidad · Amigos**. |
| Pantalla de fin de entreno | Botón "Compartir con amigos" en un toque. |
| Subida segura de imágenes (admin) y fotos de perfil | Mismo proceso: se recomprime y se borran datos ocultos como el GPS. |
| Año de nacimiento del perfil | Base para la edad mínima y las reglas de menores. |
| Registro de auditoría de admin | Cada acción de moderación queda registrada. |
| Sede del socio (distrito) y perfiles de entrenador | Base para "Mi sede" y la insignia "Coach TNT". |
| Bloqueo por membresía vencida | Ya bloquea la app. Comunidad además oculta lo que publicó. |

**Lo que falta y es requisito:** páginas de privacidad y términos, una herramienta de admin para eliminar la cuenta de un socio que lo pida, reportes y moderación con avisos a quien modera, y respaldos de la base de datos y de las fotos.

## 3. Fases

### Fase 0 · Cimientos (M)

**Objetivo:** cumplir lo legal y no perder datos antes de recibir contenido de los socios.

- **Qué ve el socio:** páginas de Privacidad, Términos y Reglas de la comunidad, con el contacto oficial de TNT. **No hay "Eliminar mi cuenta" en la app** (decisión del dueño): quien quiera borrar su cuenta lo pide a TNT por ese contacto.
- **Qué ve staff/admin:** en el admin, "Eliminar cuenta de socio" para atender esos pedidos, con confirmación y registro en auditoría. En el servidor, respaldo diario cifrado de la base de datos y de las fotos fuera del VPS, con alerta si falla.
- **Seguridad incluida:**
  - Eliminar una cuenta borra todos sus datos en la app: perfil, foto, entrenos, amigos, push, chats del coach y, más adelante, publicaciones y archivos. No toca nada en el sistema de TNT.
  - El contacto oficial sirve para ejercer los derechos de datos personales (ARCO, Ley 29733), incluido el de cancelación.
  - Si algún día la app se publica en Google Play o App Store, las dos tiendas exigen que el usuario pueda iniciar la eliminación desde la app. Ese día se agrega un botón "Solicitar eliminación" que llega a esta misma herramienta del admin.
- **Listo cuando:** un admin elimina una cuenta de prueba por completo (sin filas huérfanas), las páginas legales están publicadas y se restauró un respaldo con éxito al menos una vez.

### Fase 1 · "Entreno hecho" para toda TNT (M)

**Objetivo:** la primera versión más chica y segura: crear el hábito sin texto libre ni fotos, ya con alcance global.

- **Qué ve el socio:**
  - La sub-pestaña Comunidad con los filtros **Toda TNT · Mi sede · Amigos**, en orden cronológico. Al final dice "Estás al día".
  - La tarjeta **"Entreno hecho"**, que se publica con un toque desde el fin del entreno. Muestra duración, ejercicios, series, volumen, récords y racha. No muestra la sede ni texto escrito por el socio.
  - Antes de publicar elige la audiencia: **Toda TNT** (por defecto), Mi sede o Amigos. Siempre ve una etiqueta clara de quién la verá.
  - Reacción **"Fuerza" 💪**: un toque, y se puede quitar.
  - Silenciar (ocultar sin que el otro se entere), Bloquear y **Reportar** en cada publicación.
  - "Mis publicaciones" en Perfil y "Publicaciones" en el perfil de cada socio.
  - Una imagen para historias de Instagram con su entreno, que se descarga en el teléfono. No sale ningún dato que no esté en la tarjeta.
  - La insignia "Coach TNT" en los entrenadores.
- **Qué ve staff/admin:** una lista simple de publicaciones reportadas para retirarlas. La cola completa llega en la Fase 2.
- **Seguridad incluida:**
  - Si deshaces un entreno, su tarjeta se borra. Respeta "compartir entrenos".
  - Los menores de 18 solo publican para amigos y no aparecen en Mi sede ni en Toda TNT.
  - Quien desactivó "aparecer en búsquedas" no sale fuera de sus amigos.
- **Listo cuando:** un socio publica para Toda TNT, otro de otra sede lo ve y le da Fuerza, un socio de Los Olivos no ve publicaciones "Mi sede" de San Miguel, un menor no puede elegir Toda TNT, un usuario bloqueado no ve nada del otro y deshacer el entreno borra la tarjeta.

### Fase 2 · Estados de texto y moderación (M)

**Objetivo:** abrir el texto libre con todas las herramientas de moderación listas.

- **Qué ve el socio:**
  - **Estados de texto** de hasta 500 caracteres. Pueden ser permanentes o durar 24 horas.
  - Botón Reportar en cada publicación.
  - Antes de publicar texto por primera vez, acepta las Reglas de la comunidad.
  - Si le retiran una publicación, recibe el motivo **por correo** (al correo de su cuenta) y también en la campana, y puede apelar con un toque.
- **Qué ve staff/admin:**
  - Una cola de moderación en `/admin/comunidad` con tres acciones: mantener, retirar (eligiendo un motivo, que se envía al correo del socio), o suspender al autor de Comunidad por 7 o 30 días. La suspensión no afecta su membresía; la expulsión del gym la decide TNT según sus Términos.
  - El admin también puede retirar cualquier publicación que vea en el feed, sin esperar una denuncia, con el mismo envío del motivo por correo.
  - Un aviso (campana y push, también en horario silencioso) cuando algo se oculta solo o lleva más de 12 horas en la cola.
  - Un post oficial de "TNT Deluxe Gym" con insignia verificada, que ven todos los socios. Solo uno fijado a la vez y con fecha de vencimiento.
- **Seguridad incluida:**
  - Una publicación se oculta sola con 3 reportes distintos, o con 1 de staff, hasta que se revise.
  - Un filtro de palabras en español retiene para revisión insultos, contenido sexual y estafas, por ejemplo pedidos de dinero o Yape junto a un número de teléfono, o enlaces de WhatsApp.
  - Los enlaces no están permitidos. Hay límites de uso.
- **Listo cuando:** un socio reporta un estado, se oculta, el admin recibe el aviso, lo retira con un motivo, y el autor recibe ese motivo por correo y en la campana.

### Fase 3 · Fotos (L)

**Objetivo:** sumar lo más pedido, que son las fotos.

- **Qué ve el socio:**
  - Publicaciones con hasta 4 fotos.
- **Qué ve staff/admin:** las fotos denunciadas en la misma cola de moderación. Ninguna foto se aprueba antes (decisión del dueño): el admin retira la que incumpla, eligiendo un motivo que le llega al socio por correo.
- **Seguridad incluida:**
  - Las fotos se publican al instante. Antes de su primera foto, el socio acepta los Términos, que advierten que subir fotos prohibidas (desnudos, vestidores, baños, personas sin permiso) puede llevar a la expulsión del gym.
  - Una foto se oculta sola con 3 denuncias distintas, o con 1 de staff, hasta que el admin decida.
  - Antes de subir fotos, el socio marca la casilla "Las personas que aparecen aceptaron salir en esta foto".
  - Hay un motivo de reporte "Salgo en esta foto sin permiso", que oculta la foto con un solo reporte.
  - Están prohibidas las fotos en vestidores o baños.
  - Se borra la ubicación GPS y los datos ocultos de cada foto.
  - Las fotos solo se ven con sesión y si tienes permiso. No hay enlaces públicos.
- **Listo cuando:** una foto se publica al instante, una foto denunciada se oculta, el admin la retira y el socio recibe el motivo por correo, nadie ve una foto ya retirada y un enlace copiado no funciona para alguien sin permiso.

### Fase 4 · Comentarios (M)

**Objetivo:** la conversación, sobre una moderación que ya funciona.

- **Qué ve el socio:**
  - Comentarios simples, sin hilos, de hasta 300 caracteres. El autor puede borrar comentarios en su publicación y desactivarlos.
  - Avisos agrupados, por ejemplo "Ana y 3 más te dieron fuerza". Una notificación push solo cuando alguien comenta.
  - Una burbuja de "N publicaciones nuevas".
- **Qué ve staff/admin:** comentarios reportados en la misma cola.
- **Seguridad incluida:** comenta quien puede ver la publicación (en las de menores, solo amigos), con el mismo filtro de palabras y los mismos reportes.
- **Listo cuando:** un comentario reportado se oculta y el admin lo resuelve, y los avisos se agrupan sin duplicarse.

### Fase 5 · Moderadores de sede y publicaciones de staff (M)

**Objetivo:** repartir la moderación cuando la comunidad crezca.

- **Qué ve el socio:** publicaciones de los entrenadores para su sede (rutinas del día, avisos), con la insignia "Coach TNT".
- **Qué ve staff/admin:** un permiso de moderador para staff de sede, que modera las publicaciones y aprueba las fotos de los socios de su sede sin ser admin completo.
- **Seguridad incluida:**
  - Las fotos de cuerpo y progreso son siempre solo para amigos.
  - Cada acción del moderador de sede queda en la auditoría.
- **Listo cuando:** el moderador de sede solo actúa sobre socios de su sede y un entrenador publica para su sede.

### Después · cuando haya uso real

Cada uno se planifica aparte cuando los datos lo justifiquen: eventos de sede con confirmación de asistencia, grupos de sede liderados por staff, encuestas de staff, menciones de amigos y videos cortos. El video requiere antes pasar las fotos a la nube (ver anexo). No habrá check-in automático: las entradas por la puerta del gym nunca se usan en Comunidad.

## 4. Reglas de seguridad y privacidad (valores por defecto)

| Tema | Regla |
|---|---|
| Quién participa | Solo socios con membresía vigente y año de nacimiento en el perfil. Edad mínima: 14 años. Al aceptar las Reglas el año queda fijo; para cambiarlo hay que pedirlo a TNT. |
| Menores de 18 | Solo amigos y comentarios solo de amigos. No aparecen en Mi sede, en Toda TNT ni en búsquedas. |
| Audiencia por defecto | Toda TNT (decisión del dueño). Cada publicación puede limitarse a Mi sede o Amigos y siempre muestra a quién llega. Menores: solo amigos. |
| Comentarios | Quien puede ver la publicación (en las de menores, solo amigos). El autor puede desactivarlos en cada publicación. |
| Tarjeta "Entreno hecho" | Solo con un toque y nunca automática. Respeta "compartir entrenos". El peso corporal solo aparece si lo confirmaste. |
| Nunca se publica | QR de acceso, código de socio, DNI, foto TNT, ubicación GPS ni entradas por la puerta del gym. La tarjeta de entreno se arma en el servidor solo con campos permitidos. |
| Contador de "Fuerza" | El autor ve el número y quién reaccionó. Los demás ven solo los amigos que reaccionaron. Sin rankings de likes. |
| XP y rankings | Publicar y reaccionar no da XP. |
| Socio vencido | La app ya está bloqueada para él. Sus publicaciones, comentarios y reacciones se ocultan y vuelven si renueva. Si quiere borrar su cuenta, lo pide a TNT y un admin la elimina. |
| Insignias | "Coach TNT" y "Verificado" salen solo de los datos del sistema. Los nombres con "TNT", "coach", "staff", "entrenador" o "admin" están reservados. |
| Borrar | Tu publicación desaparece al instante y la foto se borra del disco. El registro se elimina a los 30 días. Si moderación retiró algo, se guarda una copia aparte 90 días como evidencia, aunque se elimine la cuenta. Los reportes se guardan 1 año sin el nombre de quien reportó si borró su cuenta. Los respaldos guardan copias hasta 30 días. |
| Texto | Solo texto plano, sin HTML y sin enlaces activos. |
| Límites | 10 publicaciones al día, 40 fotos al día, 60 comentarios por hora, 20 reportes al día. Se rechaza el texto repetido en 10 minutos. |
| Reportes | Motivos: acoso, contenido sexual, spam o estafa, suplantación, "salgo en esta foto sin permiso", menor de edad, otro. |
| Tiempo de respuesta | Las denuncias se revisan en menos de 24 horas, también fines de semana. |
| Retiro de contenido | El admin elige un motivo; el socio lo recibe por correo y en la campana, y puede apelar. Las fotos prohibidas pueden llevar a la expulsión del gym según los Términos de TNT. |
| Contacto | Un enlace "Contactar a TNT" en las Reglas y en el formulario de reporte. |

## 5. Decisiones que necesito de ti

Ordenadas por importancia. La recomendación es lo que haremos si no indicas otra cosa. Lo técnico (dónde se guardan las fotos, cómo se arma el feed) lo decidimos nosotros y está en el anexo.

1. **Quién modera y quién te cubre.**
   - Opciones: (a) solo tú y los admins, (b) tú y staff de cada sede con un permiso de moderador, (c) un moderador externo.
   - **Recomendado: (a) hasta la Fase 4, y (b) desde la Fase 5.** Como la comunidad es global desde el inicio, la moderación pesa más desde la Fase 2. Necesito el nombre de una segunda persona que revise cuando tú no puedas, para cumplir las 24 horas.
2. **Edad mínima y cómo la confirmamos.**
   - Opciones de edad: 14, 16 o 18 años.
   - **Recomendado: 14, con restricciones hasta los 18.** Por debajo de 14 la ley peruana exige consentimiento de los padres. El año de nacimiento lo escribe el socio, así que un menor puede mentir. Pídele a TNT que su sistema nos entregue la fecha de nacimiento o una marca de "menor de edad", porque ya la tiene por el DNI.
3. **Textos legales y contacto oficial.**
   - Opciones: (a) redactamos plantillas y el abogado de TNT las revisa antes del lanzamiento, (b) TNT entrega sus propios textos.
   - **Recomendado: (a).** El abogado también confirma las obligaciones de TNT ante la ANPD (Ley 29733 y su reglamento), por ejemplo la inscripción del banco de datos. Esa gestión es tuya o de TNT, no de la app. Necesito el contacto oficial (WhatsApp o correo) para reportes y derechos ARCO. Los Términos deben incluir la expulsión del gym por fotos prohibidas.
4. **Dónde vive Comunidad.**
   - Opciones: (a) sub-pestaña de Juntos, con Entrenar por defecto, (b) sub-pestaña de Juntos como pestaña por defecto, (c) pestaña propia en la barra inferior, quitando una de las 5.
   - **Recomendado: (a).** Mantiene el entreno primero.

Ya decidido (por el dueño, el roadmap o este plan): comunidad global desde el inicio, sin eliminación de cuenta desde la app (la hace un admin a pedido), fotos sin aprobación previa (se retiran por denuncia o si un admin las ve, con el motivo por correo), "Entreno hecho" con un toque y nunca automático, publicaciones de vencidos ocultas hasta que renueven, y video recién después de la Fase 5.

## 6. Riesgos y cómo los mitigamos

| Riesgo | Mitigación |
|---|---|
| Acoso o peleas entre socios | Bloquear, Silenciar, reportar con ocultamiento automático, suspensión solo de Comunidad, y menores limitados a amigos. Como la comunidad es global desde el inicio, la cola de reportes existe desde la Fase 1. |
| Fotos indebidas (desnudos, vestidores, personas sin permiso) | Términos con expulsión del gym por fotos prohibidas, casilla de consentimiento, ocultamiento automático por denuncias y retiro por el admin con motivo por correo. Riesgo que se acepta: una foto indebida se ve hasta que alguien la denuncia o un admin la ve. |
| Menores expuestos o que mienten su edad | Edad mínima 14, restricciones hasta los 18, año fijo después de aceptar las Reglas y, si TNT lo entrega, la fecha de nacimiento real. |
| Seguir a alguien hasta el gym | Las publicaciones no muestran la sede y las entradas por la puerta nunca se usan. |
| Fuga de datos sensibles | Nunca salen el QR, el DNI, el código ni el GPS. Las fotos solo se ven con sesión y permiso, y las tarjetas se arman desde una lista cerrada de datos. |
| Estafas y spam | Filtro de palabras que retiene para revisión, sin enlaces y con límites por socio. |
| Suplantar a staff o a TNT | Insignias solo desde el sistema y nombres reservados. Los posts oficiales salen solo de la cuenta TNT. |
| Carga de moderación sobre ti | Fase 1 sin texto libre ni fotos, fotos sin aprobación previa, avisos cuando algo se oculta, una persona de respaldo y permiso de moderador de sede en la Fase 5. |
| Muro vacío al inicio | La tarjeta "Entreno hecho" en un toque genera contenido real, y hay posts oficiales de TNT. |
| La red social tapa el entreno | La app abre en Hoy. El muro es cronológico y termina en "Estás al día", y no da XP por publicar. |
| Pérdida de fotos o datos | Respaldo diario cifrado fuera del servidor, alerta si falla y prueba de restauración (Fase 0). |
| Servidor lento o sin espacio | Consultas de una sola pasada, fotos livianas (unos 210 KB) y una alerta al 60% de disco antes de pasar a R2. |
| Riesgo legal (Ley 29733) | Páginas de privacidad y términos, eliminación de cuenta a pedido (la hace un admin), contacto ARCO y revisión del abogado. |
| Publicar la app en Google Play o App Store más adelante | Las tiendas piden filtro, reportes, bloqueo, reglas aceptadas, contacto y acción en 24 horas. Este plan ya lo cumple. |

## 7. Anexo técnico

### Modelo de datos (migración `drizzle/0035+`)

| Tabla | Columnas clave |
|---|---|
| `community_posts` | `id`, `author_id` (CASCADE), `kind` (`workout`, `text`, `photo`), `body` (CHECK ≤500), `audience` (`friends`, `sede`, `tnt`; las tres desde la Fase 1, por defecto `tnt`; menores solo `friends`), `district_key` (copiado al publicar), `workout_id` (CASCADE, nullable), `comments_enabled`, `expires_at`, `hidden_at`, `hidden_reason`, `reaction_count`, `comment_count`, `created_at`, `deleted_at` |
| `community_media` (Fase 3) | `id`, `owner_id` (CASCADE), `post_id` (CASCADE, null mientras es borrador), `ordinal`, `file_base`, `width`, `height`, `bytes`, `created_at` |
| `post_reactions` | PK `(post_id, user_id)`, ambos CASCADE. Un solo tipo de reacción. |
| `post_comments` (Fase 4) | `id`, `post_id` (CASCADE), `author_id` (CASCADE), `body` (≤300), `hidden_at`, `created_at` |
| `user_mutes` | PK `(muter_id, muted_id)`, ambos CASCADE |
| `content_reports` (Fase 2) | `reporter_id` (SET NULL), `target_type`, `target_id`, `reason`, `note`, `status`, `resolved_by`, `resolved_at`. UNIQUE `(reporter_id, target_type, target_id)` |
| `moderation_evidence` (Fase 2) | `id`, `report_id`, `author_id` (SET NULL), `body`, `media_file_base`, `purge_at` (+90 días). Copia hecha al retirar, porque el post original cae con la cascada. |
| `community_restrictions` (Fase 2) | `user_id` (CASCADE), `until`, `reason` |
| `community_moderators` (Fase 5) | `user_id`, `gym_ids[]`, `granted_by`, `revoked_at` |
| `user_privacy` (+) | `community_rules_version`, `community_rules_accepted_at`. Al aceptar, `birth_year` del perfil queda fijo para el socio (solo admin lo cambia). |

- Las reglas puras van en `src/domain/community.ts`: `canViewPost`, `canComment`, límites, `reportAutoHide`, `minorRestrictions` y el filtro de palabras.
- Los servicios van en `src/server/community/**`.
- Los contadores se actualizan con `+1`/`-1` atómico en la misma transacción.
- Eliminar cuenta (Fase 0, herramienta de admin; el socio no se borra a sí mismo): un solo servicio que borra al usuario y confía en las cascadas; un test recorre todas las tablas con `user_id` y falla si alguna queda sin CASCADE o SET NULL.
- La tarjeta "Entreno hecho" usa nombres del catálogo de ejercicios; el texto libre del socio (notas, nombres propios) no sale.

### Feed

- **Se arma al leer**, en una sola sentencia SQL, sin tabla de feed precalculada.
- **Visibilidad:** el autor soy yo, o es amigo (`listFriendIds` como subconsulta), o la audiencia es `sede` y coincide el distrito, o la audiencia es `tnt`. Más el post oficial fijado.
- **Filtros:** `noBlockBetween`, mutes, autor vencido (anti-join estilo `pushBlockedUsers`), `hidden_at`, `deleted_at` y `expires_at`.
- **Paginación keyset** `(created_at, id) <` cursor. Orden DESC, 20 por página, cursor base64url opaco. Se corta a los 7 días o al llegar a "Estás al día".
- **Índices parciales** con `hidden_at IS NULL`: `(author_id, created_at DESC, id DESC)`, `(audience, created_at DESC, id DESC)` y `(district_key, created_at DESC, id DESC)` desde la Fase 1.
- **Sin SSE**, porque el pool es `max:5`. La burbuja de "nuevas" hace un `COUNT` liviano al volver a la pestaña y cada 60 s.
- **Notificaciones nuevas:** `post_reaction` (Fase 1) y `post_comment` (Fase 4), con índice único parcial `(user_id, type, entity_id) WHERE read_at IS NULL` y upsert para agruparlas. Solo `post_comment` envía push. `moderation_pending` va a admins y moderadores y sí suena en horario silencioso.
- **Retiro por moderación:** el motivo se envía al correo de la cuenta reutilizando el envío de correos de los códigos de acceso (`src/server/auth/emailLogin.ts`), con una plantilla fija por motivo (sin copiar el contenido retirado) y registro en auditoría; si el correo falla, el aviso en la campana igual queda.
- **Al borrar un post** se llama a `deleteEntityNotifications`. Al deshacer un entreno (`deleteLastWorkout`), el post se borra por la cascada sobre `workout_id`.

### Media (Fase 3)

- **En el teléfono:** canvas a ≤2048 px JPEG antes de subir.
- **Subida:** `POST /api/community/media`, una foto por pedido, ≤12 MB. Va excluida del matcher del middleware y hace su propio `requireApiUser`, revisión de mismo origen y de `content-length`.
- **Procesamiento:** se reutilizan `sniffMediaType` y sharp (EXIF aplicado y removido, tope de 60 MP) con `sharp.concurrency(1)`. Salen dos variantes WebP: `l` de 1080 px a calidad 80 (~180 KB) y `s` de 400 px a calidad 70 (~30 KB). No se aceptan GIF de socios.
- **Servido:** `GET /api/community/media/[id]/[variant]`, con sesión y verificación SQL del permiso sobre el post padre. Si no hay permiso responde 404, no 403. Usa `Cache-Control: private, max-age=86400` y nunca la ruta pública `/api/media/`.
- **Borradores:** se reclaman al crear el post. Un job del scheduler borra borradores de más de 24 h, archivos huérfanos (incluye `exercise_media`) y evidencia vencida.
- **Almacenamiento:** disco del VPS (`MEDIA_DIR`) detrás de un puerto `MediaStore`, para cambiar a R2 sin tocar los servicios. Unos 23 GB al año con 300 fotos al día.
- **Pasar a R2** cuando el volumen supere el 60%, se active el video o se agregue una segunda instancia. Ahí se agregan URLs firmadas de 5 minutos y el respaldo de media pasa a ser replicación.

### Límites (`hitDbRateLimits`, sobreviven reinicios)

| Acción | Límite |
|---|---|
| Publicaciones | 10 al día |
| Subida de fotos | 40 al día |
| Comentarios | 60 por hora |
| Reportes | 20 al día |
| Reacciones | 120 por minuto, en memoria |
| Texto duplicado | Rechazado si se repite en 10 minutos |

Las acciones de moderación se registran en `admin_audit_log`, solo con ids: `post_remove`, `post_restore`, `user_community_suspend`, `moderator_grant`, etc.

### Pruebas

- **Unitarias:** la matriz de visibilidad, los límites, las restricciones de menores y el filtro de palabras (con casos reales de falsos positivos, como "te paso por Yape").
- **Integración** (`tests/integration/community*.test.ts`): combinaciones de amigo, sede y tnt con bloqueo, mute, vencido, oculto y expirado; keyset con timestamps iguales, sin duplicados ni huecos; reacciones concurrentes; upsert de notificaciones; cascadas al deshacer un entreno y al eliminar la cuenta; evidencia que sobrevive a la cascada; 404 de una foto para quien no puede verla.
- **Escala:** `seedManyMembers.mjs` con unos 200k posts y un test estilo `rankingsScaleSimulation` que verifica `EXPLAIN`. Presupuestos: SQL p95 por debajo de 50 ms, TTFB por debajo de 300 ms, JSON por página de 15 KB o menos, miniatura de 40 KB o menos y menos de 1.5 s de procesamiento por foto.
- **E2E (Playwright):** por fase, el caso de "Listo cuando".

### Respaldos (Fase 0)

- `pg_dump` cada noche.
- Copia del volumen `MEDIA_DIR` fuera del servidor con restic (cifrado) a R2, con retención de 30 días.
- Alerta al admin si un respaldo falla o no corre en 26 horas.
- Una prueba de restauración documentada, repetida cada 3 meses.
