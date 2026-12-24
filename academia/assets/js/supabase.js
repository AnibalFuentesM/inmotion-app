// ==============================================================================
// IN MOTION ACADEMY - SUPABASE CLIENT & CLOUD SYNC
// Conexión oficial a Supabase (Vanilla ES Modules, Zero Dependencies)
// ==============================================================================

export const SUPABASE_URL = 'https://qwjlixqtbcchyiwynfmv.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_8rsKaCxrpcr7-7fZ1LKrFg_tUhbiDiu';

const AUTH_STORAGE_KEY = 'inmotion_supabase_auth_session';

// Gestión del token de autenticación (JWT) para peticiones RLS
let currentAuthToken = null;
let authenticatedProfile = null;

export function setAuthToken(token) {
  currentAuthToken = token || null;
}

export function getAuthToken() {
  return currentAuthToken;
}

export function getAuthenticatedProfile() {
  return authenticatedProfile;
}

function getHeaders(extra = {}) {
  const headers = {
    'apikey': SUPABASE_KEY,
    'Content-Type': 'application/json',
    ...extra
  };
  if (currentAuthToken) {
    headers['Authorization'] = `Bearer ${currentAuthToken}`;
  }
  return headers;
}

function saveAuthSession(session) {
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch (e) {
    console.warn('[Supabase] No se pudo persistir la sesión localmente:', e.message);
  }
}

function getStoredAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Supabase entrega tokens que vencen en una hora. Si la app quedó abierta (o en segundo
// plano en el teléfono) más tiempo, se renueva la sesión antes de pedir datos y, si el
// servidor igual responde 401, se renueva y se reintenta una sola vez.
let refreshInFlight = null;

function renewSession() {
  if (!refreshInFlight) {
    const renewal = refreshSession().finally(() => { if (refreshInFlight === renewal) refreshInFlight = null; });
    refreshInFlight = renewal;
  }
  return refreshInFlight;
}

// Sube al entrar y al salir. Una renovación que vuelve después es de la sesión anterior:
// guardarla reabriría la cuenta de quien ya salió.
let authEpoch = 0;
function assertSameSession(epoch) {
  if (epoch !== authEpoch) throw new Error('La sesión cambió en este dispositivo.');
}

// En la vista de alumno de administración (ver academy.js) solo se lee: cualquier
// escritura se corta aquí, antes de llegar a la base.
let readOnlyPreview = false;

export function setReadOnlyPreview(on) {
  readOnlyPreview = Boolean(on);
}

// Un Error cuyo texto es para la persona: friendlyError lo muestra tal cual.
function userError(message) {
  const error = new Error(message);
  error.userMessage = message;
  return error;
}
// Falla de conexión (o tropiezo del servidor), no de la sesión.
function connectionError() {
  const error = userError('No hay conexión con In Motion. Revisa tu internet e intenta de nuevo.');
  error.offline = true;
  return error;
}
const SESSION_EXPIRED_MESSAGE = 'Tu sesión venció. Cierra sesión y vuelve a ingresar.';

async function authFetch(url, options = {}, extraHeaders = {}) {
  if (readOnlyPreview && options.method && options.method !== 'GET') {
    throw userError('Estás en la vista de alumno: aquí no se guarda ningún cambio.');
  }
  const stored = getStoredAuthSession();
  const canRenew = Boolean(currentAuthToken && stored?.refresh_token);
  if (canRenew && stored.expires_at && stored.expires_at - Math.floor(Date.now() / 1000) < 60) {
    await renewSession().catch(() => {});
  }
  let res = await fetch(url, { ...options, headers: getHeaders(extraHeaders) });
  if (res.status === 401 && canRenew) {
    try {
      await renewSession();
    } catch (err) {
      throw err.offline ? err : userError(SESSION_EXPIRED_MESSAGE);
    }
    res = await fetch(url, { ...options, headers: getHeaders(extraHeaders) });
  }
  return res;
}

/**
 * Limpia todas las memorias intermedias y cachés de usuario al cambiar de sesión
 */
export function clearLocalAuthCache(purgeStorage = true) {
  authEpoch += 1;
  refreshInFlight = null;
  currentAuthToken = null;
  authenticatedProfile = null;
  cardToProfileUuid.clear();
  profileUuidToCard.clear();
  if (purgeStorage) {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {}
  }
}

// Mapas en memoria para traducción rápida entre card_number ('IM-0241') y profile.id (UUID)
const cardToProfileUuid = new Map();
const profileUuidToCard = new Map();

export const db = {
  /**
   * Consulta registros en una tabla de Supabase
   */
  async get(table, query = 'select=*') {
    const url = `${SUPABASE_URL}/rest/v1/${table}?${query}`;
    const res = await authFetch(url);
    if (!res.ok) {
      const err = await res.text();
      console.error(`[Supabase GET Error ${res.status}] ${table}:`, err);
      throw new Error(`Error al consultar ${table}: ${err || res.statusText}`);
    }
    return await res.json();
  },

  /**
   * Inserta uno o varios registros
   */
  async insert(table, data) {
    const url = `${SUPABASE_URL}/rest/v1/${table}`;
    const res = await authFetch(url, {
      method: 'POST',
      body: JSON.stringify(data)
    }, { 'Prefer': 'return=representation' });
    if (!res.ok) {
      const err = await res.text();
      console.error(`[Supabase POST Error ${res.status}] ${table}:`, err);
      throw new Error(`Error al insertar en ${table}: ${err || res.statusText}`);
    }
    return await res.json();
  },

  /**
   * Actualiza registros según un filtro
   */
  async update(table, matchQuery, data) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?${matchQuery}`;
    const res = await authFetch(url, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }, { 'Prefer': 'return=representation' });
    if (!res.ok) {
      const err = await res.text();
      console.error(`[Supabase PATCH Error ${res.status}] ${table}:`, err);
      throw new Error(`Error al actualizar ${table}: ${err || res.statusText}`);
    }
    return await res.json();
  },

  /**
   * Elimina registros según un filtro
   */
  async delete(table, matchQuery) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?${matchQuery}`;
    const res = await authFetch(url, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.text();
      console.error(`[Supabase DELETE Error ${res.status}] ${table}:`, err);
      throw new Error(`Error al eliminar en ${table}: ${err || res.statusText}`);
    }
    return true;
  },

  /**
   * Ejecuta una función remota RPC
   */
  async rpc(functionName, params = {}) {
    const url = `${SUPABASE_URL}/rest/v1/rpc/${functionName}`;
    const res = await authFetch(url, {
      method: 'POST',
      body: JSON.stringify(params)
    });
    if (!res.ok) {
      const err = await res.text();
      console.error(`[Supabase RPC Error ${res.status}] ${functionName}:`, err);
      let parsedMessage = err || res.statusText;
      let code = '';
      try {
        const jsonErr = JSON.parse(err);
        if (jsonErr.message) parsedMessage = jsonErr.message;
        code = jsonErr.code || '';
      } catch {}
      const error = new Error(`Error en RPC ${functionName}: ${parsedMessage}`);
      error.code = code;
      error.status = res.status;
      if (res.status === 401) {
        error.userMessage = SESSION_EXPIRED_MESSAGE;
      } else if (DB_VALIDATION_CODES.has(code) && !POSTGRES_INTERNAL_MESSAGE.test(parsedMessage)) {
        error.userMessage = parsedMessage;
      }
      throw error;
    }
    // Una función que no devuelve nada responde 204 sin cuerpo.
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  },

  /**
   * Trae todas las filas de una consulta o función en páginas de 1000: Supabase corta
   * cada respuesta en 1000 filas sin avisar. query debe llevar un order estable.
   */
  async getAll(table, query, pageSize = 1000) {
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await db.get(table, `${query}&limit=${pageSize}&offset=${offset}`);
      if (!Array.isArray(page)) break;
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return rows;
  },

  async rpcAll(functionName, params = {}, pageSize = 1000) {
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await db.rpc(`${functionName}?limit=${pageSize}&offset=${offset}`, params);
      if (!Array.isArray(page)) break;
      rows.push(...page);
      if (page.length < pageSize) break;
    }
    return rows;
  }
};

// Ventana de asistencia que carga la app: 12 semanas (lo que miran las alertas de
// inasistencia y las listas que el maestro puede corregir).
function attendanceWindowStart() {
  const d = new Date();
  d.setDate(d.getDate() - 84);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ------------------------------------------------------------------------------
// SUPABASE AUTH (AUTENTICACIÓN REAL)
// ------------------------------------------------------------------------------

/**
 * Consulta el perfil del usuario autenticado en la tabla public.profiles
 */
async function fetchProfileByUserId(userId) {
  // fetch directo, sin authFetch: refreshSession lo llama y se esperaría a sí mismo.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?user_id=eq.${userId}&select=*`, {
    headers: getHeaders()
  }).catch(() => { throw connectionError(); });
  if (res.status === 429 || res.status >= 500) throw connectionError();
  if (!res.ok) throw new Error(`Error al consultar profiles: ${await res.text() || res.statusText}`);
  const rows = await res.json();
  if (Array.isArray(rows) && rows.length > 0) {
    return rows[0];
  }
  return null;
}

// Los alumnos entran con su teléfono. En Supabase Auth cada teléfono es una cuenta con
// un correo interno que nadie recibe (.invalid es un dominio reservado que nunca entrega).
// scripts/crear-cuentas.mjs crea las cuentas con este mismo formato.
export const PHONE_LOGIN_DOMAIN = 'tel.inmotion.invalid';

/**
 * Convierte lo que escribe la persona (teléfono de Guatemala o correo) en el correo de su cuenta.
 * Devuelve null si no parece ninguno de los dos.
 */
export function loginIdToEmail(loginId) {
  const value = String(loginId || '').trim();
  if (value.includes('@')) return value.toLowerCase();
  let digits = value.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('502')) digits = digits.slice(3);
  if (digits.length !== 8) return null;
  return `502${digits}@${PHONE_LOGIN_DOMAIN}`;
}

// Las cuentas de alumnos, encargados y maestros se crean con una contraseña que viaja por
// WhatsApp. Hasta que la persona pone una propia, la app le pide cambiarla al entrar.
// La marca vive en user_metadata, que cada quien puede escribir de su propia cuenta.
const ACCOUNTS_WITH_INITIAL_PASSWORD = ['student', 'guardian', 'teacher'];

export function mustChangePassword(user, profile) {
  if (!ACCOUNTS_WITH_INITIAL_PASSWORD.includes(profile?.role)) return false;
  return !user?.user_metadata?.password_changed_at;
}

/**
 * Cambia la contraseña de la sesión activa y deja la marca de que ya no es la inicial.
 * Devuelve el usuario actualizado.
 */
export async function updatePassword(newPassword) {
  if (!currentAuthToken) throw new Error('No hay una sesión activa.');
  const res = await authFetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: 'PUT',
    body: JSON.stringify({ password: newPassword, data: { password_changed_at: new Date().toISOString() } })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (err.error_code === 'same_password' || /different from the old/i.test(err.msg || err.message || '')) {
      throw new Error('Escribe una contraseña distinta a la que te enviamos.');
    }
    if (err.error_code === 'weak_password') throw new Error('Esa contraseña es muy fácil de adivinar. Prueba con otra.');
    throw new Error(err.error_description || err.msg || err.message || `No se pudo cambiar la contraseña (${res.status})`);
  }
  const user = await res.json().catch(() => null);
  const stored = getStoredAuthSession();
  if (user?.id && stored) saveAuthSession({ ...stored, user });
  return user;
}

// Datos que cada persona completa de sí misma (migración 009). Nombre, teléfono, nivel y
// notas no van aquí: los cambia administración y la base rechaza que los cambie otro.
const SELF_CONTACT_FIELDS = ['email', 'birth_date', 'emergency_contact_name', 'emergency_contact_phone'];

/**
 * Guarda correo, cumpleaños y contacto de emergencia del perfil con sesión activa
 */
export async function updateMyContact(fields) {
  if (!authenticatedProfile?.id) throw new Error('No hay una sesión activa.');
  const data = {};
  for (const key of SELF_CONTACT_FIELDS) {
    if (key in fields) data[key] = fields[key] === '' ? null : fields[key];
  }
  const rows = await db.update('profiles', `id=eq.${authenticatedProfile.id}`, data);
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) throw new Error('No se pudieron guardar tus datos. Intenta de nuevo.');
  authenticatedProfile = { ...authenticatedProfile, ...row };
  return authenticatedProfile;
}

/**
 * El alumno guarda las clases a las que va; la base las valida contra su plan
 * (set_my_classes, migración 009). Devuelve los ids de clase que quedaron activos.
 */
export async function setMyClasses(classIds) {
  const res = await authFetch(`${SUPABASE_URL}/rest/v1/rpc/set_my_classes`, {
    method: 'POST',
    body: JSON.stringify({ p_class_ids: classIds })
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(body?.message || 'No se pudieron guardar tus clases. Intenta de nuevo.');
  }
  return (Array.isArray(body) ? body : []).map((row) => (typeof row === 'string' ? row : row.set_my_classes));
}

/**
 * Inicio de sesión con correo y contraseña en Supabase Auth
 */
export async function signInWithPassword(email, password) {
  const url = `${SUPABASE_URL}/auth/v1/token?grant_type=password`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, password })
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error_description || err.msg || err.message || `Error de autenticación (${res.status})`);
  }

  const session = await res.json();
  clearLocalAuthCache(false);
  saveAuthSession(session);
  setAuthToken(session.access_token);

  const profile = await fetchProfileByUserId(session.user.id);
  authenticatedProfile = profile;

  return { user: session.user, session, profile };
}

/**
 * Refresca la sesión activa de Supabase usando el refresh_token
 */
export async function refreshSession(refreshToken) {
  const stored = getStoredAuthSession();
  const token = refreshToken || stored?.refresh_token;
  if (!token) throw new Error('No hay token de refresco disponible.');
  const epoch = authEpoch;

  const url = `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ refresh_token: token })
  }).catch(() => { throw connectionError(); });
  assertSameSession(epoch);

  if (!res.ok) {
    // Solo un rechazo de la sesión la borra. Un 429 o un 5xx es un tropiezo del servidor:
    // cerrar la sesión ahí obligaría a escribir otra vez la contraseña sin motivo.
    if (![400, 401, 403].includes(res.status)) throw connectionError();
    clearLocalAuthCache(true);
    throw new Error('La sesión remota ha expirado. Es necesario iniciar sesión nuevamente.');
  }

  // Es la misma persona: los mapas de carnés siguen sirviendo a las consultas en curso.
  const session = await res.json();
  assertSameSession(epoch);
  saveAuthSession(session);
  setAuthToken(session.access_token);

  const profile = await fetchProfileByUserId(session.user.id);
  assertSameSession(epoch);
  authenticatedProfile = profile;

  return { user: session.user, session, profile };
}

/**
 * Restaura la sesión guardada y recupera el perfil y rol del usuario.
 * null = no hay sesión o el servidor ya no la acepta. Si lo que falla es la conexión,
 * lanza un error con offline: true y la sesión sigue guardada en el dispositivo.
 */
export async function restoreSession() {
  const session = getStoredAuthSession();
  if (!session || !session.access_token) return null;

  const renew = async () => {
    if (!session.refresh_token) {
      clearLocalAuthCache(true);
      return null;
    }
    try {
      return await renewSession();
    } catch (err) {
      if (err.offline) throw err;
      return null;
    }
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at && session.expires_at - nowSec < 60) return renew();

  setAuthToken(session.access_token);
  const epoch = authEpoch;
  try {
    const profile = await fetchProfileByUserId(session.user.id);
    assertSameSession(epoch);
    authenticatedProfile = profile;
    return { user: session.user, session, profile };
  } catch (err) {
    if (err.offline) throw err;
    if (epoch !== authEpoch) return null;
    console.warn('[Supabase] Error al validar sesión guardada:', err.message);
    return renew();
  }
}

/**
 * Sesión guardada en este dispositivo, sin consultar al servidor. Con el perfil que la app
 * guardó en la visita anterior deja lista la sesión para abrir de inmediato; la validación
 * real la hace restoreSession justo después.
 */
export function peekStoredSession() {
  const session = getStoredAuthSession();
  return session?.access_token && session.user?.id ? session : null;
}

export function primeStoredSession(profile) {
  const session = peekStoredSession();
  if (!session) return false;
  setAuthToken(session.access_token);
  authenticatedProfile = profile || null;
  return true;
}

/**
 * Cierra la sesión activa en Supabase y limpia las memorias locales
 */
export async function signOut() {
  try {
    if (currentAuthToken) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: getHeaders()
      });
    }
  } catch (err) {
    console.warn('[Supabase] Aviso en cierre remoto de sesión:', err.message);
  } finally {
    clearLocalAuthCache(true);
  }
  return true;
}

// ------------------------------------------------------------------------------
// OPERACIONES DE DOMINIO IN MOTION
// ------------------------------------------------------------------------------

/**
 * Consulta las clases activas en Supabase
 */
export async function fetchRemoteClasses() {
  const rows = await db.get('classes', 'select=*&order=weekday.asc,time.asc');
  if (Array.isArray(rows) && rows.length > 0) {
    return rows.map((c) => ({
      id: c.id,
      weekday: c.weekday,
      time: c.time,
      name: c.name,
      level: c.level || 'Nivel abierto',
      teacher: c.teacher_name || 'Staff In Motion',
      teacherId: c.teacher_id || null,
      room: c.room || 'Salón',
      enrolled: 10,
      capacity: c.capacity || 20
    }));
  }
  return [];
}

/**
 * Consulta el perfil de estudiante por número de carné ('IM-0241')
 */
export async function getProfileUuidByCard(cardNumber) {
  if (cardToProfileUuid.has(cardNumber)) {
    return cardToProfileUuid.get(cardNumber);
  }
  try {
    const rows = await db.get('cards', `card_number=eq.${encodeURIComponent(cardNumber)}&select=student_id,card_number`);
    if (rows && rows.length > 0) {
      cardToProfileUuid.set(cardNumber, rows[0].student_id);
      profileUuidToCard.set(rows[0].student_id, cardNumber);
      return rows[0].student_id;
    }
  } catch (err) {
    console.warn('[Supabase] Error buscando carné:', err.message);
  }
  return null;
}

/**
 * Obtiene los alumnos y carnés almacenados en Supabase.
 * No inventa planes, niveles, precios ni estados.
 */
export async function fetchRemoteStudents() {
  const [cards, profiles, enrollments, memberships] = await Promise.all([
    db.get('cards', 'select=student_id,card_number,qr_code,is_active'),
    db.get('profiles', 'select=*'),
    db.get('enrollments', 'select=*&status=eq.active'),
    db.getAll('memberships', 'select=*&order=id.asc')
  ]);
  if (!Array.isArray(cards) || cards.length === 0) return [];

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]));
  const studentMembershipsMap = new Map();
  for (const m of memberships || []) {
    if (!studentMembershipsMap.has(m.student_id)) {
      studentMembershipsMap.set(m.student_id, []);
    }
    studentMembershipsMap.get(m.student_id).push(m);
  }
  const enrollmentsMap = new Map();

  for (const e of enrollments || []) {
    if (!enrollmentsMap.has(e.student_id)) {
      enrollmentsMap.set(e.student_id, []);
    }
    enrollmentsMap.get(e.student_id).push(e.class_id);
  }

  const students = [];
  for (const c of cards) {
    cardToProfileUuid.set(c.card_number, c.student_id);
    profileUuidToCard.set(c.student_id, c.card_number);

    const p = profileMap.get(c.student_id);
    if (!p) continue;

    const studentMems = studentMembershipsMap.get(c.student_id) || [];
    // Mismo criterio que la base (set_my_classes, student_can_attend): la membresía no
    // cancelada más reciente por start_date y luego created_at.
    const byRecent = (a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')) || new Date(b.created_at || 0) - new Date(a.created_at || 0);
    studentMems.sort(byRecent);
    const activeMem = studentMems.find((m) => m.status !== 'cancelled') || null;
    const mem = activeMem || studentMems[0] || null;
    const fullName = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'Alumno In Motion';
    const initials = fullName
      .split(/\s+/)
      .map((part) => part[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase();

    const planName = mem ? mem.plan_name : null;
    const planStatus = mem
      ? (mem.status === 'active' ? 'Al día' : 'Pendiente')
      : 'Sin membresía';
    const lifecycleStatus = c.is_active === false ? 'suspended' : 'active';

    students.push({
      id: c.card_number,
      profileId: p.id,
      userId: p.user_id || null,
      name: fullName,
      firstName: p.first_name || '',
      lastName: p.last_name || '',
      initials: initials || 'IM',
      memberships: studentMems,
      plan: planName,
      // Plan que da clases (como student_can_attend): sin la caída a una membresía cancelada.
      activePlan: activeMem ? activeMem.plan_name : null,
      phone: p.phone || 'Sin registrar',
      paymentStatus: planStatus,
      status: lifecycleStatus,
      lifecycleStatus: lifecycleStatus,
      level: p.level || 'Sin nivel',
      classIds: enrollmentsMap.get(c.student_id) || [],
      notes: p.notes || '',
      email: p.email || '',
      birthDate: p.birth_date || null,
      emergencyName: p.emergency_contact_name || '',
      emergencyPhone: p.emergency_contact_phone || '',
      guardianId: p.guardian_id ? (profileUuidToCard.get(p.guardian_id) || p.guardian_id) : null,
      rawGuardianUuid: p.guardian_id || null
    });
  }

  return students;
}

/**
 * Registra un nuevo alumno remotamente en Supabase de forma transaccional.
 * Pasa precio numérico explícito sin deducciones textuales.
 */
export async function createRemoteStudent({ id, name, phone, plan, planPrice, level, notes }) {
  const parts = String(name || '').trim().split(/\s+/);
  const firstName = parts[0] || name;
  const lastName = parts.slice(1).join(' ') || '';

  const res = await db.rpc('create_student_transactional', {
    p_card_number: id,
    p_first_name: firstName,
    p_last_name: lastName,
    p_phone: phone && phone !== 'Sin registrar' ? phone : null,
    p_level: level && level !== 'Sin nivel' ? level : null,
    p_notes: notes || null,
    p_plan_name: plan || null,
    p_plan_price: planPrice !== undefined && planPrice !== null ? Number(planPrice) : null
  });

  const row = Array.isArray(res) ? res[0] : res;
  if (row?.profile_id) {
    cardToProfileUuid.set(id, row.profile_id);
    profileUuidToCard.set(row.profile_id, id);
  }

  return row;
}

/**
 * Administración reinicia la contraseña de un alumno (migración 011).
 * Devuelve la contraseña temporal para dictársela; al entrar, la app le pide crear una nueva.
 */
export async function resetStudentPassword(studentCardId) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) {
    throw new Error(`No se encontró registro remoto para el alumno ${studentCardId}`);
  }
  return resetPasswordForProfile(studentUuid);
}

/** Pone una contraseña temporal a un alumno, encargado o maestro y la devuelve para compartirla. */
export async function resetPasswordForProfile(profileId) {
  try {
    return await db.rpc('admin_reset_password', { p_profile_id: profileId });
  } catch (err) {
    if (/admin_reset_password/.test(err.message) && /Could not find|404/.test(err.message)) {
      throw new Error('Falta ejecutar en Supabase la migración 011_reiniciar_contrasena.sql.');
    }
    throw new Error(err.message.replace(/^Error en RPC admin_reset_password: /, ''));
  }
}

/** Solo administración: quién tiene cuenta, cuándo entró por última vez y si ya se le invitó (migración 021). */
export async function fetchAccessOverview() {
  const rows = await db.rpcAll('access_overview', {});
  return (rows || []).map((row) => ({
    profileId: row.profile_id,
    role: row.role,
    hasLogin: Boolean(row.has_login),
    loginPhone: row.login_phone || '',
    lastSeenAt: row.last_seen_at || null,
    lastInvitedAt: row.last_invited_at || null,
    inviteCount: Number(row.invite_count) || 0
  }));
}

/** Anota que se abrió WhatsApp con la invitación de esta persona. */
export async function logAccessInvite(profileId) {
  return db.rpc('log_access_invite', { p_profile_id: profileId });
}

/**
 * Sincroniza los cambios de inscripciones de un alumno en Supabase.
 */
export async function syncRemoteEnrollments({ studentCardId, classIds = [] }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) {
    throw new Error(`No se encontró registro remoto para el alumno ${studentCardId}`);
  }

  const current = await db.get('enrollments', `student_id=eq.${studentUuid}&select=id,class_id,status`);
  const currentMap = new Map((current || []).map((e) => [e.class_id, e]));

  for (const [cid, e] of currentMap.entries()) {
    if (!classIds.includes(cid)) {
      await db.delete('enrollments', `id=eq.${e.id}`);
    }
  }

  for (const cid of classIds) {
    if (!currentMap.has(cid)) {
      await db.insert('enrollments', {
        student_id: studentUuid,
        class_id: cid,
        status: 'active'
      });
    }
  }

  return true;
}

// Mensajes que se pueden mostrar tal cual: los que escriben en español las validaciones de
// la base (raise exception en las funciones). Lo demás (sin conexión, tiempo agotado,
// errores internos de Postgres en inglés) se cambia por un texto general.
const DB_VALIDATION_CODES = new Set(['P0001', 'P0002', '22000', '22023', '23503', '28000', '42501']);
const POSTGRES_INTERNAL_MESSAGE = /^(permission denied|new row violates|must be owner|function .+ does not exist|could not find)|violates .*constraint/i;
export const SAVE_ERROR_FALLBACK = 'No se pudo guardar. Revisa tu conexión e intenta de nuevo.';

export function friendlyError(err, fallback = SAVE_ERROR_FALLBACK) {
  return err?.userMessage || fallback;
}

/**
 * Sincronización transaccional y por lotes de la lista de asistencia de una sesión.
 * Permite listas vacías para desmarcar el ámbito consultado sin fallos parciales.
 */
export async function syncSessionAttendances({ classId, sessionDate, presentStudentCards = [], scopeStudentCards = [], method = 'manual_list' }) {
  const presentUuids = [];
  for (const card of presentStudentCards) {
    const uuid = await getProfileUuidByCard(card);
    if (!uuid) {
      throw userError(`No se encontró la cuenta del carné ${card}. Recarga la página e intenta de nuevo.`);
    }
    presentUuids.push(uuid);
  }

  const scopeUuids = [];
  for (const card of scopeStudentCards) {
    const uuid = await getProfileUuidByCard(card);
    if (uuid) {
      scopeUuids.push(uuid);
    }
  }

  const res = await db.rpc('sync_session_attendances', {
    p_class_id: classId,
    p_session_date: sessionDate,
    p_present_student_ids: presentUuids,
    p_scope_student_ids: scopeUuids,
    p_method: method
  });

  return Array.isArray(res) ? res[0] : res;
}

/**
 * Marca la asistencia individual de un alumno vía RPC (sin fallbacks directos elusivos)
 */
export async function syncRemoteAttendance({ studentCardId, classId, sessionDate, method = 'qr_scan' }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) {
    throw new Error(`No se encontró perfil para el carné ${studentCardId}`);
  }

  const res = await db.rpc('set_attendance', {
    p_class_id: classId,
    p_session_date: sessionDate,
    p_student_id: studentUuid,
    p_present: true,
    p_method: method
  });

  return Array.isArray(res) ? res[0] : res;
}

/**
 * Desmarca la asistencia individual de un alumno vía RPC (sin fallbacks directos elusivos)
 */
export async function deleteRemoteAttendance({ studentCardId, classId, sessionDate }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) return false;

  const res = await db.rpc('set_attendance', {
    p_class_id: classId,
    p_session_date: sessionDate,
    p_student_id: studentUuid,
    p_present: false
  });

  return Array.isArray(res) ? res[0] : res;
}

/**
 * Consulta el historial de asistencia en Supabase
 */
export async function fetchRemoteAttendance(cardsReady = null) {
  // cardsReady: la carga de alumnos y listas, que llena el mapa de carnés que se usa abajo.
  const [rows] = await Promise.all([
    db.getAll('attendances', `select=id,student_id,recorded_at,class_sessions!inner(class_id,session_date)&class_sessions.session_date=gte.${attendanceWindowStart()}&order=id.asc`),
    cardsReady
  ]);
  if (!Array.isArray(rows)) return [];

  const log = [];
  for (const r of rows) {
    const cardNumber = profileUuidToCard.get(r.student_id);
    const classId = r.class_sessions?.class_id;
    const at = r.class_sessions?.session_date || (r.recorded_at ? guatemalaDateStr(r.recorded_at) : '');
    if (cardNumber && classId && at) {
      log.push({ studentId: cardNumber, classId, at });
    }
  }
  return log;
}

/**
 * Lista de cada clase (migración 013): inscritos y alumnos cuyo plan cubre la clase,
 * con el estado de la mensualidad del mes. Devuelve null si la función todavía no
 * existe en la base (antes de correr 013): la app vuelve a la lista por inscripción.
 */
export async function fetchClassRosters() {
  let rows;
  try {
    rows = await db.rpcAll('class_roster', {});
  } catch (err) {
    console.warn('[In Motion] Lista de clases por plan no disponible (¿falta la migración 013?):', err.message);
    return null;
  }
  if (!Array.isArray(rows)) return null;
  return rows.map((r) => {
    cardToProfileUuid.set(r.card_number, r.student_id);
    profileUuidToCard.set(r.student_id, r.card_number);
    return {
      classId: r.class_id,
      studentId: r.card_number,
      profileId: r.student_id,
      firstName: r.first_name || '',
      lastName: r.last_name || '',
      plan: r.plan_name || null,
      enrolled: Boolean(r.enrolled),
      paymentStatus: r.payment_status || 'sin_cobro'
    };
  });
}

/**
 * Sesiones con lista guardada (aunque nadie haya llegado): clase y fecha.
 */
export async function fetchRemoteSessions() {
  try {
    const rows = await db.getAll('class_sessions', `select=id,class_id,session_date&session_date=gte.${attendanceWindowStart()}&order=id.asc`);
    return Array.isArray(rows) ? rows.map((r) => `${r.class_id}|${r.session_date}`) : [];
  } catch {
    return [];
  }
}

/**
 * Canciones pedidas (Rockola, migración 013). El maestro y administración las leen con
 * class_song_requests; el alumno lee las suyas directo de la tabla. null = sin tabla.
 */
export async function fetchSongRequests(role, cardsReady = null) {
  try {
    if (role === 'teacher' || role === 'admin') {
      const rows = await db.rpc('class_song_requests', {});
      return (rows || []).map((r) => ({
        id: r.id, classId: r.class_id, studentId: r.card_number, studentName: r.student_name || 'Alumno',
        song: r.song || '', artist: r.artist || '', moodId: r.mood_id, status: r.status, liked: Boolean(r.liked), createdAt: r.created_at
      }));
    }
    const [rows] = await Promise.all([db.get('song_requests', 'select=*&order=created_at.desc'), cardsReady]);
    return (rows || []).map((r) => ({
      id: r.id, classId: r.class_id, studentId: profileUuidToCard.get(r.student_id) || null, song: r.song || '', artist: r.artist || '',
      moodId: r.mood_id, status: r.status, liked: Boolean(r.liked), createdAt: r.created_at
    }));
  } catch (err) {
    console.warn('[In Motion] Rockola no disponible (¿falta la migración 013?):', err.message);
    return null;
  }
}

export async function createSongRequest({ studentCardId, classId, song, artist, moodId }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) throw new Error('No se encontró tu ficha de alumno.');
  try {
    return await db.insert('song_requests', { student_id: studentUuid, class_id: classId, song, artist, mood_id: moodId });
  } catch (err) {
    if (err.userMessage) throw err;
    if (/5 canciones/.test(err.message)) throw new Error('Ya tienes 5 canciones esperando. Espera a que tu maestro las revise.');
    if (/row-level security/i.test(err.message)) throw new Error('Esa clase no está en tu plan.');
    if (/check constraint|violates/i.test(err.message)) throw new Error('Revisa la canción y el artista: máximo 120 letras cada uno.');
    throw new Error('No se pudo enviar. Revisa tu conexión e intenta de nuevo.');
  }
}

export async function reviewSongRequest(id, status, liked) {
  return db.rpc('review_song_request', { p_id: id, p_status: status, p_liked: liked });
}

/**
 * Registra un pago en Supabase con período e idempotencia vía RPC.
 * Valida período e importe en servidor y rechaza reutilización de clave con datos alterados.
 */
export async function syncRemotePayment({ studentCardId, amount, method, period, receiptNumber, notes, idempotencyKey }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) {
    throw new Error(`No se encontró perfil para el alumno ${studentCardId}`);
  }

  if (!period) {
    throw new Error('El período de pago es obligatorio.');
  }

  const res = await db.rpc('register_payment_idempotent', {
    p_student_id: studentUuid,
    p_period: String(period),
    p_amount: Number(amount) || 0,
    p_payment_method: method || 'transferencia',
    p_receipt_number: receiptNumber || null,
    p_notes: notes || null,
    p_idempotency_key: idempotencyKey || receiptNumber || null
  });

  const row = Array.isArray(res) ? res[0] : res;
  if (!row) {
    throw new Error('No se recibió respuesta del servidor para el pago registrado.');
  }

  return {
    id: row.receipt_number || `REC-${row.id.slice(0, 8)}`,
    remoteId: row.id,
    studentId: studentCardId,
    studentUuid: row.student_id,
    period: row.period,
    amount: Number(row.amount),
    method: row.payment_method,
    reference: row.notes !== undefined && row.notes !== null ? row.notes : (notes || ''),
    recordedAt: row.recorded_at,
    isDuplicate: Boolean(row.is_duplicate)
  };
}

// ------------------------------------------------------------------------------
// Cobro mes a mes (migración 012)
// ------------------------------------------------------------------------------

function missingMigration012(err) {
  return /could not find the function|schema cache|column [\w."]*concept[\w"]* does not exist/i.test(String(err?.message || ''));
}

function withMigrationHint(err) {
  if (missingMigration012(err)) {
    return new Error('Falta correr la migración 012 (docs/migrations/012_cobro_mes_a_mes.sql) en Supabase.');
  }
  return err;
}

/** Inscripción y otros cobros que no son la mensualidad. */
export async function fetchRemoteExtraPayments(studentsSource = []) {
  let rows;
  let students;
  try {
    [rows, students] = await Promise.all([
      db.getAll('payments', 'concept=neq.mensualidad&select=*&order=recorded_at.desc,id.asc'),
      studentsSource
    ]);
  } catch {
    return []; // Sin la migración 012 la columna no existe: no hay otros cobros.
  }
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    const cardNumber = profileUuidToCard.get(r.student_id) || students.find((s) => s.profileId === r.student_id)?.id;
    if (!cardNumber) return null;
    const student = students.find((s) => s.id === cardNumber || s.profileId === r.student_id);
    return {
      id: r.receipt_number || `REC-${r.id.slice(0, 8)}`,
      studentId: cardNumber,
      student: student?.name || cardNumber,
      concept: r.concept,
      period: r.period,
      amount: Number(r.amount) || 0,
      method: r.payment_method || 'efectivo',
      paidAt: r.recorded_at ? guatemalaDateStr(r.recorded_at) : '',
      date: r.recorded_at ? formatShortDate(r.recorded_at) : ''
    };
  }).filter(Boolean);
}

export async function registerExtraPayment({ studentCardId, concept, period, amount, method, receiptNumber, notes, idempotencyKey }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) throw new Error(`No se encontró perfil para el alumno ${studentCardId}`);
  try {
    const res = await db.rpc('register_extra_payment', {
      p_student_id: studentUuid,
      p_concept: concept,
      p_period: String(period),
      p_amount: Number(amount) || 0,
      p_payment_method: method || 'efectivo',
      p_receipt_number: receiptNumber || null,
      p_notes: notes || null,
      p_idempotency_key: idempotencyKey || null
    });
    const row = Array.isArray(res) ? res[0] : res;
    if (!row) throw new Error('No se recibió respuesta del servidor para el pago registrado.');
    return { remoteId: row.id, recordedAt: row.recorded_at, amount: Number(row.amount), isDuplicate: Boolean(row.is_duplicate) };
  } catch (err) {
    throw withMigrationHint(err);
  }
}

/** Crea la mensualidad del mes a cada alumno activo con su último plan. Devuelve cuántas creó. */
export async function openMonthMemberships(period, dueDay) {
  try {
    const res = await db.rpc('open_month_memberships', { p_period: period, p_due_day: dueDay });
    return Number(Array.isArray(res) ? res[0] : res) || 0;
  } catch (err) {
    throw withMigrationHint(err);
  }
}

/** Primer mes con precio de alumno nuevo (solo si nunca pagó una mensualidad). */
export async function applyNewStudentPromo(studentCardId, period, price) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) throw new Error(`No se encontró perfil para el alumno ${studentCardId}`);
  try {
    const res = await db.rpc('apply_new_student_promo', { p_student_id: studentUuid, p_period: period, p_price: price });
    return Number(Array.isArray(res) ? res[0] : res);
  } catch (err) {
    throw withMigrationHint(err);
  }
}

export function formatPeriodMonth(periodStr) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodStr)) return periodStr || 'Período actual';
  try {
    const [year, month] = periodStr.split('-').map(Number);
    const date = new Date(year, month - 1, 1);
    const name = new Intl.DateTimeFormat('es-GT', { month: 'long' }).format(date);
    return `${name.charAt(0).toUpperCase() + name.slice(1)} ${year}`;
  } catch {
    return periodStr;
  }
}

/**
 * Helper de fecha local de Guatemala (America/Guatemala).
 * Retorna fecha en formato YYYY-MM-DD según el huso oficial UTC-6.
 * Evita el desfase donde toISOString().slice(0, 10) o recorded_at.slice(0, 10)
 * adelantan el día a partir de las 18:00 hora local.
 */
export function guatemalaDateStr(dateOrStr = new Date()) {
  if (!dateOrStr) return '';
  if (typeof dateOrStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOrStr)) return dateOrStr;
  const d = typeof dateOrStr === 'string' ? new Date(dateOrStr) : dateOrStr;
  if (!d || isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

export function formatShortDate(dateOrStr) {
  if (!dateOrStr) return '';
  try {
    const date = typeof dateOrStr === 'string' ? new Date(dateOrStr.length === 10 ? `${dateOrStr}T12:00:00-06:00` : dateOrStr) : dateOrStr;
    if (isNaN(date.getTime())) return String(dateOrStr);
    const day = new Intl.DateTimeFormat('es-GT', { timeZone: 'America/Guatemala', day: 'numeric' }).format(date);
    const month = new Intl.DateTimeFormat('es-GT', { timeZone: 'America/Guatemala', month: 'short' }).format(date).replace('.', '').toLowerCase();
    const year = new Intl.DateTimeFormat('es-GT', { timeZone: 'America/Guatemala', year: 'numeric' }).format(date);
    return `${day} ${month} ${year}`;
  } catch {
    return String(dateOrStr);
  }
}

/**
 * Recupera el listado de membresías registradas en Supabase
 */
export async function fetchRemoteMemberships() {
  const rows = await db.getAll('memberships', 'select=*&order=created_at.desc,id.asc');
  return Array.isArray(rows) ? rows : [];
}

/**
 * Recupera el listado de pagos y obligaciones en Supabase,
 * conciliando membresías con pagos confirmados sin inventar cuotas ni vencimientos.
 *
 * @param {Array|Promise<Array>} [studentsSource=[]] Alumnos (o su carga en curso) para resolver nombres y carnés
 * @returns {Promise<Array>} Listado conciliado de pagos y obligaciones
 */
export async function fetchRemotePayments(studentsSource = []) {
  // Supabase corta cada respuesta en 1000 filas: se pagina con un orden estable.
  const [rows, membershipRows, students] = await Promise.all([
    db.getAll('payments', 'select=*&order=recorded_at.asc,id.asc'),
    db.getAll('memberships', 'select=*&order=created_at.desc,id.asc'),
    studentsSource
  ]);

  const cardFor = (uuid) => profileUuidToCard.get(uuid) || students.find((s) => s.profileId === uuid)?.id;
  const studentFor = (card, uuid) => students.find((s) => s.id === card || s.profileId === uuid);
  const cents = (value) => Math.round(Number(value) * 100);

  // Abonos (migración 015): una mensualidad puede tener varios pagos. Se agrupan por
  // alumno y mes; el mes queda «Pagado» cuando la suma llega a la cuota.
  const groups = new Map();
  const groupFor = (card, uuid, period) => {
    const key = `${card}|${period}`;
    if (!groups.has(key)) groups.set(key, { card, uuid, period, membership: null, abonos: [] });
    return groups.get(key);
  };

  if (Array.isArray(membershipRows)) {
    for (const m of membershipRows) {
      if (m.status === 'cancelled') continue;
      const period = m.period || (m.start_date ? m.start_date.slice(0, 7) : null);
      const card = cardFor(m.student_id);
      if (!period || !card) continue;
      const group = groupFor(card, m.student_id, period);
      // Vienen de la más reciente a la más vieja: se queda la más reciente.
      if (!group.membership) group.membership = m;
    }
  }

  if (Array.isArray(rows)) {
    for (const r of rows) {
      // Inscripción y otros conceptos (migración 012) no son la mensualidad del mes:
      // van aparte para no marcar el mes como pagado.
      if (r.concept && r.concept !== 'mensualidad') continue;
      const card = cardFor(r.student_id);
      if (!card) continue;
      const group = groupFor(card, r.student_id, r.period || 'Período actual');
      group.abonos.push({
        id: r.receipt_number || `REC-${r.id.slice(0, 8)}`,
        remoteId: r.id,
        amount: Number(r.amount) || 0,
        method: r.payment_method || 'transferencia',
        reference: r.notes || '',
        paidAt: r.recorded_at ? guatemalaDateStr(r.recorded_at) : '',
        date: r.recorded_at ? formatShortDate(r.recorded_at) : '',
        key: r.idempotency_key || undefined
      });
    }
  }

  const todayStr = guatemalaDateStr();
  const payments = [];
  for (const group of groups.values()) {
    const { card, uuid, period, membership: m, abonos } = group;
    const student = studentFor(card, uuid);
    const paidAmount = Math.round(abonos.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
    const price = m ? Number(m.price) : paidAmount;
    const hasPrice = Number.isFinite(price) && price > 0;
    // Sin cuota en la mensualidad, un pago basta (como antes de la 015).
    const complete = abonos.length > 0 && (!hasPrice || cents(paidAmount) >= cents(price));
    const last = abonos[abonos.length - 1];
    const methods = [...new Set(abonos.map((item) => item.method))];
    const dueDate = complete ? null : (m?.due_date || null);
    let dateText = 'Sin fecha de vencimiento';
    if (dueDate) dateText = `${dueDate < todayStr ? 'Venció' : 'Vence'} ${formatShortDate(dueDate)}`;

    payments.push({
      id: complete ? last.id : (m ? `MEM-${m.id.slice(0, 8)}` : last.id),
      remoteId: complete ? last.remoteId : undefined,
      membershipId: m?.id,
      withoutPlan: !m,
      studentId: card,
      studentUuid: uuid,
      student: student?.name || card,
      month: formatPeriodMonth(period),
      period,
      amount: hasPrice ? price : paidAmount,
      paidAmount,
      abonos,
      method: complete ? (methods.length > 1 ? 'Varios' : methods[0]) : 'Pendiente',
      reference: complete ? last.reference : (m?.plan_name ? `Membresía: ${m.plan_name}` : ''),
      date: complete ? last.date : dateText,
      paidAt: complete ? last.paidAt : null,
      dueDate,
      status: complete ? 'Pagado' : 'Pendiente'
    });
  }

  // Lo más reciente primero, como antes.
  payments.sort((a, b) => String(b.paidAt || b.period).localeCompare(String(a.paidAt || a.period)));
  return payments;
}

// ------------------------------------------------------------------------------
// «Completar datos» (administración): lo que antes se pedía en el Excel de la academia.
// Escribe directo en las tablas con las políticas de administración (migración 001).
// ------------------------------------------------------------------------------

function periodBounds(period) {
  const [year, month] = period.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start: `${period}-01`, end: `${period}-${String(last).padStart(2, '0')}` };
}

function missingMigration019(err) {
  return /assign_student_plan_period|could not find the function|schema cache/i.test(String(err?.message || ''));
}

async function membershipForPeriod(studentUuid, period, planName, planPrice, isPromo = false) {
  try {
    const res = await db.rpc('assign_student_plan_period', {
      p_student_id: studentUuid,
      p_period: period,
      p_plan_name: planName,
      p_plan_price: Number(planPrice) || null,
      p_is_promo: Boolean(isPromo)
    });
    return Array.isArray(res) ? res[0] : res;
  } catch (err) {
    if (!missingMigration019(err)) throw err;
  }

  // Fallback si la migración 019 todavía no se ha corrido en Supabase.
  const rows = await db.get('memberships', `student_id=eq.${studentUuid}&period=eq.${period}&status=neq.cancelled&select=*&order=created_at.desc`);
  const current = rows[0];
  const existingPayments = await db.get('payments', `student_id=eq.${studentUuid}&period=eq.${period}&concept=eq.mensualidad&select=id,amount,membership_id`);
  const paid = existingPayments.reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const nextStatus = paid >= Number(planPrice) ? 'active' : 'past_due';

  const linkUnlinkedPayments = async (membershipId) => {
    if (existingPayments.some((row) => !row.membership_id)) {
      await db.update('payments', `student_id=eq.${studentUuid}&period=eq.${period}&concept=eq.mensualidad&membership_id=is.null`, { membership_id: membershipId });
    }
  };

  if (!current) {
    const { start, end } = periodBounds(period);
    const [created] = await db.insert('memberships', {
      student_id: studentUuid,
      plan_name: planName,
      price: planPrice,
      status: nextStatus,
      start_date: start,
      end_date: end,
      period,
      due_date: `${period}-05`
    });
    await linkUnlinkedPayments(created.id);
    return created;
  }
  if (current.plan_name === planName && Number(current.price) === Number(planPrice)) {
    if (current.status !== nextStatus) {
      await db.update('memberships', `id=eq.${current.id}`, { status: nextStatus });
    }
    await linkUnlinkedPayments(current.id);
    return { ...current, status: nextStatus };
  }
  const hasLinkedPayment = existingPayments.some((row) => row.membership_id === current.id);
  if (hasLinkedPayment && !(isPromo && current.plan_name === planName)) {
    throw new Error(`Ya tiene registrado el pago de ${formatPeriodMonth(period)} con ${current.plan_name}. El cambio de plan se aplica desde el mes siguiente.`);
  }
  const [updated] = await db.update('memberships', `id=eq.${current.id}`, { plan_name: planName, price: planPrice, status: nextStatus });
  await linkUnlinkedPayments(current.id);
  return updated;
}

/**
 * Guarda una fila de «Completar datos». Solo toca lo que viene definido:
 * lastName, active (carné), plan del mes, clases y meses pagados.
 */
export async function saveStudentAcademyData({ studentCardId, lastName, active, planName, planPrice, planPeriod, isPromo = false, classIds, paidPeriods = [] }) {
  const studentUuid = await getProfileUuidByCard(studentCardId);
  if (!studentUuid) throw new Error(`No se encontró el alumno ${studentCardId}.`);

  if (lastName !== undefined) await db.update('profiles', `id=eq.${studentUuid}`, { last_name: lastName });
  if (active !== undefined) await db.update('cards', `student_id=eq.${studentUuid}`, { is_active: active });
  if (planName && planPeriod) await membershipForPeriod(studentUuid, planPeriod, planName, planPrice, isPromo);
  if (classIds !== undefined) await syncRemoteEnrollments({ studentCardId, classIds });

  for (const period of paidPeriods) {
    // Con abonos (migración 015) se registra solo lo que falta del mes.
    const existing = await db.get('payments', `student_id=eq.${studentUuid}&period=eq.${period}&concept=eq.mensualidad&select=amount`);
    const paid = existing.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    if (existing.length) {
      // Ya tiene pagos ese mes: si ya tiene mensualidad y cubren la cuota no se toca nada.
      const [current] = await db.get('memberships', `student_id=eq.${studentUuid}&period=eq.${period}&status=neq.cancelled&select=price&order=created_at.desc`);
      if (current && paid >= Number(current.price)) continue;
    }
    const usePromoHere = isPromo && period === planPeriod;
    const membership = await membershipForPeriod(studentUuid, period, planName, planPrice, usePromoHere);
    const remaining = Math.round((Number(membership.price) - paid) * 100) / 100;
    if (remaining <= 0) continue;
    await db.rpc('register_payment_idempotent', {
      p_student_id: studentUuid,
      p_period: period,
      p_amount: remaining,
      p_payment_method: 'Antes de la app',
      p_receipt_number: null,
      p_notes: 'Al día según la academia (Completar datos)',
      p_idempotency_key: `carga-${studentUuid}-${period}${paid ? `-${Math.round(paid * 100)}` : ''}`
    });
  }
  return true;
}

export async function fetchRemoteStaff() {
  const rows = await db.get('profiles', 'role=in.(teacher,admin)&select=id,user_id,role,first_name,last_name,phone,email,birth_date&order=first_name.asc');
  return (rows || []).map((p) => ({
    id: p.id,
    role: p.role,
    name: `${p.first_name || ''} ${p.last_name || ''}`.trim(),
    phone: p.phone || '',
    email: p.email || '',
    birthDate: p.birth_date || null,
    hasLogin: Boolean(p.user_id)
  }));
}

export async function createRemoteStaff({ firstName, lastName, phone, email, role }) {
  const [row] = await db.insert('profiles', {
    role: role === 'admin' ? 'admin' : 'teacher',
    first_name: firstName,
    last_name: lastName || '',
    phone: phone || null,
    email: email || null
  });
  return row;
}

export async function assignRemoteTeacher({ classIds, teacherId, teacherName }) {
  const ids = classIds.map((id) => `"${id}"`).join(',');
  await db.update('classes', `id=in.(${ids})`, { teacher_id: teacherId || null, teacher_name: teacherName || null });
  return true;
}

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

// ---------------------------------------------------------------------------
// Encuesta de alumnos (migración 020)
// ---------------------------------------------------------------------------

/** La encuesta abierta: { survey_id, answered }. null si no hay o falta la migración 020. */
export async function fetchMySurvey() {
  try {
    const res = await db.rpc('my_survey', {});
    const row = Array.isArray(res) ? res[0] : res;
    return row?.survey_id ? row : null;
  } catch (err) {
    console.warn('[In Motion] Encuesta no disponible (¿falta la migración 020?):', err.message);
    return null;
  }
}

/** Manda las respuestas. La base guarda aparte quién contestó y qué se contestó. */
export async function submitSurvey(surveyId, answers) {
  return db.rpc('submit_survey', { p_survey_id: surveyId, p_answers: answers });
}

/** Solo administración: totales de la encuesta. */
export async function fetchSurveyResults(surveyId) {
  try {
    return await db.rpc('survey_results', { p_survey_id: surveyId });
  } catch (err) {
    if (isFeedbackMissing(err)) throw userError('Falta ejecutar la migración 020 en Supabase.');
    throw err;
  }
}
