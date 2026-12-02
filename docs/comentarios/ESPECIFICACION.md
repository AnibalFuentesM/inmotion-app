# Comentarios de alumnos en la app de In Motion: especificación para construir

Versión 1 · 1 de diciembre de 2026 · para Gemini (modo Task) o Antigravity

Este documento es el encargo completo. Antes de delegar, Claude o Mariano copian este archivo y la migración al repo como `docs/comentarios/ESPECIFICACION.md` y `docs/comentarios/018_comentarios_alumnos.sql` (sin commit), igual que se hizo con la analítica. La carpeta real del repo es `/Users/mac/Projects/inmotion-app`. Quien lo construya no necesita nada más que este archivo y el repositorio. La base de datos (migración 018) ya está escrita y probada; lo que falta es el código de la app.

---

## 0. Encargo para pegar en Gemini Task (un solo párrafo)

> Encargo de Claude para Sage Point Analytics. Carpeta: `/Users/mac/Projects/inmotion-app`. Lee primero `AGENTS.md` completo y luego `docs/comentarios/ESPECIFICACION.md` completo, y construye los comentarios de alumnos exactamente como dice la especificación: copia `docs/comentarios/018_comentarios_alumnos.sql` a `docs/migrations/018_comentarios_alumnos.sql` sin cambiarla, agrega a `academia/assets/js/supabase.js` el código de la sección 4, construye en `academia/assets/js/academy.js` la tarjeta, el formulario y «Mis comentarios» de la sección 5 y la bandeja «Comentarios» de la sección 6, y los estilos en `academia/assets/css/academy-theme.css`. Límites: no toques otros archivos que los de la sección 9; sin dependencias nuevas, sin build, sin commit, sin push, sin desplegar; no cambies la migración 018 ni ejecutes nada en Supabase; no borres archivos; respeta los cambios sin commitear que ya hay en `academy.js` y `supabase.js` (incluida la analítica si ya está). Terminado cuando se cumplan las comprobaciones 10.1 y 10.2 y `node --check` pase en los .js cambiados. Al terminar escribe `.delegacion.md` en la carpeta con primera línea `DELEGACION_OK FB18` o `DELEGACION_BLOQUEADA FB18` y el motivo, luego la lista de archivos cambiados y un resumen de tres líneas, y repite esa primera línea en el chat.

---

## 1. Qué se quiere

Mariano quiere que los alumnos le puedan decir a la academia qué les gusta y qué mejorar, desde la app, y que administración lo lea y conteste en un solo lugar.

- El alumno toca «Enviar un comentario», elige sobre qué es (las clases, un maestro, los videos, la app, la academia u otra cosa), da una calificación de 1 a 5 si quiere, escribe su comentario y lo manda. Si es sobre una clase o un maestro, puede elegir la clase.
- Puede mandarlo **sin su nombre** (anónimo). Entonces la academia no ve quién fue y no le puede responder.
- Administración ve una bandeja «Comentarios» con los nuevos arriba, los marca como leídos o resueltos y puede **responder** dentro de la app. El alumno ve la respuesta en su Inicio («La academia respondió tu comentario»).
- Lo mismo pueden usarlo encargados y maestros (misma tarjeta en su Inicio). Administración no manda comentarios: solo los recibe.

Fuera de alcance: fotos o archivos adjuntos, avisos por correo o WhatsApp cuando llega un comentario, que los maestros vean los comentarios de sus clases (lo decide Mariano después), encuestas programadas.

## 2. Reglas del repositorio que aplican (de `AGENTS.md`)

- Sitio estático sin build ni framework, módulos ES nativos. **Sin dependencias nuevas.**
- El estilo de la app va en `academia/assets/css/academy-theme.css`, nunca en `academy.css`. Un solo rojo: `var(--red)`.
- UI y comentarios en español; nombres de variables y funciones en inglés. Textos al usuario en **tú**.
- Eventos delegados, nunca listeners elemento por elemento. En la página: clics en `handleContentClick`, `change` en el listener de `elements.content`, formularios en `handleContentSubmit`. **Dentro de un modal** van por otro lado: clics en `handleModalClick`, `input` en `handleModalInput`, `change` en el listener de `elements.modalLayer` y formularios en `handleModalSubmit` (por `id`). Un `data-open-feedback` que esté en la página y otro dentro de un modal necesitan su caso en los dos manejadores de clic.
- Todo texto que venga de la base se pinta con `escapeHtml(...)`. Los comentarios los escriben los alumnos: **nunca** con `innerHTML` sin escapar.
- Antes de dar por terminado: `python3 -m http.server 5500`, abrir `academia/` y `academia/?demo`, consola sin errores, probar a 375 px de ancho.

## 3. Base de datos (migración 018, ya escrita y probada)

Archivo: `docs/comentarios/018_comentarios_alumnos.sql`. Se copia tal cual a `docs/migrations/018_comentarios_alumnos.sql`. La ejecuta Mariano en el editor SQL de Supabase. No depende de la 014, 016 ni 017; se puede correr más de una vez.

| Objeto | Para qué | Quién puede |
| --- | --- | --- |
| tabla `feedback` | un renglón por comentario | cada quien **lee** los suyos con nombre; administración los ve **solo** por `feedback_inbox`; **nadie escribe directo** |
| tablas `feedback_quota` y `feedback_quota_salt` | tope de 5 comentarios por persona por día; la persona se guarda como un resumen md5 con una sal del día que se borra con el primer comentario de un día posterior | nadie desde la app |
| `submit_feedback(p_client_id, p_topic, p_message, p_rating, p_class_id, p_anonymous)` | manda un comentario | cualquier usuario con sesión |
| `mark_feedback_replies_seen()` | marca como vistas las respuestas que la persona ya leyó | cada quien, solo lo suyo |
| `feedback_inbox(p_status, p_topic, p_limit, p_offset)` | bandeja completa en un jsonb | solo administración |
| `feedback_update(p_id, p_status, p_reply)` | cambiar estado o responder | solo administración |

Columnas de `feedback`: `id` (uuid), `client_id` (uuid que genera el navegador; un reintento no duplica; **la app no lo puede leer**), `created_at`, `author_id` (vacío si es anónimo), `author_role`, `author_level` (vacío si es anónimo), `topic`, `class_id`, `rating` (1 a 5 o vacío), `message` (3 a 1000 caracteres), `anonymous`, `status` (`nuevo`, `leido`, `resuelto`), `reply`, `replied_at`, `replied_by`, `reply_seen_at`, `updated_at` (**la app no lo puede leer**). La app lee por columnas: un `select=*` directo da «permission denied» (y administración no lee la tabla directo, solo por `feedback_inbox`); pide siempre las columnas por nombre (como en la sección 4).

Valores de `topic` y su texto en la app (usa exactamente estos):

| `topic` | Texto en la app |
| --- | --- |
| `clases` | Las clases |
| `maestros` | Un maestro o maestra |
| `videos` | Los videos para practicar |
| `app` | La app |
| `academia` | La academia (horarios, salón, atención) |
| `otro` | Otra cosa |

Reglas que ya cumple la base (la app no las tiene que repetir, pero sí mostrar el mensaje):

- La persona, el rol y el nivel salen de la sesión, nunca del navegador.
- Comentario **anónimo**: no se guarda quién fue ni su nivel, y la hora (`created_at` y `updated_at`) se guarda redondeada al día (medianoche de Guatemala) para que no se pueda cruzar con la analítica de uso. No hay columna de orden de llegada. Solo queda el rol. **La bandeja muestra y cuenta los anónimos recién desde el día siguiente**, para que nadie sepa la hora de llegada mirándola en vivo. No se puede responder y no aparece en «Mis comentarios» de quien lo mandó.
- La clase solo se guarda si el tema es `clases` o `maestros`; en los demás se ignora.
- Más de 5 comentarios en un día: «Ya mandaste 5 comentarios hoy. Puedes mandar más mañana.» Un reintento con el mismo `p_client_id` devuelve `{ id: null, duplicate: true }`, no guarda nada y no cuenta para el tope. La app lo trata como enviado.
- Responder (`p_reply` con texto) sin decir estado deja el comentario `resuelto`; `p_reply = ''` borra la respuesta; editar la respuesta la vuelve a marcar como no vista por el alumno.
- Los errores de validación llegan en español con códigos que `friendlyError` ya muestra tal cual (P0001, P0002, 22023, 42501).

`submit_feedback` devuelve `{ id, anonymous, duplicate: false }` o, en un reintento, `{ id: null, duplicate: true }`. `feedback_inbox` devuelve:

```json
{
  "counts": { "nuevo": 3, "leido": 1, "resuelto": 8, "total": 12 },
  "rating_30d": { "avg": 4.3, "count": 9 },
  "by_topic": { "clases": 2, "app": 1 },          // sin contar los resueltos
  "filtered_total": 3,                              // cuántos hay con los filtros (para «Ver más»)
  "items": [{
    "id": "…", "created_at": "…", "anonymous": false,
    "author_id": "…", "author_name": "Ana López", "author_phone": "5555-5555", "card_number": "IM-0241",
    "author_role": "student", "author_level": "Nivel 3",
    "topic": "maestros", "class_id": "princ12-lun", "class_name": "Principiante 1/2 Salsa y Bachata",
    "class_weekday": 1, "class_time": "7:00 PM", "class_teacher": "Luis Ramírez",
    "rating": 5, "message": "…", "status": "nuevo",
    "reply": null, "replied_at": null, "replied_by_name": null, "reply_seen_at": null
  }]
}
```

En un anónimo vienen vacíos `author_id`, `author_name`, `author_phone`, `card_number` y `author_level`. Con `p_limit: 0` devuelve solo los conteos (para el aviso del Inicio). Orden: más reciente primero; los anónimos de un día quedan al final de ese día (su hora es la medianoche).

## 4. Código para `academia/assets/js/supabase.js` (agregar tal cual, al final)

```js
// ---------------------------------------------------------------------------
// Comentarios de alumnos (migración 018)
// ---------------------------------------------------------------------------

// Sin la migración 018 la función o la tabla no existen: PostgREST responde 404
// (PGRST202 para funciones, PGRST205 / 42P01 para tablas).
export function isFeedbackMissing(err) {
  return err?.status === 404 || /PGRST202|PGRST205|42P01|could not find|does not exist/i.test(`${err?.code || ''} ${err?.message || ''}`);
}

function feedbackError(err) {
  if (isFeedbackMissing(err)) {
    const error = new Error('Esta función todavía no está lista. Intenta más tarde.');
    error.userMessage = error.message;
    error.missingMigration = true;
    return error;
  }
  return err;
}

/** Manda un comentario. clientId: crypto.randomUUID() generado al abrir el formulario. */
export async function submitFeedback({ clientId, topic, message, rating = null, classId = null, anonymous = false }) {
  try {
    const res = await db.rpc('submit_feedback', {
      p_client_id: clientId,
      p_topic: topic,
      p_message: message,
      p_rating: rating,
      p_class_id: classId,
      p_anonymous: anonymous
    });
    return Array.isArray(res) ? res[0] : res;
  } catch (err) {
    throw feedbackError(err);
  }
}

/**
 * Los comentarios con nombre de la persona con sesión (los anónimos no vuelven).
 * Devuelve null si la migración 018 no está: la app esconde la tarjeta.
 */
export async function fetchMyFeedback(limit = 20) {
  if (!authenticatedProfile?.id) return null;
  try {
    const rows = await db.get('feedback',
      `select=id,created_at,topic,class_id,rating,message,status,reply,replied_at,reply_seen_at&author_id=eq.${authenticatedProfile.id}&order=created_at.desc&limit=${limit}`);
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.warn('[In Motion] Comentarios no disponibles (¿falta la migración 018?):', err.message);
    return null;
  }
}

export async function markFeedbackRepliesSeen() {
  try {
    return Number(await db.rpc('mark_feedback_replies_seen', {})) || 0;
  } catch {
    return 0;
  }
}

/** Solo administración. status: 'nuevo' | 'leido' | 'resuelto' | null. topic: un tema o null. */
export async function fetchFeedbackInbox({ status = null, topic = null, limit = 50, offset = 0 } = {}) {
  try {
    return await db.rpc('feedback_inbox', { p_status: status, p_topic: topic, p_limit: limit, p_offset: offset });
  } catch (err) {
    if (isFeedbackMissing(err)) {
      const error = new Error('Falta ejecutar la migración 018 en Supabase.');
      error.userMessage = error.message;
      error.missingMigration = true;
      throw error;
    }
    throw err;
  }
}

/** Solo administración. reply: null = no cambia, '' = borra, texto = responde. */
export async function updateFeedback({ id, status = null, reply = null }) {
  return db.rpc('feedback_update', { p_id: id, p_status: status, p_reply: reply });
}
```

Notas: `db.get` falla con la tabla inexistente y por eso `fetchMyFeedback` devuelve `null`. El `author_id=eq.` es necesario: administración puede leer todos por RLS y sin ese filtro vería los de todos en «Mis comentarios». `authenticatedProfile` es la variable del módulo que ya usa `updateMyContact`.

## 5. Lado del alumno (también encargado y maestro)

En `academy.js` importa `submitFeedback, fetchMyFeedback, markFeedbackRepliesSeen, fetchFeedbackInbox, updateFeedback` de `./supabase.js`.

### 5.1 Estado y carga

Variables nuevas, junto a las demás de módulo (cerca de `MUSIC_ENABLED`):

```js
// Comentarios (migración 018). En la demo se ven; con datos reales, loadRemoteData lo
// enciende solo si la base ya tiene la tabla (igual que MUSIC_ENABLED con la Rockola).
let FEEDBACK_ENABLED = DEMO_MODE;
let myFeedback = [];          // los míos con nombre, más reciente primero
let feedbackCounts = null;    // solo administración: { nuevo, leido, resuelto, total }
const FEEDBACK_TOPICS = [
  ['clases', 'Las clases'],
  ['maestros', 'Un maestro o maestra'],
  ['videos', 'Los videos para practicar'],
  ['app', 'La app'],
  ['academia', 'La academia (horarios, salón, atención)'],
  ['otro', 'Otra cosa']
];
const FEEDBACK_STATUS_LABELS = { nuevo: 'Nuevo', leido: 'Leído', resuelto: 'Resuelto' };
```

En `loadRemoteData()`, al final (después de la Rockola), un paso 7:

```js
  // 7. Comentarios: se encienden solo si la base ya tiene la tabla (migración 018).
  if (activeRole === 'admin') {
    try {
      feedbackCounts = (await fetchFeedbackInbox({ limit: 0 }))?.counts || null;
    } catch {
      feedbackCounts = null;
    }
    FEEDBACK_ENABLED = Boolean(feedbackCounts);
  } else {
    const mine = await fetchMyFeedback();
    FEEDBACK_ENABLED = Array.isArray(mine);
    myFeedback = mine || [];
  }
```

En la demo `FEEDBACK_ENABLED` ya vale `true` por la declaración: la tarjeta se ve y el formulario se puede llenar, con `myFeedback` vacío. Ver 5.4 para lo que pasa al mandar.

### 5.2 Tarjeta en el Inicio

Función nueva `feedbackCard()` que devuelve `''` si `!FEEDBACK_ENABLED`, si `activeRole === 'admin'` o si `studentPreviewId` (en «Ver como alumno» no se muestra). Se pinta en `renderStudentHome` justo **antes** de `${comingSoonStrip()}`, en `renderGuardianHome` al final del contenido y en `renderTeacherHome` al final del contenido.

Contenido (clase `surface-card feedback-card`, dentro de `<section class="section">`):

- Eyebrow: «Tu opinión»
- Título `h2`: «¿Cómo vamos?»
- Texto: «Cuéntanos qué te gusta y qué podemos mejorar de las clases, los maestros, los videos o la app. Lo lee la administración de In Motion.»
- Botón rojo: «Enviar un comentario» con `data-open-feedback`.
- Si `myFeedback.length > 0`: botón de texto «Mis comentarios (N)» con `data-open-my-feedback`.

**Respuesta sin ver.** Si algún elemento de `myFeedback` tiene `reply` y no tiene `reply_seen_at`, además se pinta un aviso arriba del Inicio, justo después de `${birthdayPromptCard()}` (en los tres inicios), función `feedbackReplyNotice()`:

- `surface-card feedback-reply-notice` con eyebrow «Respuesta de la academia», título «La academia respondió tu comentario» (o «La academia respondió N comentarios» si son varios) y botón rojo «Ver respuesta» con `data-open-my-feedback`.

### 5.3 Formulario (modal)

`data-open-feedback` → `openFeedbackModal()` con `openModal({ title: 'Enviar un comentario', eyebrow: 'Tu opinión', body })`. Guarda `feedbackClientId = crypto.randomUUID()` al abrir (un mismo envío reintentado no se duplica; un modal nuevo es un comentario nuevo). Formulario `id="feedbackForm"`, `class="modal-form"`, `novalidate`:

1. **¿Sobre qué es?** — grupo de radios `name="topic"` con los seis temas de `FEEDBACK_TOPICS`, sin ninguno marcado. Se ven como botones-chip (envuelven en varias filas a 375 px).
2. **¿Qué clase?** (opcional) — `select name="class_id"`, **solo visible** si el tema es `clases` o `maestros` (se muestra u oculta en el listener `change` de `elements.modalLayer`, con un caso para `#feedbackForm`; al ocultarlo se vuelve a la opción vacía). Primera opción «No es de una clase en particular» (valor vacío). Luego las clases: para alumno, primero las suyas (`classesForStudent(currentStudent()?.id)`) en un `optgroup` «Tus clases» y después las demás en «Otras clases»; para maestro, `teacherClasses()` primero; para encargado, todas. Texto de cada opción: `${WEEKDAY_SHORT[item.weekday]} ${item.time} · ${item.name}` (en el tema `maestros` agrega ` · ${item.teacher}`).
3. **¿Cómo calificas tu experiencia?** (opcional) — cinco radios `name="rating"` valores 1 a 5 que se ven como estrellas ★ (accesibles: cada `label` con `aria-label="1 de 5"`… `"5 de 5"`). Un botón de texto pequeño «Quitar calificación» (`data-clear-rating`, caso en `handleModalClick`) que la desmarca.
4. **Tu comentario** — `textarea name="message"` `maxlength="1000"` `rows="5"` con placeholder «¿Qué te gustó? ¿Qué cambiarías?» y contador «0 / 1000» debajo (caso nuevo en `handleModalInput`).
5. **Enviar sin mi nombre** — `checkbox name="anonymous"`. Texto de ayuda debajo, siempre visible: «La academia no verá tu nombre ni tu carné, solo que eres alumno (o maestro o encargado, según tu cuenta) y la clase si la elegiste. Así no te podrá responder, y tu comentario le llega al día siguiente.» Usa la palabra del rol real: «alumno», «maestro» o «encargado».
6. Línea de mensaje `p#feedbackMessage role="status"` y botones: «Cancelar» (`data-close-modal`, claro) y «Enviar comentario» (rojo, submit).

### 5.4 Al mandar (`handleFeedbackSubmit`, en `handleModalSubmit` por `id === 'feedbackForm'`)

Validación en la app, mensaje en `#feedbackMessage` en rojo y foco al campo:

- Sin tema: «Elige sobre qué es tu comentario.»
- Comentario recortado con menos de 3 caracteres: «Escribe tu comentario (al menos unas palabras).»

Luego:

- **Demo** (`!isSupabaseConnected`): cierra el modal y `showToast('Demostración', 'En la demostración el comentario no se envía.')`. No guarda nada.
- **Real**: botón en «Enviando…» y deshabilitado; `await submitFeedback({ clientId: feedbackClientId, topic, message: message.trim(), rating: rating ? Number(rating) : null, classId: classId || null, anonymous })`.
  - Bien: cierra el modal, `showToast('¡Gracias!', anonymous ? 'Tu comentario anónimo le llegará a la academia mañana.' : 'Tu comentario le llegó a la academia. Si te responden, lo verás aquí en tu Inicio.')`. Si no fue anónimo, `myFeedback = (await fetchMyFeedback()) || myFeedback`. `renderAndFocus()`.
  - Error: vuelve el botón, muestra `friendlyError(err, 'No se pudo enviar. Revisa tu conexión e intenta de nuevo.')` en `#feedbackMessage`. **No** generes un `client_id` nuevo: el reintento usa el mismo.

### 5.5 «Mis comentarios» (modal)

`data-open-my-feedback` → `openMyFeedbackModal()`: `openModal({ title: 'Mis comentarios', eyebrow: 'Tu opinión', body })`. Una lista (no tabla) de `myFeedback`, cada uno en un `article.feedback-item`:

- Arriba: etiqueta del tema (`tag`), estrellas si tiene calificación, fecha corta (`formatShortDateLocal(created_at)`, ya existe en `academy.js`) y el estado para la persona: `nuevo` → «Enviado», `leido` → «Leído por la academia», `resuelto` → «Resuelto».
- El comentario (con saltos de línea respetados: `white-space: pre-wrap`).
- Si tiene `reply`: un bloque `.feedback-reply` con «Respuesta de la academia · ‹`formatShortDateLocal(replied_at)`›» y el texto.
- Al pie del modal: «Los comentarios anónimos no aparecen aquí.» y el botón «Enviar otro comentario» (`data-open-feedback`).

Al abrir el modal, si hay respuestas sin ver: `await markFeedbackRepliesSeen()`, luego pon `reply_seen_at` en esos elementos de `myFeedback` en memoria; el aviso del Inicio desaparece en el siguiente render (llama `renderApp()` al cerrar o justo después de marcar, sin cerrar el modal).

### 5.6 «Ver como alumno» y perfil

- Agrega `[data-open-feedback], [data-open-my-feedback]` a la lista de selectores bloqueados en `handleContentClick` cuando `studentPreviewId` (muestra el toast de vista previa que ya existe). De todos modos `feedbackCard()` no se pinta en la vista previa.
- En `openProfile()` (sesión real, no administración), después del formulario «Mis datos», un párrafo con un botón de texto: «¿Algo que quieras decirle a la academia? **Enviar un comentario**» (`data-open-feedback`). Como está dentro de un modal, el clic va en `handleModalClick`: ahí `data-open-feedback` llama `openFeedbackModal()` directamente (`openModal` reemplaza el contenido del modal abierto; no hace falta cerrarlo antes). Lo mismo para «Enviar otro comentario» de 5.5.

## 6. Bandeja «Comentarios» (solo administración)

### 6.1 Ruta y acceso

- En `roleConfig.admin.routes`, después de `datos`: `['comentarios', 'Comentarios', 'chat', { sidebarOnly: true }]`. Queda en el menú lateral, nunca en la barra inferior (ya lleva cinco).
- Ícono `chat` en `icons` (globo de diálogo, mismo trazo que los demás): `'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>'`.
- En `renderers`: `'admin:comentarios': renderAdminFeedback`.
- En el celular la ruta también está en el menú lateral (botón de menú; `navMarkup` sin `mobile` no filtra `sidebarOnly`), y además se llega desde el aviso del Inicio (6.4).
- Demo: estado vacío «Los comentarios solo funcionan con datos reales.» Si `fetchFeedbackInbox` lanza un error con `missingMigration`: «Falta ejecutar la migración 018 en Supabase.»

### 6.2 Carga

`renderAdminFeedback()` es síncrona como las demás: devuelve el encabezado, los filtros y un `<div id="feedbackInboxBody">` con «Cargando…», y agenda `queueMicrotask(loadFeedbackInbox)`. Estado en memoria: `feedbackFilter = { status: 'nuevo', topic: null }`, `feedbackInbox = null`, `feedbackLimit = 50`. `loadFeedbackInbox()` llama `fetchFeedbackInbox({ ...feedbackFilter, limit: feedbackLimit })`, guarda el resultado, actualiza `feedbackCounts = result.counts` y pinta `#feedbackInboxBody`. Guarda también `feedbackInboxAt = Date.now()` y la clave de filtros con que se cargó (`JSON.stringify({ ...feedbackFilter, limit: feedbackLimit })`). `renderAdminFeedback()` solo agenda la carga si la clave cambió o pasaron más de 60 s; si no, pinta el resultado guardado directamente. Cambiar un filtro, «Ver más», responder o cambiar un estado ponen `feedbackInboxAt = 0` y siempre vuelven a cargar.

Encabezado (`page-heading`): eyebrow «Administración», `h1` «Comentarios», texto «Lo que alumnos, encargados y maestros le dicen a la academia.»

### 6.3 Contenido

1. **Resumen** (tres tarjetas pequeñas en fila, se apilan a 375 px): «Nuevos» (`counts.nuevo`), «Calificación de los últimos 30 días» (`rating_30d.avg` con una estrella y «de N calificaciones»; «Sin calificaciones» si `count` es 0), «Total recibidos» (`counts.total`).
2. **Filtros** (fila que se apila a 375 px): pestañas de estado «Nuevos (N)», «Leídos (N)», «Resueltos (N)», «Todos (N)» (`data-feedback-status`, la activa con `is-active`); y un `select` de tema «Todos los temas» + los seis temas (`data-feedback-topic`; en `by_topic` viene cuántos hay sin resolver por tema: muéstralo entre paréntesis).
3. **Lista** de `items` (no tabla; tarjetas `article.feedback-item` una debajo de otra):
   - Línea 1: etiqueta del tema, estrellas, fecha. En un anónimo solo la fecha con `formatShortDateLocal(created_at)` (sin hora: la base la guarda redondeada al día). En los demás, fecha y hora con `formatDateTime(created_at)` (ya existe en `academy.js`; usa la hora del dispositivo, que en la academia es la de Guatemala).
   - Línea 2, quién: «Ana López · IM-0241 · Nivel 3 · Alumno»; en un anónimo «Anónimo · Alumno» (rol traducido: student → Alumno, teacher → Maestro, guardian → Encargado, admin → Administración).
   - Si tiene clase: «Clase: Lun 7:00 PM · Principiante 1/2 Salsa y Bachata · Luis Ramírez».
   - El comentario (`white-space: pre-wrap`, escapado).
   - Si tiene respuesta: bloque `.feedback-reply` «Respondió ‹replied_by_name› · ‹`formatDateTime(replied_at)`›» + texto + «La persona ya la vio» si `reply_seen_at`.
   - Acciones (botones pequeños): si `nuevo`, «Marcar leído» (`data-feedback-set="leido"`); si no es `resuelto`, «Resolver» (`data-feedback-set="resuelto"`); si es `resuelto` o `leido`, «Volver a nuevo» (`data-feedback-set="nuevo"`); si no es anónimo, «Responder» o «Editar respuesta» (`data-feedback-reply`); si no es anónimo y `buildWhatsAppUrl(author_phone, …)` da una URL, enlace «WhatsApp» (`target="_blank" rel="noopener"`) con el mensaje «Hola ‹nombre›, te escribimos de In Motion por tu comentario en la app.». Cada botón lleva `data-feedback-id`.
4. Si `items.length < filtered_total`: botón «Ver más» que sube `feedbackLimit` en 50 y vuelve a cargar.
5. Vacío: con filtro «Nuevos», «No hay comentarios nuevos.»; con otros, «No hay comentarios con este filtro.»

### 6.4 Aviso en el Inicio de administración

En `renderAdminHome`, después de `${monthOpenNotice()}`: si `FEEDBACK_ENABLED` y `feedbackCounts`, una tarjeta `surface-card admin-notice`:

- Con nuevos: eyebrow «Comentarios», título «1 comentario nuevo» o «N comentarios nuevos», botón rojo pequeño «Ver comentarios» (`data-go="comentarios"`).
- Sin nuevos: una línea discreta en la misma sección «Comentarios: no hay nuevos.» con el botón de texto «Ver todos →» (`data-go="comentarios"`). Así en el celular siempre hay cómo llegar.

### 6.5 Responder y cambiar estado

- Los botones de la bandeja están en la página: van en `handleContentClick`; el filtro de tema va en el listener `change` de `elements.content`. Los del modal de respuesta, en `handleModalClick` / `handleModalSubmit`.
- `data-feedback-set` → `await updateFeedback({ id, status })`, toast «Guardado.», recarga la bandeja.
- `data-feedback-reply` → modal «Responder comentario» (eyebrow «Comentarios») con el comentario original arriba (escapado, en un bloque gris), `textarea name="reply"` `maxlength="1000"` con la respuesta actual si la hay, la nota «Le aparece a la persona en su Inicio de la app.», y botones «Cancelar», «Borrar respuesta» (solo si ya tiene; manda `reply: ''`) y «Enviar respuesta» (rojo). Formulario `id="feedbackReplyForm"` con `data-feedback-id`, manejado en `handleModalSubmit`. Respuesta vacía al enviar: «Escribe la respuesta.» Bien: cierra, toast «Respuesta enviada.», recarga la bandeja (el comentario queda «Resuelto»).
- Errores con `friendlyError`.

## 7. Privacidad y notas

- **Sin analítica.** No agregues ningún evento de la analítica de uso (017) al mandar un comentario: cruzaría la hora del evento con la persona y rompería el anonimato. Abrir los modales tampoco genera `screen_view` (no son pantallas). Si la analítica ya está construida, no toques nada de ella.
- El texto del comentario nunca se manda a ningún otro lado ni se escribe en `console.log`.
- Teens son menores: el formulario es el mismo; la academia responde dentro de la app. Que los encargados vean los comentarios de sus hijos queda fuera.
- Desde la app nadie puede saber quién mandó un anónimo, tampoco administración: no se guarda el autor, la hora va redondeada al día, no hay orden de llegada, administración no lee la tabla directo y la bandeja muestra los anónimos recién al día siguiente (así no se puede ver la hora en que llegó), y el tope diario guarda la persona como un resumen con una sal que se borra con el primer comentario de un día posterior. Si alguien eligió una clase pequeña o de un solo maestro, la clase y el rol pueden delatarlo: la ayuda del formulario ya lo advierte. Límite honesto: quien administra la base en el panel de Supabase tiene acceso a todo (incluidos los registros del servidor) y el mismo día podría deducirlo; por eso la ayuda del formulario habla de «la academia» y no promete más.

## 8. Operación

- Mariano ejecuta `docs/migrations/018_comentarios_alumnos.sql` en el editor SQL de Supabase **antes** de publicar el código. Sin la migración la app sigue funcionando: la tarjeta no aparece para alumnos y la bandeja dice que falta la migración.
- Tamaño: un comentario son menos de 2 KB; no hace falta borrado programado.

## 9. Archivos que se pueden tocar

- `docs/migrations/018_comentarios_alumnos.sql` (copia exacta, nuevo)
- `academia/assets/js/supabase.js` (solo agregar lo de la sección 4)
- `academia/assets/js/academy.js` (secciones 5 y 6)
- `academia/assets/css/academy-theme.css` (estilos de la tarjeta, chips de tema, estrellas, lista y bandeja)
- `.delegacion.md` en la raíz (el informe que pide la sección 0; nuevo)
- `AGENTS.md`: un punto nuevo «Comentarios de alumnos (migración 018)» de 3 a 5 líneas: dónde se mandan, que la bandeja es solo de administración, que los anónimos no guardan autor y que no se registran en la analítica.

Nada más.

## 10. Comprobaciones de aceptación

### 10.1 Sin base (estáticas)

1. `node --check` pasa en `academy.js` y `supabase.js`.
2. `cmp docs/comentarios/018_comentarios_alumnos.sql docs/migrations/018_comentarios_alumnos.sql` no muestra diferencias.
3. `academy.css` no cambió (`git diff --stat`).
4. Todo `message`, `reply`, `author_name`, `class_name` y `class_teacher` pasa por `escapeHtml` (revisar con `grep -n "\.message\|\.reply\b\|author_name\|class_name\|class_teacher" academia/assets/js/academy.js`).
5. No hay ningún `track(` ni `console.log` con el texto de un comentario.

### 10.2 En el navegador (`python3 -m http.server 5500`)

6. `academia/?demo` como alumno: la tarjeta «¿Cómo vamos?» sale antes de la tira «Pronto»; el formulario muestra el selector de clase solo con «Las clases» o «Un maestro o maestra»; sin tema muestra «Elige sobre qué es tu comentario.»; al enviar sale el toast de demostración.
7. Lo mismo como encargado y como maestro (tarjeta al final del Inicio).
8. Como administración en la demo: «Comentarios» en el menú lateral con el ícono de globo; la pantalla dice «Los comentarios solo funcionan con datos reales.»; la barra inferior no cambió.
9. A 375 px: los chips de tema envuelven, las estrellas se pueden tocar, el modal no tiene scroll horizontal, las tarjetas de resumen de la bandeja se apilan.
10. Consola sin errores en `academia/` y `academia/?demo`, a 375 px y 1280 px. Excepción esperada: con sesión real y **sin** la migración 018, `db.get`/`db.rpc` dejan un `console.error` de 404 y la app un `console.warn`; eso no cuenta como fallo.

### 10.3 Con la base (las hace Mariano o Claude después de correr la 018)

11. Como alumno real: mandar un comentario de «Un maestro o maestra» con clase y 5 estrellas → toast «¡Gracias!»; «Mis comentarios (1)» aparece en la tarjeta.
12. Mandar otro anónimo → toast de anónimo; no aparece en «Mis comentarios».
13. Como administración: el mismo día el Inicio dice «1 comentario nuevo» (el anónimo todavía no sale). Al día siguiente (o, para probarlo ya, restando un día a `created_at` del anónimo en el editor SQL) dice «2 comentarios nuevos»; el anónimo dice «Anónimo · Alumno», solo fecha, sin «Responder» ni WhatsApp.
14. Responder el primero → queda «Resuelto»; el alumno, al recargar, ve «La academia respondió tu comentario»; al abrir «Ver respuesta» el aviso desaparece y en la bandeja sale «La persona ya la vio».
15. Con la sesión del alumno, en la consola: `rpc/feedback_inbox` responde «Permiso denegado.» y `rest/v1/feedback?select=id,message,anonymous` devuelve solo sus comentarios con nombre, y `rest/v1/feedback?select=client_id` responde «permission denied».
16. Sexto comentario del día → «Ya mandaste 5 comentarios hoy. Puedes mandar más mañana.»
17. Modo avión, mandar, volver a conectar y tocar otra vez «Enviar comentario» en el mismo modal → llega una sola vez.
