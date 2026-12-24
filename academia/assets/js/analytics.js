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
// (authenticatedUser.id); optOut viene de profiles.analytics_opt_out. cached: abrió con lo
// guardado en el dispositivo (load_ms mide hasta ver el portal, no los datos nuevos). silent: true al
// volver a encender el registro desde «Mis datos» (no es una entrada nueva a la app).
export function startAnalytics({ uid, role, optOut = false, restored = false, cached = false, silent = false }) {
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
  if (!silent) track('app_open', { restored, cached, load_ms: Math.round(performance.now()) });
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
