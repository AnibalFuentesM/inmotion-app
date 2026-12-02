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
