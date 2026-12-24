# Analítica de uso propia para In Motion: especificación para construir

Versión 1 · 1 de diciembre de 2026 · para Gemini (modo Task) o Antigravity

Este documento es el encargo completo. Ya está en el repo como `docs/analitica/ESPECIFICACION.md`, junto a `docs/analitica/017_analitica_de_uso.sql`. La carpeta real del repo es `/Users/mac/Projects/inmotion-app` (AGENTS.md todavía menciona `~/Documents/Inmotion`, una ruta vieja). Quien lo construya no necesita nada más que este archivo y el repositorio `inmotion-app`. La base de datos (migración 017) y los módulos de seguimiento ya están escritos y probados; lo que falta es conectarlos a la app, construir el tablero y el aviso de privacidad.

---

## 0. Encargo para pegar en Gemini Task (un solo párrafo)

> Encargo de Claude para Sage Point Analytics. Carpeta: `/Users/mac/Projects/inmotion-app`. Lee primero `AGENTS.md` completo y luego `docs/analitica/ESPECIFICACION.md` completo, y construye la analítica de uso exactamente como dice la especificación: copia `docs/analitica/017_analitica_de_uso.sql` a `docs/migrations/017_analitica_de_uso.sql` sin cambiarla, crea `academia/assets/js/analytics.js` y `assets/js/analytics.js` con el código de las secciones 4.1 y 4.3, agrega `sendAnalyticsEvents` a `academia/assets/js/supabase.js` y `analytics` a `assets/js/config.js`, conecta cada evento de la sección 5 en el archivo y la función que indica, construye la pantalla «Uso de la app» de la sección 6 y el aviso y la opción de privacidad de la sección 7. Límites: no toques otros archivos que los nombrados en la sección 9; sin dependencias nuevas, sin build, sin commit, sin push, sin desplegar; no cambies la migración 017 ni ejecutes nada en Supabase; no borres archivos; respeta los cambios sin commitear que ya hay en `academy.js` y `supabase.js`. Terminado cuando se cumplan todas las comprobaciones de la sección 10 que se pueden hacer sin la base (10.1 y 10.2) y `node --check` pase en todos los .js cambiados. Al terminar escribe `.delegacion.md` en la carpeta con primera línea `DELEGACION_OK AN17` o `DELEGACION_BLOQUEADA AN17` y el motivo, luego la lista de archivos cambiados y un resumen de tres líneas, y repite esa primera línea en el chat.

---

## 1. Qué se quiere y por qué

Mariano quiere saber cómo se usa la app de la academia, al estilo de PostHog, pero con los datos en la misma base de Supabase y sin servicios de terceros:

- quién usa qué, separado por rol (alumno, maestro, administración, encargado) y por nivel;
- las pantallas y funciones más usadas;
- videos abiertos, cuánto de cada video se ve de verdad y cuáles se terminan;
- los pasos de cada video que más se buscan y se repiten;
- ingresos a la app, contraseñas cambiadas, pagos registrados y demás acciones del equipo;
- embudo: entra a la app → abre los videos → abre un video → termina un video;
- usuarios activos por día y semana, y retención semanal por cohortes;
- sesiones, duración, dispositivos (móvil o computadora, iOS o Android, app instalada o navegador) y horas de uso;
- búsquedas del catálogo, sobre todo las que no encuentran nada;
- errores de JavaScript que les salen a las personas;
- la línea de tiempo de una persona (qué hizo y cuándo) y quién nunca ha entrado.

Fuera de alcance: grabación de sesiones (rrweb pesa unos 50 KB y graba datos personales en pantalla; no se incluye), mapas de calor de clics, pruebas A/B, envío a servicios externos.

## 2. Reglas del repositorio que aplican (de `AGENTS.md`)

- Sitio estático sin build ni framework, módulos ES nativos. **Sin dependencias nuevas**: las gráficas se dibujan con HTML, CSS y SVG en línea.
- `academia/` y el catálogo (raíz) **no comparten código**. Por eso hay dos módulos de analítica casi iguales; lo que comparten es `localStorage` (mismo dominio).
- El estilo de la app va en `academia/assets/css/academy-theme.css`, nunca en `academy.css`. Un solo rojo: `var(--red)`.
- UI y comentarios en español; nombres de variables y funciones en inglés. Textos al usuario en **tú**.
- `?demo` (modo demostración, `DEMO_MODE`) nunca registra nada. «Ver como alumno» (`studentPreviewId`) tampoco.
- Antes de dar por terminado: `python3 -m http.server 5500`, abrir las dos superficies, consola sin errores, probar a 375 px de ancho.

## 3. Base de datos (migración 017, ya escrita y probada)

Archivo: `docs/analitica/017_analitica_de_uso.sql`. Se copia tal cual a `docs/migrations/017_analitica_de_uso.sql`. La ejecuta Mariano en el editor SQL de Supabase después de la 016. Se puede correr más de una vez.

Qué crea:

| Objeto | Para qué | Quién puede |
| --- | --- | --- |
| `profiles.analytics_opt_out` (boolean, default false) | «No registrar mi uso» | cada quien, por la RPC |
| `profiles.analytics_notice_seen_at` (timestamptz) | Aviso de privacidad visto | cada quien, por la RPC |
| tabla `app_events` | un renglón por evento | **solo administración lee**; nadie escribe directo |
| `log_events(p_events jsonb)` | guarda un lote de hasta 50 eventos; descarta los eventos de equipo (pagos, conciliación, listas, etc.) si los manda un alumno o encargado, y deja `view_role` solo si es uno de los cuatro roles | cualquier usuario con sesión |
| `set_my_analytics_prefs(p_notice_seen, p_opt_out)` | aviso visto / no registrar | cada quien, solo su perfil |
| `analytics_dashboard(p_from, p_to, p_roles, p_level, p_exclude_samples)` | todo el tablero en un jsonb | solo administración |
| `analytics_person(p_profile_id, p_limit)` | línea de tiempo de una persona | solo administración |
| `analytics_purge(p_days)` | borrar eventos viejos (mínimo 30 días) | solo administración |

Columnas de `app_events` (`route` en la app es `portal:pantalla`, p. ej. `student:inicio`; en el catálogo es `catalogo`): `id`, `client_event_id` (único, evita duplicados al reintentar), `occurred_at`, `received_at`, `profile_id`, `role`, `level`, `view_role`, `session_id`, `device_id`, `surface` (`academia` | `catalogo`), `event`, `route`, `props` (jsonb ≤ 2 KB), `device` (jsonb), `app_version`.

Garantías de seguridad (probadas en una base local con las migraciones 001 a 016):

- `log_events` toma `profile_id`, `role` y `level` de la sesión (`auth.uid()`), nunca del navegador: nadie puede registrar eventos a nombre de otro.
- Insertar, cambiar o borrar directo en `app_events` da «permission denied» para `anon` y `authenticated`.
- Un alumno que consulta `app_events` recibe 0 filas; `analytics_dashboard` y `analytics_person` le responden «Permiso denegado».
- Sin sesión (`anon`), `log_events` no se puede ejecutar.
- Ignora eventos con nombre o ids inválidos, recorta `props` de más de 2 KB, corrige horas del futuro o de hace más de 7 días, rechaza lotes de más de 50 y deja de guardar después de 3000 eventos por persona por hora.
- Si la persona marcó «No registrar mi uso», `log_events` responde 0 y no guarda nada.
- Un alumno no puede inflar métricas del equipo: un `payment_registered` mandado por un alumno se descarta.
- Reenviar el mismo evento (mismo `id`) no lo duplica.

`analytics_dashboard` responde (claves del jsonb):

| Clave | Contenido |
| --- | --- |
| `kpis` | `active_users`, `sessions`, `events`, `avg_session_minutes`, `dau` (el día `p_to`), `wau` (7 días hasta `p_to`), `mau` (30 días hasta `p_to`, aunque el rango sea más corto), `people_with_account`, `people_never_used`, `video_opens`, `video_completes`, `logins`, `payments_registered` (lo registra el equipo: cuenta sin el filtro de rol ni de nivel) |
| `active_by_day` | `[{day, users, sessions}]` |
| `active_by_week` | `[{week, role, users}]` (semana empieza lunes) |
| `top_screens` | `[{route, views, users, avg_seconds}]` (tiempo hasta el siguiente evento de la sesión, tope 30 min) |
| `features` | `[{event, role, count, users}]` sin `screen_view`, `video_progress` ni `app_error` |
| `videos` | `[{video_id, title, opens, users, completes, avg_max_pct, avg_steps_seen_pct, watched_minutes, p25, p50, p75, p90}]` (de los `video_close` toma el mayor por sesión y video, porque al ocultar la página se manda uno parcial) |
| `steps` | `[{video_id, step_name, jumps, repeats, users}]` |
| `searches` | `[{query, count, zero_results, users}]` |
| `funnel` | 4 pasos `[{step, users}]` en orden; cada paso cuenta solo si pasó después del anterior |
| `retention` | 8 cohortes semanales `[{cohort, size, weeks:[n0..n7]}]`; `null` = semana que aún no llega |
| `by_level` | solo alumnos: `[{level, users, sessions, video_opens, video_completes}]` |
| `devices` | `[{device_type, os, pwa, sessions, users}]` |
| `heatmap` | `[{dow (1 = lunes), hour (0-23, Guatemala), sessions}]` |
| `errors` | `[{message, count, users, last}]` |
| `people` | hasta 500: `[{id, name, role, level, card_number, has_account, last_seen, sessions, active_days, video_opens, video_completes}]` |

Fechas: `p_from` y `p_to` son días de Guatemala, ambos incluidos, máximo 400 días. `p_roles` null = todos. `p_exclude_samples` (true por defecto) deja fuera los 14 perfiles de muestra con teléfono 5555-01xx.

Rendimiento medido en local con datos de prueba exagerados (300 000 eventos de 150 personas en 90 días, cuatro veces lo esperado y con sesiones de un solo evento): 90 días unos 7 s, 30 días unos 4 s, 7 días unos 3 s. Solo se leen las filas del rango, de los últimos 30 días y de las 8 semanas de retención; primera y última vez de cada persona salen de un agregado por índice. El tablero abre con 30 días por defecto. Supabase corta las consultas a los 8 s: si «90 días» o «Este año» llegan a fallar, el mensaje es «El rango es muy grande, prueba con uno más corto.»

## 4. Módulos de seguimiento (código listo)

Cómo funciona: cada evento lleva el `uid` de la persona y se agrega a una cola en `localStorage['inmotion_analytics_queue']` (máximo 500) y se manda en lotes cada 8 segundos, o al juntar 20, o al ocultar la página (`fetch` con `keepalive`). Antes de mandar se descartan los eventos de otro `uid` (otra persona que usó el mismo teléfono). Si falla por conexión, se reintenta a los 30 s; si la RPC no existe (404, falta la migración), deja de intentar hasta recargar. La sesión de analítica (`inmotion_analytics_session`) termina tras 30 minutos sin eventos y la comparten la app y el catálogo; el dispositivo tiene un id propio (`inmotion_analytics_device`). Con cada evento va `device`: tipo, sistema, navegador, si es la app instalada (`pwa`), ancho de pantalla e idioma.

### 4.1 `academia/assets/js/analytics.js` (archivo nuevo, copiar tal cual)

```js
// ==============================================================================
// IN MOTION ACADEMY - ANALÍTICA DE USO PROPIA (migración 017)
// Sin dependencias. Los eventos se guardan en una cola en localStorage, que comparte
// con el catálogo de videos (misma clave), y se mandan en lotes a la RPC log_events.
// La persona, el rol y el nivel los pone la base con la sesión: aquí nunca se mandan
// nombres, teléfonos, correos ni contraseñas.
// ==============================================================================
import { sendAnalyticsEvents } from './supabase.js';

const QUEUE_KEY = 'inmotion_analytics_queue';
const SESSION_KEY = 'inmotion_analytics_session';
const DEVICE_KEY = 'inmotion_analytics_device';
const FAILED_LOGINS_KEY = 'inmotion_analytics_failed_logins';
export const ANALYTICS_VERSION = '2026-12';
const SURFACE = 'academia';
const SESSION_IDLE_MS = 30 * 60 * 1000;
const MAX_QUEUE = 500;
const BATCH_SIZE = 50;
const KEEPALIVE_BATCH = 20;
const FLUSH_DELAY_MS = 8000;
const RETRY_DELAY_MS = 30000;
const MAX_ERRORS_PER_LOAD = 5;

let enabled = false;
let paused = false;
let broken = false;
let viewRole = null;
let currentRoute = null;
let lastScreenKey = null;
let flushTimer = null;
let flushing = false;
let inFlight = null;
let errorsSent = 0;
let deviceCache = null;
let sessionUid = null;

function currentUid() {
  return sessionUid;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function readQueue() {
  const queue = readJson(QUEUE_KEY, []);
  return Array.isArray(queue) ? queue : [];
}

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function deviceId() {
  let id = readJson(DEVICE_KEY, null);
  if (typeof id !== 'string') {
    id = uuid();
    writeJson(DEVICE_KEY, id);
  }
  return id;
}

// Una sesión termina tras 30 minutos sin eventos. La comparten la app y el catálogo.
function currentSession() {
  const now = Date.now();
  const saved = readJson(SESSION_KEY, null);
  const id = saved && typeof saved.id === 'string' && now - Number(saved.last) < SESSION_IDLE_MS ? saved.id : uuid();
  writeJson(SESSION_KEY, { id, last: now });
  return id;
}

function deviceInfo() {
  if (deviceCache) return deviceCache;
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const type = /iPad|Tablet/i.test(ua) || iPadOS ? 'tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop';
  const os = /iPhone|iPad|iPod/.test(ua) || iPadOS ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux|CrOS/.test(ua) ? 'Linux' : 'otro';
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung'
    : /Edg\//.test(ua) ? 'Edge'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : 'otro';
  let pwa = false;
  try {
    pwa = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  } catch {}
  deviceCache = { type, os, browser, pwa, w: window.innerWidth || 0, lang: (navigator.language || '').slice(0, 10) };
  return deviceCache;
}

// Solo valores simples y cortos: nunca objetos con datos personales.
function cleanProps(props) {
  const out = {};
  for (const [key, value] of Object.entries(props || {}).slice(0, 20)) {
    if (value == null) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 200);
    else if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
    } else if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.slice(0, 20).map((v) => String(v).slice(0, 40));
  }
  return out;
}

function scheduleFlush(delay) {
  // Si ya hay un envío programado más pronto, se deja: así un flujo constante de
  // eventos no lo pospone para siempre.
  if (flushTimer && delay > 0) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushAnalytics();
  }, delay);
}

export function track(event, props = {}) {
  if (!enabled || paused || broken || !sessionUid) return;
  if (!/^[a-z][a-z0-9_]{1,47}$/.test(event)) return;
  const queue = readQueue();
  queue.push({
    id: uuid(),
    uid: sessionUid,
    at: new Date().toISOString(),
    event,
    surface: SURFACE,
    route: currentRoute,
    view_role: viewRole,
    session_id: currentSession(),
    device_id: deviceId(),
    props: cleanProps(props),
    device: deviceInfo(),
    app_version: ANALYTICS_VERSION
  });
  writeJson(QUEUE_KEY, queue.slice(-MAX_QUEUE));
  scheduleFlush(queue.length >= 20 ? 0 : FLUSH_DELAY_MS);
}

export async function flushAnalytics({ keepalive = false } = {}) {
  // Si ya hay un envío en curso, se espera a que termine (salvo al cerrar la página,
  // donde no hay tiempo: ese lote sale en la próxima visita y la base ignora repetidos).
  if (flushing) {
    if (keepalive || !inFlight) return;
    await inFlight.catch(() => {});
  }
  if (!enabled || broken || flushing) return;
  // Eventos de otra persona que usó este dispositivo antes: nunca se mandan con esta sesión.
  const uid = currentUid();
  const all = readQueue();
  const mine = all.filter((item) => item?.uid === uid);
  if (mine.length !== all.length) writeJson(QUEUE_KEY, mine);
  const batch = mine.slice(0, keepalive ? KEEPALIVE_BATCH : BATCH_SIZE);
  if (!uid || !batch.length) return;
  flushing = true;
  const drop = () => {
    const sent = new Set(batch.map((item) => item?.id));
    const rest = readQueue().filter((item) => !sent.has(item?.id));
    writeJson(QUEUE_KEY, rest);
    return rest.length;
  };
  try {
    inFlight = sendAnalyticsEvents(batch, { keepalive });
    await inFlight;
    if (drop() > 0) scheduleFlush(0);
  } catch (err) {
    if (err?.status === 404) broken = true; // falta la migración 017: no insistir en esta carga
    else if (err?.status === 400) drop(); // lote rechazado: se descarta para no trabar la cola
    else scheduleFlush(RETRY_DELAY_MS); // sin conexión o sesión vencida: se reintenta
  } finally {
    flushing = false;
    inFlight = null;
  }
}

// Se llama al entrar con sesión real (nunca en ?demo). uid es el id de Supabase Auth
// (authenticatedUser.id); optOut viene de profiles.analytics_opt_out. silent: true al
// volver a encender el registro desde «Mis datos» (no es una entrada nueva a la app).
export function startAnalytics({ uid, role, optOut = false, restored = false, silent = false }) {
  sessionUid = uid || null;
  if (optOut || !sessionUid) {
    enabled = false;
    writeJson(QUEUE_KEY, readQueue().filter((item) => item?.uid !== sessionUid));
    return;
  }
  enabled = true;
  paused = false;
  viewRole = role || null;
  lastScreenKey = null;
  if (!silent) track('app_open', { restored, load_ms: Math.round(performance.now()) });
  flushAnalytics();
}

// «Ver como alumno»: mientras dure no se registra nada (no son acciones del alumno).
export function setAnalyticsPaused(on) {
  paused = Boolean(on);
  if (!paused) lastScreenKey = null;
}

// Desde renderApp: un screen_view solo cuando cambia el portal o la pantalla.
export function trackScreen(role, route) {
  viewRole = role || viewRole;
  // La ruta lleva el portal: «student:inicio» y «admin:inicio» son pantallas distintas.
  currentRoute = route ? `${viewRole}:${route}` : null;
  const key = currentRoute;
  if (key === lastScreenKey) return;
  lastScreenKey = key;
  track('screen_view');
}

// Al cerrar sesión: se intenta mandar lo pendiente y se limpia todo para que la
// siguiente persona en este dispositivo no herede eventos ni sesión.
// logout: false al apagar el registro desde «Mis datos» (no es un cierre de sesión).
export async function stopAnalytics({ logout = true } = {}) {
  if (logout) track('logout');
  // Hasta 5 envíos para vaciar lo pendiente de esta persona antes de cerrar.
  for (let i = 0; i < 5; i += 1) {
    try {
      await flushAnalytics();
    } catch {}
    if (broken || !readQueue().some((item) => item?.uid === sessionUid)) break;
  }
  enabled = false;
  lastScreenKey = null;
  sessionUid = null;
  writeJson(QUEUE_KEY, []);
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {}
}

export function noteFailedLogin() {
  writeJson(FAILED_LOGINS_KEY, (Number(readJson(FAILED_LOGINS_KEY, 0)) || 0) + 1);
}

export function takeFailedLogins() {
  const count = Number(readJson(FAILED_LOGINS_KEY, 0)) || 0;
  try {
    localStorage.removeItem(FAILED_LOGINS_KEY);
  } catch {}
  return count;
}

function trackError(message, source, line) {
  if (errorsSent >= MAX_ERRORS_PER_LOAD) return;
  errorsSent += 1;
  track('app_error', {
    message: String(message || 'Error').slice(0, 160),
    source: String(source || '').split('/').pop().slice(0, 60),
    line: Number(line) || 0
  });
}

window.addEventListener('error', (event) => trackError(event.message, event.filename, event.lineno));
window.addEventListener('unhandledrejection', (event) => trackError(event.reason?.message || String(event.reason), 'promise', 0));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushAnalytics({ keepalive: true });
});

window.addEventListener('pagehide', () => flushAnalytics({ keepalive: true }));
window.addEventListener('appinstalled', () => track('pwa_installed'));
```

### 4.2 Agregar a `academia/assets/js/supabase.js`

Al final del archivo (usa `authFetch`, `getHeaders`, `currentAuthToken` y `readOnlyPreview`, que ya existen en ese módulo):

```js
/**
 * Analítica de uso (migración 017): manda un lote de eventos a log_events.
 * Con keepalive (al cerrar la página) no se renueva la sesión: se usa el token actual.
 */
export async function sendAnalyticsEvents(events, { keepalive = false } = {}) {
  if (!currentAuthToken) {
    const err = new Error('Sin sesión para analítica');
    err.status = 0;
    throw err;
  }
  const url = `${SUPABASE_URL}/rest/v1/rpc/log_events`;
  const init = { method: 'POST', body: JSON.stringify({ p_events: events }), keepalive };
  // En «Ver como alumno» authFetch corta toda escritura; estos son eventos de la propia
  // administración (la cola está en pausa durante la vista), así que salen con fetch directo.
  const direct = keepalive || readOnlyPreview;
  const res = direct ? await fetch(url, { ...init, headers: getHeaders() }) : await authFetch(url, init);
  if (!res.ok) {
    const err = new Error(`log_events ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** Aviso de privacidad visto y «No registrar mi uso». Devuelve el perfil actualizado en memoria. */
export async function setMyAnalyticsPrefs({ noticeSeen = null, optOut = null } = {}) {
  const prefs = await db.rpc('set_my_analytics_prefs', { p_notice_seen: noticeSeen, p_opt_out: optOut });
  if (authenticatedProfile && prefs) authenticatedProfile = { ...authenticatedProfile, ...prefs };
  return authenticatedProfile;
}

/** Tablero de uso (solo administración). from y to: 'YYYY-MM-DD' de Guatemala. */
export async function fetchAnalyticsDashboard({ from, to, roles = null, level = null }) {
  return db.rpc('analytics_dashboard', { p_from: from, p_to: to, p_roles: roles, p_level: level, p_exclude_samples: true });
}

/** Línea de tiempo de una persona (solo administración). */
export async function fetchAnalyticsPerson(profileId, limit = 300) {
  return db.rpc('analytics_person', { p_profile_id: profileId, p_limit: limit });
}
```

Comprueba antes que `db.rpc` devuelva el cuerpo JSON tal cual (un objeto para `analytics_dashboard`, un arreglo para `analytics_person`); si lo envuelve, ajusta estas funciones, no `db.rpc`.

### 4.3 `assets/js/analytics.js` (catálogo, archivo nuevo, copiar tal cual)

Incluye `trackVideo`, que mide el video: marca cada segundo reproducido una sola vez (cobertura, `max_pct`) y suma aparte el tiempo total reproducido (`watched_seconds`, incluye repeticiones de un paso). Saltar o adelantar no cuenta como visto. Hitos 25, 50, 75 y 90 % de cobertura (`video_progress`). Se considera **terminado** (`video_complete`) al cubrir el 80 % o al llegar al final con al menos 50 % cubierto.

```js
// ==============================================================================
// CATÁLOGO DE VIDEOS - ANALÍTICA DE USO PROPIA (migración 017)
// Copia independiente del de la academia (las dos superficies no comparten código).
// Comparte con la academia, por localStorage del mismo dominio: la cola de eventos,
// la sesión de analítica, el id del dispositivo y la sesión de Supabase.
// ==============================================================================
import { APP_CONFIG } from './config.js';

const SUPABASE_URL = APP_CONFIG.analytics.supabaseUrl;
const SUPABASE_KEY = APP_CONFIG.analytics.supabaseKey;
const AUTH_STORAGE_KEY = 'inmotion_supabase_auth_session'; // misma clave que academia/assets/js/supabase.js
const CATALOG_ROLE_KEY = 'inmotion_catalog_role';
const QUEUE_KEY = 'inmotion_analytics_queue';
const SESSION_KEY = 'inmotion_analytics_session';
const DEVICE_KEY = 'inmotion_analytics_device';
const ANALYTICS_VERSION = '2026-12';
const SURFACE = 'catalogo';
const SESSION_IDLE_MS = 30 * 60 * 1000;
const MAX_QUEUE = 500;
const BATCH_SIZE = 50;
const KEEPALIVE_BATCH = 20;
const FLUSH_DELAY_MS = 8000;
const RETRY_DELAY_MS = 30000;
const MAX_ERRORS_PER_LOAD = 5;

let broken = false;
let flushTimer = null;
let flushing = false;
let inFlight = null;
let errorsSent = 0;
let deviceCache = null;
// Funciones que corren justo antes de mandar la cola al ocultar o cerrar la página
// (trackVideo registra la suya para que su video_close salga en ese mismo envío).
const hideHooks = new Set();

function currentUid() {
  const s = readJson(AUTH_STORAGE_KEY, null);
  return s?.user?.id || null;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function readQueue() {
  const queue = readJson(QUEUE_KEY, []);
  return Array.isArray(queue) ? queue : [];
}

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function deviceId() {
  let id = readJson(DEVICE_KEY, null);
  if (typeof id !== 'string') {
    id = uuid();
    writeJson(DEVICE_KEY, id);
  }
  return id;
}

function currentSession() {
  const now = Date.now();
  const saved = readJson(SESSION_KEY, null);
  const id = saved && typeof saved.id === 'string' && now - Number(saved.last) < SESSION_IDLE_MS ? saved.id : uuid();
  writeJson(SESSION_KEY, { id, last: now });
  return id;
}

function deviceInfo() {
  if (deviceCache) return deviceCache;
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const type = /iPad|Tablet/i.test(ua) || iPadOS ? 'tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop';
  const os = /iPhone|iPad|iPod/.test(ua) || iPadOS ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux|CrOS/.test(ua) ? 'Linux' : 'otro';
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung'
    : /Edg\//.test(ua) ? 'Edge'
    : /CriOS|Chrome\//.test(ua) ? 'Chrome'
    : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari' : 'otro';
  let pwa = false;
  try {
    pwa = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  } catch {}
  deviceCache = { type, os, browser, pwa, w: window.innerWidth || 0, lang: (navigator.language || '').slice(0, 10) };
  return deviceCache;
}

function cleanProps(props) {
  const out = {};
  for (const [key, value] of Object.entries(props || {}).slice(0, 20)) {
    if (value == null) continue;
    if (typeof value === 'string') out[key] = value.slice(0, 200);
    else if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
    } else if (typeof value === 'boolean') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.slice(0, 20).map((v) => String(v).slice(0, 40));
  }
  return out;
}

function hasSession() {
  const s = readJson(AUTH_STORAGE_KEY, null);
  return Boolean(s && s.access_token && s.user?.id);
}

// El token de Supabase dura una hora y el catálogo se abre a menudo desde la app instalada
// (start_url es el catálogo). Si venció, se renueva con el refresh_token guardado y se
// guarda la sesión nueva en la misma clave: la academia la lee de ahí en su próxima llamada.
let refreshInFlight = null;
async function accessToken() {
  const s = readJson(AUTH_STORAGE_KEY, null);
  if (!s?.access_token) return null;
  const now = Math.floor(Date.now() / 1000);
  if (!s.expires_at || s.expires_at - now > 60) return s.access_token;
  if (!s.refresh_token) return null;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token })
      });
      if (!res.ok) return null; // no se borra la sesión: eso lo decide la academia
      const fresh = await res.json();
      writeJson(AUTH_STORAGE_KEY, fresh);
      return fresh.access_token || null;
    })().catch(() => null).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

// Al cerrar la página no hay tiempo de renovar: solo se manda si el token sigue vigente.
function currentTokenIfValid() {
  const s = readJson(AUTH_STORAGE_KEY, null);
  const now = Math.floor(Date.now() / 1000);
  return s?.access_token && (!s.expires_at || s.expires_at - now > 30) ? s.access_token : null;
}

async function send(events, keepalive) {
  const token = keepalive ? currentTokenIfValid() : await accessToken();
  if (!token) {
    const err = new Error('sin sesión');
    err.status = 0;
    throw err;
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/log_events`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_events: events }),
    keepalive
  });
  if (!res.ok) {
    const err = new Error(`log_events ${res.status}`);
    err.status = res.status;
    throw err;
  }
}

function scheduleFlush(delay) {
  if (flushTimer && delay > 0) return;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushAnalytics();
  }, delay);
}

export function track(event, props = {}) {
  if (broken || !hasSession()) return;
  if (!/^[a-z][a-z0-9_]{1,47}$/.test(event)) return;
  let viewRole = null;
  try {
    viewRole = localStorage.getItem(CATALOG_ROLE_KEY);
  } catch {}
  const queue = readQueue();
  queue.push({
    id: uuid(),
    uid: currentUid(),
    at: new Date().toISOString(),
    event,
    surface: SURFACE,
    route: 'catalogo',
    view_role: viewRole,
    session_id: currentSession(),
    device_id: deviceId(),
    props: cleanProps(props),
    device: deviceInfo(),
    app_version: ANALYTICS_VERSION
  });
  writeJson(QUEUE_KEY, queue.slice(-MAX_QUEUE));
  scheduleFlush(queue.length >= 20 ? 0 : FLUSH_DELAY_MS);
}

export async function flushAnalytics({ keepalive = false } = {}) {
  // Si ya hay un envío en curso, se espera a que termine (salvo al cerrar la página,
  // donde no hay tiempo: ese lote sale en la próxima visita y la base ignora repetidos).
  if (flushing) {
    if (keepalive || !inFlight) return;
    await inFlight.catch(() => {});
  }
  if (broken || flushing) return;
  // Eventos de otra persona que usó este dispositivo antes: nunca se mandan con esta sesión.
  const uid = currentUid();
  const all = readQueue();
  const mine = all.filter((item) => item?.uid === uid);
  if (mine.length !== all.length) writeJson(QUEUE_KEY, mine);
  const batch = mine.slice(0, keepalive ? KEEPALIVE_BATCH : BATCH_SIZE);
  if (!uid || !batch.length) return;
  flushing = true;
  const drop = () => {
    const sent = new Set(batch.map((item) => item?.id));
    const rest = readQueue().filter((item) => !sent.has(item?.id));
    writeJson(QUEUE_KEY, rest);
    return rest.length;
  };
  try {
    inFlight = send(batch, keepalive);
    await inFlight;
    if (drop() > 0) scheduleFlush(0);
  } catch (err) {
    if (err?.status === 404) broken = true;
    else if (err?.status === 400) drop();
    else if (!keepalive) scheduleFlush(RETRY_DELAY_MS);
  } finally {
    flushing = false;
    inFlight = null;
  }
}

// --- Seguimiento de un video ---------------------------------------------------------------
// Mide cuánto del video se vio de verdad: cada segundo reproducido se marca una vez
// (cobertura), y aparte se suma el tiempo total reproducido (repetir un paso suma práctica).
// Saltar a un paso o adelantar no cuenta como visto.
// meta.steps (opcional): [{ t, name }] del video; al cerrar se manda cuántos pasos se vieron
// (un paso cuenta si se reprodujo su primer segundo).
// Al ocultar la página se manda un video_close parcial (partial: true) con los acumulados;
// si la persona vuelve y sigue, el siguiente video_close lleva los acumulados nuevos. El
// tablero toma el mayor por sesión y video, así que no se cuenta doble.
export function trackVideo(videoEl, meta) {
  const base = {
    video_id: meta.videoId,
    title: meta.title,
    style: meta.style,
    level: meta.level
  };
  let covered = null;
  let coveredCount = 0;
  let watched = 0;
  let lastT = null;
  let played = false;
  let completed = false;
  let closed = false;
  let lastSnapshot = -1;
  const milestones = new Set();
  const stepStarts = Array.isArray(meta.steps)
    ? meta.steps.map((step) => Number(step?.t)).filter((t) => Number.isFinite(t) && t >= 0)
    : [];

  const duration = () => (Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0);
  const coverage = () => {
    const d = duration();
    return d ? Math.min(100, (coveredCount / Math.ceil(d)) * 100) : 0;
  };

  function markSeconds(from, to) {
    const d = duration();
    if (!d) return;
    if (!covered) covered = new Uint8Array(Math.ceil(d));
    for (let s = Math.floor(from); s <= Math.floor(to) && s < covered.length; s += 1) {
      if (!covered[s]) {
        covered[s] = 1;
        coveredCount += 1;
      }
    }
  }

  function complete(reason) {
    if (completed) return;
    completed = true;
    track('video_complete', { ...base, reason, watched_seconds: Math.round(watched), duration: Math.round(duration()) });
  }

  const onPlay = () => {
    if (!played) {
      played = true;
      track('video_play', base);
    }
    lastT = videoEl.currentTime;
  };
  const onSeeking = () => {
    lastT = null;
  };
  const onTime = () => {
    const t = videoEl.currentTime;
    if (!videoEl.paused && lastT !== null) {
      const delta = t - lastT;
      if (delta > 0 && delta < 2) {
        watched += delta;
        markSeconds(lastT, t);
      }
    }
    lastT = t;
    const pct = coverage();
    for (const m of [25, 50, 75, 90]) {
      if (pct >= m && !milestones.has(m)) {
        milestones.add(m);
        track('video_progress', { ...base, milestone: m });
      }
    }
    if (pct >= 80) complete('coverage');
  };
  const onEnded = () => {
    if (coverage() >= 50) complete('ended');
  };

  function snapshot(partial) {
    if (!played) return;
    if (partial && watched === lastSnapshot) return;
    lastSnapshot = watched;
    const props = {
      ...base,
      played,
      completed,
      partial,
      watched_seconds: Math.round(watched),
      max_pct: Math.round(coverage()),
      duration: Math.round(duration())
    };
    if (stepStarts.length) {
      props.steps_total = stepStarts.length;
      props.steps_seen = covered ? stepStarts.filter((t) => covered[Math.floor(t)] === 1).length : 0;
    }
    track('video_close', props);
  }
  const onHidePartial = () => snapshot(true);
  hideHooks.add(onHidePartial);

  videoEl.addEventListener('play', onPlay);
  videoEl.addEventListener('seeking', onSeeking);
  videoEl.addEventListener('timeupdate', onTime);
  videoEl.addEventListener('ended', onEnded);

  return function stopVideoTracking() {
    if (closed) return;
    closed = true;
    videoEl.removeEventListener('play', onPlay);
    videoEl.removeEventListener('seeking', onSeeking);
    videoEl.removeEventListener('timeupdate', onTime);
    videoEl.removeEventListener('ended', onEnded);
    hideHooks.delete(onHidePartial);
    if (played && watched !== lastSnapshot) snapshot(false);
  };
}

function trackError(message, source, line) {
  if (errorsSent >= MAX_ERRORS_PER_LOAD) return;
  errorsSent += 1;
  track('app_error', {
    message: String(message || 'Error').slice(0, 160),
    source: String(source || '').split('/').pop().slice(0, 60),
    line: Number(line) || 0
  });
}

window.addEventListener('error', (event) => trackError(event.message, event.filename, event.lineno));
window.addEventListener('unhandledrejection', (event) => trackError(event.reason?.message || String(event.reason), 'promise', 0));
function onHide() {
  for (const hook of hideHooks) {
    try {
      hook();
    } catch {}
  }
  flushAnalytics({ keepalive: true });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') onHide();
});
window.addEventListener('pagehide', onHide);
window.addEventListener('appinstalled', () => track('pwa_installed'));
```

### 4.4 Agregar a `assets/js/config.js`

Dentro de `APP_CONFIG` (la regla 6 dice que el catálogo se configura solo desde ese archivo; son los mismos valores públicos que `academia/assets/js/supabase.js`):

```js
analytics: {
  supabaseUrl: 'https://qwjlixqtbcchyiwynfmv.supabase.co',
  supabaseKey: 'sb_publishable_8rsKaCxrpcr7-7fZ1LKrFg_tUhbiDiu'
},
```

## 5. Eventos: lista exacta y dónde se conecta cada uno

Reglas de nombres: `objeto_acción` en minúsculas con guion bajo. Nunca mandar en `props` nombres, teléfonos, correos, contraseñas, notas ni el texto de mensajes. Los montos solo en eventos de administración. Todos los `track(...)` van **después** de que la acción salió bien (dentro del `try`, tras el `await` que guarda), salvo que se diga otra cosa.

En `academy.js`: `import { track, trackScreen, startAnalytics, stopAnalytics, setAnalyticsPaused, noteFailedLogin, takeFailedLogins } from './analytics.js';`. Las funciones nombradas abajo existen hoy en `academy.js`; los números de línea pueden variar, búscalas por nombre.

### 5.1 App de la academia (`academia/assets/js/academy.js`)

| Evento | Cuándo | `props` | Dónde |
| --- | --- | --- | --- |
| `app_open` | entra con sesión real (nueva o restaurada) | `restored`, `load_ms` (los pone el módulo); `cached`: true si abrió con los datos guardados, y entonces `load_ms` es lo que tardó en verse el portal, no en llegar los datos nuevos | `applyAuthenticatedSession(res)`, al final: `if (!DEMO_MODE) startAnalytics({ uid: res.user?.id, role: activeRole, optOut: Boolean(res.profile?.analytics_opt_out), restored })`. Agrega un segundo parámetro `{ restored = false } = {}` a la función y pásale `{ restored: true }` desde `initSessionAndBoot` |
| `login` | ingreso correcto con teléfono o correo | `method`: `loginId.includes('@') ? 'email' : 'phone'`; `failed_attempts_before`: `takeFailedLogins()` | `handleAccessLogin`, después de `applyAuthenticatedSession(res)`. También en el formulario del modal de la demo (`authForm` submit, cerca de `signInWithPassword` en `initSessionAndBoot`) solo si `!DEMO_MODE` |
| (sin evento) | ingreso fallido | — | `handleAccessLogin`, en el `catch`: `noteFailedLogin()`. No se manda solo (no hay sesión); viaja en el siguiente `login` |
| `password_changed` | guardó contraseña | `first_time`: true en `handleNewPassword`, false en `handleChangePassword` | esas dos funciones, después de `updatePassword` |
| `logout` | cierra sesión | — | `handleSignOut`: `await stopAnalytics()` como **primera** línea (antes de `signOut()`, que borra el token) |
| `screen_view` | cambia el portal o la pantalla | `route` (`portal:pantalla`) y `view_role` van en el evento | `renderApp()`: justo después de `updateShell()`, `if (isSupabaseConnected && !DEMO_MODE) trackScreen(activeRole, activeRoute)`. El módulo ignora los re-render de la misma pantalla |
| `videos_link_click` | toca un enlace al catálogo | `from`: `'subir_video'` si el `href` lleva `#subir-video` (la tarjeta `.teacher-videos-card` también tiene la clase `.journey-featured`, por eso se revisa primero), `'video_sugerido'` si lleva `#video=<id>` (las tarjetas «Practica en casa» del inicio), `'nav'` si es `.nav-item--videos`, si no `'inicio'` | un solo listener delegado en `document` (fase de captura) para `a[href^="../index.html"]` |
| `promo_shown` | sale el anuncio emergente | `promo_id: PROMO.id` | `showPromoIfDue`, justo antes de `layer.classList.remove('is-hidden')` |
| `promo_click` | reserva o cierra el anuncio | `promo_id`, `action`: `'reservar'` o `'cerrar'` | `showPromoIfDue`: en `reserve.onclick` (`'reservar'`) y en los `[data-close-promo]` (`'cerrar'`); el Escape también es `'cerrar'` |
| `birthday_saved` | guardó su cumpleaños | `from`: `'tarjeta'` | `handleBirthdayPromptSubmit`, después de `updateMyContact` |
| `contact_updated` | guardó «Mis datos» | `fields`: nombres de los campos que cambiaron (`['email','birth_date',...]`), nunca los valores | `handleMyContactSubmit`, después de `updateMyContact` |
| `classes_selected` | guardó «Elegir mis clases» | `count` | `handleMyClassesSubmit`, después de `setMyClasses` |
| `song_requested` | pidió una canción | `class_id`, `mood_id` | `handleMusicSuggestionSubmit`, en el `.then` de `createSongRequest` |
| `song_reviewed` | maestro acepta la canción o la devuelve a pendiente, o marca «me gusta» | `status` (`'accepted'` o `'pending'`), `liked` | los dos `reviewSongRequest(...)` del portal de maestro, al resolver |
| `attendance_saved` | guardó una lista | `class_id`, `present`, `total`, `days_ago` (0 = hoy) | `handleAttendanceSubmit`, después de `syncSessionAttendances` |
| `payment_registered` | registró un pago | `source`: `'registrar'` o `'carga_rapida'`; `concept`: `'mensualidad'`; `method`; `amount`; `partial` (true si queda saldo) | `handlePaymentSubmit` y `saveQuickPayRow`, después de `syncRemotePayment`, **solo si** `!serverResult.isDuplicate` (un reintento no es un pago nuevo) |
| `payment_registered` | registró inscripción u otro cargo | `source`: `'registrar'`; `concept` (el que manda); `method`; `amount` | `handleExtraPaymentSubmit`, después de `registerExtraPayment` |
| `payment_registered` | «Pagó …» en Completar datos | `source`: `'completar_datos'`; `count`: meses marcados | donde se llama `saveStudentAcademyData(...)` con `paidPeriods` no vacío |
| `reconcile_registered` | registró filas en «Conciliar listados» | `rows`, `total_amount` | `registerReconcileItems`, al terminar |
| `month_charges_opened` | «Abrir cobros de <mes>» | `period`, `created` | donde se llama `openMonthMemberships(...)` |
| `student_created` | creó un alumno | `plan`, `level` | donde se llama `createRemoteStudent(...)` |
| `staff_created` | creó maestro o staff | `role` | donde se llama `createRemoteStaff(...)` |
| `password_reset_by_admin` | reinició una contraseña | — | donde se llama `resetStudentPassword(...)` |
| `access_invite_sent` | administración abrió WhatsApp con una invitación desde «Accesos» | `kind`: `'primera'` o `'recordatorio'`; `to_role`: `'student'` o `'teacher'`. Nunca el nombre, el teléfono ni la contraseña | `noteAccessInvite` |
| `student_preview_started` | abrió «Ver como alumno» | — | `startStudentPreview`: `track(...)` y luego `setAnalyticsPaused(true)` **antes** de cambiar `activeRole` |
| (sin evento) | sale de «Ver como alumno» | — | `endStudentPreview`: `setAnalyticsPaused(false)` |
| `analytics_viewed` | administración abre «Uso de la app» | `days` del rango | `renderAdminAnalytics`, al cargar datos |
| `pwa_installed` | instaló la app | — | lo hace el módulo (`appinstalled`) |
| `app_error` | error de JavaScript | `message` (160), `source` (archivo), `line` | lo hace el módulo; máximo 5 por carga |

### 5.2 Catálogo de videos (`assets/js/*.js`)

Importa de `./analytics.js` lo que haga falta en cada archivo.

| Evento | Cuándo | `props` | Dónde |
| --- | --- | --- | --- |
| `app_open` | carga el catálogo | `load_ms: Math.round(performance.now())`, `videos` (cuántos cargó) | `app.js`, en `loadVideos` después de cargar, una sola vez por carga de página |
| `catalog_search` | escribe en el buscador | `query` (minúsculas, recortado, máx. 60), `results_count` (`state.filtered.length` después de `renderCatalog`) | `app.js`, en el listener `input` de `searchInput`: un segundo debounce de 1500 ms aparte del de 150 ms; no mandar si el texto quedó vacío o es igual al último mandado |
| `catalog_filter` | cambia periodo, estilo, nivel u orden | `key` (`period`/`style`/`level`/`sort`), `value` | `app.js`, en los listeners `change` de `periodFilter`, `styleFilter` y `sortOrder`, y en los botones de nivel (`levelChips`) |
| `catalog_tab` | cambia a Todos, Guardados o Recientes | `view` | `app.js`, en `setView` |
| `upload_panel_opened` | el equipo abre «Gestión del catálogo» | — | `app.js`: listener `toggle` en `document.getElementById('staffToolsSection')` que manda el evento cuando `.open` es true (el panel lo abre un script en línea de `index.html`, que no se toca) |
| `video_open` | abre un video en el modal | `video_id` (`record.stableId \|\| record.id`), `title` (`record.step_name`), `style`, `level`, `source` (`'card'` al abrir, `'prev_next'` al navegar, `'featured'` desde el cartel, `'link'` si llegó con `#video=<id>`), `has_steps`, `step_query` (si llegó buscando un paso), `player`: `'dance'` o `'drive'` | `ui-modal.js`, en `renderRecord`, junto a `addRecentVideo`. Guarda el origen en una variable que `open()` pone en `'card'` y `navigate()` en `'prev_next'` |
| `video_play`, `video_progress`, `video_complete`, `video_close` | reproducción | ver 4.3 | `ui-modal.js`. `buildPlayer(videoUrl, record, onPlayerCreated, stepQuery)` vive fuera de `createVideoModal`: ahí, después de `createDancePlayer(...)`, crea `const stopTracking = trackVideo(playerContainer.querySelector('video'), { videoId: record?.stableId \|\| record?.id, title: record?.step_name, style: record?.style, level: record?.level, steps: getStepsForVideoUrl(videoUrl) })` y pásalo como segundo argumento: `onPlayerCreated(dancePlayer, stopTracking)`. Dentro de `createVideoModal`, el callback lo guarda en una variable nueva `activeVideoStop`, y `stopPlayback()` la llama (y la pone en null) **antes** de `activeDancePlayer.destroy()`. Al ocultar la página el módulo manda solo un `video_close` parcial. Los videos de Drive (iframe) solo tienen `video_open` |
| `step_jump` | toca un paso o «Repetir paso» | `video_id`, `step_index`, `step_name`, `mode`: `'jump'`, `'loop'` (si ya estaba repitiendo) o `'repeat'` (botón «Repetir paso») | `dance-player.js`: nueva opción `onStepJump(index, step, mode)` en el typedef; llamarla en `goToStep` y en el listener de `repeatStepBtn`. `ui-modal.js` la pasa y llama `track` |
| `video_speed` | cambia la velocidad | `video_id`, `speed` | `ui-modal.js`: pasar `onSpeedChange` a `createDancePlayer` |
| `video_mirror` | activa o quita el espejo | `video_id`, `on` | `ui-modal.js`: pasar `onMirrorChange` |
| `video_ab_loop` | activa el bucle A-B | `video_id` | `ui-modal.js`: pasar `onLoopChange` y mandar solo cuando `active` pasa de false a true |
| `video_saved` | guarda o quita de Guardados | `video_id`, `saved` | `app.js`, en los dos `onSaveToggle` (modal, línea ~183, y tarjetas, ~429). Hoy se declaran sin parámetros; cámbialos a `(record, isSaved) => {…}`: `ui-cards.js` y `ui-modal.js` ya los llaman con esos dos argumentos |

Si un callback de `dance-player.js` también se dispara al crear el reproductor (por ejemplo `onSpeedChange` con la velocidad inicial), no mandes ese primer llamado: solo los cambios que hace la persona.

## 6. Pantalla «Uso de la app» (solo administración)

### 6.1 Ruta y acceso

- En `roleConfig.admin.routes` agrega al final `['analitica', 'Uso de la app', 'chart', { sidebarOnly: true }]`: queda en el menú lateral y nunca en la barra inferior.
- Agrega el ícono `chart` al objeto `icons` (SVG de barras, mismo estilo de trazo que los demás).
- En `renderers`: `'admin:analitica': renderAdminAnalytics`.
- Fuera de Supabase (demo) muestra un estado vacío: «La analítica de uso solo funciona con datos reales.»
- Si la RPC responde 404 o «Could not find the function»: «Falta ejecutar la migración 017 en Supabase.»

### 6.2 Carga de datos

`renderAdminAnalytics()` es síncrona como las demás: devuelve el encabezado, los filtros y un `<div id="analyticsBody">` con «Cargando…», y agenda la carga con `queueMicrotask(loadAnalytics)`. `loadAnalytics` llama `fetchAnalyticsDashboard`, guarda el resultado en memoria por 60 segundos por combinación de filtros (para que un re-render no vuelva a pedirlo) y pinta `#analyticsBody`. Los errores van con `friendlyError`.

Filtros (arriba, en una fila que se apila a 375 px):

- Rango: «Hoy», «7 días», «30 días» (por defecto), «90 días», «Este año». Las fechas son de Guatemala: usa `guatemalaDateStr()` de `supabase.js`.
- Rol: «Todos», «Alumnos» (por defecto), «Maestros», «Administración», «Encargados».
- Nivel: «Todos» y los niveles que existan en `state.students` (solo si el rol es Alumnos).
- Botón «Actualizar» (ignora la memoria de 60 s).

### 6.3 Secciones, en este orden

Toda cifra con su etiqueta en español. Gráficas con HTML/CSS (barras como `div` con ancho en %) o SVG en línea; colores con las variables del tema; sin librerías. Cada sección con estado vacío propio («Todavía no hay datos en este rango.»).

1. **Resumen** (tarjetas): Personas activas · Sesiones · Minutos por sesión · Activos hoy / 7 días / 30 días · Con cuenta que nunca entraron (`people_never_used` de `people_with_account`, con enlace que filtra la tabla de personas) · Videos abiertos · Videos terminados · Ingresos · Pagos registrados por el equipo (no depende del filtro de rol).
2. **Activos por día**: barras de `active_by_day.users`, con `sessions` en el texto al tocar o pasar el cursor.
3. **Activos por semana y rol**: barras apiladas de `active_by_week` (alumno, maestro, administración, encargado).
4. **Embudo**: 4 barras horizontales de `funnel` con el % respecto al primer paso y el % que se pierde entre pasos.
5. **Retención semanal**: tabla de `retention`; filas = cohorte («Semana del 23 nov»), columnas «Semana 0» a «Semana 7»; cada celda es `n / size` en %, con fondo más intenso según el %; `null` = celda vacía.
6. **Pantallas más vistas**: tabla de `top_screens` (la ruta ya viene como `portal:pantalla`) con el nombre en español (ver 6.4), vistas, personas y tiempo promedio («1 min 20 s»).
7. **Funciones más usadas**: tabla de `features` con el nombre en español del evento, rol, veces y personas.
8. **Videos**: tabla de `videos`: título, aperturas, personas, terminados (y % de aperturas), % promedio visto, % de pasos vistos (`avg_steps_seen_pct`; vacío si el video no tiene pasos), minutos vistos, y una mini barra con los hitos 25/50/75/90 para ver dónde se van.
9. **Pasos más buscados**: tabla de `steps`: paso, video, saltos, repeticiones, personas. Debajo, una línea: «Además de los saltos, cada video cuenta qué pasos se reprodujeron (columna “% de pasos vistos” en Videos).»
10. **Búsquedas**: tabla de `searches`; marca en rojo las que tuvieron resultados en cero («Nadie encontró nada: ¿falta un video o el paso tiene otro nombre?»).
11. **Por nivel** (solo alumnos): tabla de `by_level`.
12. **Dispositivos**: totales de móvil / tablet / computadora, iOS / Android / otros, y «App instalada» vs «Navegador», a partir de `devices`.
13. **Horario de uso**: mapa de calor 7 × 24 de `heatmap` (filas lunes a domingo, columnas horas; intensidad por sesiones).
14. **Errores**: tabla de `errors` (mensaje, veces, personas, última vez). Si está vacía: «Sin errores en este rango.»
15. **Personas**: tabla de `people` con búsqueda por nombre o carné y orden por última vez; columnas nombre, rol, nivel, carné, última vez («hace 3 días», «nunca»), sesiones, días activos, videos abiertos y terminados. Al tocar una fila se abre un modal (`openModal`) con la **línea de tiempo** de `fetchAnalyticsPerson`: eventos agrupados por sesión, hora de Guatemala, nombre en español del evento y los datos útiles de `props` (video, paso, pantalla, %). Las fechas en formato corto de la app (`formatShortDate`).

### 6.4 Nombres en español

Crea en `academy.js` dos mapas: `ANALYTICS_EVENT_LABELS` (uno por cada evento de la sección 5, p. ej. `video_open: 'Abrió un video'`, `step_jump: 'Saltó a un paso'`, `payment_registered: 'Registró un pago'`, `screen_view: 'Abrió una pantalla'`) y `ANALYTICS_ROUTE_LABELS`, que arma «Portal · Pantalla» con las etiquetas de `roleConfig` (p. ej. `student:inicio` → «Alumno · Inicio», `catalogo` → «Videos»). Un evento o ruta sin etiqueta se muestra con su nombre técnico.

## 7. Privacidad

### 7.1 Aviso (una vez por persona, en su primer ingreso después de publicar esto)

Si `authenticatedProfile.analytics_notice_seen_at` está vacío y no es demo ni «Ver como alumno», el inicio muestra una tarjeta (mismo estilo que `birthdayPromptCard`, debajo de ella si las dos aplican). Texto exacto:

> **Cómo usamos tus datos en la app**
>
> Para mejorar la app y las clases, registramos cómo la usas: cuándo entras, qué pantallas abres, qué videos ves y cuánto de cada uno, qué pasos repasas, qué buscas en los videos, desde qué tipo de dispositivo entras y los errores que te salgan. Lo ve solo la administración de In Motion; no lo vendemos ni lo compartimos con nadie, y no usamos herramientas de terceros. Se guarda unos 13 meses y después se borra.
>
> Si prefieres que no registremos tu uso, puedes apagarlo cuando quieras en «Mis datos y contraseña».
>
> [Entendido]  [No registrar mi uso]

- «Entendido»: `authenticatedProfile = await setMyAnalyticsPrefs({ noticeSeen: true })`, oculta la tarjeta.
- «No registrar mi uso»: `authenticatedProfile = await setMyAnalyticsPrefs({ noticeSeen: true, optOut: true })`, `stopAnalytics({ logout: false })`, oculta la tarjeta y muestra el toast «Listo: ya no registramos tu uso.»
- Para maestros y administración el mismo texto, con la primera frase así: «Para mejorar la app, registramos cómo la usas: cuándo entras, qué pantallas abres, qué videos ves y cuánto de cada uno, qué buscas, las acciones que haces en la app (por ejemplo pasar lista o registrar un pago, con su monto), desde qué tipo de dispositivo entras y los errores que te salgan.» Para encargados, la frase de alumnos sin «y las clases».

### 7.2 Opción permanente en «Mis datos y contraseña» (`openProfile`)

Después del formulario de datos, una sección «Privacidad» con un interruptor «Registrar cómo uso la app» (encendido = registra) y la línea «Nos ayuda a mejorar la app. Solo lo ve la administración de In Motion.» Al cambiarlo: `authenticatedProfile = await setMyAnalyticsPrefs({ optOut: !encendido })`; si se apaga, `stopAnalytics({ logout: false })`; si se enciende, `startAnalytics({ uid: authenticatedUser?.id, role: activeRole, silent: true })`. Toast: «Guardado.»

### 7.3 Notas

- Teens: son menores. El aviso les sale igual; si la academia tiene un consentimiento firmado por el encargado (`consent_signed_at`), vale la pena que mencione el uso de la app. Esa decisión es de Mariano, no se programa aquí.
- No se registran: nombres, teléfonos, correos, contraseñas, notas, texto de canciones pedidas, contenido de los listados de conciliación. Sí se guarda el texto que se escribe en el buscador del catálogo (máx. 60 caracteres), por eso el aviso lo menciona.

## 8. Operación

- Mariano ejecuta `docs/migrations/017_analitica_de_uso.sql` en Supabase antes de publicar el código. Sin la migración, la app sigue funcionando: el módulo recibe 404 y deja de intentar.
- Borrado a los 13 meses (lo promete el aviso): programarlo con `pg_cron` (Database › Extensions › pg_cron en Supabase), una sola vez desde el editor SQL:
  ```sql
  select cron.schedule('purgar-analitica', '0 3 1 * *',
    $$delete from public.app_events where occurred_at < now() - interval '395 days'$$);
  ```
  Sin `pg_cron`, el día 1 de cada mes: `delete from public.app_events where occurred_at < now() - interval '395 days';` (`analytics_purge` hace lo mismo pero exige una sesión de administración de la app, no la del editor).
- Tamaño esperado: unos 300 bytes por evento con índices; 1000 eventos al día son unos 110 MB al año.
- Si algún día el tablero tarda más de 5 s con 90 días, el siguiente paso es una tabla de resumen diario; no hace falta ahora.

## 9. Archivos que se pueden tocar

- `docs/migrations/017_analitica_de_uso.sql` (copia exacta, nuevo)
- `academia/assets/js/analytics.js` (nuevo)
- `academia/assets/js/supabase.js` (solo agregar lo de 4.2)
- `academia/assets/js/academy.js` (eventos, pantalla, aviso, opción)
- `academia/assets/css/academy-theme.css` (estilos del tablero y del aviso)
- `assets/js/analytics.js` (nuevo), `assets/js/config.js`, `assets/js/app.js`, `assets/js/ui-modal.js`, `assets/js/dance-player.js`
- `AGENTS.md`: un punto nuevo «15. Analítica de uso (migración 017)» de 4 a 6 líneas: qué registra, que no se registra en demo ni en «Ver como alumno», dónde está el tablero y que todo evento nuevo va en la sección 5 de `docs/analitica/ESPECIFICACION.md`.

Nada más. No cambies `academia/index.html` salvo que sea indispensable para el aviso (y dilo en `.delegacion.md`).

## 10. Comprobaciones de aceptación

### 10.1 Sin base (estáticas)

1. `node --check` pasa en cada .js cambiado o nuevo.
2. `academia/assets/js/analytics.js` y `assets/js/analytics.js` son iguales al código de las secciones 4.1 y 4.3 (salvo el import de `config.js`).
3. `docs/migrations/017_analitica_de_uso.sql` es idéntico a `docs/analitica/017_analitica_de_uso.sql` (`cmp`).
4. `grep -n "track(" academia/assets/js/academy.js` muestra todos los eventos de 5.1 que no hace el módulo, y `grep -rn "track(" assets/js` los de 5.2.
5. Ningún `track(` manda `first_name`, `last_name`, `phone`, `email`, `password`, `notes`, `song` ni `artist`.
6. `academy.css` no cambió (`git diff --stat`).

### 10.2 En el navegador (`python3 -m http.server 5500`)

7. `academia/?demo`: se navega por todos los roles y `localStorage['inmotion_analytics_queue']` queda vacío o ausente, y no hay ninguna petición a `rpc/log_events` en la pestaña Red.
8. Como administración en la demo, el menú lateral muestra «Uso de la app» y la pantalla dice «La analítica de uso solo funciona con datos reales.»; la barra inferior no cambió.
9. Consola sin errores en `academia/`, `academia/?demo` e `index.html` (catálogo) a 375 px y a 1280 px.
10. A 375 px el tablero no tiene scroll horizontal de página (las tablas anchas hacen scroll dentro de su caja).

### 10.3 Con la base (las hace Mariano o Claude después de correr la 017)

11. Como alumno real: entrar, abrir Clases, abrir Videos, abrir un video y verlo hasta el final. En Supabase: `select event, route, props from app_events order by id desc limit 20;` muestra `app_open`, `screen_view`, `videos_link_click`, `app_open` (catalogo), `video_open`, `video_play`, `video_progress` ×4, `video_complete`, `video_close` (con `steps_seen` y `steps_total` si el video tiene pasos), todos con el `profile_id` del alumno y `role = 'student'`.
12. Tocar dos veces la misma pantalla no crea dos `screen_view` seguidos, y `route` viene como `student:clases`.
13. «Ver como alumno» desde administración: mientras dura no aparece ningún evento nuevo, salvo `student_preview_started` de la administración.
14. Con la sesión del alumno, en la consola: `fetch(SUPABASE_URL + '/rest/v1/app_events?select=*', …)` devuelve `[]`, y `rpc/analytics_dashboard` responde «Permiso denegado».
15. El tablero muestra a ese alumno en Personas, y su línea de tiempo lista lo que hizo.
16. «No registrar mi uso» → durante 5 minutos de uso no se agrega ninguna fila con su `profile_id`.
17. Modo avión en el teléfono: usar el catálogo, volver a conectar y recargar: los eventos llegan una sola vez.
18. Cerrar sesión con un alumno y entrar con otro en el mismo teléfono: ningún evento del primero aparece con el `profile_id` del segundo.
19. Con la sesión de un alumno, mandar a mano un `payment_registered` a `rpc/log_events`: responde 0.
