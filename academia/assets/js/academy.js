import {
  signInWithPassword,
  loginIdToEmail,
  guatemalaDateStr,
  updatePassword,
  signOut,
  restoreSession,
  refreshSession,
  getAuthenticatedProfile,
  clearLocalAuthCache,
  peekStoredSession,
  primeStoredSession,
  fetchRemoteClasses,
  fetchRemoteStudents,
  fetchRemoteAttendance,
  fetchRemotePayments,
  syncRemoteAttendance,
  deleteRemoteAttendance,
  syncRemotePayment,
  createRemoteStudent,
  syncRemoteEnrollments,
  syncSessionAttendances,
  updateMyContact,
  setMyClasses,
  mustChangePassword,
  setReadOnlyPreview,
  saveStudentAcademyData,
  fetchRemoteStaff,
  createRemoteStaff,
  assignRemoteTeacher,
  resetStudentPassword,
  resetPasswordForProfile,
  fetchAccessOverview,
  logAccessInvite,
  fetchRemoteExtraPayments,
  registerExtraPayment,
  openMonthMemberships,
  applyNewStudentPromo,
  fetchClassRosters,
  fetchRemoteSessions,
  fetchSongRequests,
  createSongRequest,
  reviewSongRequest,
  friendlyError,
  formatShortDate,
  setMyAnalyticsPrefs,
  fetchAnalyticsDashboard,
  fetchAnalyticsPerson,
  submitFeedback,
  fetchMyFeedback,
  markFeedbackRepliesSeen,
  fetchFeedbackInbox,
  updateFeedback,
  fetchMySurvey,
  submitSurvey,
  fetchSurveyResults
} from './supabase.js';
import {
  track,
  trackScreen,
  startAnalytics,
  stopAnalytics,
  setAnalyticsPaused,
  noteFailedLogin,
  takeFailedLogins
} from './analytics.js';

let isSupabaseConnected = false;
// Lista de cada clase según la base (class_roster, migración 013). null = no disponible.
let classRosters = null;
// Sesiones con lista guardada («clase|AAAA-MM-DD»), aunque nadie haya llegado.
let takenSessions = new Set();
// Fecha de la lista abierta (AAAA-MM-DD). null = la más reciente de esa clase.
let activeSessionKey = null;
// Clase de la lista abierta. null = la clase de hoy o la última que dio (currentListClass).
let listClassId = null;
let supabaseSyncError = null;
// true: la carga falló pero en pantalla hay datos guardados de una visita anterior.
let supabaseSyncStale = false;
let authenticatedUser = null;
let authenticatedProfile = null;
// Administración puede mirar la app como la ve un alumno real (solo lectura).
let studentPreviewId = null;
const pendingLocalStudentEdits = new Set();

const STORAGE_KEY = 'inmotion-academy-demo-v1';
const STATE_VERSION = 3;

function getStorageKey() {
  if (isSupabaseConnected && authenticatedUser?.id) {
    return `inmotion-academy-user-${authenticatedUser.id}`;
  }
  return STORAGE_KEY;
}

function createEmptyConnectedState() {
  return {
    role: authenticatedProfile?.role || null,
    students: [],
    payments: [],
    attendanceLog: [],
    musicSuggestions: [],
    singlePasses: []
  };
}

function clearCurrentSessionState() {
  state = {
    role: null,
    students: [],
    payments: [],
    attendanceLog: [],
    musicSuggestions: [],
    singlePasses: []
  };
  activeChildId = null;
  supabaseSyncError = null;
  supabaseSyncStale = false;
  classRosters = null;
  takenSessions = new Set();
  activeSessionKey = null;
  listClassId = null;
  MUSIC_ENABLED = DEMO_MODE;
  FEEDBACK_ENABLED = DEMO_MODE;
  myFeedback = [];
  feedbackCounts = null;
  accessOverview = null;
  feedbackInbox = null;
  feedbackInboxAt = 0;
  feedbackInboxKey = '';
  surveyOpen = DEMO_MODE;
  surveyDraft = {};
}
let TODAY = new Date();
const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const icons = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5M9.5 20v-6h5v6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
  scan: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h.01M17 10h.01"/><circle cx="12" cy="12" r="2.3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3M16 7l3 3"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5"/><path d="M12 16V7"/><path d="M17 16v-8"/>'
};

const roleConfig = {
  student: {
    label: 'Portal de alumno',
    initials: 'VR',
    routes: [
      ['inicio', 'Inicio', 'home'],
      ['clases', 'Clases', 'calendar'],
      ['planes', 'Planes', 'money'],
      ['carnet', 'Carné QR', 'card']
    ]
  },
  teacher: {
    label: 'Portal de maestro',
    initials: 'AA',
    routes: [
      ['inicio', 'Inicio', 'home'],
      ['agenda', 'Agenda', 'calendar'],
      ['asistencia', 'Pasar lista', 'scan', { feature: 'classList', shortLabel: 'Lista' }]
    ]
  },
  admin: {
    label: 'Administración',
    initials: 'MB',
    routes: [
      ['inicio', 'Inicio', 'home'],
      ['alumnos', 'Alumnos', 'users'],
      ['pagos', 'Pagos', 'money'],
      ['asistencia', 'Asistencia', 'list', { feature: 'classList' }],
      ['pases', 'Pases', 'ticket', { feature: 'passes' }],
      // En la demo va solo en el menú lateral (la barra inferior ya lleva cinco). Con
      // datos reales Pases sale de la barra y «Datos» ocupa su lugar.
      ['datos', 'Completar datos', 'edit', { sidebarOnly: 'demo', shortLabel: 'Datos' }],
      ['accesos', 'Accesos', 'key', { sidebarOnly: true }],
      ['comentarios', 'Comentarios', 'chat', { sidebarOnly: true }],
      ['encuesta', 'Encuesta', 'list', { sidebarOnly: true }],
      ['analitica', 'Uso de la app', 'chart', { sidebarOnly: true }]
    ]
  },
  guardian: {
    label: 'Portal de encargado',
    initials: 'CR',
    routes: [
      ['inicio', 'Inicio', 'home'],
      ['carnet', 'Carnés', 'card'],
      ['planes', 'Planes', 'money']
    ]
  }
};

// Horario real oct-dic 2026 (mismos ids que docs/migrations/007). Los maestros y
// cupos son de demostración; en modo conectado la lista llega de Supabase.
let classData = [
  { id: 'latin-lun', weekday: 1, time: '6:00 PM', name: 'Latin Dance', level: 'Nivel abierto', teacher: 'Alex Aquino', room: 'Salón', enrolled: 12, capacity: 20 },
  { id: 'princ12-lun', weekday: 1, time: '7:00 PM', name: 'Principiante 1/2 Salsa y Bachata', level: 'Principiante', teacher: 'Luis Ramírez', room: 'Salón', enrolled: 14, capacity: 20 },
  { id: 'princ34-lun', weekday: 1, time: '8:00 PM', name: 'Principiante 3/4 Salsa y Bachata', level: 'Principiante', teacher: 'Luis Ramírez', room: 'Salón', enrolled: 11, capacity: 20 },
  { id: 'avanzado-mar', weekday: 2, time: '7:00 PM', name: 'Avanzado Salsa y Bachata', level: 'Avanzado', teacher: 'Leo Méndez', room: 'Salón', enrolled: 15, capacity: 20 },
  { id: 'interm12-mar', weekday: 2, time: '8:00 PM', name: 'Intermedio 1/2 Salsa y Bachata', level: 'Intermedio', teacher: 'Alex Aquino', room: 'Salón', enrolled: 13, capacity: 20 },
  { id: 'latin-mie', weekday: 3, time: '6:00 PM', name: 'Latin Dance', level: 'Nivel abierto', teacher: 'Alex Aquino', room: 'Salón', enrolled: 10, capacity: 20 },
  { id: 'princ12-mie', weekday: 3, time: '7:00 PM', name: 'Principiante 1/2 Salsa y Bachata', level: 'Principiante', teacher: 'Luis Ramírez', room: 'Salón', enrolled: 14, capacity: 20 },
  { id: 'princ34-mie', weekday: 3, time: '8:00 PM', name: 'Principiante 3/4 Salsa y Bachata', level: 'Principiante', teacher: 'Luis Ramírez', room: 'Salón', enrolled: 11, capacity: 20 },
  { id: 'avanzado-jue', weekday: 4, time: '7:00 PM', name: 'Avanzado Salsa y Bachata', level: 'Avanzado', teacher: 'Leo Méndez', room: 'Salón', enrolled: 15, capacity: 20 },
  { id: 'interm12-jue', weekday: 4, time: '8:00 PM', name: 'Intermedio 1/2 Salsa y Bachata', level: 'Intermedio', teacher: 'Alex Aquino', room: 'Salón', enrolled: 13, capacity: 20 },
  { id: 'urbano-teens-sab', weekday: 6, time: '9:00 AM', name: 'Urbano Teens', level: 'Teens', teacher: 'Majo Borrayo', room: 'Salón', enrolled: 9, capacity: 20 },
  { id: 'kpop-teens-sab', weekday: 6, time: '10:00 AM', name: 'K-Pop Teens', level: 'Teens', teacher: 'Majo Borrayo', room: 'Salón', enrolled: 12, capacity: 20 },
  { id: 'latino-teens-sab', weekday: 6, time: '11:00 AM', name: 'Latino Teens', level: 'Teens', teacher: 'Sofía Castillo', room: 'Salón', enrolled: 8, capacity: 20 },
  { id: 'salsa-cubana-sab', weekday: 6, time: '4:00 PM', name: 'Salsa Cubana (Rueda de Casino)', level: 'Nivel abierto', teacher: 'Leo Méndez', room: 'Salón', enrolled: 14, capacity: 20 },
  { id: 'kpop-dom', weekday: 0, time: '10:00 AM', name: 'K-Pop', level: 'Nivel abierto', teacher: 'Majo Borrayo', room: 'Salón', enrolled: 10, capacity: 20 }
];

// ---------------------------------------------------------------------------
// Horario semanal y tarifas reales de In Motion, octubre a diciembre 2026
// (inmotiongt.com/horarios-y-tarifas). Si cambian, se actualizan aquí y en la
// tabla classes de Supabase (docs/migrations/007).
// ---------------------------------------------------------------------------
const SCHEDULE_FEES = {
  registration: 150,
  // Membership anual: se cobra cada año en enero.
  membership: 125,
  // Alumno nuevo: precio del primer mes.
  newStudentFirstMonth: 250
};

const PASS_PLANS = {
  dancer: { id: 'dancer', name: 'Dancer Pass', price: 395 },
  night: { id: 'night', name: 'Night Pass', price: 595 },
  weekend: { id: 'weekend', name: 'Weekend Pass', price: 300 },
  teens: { id: 'teens', name: 'Teens In Motion', price: 495 },
  full: { id: 'full', name: 'Full In Motion', price: 750 },
};

const SCHEDULE_DAYS = [
  { id: 'lunes', label: 'Lunes', type: 'weekday' },
  { id: 'martes', label: 'Martes', type: 'weekday' },
  { id: 'miercoles', label: 'Miércoles', type: 'weekday' },
  { id: 'jueves', label: 'Jueves', type: 'weekday' },
  { id: 'sabado', label: 'Sábado', type: 'weekend' },
  { id: 'domingo', label: 'Domingo', type: 'weekend' }
];

const SCHEDULE_TIME_SLOTS = [
  { id: '9am', label: '9 a 10 am' },
  { id: '10am', label: '10 a 11 am' },
  { id: '11am', label: '11 am a 12 pm' },
  { id: '4pm', label: '4:00 a 5:30 pm' },
  { id: '6pm', label: '6:00 pm' },
  { id: '7pm', label: '7:00 pm' },
  { id: '8pm', label: '8:00 pm' }
];

const SCHEDULE_TRACKS = {
  latinOpen: 'Latin Dance Nivel Abierto',
  princ12: 'Principiante 1/2 Salsa y Bachata',
  princ34: 'Principiante 3/4 Salsa y Bachata',
  avanzado: 'Avanzado Salsa y Bachata',
  interm12: 'Intermedio 1/2 Salsa y Bachata',
  teens: 'Teens',
  salsaCubana: 'Salsa Cubana',
  kpop: 'K-Pop'
};

const SCHEDULE_COLORS = {
  latinOpen: '#686d72',
  princ12: '#e20c14',
  princ34: '#eab308',
  avanzado: '#ea580c',
  interm12: '#2563eb',
  teens: '#db2777',
  salsaCubana: '#0891b2',
  kpop: '#166534'
};

const SCHEDULE_CLASSES = [
  { id: 'latin-lun', day: 'lunes', slot: '6pm', time: '6:00 pm', name: 'Latin Dance Nivel Abierto', track: 'latinOpen', category: 'weekday', color: SCHEDULE_COLORS.latinOpen },
  { id: 'princ12-lun', day: 'lunes', slot: '7pm', time: '7:00 pm', name: 'Principiante 1/2 Salsa y Bachata', track: 'princ12', category: 'weekday', color: SCHEDULE_COLORS.princ12 },
  { id: 'princ34-lun', day: 'lunes', slot: '8pm', time: '8:00 pm', name: 'Principiante 3/4 Salsa y Bachata', track: 'princ34', category: 'weekday', color: SCHEDULE_COLORS.princ34 },
  { id: 'avanzado-mar', day: 'martes', slot: '7pm', time: '7:00 pm', name: 'Avanzado Salsa y Bachata', track: 'avanzado', category: 'weekday', color: SCHEDULE_COLORS.avanzado },
  { id: 'interm12-mar', day: 'martes', slot: '8pm', time: '8:00 pm', name: 'Intermedio 1/2 Salsa y Bachata', track: 'interm12', category: 'weekday', color: SCHEDULE_COLORS.interm12 },
  { id: 'latin-mie', day: 'miercoles', slot: '6pm', time: '6:00 pm', name: 'Latin Dance Nivel Abierto', track: 'latinOpen', category: 'weekday', color: SCHEDULE_COLORS.latinOpen },
  { id: 'princ12-mie', day: 'miercoles', slot: '7pm', time: '7:00 pm', name: 'Principiante 1/2 Salsa y Bachata', track: 'princ12', category: 'weekday', color: SCHEDULE_COLORS.princ12 },
  { id: 'princ34-mie', day: 'miercoles', slot: '8pm', time: '8:00 pm', name: 'Principiante 3/4 Salsa y Bachata', track: 'princ34', category: 'weekday', color: SCHEDULE_COLORS.princ34 },
  { id: 'avanzado-jue', day: 'jueves', slot: '7pm', time: '7:00 pm', name: 'Avanzado Salsa y Bachata', track: 'avanzado', category: 'weekday', color: SCHEDULE_COLORS.avanzado },
  { id: 'interm12-jue', day: 'jueves', slot: '8pm', time: '8:00 pm', name: 'Intermedio 1/2 Salsa y Bachata', track: 'interm12', category: 'weekday', color: SCHEDULE_COLORS.interm12 },
  { id: 'urbano-teens-sab', day: 'sabado', slot: '9am', time: '9:00 a 10:00 am', name: 'Urbano Teens', track: 'teens', category: 'teen', color: SCHEDULE_COLORS.teens },
  { id: 'kpop-teens-sab', day: 'sabado', slot: '10am', time: '10:00 a 11:00 am', name: 'K-Pop Teens', track: 'teens', category: 'teen', color: SCHEDULE_COLORS.teens },
  { id: 'latino-teens-sab', day: 'sabado', slot: '11am', time: '11:00 am a 12:00 pm', name: 'Latino Teens', track: 'teens', category: 'teen', color: SCHEDULE_COLORS.teens },
  { id: 'salsa-cubana-sab', day: 'sabado', slot: '4pm', time: '4:00 a 5:30 pm', name: 'Salsa Cubana (Rueda de Casino)', track: 'salsaCubana', category: 'weekend', color: SCHEDULE_COLORS.salsaCubana },
  { id: 'kpop-dom', day: 'domingo', slot: '10am', time: '10:00 a 11:00 am', name: 'K-Pop', track: 'kpop', category: 'weekend', color: SCHEDULE_COLORS.kpop }
];


// ---------------------------------------------------------------------------
// Definicion unica de los planes: las mensualidades reales de In Motion. De aca
// salen el comparador, la cuota que se sugiere al registrar un pago, el carnet y
// el cupo de clases del mes. Ningun pase tiene tope mensual de clases.
// ---------------------------------------------------------------------------
const membershipPlans = [
  {
    id: 'dancer',
    planName: 'Dancer Pass',
    name: 'Dancer Pass',
    price: PASS_PLANS.dancer.price,
    monthlyClasses: null,
    unlimited: true,
    subtitle: 'Tu clase favorita',
    description: 'Acceso a una clase del horario entre semana (por ejemplo, Principiante 1/2 lunes y miércoles).'
  },
  {
    id: 'night',
    planName: 'Night Pass',
    name: 'Night Pass',
    price: PASS_PLANS.night.price,
    monthlyClasses: null,
    unlimited: true,
    subtitle: 'Noches entre semana',
    description: 'Acceso a todas las clases de lunes a jueves en la noche.'
  },
  {
    id: 'weekend',
    planName: 'Weekend Pass',
    name: 'Weekend Pass',
    price: PASS_PLANS.weekend.price,
    monthlyClasses: null,
    unlimited: true,
    subtitle: 'Fin de semana',
    description: 'Aplica para las clases del sábado o del domingo.'
  },
  {
    id: 'teens',
    planName: 'Teens In Motion',
    name: 'Teens In Motion',
    price: PASS_PLANS.teens.price,
    monthlyClasses: null,
    unlimited: true,
    subtitle: 'Sábados Teens',
    description: 'Acceso a las clases Teens del sábado: Urbano, K-Pop y Latino.'
  },
  {
    id: 'full',
    planName: 'Full In Motion',
    name: 'Full In Motion',
    price: PASS_PLANS.full.price,
    monthlyClasses: null,
    unlimited: true,
    subtitle: 'Todos los horarios',
    description: 'Incluye todos los horarios de la academia.'
  }
];

const DEFAULT_PLAN = membershipPlans[0];
const PLAN_NAMES = membershipPlans.map((plan) => plan.planName);

// Montos enteros sin decimales (Q 450); con centavos, siempre dos (Q 194.50).
function formatAmount(value) {
  const amount = Number(value);
  return Number.isInteger(amount)
    ? amount.toLocaleString('es-GT', { maximumFractionDigits: 0 })
    : amount.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function planByName(name) {
  if (!name) return null;
  const clean = String(name).trim().toLowerCase();
  const match = membershipPlans.find((plan) =>
    plan.planName.toLowerCase() === clean ||
    plan.name.toLowerCase() === clean ||
    plan.id.toLowerCase() === clean
  );
  if (match) return match;
  // Un plan que no esta en el catalogo NO se convierte al predeterminado ni se le
  // deduce precio, cupo o equivalencia: se conserva tal como quedo guardado y se
  // marca para revision. Antes, un titulo combinado del comparador se resolvia
  // como un plan inventado de Q 695 que nadie aprobo.
  return unknownPlan(name);
}

function unknownPlan(name) {
  return {
    id: null,
    planName: String(name),
    name: String(name),
    price: null,
    monthlyClasses: null,
    unlimited: false,
    subtitle: 'Plan fuera del catálogo',
    description: 'Este plan no figura en el catálogo de la demo. Se conserva tal como fue guardado y necesita revisión antes de cobrarlo o asignarle cupos.',
    needsReview: true
  };
}

function noPlanDefined() {
  return {
    id: null,
    planName: 'Sin plan asignado',
    name: 'Sin plan asignado',
    price: null,
    monthlyClasses: null,
    unlimited: false,
    subtitle: 'Sin cuota definida',
    description: 'Este alumno no tiene un plan o cuota asignada. Registra su membresía antes de procesar cobros.',
    needsReview: true,
    noPlan: true
  };
}

// Un importe que la demo no puede derivar se dice; no se rellena con un numero.
function priceText(value) {
  return Number.isFinite(value) ? `Q ${formatAmount(value)}` : 'Por confirmar';
}


function planAllowanceText(plan) {
  if (plan.needsReview) return 'Cupo mensual por confirmar';
  return plan.unlimited ? 'Asistencia sin límite mensual' : `${plan.monthlyClasses} clases al mes`;
}


// Etiqueta corta para senalar en pantalla un plan que quedo fuera del catalogo.
function planReviewTag(plan) {
  return plan.needsReview ? ' <span class="tag">Revisar plan</span>' : '';
}


function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function addDays(date, days) {
  const copy = startOfDay(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function daysBetween(date) {
  return Math.round((startOfDay(date) - startOfDay(TODAY)) / 86400000);
}

function nextDateFor(weekday) {
  return addDays(TODAY, (weekday - startOfDay(TODAY).getDay() + 7) % 7);
}

function dayLabel(date) {
  const diff = daysBetween(date);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  return WEEKDAY_SHORT[date.getDay()];
}

function shortDate(date) {
  return new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
}

function longDate(date) {
  const text = new Intl.DateTimeFormat('es-GT', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function monthLabel(date) {
  const month = monthName(date);
  return `${month.charAt(0).toUpperCase() + month.slice(1)} ${date.getFullYear()}`;
}

function monthName(date) {
  return new Intl.DateTimeFormat('es-GT', { month: 'long' }).format(date);
}

function timeValue(time) {
  const match = String(time).match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) return 0;
  let hour = Number(match[1]) % 12;
  if (/PM/i.test(match[3])) hour += 12;
  return hour * 60 + Number(match[2]);
}

function greeting() {
  const hour = TODAY.getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

// Cada clase se agenda por día de la semana: las etiquetas Hoy / Mañana se calculan
// contra la fecha real, para que la demo nunca se vea vencida.
function scheduledClasses() {
  return classData
    .map((item) => {
      const date = nextDateFor(item.weekday);
      return { ...item, date, day: dayLabel(date), dateLabel: shortDate(date) };
    })
    .sort((a, b) => (a.date - b.date) || (timeValue(a.time) - timeValue(b.time)));
}

function findClass(classId) {
  return scheduledClasses().find((item) => item.id === classId);
}

function todayClasses() {
  return scheduledClasses().filter((item) => item.day === 'Hoy');
}

function nextClass() {
  return upcomingClasses(scheduledClasses())[0];
}

function upcomingClasses(classes) {
  return classes.map((item) => {
    let sessionDate = item.date ? new Date(item.date) : nextDateFor(item.weekday);
    let startsAt = new Date(sessionDate);
    startsAt.setMinutes(timeValue(item.time));
    // Regla explícita de duración: cada clase dura 60 minutos.
    // Una clase finaliza exactamente 60 minutos después de su hora de inicio.
    let endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);

    let isOngoing = false;
    let hasEnded = false;

    if (TODAY > endsAt) {
      // Si la sesión de hoy ya concluyó, su siguiente ocurrencia es en 7 días
      hasEnded = true;
      sessionDate = addDays(sessionDate, 7);
      startsAt = new Date(sessionDate);
      startsAt.setMinutes(timeValue(item.time));
      endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
    } else if (TODAY >= startsAt && TODAY <= endsAt) {
      isOngoing = true;
    }

    return {
      ...item,
      date: sessionDate,
      startsAt,
      endsAt,
      isOngoing,
      hasEnded,
      day: dayLabel(sessionDate),
      dateLabel: shortDate(sessionDate),
      fullDateLabel: longDate(sessionDate)
    };
  }).sort((a, b) => (a.date - b.date) || (timeValue(a.time) - timeValue(b.time)));
}

const TEACHER_NAME = 'Alex Aquino';

function currentTeacher() {
  if (isSupabaseConnected) {
    if (authenticatedProfile?.role !== 'teacher') return null;
    const name = `${authenticatedProfile.first_name || ''} ${authenticatedProfile.last_name || ''}`.trim() || 'Maestro';
    return {
      id: authenticatedProfile.id,
      name,
      firstName: authenticatedProfile.first_name || 'Maestro'
    };
  }
  return {
    id: 'demo-teacher',
    name: TEACHER_NAME,
    firstName: 'Alex'
  };
}

function teacherClasses() {
  const teacher = currentTeacher();
  if (isSupabaseConnected) {
    if (!teacher) return [];
    return scheduledClasses().filter((item) =>
      (item.teacherId && item.teacherId === teacher.id) ||
      (teacher.name && item.teacher === teacher.name)
    );
  }
  return scheduledClasses().filter((item) => item.teacher === TEACHER_NAME);
}

function weekRange() {
  const monday = addDays(TODAY, -((startOfDay(TODAY).getDay() + 6) % 7));
  return `${shortDate(monday)} al ${shortDate(addDays(monday, 6))}`;
}

function shortDayLabel(date) {
  const weekday = new Intl.DateTimeFormat('es-GT', { weekday: 'long' }).format(date);
  return `${weekday.charAt(0).toUpperCase() + weekday.slice(1)} ${date.getDate()}`;
}

function nextMonthDate() {
  return new Date(TODAY.getFullYear(), TODAY.getMonth() + 1, 1);
}

// Solo los correlativos con forma P-<numero> entran en la cuenta: un id de
// recuperacion como P-2026-09-IM-0241 disparaba el correlativo a millones.
function nextPaymentId() {
  // Los abonos llevan su propio número: también cuentan para el siguiente.
  const ids = state.payments.flatMap((item) => [item.id, ...(Array.isArray(item.abonos) ? item.abonos.map((abono) => abono.id) : [])]);
  const highest = ids.reduce((acc, id) => {
    const match = /^P-(\d+)$/.exec(String(id));
    return match ? Math.max(acc, Number(match[1])) : acc;
  }, 1000);
  let number = highest + 1;
  while (ids.includes(`P-${number}`)) number += 1;
  return `P-${number}`;
}

function nextStudentId() {
  const highest = state.students.reduce((acc, item) => Math.max(acc, Number(String(item.id).replace(/\D/g, '')) || 0), 240);
  return `IM-${String(highest + 1).padStart(4, '0')}`;
}

// Cifras de referencia del calendario (academia de 50 alumnos), distintas de la
// lista de la sesion, que sale de las inscripciones demo.
function capacityText(item) {
  return `${item.enrolled} / ${item.capacity}`;
}

// Los cupos solo son cifras de referencia de la demo. Con datos reales no hay un
// conteo confiable para el alumno (solo ve sus propias inscripciones), así que no se
// muestran: un «10 / 20» inventado se lee como disponibilidad real.
function capacityTag(item) {
  return document.documentElement.dataset.mode === 'demo' ? `<span class="capacity">${escapeHtml(capacityText(item))} cupos</span>` : '';
}

function capacitySuffix(item) {
  return document.documentElement.dataset.mode === 'demo' ? ` · ${escapeHtml(capacityText(item))} cupos` : '';
}

// Clave local YYYY-MM-DD: toISOString daria el dia en UTC y en Guatemala (UTC-6)
// una clase de la noche quedaria registrada al dia siguiente.
function dayKey(date) {
  const day = startOfDay(date);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

function parseDayKey(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function previousDateFor(weekday) {
  return addDays(nextDateFor(weekday), -7);
}

function pastDayLabel(date) {
  const diff = daysBetween(date);
  if (diff === 0) return 'Hoy';
  if (diff === -1) return 'Ayer';
  return `${WEEKDAY_SHORT[date.getDay()]} ${shortDate(date)}`;
}

// El periodo de la mensualidad que se consulta hoy. No es la vigencia del
// carne: el carne no vence.
function currentPeriodLabel() {
  return monthLabel(TODAY);
}

function studentById(studentId) {
  return state.students.find((item) => item.id === studentId);
}

function currentStudent() {
  if (studentPreviewId) return studentById(studentPreviewId);
  if (isSupabaseConnected) {
    if (!authenticatedProfile && !authenticatedUser) return null;
    return state.students.find((s) =>
      (authenticatedUser && s.userId === authenticatedUser.id) ||
      (authenticatedProfile && s.profileId === authenticatedProfile.id)
    ) || null;
  }
  return studentById(DEMO_STUDENT_ID) || state.students[0] || null;
}

function classesForStudent(studentId) {
  const ids = studentById(studentId)?.classIds || [];
  return scheduledClasses().filter((item) => ids.includes(item.id));
}

function nextClassForStudent(studentId) {
  return upcomingClasses(classesForStudent(studentId))[0] || null;
}

function lastAttendanceFor(studentId) {
  const entries = state.attendanceLog
    .filter((entry) => entry.studentId === studentId)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const last = entries[0];
  if (!last) return null;
  const date = parseDayKey(last.at);
  return {
    label: pastDayLabel(date),
    className: classData.find((item) => item.id === last.classId)?.name || 'Clase'
  };
}

function monthlyPaymentFor(studentId) {
  return state.payments.find((item) => item.studentId === studentId && item.period === monthKey(TODAY));
}

function monthKey(date) {
  return dayKey(date).slice(0, 7);
}

// ---------------------------------------------------------------------------
// Abonos (Mariano, 26/11/2026). Un mes se puede pagar en partes: cada item de
// state.payments es la mensualidad de un alumno en un mes; amount es la cuota,
// abonos la lista de pagos y paidAmount su suma. El mes pasa a «Pagado» cuando lo
// abonado llega a la cuota. Un registro viejo sin abonos y «Pagado» cuenta como
// un solo pago por el total.
// ---------------------------------------------------------------------------
function toCents(value) {
  return Math.round(Number(value) * 100);
}

function roundMoney(value) {
  return toCents(value) / 100;
}

function abonosOf(payment) {
  if (!payment) return [];
  if (Array.isArray(payment.abonos)) return payment.abonos;
  if (payment.status !== 'Pagado') return [];
  return [{ id: payment.id, amount: Number(payment.amount) || 0, method: payment.method, paidAt: payment.paidAt, date: payment.date, reference: payment.reference || '' }];
}

function paidAmountOf(payment) {
  if (!payment) return 0;
  if (Number.isFinite(payment.paidAmount)) return payment.paidAmount;
  return payment.status === 'Pagado' ? Number(payment.amount) || 0 : 0;
}

// Lo que falta del mes. Un mes pagado no debe nada aunque se haya abonado de más antes.
function balanceOf(payment) {
  if (!payment || payment.status === 'Pagado') return 0;
  return Math.max(0, roundMoney((Number(payment.amount) || 0) - paidAmountOf(payment)));
}

// Monto que se muestra del mes: lo pagado si está pagado, el saldo si hay abonos, la cuota si no.
function shownMonthAmount(payment) {
  if (!payment) return null;
  if (payment.status === 'Pagado') return paidAmountOf(payment);
  return paidAmountOf(payment) ? balanceOf(payment) : Number(payment.amount) || 0;
}

// «Abonado Q200 · saldo Q250» para un mes pendiente con abonos; vacío si no hay abonos.
function abonoSummary(payment) {
  if (!payment || payment.status === 'Pagado') return '';
  const paid = paidAmountOf(payment);
  if (!paid) return '';
  return `Abonado Q ${formatAmount(paid)} · saldo Q ${formatAmount(balanceOf(payment))}`;
}

// Método que se muestra para el mes: el del pago, o «Varios» si se pagó con más de uno.
function abonosMethodLabel(abonos) {
  const methods = [...new Set(abonos.map((item) => item.method).filter(Boolean))];
  return methods.length > 1 ? 'Varios' : (methods[0] || 'Pendiente');
}

function paymentStatus(payment) {
  if (!payment) return 'Sin registro';
  if (payment.status === 'Pagado') return 'Pagado';
  return payment.dueDate && payment.dueDate < dayKey(TODAY) ? 'En mora' : 'Pendiente';
}

// Mientras la academia no cargue sus pagos en la base, un alumno sin ningún pago
// registrado no ve «Pendiente» (podría haber pagado en recepción). Admin ve el real.
function studentPaymentLabel(studentId, payment) {
  const status = paymentStatus(payment);
  if (DEMO_MODE || !['Pendiente', 'En mora'].includes(status)) return status;
  const hasAnyPayment = state.payments.some((item) => item.studentId === studentId && paidAmountOf(item) > 0);
  return hasAnyPayment ? status : 'Por confirmar en recepción';
}

function paymentDateText(payment) {
  if (!payment) return 'Sin registro para este mes.';
  if (payment.status === 'Pagado') return payment.paidAt ? shortDate(parseDayKey(payment.paidAt)) : payment.date;
  if (!payment.dueDate) return 'Sin fecha de vencimiento';
  return `${paymentStatus(payment) === 'En mora' ? 'Venció' : 'Vence'} ${shortDate(parseDayKey(payment.dueDate))}`;
}

function studentPaymentStatus(studentId) {
  const student = studentById(studentId);
  if (!student) return 'Sin registro';

  const due = state.payments.filter((item) => item.studentId === studentId && item.period <= monthKey(TODAY) && item.status !== 'Pagado');
  if (due.some((item) => paymentStatus(item) === 'En mora')) return 'En mora';
  if (due.length) return 'Pendiente';

  const monthly = monthlyPaymentFor(studentId);
  if (monthly?.status === 'Pagado') return 'Al día';

  const required = requiredPaymentFor(studentId, monthKey(TODAY));
  if (required.amount === null) return 'Sin cuota definida';
  return 'Pendiente';
}

function planForStudent(studentId) {
  const student = studentById(studentId);
  if (!student?.plan) return noPlanDefined();
  return planByName(student.plan) || noPlanDefined();
}

// Qué clases cubre cada pase y cuántas se eligen. Es la misma regla que valida la base
// (pass_plans y pass_plan_classes, migración 009); aquí solo arma la lista para elegir.
// maxGroups: cuántas clases distintas (cada una con sus días) puede marcar el alumno.
const PLAN_CLASS_RULES = {
  dancer: { maxGroups: 1, covers: (item) => item.weekday >= 1 && item.weekday <= 4 },
  night: { maxGroups: null, covers: (item) => item.weekday >= 1 && item.weekday <= 4 },
  weekend: { maxGroups: 1, covers: (item) => (item.weekday === 0 || item.weekday === 6) && item.level !== 'Teens' },
  teens: { maxGroups: null, covers: (item) => item.level === 'Teens' },
  full: { maxGroups: null, covers: () => true }
};

// Agrupa los días de una misma clase («Principiante 3/4» lunes y miércoles) en una opción.
function planClassGroups(plan) {
  const rule = PLAN_CLASS_RULES[plan?.id];
  if (!rule) return [];
  const groups = new Map();
  for (const item of classData) {
    if (!rule.covers(item)) continue;
    const key = `${item.name}|${item.time}`;
    if (!groups.has(key)) groups.set(key, { key, name: item.name, time: item.time, weekdays: [], classIds: [] });
    const group = groups.get(key);
    group.weekdays.push(item.weekday);
    group.classIds.push(item.id);
  }
  return [...groups.values()].sort((a, b) => (Math.min(...a.weekdays.map((d) => (d + 6) % 7)) - Math.min(...b.weekdays.map((d) => (d + 6) % 7))) || (timeValue(a.time) - timeValue(b.time)));
}

function planAmount(studentId) {
  return planForStudent(studentId).price;
}

// Cupo del mes segun el plan real del alumno.
// null = sin limite. undefined = plan fuera del catalogo, cupo desconocido:
// no se asume ilimitado, que seria regalar clases que nadie autorizo.
function monthlyAllowanceFor(studentId) {
  const plan = planForStudent(studentId);
  if (plan.needsReview) return undefined;
  return plan.unlimited ? null : plan.monthlyClasses;
}

function attendedThisMonth(studentId) {
  return state.attendanceLog.filter((entry) => entry.studentId === studentId && entry.at.startsWith(monthKey(TODAY))).length;
}

function studentLifecycleStatus(student) {
  if (!student) return 'active';
  const val = student.lifecycleStatus || student.status;
  if (val === 'suspended' || val === 'archived') return val;
  return 'active';
}

// La lista de una sesion son los alumnos activos inscritos en esa clase.
// Un alumno suspendido o archivado se excluye de las listas operativas.
// Con datos reales y la migración 013, la lista viene de class_roster: inscritos más los
// alumnos cuyo plan cubre la clase (un Night Pass que no marcó sus clases igual sale).
function rosterFor(classId) {
  if (isSupabaseConnected && classRosters) {
    return (classRosters.get(classId) || [])
      .map((row) => studentById(row.studentId))
      .filter((student) => student && studentLifecycleStatus(student) === 'active');
  }
  return state.students.filter((student) => studentLifecycleStatus(student) === 'active' && (student.classIds || []).includes(classId));
}

function rosterRow(classId, studentId) {
  return classRosters?.get(classId)?.find((row) => row.studentId === studentId) || null;
}

// Estado de la mensualidad del mes para la lista del maestro (sin montos).
const ROSTER_PAYMENT_LABELS = { pendiente: 'Pago pendiente', en_mora: 'En mora' };
function rosterPaymentStatus(classId, studentId) {
  if (isSupabaseConnected) return rosterRow(classId, studentId)?.paymentStatus || null;
  const status = studentPaymentStatus(studentId);
  return status === 'En mora' ? 'en_mora' : status === 'Pendiente' ? 'pendiente' : 'al_dia';
}

function canDeleteStudent(studentId) {
  const student = studentById(studentId);
  if (!student) return { canDelete: false, reasons: ['El alumno no existe en el sistema.'] };

  const reasons = [];
  const hasPayments = state.payments.some((item) => {
    if (item.studentId !== studentId) return false;
    if (item.status === 'Pagado' || Boolean(item.paidAt) || paidAmountOf(item) > 0) return true;
    if (item.method && item.method !== 'Pendiente') return true;
    if (item.dueDate) return true;
    return false;
  });
  if (hasPayments) {
    reasons.push('Tiene mensualidades o pagos registrados en su historial.');
  }
  if (state.attendanceLog.some((item) => item.studentId === studentId)) {
    reasons.push('Tiene registros de asistencia guardados.');
  }
  if ((state.singlePasses || []).some((item) => item.studentId === studentId)) {
    reasons.push('Tiene pases individuales asociados.');
  }
  if (Array.isArray(student.classIds) && student.classIds.length > 0) {
    reasons.push('Está inscrito en una o más clases activas.');
  }
  const isGuardianChild = (guardians || []).some((g) => (g.childrenIds || []).includes(studentId)) || Boolean(student.guardianId);
  const isGuardianOfOthers = state.students.some((s) => s.guardianId === studentId);
  if (isGuardianChild || isGuardianOfOthers) {
    reasons.push('Tiene encargados o dependientes vinculados.');
  }

  return {
    canDelete: reasons.length === 0,
    reasons
  };
}

function currentGuardian() {
  if (isSupabaseConnected) {
    if (authenticatedProfile?.role !== 'guardian') return null;
    const name = `${authenticatedProfile.first_name || ''} ${authenticatedProfile.last_name || ''}`.trim() || authenticatedUser?.email || 'Encargado';
    return {
      id: authenticatedProfile.id,
      name,
      firstName: authenticatedProfile.first_name || 'Encargado',
      phone: authenticatedProfile.phone || '',
      consentSignedAt: authenticatedProfile.consent_signed_at ? dayKey(new Date(authenticatedProfile.consent_signed_at)) : null,
      isDemo: false
    };
  }
  return guardians[0] || null;
}

function childrenOf(guardian) {
  if (isSupabaseConnected) {
    if (!guardian) return [];
    return state.students.filter((student) =>
      student.rawGuardianUuid === guardian.id ||
      student.guardianId === guardian.id ||
      (student.guardianId && student.guardianId === guardian.name)
    );
  }
  return (guardian?.childrenIds || []).map(studentById).filter(Boolean);
}

function attendanceFor(classId, date = TODAY) {
  return state.attendanceLog.filter((entry) => entry.classId === classId && entry.at === dayKey(date)).map((entry) => entry.studentId);
}

// ---------------------------------------------------------------------------
// Helpers de WhatsApp y Normalización de Teléfonos
// ---------------------------------------------------------------------------

// WhatsApp de la academia para pedir ayuda desde la app: es el número que ya se publica en
// los anuncios. Si cambia, se cambia solo aquí.
const SUPPORT_WHATSAPP = '5210-7432';
// Dirección pública de la app: la que va en las invitaciones por WhatsApp.
const APP_PUBLIC_URL = 'https://app.inmotiongt.com/academia/';

function normalizePhoneNumber(rawPhone) {
  if (!rawPhone || typeof rawPhone !== 'string') return null;
  const trimmed = rawPhone.trim();
  if (trimmed.toLowerCase().includes('sin registrar')) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 8) {
    return `502${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('502')) {
    return digits;
  }
  return null;
}

function buildWhatsAppUrl(phone, message) {
  const normalized = normalizePhoneNumber(phone);
  if (!normalized) return '';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function generatePaymentReminderMessage({ firstName, month, amount, partial = false }) {
  if (partial) return `Hola, ${firstName} 👋 Te recordamos que de tu mensualidad de ${month} queda un saldo pendiente de Q${amount}. Si ya lo pagaste, puedes enviarnos el comprobante por este medio. ¡Gracias! — In Motion Dance Academy`;
  return `Hola, ${firstName} 👋 Te recordamos que tu mensualidad de ${month} por Q${amount} está pendiente. Si ya realizaste el pago, puedes enviarnos el comprobante por este medio. ¡Gracias! — In Motion Dance Academy`;
}

function generateAbsenceFollowupMessage({ isGuardian, tutorName, studentName, firstName }) {
  if (isGuardian) {
    return `Hola, ${tutorName} 👋 Vimos que ${studentName} faltó a sus últimas dos clases. ¿Está todo bien? Si tuvieron algún problema con el horario, escríbanos y con gusto les ayudamos. — In Motion Dance Academy`;
  }
  return `Hola, ${firstName} 👋 Vimos que faltaste a tus últimas dos clases. ¿Todo bien? Si tuviste algún problema con el horario, escríbenos y con gusto te ayudamos. — In Motion Dance Academy`;
}

function guardianForStudent(student, guardiansList = guardians) {
  if (!student) return null;
  if (student.guardianId) {
    const found = guardiansList.find(
      (g) => g.id === student.guardianId || g.name === student.guardianId
    );
    if (found) return found;
  }
  if (student.rawGuardianUuid) {
    const found = guardiansList.find((g) => g.id === student.rawGuardianUuid);
    if (found) return found;
  }
  return guardiansList.find((g) => (g.childrenIds || []).includes(student.id)) || null;
}

/**
 * Función pura y reutilizable que detecta alumnos ausentes en sus últimas dos
 * sesiones programadas y ya finalizadas.
 *
 * Reglas:
 * - Considerar únicamente clases en las que el alumno esté inscrito.
 * - Construir las sesiones pasadas usando el horario existente.
 * - Excluir sesiones futuras y clases que todavía no hayan terminado.
 * - Ordenar las sesiones de la más reciente a la más antigua.
 * - Revisar las últimas dos sesiones correspondientes al alumno.
 * - Una sesión cuenta como asistencia si existe una entrada coincidente en attendanceLog.
 * - Mostrar seguimiento únicamente cuando ambas sesiones carezcan de asistencia.
 * - No interpretar como falta una sesión para la cual todavía no se ha tomado asistencia.
 * - No duplicar ni alterar attendanceLog.
 * - Si no existen por lo menos dos sesiones pasadas comprobables, no mostrar alerta.
 */
function detectConsecutiveAbsences({
  students = state.students,
  attendanceLog = state.attendanceLog,
  classes = classData,
  guardiansList = guardians,
  now = TODAY
} = {}) {
  const alerts = [];
  const referenceTime = new Date(now).getTime();

  for (const student of students) {
    if (studentLifecycleStatus(student) !== 'active') continue;
    const enrolledClassIds = student.classIds || [];
    if (!enrolledClassIds.length) continue;

    const enrolledClasses = classes.filter((c) => enrolledClassIds.includes(c.id));
    if (!enrolledClasses.length) continue;

    // Construir sesiones pasadas según horario
    const pastSessions = [];
    for (const c of enrolledClasses) {
      for (let dayOffset = 0; dayOffset >= -84; dayOffset--) {
        const sessionDate = addDays(now, dayOffset);
        if (sessionDate.getDay() === c.weekday) {
          const totalMinutes = timeValue(c.time);
          const hours = Math.floor(totalMinutes / 60);
          const minutes = totalMinutes % 60;
          const startsAt = new Date(sessionDate);
          startsAt.setHours(hours, minutes, 0, 0);
          const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
          // Excluir sesiones futuras y clases en curso
          if (referenceTime >= endsAt.getTime()) {
            pastSessions.push({
              id: c.id,
              name: c.name,
              weekday: c.weekday,
              time: c.time,
              sessionDate,
              dateKey: dayKey(sessionDate),
              startsAt,
              endsAt,
              fullDateLabel: longDate(sessionDate),
              shortDateLabel: shortDate(sessionDate)
            });
          }
        }
      }
    }

    // Ordenar de más reciente a más antigua
    pastSessions.sort((a, b) => b.startsAt - a.startsAt);

    // Revisar últimas dos sesiones correspondientes al alumno
    if (pastSessions.length < 2) continue;

    const session1 = pastSessions[0];
    const session2 = pastSessions[1];

    // Verificar si ambas sesiones son comprobables (tienen lista tomada)
    const isTaken1 = attendanceLog.some((e) => e.classId === session1.id && e.at === session1.dateKey);
    const isTaken2 = attendanceLog.some((e) => e.classId === session2.id && e.at === session2.dateKey);

    // No interpretar como falta si no se ha tomado asistencia; no mostrar alerta sin 2 sesiones comprobables
    if (!isTaken1 || !isTaken2) continue;

    // Verificar asistencia del alumno en ambas sesiones
    const hasAttended1 = attendanceLog.some(
      (e) => e.studentId === student.id && e.classId === session1.id && e.at === session1.dateKey
    );
    const hasAttended2 = attendanceLog.some(
      (e) => e.studentId === student.id && e.classId === session2.id && e.at === session2.dateKey
    );

    // Mostrar seguimiento únicamente cuando ambas carezcan de asistencia
    if (!hasAttended1 && !hasAttended2) {
      const guardian = guardianForStudent(student, guardiansList);
      const isGuardian = Boolean(student.guardianId && guardian);
      const targetPhone = isGuardian ? (guardian.phone || student.phone || '') : (student.phone || '');
      const normalizedPhone = normalizePhoneNumber(targetPhone);

      alerts.push({
        student,
        guardian,
        isGuardian,
        targetPhone,
        normalizedPhone,
        isValidPhone: Boolean(normalizedPhone),
        sessions: [session1, session2]
      });
    }
  }

  return alerts;
}


// Aca vivian bookClass, cancelBooking y updateStudentPlan. Se retiraron porque
// escribian sobre datos que no les correspondian:
// - Reservar y liberar movian classIds, que es la inscripcion permanente del
//   alumno, no una reserva por sesion. Un alumno "liberando su lugar" se
//   desinscribia de la clase y desaparecia de la lista del maestro.
// - Elegir un plan desde el comparador guardaba en el alumno el titulo
//   combinado de la sugerencia, que no es un plan del catalogo.
// La inscripcion se administra desde administracion; el comparador consulta.

function exportTableToCsv(type) {
  let csvContent = '';
  let filename = '';

  if (type === 'students') {
    filename = `inmotion_alumnos_${dayKey(TODAY)}.csv`;
    const headers = ['ID', 'Nombre', 'Plan', 'Nivel', 'Teléfono', 'Encargado', 'Estado'];
    const rows = state.students.map((s) => [
      s.id,
      `"${(s.name || '').replace(/"/g, '""')}"`,
      `"${(planForStudent(s.id).planName || '').replace(/"/g, '""')}"`,
      `"${(s.level || '').replace(/"/g, '""')}"`,
      `"${s.phone || ''}"`,
      `"${s.guardianName || ''}"`,
      `"${studentPaymentStatus(s.id)}"`
    ]);
    csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  } else if (type === 'payments') {
    filename = `inmotion_pagos_${dayKey(TODAY)}.csv`;
    const headers = ['ID', 'ID Alumno', 'Alumno', 'Periodo', 'Cuota', 'Abonado', 'Saldo', 'Metodo', 'Estado', 'Fecha Pago'];
    const rows = state.payments.map((p) => {
      const student = studentById(p.studentId);
      return [
        p.id,
        p.studentId,
        `"${(student?.name || '').replace(/"/g, '""')}"`,
        p.period,
        p.amount,
        paidAmountOf(p),
        balanceOf(p),
        `"${(abonoSummary(p) ? `Abono · ${abonosMethodLabel(abonosOf(p))}` : p.method || '').replace(/"/g, '""')}"`,
        `"${paymentStatus(p)}"`,
        p.paidAt || ''
      ];
    });
    csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  }

  if (!csvContent) return;

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  showToast('Descarga lista', `Se generó el archivo ${filename}.`);
}


// Una única bitácora identifica cada sesión por clase y fecha local.
function recordAttendance(classId, studentIds, sessionDate, { replaceDay = false, scope = null } = {}) {
  TODAY = new Date();
  const item = classData.find((entry) => entry.id === classId);
  if (!item || !sessionDate) {
    throw new Error('Solo puedes registrar una clase programada válida. Vuelve a abrir la sesión.');
  }
  for (const studentId of studentIds) {
    const student = studentById(studentId);
    if (!student) throw new Error('Alumno no encontrado.');
    const lifecycle = studentLifecycleStatus(student);
    if (lifecycle === 'suspended') {
      throw new Error(`El alumno ${student.name || studentId} está suspendido. No se puede registrar su asistencia.`);
    }
    if (lifecycle === 'archived') {
      throw new Error(`El alumno ${student.name || studentId} está archivado. No se puede registrar su asistencia.`);
    }
    if (!rosterFor(classId).some((entry) => entry.id === studentId)) {
      throw new Error('Solo se puede marcar a alumnos de la lista de esta clase.');
    }
  }
  const sameSession = (entry) => entry.classId === classId && entry.at === sessionDate;
  const nextState = structuredClone(state);
  if (replaceDay) {
    // Con scope, solo se reescriben los alumnos que la lista podía marcar
    const inScope = (entry) => !scope || scope.includes(entry.studentId);
    nextState.attendanceLog = nextState.attendanceLog.filter((entry) => !(sameSession(entry) && inScope(entry)));
  }
  studentIds.forEach((studentId) => {
    if (nextState.attendanceLog.some((entry) => sameSession(entry) && entry.studentId === studentId)) return;
    nextState.attendanceLog.push({ studentId, classId, at: sessionDate });
  });
  persistState(nextState);
}

const GUARDIAN_ID = 'TU-0031';
// La demo entra siempre con la misma alumna: antes su carnet estaba escrito a
// mano en cinco pantallas y cualquier cambio de plan las dejaba en desacuerdo.
const DEMO_STUDENT_ID = 'IM-0241';

// classIds es la inscripcion real del alumno: sin ella no se puede saber cual es
// la proxima clase de un hijo, solo la proxima clase de la academia.
const baseStudentSeed = [
  { id: 'IM-0241', name: 'Valeria Ruiz', initials: 'VR', plan: 'Night Pass', phone: '5555-0142', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 4', classIds: ['interm12-mar', 'kpop-teens-sab'], guardianId: GUARDIAN_ID },
  { id: 'IM-0262', name: 'Diego Ruiz', initials: 'DR', plan: 'Dancer Pass', phone: '5555-0177', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Sábados', classIds: ['latino-teens-sab'], guardianId: GUARDIAN_ID },
  { id: 'IM-0218', name: 'Luis Méndez', initials: 'LM', plan: 'Full In Motion', phone: '5555-0188', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 5', classIds: ['avanzado-jue', 'interm12-mar'] },
  { id: 'IM-0194', name: 'Andrea Pérez', initials: 'AP', plan: 'Night Pass', phone: '5555-0120', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 4', classIds: ['interm12-mar', 'latin-mie'] },
  { id: 'IM-0250', name: 'Santiago Cruz', initials: 'SC', plan: 'Dancer Pass', phone: 'Sin registrar', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 1', classIds: ['princ12-lun'] },
  { id: 'IM-0207', name: 'Camila Soto', initials: 'CS', plan: 'Full In Motion', phone: '5555-0159', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 4', classIds: ['interm12-mar', 'latin-mie', 'avanzado-jue'] },
  { id: 'IM-0229', name: 'María Fernanda León', initials: 'ML', plan: 'Night Pass', phone: '5555-0134', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Nivel 1', classIds: ['princ12-lun', 'latin-mie'] },
  { id: 'IM-0275', name: 'Sofía Gómez', initials: 'SG', plan: 'Dancer Pass', phone: '5555-0199', status: 'active', lifecycleStatus: 'active', suspensionReason: '', suspendedAt: null, suspendedUntil: null, archivedAt: null, level: 'Sábados', classIds: ['latino-teens-sab'] }
];

function createBaseStudents() {
  return structuredClone(baseStudentSeed);
}

// Los tutores no se editan desde la app: solo se consultan.
const guardians = [
  { id: GUARDIAN_ID, name: 'Carmen Ruiz', initials: 'CR', phone: '5555-0177', childrenIds: ['IM-0241', 'IM-0262'], consentSignedAt: dayKey(addDays(TODAY, -35)), isDemo: true }
];

// El monto de cada mensualidad demo sale del plan del alumno, no de una cifra
// suelta: si un plan cambia de precio, el padron de pagos lo sigue.
function createBasePayments() {
  const rows = [
    { id: 'P-1044', studentId: 'IM-0241', method: 'Pendiente', paid: false, offset: 2 },
    { id: 'P-1043', studentId: 'IM-0218', method: 'Tarjeta', paid: true, offset: -1 },
    { id: 'P-1042', studentId: 'IM-0194', method: 'Transferencia', paid: true, offset: -3 },
    { id: 'P-1041', studentId: 'IM-0250', method: 'Pendiente', paid: false, offset: -6, abono: 200 },
    { id: 'P-1040', studentId: 'IM-0207', method: 'Efectivo', paid: true, offset: -8 },
    { id: 'P-1039', studentId: 'IM-0262', method: 'Efectivo', paid: true, offset: -9 }
  ];
  return rows.map((row) => {
    const seed = baseStudentSeed.find((item) => item.id === row.studentId);
    const date = addDays(TODAY, row.offset);
    return {
      id: row.id,
      studentId: row.studentId,
      student: seed?.name || row.studentId,
      month: monthLabel(TODAY),
      period: monthKey(TODAY),
      amount: (planByName(seed?.plan) || DEFAULT_PLAN).price,
      method: row.method,
      date: row.paid ? shortDate(date) : `${row.offset < 0 ? 'Venció' : 'Vence'} ${shortDate(date)}`,
      // El estado guardado solo distingue pagado / pendiente, igual que lo que
      // acepta sanitizePayment; la mora se deduce de la fecha de vencimiento.
      status: row.paid ? 'Pagado' : 'Pendiente',
      paidAt: row.paid ? dayKey(date) : null,
      dueDate: row.paid ? null : dayKey(date),
      reference: '',
      // Un abono de ejemplo: el mes sigue pendiente con su saldo.
      ...(row.abono ? { paidAmount: row.abono, abonos: [{ id: `${row.id}-A1`, amount: row.abono, method: 'Transferencia', paidAt: dayKey(addDays(TODAY, row.offset - 2)), date: shortDate(addDays(TODAY, row.offset - 2)), reference: 'Abono de ejemplo' }] } : {})
    };
  });
}

const MUSIC_MOODS = [
  { id: 'sed', emoji: '🍺', label: 'Me da sed' },
  { id: 'duela', emoji: '💔', label: 'Súbele, que duela' },
  { id: 'perdio', emoji: '💅', label: 'Que vea lo que se perdió' },
  { id: 'fuego', emoji: '🔥', label: 'En todo' },
  { id: 'piso', emoji: '💃', label: 'Pal piso' },
  { id: 'velocidad', emoji: '⚡', label: 'Por lucirme' },
  { id: 'algo-asi', emoji: '🤔', label: 'Algo así dice...' },
  { id: 'prohibidos', emoji: '🕺', label: "Pa' sacar los prohibidos" },
  { id: 'chilera', emoji: '😎', label: 'Ta chilera' },
  { id: 'oila', emoji: '🎧', label: 'Oila' },
  { id: 'chille', emoji: '😭', label: '¡Que chille!' }
];

function findMusicMood(moodId) {
  return MUSIC_MOODS.find((m) => m.id === moodId) || MUSIC_MOODS[0];
}

function createBaseMusicSuggestions() {
  return [
    {
      id: 'sug-1',
      studentId: 'IM-0241',
      studentName: 'Valeria Rosales',
      classId: 'interm12-mar',
      className: 'Intermedio 1/2 Salsa y Bachata',
      teacherName: 'Alex Aquino',
      song: 'Dile al Amor',
      artist: 'Aventura',
      moodId: 'duela',
      moodEmoji: '💔',
      moodLabel: 'Súbele, que duela',
      status: 'accepted',
      liked: true,
      createdAt: dayKey(previousDateFor(3))
    },
    {
      id: 'sug-2',
      studentId: 'IM-0241',
      studentName: 'Valeria Rosales',
      classId: 'interm12-mar',
      className: 'Intermedio 1/2 Salsa y Bachata',
      teacherName: 'Alex Aquino',
      song: 'Propuesta Indecente',
      artist: 'Romeo Santos',
      moodId: 'sed',
      moodEmoji: '🍺',
      moodLabel: 'Me da sed',
      status: 'pending',
      liked: false,
      createdAt: dayKey(TODAY)
    },
    {
      id: 'sug-3',
      studentId: 'IM-0218',
      studentName: 'Carlos Gómez',
      classId: 'interm12-mar',
      className: 'Intermedio 1/2 Salsa y Bachata',
      teacherName: 'Alex Aquino',
      song: 'Sobredosis',
      artist: 'Romeo Santos ft. Ozuna',
      moodId: 'fuego',
      moodEmoji: '🔥',
      moodLabel: 'En todo',
      status: 'accepted',
      liked: true,
      createdAt: dayKey(previousDateFor(3))
    },
    {
      id: 'sug-4',
      studentId: 'IM-0241',
      studentName: 'Valeria Rosales',
      classId: 'latin-mie',
      className: 'Latin Dance',
      teacherName: 'Alex Aquino',
      song: 'Esa que tiene trompetas',
      artist: 'No me sé el nombre',
      moodId: 'algo-asi',
      moodEmoji: '🤔',
      moodLabel: 'Algo así dice...',
      status: 'pending',
      liked: true,
      createdAt: dayKey(TODAY)
    }
  ];
}

function formatDayKeyReadable(key) {
  if (!key) return '';
  const date = parseDayKey(key);
  return `${WEEKDAY_SHORT[date.getDay()]} ${date.getDate()} de ${monthName(date)}`;
}

function formatDateTime(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return `${d.getDate()} ${monthName(d).slice(0, 3)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return String(isoStr);
  }
}

function createBaseSinglePasses() {
  return [
    {
      id: 'PASS-8F2K9M',
      code: '8F2K9M',
      type: 'trial',
      isVisitor: true,
      studentId: null,
      studentName: 'Mariana Morales',
      contact: '5555-4421',
      classId: 'interm12-mar',
      className: 'Intermedio 1/2 Salsa y Bachata',
      teacher: 'Alex Aquino',
      date: dayKey(TODAY),
      time: '6:00 PM',
      validUntil: `${dayKey(TODAY)}T23:59:59`,
      amount: 60,
      paymentStatus: 'paid',
      paymentMethod: 'Efectivo',
      paidAt: dayKey(TODAY),
      paymentReference: 'REC-0812',
      status: 'available',
      cancelReason: null,
      cancelledAt: null,
      cancelledBy: null,
      attendedAt: null,
      attendedBy: null,
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(TODAY)
    },
    {
      id: 'PASS-4N7Q2P',
      code: '4N7Q2P',
      type: 'private',
      isVisitor: false,
      studentId: 'IM-0218',
      studentName: 'Luis Méndez',
      contact: '5555-0188',
      classId: 'salsa-particular',
      className: 'Técnica de Giros Salsa (Particular)',
      teacher: 'Luis Ramírez',
      date: dayKey(TODAY),
      time: '5:00 PM',
      validUntil: `${dayKey(TODAY)}T23:59:59`,
      amount: 150,
      paymentStatus: 'pending',
      paymentMethod: null,
      paidAt: null,
      paymentReference: '',
      status: 'available',
      cancelReason: null,
      cancelledAt: null,
      cancelledBy: null,
      attendedAt: null,
      attendedBy: null,
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(TODAY)
    },
    {
      id: 'PASS-3T8V5X',
      code: '3T8V5X',
      type: 'trial',
      isVisitor: true,
      studentId: null,
      studentName: 'Esteban Cordón',
      contact: '5555-9012',
      classId: 'kpop-teens-sab',
      className: 'K-Pop Teens',
      teacher: 'Majo Borrayo',
      date: dayKey(previousDateFor(2)),
      time: '5:00 PM',
      validUntil: `${dayKey(previousDateFor(2))}T23:59:59`,
      amount: 60,
      paymentStatus: 'paid',
      paymentMethod: 'Transferencia',
      paidAt: dayKey(previousDateFor(2)),
      paymentReference: 'TRANS-9941',
      status: 'used',
      cancelReason: null,
      cancelledAt: null,
      cancelledBy: null,
      attendedAt: `${dayKey(previousDateFor(2))}T17:05:00`,
      attendedBy: 'Administración (MB)',
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(previousDateFor(2))
    },
    {
      id: 'PASS-6W9X2Y',
      code: '6W9X2Y',
      type: 'trial',
      isVisitor: true,
      studentId: null,
      studentName: 'Carlos Dávila',
      contact: '5555-7788',
      classId: 'salsa-inter',
      className: 'Salsa Intermedio',
      teacher: 'Luis Ramírez',
      date: dayKey(TODAY),
      time: '7:00 PM',
      validUntil: `${dayKey(TODAY)}T23:59:59`,
      amount: 60,
      paymentStatus: 'paid',
      paymentMethod: 'Tarjeta',
      paidAt: dayKey(TODAY),
      paymentReference: 'POS-1192',
      status: 'cancelled',
      cancelReason: 'Alumno notificó cancelación por viaje laboral',
      cancelledAt: `${dayKey(TODAY)}T10:30:00`,
      cancelledBy: 'Administración (MB)',
      attendedAt: null,
      attendedBy: null,
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(TODAY)
    },
    {
      id: 'PASS-5H8J1K',
      code: '5H8J1K',
      type: 'trial',
      isVisitor: true,
      studentId: null,
      studentName: 'Andrea Salazar',
      contact: '5555-3344',
      classId: 'latino-teens-sab',
      className: 'Latino Teens',
      teacher: 'Sofía Castillo',
      date: dayKey(previousDateFor(3)),
      time: '4:00 PM',
      validUntil: `${dayKey(previousDateFor(3))}T23:59:59`,
      amount: 60,
      paymentStatus: 'pending',
      paymentMethod: null,
      paidAt: null,
      paymentReference: '',
      status: 'available',
      cancelReason: null,
      cancelledAt: null,
      cancelledBy: null,
      attendedAt: null,
      attendedBy: null,
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(previousDateFor(3))
    },
    {
      id: 'PASS-4R9T2M',
      code: '4R9T2M',
      type: 'private',
      isVisitor: false,
      studentId: 'IM-0241',
      studentName: 'Valeria Ruiz',
      contact: '5555-0144',
      classId: 'bachata-particular',
      className: 'Bachata Sensual Estilo Femenino',
      teacher: 'Sofía Castillo',
      date: dayKey(addDays(TODAY, 1)),
      time: '6:30 PM',
      validUntil: `${dayKey(addDays(TODAY, 1))}T23:59:59`,
      amount: 180,
      paymentStatus: 'paid',
      paymentMethod: 'Transferencia',
      paidAt: dayKey(TODAY),
      paymentReference: 'TR-5521',
      status: 'available',
      cancelReason: null,
      cancelledAt: null,
      cancelledBy: null,
      attendedAt: null,
      attendedBy: null,
      attendedPendingAuth: false,
      pendingAuthNote: null,
      createdAt: dayKey(TODAY)
    }
  ];
}

function sanitizeSinglePass(raw) {
  if (!isPlainObject(raw)) return null;
  const id = cleanText(raw.id, 40);
  const code = cleanText(raw.code, 20) || (id ? id.replace(/^PASS-/, '') : null);
  if (!id || !code) return null;
  const type = raw.type === 'private' ? 'private' : 'trial';
  const isVisitor = Boolean(raw.isVisitor);
  const studentId = raw.studentId ? cleanText(raw.studentId, 24) : null;
  const studentName = cleanText(raw.studentName, 80);
  if (!studentName) return null;
  const contact = cleanText(raw.contact, 80);
  const classId = cleanText(raw.classId, 40) || 'sesion-particular';
  const className = cleanText(raw.className, 80) || (type === 'trial' ? 'Clase de prueba' : 'Clase particular');
  const teacher = cleanText(raw.teacher, 80) || 'Profesor asignado';
  const date = isValidDayKey(raw.date) ? raw.date : dayKey(TODAY);
  const time = cleanText(raw.time, 30) || '6:00 PM';
  const validUntil = raw.validUntil ? cleanText(raw.validUntil, 35) : `${date}T23:59:59`;
  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const paymentStatus = raw.paymentStatus === 'paid' ? 'paid' : 'pending';
  const paymentMethod = raw.paymentMethod ? cleanText(raw.paymentMethod, 40) : null;
  const paidAt = isValidDayKey(raw.paidAt) ? raw.paidAt : null;
  const paymentReference = cleanText(raw.paymentReference, 80);
  const status = ['used', 'cancelled'].includes(raw.status) ? raw.status : 'available';
  const cancelReason = raw.cancelReason ? cleanText(raw.cancelReason, 200) : null;
  const cancelledAt = raw.cancelledAt ? cleanText(raw.cancelledAt, 40) : null;
  const cancelledBy = raw.cancelledBy ? cleanText(raw.cancelledBy, 60) : null;
  const attendedAt = raw.attendedAt ? cleanText(raw.attendedAt, 40) : null;
  const attendedBy = raw.attendedBy ? cleanText(raw.attendedBy, 60) : null;
  const attendedPendingAuth = Boolean(raw.attendedPendingAuth);
  const pendingAuthNote = raw.pendingAuthNote ? cleanText(raw.pendingAuthNote, 200) : null;
  const createdAt = isValidDayKey(raw.createdAt) ? raw.createdAt : dayKey(TODAY);

  return {
    id,
    code,
    type,
    isVisitor,
    studentId,
    studentName,
    contact,
    classId,
    className,
    teacher,
    date,
    time,
    validUntil,
    amount,
    paymentStatus,
    paymentMethod,
    paidAt,
    paymentReference,
    status,
    cancelReason,
    cancelledAt,
    cancelledBy,
    attendedAt,
    attendedBy,
    attendedPendingAuth,
    pendingAuthNote,
    createdAt
  };
}

function passById(id) {
  if (!id) return null;
  return (state?.singlePasses || []).find((p) => p.id === id) || null;
}

function passByCode(code) {
  if (!code) return null;
  const clean = String(code).trim().toUpperCase().replace(/^INM-PASS-/, '').replace(/^PASS-/, '');
  return (state?.singlePasses || []).find((p) =>
    p.code.toUpperCase() === clean ||
    p.id.toUpperCase() === String(code).trim().toUpperCase() ||
    p.id.toUpperCase() === `PASS-${clean}` ||
    `INM-PASS-${p.code.toUpperCase()}` === String(code).trim().toUpperCase()
  ) || null;
}

function passStatus(pass) {
  if (!pass) return 'expired';
  if (pass.status === 'cancelled') return 'cancelled';
  if (pass.status === 'used') return 'used';
  const validUntilStr = pass.validUntil || `${pass.date}T23:59:59`;
  const validDate = new Date(validUntilStr);
  const now = new Date();
  if (Number.isNaN(validDate.getTime()) || now > validDate) return 'expired';
  return 'available';
}

function passStatusLabel(status) {
  switch (status) {
    case 'available': return 'Disponible';
    case 'used': return 'Utilizado';
    case 'cancelled': return 'Cancelado';
    case 'expired': return 'Vencido';
    default: return status;
  }
}

function passStatusPillClass(status) {
  switch (status) {
    case 'available': return 'status-pill is-available';
    case 'used': return 'status-pill is-used';
    case 'cancelled': return 'status-pill is-cancelled';
    case 'expired': return 'status-pill is-expired';
    default: return 'status-pill';
  }
}

function passPaymentStatusLabel(paymentStatus) {
  return paymentStatus === 'paid' ? 'Pagado' : 'Pendiente';
}

function passPaymentPillClass(paymentStatus) {
  return paymentStatus === 'paid' ? 'status-pill is-paid' : 'status-pill is-due';
}

function passTypeLabel(type) {
  return type === 'trial' ? 'Clase de prueba' : 'Clase particular';
}

function generatePassCode() {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  if ((state?.singlePasses || []).some((p) => p.code === code)) {
    return generatePassCode();
  }
  return code;
}

function passQrMarkup(pass) {
  return `<div class="pass-qr-frame"><strong>Validación por código</strong>
    <p class="pass-qr-caption">QR escaneable pendiente. Presenta el código corto al personal.</p></div>`;
}

// Estas operaciones todavía no tienen persistencia compartida en Supabase.
function allowPassAction(adminOnly = false) {
  TODAY = new Date();
  if (isSupabaseConnected) {
    showToast('Función disponible en la demo', 'Los pases todavía no se sincronizan. No se registró ninguna operación.');
    return false;
  }
  if (!(adminOnly ? activeRole === 'admin' : ['admin', 'teacher'].includes(activeRole))) {
    showToast('Acceso restringido', 'Tu rol no puede realizar esta operación.');
    return false;
  }
  return true;
}

function canUsePass(pass, pending = false) {
  if (!pass || passStatus(pass) !== 'available' || pass.date !== dayKey(new Date()) ||
      pass.paymentStatus !== (pending ? 'pending' : 'paid')) {
    showToast('Pase no disponible', 'Revisa la fecha, el pago y el estado actual del pase.');
    return false;
  }
  return true;
}

// El estado inicial se arma en cada llamada: construido una sola vez al cargar,
// una pestaña abierta desde el mes pasado reiniciaba la demo con fechas viejas.
function createDefaultState() {
  return {
    role: null,
    students: createBaseStudents(),
    payments: createBasePayments(),
    // La bitacora es la fuente de la lista diaria y de la consulta de cada alumno.
    attendanceLog: [
      { studentId: 'IM-0194', classId: 'latin-mie', at: dayKey(previousDateFor(3)) },
      { studentId: 'IM-0229', classId: 'latin-mie', at: dayKey(previousDateFor(3)) },
      { studentId: 'IM-0241', classId: 'kpop-teens-sab', at: dayKey(previousDateFor(6)) },
      { studentId: 'IM-0241', classId: 'interm12-mar', at: dayKey(previousDateFor(2)) },
      { studentId: 'IM-0218', classId: 'interm12-mar', at: dayKey(previousDateFor(2)) },
      { studentId: 'IM-0194', classId: 'interm12-mar', at: dayKey(previousDateFor(2)) },
      { studentId: 'IM-0275', classId: 'latino-teens-sab', at: dayKey(previousDateFor(6)) },
      { studentId: 'IM-0275', classId: 'latino-teens-sab', at: dayKey(addDays(previousDateFor(6), -7)) }
    ],
    musicSuggestions: createBaseMusicSuggestions(),
    singlePasses: createBaseSinglePasses()
  };
}

// La version 2 guardaba fechas como texto. Conservamos sus registros al migrar;
// las marcas sin fecha no se trasladan a una sesion inventada.
function migratePayment(payment) {
  if (payment.period) return payment;
  const year = Number(String(payment.month).match(/\d{4}/)?.[0]);
  const month = Array.from({ length: 12 }, (_, index) => monthName(new Date(year, index, 1)))
    .findIndex((name) => String(payment.month).toLowerCase().startsWith(name));
  if (!year || month < 0) throw new Error('Período de pago inválido.');
  const periodDate = new Date(year, month, 1);
  const match = String(payment.date).match(/(\d{1,2})\s+([a-záéíóú]+)/i);
  let storedDate = null;
  if (match) {
    const dateMonth = Array.from({ length: 12 }, (_, index) => shortDate(new Date(year, index, 1)).split(' ').pop())
      .findIndex((name) => name === match[2].toLowerCase());
    if (dateMonth >= 0) {
      // Enero/diciembre: elegimos el año mas cercano al período aplicado.
      const dateYear = year + (dateMonth - month > 6 ? -1 : month - dateMonth > 6 ? 1 : 0);
      storedDate = dayKey(new Date(dateYear, dateMonth, Number(match[1])));
    }
  }
  return { ...payment, period: monthKey(periodDate), dueDate: payment.status === 'Pagado' ? null : storedDate, paidAt: payment.status === 'Pagado' ? storedDate : null };
}

// ---------------------------------------------------------------------------
// Validacion del estado guardado. Un registro ilegible se descarta solo: no
// tumba el arranque ni se lleva consigo los registros que si son validos.
// Lo descartado se cuenta y se le avisa al usuario al abrir.
// ---------------------------------------------------------------------------

const DAY_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
// «Débito automático» y «VisaLink» se agregaron el 26/11/2026 (prueba con Majo):
// VisaLink y las transferencias llegan en los listados del día 5 (Conciliar listados).
const PAYMENT_METHODS = ['Transferencia', 'Efectivo', 'Tarjeta', 'VisaLink', 'Débito automático'];
// La mensualidad vence el día 5 de cada mes (Mariano, 16/11/2026). Pasada esa fecha
// el pago pendiente sale «En mora». Lo usa «Abrir cobros del mes» (migración 012).
const PAYMENT_DUE_DAY = 5;
// Cobros que no son la mensualidad. El membership anual (Q125) por ahora no se cobra.
const EXTRA_PAYMENT_CONCEPTS = {
  inscripcion: { label: 'Inscripción', amount: () => SCHEDULE_FEES.registration }
};
// Inscripciones y otros cobros: no tocan el estado de la mensualidad, por eso van
// aparte de state.payments. Se recargan de Supabase en cada sesión de administración.
let extraPayments = [];
let recoveryReport = null;

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isValidDayKey(value) {
  if (typeof value !== 'string' || !DAY_KEY_PATTERN.test(value)) return false;
  // Rechaza 2026-02-30: la fecha reconstruida tiene que coincidir con el texto.
  return dayKey(parseDayKey(value)) === value;
}

function cleanText(value, max = 120) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function sanitizeStudent(raw) {
  if (!isPlainObject(raw)) return null;
  const id = cleanText(raw.id, 24);
  const name = cleanText(raw.name, 80);
  if (!/^IM-\d{3,6}$/.test(id) || !name) return null;
  const knownClassIds = classData.map((item) => item.id);
  // El plan se conserva tal como vino sin forzar DEFAULT_PLAN
  const plan = raw.plan !== undefined && raw.plan !== null ? cleanText(raw.plan, 80) : null;
  const validLifecycle = ['active', 'suspended', 'archived'];
  const rawLifecycle = raw.lifecycleStatus || (validLifecycle.includes(raw.status) ? raw.status : 'active');
  const lifecycleStatus = validLifecycle.includes(rawLifecycle) ? rawLifecycle : 'active';
  const paymentStatusValue = cleanText(raw.paymentStatus, 40) || (validLifecycle.includes(raw.status) ? undefined : cleanText(raw.status, 40)) || undefined;
  const suspensionReason = cleanText(raw.suspensionReason, 200) || '';
  const suspendedAt = raw.suspendedAt ? cleanText(raw.suspendedAt, 40) : null;
  const suspendedUntil = raw.suspendedUntil ? cleanText(raw.suspendedUntil, 20) : null;
  const archivedAt = raw.archivedAt ? cleanText(raw.archivedAt, 40) : null;
  return {
    id,
    profileId: cleanText(raw.profileId, 40) || undefined,
    cardId: cleanText(raw.cardId, 40) || undefined,
    userId: cleanText(raw.userId, 40) || undefined,
    name,
    initials: cleanText(raw.initials, 4) || initials(name),
    memberships: Array.isArray(raw.memberships) ? raw.memberships : [],
    plan,
    phone: cleanText(raw.phone, 24) || 'Sin registrar',
    paymentStatus: paymentStatusValue,
    status: lifecycleStatus,
    lifecycleStatus,
    suspensionReason,
    suspendedAt,
    suspendedUntil,
    archivedAt,
    level: cleanText(raw.level, 40) || 'Sin nivel',
    classIds: Array.isArray(raw.classIds) ? [...new Set(raw.classIds.filter((value) => knownClassIds.includes(value)))] : [],
    guardianId: cleanText(raw.guardianId, 40) || (guardians.some((item) => item.id === raw.guardianId) ? raw.guardianId : undefined),
    rawGuardianUuid: cleanText(raw.rawGuardianUuid, 40) || undefined,
    notes: cleanText(raw.notes, 280)
  };
}

function sanitizePayment(raw, studentIds) {
  if (!isPlainObject(raw)) return null;
  let payment;
  try {
    payment = migratePayment(raw);
  } catch {
    return null;
  }
  const studentId = cleanText(payment.studentId, 24);
  const amount = Number(payment.amount);
  if (!studentIds.has(studentId)) return null;
  if (!PERIOD_PATTERN.test(String(payment.period))) return null;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const isPaid = payment.status === 'Pagado';
  const paidAt = isValidDayKey(payment.paidAt) ? payment.paidAt : null;
  // Un pago liquidado sin fecha utilizable no puede quedar como pagado a ciegas.
  if (isPaid && !paidAt) return null;
  return {
    id: cleanText(payment.id, 40) || `P-${payment.period}-${studentId}`,
    membershipId: cleanText(payment.membershipId, 40) || undefined,
    remoteId: cleanText(payment.remoteId, 40) || undefined,
    studentId,
    studentUuid: cleanText(payment.studentUuid, 40) || undefined,
    student: cleanText(payment.student, 80) || studentId,
    month: cleanText(payment.month, 40) || monthLabel(parseDayKey(`${payment.period}-01`)),
    period: payment.period,
    amount,
    method: PAYMENT_METHODS.includes(payment.method) || (isPaid && payment.method === 'Varios')
      ? payment.method
      : (payment.method === 'POS' ? 'Tarjeta' : (payment.method === 'Depósito' ? 'Transferencia' : (isPaid ? 'Efectivo' : 'Pendiente'))),
    date: cleanText(payment.date, 60),
    paidAt: isPaid ? paidAt : null,
    dueDate: isPaid ? null : (isValidDayKey(payment.dueDate) ? payment.dueDate : null),
    status: isPaid ? 'Pagado' : 'Pendiente',
    reference: cleanText(payment.reference, 120),
    ...sanitizeAbonos(payment, isPaid, amount)
  };
}

// Abonos guardados de un mes: se descartan los ilegibles y lo abonado se recalcula
// de los que quedan, nunca se confía en el total guardado.
function sanitizeAbonos(payment, isPaid, amount) {
  if (!Array.isArray(payment.abonos)) return {};
  const abonos = payment.abonos.filter(isPlainObject).map((item) => ({
    id: cleanText(item.id, 60),
    amount: Number(item.amount),
    method: cleanText(item.method, 40) || 'Efectivo',
    paidAt: isValidDayKey(item.paidAt) ? item.paidAt : null,
    date: cleanText(item.date, 60),
    reference: cleanText(item.reference, 200),
    key: cleanText(item.key, 160) || undefined
  })).filter((item) => item.id && Number.isFinite(item.amount) && item.amount > 0 && item.paidAt);
  const paidAmount = roundMoney(abonos.reduce((sum, item) => sum + item.amount, 0));
  return { abonos, paidAmount };
}

function sanitizeAttendance(raw, studentIds) {
  if (!isPlainObject(raw)) return null;
  const studentId = cleanText(raw.studentId, 24);
  const classId = cleanText(raw.classId, 40);
  const at = cleanText(raw.at, 10);
  if (!studentIds.has(studentId)) return null;
  const item = classData.find((entry) => entry.id === classId);
  if (!item || !isValidDayKey(at)) return null;
  const date = parseDayKey(at);
  // Ni sesiones futuras ni sesiones en un dia en que esa clase no se dicta.
  if (daysBetween(date) > 0 || date.getDay() !== item.weekday) return null;
  return { studentId, classId, at };
}

function sanitizeMusicSuggestion(raw) {
  if (!isPlainObject(raw)) return null;
  const id = cleanText(raw.id, 24);
  const song = cleanText(raw.song, 80);
  const artist = cleanText(raw.artist, 80);
  const classId = cleanText(raw.classId, 40);
  if (!id || (!song && !artist) || !classId) return null;

  const mood = findMusicMood(raw.moodId);
  return {
    id,
    studentId: cleanText(raw.studentId, 24) || DEMO_STUDENT_ID,
    studentName: cleanText(raw.studentName, 60) || 'Alumno',
    classId,
    className: cleanText(raw.className, 60) || findClass(classId)?.name || 'Clase',
    teacherName: cleanText(raw.teacherName, 60) || findClass(classId)?.teacher || TEACHER_NAME,
    song,
    artist,
    moodId: mood.id,
    moodEmoji: mood.emoji,
    moodLabel: mood.label,
    note: cleanText(raw.note, 160),
    status: raw.status === 'accepted' ? 'accepted' : 'pending',
    liked: Boolean(raw.liked),
    createdAt: isValidDayKey(raw.createdAt) ? raw.createdAt : dayKey(TODAY)
  };
}

function sanitizeState(saved, isConnected = isSupabaseConnected) {
  const dropped = { students: 0, payments: 0, attendance: 0 };

  const rawStudents = Array.isArray(saved.students) ? saved.students : [];
  const students = [];
  const seenStudents = new Set();
  rawStudents.forEach((raw) => {
    const student = sanitizeStudent(raw);
    if (!student || seenStudents.has(student.id)) {
      dropped.students += 1;
      return;
    }
    seenStudents.add(student.id);
    students.push(student);
  });
  // Sin alumnos la app no tiene nada que mostrar en demo: se vuelve al padrón base.
  // En modo conectado, una respuesta remota vacía se respeta como tal sin inventar alumnos demo.
  const usableStudents = isConnected ? students : (students.length ? students : createBaseStudents());
  if (!isConnected && !students.length && rawStudents.length) dropped.students = rawStudents.length;
  const studentIds = new Set(usableStudents.map((item) => item.id));

  const rawPayments = Array.isArray(saved.payments) ? saved.payments : [];
  const payments = [];
  const seenPeriods = new Set();
  rawPayments.forEach((raw) => {
    const payment = sanitizePayment(raw, studentIds);
    const fingerprint = payment && `${payment.studentId}|${payment.period}`;
    if (!payment || seenPeriods.has(fingerprint)) {
      dropped.payments += 1;
      return;
    }
    seenPeriods.add(fingerprint);
    payments.push(payment);
  });

  const rawLog = Array.isArray(saved.attendanceLog) ? saved.attendanceLog : [];
  const attendanceLog = [];
  const seenSessions = new Set();
  rawLog.forEach((raw) => {
    const entry = sanitizeAttendance(raw, studentIds);
    const fingerprint = entry && `${entry.studentId}|${entry.classId}|${entry.at}`;
    if (!entry || seenSessions.has(fingerprint)) {
      dropped.attendance += 1;
      return;
    }
    seenSessions.add(fingerprint);
    attendanceLog.push(entry);
  });

  // Dos registros con el mismo id hacian que el comprobante abriera el pago
  // equivocado y que una liquidacion reescribiera los dos a la vez.
  const usedIds = new Set();
  payments.forEach((payment) => {
    if (!usedIds.has(payment.id)) {
      usedIds.add(payment.id);
      return;
    }
    let suffix = 2;
    while (usedIds.has(`${payment.id}-${suffix}`)) suffix += 1;
    payment.id = `${payment.id}-${suffix}`;
    usedIds.add(payment.id);
  });

  const rawSuggestions = Array.isArray(saved.musicSuggestions) ? saved.musicSuggestions : [];
  const musicSuggestions = [];
  const seenSugIds = new Set();
  rawSuggestions.forEach((raw) => {
    const sug = sanitizeMusicSuggestion(raw);
    if (!sug || seenSugIds.has(sug.id)) return;
    seenSugIds.add(sug.id);
    musicSuggestions.push(sug);
  });
  const usableMusicSuggestions = isConnected ? musicSuggestions : (musicSuggestions.length ? musicSuggestions : createBaseMusicSuggestions());

  const rawPasses = Array.isArray(saved.singlePasses) ? saved.singlePasses : [];
  const singlePasses = [];
  const seenPassIds = new Set();
  rawPasses.forEach((raw) => {
    const pass = sanitizeSinglePass(raw);
    if (!pass || seenPassIds.has(pass.id)) return;
    seenPassIds.add(pass.id);
    singlePasses.push(pass);
  });
  const usableSinglePasses = isConnected || Array.isArray(saved.singlePasses) ? singlePasses : createBaseSinglePasses();

  const total = dropped.students + dropped.payments + dropped.attendance;
  if (total) recoveryReport = { total, ...dropped };

  return {
    // Un rol desconocido no rompe el arranque: se cae a la pantalla de acceso.
    role: Object.keys(roleConfig).includes(saved.role) ? saved.role : null,
    students: usableStudents,
    payments,
    attendanceLog,
    musicSuggestions: usableMusicSuggestions,
    singlePasses: usableSinglePasses
  };
}

function loadState() {
  const key = getStorageKey();
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {
    // Almacenamiento bloqueado o JSON corrupto: arrancamos con estado limpio.
    return isSupabaseConnected ? createEmptyConnectedState() : createDefaultState();
  }
  if (!isPlainObject(saved) || ![2, STATE_VERSION].includes(saved.version)) {
    return isSupabaseConnected ? createEmptyConnectedState() : createDefaultState();
  }
  try {
    return sanitizeState(saved, isSupabaseConnected);
  } catch {
    recoveryReport = { total: 0, students: 0, payments: 0, attendance: 0, fatal: true };
    return isSupabaseConnected ? createEmptyConnectedState() : createDefaultState();
  }
}

let state = loadState();
let activeRole = state.role || 'student';
let activeRoute = 'inicio';
// Sin ?demo la entrada es el login y el rol sale del perfil en Supabase.
// Con ?demo se mantiene el selector de roles con datos ficticios.
const DEMO_MODE = document.documentElement.dataset.mode === 'demo';
// La asistencia del lado del alumno (su conteo del mes, el carné QR y las alertas de
// inasistencia del inicio de administración) sigue solo en la demo.
const ATTENDANCE_ENABLED = DEMO_MODE;
// Pasar lista sí funciona con datos reales: el maestro (y administración) guardan la
// lista de cada clase en Supabase. La migración 013 suma a la lista a quien su plan
// cubre la clase aunque no la haya elegido; sin 013 la lista son solo los inscritos.
const CLASS_LIST_ENABLED = true;
// Los pases individuales viven solo en el navegador (localStorage): en la app real no se
// comparten entre equipos, así que solo la demo los muestra.
const PASSES_ENABLED = DEMO_MODE;
// La Rockola: en la demo con canciones ficticias; con datos reales se enciende cuando
// la base tiene la tabla song_requests (migración 013, ver loadRemoteData).
let MUSIC_ENABLED = DEMO_MODE;
// Comentarios (migración 018). En la demo se ven; con datos reales, loadRemoteData lo
// enciende solo si la base ya tiene la tabla (igual que MUSIC_ENABLED con la Rockola).
let FEEDBACK_ENABLED = DEMO_MODE;
let myFeedback = [];
let feedbackCounts = null;
// Quién ya entró a la app (RPC access_overview, migración 021). null = la base aún no la tiene.
let accessOverview = null;
let feedbackClientId = '';
let feedbackFilter = { status: 'nuevo', topic: null };
let feedbackInbox = null;
let feedbackLimit = 50;
let feedbackInboxAt = 0;
let feedbackInboxKey = '';
const FEEDBACK_TOPICS = [
  ['clases', 'Las clases'],
  ['maestros', 'Un maestro o maestra'],
  ['videos', 'Los videos para practicar'],
  ['app', 'La app'],
  ['academia', 'La academia (horarios, salón, atención)'],
  ['otro', 'Otra cosa']
];
// Encuesta de alumnos (migración 020). La base decide si está abierta y si ya se contestó.
// Los ids y las opciones se repiten en la tabla `surveys`: si cambia uno, cambia el otro.
// `sub`: va pegada a la pregunta anterior, sin número propio.
let surveyOpen = DEMO_MODE;
let surveyDraft = {};
const SURVEY_LATER_DAYS = 3;
const SURVEY = {
  id: 'plan-2027',
  title: 'Ayúdanos a planear tu 2027',
  questions: [
    { id: 'baile', type: 'choice', max: 3, label: '¿Qué te gustaría bailar más?', help: 'Elige hasta 3.', options: [
      ['salsa', 'Salsa'], ['bachata', 'Bachata'], ['bachata_sensual', 'Bachata sensual'], ['salsa_cubana', 'Salsa cubana'],
      ['pachanga', 'Pachanga'], ['merengue', 'Merengue'], ['lady_style', 'Lady style'], ['urbano', 'Urbano'], ['kpop', 'K-pop'], ['otro', 'Otro']] },
    { id: 'baile_otro', type: 'text', max: 80, label: '¿Cuál otro ritmo?', showIf: ['baile', 'otro'], sub: true },
    { id: 'dias', type: 'choice', max: 7, label: '¿Qué días te quedan mejor?', help: 'Elige todos los que quieras.', options: [
      ['lunes', 'Lunes'], ['martes', 'Martes'], ['miercoles', 'Miércoles'], ['jueves', 'Jueves'], ['viernes', 'Viernes'], ['sabado', 'Sábado'], ['domingo', 'Domingo']] },
    { id: 'horario', type: 'choice', max: 5, label: '¿Y a qué hora?', sub: true, options: [
      ['manana', 'Mañana'], ['mediodia', 'Mediodía'], ['tarde', 'Tarde (2 a 6 pm)'], ['noche', 'Noche (6 a 8 pm)'], ['noche_tarde', 'Más noche (8 a 10 pm)']] },
    { id: 'ritmo', type: 'choice', max: 1, label: '¿Cómo sientes el ritmo de tus clases?', options: [
      ['lento', 'Muy lento'], ['bien', 'Va bien'], ['rapido', 'Muy rápido']] },
    { id: 'actividades', type: 'choice', max: 5, label: '¿Qué actividades te interesan?', help: 'Elige todas las que quieras.', options: [
      ['talleres', 'Talleres'], ['sociales', 'Sociales'], ['presentaciones', 'Presentaciones'], ['privadas', 'Clases privadas'], ['salidas', 'Salidas a bailar']] },
    { id: 'app', type: 'choice', max: 7, label: '¿Qué mejorarías de la app?', help: 'Elige todo lo que quieras.', options: [
      ['videos', 'Videos'], ['horarios', 'Horarios'], ['pagos', 'Pagos'], ['musica', 'Música'], ['avisos', 'Avisos'], ['otra', 'Otra cosa'], ['nada', 'Está bien así']] },
    { id: 'recomienda', type: 'scale', max: 10, label: '¿Qué tan probable es que nos recomiendes?', help: '0 es nada probable; 10, seguro que sí.' },
    { id: 'cambio', type: 'text', max: 500, long: true, label: 'Si pudieras cambiar una sola cosa de In Motion, ¿cuál sería?' }
  ]
};
const FEEDBACK_STATUS_LABELS = { nuevo: 'Nuevo', leido: 'Leído', resuelto: 'Resuelto' };

// Lo que todavía no funciona va en una sola línea al pie del inicio del alumno,
// en vez de tres tarjetas o botones desactivados repartidos por la pantalla.
function comingSoonStrip() {
  const items = ['pagar tu mensualidad'];
  if (!ATTENDANCE_ENABLED) items.unshift('ver tu asistencia del mes');
  const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}` : items[0];
  return `<p class="coming-soon-strip"><span class="tag">Pronto</span> Muy pronto podrás ${escapeHtml(list)} desde la app.</p>`;
}

function comingSoonCard(title, detail) {
  return `<article class="surface-card coming-soon-card"><p class="eyebrow">${escapeHtml(title)}</p><h2>Próximamente</h2><p class="payment-meta">${escapeHtml(detail)}</p></article>`;
}

function passesComingSoon() {
  return `
    <header class="page-heading"><div><p class="eyebrow">Pases individuales</p><h1>Próximamente.</h1><p>Muy pronto podrás emitir y validar pases de prueba y clases particulares desde la app.</p></div></header>
    ${comingSoonCard('Pases', 'Mientras tanto, los pases se manejan como siempre en recepción.')}
  `;
}

function attendanceComingSoon() {
  return `
    <header class="page-heading"><div><p class="eyebrow">Asistencia</p><h1>Próximamente.</h1><p>Muy pronto podrás registrar la asistencia de cada clase desde la app.</p></div></header>
    ${comingSoonCard('Asistencia', 'Mientras tanto, la asistencia se lleva como siempre en la academia.')}
  `;
}
const ACCESS_FOCUS_SELECTOR = DEMO_MODE ? '[data-enter-role="student"]' : '#accessLoginForm input[name="login"]';
let activeClassId = classData[0].id;
let lastFocusedElement = null;
let activeChildId = null;
let selectedFrequency = 2;
let selectedScheduleClassIds = new Set(['level1-mon', 'level1-wed']);

const MOBILE_QUERY = window.matchMedia('(max-width: 780px)');
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const elements = {
  access: document.querySelector('#accessView'),
  app: document.querySelector('#appShell'),
  sidebar: document.querySelector('.sidebar'),
  modal: document.querySelector('#modalLayer .modal'),
  sideNav: document.querySelector('#sideNav'),
  bottomNav: document.querySelector('#bottomNav'),
  content: document.querySelector('#mainContent'),
  roleSwitcher: document.querySelector('#roleSwitcher'),
  kicker: document.querySelector('#topbarKicker'),
  date: document.querySelector('#topbarDate'),
  initials: document.querySelector('#profileInitials'),
  menuButton: document.querySelector('#menuButton'),
  sidebarClose: document.querySelector('#sidebarClose'),
  modalLayer: document.querySelector('#modalLayer'),
  modalTitle: document.querySelector('#modalTitle'),
  modalEyebrow: document.querySelector('#modalEyebrow'),
  modalBody: document.querySelector('#modalBody'),
  toastRegion: document.querySelector('#toastRegion'),
  demoBadge: document.querySelector('.demo-badge')
};

function persistState(nextState = state) {
  try {
    const key = getStorageKey();
    localStorage.setItem(key, JSON.stringify({ ...nextState, version: STATE_VERSION }));
  } catch {
    throw new Error('No se pudo guardar en este navegador. Revisa el almacenamiento e intenta de nuevo.');
  }
  state = nextState;
}

// Los flujos que solo cambian preferencias persisten primero. Si el navegador no
// puede guardar, el cambio se aplica en memoria y se avisa: nunca se anuncia exito.
function persistOrWarn(nextState) {
  try {
    persistState(nextState);
    return true;
  } catch (error) {
    state = nextState;
    showToast('No se pudo guardar', error.message);
    return false;
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.home}</svg>`;
}

/** Builds a password input field with an accessible visibility toggle button. */
function passwordFieldMarkup({ id, name, label, autocomplete = 'current-password', minlength = 0, required = false, placeholder = '' }) {
  const safeId = escapeHtml(id);
  const attrs = [
    'class="input"',
    `id="${safeId}"`,
    'type="password"',
    `name="${escapeHtml(name)}"`,
    required ? 'required' : '',
    minlength ? `minlength="${Number(minlength)}"` : '',
    autocomplete ? `autocomplete="${escapeHtml(autocomplete)}"` : '',
    placeholder ? `placeholder="${escapeHtml(placeholder)}"` : ''
  ].filter(Boolean).join(' ');
  return `
    <div class="field">
      <label for="${safeId}">${escapeHtml(label)}</label>
      <div class="password-field">
        <input ${attrs} />
        <button type="button" class="password-toggle" aria-pressed="false" aria-label="Mostrar contraseña" aria-controls="${safeId}">
          <svg class="icon-eye" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.8" /></svg>
          <svg class="icon-eye-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18" /><path d="M10 10a2.83 2.83 0 0 0 4 4" /><path d="M9.9 6.2A10.2 10.2 0 0 1 12 6c6 0 9.5 6 9.5 6a16.8 16.8 0 0 1-3.6 4.4" /><path d="M6.6 7.4C4.1 9.1 2.5 12 2.5 12s3.5 6 9.5 6c1.6 0 3-.4 4.3-1" /></svg>
        </button>
      </div>
    </div>
  `;
}

/** Resets all revealed password fields inside root back to masked state. */
function resetPasswordToggles(root = document) {
  root.querySelectorAll('.password-field').forEach((wrap) => {
    const input = wrap.querySelector('input');
    const toggle = wrap.querySelector('.password-toggle');
    if (input) input.type = 'password';
    if (toggle) toggle.setAttribute('aria-pressed', 'false');
  });
}

document.addEventListener('click', (event) => {
  const toggle = event.target.closest?.('.password-toggle');
  if (!toggle) return;
  const input = toggle.closest('.password-field')?.querySelector('input');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
});

document.addEventListener('reset', (event) => {
  if (event.target instanceof HTMLFormElement) {
    resetPasswordToggles(event.target);
  }
});

function routeFeatureEnabled(options = {}) {
  if (options.feature === 'attendance') return ATTENDANCE_ENABLED;
  if (options.feature === 'classList') return CLASS_LIST_ENABLED;
  if (options.feature === 'passes') return PASSES_ENABLED;
  return true;
}

// El catalogo de videos vive fuera de la app (raiz del sitio), pero es de lo que
// mas se usa: va como pestaña mas en la navegacion. En la barra inferior solo
// entra si quedan 5 pestañas o menos.
// Las secciones que todavía son «Próximamente» quedan en el menú lateral, marcadas
// «Pronto», y no ocupan lugar en la barra inferior.
function navMarkup(config, { mobile = false } = {}) {
  const routes = mobile
    ? config.routes.filter(([, , , options = {}]) => routeFeatureEnabled(options) && !(options.sidebarOnly === true || (options.sidebarOnly === 'demo' && DEMO_MODE)))
    : config.routes;
  // La lista de una clase (ruta oculta «lista») se ve dentro de Asistencia.
  const current = activeRoute === 'lista' ? 'asistencia' : activeRoute === 'conciliar' ? 'pagos' : activeRoute;
  const items = routes.map(([route, label, iconName, options = {}], index) => `
    <a class="nav-item ${current === route ? 'is-active' : ''}" href="#/${escapeHtml(route)}" ${current === route ? 'aria-current="page"' : ''} data-route="${escapeHtml(route)}">
      <span class="nav-icon">${icon(iconName)}</span>
      <span>${escapeHtml(mobile && options.shortLabel ? options.shortLabel : label)}${!mobile && !routeFeatureEnabled(options) ? ' <small class="nav-soon">Pronto</small>' : ''}</span>
      <span class="nav-index">${String(index + 1).padStart(2, '0')}</span>
    </a>
  `);
  if (!mobile || routes.length < 5) {
    items.push(`
    <a class="nav-item nav-item--videos" href="../index.html">
      <span class="nav-icon">${icon('play')}</span>
      <span>Videos</span>
      <span class="nav-index" aria-hidden="true">↗</span>
    </a>
  `);
  }
  return items.join('');
}

// Pantallas que no van en el menú pero tienen ruta propia (la lista de una clase,
// que administración abre desde Asistencia, y Conciliar listados, desde Pagos).
const HIDDEN_ROUTES = { admin: ['lista', 'conciliar'] };

function updateShell() {
  const config = roleConfig[activeRole];
  if (!config.routes.some(([route]) => route === activeRoute) && !(HIDDEN_ROUTES[activeRole] || []).includes(activeRoute)) activeRoute = 'inicio';
  elements.sideNav.innerHTML = navMarkup(config);
  elements.bottomNav.innerHTML = navMarkup(config, { mobile: true });
  elements.roleSwitcher.value = activeRole;
  if (isSupabaseConnected) {
    elements.roleSwitcher.disabled = true;
    elements.roleSwitcher.setAttribute('aria-disabled', 'true');
    elements.roleSwitcher.title = 'Sesión autenticada en Supabase (rol asignado por perfil)';
  } else {
    elements.roleSwitcher.disabled = false;
    elements.roleSwitcher.removeAttribute('aria-disabled');
    elements.roleSwitcher.title = 'Cambiar rol en modo demostración';
  }
  elements.kicker.textContent = studentPreviewId ? 'Vista de alumno' : config.label;
  const previewLink = document.querySelector('#studentPreviewLink');
  if (previewLink) {
    previewLink.hidden = !(isSupabaseConnected && (activeRole === 'admin' || studentPreviewId));
    previewLink.innerHTML = studentPreviewId ? 'Volver a administración <span>↩</span>' : 'Ver como alumno <span>◐</span>';
  }
  const userInitials = studentPreviewId
    ? (initials(currentStudent()?.name || '') || config.initials)
    : (isSupabaseConnected && authenticatedProfile)
    ? (initials(`${authenticatedProfile.first_name || ''} ${authenticatedProfile.last_name || ''}`) || config.initials)
    : config.initials;
  elements.initials.textContent = userInitials;
  elements.date.textContent = longDate(TODAY);
  if (elements.demoBadge) {
    elements.demoBadge.style.cursor = 'pointer';
    if (isSupabaseConnected) {
      elements.demoBadge.innerHTML = `<i class="is-connected" aria-hidden="true"></i> Supabase conectado (${roleConfig[activeRole]?.label || activeRole})`;
    } else if (supabaseSyncError) {
      elements.demoBadge.innerHTML = '<i class="is-offline" aria-hidden="true"></i> Demo local (offline)';
    } else {
      elements.demoBadge.innerHTML = '<i aria-hidden="true"></i> Modo demostración';
    }
  }
}

function openStudentPreviewPicker() {
  const students = state.students
    .filter((s) => studentLifecycleStatus(s) !== 'archived')
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (!students.length) return showToast('Sin alumnos', 'Todavía no hay alumnos cargados para ver su portal.');
  openModal({
    title: 'Ver como alumno',
    eyebrow: 'Administración',
    body: `
      <form id="studentPreviewForm" class="modal-form">
        <p class="modal-note">Elige un alumno y verás su portal tal como él lo ve: sus clases, su plan y su carné. Es solo para mirar; nada de lo que toques se guarda.</p>
        <label class="field">
          <span>Alumno</span>
          <select class="input" name="student" data-student-search>${students.map((s) => `<option value="${escapeHtml(s.id)}" data-search="${studentSearchText(s)}">${escapeHtml(s.name)}</option>`).join('')}</select>
        </label>
        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit">Ver su portal</button>
        </div>
      </form>
    `
  });
  document.querySelector('#studentPreviewForm')?.addEventListener('submit', (event) => {
    event.preventDefault();
    startStudentPreview(event.currentTarget.student.value);
  });
}

function startStudentPreview(studentId) {
  if (activeRole !== 'admin' || !studentById(studentId)) return;
  track('student_preview_started');
  setAnalyticsPaused(true);
  studentPreviewId = studentId;
  setReadOnlyPreview(true);
  closeModal();
  activeRole = 'student';
  activeRoute = 'inicio';
  history.replaceState(null, '', '#/inicio');
  renderAndFocus();
}

function endStudentPreview(route = 'alumnos') {
  if (!studentPreviewId) return;
  studentPreviewId = null;
  setReadOnlyPreview(false);
  setAnalyticsPaused(false);
  activeRole = 'admin';
  activeRoute = route;
  history.replaceState(null, '', `#/${route}`);
  renderAndFocus();
}

function enterDemo(role, route = 'inicio') {
  if (!roleConfig[role]) return;
  activeRole = role;
  activeRoute = route;
  persistOrWarn({ ...state, role });
  elements.access.classList.add('is-hidden');
  elements.app.classList.remove('is-hidden');
  history.replaceState(null, '', `#/${route}`);
  renderAndFocus();
  showPromoIfDue();
}

// Anuncio emergente al entrar a la app: sale una vez al día por dispositivo y deja de
// salir solo después de `until`. Para un anuncio nuevo, cambia id, imagen, texto alternativo
// (en index.html), fecha, enlace de reserva y texto del botón de cerrar; con `PROMO = null` no sale nada.
const PROMO = {
  id: 'felices-fiestas-2026',
  image: './assets/anuncios/felices-fiestas-2026.jpg',
  until: new Date('2027-01-01T23:59:59-06:00'), // hasta el 1 de enero inclusive, hora de Guatemala
  reserveUrl: null, // enlace de «Reservar mi cupo» (WhatsApp); null = saludo sin reserva, solo se cierra
  closeLabel: 'Entrar a la app'
};
let promoCheckedThisLoad = false;

function showPromoIfDue() {
  if (promoCheckedThisLoad || !PROMO || studentPreviewId) return;
  promoCheckedThisLoad = true;
  if (new Date() > PROMO.until) return;
  const seenKey = `inmotion_promo_seen_${PROMO.id}`;
  const today = dayKey(new Date());
  try {
    if (localStorage.getItem(seenKey) === today) return;
    localStorage.setItem(seenKey, today);
  } catch {}
  const layer = document.querySelector('#promoLayer');
  if (!layer) return;
  layer.querySelector('#promoImage').src = PROMO.image;
  const reserve = layer.querySelector('#promoReserve');
  reserve.classList.toggle('is-hidden', !PROMO.reserveUrl);
  if (PROMO.reserveUrl) reserve.href = PROMO.reserveUrl;
  else reserve.removeAttribute('href');
  layer.querySelector('#promoDismiss').textContent = PROMO.closeLabel || 'Ahora no';
  const previousFocus = document.activeElement;
  const close = (action = 'cerrar') => {
    track('promo_click', { promo_id: PROMO.id, action });
    layer.classList.add('is-hidden');
    layer.setAttribute('aria-hidden', 'true');
    document.removeEventListener('keydown', onKey, true);
    const target = previousFocus && previousFocus !== document.body && document.contains(previousFocus) ? previousFocus : elements.content;
    target?.focus({ preventScroll: true });
  };
  const onKey = (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); close('cerrar'); }
    if (event.key === 'Tab') {
      const items = [...layer.querySelectorAll('a[href], button:not([tabindex="-1"])')];
      const index = items.indexOf(document.activeElement);
      const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : (index + 1) % items.length;
      event.preventDefault();
      items[next].focus();
    }
  };
  layer.querySelectorAll('[data-close-promo]').forEach((button) => { button.onclick = () => close('cerrar'); });
  reserve.onclick = () => close('reservar');
  document.addEventListener('keydown', onKey, true);
  track('promo_shown', { promo_id: PROMO.id });
  layer.classList.remove('is-hidden');
  layer.setAttribute('aria-hidden', 'false');
  layer.querySelector('.promo-close').focus({ preventScroll: true });
}

function leaveDemo() {
  persistOrWarn({ ...state, role: null });
  elements.app.classList.add('is-hidden');
  elements.access.classList.remove('is-hidden');
  setMenuOpen(false);
  history.replaceState(null, '', window.location.pathname + window.location.search);
  document.querySelector(ACCESS_FOCUS_SELECTOR)?.focus();
}

// El menu lateral queda fuera de pantalla en movil: mientras este cerrado no debe
// recibir foco ni anunciarse, o el tabulador se va a enlaces invisibles.
function syncMenuState() {
  const open = elements.app.classList.contains('menu-open');
  elements.menuButton.setAttribute('aria-expanded', String(open));
  elements.menuButton.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
  if (!elements.sidebar) return;
  const collapsed = MOBILE_QUERY.matches && !open;
  elements.sidebar.inert = collapsed;
  if (collapsed) elements.sidebar.setAttribute('aria-hidden', 'true');
  else elements.sidebar.removeAttribute('aria-hidden');
}

function setMenuOpen(open, { moveFocus = false } = {}) {
  elements.app.classList.toggle('menu-open', open);
  syncMenuState();
  if (open && moveFocus) elements.sidebar?.querySelector(FOCUSABLE_SELECTOR)?.focus();
}

function renderApp({ keepScroll = false } = {}) {
  TODAY = new Date();
  updateShell();
  if (isSupabaseConnected && !DEMO_MODE) trackScreen(activeRole, activeRoute);
  const key = `${activeRole}:${activeRoute}`;
  const renderer = renderers[key] || renderers[`${activeRole}:inicio`];
  const errorBanner = (isSupabaseConnected && supabaseSyncError) ? `
    <div class="sync-notice" role="status">
      <p><strong>${supabaseSyncStale ? 'Estás viendo lo último que se guardó' : 'No se pudieron cargar tus datos'}</strong> Revisa tu conexión e intenta de nuevo.</p>
      <button class="button button--light button--small" type="button" id="retrySupabaseSync">Reintentar</button>
    </div>
  ` : '';
  const previewStudent = studentPreviewId ? currentStudent() : null;
  const previewBanner = previewStudent ? `
    <div class="preview-banner" role="status">
      <span>Estás viendo la app como la ve <strong>${escapeHtml(previewStudent.name)}</strong>. Puedes recorrerla; nada de lo que toques aquí se guarda.</span>
      <button class="button button--light button--small" type="button" data-end-preview>Volver a administración</button>
    </div>
  ` : '';
  elements.content.innerHTML = `<div class="${keepScroll ? '' : 'page-enter'}">${previewBanner}${errorBanner}${renderer()}</div>`;
  document.querySelector('#retrySupabaseSync')?.addEventListener('click', async () => {
    const btn = document.querySelector('#retrySupabaseSync');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Reintentando...';
    }
    await syncWithSupabase();
  });
  if (keepScroll) return;
  setMenuOpen(false);
  window.scrollTo({ top: 0, behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth' });
}

// Cerrar un dialogo devuelve el foco al boton que lo abrio, pero el render
// posterior reemplaza ese boton y el foco cae al body. Estos flujos dejan el
// foco en el contenido principal, que es donde sigue la lectura.
function renderAndFocus() {
  renderApp();
  elements.content.focus({ preventScroll: true });
}

function routeTo(route) {
  // En movil el menu tapa el contenido: al elegir una seccion se cierra solo.
  if (elements.app.classList.contains('menu-open')) setMenuOpen(false);
  activeRoute = route;
  history.pushState(null, '', `#/${route}`);
  renderApp();
  elements.content.focus({ preventScroll: true });
}

// highlight: pinta los días con clase. Solo con las clases de una persona; con el horario
// completo casi todos los días tienen y no diría nada.
function weekStrip(classes = classData, { highlight = false } = {}) {
  const monday = addDays(TODAY, -((startOfDay(TODAY).getDay() + 6) % 7));
  const perWeekday = classes.reduce((acc, item) => {
    acc[item.weekday] = (acc[item.weekday] || 0) + 1;
    return acc;
  }, {});
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  return `<div class="week-strip">${days.map((date) => {
    const total = perWeekday[date.getDay()] || 0;
    const note = total ? `${total} clase${total === 1 ? '' : 's'}` : '';
    const isToday = daysBetween(date) === 0;
    const dateKeyStr = dayKey(date);
    return `<button class="day-pill is-clickable ${isToday ? 'is-today' : ''} ${highlight && total ? 'has-class' : ''}" type="button" data-calendar-jump="${escapeHtml(dateKeyStr)}" aria-label="Ver clases del ${escapeHtml(longDate(date))}: ${total ? `${total} clase${total === 1 ? '' : 's'}` : 'sin clases'}">
      <span>${escapeHtml(WEEKDAY_SHORT[date.getDay()])}</span><strong>${escapeHtml(date.getDate())}</strong><small>${escapeHtml(note)}</small>
    </button>`;
  }).join('')}</div>`;
}

function classCards(classes = scheduledClasses().slice(0, 3), empty = null) {
  if (!classes.length) {
    return `<div class="empty-state"><strong>${escapeHtml(empty?.title || 'Sin clases')}</strong>${escapeHtml(empty?.detail || 'No hay clases programadas en esta demostración.')}</div>`;
  }
  return `<div class="cards-grid">${classes.map((item, index) => {
    const contextDateKey = item.date ? dayKey(item.date) : '';
    const dateLabelStr = item.fullDateLabel || (item.date ? longDate(item.date) : item.dateLabel);
    return `
    <article class="class-card ${index === 0 ? 'is-featured' : ''}">
      <span class="class-card-index">0${index + 1}</span>
      <div class="class-card-top">
        <span class="tag ${index === 0 ? 'tag--dark' : ''}">${escapeHtml(item.day)} · ${escapeHtml(item.time)}</span>
        ${index === 0 ? '<span class="status-dot">Próxima</span>' : ''}
      </div>
      <h3>${escapeHtml(item.name)}</h3>
      <p class="class-card-date">${escapeHtml(dateLabelStr)}</p>
      <p>${escapeHtml(item.teacher)} · ${escapeHtml(item.room)}</p>
      <div class="class-card-foot">
        <span>${escapeHtml(item.level)}</span>
        <div class="class-card-actions">
          <button class="button button--small button--light" type="button" data-class-detail="${escapeHtml(item.id)}" data-context-date="${escapeHtml(contextDateKey)}" aria-label="Ver detalles de ${escapeHtml(item.name)}">Ver detalles</button>
          ${canRequestSongFor(item.id) ? `<button class="button button--small button--light" type="button" data-open-music-modal="${escapeHtml(item.id)}" aria-label="Sugerir una canción para ${escapeHtml(item.name)}">Canción 🎶</button>` : ''}
        </div>
      </div>
    </article>
  `;
  }).join('')}</div>`;
}

function scheduleList(classes = scheduledClasses()) {
  if (!classes.length) return `<div class="schedule-empty"><span class="eyebrow">Un espacio para practicar</span><h2>No hay clases con este filtro.</h2><p>Prueba otro nivel o consulta la agenda completa.</p><button class="button button--light" type="button" data-class-filter="all">Ver todas las clases</button></div>`;
  return `<div class="schedule-list">${classes.map((item) => `
    <div class="schedule-row">
      <div class="schedule-time">${escapeHtml(item.time)}<small>${escapeHtml(item.day)} · ${escapeHtml(item.dateLabel)}</small></div>
      <div class="schedule-name"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.level)} · ${escapeHtml(item.room)}</small></div>
      <div class="schedule-teacher">${escapeHtml(item.teacher)}<small>Maestro</small></div>
      ${capacityTag(item)}
      <button class="button button--light button--small" type="button" data-class-detail="${escapeHtml(item.id)}" aria-label="Ver clase ${escapeHtml(item.name)}, ${escapeHtml(item.day)} ${escapeHtml(item.time)}">Ver clase</button>
    </div>
  `).join('')}</div>`;
}

let currentSelectedMoodId = 'sed';
let musicTeacherFilter = 'all';

function nextMusicSuggestionId() {
  const nums = (state?.musicSuggestions || [])
    .map((s) => Number(String(s.id).replace(/\D/g, '')))
    .filter(Number.isFinite);
  const nextNum = nums.length ? Math.max(...nums) + 1 : 1;
  return `sug-${nextNum}`;
}

// Clases para las que el alumno puede pedir canción, con la regla de student_can_attend
// en la base: las que eligió, más las de su plan si el plan no tiene límite de clases o si
// todavía no eligió ninguna. Con datos reales solo las que tienen maestro (si no, nadie
// vería la canción).
function songClassesForStudent(studentId) {
  // Misma regla que student_can_attend: carné activo, y el plan de la última membresía no
  // cancelada (activePlan); quien solo tiene membresías canceladas no tiene clases por plan.
  const student = studentById(studentId);
  if (!student || ['suspended', 'archived'].includes(student.lifecycleStatus)) return [];
  const own = classesForStudent(studentId);
  const planName = 'activePlan' in student ? student.activePlan : student.plan;
  const rule = PLAN_CLASS_RULES[(planName && planByName(planName))?.id];
  const byPlan = rule && (rule.maxGroups === null || !own.length) ? scheduledClasses().filter((item) => rule.covers(item)) : [];
  const ids = new Set([...own, ...byPlan].map((item) => item.id));
  return scheduledClasses()
    .filter((item) => ids.has(item.id) && (!isSupabaseConnected || item.teacherId))
    .sort((a, b) => (((a.weekday + 6) % 7) - ((b.weekday + 6) % 7)) || (timeValue(a.time) - timeValue(b.time)));
}

// Por qué la Rockola no ofrece clases, en palabras del alumno.
function songEmptyReason(student) {
  if (!student || ['suspended', 'archived'].includes(student.lifecycleStatus)) return 'Tu carné no está activo. Pregunta en recepción.';
  const planName = 'activePlan' in student ? student.activePlan : student.plan;
  if (!classesForStudent(student.id).length) {
    if (!planName) return 'Cuando la academia registre tu plan, aquí salen tus clases.';
    if (!PLAN_CLASS_RULES[planByName(planName)?.id]) return 'Tu plan todavía no tiene clases en la app. Pregunta en recepción.';
  }
  return 'Tus clases todavía no tienen maestro en la app. Cuando lo tengan, aquí podrás pedirle canciones.';
}

// El botón «Canción» solo sale en las clases para las que el alumno puede pedir.
function canRequestSongFor(classId) {
  if (!MUSIC_ENABLED || activeRole !== 'student') return false;
  const student = currentStudent();
  return Boolean(student) && songClassesForStudent(student.id).some((item) => item.id === classId);
}

function studentMusicSection() {
  const student = currentStudent();
  if (isSupabaseConnected && !student) {
    return `
      <section class="section music-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">La Rockola In Motion</span>
            <h2>Pide una canción para la clase</h2>
            <p>Elige una de tus clases y sugiérele una canción a tu maestro.</p>
          </div>
        </div>
        <div class="empty-state">
          <strong>Sin ficha de alumno</strong>
          Tu usuario no tiene una ficha de estudiante vinculada para sugerir canciones.
        </div>
      </section>
    `;
  }
  const suggestions = student ? (state.musicSuggestions || []).filter((s) => s.studentId === student.id) : [];
  const enrolledClasses = student ? songClassesForStudent(student.id) : [];
  // Sin clases para pedir ni canciones enviadas no hay nada que hacer aquí todavía.
  if (!enrolledClasses.length && !suggestions.length) return '';

  return `
    <section class="section music-section">
      <div class="rockola">
        <span class="rockola-disc" aria-hidden="true"></span>
        <h2>Pon tú la canción de la clase</h2>
        <p>Es la Rockola In Motion: elige tu clase y pídesela a tu maestro.</p>
        ${enrolledClasses.length ? `<div class="rockola-classes">
          ${enrolledClasses.map((c) => `
            <button type="button" data-open-music-modal="${escapeHtml(c.id)}" aria-label="Pedir una canción para ${escapeHtml(c.name)}, ${escapeHtml(WEEKDAY_SHORT[c.weekday])} ${escapeHtml(c.time)}">
              <span><strong>${escapeHtml(WEEKDAY_SHORT[c.weekday])} ${escapeHtml(c.time)}</strong><small>${escapeHtml(c.name)}</small></span>
              <b>Pedir</b>
            </button>`).join('')}
        </div>` : `<p>${escapeHtml(songEmptyReason(student))}</p>`}
      </div>

      ${suggestions.length === 0 ? '' : `<div class="music-suggestions-list-block">
        <div class="music-subhead">
          <h3>Tus canciones sugeridas</h3>
          <span class="music-count-badge">${suggestions.length === 1 ? '1 canción' : `${suggestions.length} canciones`}</span>
        </div>

        <div class="music-cards-grid">
          ${suggestions.map((item) => `
            <article class="music-card ${item.status === 'accepted' ? 'is-accepted' : ''}">
              <div class="music-card-header">
                <span class="mood-badge mood-badge--${escapeHtml(item.moodId)}">
                  <span class="mood-emoji" aria-hidden="true">${escapeHtml(item.moodEmoji)}</span>
                  <span>${escapeHtml(item.moodLabel)}</span>
                </span>
                <span class="music-status-pill ${item.status === 'accepted' ? 'is-accepted' : 'is-pending'}">
                  ${item.status === 'accepted' ? '🎧 En playlist' : '⏳ Enviada'}
                </span>
              </div>
              <div class="music-card-body">
                <h3 class="music-song-title">${escapeHtml(item.song || 'Cualquier canción')}</h3>
                <p class="music-song-artist">${escapeHtml(item.artist || 'Artista sin especificar')}</p>
                <div class="music-class-meta">
                  <span>${escapeHtml(item.className)}</span> · <small>Profe ${escapeHtml(item.teacherName)}</small>
                </div>
              </div>
              <div class="music-card-footer">
                ${item.liked ? '<span class="music-badge-liked" title="Al maestro le encantó tu sugerencia">❤️ Al profe le gustó</span>' : '<span class="music-pending-label">Esperando al profe</span>'}
              </div>
            </article>
          `).join('')}
        </div>
      </div>`}
    </section>
  `;
}

function teacherMusicSection() {
  const teacher = currentTeacher();
  const allSuggestions = state.musicSuggestions || [];
  const teacherClassIds = teacherClasses().map((c) => c.id);
  const forTeacher = teacher
    ? allSuggestions.filter((s) => (s.teacherName && s.teacherName === teacher.name) || teacherClassIds.includes(s.classId))
    : [];

  const filtered = musicTeacherFilter === 'pending'
    ? forTeacher.filter((s) => s.status === 'pending')
    : musicTeacherFilter === 'accepted'
      ? forTeacher.filter((s) => s.status === 'accepted')
      : forTeacher;

  const pendingCount = forTeacher.filter((s) => s.status === 'pending').length;
  if (!forTeacher.length) {
    return `
    <section class="section music-section">
      <div class="section-head"><div><h2>Canciones pedidas</h2><p>Todavía nadie pidió. Cuéntales que pueden hacerlo desde su inicio, en «La Rockola».</p></div></div>
    </section>`;
  }

  return `
    <section class="section music-section">
      <div class="section-head">
        <div>
          <h2>Canciones pedidas</h2>
          <p>Lo que tus alumnos quieren bailar en tus clases.</p>
        </div>
        <div class="filter-group" role="group" aria-label="Filtrar canciones sugeridas por alumnos">
          <button type="button" class="filter-chip ${musicTeacherFilter === 'all' ? 'is-active' : ''}" data-teacher-music-filter="all">
            Todas (${forTeacher.length})
          </button>
          <button type="button" class="filter-chip ${musicTeacherFilter === 'pending' ? 'is-active' : ''}" data-teacher-music-filter="pending">
            Pendientes (${pendingCount})
          </button>
          <button type="button" class="filter-chip ${musicTeacherFilter === 'accepted' ? 'is-active' : ''}" data-teacher-music-filter="accepted">
            En playlist (${forTeacher.length - pendingCount})
          </button>
        </div>
      </div>

      ${filtered.length === 0 ? `
        <div class="empty-state">
          <strong>Sin canciones en esta lista</strong>
          <p>No hay canciones con el filtro seleccionado.</p>
        </div>
      ` : `
        <div class="music-cards-grid music-cards-grid--teacher">
          ${filtered.map((item) => `
            <article class="music-card ${item.status === 'accepted' ? 'is-accepted' : ''}">
              <div class="music-card-header">
                <div class="music-student-info">
                  <span class="avatar-mini" aria-hidden="true">${escapeHtml(initials(item.studentName))}</span>
                  <div>
                    <strong>${escapeHtml(item.studentName)}</strong>
                    <small>${escapeHtml(item.className)}</small>
                  </div>
                </div>
                <span class="mood-badge mood-badge--${escapeHtml(item.moodId)}">
                  <span class="mood-emoji" aria-hidden="true">${escapeHtml(item.moodEmoji)}</span>
                  <span>${escapeHtml(item.moodLabel)}</span>
                </span>
              </div>

              <div class="music-card-body">
                <h3 class="music-song-title">${escapeHtml(item.song || 'Cualquier canción')}</h3>
                <p class="music-song-artist">${escapeHtml(item.artist || 'Artista sin especificar')}</p>
              </div>

              <div class="music-card-footer music-card-footer--teacher">
                <button 
                  type="button" 
                  class="button button--small ${item.status === 'accepted' ? 'button--light is-accepted-btn' : 'button--red'}" 
                  data-toggle-music-status="${escapeHtml(item.id)}"
                  title="${item.status === 'accepted' ? 'Quitar de la playlist' : 'Aprobar para la clase'}"
                >
                  ${item.status === 'accepted' ? '✓ En playlist' : '🎧 Sumar a playlist'}
                </button>

                <button 
                  type="button" 
                  class="icon-action-btn ${item.liked ? 'is-liked' : ''}" 
                  data-toggle-music-like="${escapeHtml(item.id)}"
                  aria-label="${item.liked ? 'Quitar like' : 'Dar me gusta'}"
                  title="${item.liked ? 'Te gustó' : 'Dar me gusta'}"
                >
                  <span aria-hidden="true">${item.liked ? '❤️' : '🤍'}</span>
                </button>
              </div>
            </article>
          `).join('')}
        </div>
      `}
    </section>
  `;
}

function openMusicSuggestionModal(preselectedClassId = null) {
  const student = currentStudent();
  if (!student) {
    showToast('Acción no disponible', 'No tienes un carné o perfil de alumno vinculado.');
    return;
  }
  const studentClasses = songClassesForStudent(student.id);
  const options = studentClasses.length ? studentClasses : (isSupabaseConnected ? [] : classData);
  if (!options.length) {
    showToast('Sin clases', 'Cuando la academia registre tu plan podrás pedir canciones para tus clases.');
    return;
  }
  // Solo se preselecciona una clase de su lista; si no, la primera que sí puede.
  const targetClass = options.find((item) => item.id === preselectedClassId) || options[0];
  const defaultClassId = targetClass.id;
  const randomMood = MUSIC_MOODS[Math.floor(Math.random() * MUSIC_MOODS.length)] || MUSIC_MOODS[0];
  currentSelectedMoodId = randomMood.id;

  openModal({
    title: 'Sugerir canción',
    eyebrow: `${targetClass.name} · ${targetClass.teacher}`,
    body: `
      <form id="musicSuggestionForm" class="music-suggestion-form">
        <label class="field">
          <span>Clase</span>
          <select name="classId" id="musicClassId" required>
            ${options.map((item) => `
              <option value="${escapeHtml(item.id)}" ${item.id === defaultClassId ? 'selected' : ''}>
                ${escapeHtml(WEEKDAY_SHORT[item.weekday])} ${escapeHtml(item.time)} · ${escapeHtml(item.name)} · ${escapeHtml(item.teacher)}
              </option>
            `).join('')}
          </select>
        </label>

        <div class="split-fields">
          <label class="field">
            <span>Canción</span>
            <input type="text" name="song" id="musicSongInput" placeholder="Nombre o tarareo" maxlength="120" />
          </label>
          <label class="field">
            <span>Artista</span>
            <input type="text" name="artist" id="musicArtistInput" placeholder="Artista o grupo" maxlength="120" />
          </label>
        </div>

        <div class="field">
          <div class="mood-header-row">
            <span>Elige la etiqueta</span>
            <button type="button" class="mood-random-btn" data-randomize-mood title="Cambiar etiqueta al azar">🎲 Otra al azar</button>
          </div>
          <div class="music-mood-grid" role="radiogroup" aria-label="Elegir etiqueta">
            ${MUSIC_MOODS.map((m) => `
              <button 
                type="button" 
                class="mood-chip ${m.id === currentSelectedMoodId ? 'is-selected' : ''}" 
                data-select-mood="${escapeHtml(m.id)}"
                role="radio"
                aria-checked="${m.id === currentSelectedMoodId ? 'true' : 'false'}"
              >
                <span class="mood-chip-emoji">${escapeHtml(m.emoji)}</span>
                <span class="mood-chip-title">${escapeHtml(m.label)}</span>
              </button>
            `).join('')}
          </div>
          <input type="hidden" name="moodId" id="selectedMoodIdInput" value="${escapeHtml(currentSelectedMoodId)}" />
        </div>

        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit">Enviar sugerencia 🎶</button>
        </div>
      </form>
    `
  });
  // El encabezado sigue a la clase elegida, para que nadie pida para una creyendo que es otra.
  const classSelect = document.getElementById('musicClassId');
  classSelect?.addEventListener('change', () => {
    const picked = options.find((item) => item.id === classSelect.value);
    if (picked) elements.modalEyebrow.textContent = `${picked.name} · ${picked.teacher}`;
  });
}

function handleMusicSuggestionSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const formData = new FormData(form);
  const classId = formData.get('classId');
  const song = (formData.get('song') || '').trim();
  const artist = (formData.get('artist') || '').trim();
  const moodId = formData.get('moodId') || currentSelectedMoodId || 'sed';

  if (!song && !artist) {
    showToast('Faltan datos', 'Ingresa al menos la canción o el artista.');
    return;
  }

  const student = currentStudent();
  if (!student) {
    showToast('Acción no disponible', 'No tienes una ficha de alumno vinculada para enviar sugerencias.');
    return;
  }

  const mood = findMusicMood(moodId);
  const targetClass = findClass(classId) || scheduledClasses()[0];

  if (isSupabaseConnected) {
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    createSongRequest({ studentCardId: student.id, classId: targetClass.id, song, artist, moodId: mood.id })
      .then(async () => {
        track('song_requested', { class_id: targetClass.id, mood_id: mood.id });
        const songs = await fetchSongRequests('student');
        if (songs) state.musicSuggestions = songs.map(decorateSongRequest);
        closeModal();
        renderAndFocus();
        showToast('¡Sugerencia enviada! 🎶', `Le pediste "${song || artist}" al profe ${targetClass.teacher}.`);
      })
      .catch((err) => {
        if (submitBtn) submitBtn.disabled = false;
        showToast('No se envió la canción', String(err.message).replace(/^Error al insertar en song_requests: /, ''));
      });
    return;
  }

  const newSuggestion = {
    id: nextMusicSuggestionId(),
    studentId: student.id,
    studentName: student.name || 'Alumno',
    classId: targetClass.id,
    className: targetClass.name,
    teacherName: targetClass.teacher,
    song,
    artist,
    moodId: mood.id,
    moodEmoji: mood.emoji,
    moodLabel: mood.label,
    status: 'pending',
    liked: false,
  };

  const nextSuggestions = [newSuggestion, ...(state.musicSuggestions || [])];
  persistOrWarn({ ...state, musicSuggestions: nextSuggestions });

  closeModal();
  renderAndFocus();
  const displayTitle = song || (artist ? `una canción de ${artist}` : 'tu canción');
  showToast('¡Sugerencia enviada! 🎶', `Le sugeriste "${displayTitle}" al profe ${targetClass.teacher} con la etiqueta "${mood.emoji} ${mood.label}".`);
}

function renderStudentHome() {
  const student = currentStudent();
  if (isSupabaseConnected && !student) {
    return `
      <section class="student-hero">
        <div class="student-hero-copy">
          <div>
            <p class="eyebrow">${escapeHtml(shortDayLabel(TODAY))}</p>
            <h1 class="hero-title">Hola.<br/><span>Sin alumno vinculado.</span></h1>
          </div>
        </div>
      </section>
      <div class="empty-state">
        <strong>Ficha de alumno no vinculada</strong>
        Tu usuario autenticado (${escapeHtml(authenticatedUser?.email || '')}) no tiene un perfil de estudiante o carné asignado en la academia. Contacta a administración.
      </div>
    `;
  }
  const studentId = student?.id || DEMO_STUDENT_ID;
  const plan = planForStudent(studentId);
  const firstName = (student?.name || 'Valeria').split(' ')[0];
  const attended = attendedThisMonth(studentId);
  const allowance = monthlyAllowanceFor(studentId);
  const checkedIn = state.attendanceLog.some((entry) => entry.studentId === studentId && entry.at === dayKey(TODAY));
  // Sin cupo no hay resta posible: el plan ilimitado se cuenta, no se descuenta.
  // Un plan fuera del catalogo tampoco se descuenta, pero por otra razon: no
  // sabemos cual es su cupo y no se inventa uno.
  const allowanceUnknown = allowance === undefined;
  const remaining = allowance === null || allowanceUnknown ? null : Math.max(0, allowance - attended);
  const payment = monthlyPaymentFor(studentId);
  const paid = payment?.status === 'Pagado';
  const own = upcomingClasses(classesForStudent(studentId));
  const next = own[0];
  const [hour, meridiem] = next?.time.split(' ') || [];
  const allowanceLine = allowanceUnknown
    ? 'Cupo mensual por confirmar'
    : allowance === null
      ? 'Asistencia sin límite este mes'
      : `${remaining} de ${allowance} disponibles este mes`;
  const attendanceNote = allowanceUnknown
    ? `Llevas ${attended} clase${attended === 1 ? '' : 's'} este mes. El plan guardado no está en el catálogo de la demo, así que su cupo está por confirmar.`
    : allowance === null
    ? `Llevas ${attended} clase${attended === 1 ? '' : 's'} este mes. Tu plan no descuenta clases.`
    : attended > allowance
      ? `Ya superaste las ${allowance} clases del plan. Consulta las condiciones en recepción.`
      : remaining === 0
        ? `Usaste las ${allowance} clases del plan este mes.`
        : `${remaining} clase${remaining === 1 ? '' : 's'} disponible${remaining === 1 ? '' : 's'} este mes.`;
  const others = own.slice(1, 4);
  return `
    ${studentStage(next, { firstName, checkedIn })}
    ${feedbackReplyNotice()}
    ${analyticsNoticeCard()}
    ${practiceVideosSection(student)}
    ${homePromptCard()}

    <section class="section">
      <div class="section-head"><div><h2>Esta semana</h2><p>${attended && !ATTENDANCE_ENABLED ? `Llevas ${attended} clase${attended === 1 ? '' : 's'} registrada${attended === 1 ? '' : 's'} este mes.` : `Tu agenda del ${escapeHtml(weekRange())}.`}</p></div><button class="text-button" type="button" data-go="clases">Ver calendario →</button></div>
      ${weekStrip(classesForStudent(studentId), { highlight: true })}
      ${classRows(others)}
    </section>

    <section class="section ${ATTENDANCE_ENABLED ? 'split-grid' : ''}">
      ${studentMonthCard(studentId, plan, payment)}
      ${!ATTENDANCE_ENABLED ? '' : `<article class="surface-card">
        <p class="eyebrow">Asistencia del mes</p>
        ${allowance === null || allowanceUnknown
          ? `<h2>${attended} clase${attended === 1 ? '' : 's'} este mes</h2>`
          : `<h2>${attended} de ${allowance} clases</h2><progress class="attendance-progress" value="${Math.min(attended, allowance)}" max="${allowance}" aria-label="Clases asistidas este mes">${attended} de ${allowance}</progress>`}
        <p class="payment-meta">${escapeHtml(attendanceNote)}</p>
      </article>`}
    </section>

    ${MUSIC_ENABLED ? studentMusicSection() : ''}
    ${feedbackCard()}
    ${comingSoonStrip()}
  `;
}

// Lo primero que ve el alumno: el escenario con su próxima clase, como el cartel de una
// función (mismos bailarines de la pantalla de acceso). La entrada se anima una sola vez.
let stageShown = false;

function stageFrame({ hello, main, actions = '', variant = '', live = false }) {
  const enter = stageShown ? '' : ' is-entering';
  stageShown = true;
  return `
    <section class="stage${variant ? ` stage--${variant}` : ''}${enter}${live ? ' is-live' : ''}">
      <h1 class="stage-hello">${escapeHtml(hello)}</h1>
      <div class="stage-main">${main}</div>
      ${actions ? `<div class="stage-actions">${actions}</div>` : ''}
    </section>`;
}

// La hora en grande y debajo la clase. `verb` completa la frase: «Hoy bailas», «Mañana das clase».
function stageClock(next, { verb, meta }) {
  const days = daysBetween(next.date);
  const when = next.isOngoing ? 'Está pasando ahora' : days === 0 ? `Hoy ${verb}` : days === 1 ? `Mañana ${verb}` : `${longDate(next.date)}`;
  const [hour, meridiem = ''] = String(next.time).split(' ');
  const left = next.isOngoing || days > 1 ? '' : relativeStart(next);
  return `
        <p class="stage-when">${escapeHtml(when)}${left ? ` <span>${escapeHtml(left)}</span>` : ''}</p>
        <p class="stage-time">${escapeHtml(hour)}<small>${escapeHtml(meridiem)}</small></p>
        <h2 class="stage-class">${escapeHtml(next.name)}</h2>
        <p class="stage-meta">${escapeHtml(meta)}</p>`;
}

function stageText({ when, title, text }) {
  return `
        <p class="stage-when">${escapeHtml(when)}</p>
        <h2 class="stage-class stage-class--big">${escapeHtml(title)}</h2>
        <p class="stage-meta">${escapeHtml(text)}</p>`;
}

function studentStage(next, { firstName, checkedIn = false }) {
  const hello = `${greeting()}, ${firstName}`;
  if (!next) {
    return stageFrame({
      hello,
      main: stageText({ when: '¡Bailando se vive mejor!', title: 'Elige tu próxima clase', text: 'Todavía no tienes clases en tu agenda. Mira los horarios y pregunta en recepción cuál es tu grupo.' }),
      actions: '<button class="button button--red" type="button" data-go="clases">Ver horarios</button>'
    });
  }
  return stageFrame({
    hello,
    live: next.isOngoing,
    main: stageClock(next, { verb: 'bailas', meta: `${next.teacher} · ${next.room}${checkedIn ? ' · Tu asistencia de hoy ya quedó registrada' : ''}` }),
    actions: `
        <button class="button button--red" type="button" data-class-detail="${escapeHtml(next.id)}" data-context-date="${escapeHtml(dayKey(next.date))}" aria-label="Ver detalles de ${escapeHtml(next.name)}, ${escapeHtml(next.fullDateLabel)} a las ${escapeHtml(next.time)}">Ver detalles</button>
        ${canRequestSongFor(next.id) ? `<button class="button stage-ghost" type="button" data-open-music-modal="${escapeHtml(next.id)}">Pedir una canción</button>` : ''}`
  });
}

// Pendientes con su cantidad en grande: cada fila lleva directo a resolverlo.
function todoRows(items) {
  const rows = items.filter(Boolean);
  if (!rows.length) return '';
  return `<div class="todo-rows">${rows.map((item) => `
    <button class="todo-row" type="button" ${item.attrs}>
      <b class="todo-count">${escapeHtml(item.count)}</b>
      <span class="todo-text"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
      <span class="class-row-go" aria-hidden="true">→</span>
    </button>`).join('')}</div>`;
}

// Las clases que siguen, en filas: la próxima ya tiene su tarjeta arriba.
function classRows(classes) {
  if (!classes.length) return '';
  return `<div class="class-rows">${classes.map((item) => `
    <button class="class-row" type="button" data-class-detail="${escapeHtml(item.id)}" data-context-date="${escapeHtml(dayKey(item.date))}" aria-label="Ver detalles de ${escapeHtml(item.name)}, ${escapeHtml(item.fullDateLabel)} a las ${escapeHtml(item.time)}">
      <span class="class-row-when"><b>${escapeHtml(item.day)}</b>${escapeHtml(item.time)}</span>
      <span class="class-row-what"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.dateLabel)} · ${escapeHtml(item.teacher)}</small></span>
      <span class="class-row-go" aria-hidden="true">→</span>
    </button>`).join('')}</div>`;
}

// La mensualidad del mes. Sin plan cargado no se muestra «Q —» ni «Sin registro»: a la
// mayoría de alumnos todavía no se les ha cargado y parecía que debían algo.
function studentMonthCard(studentId, plan, payment) {
  const paid = payment?.status === 'Pagado';
  if (!payment && plan.noPlan) {
    return `
      <article class="surface-card month-card">
        <p class="eyebrow">Tu mensualidad</p>
        <h2>Tu plan todavía no está en la app</h2>
        <p class="payment-meta">Recepción lo está completando. No tienes que hacer nada; si quieres comparar opciones, aquí están los planes y precios.</p>
        <div class="form-actions"><button class="button button--light" type="button" data-go="planes">Ver planes</button></div>
      </article>`;
  }
  return `
      <article class="surface-card month-card">
        <p class="eyebrow">Mensualidad · ${escapeHtml(monthName(TODAY))}</p>
        <div class="payment-status">
          <div><p class="payment-amount">${escapeHtml(payment ? `Q ${formatAmount(shownMonthAmount(payment))}` : priceText(plan.price))}</p><p class="payment-meta">${escapeHtml(payment ? `${studentPaymentLabel(studentId, payment)} · ${paymentDateText(payment)}` : `La mensualidad de ${monthName(TODAY)} todavía no se ha abierto.`)}${abonoSummary(payment) ? `<br/>${escapeHtml(abonoSummary(payment))}` : ''}<br/>${plan.noPlan ? 'Tu plan se confirma en recepción' : `${escapeHtml(plan.planName)} · ${escapeHtml(priceText(plan.price))}${plan.needsReview ? '' : ' al mes'}`}</p></div>
          <button class="button ${paid ? 'button--light' : ''}" type="button" data-student-payment>${paid ? 'Ver comprobante' : 'Ver detalle'}</button>
        </div>
      </article>`;
}

// ---------------------------------------------------------------------------
// Videos para practicar en el inicio del alumno
// Es lo que más se usa: van arriba y elegidos según su grupo. La lista vive en el catálogo
// (assets/js/practice-videos.js). Esa carga es opcional: si no está, queda el enlace de siempre.
// ---------------------------------------------------------------------------
const CATALOG_URL = '../index.html';
const PRACTICE_VIDEOS_MODULE = '../../../assets/js/practice-videos.js';
let practiceVideos = null; // módulo del catálogo; null = cargando, false = no disponible

function loadPracticeVideos() {
  import(PRACTICE_VIDEOS_MODULE)
    .then((module) => { practiceVideos = module; })
    .catch(() => { practiceVideos = false; })
    .finally(() => {
      const slot = elements.content.querySelector('#practiceVideos');
      const student = currentStudent();
      if (slot && student) slot.innerHTML = practiceVideosMarkup(student);
    });
}

// El catálogo guarda en el dispositivo los últimos videos vistos (assets/js/storage.js).
function recentVideoIds() {
  try {
    const saved = JSON.parse(localStorage.getItem('inmotion_catalog_storage_v1'));
    return Array.isArray(saved?.recentIds) ? saved.recentIds.map(String) : [];
  } catch {
    return [];
  }
}

function practiceVideosSection(student) {
  return `<section class="section practice-section" id="practiceVideos">${practiceVideosMarkup(student)}</section>`;
}

function practiceVideosMarkup(student) {
  const catalogLink = `<a class="text-button" href="${CATALOG_URL}">Ver todos →</a>`;
  if (practiceVideos === false) {
    return `<div class="journey-actions" role="group" aria-label="Videos">
      <a class="journey-featured" href="${CATALOG_URL}"><span class="journey-icon">${icon('play')}</span><span><strong>Videos para practicar</strong><small>Repasa en casa los pasos de tus clases</small></span><span aria-hidden="true">→</span></a>
    </div>`;
  }
  if (!practiceVideos) {
    return `
      <div class="section-head"><div><h2>Videos para practicar</h2><p>Repasa en casa los pasos de tus clases.</p></div>${catalogLink}</div>
      <div class="practice-row" aria-hidden="true">${'<span class="practice-card is-loading"></span>'.repeat(3)}</div>`;
  }
  const { videos, exact } = practiceVideos.recommendedVideos({ level: student?.level, classIds: student?.classIds });
  // El último que vio va de primero, para seguir donde se quedó.
  const lastId = studentPreviewId ? null : recentVideoIds().find((id) => practiceVideos.PRACTICE_PRESET_RECORDS.some((item) => item.id === id));
  const last = lastId ? practiceVideos.PRACTICE_PRESET_RECORDS.find((item) => item.id === lastId) : null;
  const list = [last, ...videos.filter((item) => item.id !== last?.id)].filter(Boolean).slice(0, 6);
  return `
    <div class="section-head"><div><h2>${exact ? 'Practica lo de tu nivel' : 'Videos para practicar'}</h2><p>Repasa en casa los pasos de tus clases.</p></div>${catalogLink}</div>
    <div class="practice-row">
      ${list.map((item) => {
        const [title] = String(item.step_name).split(' · ');
        return `
        <a class="practice-card" href="${CATALOG_URL}#video=${escapeHtml(item.id)}">
          <img src="../${escapeHtml(String(item.thumbnail_url).replace(/^\.\//, ''))}" alt="" loading="lazy" decoding="async" width="300" height="400" />
          ${item.id === last?.id ? '<span class="practice-tag">Sigue aquí</span>' : ''}
          <span class="practice-text"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(item.level)}</small></span>
          <span class="practice-play" aria-hidden="true">${icon('play')}</span>
        </a>`;
      }).join('')}
    </div>`;
}

// ---------------------------------------------------------------------------
// Motor de recomendación de pases (SelectorPlanes)
// ---------------------------------------------------------------------------
function summarizePassParts(parts) {
  const counts = parts.reduce((summary, part) => {
    summary.set(part, (summary.get(part) || 0) + 1);
    return summary;
  }, new Map());

  return [...counts.entries()]
    .map(([name, count]) => (count > 1 ? `${name} x${count}` : name))
    .join(' + ');
}

function compareRecommendations(a, b) {
  if (a.monthly !== b.monthly) return a.monthly - b.monthly;
  return a.title.localeCompare(b.title, 'es');
}

function buildScheduleRecommendations(classes) {
  if (!classes.length) return [];

  const full = {
    id: 'full',
    title: PASS_PLANS.full.name,
    monthly: PASS_PLANS.full.price,
    note: 'Incluye todos los horarios de la academia.'
  };

  const weekdayClasses = classes.filter((item) => item.category === 'weekday');
  const teenClasses = classes.filter((item) => item.category === 'teen');
  const weekendClasses = classes.filter((item) => item.category === 'weekend');
  const options = [];

  const weekdayOptions = buildWeekdayOptions(weekdayClasses);
  const weekendOption = buildWeekendOption(weekendClasses);
  const teensOption = buildTeensOption(teenClasses);

  if (weekdayOptions.length || weekendOption || teensOption) {
    const requiredBlocks = [
      weekdayOptions.length ? weekdayOptions : [{ parts: [], monthly: 0, note: '' }],
      weekendOption ? [weekendOption] : [{ parts: [], monthly: 0, note: '' }],
      teensOption ? [teensOption] : [{ parts: [], monthly: 0, note: '' }]
    ];

    for (const weekday of requiredBlocks[0]) {
      for (const weekend of requiredBlocks[1]) {
        for (const teens of requiredBlocks[2]) {
          const parts = [...weekday.parts, ...weekend.parts, ...teens.parts];
          if (!parts.length) continue;

          const monthly = weekday.monthly + weekend.monthly + teens.monthly;
          options.push({
            id: parts.join('-'),
            title: summarizePassParts(parts),
            monthly,
            note: [weekday.note, weekend.note, teens.note].filter(Boolean).join(' ')
          });
        }
      }
    }
  }

  return dedupeRecommendations([...options, full]).sort(compareRecommendations);
}

function buildWeekdayOptions(weekdayClasses) {
  if (!weekdayClasses.length) return [];

  const tracks = [...new Set(weekdayClasses.map((item) => item.track))];
  const dancerOption = {
    parts: tracks.map(() => PASS_PLANS.dancer.name),
    monthly: tracks.length * PASS_PLANS.dancer.price,
    note:
      tracks.length === 1
        ? `Dancer Pass para ${SCHEDULE_TRACKS[tracks[0]] || tracks[0]}.`
        : `Dancer Pass por cada track seleccionado (${tracks.length}).`
  };

  return [
    dancerOption,
    {
      parts: [PASS_PLANS.night.name],
      monthly: PASS_PLANS.night.price,
      note: 'Night Pass cubre las clases seleccionadas de lunes a jueves.'
    }
  ];
}

function buildWeekendOption(weekendClasses) {
  if (!weekendClasses.length) return null;

  const weekendDays = [...new Set(weekendClasses.map((item) => item.day))];
  return {
    parts: weekendDays.map(() => PASS_PLANS.weekend.name),
    monthly: weekendDays.length * PASS_PLANS.weekend.price,
    note: `Weekend Pass aplicado a ${weekendDays.length} día${weekendDays.length > 1 ? 's' : ''} de fin de semana.`
  };
}

function buildTeensOption(teenClasses) {
  if (!teenClasses.length) return null;

  return {
    parts: [PASS_PLANS.teens.name],
    monthly: PASS_PLANS.teens.price,
    note: 'Teens In Motion cubre las clases Teens del sábado.'
  };
}

function dedupeRecommendations(recommendations) {
  const byKey = new Map();

  for (const recommendation of recommendations) {
    const key = `${recommendation.title}|${recommendation.monthly}`;
    if (!byKey.has(key)) {
      byKey.set(key, recommendation);
    }
  }

  return [...byKey.values()];
}

function renderSchedulePosterGrid() {
  const timeColumn = `
    <article class="schedule-poster-col schedule-time-col">
      <div class="schedule-col-header">Hora</div>
      <div class="schedule-slots-list">
        ${SCHEDULE_TIME_SLOTS.map((slot) => `<div class="schedule-cell is-time">${escapeHtml(slot.label)}</div>`).join('')}
      </div>
    </article>
  `;

  const dayColumns = SCHEDULE_DAYS.map((day) => {
    const cells = SCHEDULE_TIME_SLOTS.map((slot) => {
      const item = SCHEDULE_CLASSES.find((c) => c.day === day.id && c.slot === slot.id);
      if (!item) {
        return '<div class="schedule-cell"></div>';
      }
      const isSelected = selectedScheduleClassIds.has(item.id);
      return `
        <div class="schedule-cell has-class">
          <button type="button" class="schedule-class-card ${isSelected ? 'is-selected' : ''}" data-toggle-schedule-class="${escapeHtml(item.id)}" aria-pressed="${isSelected}" aria-label="${escapeHtml(item.name)}, ${escapeHtml(day.label)} ${escapeHtml(item.time)}">
            <span class="schedule-track-dot" style="background-color: ${escapeHtml(item.color)};" aria-hidden="true"></span>
            <span class="schedule-class-body">
              <strong class="schedule-class-title">${escapeHtml(item.name)}</strong>
              <span class="schedule-class-time">${escapeHtml(item.time)}</span>
            </span>
          </button>
        </div>
      `;
    }).join('');

    return `
      <article class="schedule-poster-col">
        <div class="schedule-col-header ${day.type === 'weekend' ? 'is-weekend' : ''}">${escapeHtml(day.label)}</div>
        <div class="schedule-slots-list">
          ${cells}
        </div>
      </article>
    `;
  }).join('');

  return timeColumn + dayColumns;
}

function renderScheduleSelectionSummary() {
  const classes = SCHEDULE_CLASSES.filter((item) => selectedScheduleClassIds.has(item.id));
  if (!classes.length) {
    return `
      <div class="selection-empty">
        <strong>0 clases seleccionadas</strong>
        <p>Haz clic en una o más casillas del calendario para comparar planes.</p>
      </div>
    `;
  }
  const days = [...new Set(classes.map((item) => SCHEDULE_DAYS.find((d) => d.id === item.day)?.label || item.day))];
  return `
    <div class="selection-info">
      <div class="selection-count-tag">${classes.length} clase${classes.length > 1 ? 's' : ''}</div>
      <p class="selection-days">${days.length} día${days.length > 1 ? 's' : ''} de visita: <strong>${escapeHtml(days.join(', '))}</strong></p>
      <ul class="selection-class-list">
        ${classes.map((c) => `<li>${escapeHtml(SCHEDULE_DAYS.find((d) => d.id === c.day)?.label || c.day)} · ${escapeHtml(c.time)} · ${escapeHtml(c.name)}</li>`).join('')}
      </ul>
    </div>
  `;
}

function renderScheduleRecommendations() {
  const classes = SCHEDULE_CLASSES.filter((item) => selectedScheduleClassIds.has(item.id));
  const recommendations = buildScheduleRecommendations(classes);

  if (!recommendations.length) {
    return `
      <div class="schedule-empty-rec">
        <p><strong>Las sugerencias aparecerán aquí</strong> al marcar las clases que quieres tomar.</p>
      </div>
    `;
  }

  const cards = recommendations.map((rec, index) => {
    const isBest = index === 0;
    const student = currentStudent();
    const currentPlan = (activeRole === 'student' && student) ? planForStudent(student.id) : null;
    const isCurrentPlan = currentPlan && (currentPlan.planName.toLowerCase() === rec.title.toLowerCase() || currentPlan.name.toLowerCase() === rec.title.toLowerCase());
    return `
      <article class="rec-card ${isBest ? 'is-best' : ''}">
        <div class="rec-header">
          <h3 class="rec-title">${escapeHtml(rec.title)}</h3>
          ${isBest ? '<span class="badge badge--best">✦ Recomendado</span>' : ''}
        </div>
        <div class="rec-prices">
          <div class="price-row total-row">
            <span>Mensualidad</span>
            <strong>Q ${escapeHtml(formatAmount(rec.monthly))}</strong>
          </div>
        </div>
        <p class="rec-note">${escapeHtml(rec.note)}</p>
        <p class="rec-subnote">No incluye la inscripción (Q ${SCHEDULE_FEES.registration}) ni el membership anual (Q ${SCHEDULE_FEES.membership}).</p>
        <div class="rec-actions">
          ${isCurrentPlan
            ? '<span class="tag tag--dark" style="margin-top:10px;width:100%;text-align:center;display:block;padding:8px 0;">Tu plan actual ✓</span>'
            : '<p class="rec-subnote">Para contratar este pase, pregunta en recepción.</p>'
          }
        </div>
      </article>
    `;
  });
  return cards[0] + (cards.length > 1 ? `<details class="plan-alternatives"><summary>Comparar otras opciones (${cards.length - 1})</summary>${cards.slice(1).join('')}</details>` : '');

}

function updateScheduleViews() {
  if (elements.content) {
    elements.content.querySelectorAll('[data-toggle-schedule-class]').forEach((card) => {
      const id = card.dataset.toggleScheduleClass;
      const isSelected = selectedScheduleClassIds.has(id);
      card.classList.toggle('is-selected', isSelected);
      card.setAttribute('aria-pressed', String(isSelected));
    });

    const summaryEl = elements.content.querySelector('#scheduleSelectionSummary');
    if (summaryEl) summaryEl.innerHTML = renderScheduleSelectionSummary();

    const recEl = elements.content.querySelector('#scheduleRecommendations');
    if (recEl) recEl.innerHTML = renderScheduleRecommendations();
  }
}

function renderPlans() {
  return `
    <header class="plan-hero">
      <div>
        <p class="eyebrow">Horario y tarifas · octubre a diciembre 2026</p>
        <h1>¿Quieres mejorar<br/><span>tu plan?</span></h1>
        <p>Elige las clases que te gustaría tomar y encuentra una opción para tu ritmo.</p>
        <p class="plan-disclaimer">Consulta de horario y tarifas. Tu plan actual no cambia desde aquí.</p>
        <button class="button button--light button--small coming-soon-button" type="button" disabled aria-disabled="true">Pagar desde la app · Próximamente</button>
      </div>
    </header>

    <section class="plan-fees" aria-label="Tarifas">
      <ul class="plan-fee-list">
        ${membershipPlans.map((plan) => `<li><strong>${escapeHtml(plan.name)}</strong><span>Q ${escapeHtml(formatAmount(plan.price))} / mes</span><small>${escapeHtml(plan.description)}</small></li>`).join('')}
      </ul>
      <ul class="plan-fee-extras">
        <li><span>Inscripción</span><strong>Q ${SCHEDULE_FEES.registration}</strong></li>
        <li><span>Membership (se cobra cada año en enero)</span><strong>Q ${SCHEDULE_FEES.membership}</strong></li>
        <li><span>Alumno nuevo: tu primer mes</span><strong>Q ${SCHEDULE_FEES.newStudentFirstMonth}</strong></li>
      </ul>
      <p class="plan-disclaimer">La promoción de alumno nuevo no aplica si ya pagaste clases en In Motion, si canjeaste un cupón o si hay otra promoción ese mes. Horario y clases sujetos a cambio sin previo aviso.</p>
    </section>

    <section class="schedule-comparator-section" aria-labelledby="scheduleTitle">
      <div class="schedule-comparator-layout">
        <div class="schedule-poster-card">
          <div class="schedule-poster-header">
            <div>
              <h2 id="scheduleTitle">Horarios de clase</h2>
              <p>Toca las clases que te interesan para comparar.</p>
            </div>
            <div class="schedule-actions">
              <button type="button" class="button button--light button--small" data-schedule-action="select-all">Seleccionar todo</button>
              <button type="button" class="button button--light button--small" data-schedule-action="clear-selection">Limpiar</button>
            </div>
          </div>

          <div class="schedule-poster-shell">
            <div class="schedule-poster-grid" id="schedulePosterGrid" aria-live="polite">
              ${renderSchedulePosterGrid()}
            </div>
          </div>

        </div>

        <aside class="schedule-summary-card" aria-labelledby="summaryTitle">
          <h2 id="summaryTitle">Tu opción sugerida</h2>
          <div id="scheduleSelectionSummary" class="schedule-selection-summary">
            ${renderScheduleSelectionSummary()}
          </div>
          <div id="scheduleRecommendations" class="schedule-recommendations">
            ${renderScheduleRecommendations()}
          </div>
        </aside>
      </div>
    </section>

    <section class="plan-faq" aria-label="Preguntas sobre los planes">
      <h2>¿Tienes dudas?</h2>
      <details>
        <summary>¿Cómo se calcula el pase recomendado?</summary>
        <p>Se comparan los pases que cubren las clases que marcaste (Dancer Pass por clase, Night Pass para lunes a jueves, Weekend Pass por sábado o domingo, Teens In Motion para los sábados Teens) y se sugiere la mensualidad más baja.</p>
      </details>
      <details>
        <summary>¿Qué incluye el plan Full In Motion?</summary>
        <p>Full In Motion (Q ${PASS_PLANS.full.price}/mes) incluye todos los horarios de la academia.</p>
      </details>
      <details>
        <summary>¿Y el parqueo?</summary>
        <p>Próximamente podrás pedir tu ticket de parqueo, si aplica, desde la app.</p>
      </details>
      <details>
        <summary>¿Puedo cambiar mi plan desde aquí?</summary>
        <p>Todavía no. Este comparador es solo de consulta: no modifica tu membresía, tus inscripciones ni tus pagos. El pago desde la app viene pronto; mientras tanto, el cambio de plan y el pago se hacen en recepción.</p>
      </details>
    </section>
  `;
}


function openPlanDetail(id) {
  const plan = membershipPlans.find((item) => item.id === id);
  if (!plan) return;
  openModal({ title: `Plan ${plan.name}`, eyebrow: 'Conoce tu opción', body: `<p class="plan-price">Q ${escapeHtml(formatAmount(plan.price))}<span>/ mes</span></p><p>${escapeHtml(plan.description)}</p><ul class="plan-detail-list"><li>${escapeHtml(planAllowanceText(plan))}.</li><li>Inscripción Q ${SCHEDULE_FEES.registration} y membership anual Q ${SCHEDULE_FEES.membership} (se cobra en enero).</li></ul><p class="plan-disclaimer">Esta comparación no modifica tu membresía ni registra pagos.</p><button class="button" type="button" data-close-modal>Seguir comparando</button>` });
}

let studentCalendarDate = startOfDay(TODAY);
let studentCalendarFilter = 'all';

// Filtros por nivel del horario: el texto de classes.level que buscan.
const CALENDAR_LEVEL_FILTERS = {
  initial: { label: 'Principiante', match: 'principiante' },
  intermediate: { label: 'Intermedio', match: 'intermedio' },
  advanced: { label: 'Avanzado', match: 'avanzado' },
  teens: { label: 'Teens', match: 'teens' }
};

function getClassesForDate(date, filter = 'all') {
  const targetWeekday = date.getDay();
  const student = currentStudent();
  const studentClassIds = student?.classIds || [];

  let list = scheduledClasses().filter((item) => item.weekday === targetWeekday);

  if (filter === 'mine') {
    list = list.filter((item) => studentClassIds.includes(item.id));
  } else if (CALENDAR_LEVEL_FILTERS[filter]) {
    const needle = CALENDAR_LEVEL_FILTERS[filter].match;
    list = list.filter((item) => String(item.level || '').toLowerCase().includes(needle));
  }

  return list.sort((a, b) => timeValue(a.time) - timeValue(b.time));
}

function nextDayWithClasses(fromDate, filter = 'all') {
  for (let offset = 1; offset <= 14; offset += 1) {
    const candidate = addDays(fromDate, offset);
    const classes = getClassesForDate(candidate, filter);
    if (classes.length > 0) return candidate;
  }
  return null;
}

function studentCalendarMarkup() {
  const student = currentStudent();
  const studentClassIds = student?.classIds || [];
  const isToday = daysBetween(studentCalendarDate) === 0;

  // Lunes de la semana que contiene a studentCalendarDate
  const monday = addDays(studentCalendarDate, -((startOfDay(studentCalendarDate).getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

  const dayClasses = getClassesForDate(studentCalendarDate, studentCalendarFilter);
  const nextAvailableDay = nextDayWithClasses(studentCalendarDate, studentCalendarFilter);

  const weekStripHtml = weekDays.map((d) => {
    const dIsToday = daysBetween(d) === 0;
    const dIsSelected = dayKey(d) === dayKey(studentCalendarDate);
    const dClasses = getClassesForDate(d, studentCalendarFilter);
    const count = dClasses.length;
    const hasEnrolled = dClasses.some((c) => studentClassIds.includes(c.id));

    let pillClass = 'calendar-day-pill is-clickable';
    if (dIsToday) pillClass += ' is-today';
    if (dIsSelected) pillClass += ' is-selected';
    if (hasEnrolled) pillClass += ' has-enrolled';

    return `
      <button class="${pillClass}" type="button" data-calendar-select="${escapeHtml(dayKey(d))}" aria-pressed="${dIsSelected}" aria-label="${escapeHtml(longDate(d))}: ${count} clase${count === 1 ? '' : 's'}">
        <span class="calendar-pill-day">${escapeHtml(WEEKDAY_SHORT[d.getDay()])}</span>
        <strong class="calendar-pill-num">${escapeHtml(d.getDate())}</strong>
        <span class="calendar-pill-meta">${count ? `${count} ${count === 1 ? 'clase' : 'clases'}` : '—'}</span>
      </button>
    `;
  }).join('');

  let agendaContentHtml = '';
  if (dayClasses.length > 0) {
    agendaContentHtml = `
      <div class="calendar-agenda-list">
        ${dayClasses.map((item) => {
          const isEnrolled = studentClassIds.includes(item.id);

          let statusTag = '';
          if (isToday) {
            const startsAt = new Date(studentCalendarDate);
            startsAt.setMinutes(timeValue(item.time));
            const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
            if (TODAY > endsAt) {
              statusTag = '<span class="tag tag--ended">Finalizada</span>';
            } else if (TODAY >= startsAt && TODAY <= endsAt) {
              statusTag = '<span class="tag tag--red">En curso</span>';
            } else {
              statusTag = '<span class="tag tag--dark">Hoy</span>';
            }
          }

          return `
            <article class="calendar-agenda-card ${isEnrolled ? 'is-enrolled' : ''}">
              <div class="calendar-agenda-time-col">
                <span class="calendar-agenda-time">${escapeHtml(item.time)}</span>
                ${statusTag}
              </div>
              <div class="calendar-agenda-main">
                <div class="calendar-agenda-top">
                  <h3 class="calendar-agenda-title">${escapeHtml(item.name)}</h3>
                  ${isEnrolled ? '<span class="tag tag--red">Inscrito</span>' : ''}
                </div>
                <p class="calendar-agenda-meta">
                  <span class="agenda-meta-item">${escapeHtml(item.level)}</span> · 
                  <span class="agenda-meta-item">${escapeHtml(item.room)}</span> · 
                  <span class="agenda-meta-item">Profesor: ${escapeHtml(item.teacher)}</span>
                </p>
                <div class="calendar-agenda-foot">
                  ${capacityTag(item)}
                  <div class="calendar-agenda-actions">
                    <button class="button button--small ${isEnrolled ? 'button--red' : 'button--light'}" type="button" data-class-detail="${escapeHtml(item.id)}" data-context-date="${escapeHtml(dayKey(studentCalendarDate))}" aria-label="Ver detalles de ${escapeHtml(item.name)}">Ver detalles</button>
                    ${canRequestSongFor(item.id) ? `<button class="button button--small button--light" type="button" data-open-music-modal="${escapeHtml(item.id)}" aria-label="Sugerir una canción para ${escapeHtml(item.name)}">Canción 🎶</button>` : ''}
                  </div>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  } else {
    let emptyDescription = 'No hay clases programadas para este día.';
    if (studentCalendarFilter === 'mine') {
      emptyDescription = 'No tienes clases inscritas para este día.';
    } else if (studentCalendarFilter !== 'all') {
      emptyDescription = 'No hay clases de este nivel para la fecha seleccionada.';
    }

    agendaContentHtml = `
      <div class="calendar-empty-card surface-card">
        <p class="calendar-empty-icon" aria-hidden="true">📅</p>
        <h3>Día sin clases programadas</h3>
        <p class="calendar-empty-desc">${escapeHtml(emptyDescription)}</p>
        <div class="calendar-empty-actions">
          ${nextAvailableDay ? `<button class="button button--red button--small" type="button" data-calendar-select="${escapeHtml(dayKey(nextAvailableDay))}">Próximo día con actividad (${escapeHtml(shortDayLabel(nextAvailableDay))}) →</button>` : ''}
          ${!isToday ? `<button class="button button--light button--small" type="button" data-calendar-today>Volver a Hoy</button>` : ''}
          ${studentCalendarFilter !== 'all' ? `<button class="button button--light button--small" type="button" data-calendar-filter="all">Ver todas las clases</button>` : ''}
        </div>
      </div>
    `;
  }

  return `
    <div class="calendar-nav-bar">
      <button class="calendar-nav-arrow" type="button" data-calendar-nav="-1" aria-label="Día anterior">
        <span aria-hidden="true">←</span>
      </button>
      <div class="calendar-nav-center">
        <h2 class="calendar-nav-heading">${escapeHtml(longDate(studentCalendarDate))}</h2>
        <div class="calendar-nav-sub">
          ${isToday ? '<span class="calendar-nav-badge-today">Hoy</span>' : `<button class="calendar-nav-btn-today" type="button" data-calendar-today>Volver a Hoy</button>`}
        </div>
      </div>
      <button class="calendar-nav-arrow" type="button" data-calendar-nav="1" aria-label="Día siguiente">
        <span aria-hidden="true">→</span>
      </button>
    </div>

    <div class="calendar-week-strip" role="group" aria-label="Días de la semana">
      ${weekStripHtml}
    </div>

    <div class="filter-row" role="group" aria-label="Filtrar clases">
      <button class="filter-chip ${studentCalendarFilter === 'all' ? 'is-active' : ''}" type="button" aria-pressed="${studentCalendarFilter === 'all'}" data-calendar-filter="all">Todas</button>
      <button class="filter-chip ${studentCalendarFilter === 'mine' ? 'is-active' : ''}" type="button" aria-pressed="${studentCalendarFilter === 'mine'}" data-calendar-filter="mine">Mis clases</button>
      ${Object.entries(CALENDAR_LEVEL_FILTERS).map(([id, item]) => `<button class="filter-chip ${studentCalendarFilter === id ? 'is-active' : ''}" type="button" aria-pressed="${studentCalendarFilter === id}" data-calendar-filter="${escapeHtml(id)}">${escapeHtml(item.label)}</button>`).join('')}
    </div>

    <div class="calendar-agenda-container" aria-live="polite">
      ${agendaContentHtml}
    </div>
  `;
}

function updateStudentCalendarUI() {
  const container = elements.content.querySelector('#studentScheduleContainer');
  if (container) {
    container.innerHTML = studentCalendarMarkup();
  } else {
    renderApp();
  }
}

function renderStudentClasses() {
  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Agenda y horarios</p>
        <h1>Tu calendario<br/>de clases.</h1>
        <p>Consulta tus clases y horarios disponibles. Abre los detalles de cualquier sesión para ver salón y profesor${DEMO_MODE ? ' y cupos' : ''}.</p>
      </div>
      <div class="form-actions">
        <button class="button button--red" type="button" data-open-my-classes>Elegir mis clases</button>
        <button class="button" type="button" data-go="carnet">Mostrar mi carné</button>
      </div>
    </header>
    <div id="studentScheduleContainer">
      ${studentCalendarMarkup()}
    </div>
  `;
}

// Patron de 21x21 derivado del carne. No es un QR legible -el rotulo lo dice-,
// pero dos alumnos distintos no muestran el mismo codigo en pantalla.
function qrPattern(seed) {
  let hash = 2166136261 >>> 0;
  const text = String(seed);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const next = () => {
    hash ^= (hash << 13) >>> 0;
    hash >>>= 0;
    hash ^= hash >>> 17;
    hash ^= (hash << 5) >>> 0;
    hash >>>= 0;
    return hash / 4294967296;
  };
  const size = 21;
  const grid = Array.from({ length: size }, () => new Array(size).fill(0));
  const reserved = (x, y) => (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12) || x === 6 || y === 6;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!reserved(x, y)) grid[y][x] = next() < 0.45 ? 1 : 0;
    }
  }
  [[0, 0], [14, 0], [0, 14]].forEach(([ox, oy]) => {
    for (let y = 0; y < 7; y += 1) {
      for (let x = 0; x < 7; x += 1) {
        const edge = x === 0 || x === 6 || y === 0 || y === 6;
        const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        grid[oy + y][ox + x] = edge || core ? 1 : 0;
      }
    }
  });
  for (let i = 8; i < 13; i += 1) {
    grid[6][i] = i % 2 === 0 ? 1 : 0;
    grid[i][6] = i % 2 === 0 ? 1 : 0;
  }
  return grid;
}

function qrMarkup(seed = DEMO_STUDENT_ID) {
  return `<svg viewBox="0 0 21 21" aria-label="Código QR de demostración ${escapeHtml(seed)}" role="img" shape-rendering="crispEdges">
    <rect width="21" height="21" fill="#fff"/>
    ${qrPattern(seed).flatMap((row, y) => row.map((cell, x) => cell ? `<rect x="${x}" y="${y}" width="1" height="1" fill="#0b0b0c"/>` : '')).join('')}
  </svg>`;
}

// El carne es identificacion permanente: numero de carne, nombre, nivel y plan
// inscrito. No caduca y no refleja el estado de la mensualidad -un carne que
// dice "Por confirmar" por un pago pendiente insinua un bloqueo de asistencia
// que la academia no aplica-. El estado del mes se muestra aparte.
//
// Se muestra estatico, de una sola cara. El giro se retiro porque su reverso
// publicaba normas de estudio, temporada y un telefono que la academia nunca
// aprobo, y porque escondia detras de una interaccion lo unico que hay que ver.
// El QR vive en su propio panel, al lado: se lee sin girar nada.
function memberCardMarkup(student) {
  const isSuspended = studentLifecycleStatus(student) === 'suspended';
  const isArchived = studentLifecycleStatus(student) === 'archived';
  const badgeLabel = isSuspended ? 'Suspendido' : (isArchived ? 'Archivado' : 'Permanente');
  const badgeClass = isSuspended ? 'member-validity-badge is-suspended' : (isArchived ? 'member-validity-badge is-archived' : 'member-validity-badge');
  const qrNote = isSuspended ? 'Carné suspendido' : (isArchived ? 'Carné inactivo' : (DEMO_MODE ? 'QR de demostración' : 'Escaneo · Próximamente'));
  return `
    <article class="member-card ${isSuspended ? 'is-card-suspended' : ''}">
      <div class="member-card-header">
        <img class="member-logo" src="./assets/inmotion-logo.svg" alt="In Motion Dance Academy" />
        <span class="${badgeClass}">${escapeHtml(badgeLabel)}</span>
      </div>
      <div class="member-card-body">
        <div class="member-card-identity">
          <p class="member-card-label">Carné de alumno</p>
          <h2 class="member-name">${escapeHtml(student.name)}</h2>
          <div class="member-meta">
            <div class="member-id-tag">
              <span class="member-id-label">N.º</span>
              <strong class="member-id-number">${escapeHtml(student.id)}</strong>
            </div>
            ${student.level ? `<span class="member-level">${escapeHtml(student.level)}</span>` : ''}
          </div>
        </div>
        <div class="member-qr-block">
          <div class="member-qr-frame ${isSuspended ? 'is-disabled' : ''}">
            ${qrMarkup(student.id)}
          </div>
          <span class="member-qr-note">${escapeHtml(qrNote)}</span>
        </div>
      </div>
    </article>`;
}

// Bloque separado del carne: periodo, importe y estado de la mensualidad.
// Es informativo; no condiciona el carne ni la asistencia.
function membershipStatusMarkup(student) {
  const plan = planForStudent(student.id);
  const payment = monthlyPaymentFor(student.id);
  const status = studentPaymentLabel(student.id, payment);
  const paid = payment?.status === 'Pagado';
  if (!payment && plan.noPlan) {
    return `
    <section class="section">
      <div class="section-head"><div><h2>Mensualidad</h2><p>Se consulta aparte del carné: el carné no vence.</p></div></div>
      <article class="surface-card">
        <h2>${activeRole === 'guardian' ? 'El plan todavía no está en la app' : 'Tu plan todavía no está en la app'}</h2>
        <p class="payment-meta">Recepción lo está completando. ${activeRole === 'guardian' ? 'Mientras tanto, el carné funciona igual.' : 'Mientras tanto, tu carné funciona igual.'}</p>
      </article>
    </section>`;
  }
  return `
    <section class="section">
      <div class="section-head">
        <div>
          <h2>Mensualidad</h2>
          <p>Período ${escapeHtml(currentPeriodLabel())}. Se consulta aparte del carné: el carné no vence.</p>
        </div>
        <span class="status-pill ${paid ? 'is-paid' : 'is-due'}">${escapeHtml(status)}</span>
      </div>
      <article class="surface-card">
        <p class="eyebrow">${escapeHtml(currentPeriodLabel())}</p>
        <p class="payment-amount">${escapeHtml(payment ? `Q ${formatAmount(shownMonthAmount(payment))}` : priceText(plan.price))}</p>
        <p class="payment-meta">${escapeHtml(status)} · ${escapeHtml(paymentDateText(payment))}${abonoSummary(payment) ? `<br/>${escapeHtml(abonoSummary(payment))}` : ''}<br/>${escapeHtml(plan.planName)}${planReviewTag(plan)} · ${escapeHtml(priceText(plan.price))}${plan.needsReview ? '' : ' al mes'}${payment ? '' : ' · cuota del plan, sin registro para este mes'}</p>
        ${plan.needsReview && !plan.noPlan ? `<p class="payment-meta">${DEMO_MODE ? 'El plan guardado no figura en el catálogo de la demo. Se conserva tal cual y no se le asigna una cuota: corrígelo desde administración antes de registrar un pago.' : 'Recepción está confirmando los datos de este plan.'}</p>` : ''}
      </article>
    </section>`;
}

function renderStudentCard() {
  const student = currentStudent();
  if (!student) {
    return `
    <header class="page-heading"><div><p class="eyebrow">Identificación digital</p><h1>Tu carné.<br/>Siempre listo.</h1></div></header>
    <div class="empty-state"><strong>${isSupabaseConnected ? 'Sin carné vinculado' : 'Sin alumno en la demo'}</strong>${isSupabaseConnected ? 'Tu usuario conectado no tiene un carné o ficha de estudiante asociada en el sistema.' : 'Reinicia la demostración para recuperar el padrón inicial.'}</div>`;
  }
  return `
    <header class="page-heading"><div><p class="eyebrow">Identificación digital</p><h1>Tu carné.<br/>Siempre listo.</h1><p>Tu número de carné es permanente y no caduca. Presenta tu credencial en recepción al llegar a clase.</p></div></header>
    <div class="member-card-wrap">
      ${memberCardMarkup(student)}
      <aside class="surface-card member-info-card">
        <div>
          <p class="eyebrow">Uso del carné</p>
          <h2>Acceso a la academia</h2>
          <p class="payment-meta">Tu credencial digital es permanente e intransferible. Muéstrala en recepción desde tu teléfono o impresa al llegar a tu clase; la asistencia se registra en el dispositivo de la academia.</p>
        </div>
        <div class="member-info-badges">
          <div class="info-badge">
            <span class="info-badge-label">Tipo de credencial</span>
            <strong>Permanente · Digital e impresa</strong>
          </div>
          <div class="info-badge">
            <span class="info-badge-label">Identificación en puerta</span>
            <strong>${escapeHtml(student.id)} · Válida todo el ciclo</strong>
          </div>
        </div>
      </aside>
    </div>
    ${membershipStatusMarkup(student)}
  `;
}


// ---------------------------------------------------------------------------
// Portal del maestro: su próxima clase, pasar lista, listas que faltan, pagos
// pendientes de sus alumnos, canciones pedidas y subir videos al catálogo.
// ---------------------------------------------------------------------------

// Fechas en las que se puede pasar lista de una clase: la más reciente (hoy si toca
// hoy) y las anteriores. La base no deja pasar lista de fechas futuras y el maestro
// solo corrige hasta 14 días atrás (migración 013).
function listSessionsFor(item, count = 3) {
  const today = startOfDay(TODAY);
  const back = (today.getDay() - item.weekday + 7) % 7;
  const last = addDays(today, -back);
  return Array.from({ length: count }, (_, index) => addDays(last, -7 * index));
}

function sessionTaken(classId, date) {
  const key = dayKey(date);
  return takenSessions.has(`${classId}|${key}`) || state.attendanceLog.some((entry) => entry.classId === classId && entry.at === key);
}

function sessionLabel(date) {
  const diff = daysBetween(date);
  if (diff === 0) return 'Hoy';
  if (diff === -1) return 'Ayer';
  return `${WEEKDAY_SHORT[date.getDay()]} ${shortDate(date)}`;
}

function classEnded(item, date) {
  const endsAt = startOfDay(date);
  endsAt.setMinutes(timeValue(item.time) + 60);
  return TODAY > endsAt;
}

// Clases del maestro de los últimos 7 días que ya terminaron y no tienen lista.
function missingLists(classes = teacherClasses()) {
  const missing = [];
  for (const item of classes) {
    if (!rosterFor(item.id).length) continue;
    for (const date of listSessionsFor(item, 2)) {
      if (daysBetween(date) < -7 || !classEnded(item, date) || sessionTaken(item.id, date)) continue;
      missing.push({ item, date });
    }
  }
  return missing.sort((a, b) => b.date - a.date);
}

// Alumnos de las clases del maestro con la mensualidad del mes pendiente o en mora.
function teacherPendingPayments(classes = teacherClasses()) {
  const byStudent = new Map();
  for (const item of classes) {
    for (const student of rosterFor(item.id)) {
      const status = rosterPaymentStatus(item.id, student.id);
      if (!ROSTER_PAYMENT_LABELS[status]) continue;
      const entry = byStudent.get(student.id) || { student, status, classes: [] };
      if (status === 'en_mora') entry.status = 'en_mora';
      if (!entry.classes.includes(item.name)) entry.classes.push(item.name);
      byStudent.set(student.id, entry);
    }
  }
  return [...byStudent.values()].sort((a, b) => (a.status === b.status ? a.student.name.localeCompare(b.student.name) : (a.status === 'en_mora' ? -1 : 1)));
}

function relativeStart(item) {
  if (item.isOngoing) return 'está en curso';
  const minutes = Math.round((item.startsAt - TODAY) / 60000);
  if (minutes <= 0) return 'empieza ya';
  if (minutes < 60) return `empieza en ${minutes} min`;
  if (minutes < 60 * 12 && daysBetween(item.startsAt) === 0) {
    const hours = Math.round(minutes / 60);
    return `empieza en ${hours} h`;
  }
  return '';
}

function teacherCards(limit = 4, skipId = null) {
  const teacher = currentTeacher();
  const own = upcomingClasses(teacherClasses()).filter((item) => item.id !== skipId).slice(0, limit);
  if (!own.length) {
    if (skipId) return '';
    const teacherName = teacher?.name || 'El maestro';
    return `<div class="empty-state"><strong>Sin clases asignadas</strong>${escapeHtml(teacherName)} todavía no tiene clases asignadas. Administración las asigna en «Completar datos».</div>`;
  }
  return `<div class="class-rows">${own.map((item) => {
    const today = daysBetween(item.startsAt) === 0;
    const count = rosterFor(item.id).length;
    return `
    <button class="class-row" type="button" data-take-attendance="${escapeHtml(item.id)}" aria-label="${today ? 'Pasar lista' : 'Ver alumnos'} de ${escapeHtml(item.name)}, ${escapeHtml(item.fullDateLabel)} a las ${escapeHtml(item.time)}">
      <span class="class-row-when"><b>${escapeHtml(today ? 'Hoy' : item.day)}</b>${escapeHtml(item.time)}</span>
      <span class="class-row-what"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.dateLabel)} · ${count} alumno${count === 1 ? '' : 's'}</small></span>
      ${today ? '<span class="class-row-tag">Pasar lista</span>' : '<span class="class-row-go" aria-hidden="true">→</span>'}
    </button>`;
  }).join('')}</div>`;
}

// Clases de los últimos días sin lista: las tres más recientes a la vista y el resto al abrir.
function missingListsSection(missing) {
  if (!missing.length) return '';
  const row = ({ item, date }) => `
    <button class="class-row" type="button" data-take-attendance="${escapeHtml(item.id)}" data-session-date="${escapeHtml(dayKey(date))}" aria-label="Pasar lista de ${escapeHtml(item.name)}, ${escapeHtml(longDate(date))}">
      <span class="class-row-when"><b>${escapeHtml(WEEKDAY_SHORT[date.getDay()])}</b>${escapeHtml(shortDate(date))}</span>
      <span class="class-row-what"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.time)} · ${rosterFor(item.id).length} alumnos</small></span>
      <span class="class-row-tag">Pasar lista</span>
    </button>`;
  const rest = missing.slice(3);
  return `
      <section class="section">
        <div class="section-head"><div><h2>Te falta${missing.length === 1 ? '' : 'n'} ${missing.length === 1 ? 'una lista' : `${missing.length} listas`}</h2><p>Puedes pasarlas hasta dos semanas después de la clase.</p></div></div>
        <div class="class-rows">${missing.slice(0, 3).map(row).join('')}</div>
        ${rest.length ? `<details class="more-rows"><summary>Ver ${rest.length === 1 ? 'la otra' : `las otras ${rest.length}`}</summary><div class="class-rows">${rest.map(row).join('')}</div></details>` : ''}
      </section>`;
}

function teacherPaymentsSection(classes) {
  const pending = teacherPendingPayments(classes);
  const monthLabel = monthName(TODAY);
  const row = ({ student, status, classes: names }) => `
            <div class="teacher-pay-row">
              <span class="avatar" aria-hidden="true">${escapeHtml(student.initials || initials(student.name))}</span>
              <span class="teacher-pay-name"><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(names.join(' · '))}</small></span>
              <span class="status-pill ${status === 'en_mora' ? 'is-mora' : 'is-due'}">${escapeHtml(ROSTER_PAYMENT_LABELS[status])}</span>
            </div>`;
  const rest = pending.slice(5);
  return `
    <section class="section">
      <div class="section-head"><div><h2>Pagos pendientes de ${escapeHtml(monthLabel)}</h2><p>${pending.length ? 'Recuérdales en persona. El pago lo registra recepción.' : 'Alumnos de tus clases que aún no pagan la mensualidad.'}</p></div></div>
      ${pending.length ? `
        <div class="teacher-pay-list">${pending.slice(0, 5).map(row).join('')}</div>
        ${rest.length ? `<details class="more-rows"><summary>Ver ${rest.length === 1 ? 'a uno más' : `a los otros ${rest.length}`}</summary><div class="teacher-pay-list">${rest.map(row).join('')}</div></details>` : ''}
      ` : `<p class="quiet-line">${isSupabaseConnected && !classRosters ? 'Este dato aparece cuando administración active la lista por plan.' : `Nadie pendiente: tus alumnos están al día, o administración todavía no abrió los cobros de ${escapeHtml(monthLabel)}.`}</p>`}
    </section>
  `;
}

function teacherVideosCard() {
  return `
    <a class="stage-link" href="../index.html#subir-video">
      <span><strong>Sube un video para tus alumnos</strong><small>Es lo que más abren en la app. Graba los pasos de la clase y se guarda en el catálogo.</small></span>
      <span class="stage-link-go">${icon('play')}</span>
    </a>
  `;
}

function renderTeacherHome() {
  const teacher = currentTeacher();
  if (isSupabaseConnected && !teacher) {
    return `
      <section class="teacher-hero">
        <p class="eyebrow">${escapeHtml(shortDayLabel(TODAY))}</p>
        <h1>Hola,<br/><span>Sin perfil docente.</span></h1>
      </section>
      <div class="empty-state">
        <strong>Perfil docente no vinculado</strong>
        Tu usuario no tiene un perfil de maestro activo. Pide a administración que lo revise.
      </div>
    `;
  }
  const own = teacherClasses();
  const next = upcomingClasses(own)[0];
  const firstName = teacher?.firstName || 'Alex';
  const hello = `${greeting()}, ${firstName}`;
  const nextIsToday = next && daysBetween(next.startsAt) === 0;
  const count = next ? rosterFor(next.id).length : 0;
  const stage = next
    ? stageFrame({
      hello,
      variant: 'waves',
      live: next.isOngoing,
      main: stageClock(next, { verb: 'das clase', meta: `${count} alumno${count === 1 ? '' : 's'} en tu lista · ${next.room}` }),
      actions: `
        <button class="button button--red" type="button" data-take-attendance="${escapeHtml(next.id)}">${nextIsToday ? 'Pasar lista' : 'Ver alumnos'}</button>
        <button class="button stage-ghost" type="button" data-go="agenda">Ver mi agenda</button>
        ${PASSES_ENABLED ? '<button class="button stage-ghost" type="button" data-open-validate-pass>Validar pase individual</button>' : ''}`
    })
    : stageFrame({
      hello,
      variant: 'waves',
      main: stageText({ when: 'Tu agenda está vacía', title: 'Todavía no tienes clases asignadas', text: 'Administración las asigna en «Completar datos». En cuanto lo hagan, aparecen aquí con tu lista de alumnos.' })
    });
  const rest = teacherCards(4, next?.id);
  return `
    ${stage}
    ${feedbackReplyNotice()}
    ${analyticsNoticeCard()}
    ${missingListsSection(missingLists(own))}
    ${next && rest ? `<section class="section"><div class="section-head"><div><h2>Después de esa</h2><p>Lo que sigue en tu semana.</p></div><button class="text-button" type="button" data-go="agenda">Ver agenda →</button></div>${rest}</section>` : ''}
    <section class="section">${teacherVideosCard()}</section>
    ${homePromptCard()}
    ${own.length ? teacherPaymentsSection(own) : ''}
    ${MUSIC_ENABLED ? teacherMusicSection() : ''}
    ${feedbackCard()}
  `;
}

function renderTeacherAgenda() {
  const teacher = currentTeacher();
  if (isSupabaseConnected && !teacher) {
    return `
      <header class="page-heading"><div><p class="eyebrow">Agenda docente</p><h1>Sin clases<br/>asignadas.</h1></div></header>
      <div class="empty-state"><strong>Sin perfil docente</strong>No tienes un perfil docente vinculado en el sistema.</div>
    `;
  }
  const teacherName = teacher?.name || 'Alex Aquino';
  const own = teacherClasses();
  const ownIds = new Set(own.map((c) => c.id));
  const otherClasses = scheduledClasses().filter((c) => !ownIds.has(c.id));

  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Agenda docente</p>
        <h1>Una semana<br/>en movimiento.</h1>
        <p>Clases asignadas a ${escapeHtml(teacherName)} y el resto del horario de la academia.</p>
      </div>
      ${PASSES_ENABLED ? `<div class="heading-actions">
        <button class="button button--light" type="button" data-open-validate-pass>Validar pase</button>
      </div>` : ''}
    </header>
    ${weekStrip(scheduledClasses())}
    <section class="section">
      <div class="section-head">
        <div>
          <h2>Tus clases</h2>
          <p>Las próximas a tu cargo.</p>
        </div>
      </div>
      ${teacherCards(own.length || 4)}
    </section>
    ${otherClasses.length ? `
      <section class="section">
        <div class="section-head">
          <div>
            <h2>Las demás clases de la semana</h2>
            <p>Para saber quién está en el salón antes o después de ti.</p>
          </div>
        </div>
        <div class="teacher-day-grid">
          ${otherClasses.map((item) => `
            <article class="teacher-class">
              <div class="teacher-class-time">${escapeHtml(item.time).replace(' ', '<br/>')}</div>
              <div>
                <span class="tag">${escapeHtml(item.day)}</span>
                <h3>${escapeHtml(item.name)}</h3>
                <p>${escapeHtml(item.teacher)} · ${escapeHtml(item.room)}${capacitySuffix(item)}</p>
              </div>
              ${DEMO_MODE ? `<button class="button button--small button--light" type="button" data-take-attendance="${escapeHtml(item.id)}" aria-label="Abrir clase de ${escapeHtml(item.name)}, ${escapeHtml(item.day)} ${escapeHtml(item.time)}">Abrir clase</button>` : ''}
            </article>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;
}

// Cada fila de la lista: casilla, nombre, plan y, si debe el mes, la marca de pago.
function rosterMarkup(classId = activeClassId, date = TODAY) {
  const students = [...rosterFor(classId)].sort((a, b) => a.name.localeCompare(b.name));
  if (!students.length) {
    return `<div class="empty-state"><strong>Sin alumnos en la lista</strong>${isSupabaseConnected
      ? 'Ningún alumno activo tiene esta clase en su plan o la eligió. Si alguien vino, pide a administración que revise su plan en «Completar datos».'
      : 'Esta clase no tiene inscripciones en los datos demo, así que no hay lista que pasar.'}</div>`;
  }
  const selected = attendanceFor(classId, date);
  return `<div class="attendance-roster">${students.map((student) => {
    const present = selected.includes(student.id);
    const payment = rosterPaymentStatus(classId, student.id);
    const row = rosterRow(classId, student.id);
    const planName = row?.plan || planForStudent(student.id).planName || 'Sin plan';
    return `
    <label class="student-check" data-roster-name="${escapeHtml(student.name.toLowerCase())}">
      <input type="checkbox" name="attendance" value="${escapeHtml(student.id)}" ${present ? 'checked' : ''} />
      <span class="avatar" aria-hidden="true">${escapeHtml(student.initials || initials(student.name))}</span>
      <span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(planName)}${ROSTER_PAYMENT_LABELS[payment] ? ` · <em class="roster-pay roster-pay--${escapeHtml(payment)}">${escapeHtml(ROSTER_PAYMENT_LABELS[payment])}</em>` : ''}</small></span>
      <span>${present ? 'Presente' : 'Sin registro'}</span>
    </label>
  `;
  }).join('')}</div>`;
}

// Clase que abre «Pasar lista» desde el menú: la que empezó más recientemente (o está
// por empezar en la próxima hora), es decir, la de hoy o la última que dio.
function currentListClass(classes) {
  const soon = TODAY.getTime() + 60 * 60 * 1000;
  const startOf = (item) => {
    const start = listSessionsFor(item, 2).map((date) => {
      const at = startOfDay(date);
      at.setMinutes(timeValue(item.time));
      return at;
    }).find((at) => at.getTime() <= soon);
    return start ? start.getTime() : 0;
  };
  return [...classes].sort((a, b) => startOf(b) - startOf(a))[0];
}

// Las clases que esta persona puede pasar: el maestro las suyas, administración todas.
function listableClasses() {
  if (activeRole === 'admin') return scheduledClasses();
  return teacherClasses();
}

function renderTeacherAttendance() {
  const classes = listableClasses();
  if (!classes.length) {
    return `
      <header class="page-heading"><div><p class="eyebrow">Pasar lista</p><h1>Sin clases<br/>asignadas.</h1><p>Cuando administración te asigne clases en «Completar datos», aquí pasas lista.</p></div></header>
    `;
  }
  const item = classes.find((entry) => entry.id === listClassId) || currentListClass(classes);
  listClassId = item.id;
  // El maestro solo puede guardar listas de los últimos 14 días (la base rechaza las demás).
  const sessions = activeRole === 'admin'
    ? listSessionsFor(item, 6)
    : listSessionsFor(item, 3).filter((entry) => daysBetween(entry) >= -14);
  const date = (activeSessionKey && sessions.find((entry) => dayKey(entry) === activeSessionKey)) || sessions[0];
  const enrolled = rosterFor(item.id);
  const enrolledIds = enrolled.map((entry) => entry.id);
  const marked = attendanceFor(item.id, date);
  const historyOnly = marked.filter((id) => !enrolledIds.includes(id));
  const taken = sessionTaken(item.id, date);
  const canSubmit = enrolled.length > 0;
  const recent = listSessionsFor(item, 4).filter((entry) => sessionTaken(item.id, entry));
  const lastTwo = recent.filter((entry) => dayKey(entry) !== dayKey(date) || taken).slice(0, 2);
  // Inscritos en esta clase que no vinieron a ninguna de las dos últimas listas.
  const absent = lastTwo.length === 2
    ? enrolled.filter((student) => (rosterRow(item.id, student.id)?.enrolled ?? true) && lastTwo.every((entry) => !attendanceFor(item.id, entry).includes(student.id)))
    : [];
  const student = currentStudent();
  return `
    <header class="page-heading page-heading--list">
      <div>
        <p class="eyebrow">Pasar lista</p>
        <h1>¿Quién vino <br/>a bailar?</h1>
        <p>${isSupabaseConnected ? `Marca a quien vino y guarda. ${activeRole === 'admin' ? 'El maestro' : 'Administración'} ve la misma lista.` : 'Marca a quien vino y guarda. En la demo se guarda solo en este navegador.'}</p>
      </div>
      ${PASSES_ENABLED ? `<div class="heading-actions">
        <button class="button button--red" type="button" data-open-validate-pass>Validar pase</button>
      </div>` : ''}
    </header>
    <section class="split-grid">
      <article class="surface-card list-card">
        <div class="attendance-pickers">
          <label class="field"><span>Clase</span>
            <select data-attendance-class aria-label="Clase">
              ${classes.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === item.id ? 'selected' : ''}>${escapeHtml(WEEKDAY_SHORT[entry.weekday])} ${escapeHtml(entry.time)} · ${escapeHtml(entry.name)}</option>`).join('')}
            </select>
          </label>
          <div class="filter-row" role="group" aria-label="Fecha de la clase">
            ${sessions.map((entry) => `<button type="button" class="filter-chip ${dayKey(entry) === dayKey(date) ? 'is-active' : ''}" aria-pressed="${dayKey(entry) === dayKey(date)}" data-attendance-session="${escapeHtml(dayKey(entry))}">${escapeHtml(sessionLabel(entry))}${sessionTaken(item.id, entry) ? ' ✓' : ''}</button>`).join('')}
          </div>
        </div>
        <div class="section-head"><div><h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(longDate(date))} · ${escapeHtml(item.time)} · ${escapeHtml(item.room)}</p></div><span class="tag ${taken ? '' : 'tag--red'}">${taken ? 'Lista guardada' : 'Sin lista'}</span></div>
        <form id="attendanceForm" data-class-id="${escapeHtml(item.id)}" data-session-date="${escapeHtml(dayKey(date))}">
          <div class="roster-actions-bar">
            <p class="payment-meta" style="margin:0">Toca a quien vino.</p>
            <div class="roster-quick-actions">
              <button type="button" class="button button--light button--small" data-attendance-action="check-all" ${canSubmit ? '' : 'disabled'}>Marcar todos</button>
              <button type="button" class="button button--light button--small" data-attendance-action="clear-all" ${canSubmit ? '' : 'disabled'}>Desmarcar</button>
            </div>
          </div>
          ${enrolled.length > 8 ? '<label class="field roster-search"><span>Buscar alumno</span><input type="search" data-roster-search placeholder="Buscar alumno" autocomplete="off" /></label>' : ''}
          ${rosterMarkup(item.id, date)}
          ${historyOnly.length ? `<p class="modal-note">${historyOnly.length} alumno${historyOnly.length === 1 ? '' : 's'} con asistencia en esta fecha ya no está${historyOnly.length === 1 ? '' : 'n'} en la lista: ${escapeHtml(historyOnly.map((id) => studentById(id)?.name || id).join(', '))}. Su registro se conserva.</p>` : ''}
          <div class="form-actions roster-save"><p><b data-roster-count>${marked.filter((id) => enrolledIds.includes(id)).length}</b> de ${enrolled.length} ${enrolled.length === 1 ? 'vino' : 'vinieron'}</p><button class="button button--red" type="submit" ${canSubmit ? '' : 'disabled'}>${taken ? 'Guardar cambios' : 'Guardar lista'}</button></div>
        </form>
      </article>
      <aside class="surface-card">
        <p class="eyebrow">Últimas listas</p>
        <h2>${escapeHtml(item.name.replace(' Salsa y Bachata', ''))}</h2>
        ${recent.length ? `<ul class="attendance-history">${recent.map((entry) => {
          const count = attendanceFor(item.id, entry).length;
          // Solo se abre una fecha que se puede corregir; las más viejas quedan como texto.
          const label = sessions.some((option) => dayKey(option) === dayKey(entry))
            ? `<button type="button" class="text-button" data-attendance-session="${escapeHtml(dayKey(entry))}">${escapeHtml(sessionLabel(entry))}</button>`
            : `<span>${escapeHtml(sessionLabel(entry))}</span>`;
          return `<li>${label}<span>${count === 0 ? 'Nadie vino' : `${count} ${count === 1 ? 'vino' : 'vinieron'}`}</span></li>`;
        }).join('')}</ul>` : '<p class="payment-meta">Todavía no hay listas guardadas de esta clase.</p>'}
        ${absent.length ? `
          <hr style="margin:20px 0;border:none;border-top:1px solid rgba(255,255,255,0.08)" />
          <p class="eyebrow">Faltaron las dos últimas veces</p>
          <ul class="attendance-history">${absent.map((entry) => `<li><span>${escapeHtml(entry.name)}</span></li>`).join('')}</ul>
          <p class="payment-meta">Solo cuenta a quien eligió esta clase. Un mensaje a tiempo ayuda a que no deje de venir.</p>
        ` : ''}
        ${DEMO_MODE ? `
          <hr style="margin:24px 0;border:none;border-top:1px solid rgba(255,255,255,0.08)" />
          <p class="eyebrow">Lectura QR de alumno</p>
          <p class="payment-meta">Simula la lectura del carné ${student ? `de ${escapeHtml(student.name)}` : ''}.</p>
          <div class="qr-code" style="max-width:220px;margin-top:16px">${student ? qrMarkup(student.id) : '<p class="payment-meta">Sin carné</p>'}</div>
          <button class="button button--light" style="width:100%;margin-top:16px" type="button" data-open-scan ${student ? '' : 'disabled'}>Simular escaneo</button>
        ` : ''}
      </aside>
    </section>
  `;
}

function pendingPayments() {
  return state.payments.filter((item) => item.status !== 'Pagado');
}

function adminPaymentRows(payments = state.payments, empty = null) {
  if (!payments.length) {
    return `<tr><td colspan="6"><div class="empty-state"><strong>${escapeHtml(empty?.title || 'No hay registros')}</strong>${escapeHtml(empty?.detail || 'Prueba con otro filtro.')}</div></td></tr>`;
  }
  return payments.map((item) => {
    const student = studentById(item.studentId);
    const phone = student?.phone;
    const normalizedPhone = normalizePhoneNumber(phone);
    const hasValidPhone = Boolean(normalizedPhone);
    const isPaid = item.status === 'Pagado';

    let actionMarkup = '';
    const abonoText = abonoSummary(item);
    const noPlanTag = (item.withoutPlan || (isSupabaseConnected && !student?.plan && !item.membershipId))
      ? '<small class="payment-abono">Sin plan asignado</small>'
      : '';
    if (isPaid) {
      actionMarkup = `<button class="table-action" type="button" data-receipt="${escapeHtml(item.id)}" aria-label="Comprobante de ${escapeHtml(item.student)}, ${escapeHtml(item.month)}">Comprobante</button>`;
    } else {
      const waButton = hasValidPhone
        ? `<button class="table-action" type="button" data-whatsapp-payment="${escapeHtml(item.id)}" aria-label="Recordar por WhatsApp a ${escapeHtml(item.student)}">Recordar por WhatsApp</button>`
        : `<button class="table-action is-disabled" type="button" disabled aria-disabled="true" title="Sin teléfono válido" aria-label="Sin teléfono válido para ${escapeHtml(item.student)}">Sin teléfono válido</button>`;
      actionMarkup = `
        <div class="table-actions-cell">
          <button class="table-action" type="button" data-register-for="${escapeHtml(item.studentId)}" data-payment-period="${escapeHtml(item.period)}" aria-label="Registrar pago de ${escapeHtml(item.student)}, ${escapeHtml(item.month)}">${abonoText ? 'Registrar abono' : 'Registrar'}</button>
          ${abonoText ? `<button class="table-action" type="button" data-receipt="${escapeHtml(item.id)}" aria-label="Abonos de ${escapeHtml(item.student)}, ${escapeHtml(item.month)}">Ver abonos</button>` : ''}
          ${waButton}
        </div>
      `;
    }

    return `
    <tr data-payment-row="${escapeHtml(item.id)}">
      <td data-label="Alumno"><div class="person-cell"><span class="avatar" aria-hidden="true">${escapeHtml(initials(item.student))}</span><span><strong>${escapeHtml(item.student)}</strong><small>${escapeHtml(item.studentId)}</small></span></div></td>
      <td data-label="Mes">${escapeHtml(item.month)}</td>
      <td data-label="Monto"><strong>Q ${escapeHtml(formatAmount(isPaid ? paidAmountOf(item) : item.amount))}</strong>${abonoText ? `<small class="payment-abono">${escapeHtml(abonoText)}</small>` : noPlanTag}</td>
      <td data-label="Método">${escapeHtml(abonoText ? `Abono · ${abonosMethodLabel(abonosOf(item))}` : item.method)}</td>
      <td data-label="Estado"><span class="status-pill ${item.status === 'Pagado' ? 'is-paid' : (paymentStatus(item) === 'En mora' ? 'is-mora' : 'is-due')}">${escapeHtml(paymentStatus(item))}</span></td>
      <td data-label="Acción">${actionMarkup}</td>
    </tr>
  `;
  }).join('');
}

let studentStatusFilter = 'active';
let studentSearchQuery = '';

function filteredAdminStudents(students = state.students, statusFilter = studentStatusFilter, query = studentSearchQuery) {
  const normQuery = (query || '').trim().toLowerCase();
  return students.filter((item) => {
    const itemStatus = studentLifecycleStatus(item);
    if (statusFilter === 'active' && itemStatus !== 'active') return false;
    if (statusFilter === 'suspended' && itemStatus !== 'suspended') return false;
    if (statusFilter === 'archived' && itemStatus !== 'archived') return false;
    if (normQuery && !`${item.name} ${item.id} ${item.phone || ''}`.toLowerCase().includes(normQuery)) return false;
    return true;
  });
}

// De golpe eran más de cien fichas por dibujar y por bajar con el dedo.
const STUDENT_ROWS_STEP = 30;
let studentRowsShown = STUDENT_ROWS_STEP;

function studentRows(students = null) {
  const list = students !== null ? students : filteredAdminStudents();
  if (!list.length) return '<tr><td colspan="5"><div class="empty-state"><strong>Sin coincidencias</strong>Revisa el filtro o el término de búsqueda.</div></td></tr>';
  const rest = list.length - studentRowsShown;
  return list.slice(0, studentRowsShown).map((student) => {
    const studentSt = studentLifecycleStatus(student);
    let statusMarkup = '';
    if (studentSt === 'suspended') {
      statusMarkup = '<span class="status-pill is-mora">Suspendido</span>';
    } else if (studentSt === 'archived') {
      statusMarkup = '<span class="status-pill is-archived">Archivado</span>';
    } else {
      // En modo conectado el estado sale de los mismos pagos que ve la pestaña Pagos
      // (antes una membresía activa salía «Al día» aquí y «Pendiente» allá).
      const hasPaidThisMonth = monthlyPaymentFor(student.id)?.status === 'Pagado';
      const status = isSupabaseConnected
        ? (student.plan ? studentPaymentStatus(student.id) : (hasPaidThisMonth ? 'Pagado · sin plan' : 'Sin plan'))
        : (student.paymentStatus || studentPaymentStatus(student.id));
      const pillClass = (status === 'Al día' || status === 'Pagado' || status === 'Pagado · sin plan')
        ? 'is-paid'
        : (status === 'En mora')
        ? 'is-mora'
        : (status === 'Pendiente')
        ? 'is-due'
        : 'is-undefined';
      statusMarkup = `<span class="status-pill ${pillClass}">${escapeHtml(status)}</span>`;
    }
    return `
    <tr class="${studentSt === 'archived' ? 'is-row-archived' : (studentSt === 'suspended' ? 'is-row-suspended' : '')}">
      <td data-label="Alumno"><div class="person-cell"><span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.id)}${student.level && student.level !== 'Sin nivel' ? ` · ${escapeHtml(student.level)}` : ''}${studentSt === 'suspended' ? ' · Suspendido' : (studentSt === 'archived' ? ' · Archivado' : '')}</small></span></div></td>
      <td data-label="Plan">${student.plan || !isSupabaseConnected ? `${escapeHtml(planForStudent(student.id).planName)}${planReviewTag(planForStudent(student.id))}` : '<span class="payment-meta">—</span>'}</td>
      <td data-label="Teléfono">${escapeHtml(student.phone)}</td>
      <td data-label="Estado">${statusMarkup}</td>
      <td data-label="Acción"><button class="table-action" type="button" data-student-detail="${escapeHtml(student.id)}" aria-label="Ver ficha de ${escapeHtml(student.name)}">Ver ficha</button></td>
    </tr>
  `;
  }).join('') + (rest > 0 ? `<tr class="more-row"><td colspan="5"><button class="button button--light" type="button" data-more-students>Ver ${Math.min(rest, STUDENT_ROWS_STEP)} más <span class="payment-meta">de ${rest}</span></button></td></tr>` : '');
}

function renderAttendanceAlertCards(alerts) {
  if (!alerts.length) {
    return `
      <article class="surface-card">
        <div class="empty-state">
          <strong>Sin alertas de inasistencia</strong>
          Todos los alumnos con registros recientes están al día o no cuentan con dos ausencias consecutivas comprobables.
        </div>
      </article>
    `;
  }
  return `
    <div class="attendance-followup-grid">
      ${alerts.map((item) => {
        const [s1, s2] = item.sessions;
        return `
          <article class="surface-card attendance-followup-card">
            <div class="attendance-card-header">
              <div class="person-cell">
                <span class="avatar" aria-hidden="true">${escapeHtml(initials(item.student.name))}</span>
                <div>
                  <strong>${escapeHtml(item.student.name)}</strong>
                  <small>${escapeHtml(item.student.id)}${item.isGuardian ? ` · Encargado: ${escapeHtml(item.guardian.name)}` : ' · Alumno adulto'}</small>
                </div>
              </div>
              <span class="status-pill is-mora">2 ausencias consecutivas</span>
            </div>
            <div class="attendance-card-body">
              <div class="attendance-card-field">
                <span class="payment-meta">Clases ausentes:</span>
                <ul class="attendance-missed-list">
                  <li><strong>${escapeHtml(s1.name)}</strong> · ${escapeHtml(s1.fullDateLabel || shortDate(s1.sessionDate))} · ${escapeHtml(s1.time)}</li>
                  <li><strong>${escapeHtml(s2.name)}</strong> · ${escapeHtml(s2.fullDateLabel || shortDate(s2.sessionDate))} · ${escapeHtml(s2.time)}</li>
                </ul>
              </div>
              <div class="attendance-card-field">
                <span class="payment-meta">${item.isGuardian ? 'Teléfono del encargado:' : 'Teléfono del alumno:'}</span>
                <strong>${escapeHtml(item.targetPhone || 'Sin registrar')}</strong>
              </div>
            </div>
            <div class="attendance-card-actions">
              ${item.isValidPhone
                ? `<button class="button button--red button--small" type="button" data-whatsapp-attendance="${escapeHtml(item.student.id)}" aria-label="Preguntar si todo está bien a ${escapeHtml(item.isGuardian ? item.guardian.name : item.student.name)}">Preguntar si todo está bien</button>`
                : `<button class="button button--light button--small is-disabled" type="button" disabled aria-disabled="true" title="Sin teléfono válido">Sin teléfono válido</button>`}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

// Clases de la semana con cuántos alumnos activos tiene inscritos cada una.
function hasAssignedTeachers() {
  return classData.some((item) => item.teacherId || (item.teacher && item.teacher !== 'Staff In Motion'));
}

function adminClassRows(classes) {
  return `<div class="class-rows">${classes.map((item) => {
    const count = rosterFor(item.id).length;
    const teacher = item.teacherId || (item.teacher && item.teacher !== 'Staff In Motion') ? item.teacher : 'Maestro por asignar';
    return `
    <button class="class-row" type="button" data-class-roster="${escapeHtml(item.id)}" aria-label="Ver los ${count} alumnos de ${escapeHtml(item.name)}, ${escapeHtml(item.fullDateLabel)} a las ${escapeHtml(item.time)}">
      <span class="class-row-when"><b>${escapeHtml(item.day)}</b>${escapeHtml(item.time)}</span>
      <span class="class-row-what"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(teacher)}</small></span>
      <span class="class-row-count"><b>${count}</b>alumno${count === 1 ? '' : 's'}</span>
    </button>`;
  }).join('')}</div>`;
}

function activeStudents() {
  return state.students.filter((item) => studentLifecycleStatus(item) === 'active');
}

// Lo que espera a administración, con lo más urgente arriba. Cada fila lleva a donde se resuelve.
function adminTasks() {
  const month = monthName(TODAY);
  const connected = isSupabaseConnected && !DEMO_MODE;
  const news = Number(feedbackCounts?.nuevo) || 0;
  const toOpen = connected ? studentsWithoutMonth(monthKey(TODAY)).length : 0;
  const withoutPlan = activeStudents().filter((item) => !item.plan).length;
  const neverIn = accessPeople().filter((person) => person.hasLogin && !person.entered).length;
  const lists = CLASS_LIST_ENABLED ? missingLists(scheduledClasses()).length : 0;
  return todoRows([
    news && { count: news, title: news === 1 ? 'Comentario nuevo' : 'Comentarios nuevos', detail: 'Lee y responde desde la bandeja', attrs: 'data-go="comentarios"' },
    toOpen && { count: toOpen, title: toOpen === 1 ? `Alumno sin mensualidad de ${month}` : `Alumnos sin mensualidad de ${month}`, detail: 'Abre los cobros del mes en Pagos', attrs: 'data-go="pagos"' },
    withoutPlan && { count: withoutPlan, title: withoutPlan === 1 ? 'Alumno sin plan' : 'Alumnos sin plan', detail: 'Sin plan no se registra su pago ni elige clases', attrs: 'data-go="datos"' },
    neverIn && { count: neverIn, title: neverIn === 1 ? 'Persona que nunca ha entrado' : 'Personas que nunca han entrado', detail: 'Mándales su acceso por WhatsApp', attrs: 'data-go="accesos"' },
    lists && { count: lists, title: lists === 1 ? 'Lista sin pasar esta semana' : 'Listas sin pasar esta semana', detail: 'Clases que ya terminaron y no tienen asistencia', attrs: 'data-go="asistencia"' }
  ]);
}

function adminStage(next) {
  const students = activeStudents();
  const people = accessPeople().filter((person) => person.role === 'student');
  const stats = [
    { value: students.length, label: 'alumnos activos', go: 'alumnos' },
    { value: students.filter((item) => item.plan).length, label: 'con plan cargado', go: 'datos' },
    people.length ? { value: people.filter((person) => person.entered).length, label: 'ya usan la app', go: 'accesos' } : null
  ].filter(Boolean);
  const count = next ? rosterFor(next.id).length : 0;
  const teacher = next && (next.teacherId || (next.teacher && next.teacher !== 'Staff In Motion')) ? next.teacher : 'Maestro por asignar';
  const firstName = isSupabaseConnected ? authenticatedProfile?.first_name : 'Majo';
  return stageFrame({
    hello: firstName ? `${greeting()}, ${firstName}` : greeting(),
    variant: 'waves',
    live: Boolean(next?.isOngoing),
    main: next
      ? stageClock(next, { verb: 'hay clase', meta: `${teacher} · ${count} alumno${count === 1 ? '' : 's'} en la lista` })
      : stageText({ when: 'La academia, en orden', title: 'No hay clases en el horario', text: 'Cuando el horario tenga clases, aquí verás la que sigue.' }),
    actions: `
        <button class="button button--red" type="button" data-open-payment>Registrar pago</button>
        <button class="button stage-ghost" type="button" data-open-student>Nuevo alumno</button>
        <div class="stage-stats">${stats.map((item) => `<button type="button" data-go="${item.go}"><b>${escapeHtml(item.value)}</b>${escapeHtml(item.label)}</button>`).join('')}</div>`
  });
}

function openClassRosterModal(classId) {
  const item = classData.find((entry) => entry.id === classId);
  if (!item) return;
  const roster = [...rosterFor(item.id)].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  openModal({
    title: item.name,
    eyebrow: `${WEEKDAY_SHORT[item.weekday]} ${item.time} · ${roster.length} inscrito${roster.length === 1 ? '' : 's'}`,
    body: roster.length
      ? `<div class="attendance-roster">${roster.map((student) => `
          <button class="student-check" type="button" data-student-detail="${escapeHtml(student.id)}">
            <span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span>
            <span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.id)} · ${escapeHtml(student.plan || 'Sin plan cargado')}</small></span>
            <span>Ver ficha</span>
          </button>`).join('')}</div>`
      : '<div class="empty-state"><strong>Sin alumnos inscritos</strong>Nadie tiene esta clase asignada todavía.</div>'
  });
}

function renderAdminHome() {
  const due = pendingPayments();
  const attendanceAlerts = ATTENDANCE_ENABLED ? detectConsecutiveAbsences() : [];
  const week = upcomingClasses(scheduledClasses());
  const tasks = adminTasks();
  const notice = analyticsNoticeCard();
  return `
    ${adminStage(week[0])}
    ${notice}
    ${tasks || !due.length ? `
    <section class="section">
      <div class="section-head"><div><h2>${tasks ? 'Por hacer' : 'Todo al día'}</h2><p>${tasks ? 'Toca una fila para resolverla.' : 'No hay pagos, planes ni listas pendientes.'}</p></div></div>
      ${tasks}
    </section>` : ''}
    ${ATTENDANCE_ENABLED ? `
    <section class="section">
      <div class="section-head">
        <div>
          <h2>Seguimiento de asistencia</h2>
          <p>${attendanceAlerts.length === 1 ? '1 alumno tiene dos ausencias consecutivas recientes.' : (attendanceAlerts.length ? `${attendanceAlerts.length} alumnos tienen dos ausencias consecutivas recientes.` : 'No hay alertas de inasistencia consecutiva en sesiones comprobables.')}</p>
        </div>
      </div>
      ${renderAttendanceAlertCards(attendanceAlerts)}
    </section>` : ''}
    ${due.length ? `
    <section class="section">
      <div class="section-head"><div><h2>Pagos por resolver</h2><p>${due.length > 5 ? `Los primeros 5 de ${due.length}.` : `${due.length === 1 ? '1 registro necesita' : `${due.length} registros necesitan`} seguimiento.`}</p></div><button class="text-button" type="button" data-go="pagos">Ver todos →</button></div>
      <div class="table-wrap table-wrap--stack table-wrap--payments"><table class="data-table"><thead><tr><th scope="col">Alumno</th><th scope="col">Mes</th><th scope="col">Monto</th><th scope="col">Método</th><th scope="col">Estado</th><th scope="col">Acción</th></tr></thead><tbody>${adminPaymentRows(due.slice(0, 5))}</tbody></table></div>
    </section>` : ''}
    ${adminBirthdaysSection()}
    <section class="section">
      <div class="section-head"><div><h2>Clases de la semana</h2><p>Toca una clase para ver a sus alumnos.</p></div></div>
      ${adminClassRows(week.slice(0, 4))}
      ${week.length > 4 ? `<details class="more-rows"><summary>Ver las otras ${week.length - 4}</summary>${adminClassRows(week.slice(4))}</details>` : ''}
    </section>
    ${notice ? '' : birthdayPromptCard()}
  `;
}

// ---- Accesos: quién ya entró a la app y a quién falta invitar ----
const ACCESS_IDLE_DAYS = 30;
let accessFilter = 'never';
let accessOpenLevel = null;

// Una fila por persona con cuenta de alumno o de maestro; la base solo dice cuándo entró.
function accessPeople() {
  if (!accessOverview) return [];
  const students = new Map(activeStudents().filter((item) => item.profileId).map((item) => [item.profileId, item]));
  const staff = new Map(staffProfiles.map((item) => [item.id, item]));
  return accessOverview.map((row) => {
    const person = row.role === 'student' ? students.get(row.profileId) : staff.get(row.profileId);
    if (!person || row.role === 'admin') return null;
    const seen = row.lastSeenAt ? new Date(row.lastSeenAt) : null;
    return {
      ...row,
      name: person.name,
      firstName: person.name.trim().split(/\s+/)[0],
      phone: person.phone || '',
      level: row.role === 'student' ? (person.level || 'Sin nivel') : 'Maestros',
      entered: Boolean(seen),
      idleDays: seen ? Math.max(0, -daysBetween(seen)) : null
    };
  }).filter(Boolean);
}

function accessGroup(person) {
  if (!person.hasLogin) return 'none';
  if (!person.entered) return 'never';
  return person.idleDays > ACCESS_IDLE_DAYS ? 'idle' : 'using';
}

function accessPersonDetail(person) {
  const invited = person.lastInvitedAt ? ` · Invitación enviada el ${shortDate(new Date(person.lastInvitedAt))}` : '';
  if (!person.hasLogin) return 'Todavía no tiene cuenta';
  if (!person.entered) return `Nunca ha entrado${invited}`;
  const when = person.idleDays === 0 ? 'Entró hoy' : person.idleDays === 1 ? 'Entró ayer' : `Entró hace ${person.idleDays} días`;
  return `${when}${invited}`;
}

function accessPersonRow(person) {
  const canInvite = person.hasLogin && normalizePhoneNumber(person.phone);
  return `
    <div class="access-row" data-access-row="${escapeHtml(person.profileId)}">
      <span class="access-name"><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml(accessPersonDetail(person))}</small></span>
      ${canInvite
        ? `<button class="table-action ${person.lastInvitedAt ? '' : 'is-strong'}" type="button" data-access-invite="${escapeHtml(person.profileId)}" aria-label="${person.entered ? 'Escribir' : 'Invitar'} a ${escapeHtml(person.name)} por WhatsApp">${person.entered ? 'Escribirle' : (person.lastInvitedAt ? 'Invitar otra vez' : 'Invitar')}</button>`
        : `<small class="access-none">${person.hasLogin ? 'Sin teléfono' : 'Sin cuenta'}</small>`}
    </div>`;
}

function renderAdminAccess() {
  if (!accessOverview) {
    return `
      <header class="page-heading"><div><p class="eyebrow">Accesos</p><h1>Quién ya<br/>entró.</h1></div></header>
      <div class="empty-state"><strong>${isSupabaseConnected ? 'Falta un paso en la base de datos' : 'Disponible con datos reales'}</strong>${isSupabaseConnected ? 'Esta pantalla se enciende al ejecutar la migración 021 en Supabase.' : 'En la demo no hay cuentas que invitar.'}</div>`;
  }
  const people = accessPeople();
  const students = people.filter((person) => person.role === 'student');
  const entered = students.filter((person) => person.entered).length;
  const counts = people.reduce((acc, person) => { const key = accessGroup(person); acc[key] = (acc[key] || 0) + 1; return acc; }, {});
  const filters = [['never', 'Nunca entraron'], ['idle', 'Dejaron de entrar'], ['using', 'La usan'], ['none', 'Sin cuenta']].filter(([key]) => counts[key] || key === 'never');
  if (!filters.some(([key]) => key === accessFilter)) accessFilter = 'never';
  const hints = {
    never: 'Abre un nivel e invita a cada quien: el mensaje de WhatsApp sale listo, con su contraseña nueva.',
    idle: `Llevan más de ${ACCESS_IDLE_DAYS} días sin abrir la app. Escríbeles que ya hay videos de su nivel.`,
    using: `Entraron en los últimos ${ACCESS_IDLE_DAYS} días.`,
    none: 'Se agregaron como alumnos, pero nadie les ha creado su cuenta para entrar.'
  };
  const levels = [...new Set(people.map((person) => person.level))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const groups = levels.map((level) => {
    const all = people.filter((person) => person.level === level);
    return { level, total: all.length, entered: all.filter((person) => person.entered).length, rows: all.filter((person) => accessGroup(person) === accessFilter).sort((a, b) => a.name.localeCompare(b.name, 'es')) };
  }).filter((group) => group.rows.length);
  const share = students.length ? Math.round((entered / students.length) * 100) : 0;
  return `
    <section class="stage stage--waves stage--number">
      <h1 class="stage-hello">Accesos a la app</h1>
      <div class="stage-main">
        <p class="stage-time">${entered}<small>de ${students.length}</small></p>
        <h2 class="stage-class">alumnos ya entraron</h2>
        <progress class="stage-progress" value="${entered}" max="${Math.max(1, students.length)}" aria-label="Alumnos que ya entraron">${share}%</progress>
      </div>
    </section>
    <section class="section">
      <div class="filter-row" role="group" aria-label="Ver personas">${filters.map(([key, label]) => `<button class="filter-chip ${accessFilter === key ? 'is-active' : ''}" type="button" aria-pressed="${accessFilter === key}" data-access-filter="${key}">${label} (${counts[key] || 0})</button>`).join('')}</div>
      <p class="quiet-line">${escapeHtml(hints[accessFilter])}</p>
      ${groups.length ? groups.map((group) => `
      <details class="access-group" data-access-level="${escapeHtml(group.level)}" ${accessOpenLevel === group.level || groups.length === 1 ? 'open' : ''}>
        <summary><span><strong>${escapeHtml(group.level)}</strong><small>${group.entered} de ${group.total} ya entraron</small></span><b>${group.rows.length}</b></summary>
        ${group.rows.map(accessPersonRow).join('')}
      </details>`).join('') : '<div class="empty-state"><strong>Nadie en esta lista</strong>¡Buen trabajo!</div>'}
    </section>`;
}

function accessLoginPhone(person) {
  const digits = String(person.loginPhone || person.phone).replace(/\D/g, '').slice(-8);
  return digits.length === 8 ? digits : '';
}

function accessMessage(person, password = '') {
  const phone = accessLoginPhone(person);
  const link = `${APP_PUBLIC_URL}${phone ? `#tel=${phone}` : ''}`;
  const shown = `${phone.slice(0, 4)}-${phone.slice(4)}`;
  const forTeacher = person.role === 'teacher';
  if (person.entered) {
    return `Hola, ${person.firstName} 👋 ${forTeacher ? 'En la app de In Motion ya puedes pasar lista y ver a tus alumnos de cada clase.' : 'En la app de In Motion hay videos de los pasos de tu nivel para que practiques en casa.'}\n\nEntra aquí: ${link}\n\nSi no recuerdas tu contraseña, respóndeme y te doy una nueva.`;
  }
  const intro = forTeacher
    ? 'Ya tienes tu app de In Motion: tu agenda, tus alumnos de cada clase y la lista de asistencia.'
    : 'Ya tienes tu app de In Motion: tus clases y videos de los pasos de tu nivel para practicar en casa.';
  return `Hola, ${person.firstName} 👋 ${intro}\n\nEntra aquí: ${link}\nTu usuario es tu teléfono: ${shown}\n${password ? `Tu contraseña temporal: ${password}\n\nAl entrar te pide crear la tuya.` : 'Tu contraseña es la que te enviamos antes. Si no la tienes, respóndeme y te doy una nueva.'}`;
}

// La fila que sigue en el mismo grupo: así se invita a todo un nivel sin volver a la lista.
function nextToInvite(person) {
  const group = accessGroup(person);
  const list = accessPeople()
    .filter((item) => item.level === person.level && accessGroup(item) === group && !item.lastInvitedAt && normalizePhoneNumber(item.phone))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return list.find((item) => item.profileId !== person.profileId && item.name.localeCompare(person.name, 'es') >= 0)
    || list.find((item) => item.profileId !== person.profileId) || null;
}

function openAccessInvite(profileId, { password = '', ready = false } = {}) {
  const person = accessPeople().find((item) => item.profileId === profileId);
  if (!person) return;
  accessOpenLevel = person.level;
  const showMessage = ready || person.entered;
  const message = showMessage ? accessMessage(person, password) : '';
  openModal({
    title: `${person.entered ? 'Escribir' : 'Invitar'} a ${person.firstName}`,
    eyebrow: `${person.level} · WhatsApp`,
    body: showMessage ? `
      <div class="whatsapp-preview-card">
        <p class="eyebrow">Mensaje para ${escapeHtml(person.name)}</p>
        <p class="whatsapp-preview-text">${escapeHtml(message)}</p>
      </div>
      <p class="modal-note">WhatsApp se abre con este mensaje escrito. Solo falta que lo envíes.</p>
      <div class="form-actions" id="accessInviteActions">
        <button class="button button--light" type="button" data-close-modal>Cerrar</button>
        <a class="button button--red" href="${escapeHtml(buildWhatsAppUrl(person.phone, message))}" target="_blank" rel="noopener noreferrer" data-access-sent="${escapeHtml(person.profileId)}">Abrir WhatsApp</a>
      </div>` : `
      <p class="modal-note">${escapeHtml(person.name)} nunca ha entrado a la app. Se crea una contraseña temporal y sale escrita en el mensaje; al entrar, la app le pide poner la suya. Si ya le habían dado otra, esa deja de funcionar.</p>
      <p class="payment-meta" id="accessInviteMessage" role="alert"></p>
      <div class="form-actions">
        <button class="button button--light" type="button" data-access-remind="${escapeHtml(person.profileId)}">Solo recordarle</button>
        <button class="button button--red" type="button" data-access-prepare="${escapeHtml(person.profileId)}">Crear contraseña y mensaje</button>
      </div>`
  });
}

async function prepareAccessInvite(button) {
  const profileId = button.dataset.accessPrepare;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparando…';
  try {
    const password = await resetPasswordForProfile(profileId);
    track('password_reset_by_admin');
    openAccessInvite(profileId, { password, ready: true });
  } catch (err) {
    button.disabled = false;
    button.textContent = label;
    const message = elements.modalBody.querySelector('#accessInviteMessage');
    if (message) message.textContent = friendlyError(err);
  }
}

// El enlace abre WhatsApp por su cuenta; aquí solo se anota la invitación y se ofrece la que sigue.
function noteAccessInvite(profileId) {
  const person = accessPeople().find((item) => item.profileId === profileId);
  if (!person) return;
  const next = nextToInvite(person);
  track('access_invite_sent', { kind: person.entered ? 'recordatorio' : 'primera', to_role: person.role });
  const row = accessOverview.find((item) => item.profileId === profileId);
  if (row) {
    row.lastInvitedAt = new Date().toISOString();
    row.inviteCount = (row.inviteCount || 0) + 1;
  }
  logAccessInvite(profileId).catch(() => showToast('No se anotó la invitación', 'El mensaje sí se abrió en WhatsApp. Revisa tu conexión.'));
  renderApp({ keepScroll: true });
  const actions = elements.modalBody.querySelector('#accessInviteActions');
  if (actions) {
    actions.previousElementSibling.textContent = `Anotado: ${person.firstName} ya tiene su mensaje. ${next ? `Sigue ${next.name}, de ${next.level}.` : 'No queda nadie más por invitar en este grupo.'}`;
    actions.innerHTML = `
        <button class="button button--light" type="button" data-close-modal>${next ? 'Terminar' : 'Listo'}</button>
        ${next ? `<button class="button button--red" type="button" data-access-invite="${escapeHtml(next.profileId)}">Seguir con ${escapeHtml(next.firstName)}</button>` : ''}`;
  }
}

function renderAdminStudents() {
  const currentFilter = studentStatusFilter || 'active';
  const filtered = filteredAdminStudents(state.students, currentFilter, studentSearchQuery);
  const totalInFilter = state.students.filter((s) => {
    const st = studentLifecycleStatus(s);
    if (currentFilter === 'active') return st === 'active';
    if (currentFilter === 'suspended') return st === 'suspended';
    if (currentFilter === 'archived') return st === 'archived';
    return true;
  }).length;
  const filterCountText = studentSearchQuery.trim()
    ? `${filtered.length} de ${totalInFilter} alumnos.`
    : `${filtered.length} alumno${filtered.length === 1 ? '' : 's'}.`;

  return `
    <header class="page-heading">
      <div><p class="eyebrow">Base de alumnos</p><h1>Personas,<br/>no expedientes.</h1><p>${DEMO_MODE ? 'Datos ficticios para validar la experiencia de gestión.' : 'Alumnos registrados en la academia.'}</p></div>
      <div class="heading-actions">
        <button class="button button--light" type="button" data-admin-export="students">Exportar CSV ⤓</button>
        <button class="button button--light" type="button" data-go="datos">Completar datos</button>
        <button class="button button--red" type="button" data-open-student>+ Nuevo alumno</button>
      </div>
    </header>
    <div class="filter-row" id="studentStatusFilters" role="group" aria-label="Filtrar alumnos por estado">
      <button class="filter-chip ${currentFilter === 'active' ? 'is-active' : ''}" type="button" aria-pressed="${currentFilter === 'active'}" data-student-filter="active">Activos</button>
      <button class="filter-chip ${currentFilter === 'suspended' ? 'is-active' : ''}" type="button" aria-pressed="${currentFilter === 'suspended'}" data-student-filter="suspended">Suspendidos</button>
      <button class="filter-chip ${currentFilter === 'archived' ? 'is-active' : ''}" type="button" aria-pressed="${currentFilter === 'archived'}" data-student-filter="archived">Archivados</button>
      <button class="filter-chip ${currentFilter === 'all' ? 'is-active' : ''}" type="button" aria-pressed="${currentFilter === 'all'}" data-student-filter="all">Todos</button>
    </div>
    <div class="section-head">
      <label class="search-box">
        <span aria-hidden="true">⌕</span>
        <span class="sr-only">Buscar alumno por nombre, carné o teléfono</span>
        <input id="studentSearch" type="search" placeholder="Buscar alumno" autocomplete="off" value="${escapeHtml(studentSearchQuery)}" />
      </label>
      <span class="tag" id="studentCountTag">${escapeHtml(state.students.length)} registros totales</span>
    </div>
    <p class="payment-meta" id="studentSearchStatus" role="status">${escapeHtml(filterCountText)}</p>
    <div class="table-wrap table-wrap--stack table-wrap--people">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Alumno</th>
            <th scope="col">Plan</th>
            <th scope="col">Teléfono</th>
            <th scope="col">Estado</th>
            <th scope="col">Acción</th>
          </tr>
        </thead>
        <tbody id="studentTableBody">${studentRows(filtered)}</tbody>
      </table>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Completar datos: lo que antes pedíamos en el Excel «datos para la academia»
// (plan, clase del Dancer/Weekend, pago del mes, apellido, maestros y staff), lleno
// desde la app. Cada fila guarda sola; lo que no se toca no se escribe.
// ---------------------------------------------------------------------------

let academyDataTab = 'alumnos';
let academyDataFilter = 'missing';
let academyDataQuery = '';
const academyDataDrafts = new Map();
const academyDataSaved = new Set();
const academyDataSaving = new Set();
let staffProfiles = [];

function addMonths(period, count) {
  const [year, month] = period.split('-').map(Number);
  const date = new Date(year, month - 1 + count, 1);
  return monthKey(date);
}

function periodName(period) {
  const [year, month] = period.split('-').map(Number);
  const name = monthName(new Date(year, month - 1, 1));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function singleClassPlan(planId) {
  return PLAN_CLASS_RULES[planId]?.maxGroups === 1;
}

function classGroupLabel(group) {
  const days = [...new Set(group.weekdays)].map((day) => WEEKDAY_SHORT[day].toLowerCase()).join(' y ');
  return `${group.name.replace(' Salsa y Bachata', '')} · ${days} ${group.time}`;
}

// Busca si un monto exacto corresponde a un único plan del catálogo.
function suggestedPlanForAmount(amount) {
  const target = toCents(amount);
  if (!Number.isFinite(target) || target <= 0) return null;
  const matches = membershipPlans.filter((plan) => Number.isFinite(plan.price) && toCents(plan.price) === target);
  return matches.length === 1 ? matches[0] : null;
}

// Pago ya registrado para un alumno sin plan (prioriza el mes actual, luego el más reciente).
function paidInfoForAcademyData(studentId) {
  const current = monthKey(TODAY);
  const candidates = state.payments
    .filter((item) => item.studentId === studentId && paidAmountOf(item) > 0)
    .sort((a, b) => (a.period === current ? -1 : b.period === current ? 1 : String(b.period).localeCompare(String(a.period))));
  const pay = candidates[0];
  if (!pay) return null;
  const totalPaid = paidAmountOf(pay);
  const matchedPlan = suggestedPlanForAmount(totalPaid);
  const paidOtherMonths = state.payments.some((item) => item.studentId === studentId && item.period !== pay.period && paidAmountOf(item) > 0);
  const isPromoAmount = sameAmount(totalPaid, SCHEDULE_FEES.newStudentFirstMonth) && !paidOtherMonths;
  return { period: pay.period, totalPaid, matchedPlan, isPromoAmount };
}

function academyDataInitial(student) {
  const gone = studentLifecycleStatus(student) !== 'active';
  const plan = membershipPlans.find((item) => item.planName === student.plan);
  const planId = gone ? 'gone' : (plan?.id || '');
  const group = plan && singleClassPlan(plan.id)
    ? planClassGroups(plan).find((item) => item.classIds.every((id) => (student.classIds || []).includes(id)))
    : null;
  const current = monthKey(TODAY);
  const paidThrough = state.payments
    .filter((item) => item.studentId === student.id && item.status === 'Pagado' && item.period >= current)
    .map((item) => item.period)
    .sort()
    .pop() || '';
  const memCurrent = (student.memberships || []).find((m) => (m.period === current || m.start_date?.slice(0, 7) === current) && m.status !== 'cancelled');
  const isPromo = Boolean(memCurrent && sameAmount(memCurrent.price, SCHEDULE_FEES.newStudentFirstMonth));
  return { lastName: student.lastName || '', planId, groupKey: group?.key || '', paidThrough, isPromo };
}

function academyDataDraft(student) {
  return academyDataDrafts.get(student.id) || academyDataInitial(student);
}

function academyDataDirty(student) {
  const draft = academyDataDrafts.get(student.id);
  if (!draft) return false;
  const initial = academyDataInitial(student);
  return draft.lastName.trim() !== initial.lastName
    || draft.planId !== initial.planId
    || (singleClassPlan(draft.planId) && draft.groupKey !== initial.groupKey)
    || draft.paidThrough !== initial.paidThrough
    || Boolean(draft.isPromo) !== Boolean(initial.isPromo);
}

function academyDataMissing(student) {
  return studentLifecycleStatus(student) === 'active' && !student.plan;
}

function academyDataList() {
  const query = academyDataQuery.trim().toLowerCase();
  return state.students
    .filter((student) => {
      if (academyDataFilter === 'missing' && !academyDataMissing(student) && !academyDataSaved.has(student.id) && !academyDataDrafts.has(student.id)) return false;
      if (query && !`${student.name} ${student.id} ${student.phone || ''}`.toLowerCase().includes(query)) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function academyDataRow(student) {
  const draft = academyDataDraft(student);
  const id = escapeHtml(student.id);
  const firstName = student.firstName || student.name;
  const current = monthKey(TODAY);
  const plan = membershipPlans.find((item) => item.id === draft.planId);
  const minPaid = academyDataInitial(student).paidThrough;
  const payOptions = [['', `Debe ${periodName(current)}`], [current, `Pagó ${periodName(current)}`], [addMonths(current, 1), `Pagó hasta ${periodName(addMonths(current, 1)).slice(0, 3).toLowerCase()}.`], [addMonths(current, 2), `Pagó hasta ${periodName(addMonths(current, 2)).slice(0, 3).toLowerCase()}.`]];
  const paidInfo = !student.plan ? paidInfoForAcademyData(student.id) : null;
  const paidHint = paidInfo
    ? `<small class="data-entry-hint">Pagó Q ${escapeHtml(formatAmount(paidInfo.totalPaid))} en ${escapeHtml(periodName(paidInfo.period).slice(0, 3).toLowerCase())}.${paidInfo.isPromoAmount ? ' · ¿Promo Q250?' : ''}</small>`
    : '';
  const planSuggestion = paidInfo?.matchedPlan && !draft.planId
    ? `<button class="quick-fill-btn" type="button" data-dd-apply-plan="${id}" data-plan-id="${escapeHtml(paidInfo.matchedPlan.id)}">Usar ${escapeHtml(paidInfo.matchedPlan.planName)}</button>`
    : '';
  const showPromoCheck = Boolean(plan && !student.plan && (paidInfo?.isPromoAmount || (!paidInfo && isNewStudentForPromo(student.id))));
  const promoCheck = showPromoCheck
    ? `<label class="data-entry-promo"><input type="checkbox" data-dd-field="isPromo" data-dd-id="${id}" ${draft.isPromo ? 'checked' : ''} /> <span>Promo Q ${escapeHtml(formatAmount(SCHEDULE_FEES.newStudentFirstMonth))} (1er mes)</span></label>`
    : '';
  let classCell = '<span class="payment-meta">—</span>';
  if (plan && singleClassPlan(plan.id)) {
    classCell = `<select class="data-entry-select" data-dd-field="groupKey" data-dd-id="${id}" aria-label="Clase de ${escapeHtml(firstName)}">
      <option value="">${plan.id === 'weekend' ? 'Elige el día' : 'Elige su clase'}</option>
      ${planClassGroups(plan).map((group) => `<option value="${escapeHtml(group.key)}" ${draft.groupKey === group.key ? 'selected' : ''}>${escapeHtml(classGroupLabel(group))}</option>`).join('')}
    </select>`;
  } else if (plan) {
    classCell = '<span class="payment-meta">Las elige el alumno en la app</span>';
  }
  const saving = academyDataSaving.has(student.id);
  const dirty = academyDataDirty(student);
  const action = saving
    ? '<span class="payment-meta">Guardando…</span>'
    : (dirty
      ? `<button class="button button--red button--small" type="button" data-dd-save="${id}">Guardar</button>`
      : (academyDataSaved.has(student.id) ? '<span class="status-pill is-paid">Guardado</span>' : '<span class="payment-meta">Sin cambios</span>'));
  return `
    <tr data-dd-row="${id}" class="${dirty ? 'is-row-dirty' : ''}">
      <td data-label="Alumno">
        <div class="person-cell"><span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><span><strong>${escapeHtml(firstName)}</strong><small>${escapeHtml(student.phone)}${student.level && student.level !== 'Sin nivel' ? ` · ${escapeHtml(student.level)}` : ''}</small>${paidHint}</span></div>
        <input class="data-entry-input" data-dd-field="lastName" data-dd-id="${id}" value="${escapeHtml(draft.lastName)}" placeholder="Apellido" autocomplete="off" aria-label="Apellido de ${escapeHtml(firstName)}" />
      </td>
      <td data-label="Plan">
        <select class="data-entry-select" data-dd-field="planId" data-dd-id="${id}" aria-label="Plan de ${escapeHtml(firstName)}">
          <option value="">Elige plan</option>
          ${membershipPlans.map((item) => `<option value="${escapeHtml(item.id)}" ${draft.planId === item.id ? 'selected' : ''}>${escapeHtml(item.planName)} · Q${escapeHtml(item.price)}</option>`).join('')}
          <option value="gone" ${draft.planId === 'gone' ? 'selected' : ''}>Ya no viene</option>
        </select>
        ${planSuggestion}
        ${promoCheck}
      </td>
      <td data-label="Clase">${classCell}</td>
      <td data-label="Pago">
        <select class="data-entry-select" data-dd-field="paidThrough" data-dd-id="${id}" aria-label="Pago de ${escapeHtml(firstName)}" ${plan ? '' : 'disabled'}>
          ${payOptions.map(([value, label]) => `<option value="${value}" ${draft.paidThrough === value ? 'selected' : ''} ${value < minPaid ? 'disabled' : ''}>${escapeHtml(label)}</option>`).join('')}
        </select>
      </td>
      <td data-label="Guardar">${action}</td>
    </tr>
  `;
}

// De 20 en 20: con todos los alumnos a la vez, en el teléfono eran más de 30 pantallas.
const ACADEMY_DATA_STEP = 20;
let academyDataShown = ACADEMY_DATA_STEP;

function academyDataRows() {
  const list = academyDataList();
  if (!list.length) {
    return academyDataFilter === 'missing' && !academyDataQuery.trim()
      ? '<tr><td colspan="5"><div class="empty-state"><strong>Todos tienen plan</strong>No queda ningún alumno activo sin plan. Mira «Todos» para cambiar otro dato.</div></td></tr>'
      : '<tr><td colspan="5"><div class="empty-state"><strong>Sin coincidencias</strong>Revisa el filtro o el nombre que buscaste.</div></td></tr>';
  }
  // Una fila con cambios sin guardar nunca queda escondida: «Guardar todo» también la guarda.
  const shown = list.reduce((last, student, index) => (academyDataDrafts.has(student.id) ? Math.max(last, index + 1) : last), academyDataShown);
  const rest = list.length - shown;
  return list.slice(0, shown).map(academyDataRow).join('')
    + (rest > 0 ? `<tr class="more-row"><td colspan="5"><button class="button button--light" type="button" data-dd-more>Ver ${Math.min(rest, ACADEMY_DATA_STEP)} más <span class="payment-meta">de ${rest}</span></button></td></tr>` : '');
}

function academyDataSuggestable() {
  return academyDataList().filter((student) => {
    if (student.plan) return false;
    const draft = academyDataDraft(student);
    if (draft.planId) return false;
    return Boolean(paidInfoForAcademyData(student.id)?.matchedPlan);
  });
}

function applyAcademyDataSuggestedPlans() {
  const targets = academyDataSuggestable();
  if (!targets.length) return;
  for (const student of targets) {
    const info = paidInfoForAcademyData(student.id);
    if (!info?.matchedPlan) continue;
    const draft = { ...academyDataDraft(student), planId: info.matchedPlan.id };
    academyDataDrafts.set(student.id, draft);
    academyDataSaved.delete(student.id);
  }
  refreshAcademyDataView();
  showToast('Planes sugeridos', `Se propuso el plan a ${targets.length} ${targets.length === 1 ? 'alumno' : 'alumnos'} según lo que pagaron. Revisa y guarda.`);
}

function academyDataSummary() {
  const active = state.students.filter((student) => studentLifecycleStatus(student) === 'active');
  const withPlan = active.filter((student) => student.plan).length;
  const paidWithoutPlan = active.filter((student) => !student.plan && state.payments.some((pay) => pay.studentId === student.id && paidAmountOf(pay) > 0)).length;
  const dirty = state.students.filter(academyDataDirty).length;
  return { active: active.length, withPlan, paidWithoutPlan, dirty };
}

function academyDataProgressText(withPlan, active, paidWithoutPlan = 0) {
  const base = `${withPlan} de ${active} alumnos activos tienen plan.`;
  const extra = paidWithoutPlan ? ` ${paidWithoutPlan} ${paidWithoutPlan === 1 ? 'ya tiene pago' : 'ya tienen pagos'} sin plan asignado.` : '';
  return `${base}${extra} El pago se marca de este mes en adelante; los meses anteriores no se cargan.`;
}

function academyDataBar() {
  const { dirty } = academyDataSummary();
  if (!dirty) return '';
  return `<div class="data-entry-bar" role="status"><span>${dirty === 1 ? '1 alumno con cambios sin guardar' : `${escapeHtml(dirty)} alumnos con cambios sin guardar`}</span><button class="button button--red button--small" type="button" data-dd-save-all ${academyDataSaving.size ? 'disabled' : ''}>Guardar todo</button></div>`;
}

function renderAcademyDataStudents() {
  const { active, withPlan, paidWithoutPlan } = academyDataSummary();
  const suggestCount = academyDataSuggestable().length;
  return `
    <p class="payment-meta" id="academyDataProgress">${escapeHtml(academyDataProgressText(withPlan, active, paidWithoutPlan))}</p>
    <div class="filter-row data-entry-filters" role="group" aria-label="Qué alumnos mostrar">
      <button class="filter-chip ${academyDataFilter === 'missing' ? 'is-active' : ''}" type="button" aria-pressed="${academyDataFilter === 'missing'}" data-dd-filter="missing">Sin plan</button>
      <button class="filter-chip ${academyDataFilter === 'all' ? 'is-active' : ''}" type="button" aria-pressed="${academyDataFilter === 'all'}" data-dd-filter="all">Todos</button>
      ${suggestCount ? `<button class="button button--light button--small" type="button" data-dd-suggest-plans>Sugerir ${suggestCount} ${suggestCount === 1 ? 'plan' : 'planes'} por monto pagado</button>` : ''}
    </div>
    <div class="section-head">
      <label class="search-box">
        <span aria-hidden="true">⌕</span>
        <span class="sr-only">Buscar alumno por nombre o teléfono</span>
        <input id="academyDataSearch" type="search" placeholder="Buscar alumno" autocomplete="off" value="${escapeHtml(academyDataQuery)}" />
      </label>
    </div>
    <div class="table-wrap table-wrap--stack data-entry-table">
      <table class="data-table">
        <thead><tr><th scope="col">Alumno y apellido</th><th scope="col">Plan</th><th scope="col">Clase (Dancer y Weekend)</th><th scope="col">Pago</th><th scope="col"><span class="sr-only">Guardar</span></th></tr></thead>
        <tbody id="academyDataBody">${academyDataRows()}</tbody>
      </table>
    </div>
    <div id="academyDataBar">${academyDataBar()}</div>
  `;
}

function staffRoleLabel(role) {
  return role === 'admin' ? 'Administración' : 'Maestro';
}

function renderAcademyDataStaff() {
  const groups = planClassGroups({ id: 'full' });
  const teacherOptions = (selectedId) => `<option value="">Por asignar</option>${staffProfiles.map((person) => `<option value="${escapeHtml(person.id)}" ${person.id === selectedId ? 'selected' : ''}>${escapeHtml(person.name)}</option>`).join('')}`;
  return `
    <section class="section">
      <div class="section-head"><div><h2>Equipo</h2><p>Maestros y personal de la academia. Su usuario para entrar a la app se crea aparte.</p></div><button class="button button--red button--small" type="button" data-open-staff>+ Agregar maestro o staff</button></div>
      <div class="table-wrap table-wrap--stack">
        <table class="data-table">
          <thead><tr><th scope="col">Nombre</th><th scope="col">Rol</th><th scope="col">Teléfono</th><th scope="col">Correo</th><th scope="col">Cumpleaños</th><th scope="col">Acceso a la app</th></tr></thead>
          <tbody>${staffProfiles.length ? staffProfiles.map((person) => `
            <tr>
              <td data-label="Nombre"><div class="person-cell"><span class="avatar" aria-hidden="true">${escapeHtml(initials(person.name))}</span><strong>${escapeHtml(person.name)}</strong></div></td>
              <td data-label="Rol">${escapeHtml(staffRoleLabel(person.role))}</td>
              <td data-label="Teléfono">${escapeHtml(person.phone || '—')}</td>
              <td data-label="Correo">${escapeHtml(person.email || '—')}</td>
              <td data-label="Cumpleaños">${person.birthDate ? escapeHtml(birthdayLabel(person.birthDate)) : '<span class="status-pill is-undefined">Falta</span>'}</td>
              <td data-label="Acceso a la app">${person.hasLogin ? '<span class="status-pill is-paid">Tiene usuario</span>' : '<span class="status-pill is-undefined">Falta crear usuario</span>'}</td>
            </tr>`).join('') : '<tr><td colspan="6"><div class="empty-state"><strong>Sin equipo cargado</strong>Agrega a los maestros para poder asignarles sus clases.</div></td></tr>'}</tbody>
        </table>
      </div>
    </section>
    <section class="section">
      <div class="section-head"><div><h2>Maestro de cada clase</h2><p>Se guarda al elegirlo y aparece en el horario de los alumnos.</p></div></div>
      <div class="table-wrap table-wrap--stack">
        <table class="data-table">
          <thead><tr><th scope="col">Clase</th><th scope="col">Días y hora</th><th scope="col">Maestro</th></tr></thead>
          <tbody>${groups.map((group) => {
            const first = classData.find((item) => item.id === group.classIds[0]);
            return `
            <tr>
              <td data-label="Clase"><strong>${escapeHtml(group.name)}</strong></td>
              <td data-label="Días y hora">${escapeHtml(classGroupLabel(group).split(' · ').pop())}</td>
              <td data-label="Maestro"><select class="data-entry-select" data-assign-teacher="${escapeHtml(group.classIds.join(','))}" aria-label="Maestro de ${escapeHtml(group.name)}" ${isSupabaseConnected ? '' : 'disabled'}>${teacherOptions(first?.teacherId || '')}</select></td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderAdminAcademyData() {
  return `
    <header class="page-heading">
      <div><p class="eyebrow">Datos de la academia</p><h1>Completar<br/>datos.</h1><p>Lo que antes pedíamos en el Excel, directo aquí: plan, clase, pago, apellido y maestros. Cada fila se guarda sola.</p></div>
    </header>
    <div class="filter-row" role="tablist" aria-label="Qué datos completar">
      <button class="filter-chip ${academyDataTab === 'alumnos' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${academyDataTab === 'alumnos'}" data-dd-tab="alumnos">Alumnos</button>
      <button class="filter-chip ${academyDataTab === 'equipo' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${academyDataTab === 'equipo'}" data-dd-tab="equipo">Maestros y staff</button>
    </div>
    ${DEMO_MODE || !isSupabaseConnected ? '<p class="modal-note">En la demo los cambios no se guardan.</p>' : ''}
    <div id="academyDataPanel">${academyDataTab === 'alumnos' ? renderAcademyDataStudents() : renderAcademyDataStaff()}</div>
  `;
}

function refreshAcademyDataView() {
  const body = elements.content.querySelector('#academyDataBody');
  if (!body) return;
  body.innerHTML = academyDataRows();
  const { active, withPlan, paidWithoutPlan } = academyDataSummary();
  const progress = elements.content.querySelector('#academyDataProgress');
  if (progress) progress.textContent = academyDataProgressText(withPlan, active, paidWithoutPlan);
  const suggestBtn = elements.content.querySelector('[data-dd-suggest-plans]');
  const suggestCount = academyDataSuggestable().length;
  if (suggestBtn) {
    suggestBtn.hidden = !suggestCount;
    suggestBtn.textContent = `Sugerir ${suggestCount} ${suggestCount === 1 ? 'plan' : 'planes'} por monto pagado`;
  }
  elements.content.querySelector('#academyDataBar').innerHTML = academyDataBar();
}

function refreshAcademyDataRow(studentId) {
  const row = elements.content.querySelector(`[data-dd-row="${CSS.escape(studentId)}"]`);
  const student = studentById(studentId);
  if (row && student) row.outerHTML = academyDataRow(student);
  const bar = elements.content.querySelector('#academyDataBar');
  if (bar) bar.innerHTML = academyDataBar();
  const suggestBtn = elements.content.querySelector('[data-dd-suggest-plans]');
  if (suggestBtn) {
    const suggestCount = academyDataSuggestable().length;
    suggestBtn.hidden = !suggestCount;
    suggestBtn.textContent = `Sugerir ${suggestCount} ${suggestCount === 1 ? 'plan' : 'planes'} por monto pagado`;
  }
}

function handleAcademyDataChange(field) {
  const student = studentById(field.dataset.ddId);
  if (!student) return;
  const val = field.type === 'checkbox' ? field.checked : field.value;
  const draft = { ...academyDataDraft(student), [field.dataset.ddField]: val };
  if (field.dataset.ddField === 'planId') {
    if (!singleClassPlan(draft.planId)) draft.groupKey = academyDataInitial(student).groupKey;
    if (draft.planId === 'gone' || !draft.planId) {
      draft.paidThrough = academyDataInitial(student).paidThrough;
      draft.isPromo = false;
    } else if (!student.plan && !academyDataDrafts.get(student.id)) {
      draft.isPromo = Boolean(paidInfoForAcademyData(student.id)?.isPromoAmount);
    }
  }
  academyDataDrafts.set(student.id, draft);
  academyDataSaved.delete(student.id);
  if (field.dataset.ddField !== 'lastName') {
    refreshAcademyDataRow(student.id);
    elements.content.querySelector(`[data-dd-row="${CSS.escape(student.id)}"] [data-dd-field="${field.dataset.ddField}"]`)?.focus();
  } else {
    // Al escribir el apellido no se redibuja la fila: se perdería el cursor.
    const row = field.closest('[data-dd-row]');
    const cell = row?.querySelector('td[data-label="Guardar"]');
    if (cell && academyDataDirty(student) && !cell.querySelector('[data-dd-save]')) cell.innerHTML = `<button class="button button--red button--small" type="button" data-dd-save="${escapeHtml(student.id)}">Guardar</button>`;
    row?.classList.toggle('is-row-dirty', academyDataDirty(student));
    const bar = elements.content.querySelector('#academyDataBar');
    if (bar) bar.innerHTML = academyDataBar();
  }
}

function academyDataPayload(student) {
  const initial = academyDataInitial(student);
  const draft = academyDataDraft(student);
  const payload = { studentCardId: student.id };
  const current = monthKey(TODAY);
  if (draft.lastName.trim() !== initial.lastName) payload.lastName = draft.lastName.trim();
  if (draft.planId === 'gone') {
    if (initial.planId !== 'gone') payload.active = false;
    return payload;
  }
  if (initial.planId === 'gone') payload.active = true;
  const plan = membershipPlans.find((item) => item.id === draft.planId);
  if (!plan) return payload;
  const paidInfo = !student.plan ? paidInfoForAcademyData(student.id) : null;
  payload.planName = plan.planName;
  payload.planPrice = draft.isPromo ? SCHEDULE_FEES.newStudentFirstMonth : plan.price;
  payload.isPromo = Boolean(draft.isPromo);
  if (draft.planId !== initial.planId || Boolean(draft.isPromo) !== Boolean(initial.isPromo)) {
    payload.planPeriod = (draft.isPromo && paidInfo?.period) ? paidInfo.period : current;
  }
  if (singleClassPlan(plan.id) && draft.groupKey && draft.groupKey !== initial.groupKey) {
    payload.classIds = planClassGroups(plan).find((group) => group.key === draft.groupKey)?.classIds;
  }
  if (draft.paidThrough && draft.paidThrough > initial.paidThrough) {
    payload.paidPeriods = [];
    for (let period = current; period <= draft.paidThrough; period = addMonths(period, 1)) payload.paidPeriods.push(period);
  }
  return payload;
}

async function saveAcademyDataRow(studentId, { reload = true } = {}) {
  const student = studentById(studentId);
  if (!student || !academyDataDirty(student) || academyDataSaving.has(studentId)) return true;
  if (!isSupabaseConnected) {
    showToast('Modo demostración', 'En la demo los cambios no se guardan.');
    return false;
  }
  academyDataSaving.add(studentId);
  refreshAcademyDataRow(studentId);
  try {
    const payload = academyDataPayload(student);
    await saveStudentAcademyData(payload);
    if (payload.paidPeriods?.length) {
      track('payment_registered', { source: 'completar_datos', count: payload.paidPeriods.length });
    }
    academyDataDrafts.delete(studentId);
    academyDataSaved.add(studentId);
    return true;
  } catch (err) {
    showToast(`No se guardó ${student.firstName || student.name}`, err.message);
    return false;
  } finally {
    academyDataSaving.delete(studentId);
    if (reload) {
      await loadRemoteData().catch((err) => showToast('No se pudo actualizar la lista', err.message));
      refreshAcademyDataView();
    }
  }
}

async function saveAllAcademyData() {
  const pending = state.students.filter(academyDataDirty).map((student) => student.id);
  let saved = 0;
  for (const id of pending) {
    if (await saveAcademyDataRow(id, { reload: false })) saved += 1;
  }
  await loadRemoteData().catch((err) => showToast('No se pudo actualizar la lista', err.message));
  refreshAcademyDataView();
  if (saved) showToast('Datos guardados', saved === 1 ? 'Se guardó 1 alumno.' : `Se guardaron ${saved} alumnos.`);
}

async function handleAssignTeacher(select) {
  const person = staffProfiles.find((item) => item.id === select.value);
  select.disabled = true;
  try {
    await assignRemoteTeacher({ classIds: select.dataset.assignTeacher.split(','), teacherId: person?.id || null, teacherName: person?.name || null });
    await loadRemoteData();
    showToast('Maestro asignado', person ? `${person.name} queda a cargo de la clase.` : 'La clase queda por asignar.');
  } catch (err) {
    showToast('No se guardó el maestro', err.message);
  } finally {
    select.disabled = false;
  }
}

function openStaffModal() {
  openModal({
    title: 'Agregar maestro o staff',
    eyebrow: 'Completar datos',
    body: `
      <form id="staffForm">
        <div class="form-grid">
          <label class="field"><span>Nombre</span><input name="firstName" required autocomplete="off" /></label>
          <label class="field"><span>Apellido</span><input name="lastName" autocomplete="off" /></label>
          <label class="field"><span>Teléfono</span><input name="phone" inputmode="tel" placeholder="5555-0000" /></label>
          <label class="field"><span>Correo</span><input name="email" type="email" placeholder="Opcional" /></label>
          <label class="field field--wide"><span>Rol</span><select name="role"><option value="teacher">Maestro</option><option value="admin">Administración o recepción</option></select></label>
        </div>
        <p class="modal-note">Queda en la lista para asignarle clases. Su usuario para entrar a la app se crea aparte.</p>
        <p class="payment-meta" id="staffFormMessage" role="status"></p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="submit">Agregar</button></div>
      </form>
    `
  });
}

async function handleStaffSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  const message = form.querySelector('#staffFormMessage');
  if (!isSupabaseConnected) {
    message.textContent = 'En la demo los cambios no se guardan.';
    return;
  }
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    await createRemoteStaff({ firstName: data.firstName.trim(), lastName: data.lastName.trim(), phone: data.phone.trim(), email: data.email.trim(), role: data.role });
    track('staff_created', { role: data.role });
    await loadRemoteData();
    closeModal();
    showToast('Agregado al equipo', `${data.firstName.trim()} ya se puede asignar a sus clases.`);
    renderApp();
  } catch (err) {
    message.textContent = err.message;
    submit.disabled = false;
  }
}

// Alumnos activos con plan que todavía no tienen la mensualidad del mes creada.
// Sin ella no se puede registrar su pago ni aparecen como pendientes.
function studentsWithoutMonth(period = monthKey(TODAY)) {
  return state.students.filter((item) => item.status === 'active' && item.plan
    && !state.payments.some((payment) => payment.studentId === item.id && payment.period === period));
}

function monthOpenNotice() {
  if (DEMO_MODE || !isSupabaseConnected || studentPreviewId) return '';
  const period = monthKey(TODAY);
  const missing = studentsWithoutMonth(period);
  if (!missing.length) return '';
  const month = monthName(TODAY);
  return `
    <section class="section">
      <article class="surface-card admin-notice">
        <p class="eyebrow">Cobros de ${escapeHtml(month)}</p>
        <h2>${missing.length === 1 ? '1 alumno no tiene' : `${escapeHtml(missing.length)} alumnos no tienen`} su mensualidad de ${escapeHtml(month)}</h2>
        <p class="payment-meta">Ábrelas para registrar sus pagos y ver quién debe. Cada alumno activo recibe la mensualidad de su último plan, con vencimiento el ${PAYMENT_DUE_DAY} de ${escapeHtml(month)}. A quien ya la tiene no se le toca.</p>
        <div class="form-actions"><button class="button button--red button--small" type="button" data-open-month="${escapeHtml(period)}">Abrir cobros de ${escapeHtml(month)}</button></div>
      </article>
    </section>`;
}

async function handleOpenMonth(button) {
  const period = button.dataset.openMonth;
  button.disabled = true;
  button.textContent = 'Abriendo…';
  try {
    const created = await openMonthMemberships(period, PAYMENT_DUE_DAY);
    track('month_charges_opened', { period, created: Number(created) || 0 });
    await syncWithSupabase();
    showToast('Cobros abiertos', created === 1 ? 'Se creó 1 mensualidad.' : `Se crearon ${created} mensualidades.`);
  } catch (err) {
    button.disabled = false;
    button.textContent = 'Reintentar';
    showToast('No se pudieron abrir los cobros', err.message);
  }
}

function extraPaymentsSection() {
  const thisMonth = extraPayments.filter((item) => item.paidAt?.startsWith(monthKey(TODAY)));
  if (!thisMonth.length) return '';
  return `
    <section class="section">
      <div class="section-head"><div><h2>Otros cobros de ${escapeHtml(monthName(TODAY))}</h2><p>Inscripciones registradas este mes. No cambian el estado de la mensualidad.</p></div></div>
      <div class="table-wrap table-wrap--stack"><table class="data-table"><thead><tr><th scope="col">Alumno</th><th scope="col">Concepto</th><th scope="col">Monto</th><th scope="col">Método</th><th scope="col">Fecha</th></tr></thead><tbody>
        ${thisMonth.map((item) => `<tr><td data-label="Alumno">${escapeHtml(item.student)} <small>${escapeHtml(item.studentId)}</small></td><td data-label="Concepto">${escapeHtml(EXTRA_PAYMENT_CONCEPTS[item.concept]?.label || item.concept)}</td><td data-label="Monto">Q ${escapeHtml(formatAmount(item.amount))}</td><td data-label="Método">${escapeHtml(item.method)}</td><td data-label="Fecha">${escapeHtml(item.date)}</td></tr>`).join('')}
      </tbody></table></div>
    </section>`;
}

let paymentsTab = 'list';
let quickPayPeriod = null;
let quickPayFilter = 'unpaid';
let quickPayQuery = '';
let quickPayDefaultMethod = 'Transferencia';
const quickPayDrafts = new Map();
const quickPaySaved = new Set();
const quickPaySaving = new Set();

function activeQuickPayPeriod() {
  return quickPayPeriod || monthKey(TODAY);
}

function quickPayKey(studentId, period = activeQuickPayPeriod()) {
  return `${period}|${studentId}`;
}

function quickPayDraft(student, period = activeQuickPayPeriod()) {
  return quickPayDrafts.get(quickPayKey(student.id, period)) || { amount: '', method: quickPayDefaultMethod, reference: '' };
}

function quickPayValidation(student, period = activeQuickPayPeriod()) {
  const draft = quickPayDraft(student, period);
  const raw = String(draft.amount || '').trim();
  if (!raw) return { ready: false, error: '' };
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    return { ready: false, error: 'Monto inválido' };
  }
  const req = requiredPaymentFor(student.id, period);
  if (req.source !== 'sin_plan' && req.source !== 'plan_desconocido') {
    if (req.existing?.status === 'Pagado') return { ready: false, error: 'Mes pagado' };
    if (req.amount !== null) {
      const balance = roundMoney(req.amount - paidAmountOf(req.existing));
      if (balance <= 0) return { ready: false, error: 'Mes pagado' };
      if (toCents(amount) > toCents(balance)) return { ready: false, error: `Máx. Q ${formatAmount(balance)}` };
    }
  }
  return {
    ready: true,
    amount: roundMoney(amount),
    method: PAYMENT_METHODS.includes(draft.method) ? draft.method : quickPayDefaultMethod,
    reference: String(draft.reference || '').trim()
  };
}

function quickPayStudents(period = activeQuickPayPeriod()) {
  const query = quickPayQuery.trim().toLowerCase();
  return state.students
    .filter((student) => {
      if (studentLifecycleStatus(student) !== 'active') return false;
      const key = quickPayKey(student.id, period);
      const existing = state.payments.find((item) => item.studentId === student.id && item.period === period);
      if (quickPayFilter === 'unpaid' && existing?.status === 'Pagado' && !quickPayDrafts.has(key) && !quickPaySaved.has(key)) return false;
      if (query && !`${student.name} ${student.id} ${student.phone || ''}`.toLowerCase().includes(query)) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function quickPayHint(student, period) {
  const req = requiredPaymentFor(student.id, period);
  const paidBefore = paidAmountOf(req.existing);
  if (req.source === 'sin_plan') {
    return {
      text: paidBefore ? `Sin plan · ya pagó Q ${formatAmount(paidBefore)}` : 'Sin plan · monto libre',
      balance: null
    };
  }
  if (req.amount === null) {
    return { text: student.plan ? `${student.plan} · sin cuota` : 'Sin plan · monto libre', balance: null };
  }
  const balance = Math.max(0, roundMoney(req.amount - paidBefore));
  if (req.existing?.status === 'Pagado' || balance === 0) {
    return { text: `${student.plan || 'Plan'} · mes pagado`, balance: 0 };
  }
  return {
    text: paidBefore
      ? `${student.plan || 'Plan'} · saldo Q ${formatAmount(balance)}`
      : `${student.plan || 'Plan'} · Q ${formatAmount(req.amount)}`,
    balance
  };
}

function quickPayActionMarkup(student, period) {
  const key = quickPayKey(student.id, period);
  const id = escapeHtml(student.id);
  if (quickPaySaving.has(key)) return '<span class="payment-meta">Guardando…</span>';
  const check = quickPayValidation(student, period);
  if (check.error) return `<span class="status-pill is-mora">${escapeHtml(check.error)}</span>`;
  if (check.ready) return `<button class="button button--red button--small" type="button" data-qp-save="${id}">Guardar</button>`;
  if (quickPaySaved.has(key)) return '<span class="status-pill is-paid">Guardado</span>';
  return '<span class="payment-meta">—</span>';
}

function quickPayRow(student, period = activeQuickPayPeriod()) {
  const draft = quickPayDraft(student, period);
  const id = escapeHtml(student.id);
  const hint = quickPayHint(student, period);
  const check = quickPayValidation(student, period);
  const dirty = check.ready || Boolean(check.error);
  const fillBtn = hint.balance > 0 && !draft.amount
    ? `<button class="quick-fill-btn" type="button" data-qp-fill="${id}" data-qp-amount="${escapeHtml(hint.balance)}">Usar Q ${escapeHtml(formatAmount(hint.balance))}</button>`
    : '';
  return `
    <tr data-qp-row="${id}" class="${dirty ? 'is-row-dirty' : ''}">
      <td data-label="Alumno">
        <div class="person-cell"><span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.id)} · ${escapeHtml(hint.text)}</small></span></div>
      </td>
      <td data-label="Monto (Q)">
        <input class="data-entry-input quick-pay-input" type="number" inputmode="decimal" min="0.01" step="0.01" list="quickPayTariffs" data-qp-field="amount" data-qp-id="${id}" value="${escapeHtml(draft.amount)}" placeholder="${hint.balance > 0 ? `Q ${formatAmount(hint.balance)}` : 'Monto'}" aria-label="Monto de ${escapeHtml(student.name)}" />
        ${fillBtn}
      </td>
      <td data-label="Método">
        <select class="data-entry-select" data-qp-field="method" data-qp-id="${id}" aria-label="Método de ${escapeHtml(student.name)}">
          ${PAYMENT_METHODS.map((value) => `<option ${value === draft.method ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}
        </select>
      </td>
      <td data-label="Referencia">
        <input class="data-entry-input quick-pay-ref" type="text" data-qp-field="reference" data-qp-id="${id}" value="${escapeHtml(draft.reference)}" placeholder="Opcional" autocomplete="off" aria-label="Referencia de ${escapeHtml(student.name)}" />
      </td>
      <td data-label="Guardar">${quickPayActionMarkup(student, period)}</td>
    </tr>
  `;
}

function quickPayRows(period = activeQuickPayPeriod()) {
  const list = quickPayStudents(period);
  if (!list.length) {
    return quickPayFilter === 'unpaid' && !quickPayQuery.trim()
      ? `<tr><td colspan="5"><div class="empty-state"><strong>Todos pagaron ${escapeHtml(periodName(period))}</strong>No hay alumnos activos pendientes en este mes. Cambia a «Todos» para registrar otro abono o pago adelantado.</div></td></tr>`
      : '<tr><td colspan="5"><div class="empty-state"><strong>Sin coincidencias</strong>Revisa el filtro o el nombre que buscaste.</div></td></tr>';
  }
  return list.map((student) => quickPayRow(student, period)).join('');
}

function quickPayReadyList(period = activeQuickPayPeriod()) {
  return state.students
    .filter((student) => studentLifecycleStatus(student) === 'active')
    .map((student) => ({ student, check: quickPayValidation(student, period) }))
    .filter((entry) => entry.check.ready);
}

function quickPayBar(period = activeQuickPayPeriod()) {
  const ready = quickPayReadyList(period);
  if (!ready.length) return '';
  const total = roundMoney(ready.reduce((sum, entry) => sum + entry.check.amount, 0));
  return `<div class="data-entry-bar" role="status"><span>${ready.length === 1 ? '1 pago listo' : `${escapeHtml(ready.length)} pagos listos`} · Q ${escapeHtml(formatAmount(total))}</span><button class="button button--red button--small" type="button" data-qp-save-all ${quickPaySaving.size ? 'disabled' : ''}>Guardar todos</button></div>`;
}

function refreshQuickPayView() {
  const body = elements.content.querySelector('#quickPayBody');
  if (!body) return;
  const period = activeQuickPayPeriod();
  body.innerHTML = quickPayRows(period);
  const bar = elements.content.querySelector('#quickPayBar');
  if (bar) bar.innerHTML = quickPayBar(period);
}

function refreshQuickPayRow(studentId) {
  const period = activeQuickPayPeriod();
  const row = elements.content.querySelector(`[data-qp-row="${CSS.escape(studentId)}"]`);
  const student = studentById(studentId);
  if (row && student) row.outerHTML = quickPayRow(student, period);
  const bar = elements.content.querySelector('#quickPayBar');
  if (bar) bar.innerHTML = quickPayBar(period);
}

function handleQuickPayChange(field) {
  const period = activeQuickPayPeriod();
  const student = studentById(field.dataset.qpId);
  if (!student) return;
  const key = quickPayKey(student.id, period);
  const current = quickPayDraft(student, period);
  const draft = { ...current, [field.dataset.qpField]: field.value };
  if (!String(draft.amount || '').trim() && !String(draft.reference || '').trim() && draft.method === quickPayDefaultMethod) {
    quickPayDrafts.delete(key);
  } else {
    quickPayDrafts.set(key, draft);
  }
  quickPaySaved.delete(key);
  if (field.dataset.qpField === 'method') {
    refreshQuickPayRow(student.id);
    elements.content.querySelector(`[data-qp-row="${CSS.escape(student.id)}"] [data-qp-field="method"]`)?.focus();
    return;
  }
  // Al escribir monto o referencia no se redibuja toda la fila para no perder el cursor.
  const row = field.closest('[data-qp-row]');
  const check = quickPayValidation(student, period);
  row?.classList.toggle('is-row-dirty', check.ready || Boolean(check.error));
  const cell = row?.querySelector('td[data-label="Guardar"]');
  if (cell) cell.innerHTML = quickPayActionMarkup(student, period);
  const bar = elements.content.querySelector('#quickPayBar');
  if (bar) bar.innerHTML = quickPayBar(period);
}

async function saveQuickPayRow(studentId, { reload = true } = {}) {
  const period = activeQuickPayPeriod();
  const student = studentById(studentId);
  const key = quickPayKey(studentId, period);
  if (!student || quickPaySaving.has(key)) return false;
  const check = quickPayValidation(student, period);
  if (!check.ready) {
    if (check.error) showToast(`Revisa ${student.name}`, check.error);
    return false;
  }
  const draft = quickPayDraft(student, period);
  quickPaySaving.add(key);
  refreshQuickPayRow(studentId);
  try {
    const prepared = preparePaymentRecord({
      studentId: student.id,
      period,
      amount: check.amount,
      method: check.method,
      reference: check.reference
    });
    let isDuplicatePayment = false;
    if (isSupabaseConnected) {
      const attempt = `${student.id}|${period}|${prepared.abono.amount}|${prepared.abono.method}|${prepared.abono.reference}`;
      if (draft.attemptSig !== attempt) {
        draft.attemptSig = attempt;
        draft.attemptKey = `PAY-${student.id}-${period}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      }
      const serverResult = await syncRemotePayment({
        studentCardId: student.id,
        amount: prepared.abono.amount,
        method: prepared.abono.method,
        period,
        receiptNumber: null,
        notes: prepared.abono.reference,
        idempotencyKey: draft.attemptKey
      });
      const confirmedDate = serverResult.recordedAt ? new Date(serverResult.recordedAt) : TODAY;
      prepared.abono.id = serverResult.id;
      prepared.abono.amount = serverResult.amount;
      prepared.abono.method = serverResult.method;
      prepared.abono.reference = serverResult.reference ?? prepared.abono.reference;
      prepared.abono.paidAt = dayKey(confirmedDate);
      prepared.abono.date = shortDate(confirmedDate);
      prepared.abono.key = draft.attemptKey;
      isDuplicatePayment = Boolean(serverResult.isDuplicate);
    }
    const record = buildMonthRecord(prepared);
    try {
      commitPaymentRecord({ ...prepared, record });
    } catch (error) {
      if (!isSupabaseConnected) throw error;
      state.payments = [record, ...state.payments.filter((item) => !(item.studentId === record.studentId && item.period === record.period))];
    }
    if (isSupabaseConnected && !isDuplicatePayment) {
      track('payment_registered', { source: 'carga_rapida', concept: 'mensualidad', method: prepared.abono.method, amount: prepared.abono.amount, partial: balanceOf(record) > 0 });
    }
    quickPayDrafts.delete(key);
    quickPaySaved.add(key);
    if (reload) showToast('Pago guardado', `${student.name} · Q ${formatAmount(prepared.abono.amount)} · ${prepared.abono.method}.`);
    return true;
  } catch (err) {
    showToast(`No se guardó ${student.name}`, isSupabaseConnected ? paymentErrorText(err) : err.message);
    return false;
  } finally {
    quickPaySaving.delete(key);
    if (reload) {
      if (isSupabaseConnected) await refreshRemotePayments();
      refreshQuickPayView();
    }
  }
}

async function saveAllQuickPays() {
  const period = activeQuickPayPeriod();
  const ready = quickPayReadyList(period).map((entry) => entry.student.id);
  if (!ready.length) return;
  let saved = 0;
  for (const id of ready) {
    if (await saveQuickPayRow(id, { reload: false })) saved += 1;
  }
  if (isSupabaseConnected) await refreshRemotePayments();
  refreshQuickPayView();
  if (saved) showToast('Pagos guardados', saved === 1 ? 'Se registró 1 pago.' : `Se registraron ${saved} pagos.`);
}

function renderQuickPaymentsTab() {
  const period = activeQuickPayPeriod();
  return `
    <section class="section">
      <div class="surface-card" style="margin-bottom:18px">
        <div class="form-grid">
          <label class="field"><span>Mes a registrar</span><select id="quickPayPeriod">${reconcilePeriodOptions(period)}</select></label>
          <label class="field"><span>Método predeterminado</span><select id="quickPayDefaultMethod">${PAYMENT_METHODS.map((value) => `<option ${value === quickPayDefaultMethod ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select></label>
        </div>
        <p class="modal-note">Escribe solo el monto en cada alumno que pagó y guarda uno por uno o todos juntos al final. Funciona aunque el alumno todavía no tenga plan cargado.</p>
      </div>
      <div class="filter-row data-entry-filters" role="group" aria-label="Qué alumnos mostrar">
        <button class="filter-chip ${quickPayFilter === 'unpaid' ? 'is-active' : ''}" type="button" aria-pressed="${quickPayFilter === 'unpaid'}" data-qp-filter="unpaid">Sin pago en ${escapeHtml(periodName(period).toLowerCase())}</button>
        <button class="filter-chip ${quickPayFilter === 'all' ? 'is-active' : ''}" type="button" aria-pressed="${quickPayFilter === 'all'}" data-qp-filter="all">Todos los activos</button>
      </div>
      <div class="section-head">
        <label class="search-box">
          <span aria-hidden="true">⌕</span>
          <span class="sr-only">Buscar alumno por nombre, carné o teléfono</span>
          <input id="quickPaySearch" type="search" placeholder="Buscar alumno" autocomplete="off" value="${escapeHtml(quickPayQuery)}" />
        </label>
      </div>
      <datalist id="quickPayTariffs">
        <option value="${SCHEDULE_FEES.newStudentFirstMonth}">Promo alumno nuevo (Q ${SCHEDULE_FEES.newStudentFirstMonth})</option>
        ${membershipPlans.map((plan) => `<option value="${plan.price}">${escapeHtml(plan.planName)} (Q ${plan.price})</option>`).join('')}
      </datalist>
      <div class="table-wrap table-wrap--stack data-entry-table quick-pay-table">
        <table class="data-table">
          <thead><tr><th scope="col">Alumno</th><th scope="col">Monto (Q)</th><th scope="col">Método</th><th scope="col">Referencia</th><th scope="col"><span class="sr-only">Guardar</span></th></tr></thead>
          <tbody id="quickPayBody">${quickPayRows(period)}</tbody>
        </table>
      </div>
      <div id="quickPayBar">${quickPayBar(period)}</div>
    </section>
  `;
}

function renderAdminPayments() {
  const extrasThisMonth = extraPayments.filter((item) => item.paidAt?.startsWith(monthKey(TODAY))).reduce((sum, item) => sum + item.amount, 0);
  // Lo registrado en el mes son los abonos con fecha de este mes, aunque el mes al que se
  // aplican siga pendiente; lo pendiente es el saldo de cada mensualidad.
  const paid = roundMoney(state.payments.flatMap((item) => abonosOf(item)).filter((item) => item.paidAt?.startsWith(monthKey(TODAY))).reduce((sum, item) => sum + item.amount, 0) + extrasThisMonth);
  const due = roundMoney(pendingPayments().reduce((sum, item) => sum + balanceOf(item), 0));
  return `
    <header class="page-heading">
      <div><p class="eyebrow">Control de pagos</p><h1>Registrar.<br/>Conciliar. Listo.</h1><p>Solo registra cobros realizados fuera del sistema. No procesa tarjetas ni emite FEL.</p></div>
      <div class="heading-actions">
        <button class="button button--light" type="button" data-admin-export="payments">Exportar CSV ⤓</button>
        <button class="button button--light" type="button" data-go="conciliar">Conciliar listados</button>
        <button class="button button--red" type="button" data-open-payment>+ Registrar pago</button>
      </div>
    </header>
    <div class="filter-row" role="tablist" aria-label="Vista de pagos">
      <button class="filter-chip ${paymentsTab === 'list' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${paymentsTab === 'list'}" data-pay-tab="list">Movimientos</button>
      <button class="filter-chip ${paymentsTab === 'quick' ? 'is-active' : ''}" type="button" role="tab" aria-selected="${paymentsTab === 'quick'}" data-pay-tab="quick">Carga rápida</button>
    </div>
    ${paymentsTab === 'quick' ? renderQuickPaymentsTab() : `
    ${monthOpenNotice()}
    <section class="split-grid" style="margin-bottom:28px">
      <article class="surface-card"><p class="eyebrow">Registrado en ${escapeHtml(monthName(TODAY))}</p><p class="payment-amount">Q ${escapeHtml(formatAmount(paid))}</p><p class="payment-meta">${DEMO_MODE ? 'Monto visible en esta demo local.' : 'Pagos registrados en la app este mes.'}${extrasThisMonth ? ` Incluye Q ${escapeHtml(formatAmount(extrasThisMonth))} de inscripciones.` : ''}</p></article>
      <article class="surface-card"><p class="eyebrow">Pendiente / mora</p><p class="payment-amount">Q ${escapeHtml(formatAmount(due))}</p><p class="payment-meta">Saldo de las mensualidades sin pagar completas (descuenta los abonos).</p></article>
    </section>
    <div class="filter-row" id="paymentFilters" role="group" aria-label="Filtrar pagos por estado"><button class="filter-chip is-active" type="button" aria-pressed="true" data-payment-filter="all">Todos</button><button class="filter-chip" type="button" aria-pressed="false" data-payment-filter="Pagado">Pagados</button><button class="filter-chip" type="button" aria-pressed="false" data-payment-filter="Pendiente">Pendientes</button><button class="filter-chip" type="button" aria-pressed="false" data-payment-filter="En mora">En mora</button></div>
    <div class="table-wrap table-wrap--stack table-wrap--payments"><table class="data-table"><thead><tr><th scope="col">Alumno</th><th scope="col">Mes</th><th scope="col">Monto</th><th scope="col">Método</th><th scope="col">Estado</th><th scope="col">Acción</th></tr></thead><tbody id="paymentTableBody">${adminPaymentRows()}</tbody></table></div>
    ${extraPaymentsSection()}
    `}
  `;
}

// ---------------------------------------------------------------------------
// Conciliar listados (Mariano, 26/11/2026). El día 5 la academia comparte el listado
// de pagos por VisaLink y el de transferencias. Se pega (copiado de Excel) o se sube
// como CSV; la app busca a cada alumno por carné, teléfono o nombre, propone el mes y
// registra como pago o abono solo las filas que administración confirma. Cada fila
// lleva una clave fija (referencia o huella del nombre, monto y fecha): volver a cargar
// el mismo listado no duplica nada. Sin dependencias: un .xlsx se guarda como CSV o se
// copia y pega.
// ---------------------------------------------------------------------------
const RECONCILE_SOURCES = ['VisaLink', 'Transferencia', 'Débito automático'];
const RECONCILE_FIELDS = [
  ['amount', 'Monto'],
  ['name', 'Nombre'],
  ['date', 'Fecha'],
  ['reference', 'Referencia'],
  ['phone', 'Teléfono']
];
const RECONCILE_HEADER_HINTS = {
  amount: /\b(monto|importe|valor|total|credito|creditos|abono|abonos|cantidad|deposito|depositos)\b/,
  name: /\b(nombre|cliente|titular|tarjetahabiente|ordenante|pagador|remitente|alumno|descripcion|concepto|detalle|observaciones?|comentario)\b/,
  date: /\b(fecha|date)\b/,
  reference: /\b(referencia|ref|autorizacion|documento|boleta|transaccion|comprobante|numero|no|id|codigo)\b/,
  strongReference: /\b(referencia|ref|autorizacion|aprobacion|documento|boleta|transaccion|comprobante|operacion|voucher)\b/,
  phone: /\b(telefono|tel|celular|movil|whatsapp)\b/
};
let reconcile = null;

function reconcileState() {
  if (!reconcile) reconcile = { source: 'VisaLink', period: monthKey(TODAY), raw: '', table: null, mapping: {}, items: [], done: false, busy: false, note: '' };
  return reconcile;
}

// Separa el texto en filas y celdas: tabulador (pegado de Excel), punto y coma o coma,
// con comillas como en un CSV.
function parseDelimitedText(text) {
  const clean = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // Lo pegado de Excel trae tabuladores; un CSV, punto y coma o coma (se mira en las
  // primeras filas, porque la primera suele ser un título).
  const sample = clean.split('\n').slice(0, 12).join('\n');
  const delimiter = sample.includes('\t') ? '\t'
    : ((sample.match(/;/g) || []).length > (sample.match(/,/g) || []).length ? ';' : ',');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];
    if (quoted) {
      if (char === '"' && clean[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (char === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((cells) => cells.some((value) => value !== ''));
}

// «Q1,250.00», «1.250,00», «450» → número. Vacío o texto → NaN.
function parseMoney(value) {
  let text = String(value ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(text)) return NaN;
  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    text = lastComma > lastDot ? text.replace(/\./g, '').replace(',', '.') : text.replace(/,/g, '');
  } else if (lastComma > -1) {
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  }
  return Number(text);
}

function headerKind(header) {
  const text = normalizeSearchText(header).replace(/[^a-z0-9 ]/g, ' ');
  for (const [field] of RECONCILE_FIELDS) {
    if (RECONCILE_HEADER_HINTS[field].test(text)) return field;
  }
  return null;
}

// Una columna 1, 2, 3… es el número de fila del reporte, no una referencia del pago.
function isRowNumberColumn(table, index) {
  const values = table.rows.map((cells) => String(cells[index] || '').trim()).filter(Boolean);
  if (values.length < 2 || !values.every((value) => /^\d{1,4}$/.test(value))) return false;
  return values.every((value, position) => position === 0 || Number(value) === Number(values[position - 1]) + 1);
}

function columnValuesUnique(table, index) {
  const values = table.rows.map((cells) => normalizeSearchText(cells[index]).replace(/[^a-z0-9]/g, '')).filter(Boolean);
  return values.length > 0 && new Set(values).size === values.length;
}

// Primera fila (de las 10 primeras) que parece encabezado: dos o más nombres de columna
// conocidos. Los bancos suelen poner títulos arriba; esas filas se saltan.
function buildReconcileTable(text) {
  const rows = parseDelimitedText(text);
  if (!rows.length) return null;
  const width = Math.max(...rows.map((cells) => cells.length));
  let headerIndex = -1;
  for (let i = 0; i < Math.min(rows.length, 10); i += 1) {
    if (rows[i].filter((value) => value && headerKind(value)).length >= 2) { headerIndex = i; break; }
  }
  const headers = Array.from({ length: width }, (_, index) => (headerIndex >= 0 && rows[headerIndex][index]) || `Columna ${index + 1}`);
  const data = (headerIndex >= 0 ? rows.slice(headerIndex + 1) : rows).map((cells) => headers.map((_, index) => cells[index] || ''));
  return { headers, rows: data };
}

function guessReconcileMapping(table) {
  const mapping = {};
  table.headers.forEach((header, index) => {
    const kind = headerKind(header);
    if (!kind) return;
    const text = normalizeSearchText(header);
    // En un estado de cuenta con débito y crédito, el dinero que entra es el crédito.
    if (kind === 'amount' && mapping.amount !== undefined && !/credito|abono|deposito/.test(text)) return;
    // «Nombre» manda sobre «Descripción» si están las dos.
    if (kind === 'name' && mapping.name !== undefined && !/nombre|cliente|titular|tarjetahabiente|ordenante|pagador|remitente|alumno/.test(text)) return;
    if (kind === 'reference') {
      // Solo una columna que identifique a cada pago: autorización, boleta o referencia, con
      // un valor distinto en cada fila. «No.», «#», «ID» o el número de tarjeta se repiten
      // entre meses o entre pagos del mismo pagador; si hace falta, se eligen a mano.
      const plain = text.replace(/[^a-z0-9 ]/g, ' ');
      if (!RECONCILE_HEADER_HINTS.strongReference.test(plain) || /\b(tarjeta|cuenta)\b/.test(plain)) return;
      if (isRowNumberColumn(table, index) || !columnValuesUnique(table, index)) return;
      const rank = /\b(referencia|ref)\b/.test(plain) ? 1 : 2;
      if (mapping.reference !== undefined && rank <= mapping.referenceRank) return;
      mapping.reference = index;
      mapping.referenceRank = rank;
      return;
    }
    if (mapping[kind] === undefined || kind === 'amount' || kind === 'name') mapping[kind] = index;
  });
  delete mapping.referenceRank;
  if (mapping.amount === undefined) {
    // Sin encabezado de monto: la columna donde más filas tienen un monto con decimales.
    let best = -1;
    let bestScore = 0;
    table.headers.forEach((_, index) => {
      const score = table.rows.filter((cells) => /\d[.,]\d{2}\s*$/.test(cells[index]) && parseMoney(cells[index]) > 0).length;
      if (score > bestScore) { best = index; bestScore = score; }
    });
    if (best >= 0) mapping.amount = best;
  }
  return mapping;
}

function phoneDigitsIn(text) {
  const joined = String(text || '').replace(/(\d)[\s-](?=\d)/g, '$1');
  return (joined.match(/\d{8,11}/g) || []).map((digits) => digits.slice(-8));
}

// Busca al alumno de una fila: carné, teléfono o nombre (palabras en común, sin tildes).
// «alta» se preselecciona y se marca; «media» se preselecciona sin marcar.
function matchReconcileStudent(item) {
  const students = state.students;
  const allText = normalizeSearchText(item.cells.join(' '));
  const card = allText.match(/\bim[\s-]?(\d{3,6})\b/);
  if (card) {
    const found = students.find((student) => student.id.replace(/\D/g, '').replace(/^0+/, '') === card[1].replace(/^0+/, ''));
    if (found) return { studentId: found.id, confidence: 'alta', why: 'carné' };
  }
  // Celda por celda: juntas, un teléfono y el número de la celda de al lado se pegarían.
  const phones = new Set([...phoneDigitsIn(item.phone), ...item.cells.flatMap((value) => phoneDigitsIn(value))]);
  if (phones.size) {
    const byPhone = students.filter((student) => {
      const digits = String(student.phone || '').replace(/\D/g, '').slice(-8);
      return digits.length === 8 && phones.has(digits);
    });
    if (byPhone.length === 1) return { studentId: byPhone[0].id, confidence: 'alta', why: 'teléfono' };
  }
  const source = normalizeSearchText(item.name || item.cells.join(' '));
  const words = new Set(source.split(/[^a-z]+/).filter((word) => word.length >= 3));
  if (!words.size) return { studentId: '', confidence: 'ninguna', why: '' };
  const scored = students.map((student) => {
    const tokens = [...new Set(normalizeSearchText(student.name).split(/[^a-z]+/).filter((word) => word.length >= 3))];
    const hits = tokens.filter((word) => words.has(word)).length;
    const balance = balanceOf(state.payments.find((pay) => pay.studentId === student.id && pay.period === item.period));
    return { student, hits, all: tokens.length > 0 && hits === tokens.length, sameAmount: balance > 0 && sameAmount(balance, item.amount) };
  }).filter((entry) => entry.hits > 0)
    .sort((a, b) => (b.hits - a.hits) || (Number(b.all) - Number(a.all)) || (Number(b.sameAmount) - Number(a.sameAmount)));
  if (!scored.length) return { studentId: '', confidence: 'ninguna', why: '' };
  const [top, second] = scored;
  const tied = second && second.hits === top.hits && second.all === top.all && second.sameAmount === top.sameAmount;
  if (tied) return { studentId: '', confidence: 'ninguna', why: '', candidates: scored.slice(0, 5).map((entry) => entry.student.id) };
  // Si solo el monto separa a dos alumnos con el mismo nombre, se propone pero no se marca.
  const byAmountOnly = second && second.hits === top.hits && second.all === top.all;
  const confidence = top.hits >= 2 && !byAmountOnly ? 'alta' : 'media';
  const why = byAmountOnly ? 'homonimo' : (top.hits < 2 ? 'una_palabra' : 'nombre');
  return { studentId: top.student.id, confidence, why, candidates: scored.slice(0, 5).map((entry) => entry.student.id) };
}

function reconcileHash(text) {
  let hash = 5381;
  for (const char of text) hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  return hash.toString(36);
}

function reconcileReference(item) {
  return normalizeSearchText(item.reference).replace(/[^a-z0-9]/g, '').slice(0, 60);
}

// La fecha de la fila como AAAAMMDD (o sus dígitos). Sin fecha, el mes del listado
// («M202611»), para que el pago de un mes no choque con el del mes siguiente.
function reconcileDatePart(item, period) {
  const text = String(item.date || '').trim();
  let parts = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (parts) return `${parts[1]}${parts[2].padStart(2, '0')}${parts[3].padStart(2, '0')}`;
  parts = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (parts) return `${parts[3].length === 2 ? `20${parts[3]}` : parts[3]}${parts[2].padStart(2, '0')}${parts[1].padStart(2, '0')}`;
  return text.replace(/\D/g, '').slice(0, 14) || `M${String(period).replace(/\D/g, '')}`;
}

// Clave fija de cada pago del listado, sin depender del origen elegido en pantalla:
// referencia (o huella del nombre) + monto + fecha, y cuántas filas iguales van antes.
// Dos pagos con la misma referencia genérica no comparten clave, y el mismo pagador en
// el listado de otro mes tampoco.
function reconcileKey(item, seen, period) {
  const reference = reconcileReference(item);
  const body = reference ? `R${reference}` : `H${reconcileHash(normalizeSearchText(item.name || item.cells.join(' ')))}`;
  const base = `CONC-${body}-${toCents(item.amount)}-${reconcileDatePart(item, period)}`;
  const count = (seen.get(base) || 0) + 1;
  seen.set(base, count);
  return count > 1 ? `${base}-${count}` : base;
}

// Partes de la clave CONC-…: [cuerpo, centavos, fecha, n].
function reconcileKeyParts(key) {
  const parts = String(key || '').split('-');
  return parts[0] === 'CONC' ? parts.slice(1) : null;
}

// Palabras de una referencia guardada («VisaLink · 02/11/2026 · ref 771201 · «Nico»» →
// visalink, 771201, nico…), para comparar referencias completas y no pedazos de una fecha.
function referenceTokens(text) {
  const raw = String(text || '');
  const clean = (value) => normalizeSearchText(value).replace(/[^a-z0-9]/g, '');
  const tokens = raw.split(/[\s·,;:|/«»()]+/).map(clean).filter((token) => token.length >= 5);
  const whole = clean(raw);
  return whole.length >= 3 ? [whole, ...tokens] : tokens;
}

// La fila de totales del reporte («Total», «Totales: 4,670.00») no es un pago; una
// descripción como «PAGO TOTAL NOVIEMBRE» sí lo es.
function isReconcileTotalRow(item) {
  const label = (value) => normalizeSearchText(value).replace(/[q\d.,:\s-]+$/, '').trim();
  const totals = ['total', 'totales', 'subtotal', 'sub total', 'total general', 'gran total', 'suma'];
  const isLabel = (value) => totals.includes(label(value));
  if (!item.cells.some(isLabel)) return false;
  return (!item.reference || isLabel(item.reference)) && (!item.name || isLabel(item.name));
}

function reconcileNotes(source, item) {
  return [source, item.date, item.reference ? `ref ${item.reference}` : '', item.name ? `«${item.name}»` : '']
    .filter(Boolean).join(' · ').slice(0, 200);
}

function buildReconcileItems() {
  const r = reconcileState();
  const { table, mapping } = r;
  if (!table) { r.items = []; return; }
  const seen = new Map();
  // Misma tabla: lo que administración ya eligió (o registró) en cada fila se conserva.
  const previous = new Map(r.items.map((item) => [item.index, item]));
  r.items = table.rows.map((cells, index) => {
    const pick = (field) => (mapping[field] === undefined ? '' : String(cells[mapping[field]] || '').trim());
    const item = { index, cells, amount: parseMoney(pick('amount')), name: pick('name'), date: pick('date'), reference: pick('reference'), phone: pick('phone'), period: r.period };
    if (!(item.amount > 0) || isReconcileTotalRow(item)) return { ...item, skip: true };
    item.amount = roundMoney(item.amount);
    item.key = reconcileKey(item, seen, r.period);
    item.notes = reconcileNotes(r.source, item);
    const before = previous.get(index);
    if (before?.result?.ok && !before.skip) return { ...before };
    if (before?.manual && !before.skip) return { ...item, studentId: before.studentId, period: before.manualPeriod ? before.period : item.period, manualPeriod: before.manualPeriod, include: before.include, manual: true, confidence: before.confidence, candidates: before.candidates, result: before.result };
    const match = matchReconcileStudent(item);
    return { ...item, ...match, include: null, result: before?.result || null };
  });
  evaluateReconcileItems();
}

// Estado de cada fila contra los pagos ya registrados y las filas de arriba (dos pagos
// del mismo alumno y mes en el mismo listado se suman).
function evaluateReconcileItems() {
  const r = reconcileState();
  const running = new Map();
  const allAbonos = state.payments.flatMap((pay) => abonosOf(pay).map((abono) => ({ pay, abono })));
  const byKey = new Map(allAbonos.filter(({ abono }) => abono.key).map((entry) => [entry.abono.key, entry]));
  // Una referencia que sale en varias filas de este listado no identifica a un pago.
  const refCount = new Map();
  r.items.forEach((item) => {
    const reference = !item.skip && reconcileReference(item);
    if (reference) refCount.set(reference, (refCount.get(reference) || 0) + 1);
  });
  for (const item of r.items) {
    if (item.skip) continue;
    // La misma fila ya registrada (misma clave), aunque fuera con otro origen o a otro
    // alumno elegido a mano. Se avisa dónde quedó, sin cambiar el alumno ni el mes de la fila.
    // Si la clave está en otro alumno o mes (una línea igual de otro listado), la fila no se
    // bloquea: sale como posible repetido y, si se marca, se registra con su propia clave.
    const sameAs = (entry) => Boolean(entry && entry.pay.studentId === item.studentId && entry.pay.period === item.period);
    const primary = byKey.get(item.key);
    // La misma nota (origen, fecha, referencia y pagador) es la recarga del mismo listado,
    // aunque esta vez se proponga otro alumno o mes: sigue «Ya cargado».
    const sameLineAgain = Boolean(primary && primary.abono.reference === item.notes);
    const elsewhere = Boolean(primary && !sameAs(primary) && !sameLineAgain);
    item.submitKey = elsewhere ? `${item.key}-x` : item.key;
    const loaded = elsewhere ? (byKey.get(item.submitKey) || primary) : primary;
    item.loadedSame = sameAs(loaded);
    if (loaded && (item.loadedSame || sameLineAgain || !item.studentId)) {
      const registered = item.result?.ok && item.loadedSame;
      item.status = registered ? 'registrado' : 'ya_cargado';
      item.detail = registered ? 'Registrado.' : `Ya se registró: ${loaded.pay.student} · ${loaded.pay.studentId}, ${loaded.pay.month}.`;
      item.include = false;
      continue;
    }
    if (item.result?.ok) { item.status = 'registrado'; item.detail = 'Registrado.'; item.include = false; continue; }
    const student = studentById(item.studentId);
    if (!student) {
      item.status = 'sin_alumno';
      item.detail = item.candidates?.length ? 'Varios alumnos coinciden: elige uno.' : 'No se encontró al alumno: elígelo.';
      item.include = false;
      continue;
    }
    const required = requiredPaymentFor(student.id, item.period);
    const existing = required.existing;
    const isPlanless = required.source === 'sin_plan';
    const month = monthLabel(parseDayKey(`${item.period}-01`));
    let status;
    let detail;
    if (!isPlanless && existing?.status === 'Pagado') {
      status = 'pagado';
      detail = `${month} ya está pagado.`;
    } else if (!isPlanless && required.amount === null) {
      status = 'sin_cuota';
      detail = student.plan ? 'Su plan no tiene cuota conocida.' : 'No tiene plan cargado (Completar datos).';
    } else {
      const runKey = `${student.id}|${item.period}`;
      const paidBefore = roundMoney(paidAmountOf(existing) + (running.get(runKey) || 0));
      const balance = isPlanless ? null : roundMoney(required.amount - paidBefore);
      // Un abono del mismo monto ya registrado (por ejemplo, a mano en recepción) puede ser este
      // mismo pago; y la misma referencia en un pago de cualquier alumno, también (comparada
      // completa; de otro listado, solo si es de la misma fecha).
      const reference = reconcileReference(item);
      const datePart = reconcileDatePart(item, r.period);
      // Sin fecha ni referencia: la misma línea (nombre y monto) de un listado de otro mes.
      const keyParts = reconcileKeyParts(item.key);
      const sameLine = !reference && datePart.startsWith('M') && allAbonos.find(({ abono }) => {
        const parts = reconcileKeyParts(abono.key);
        return parts && abono.key !== item.key && parts[0] === keyParts[0] && parts[1] === keyParts[1] && String(parts[2]).startsWith('M');
      });
      const sameRef = reference && refCount.get(reference) === 1 && allAbonos.find(({ abono }) => {
        const keyParts = reconcileKeyParts(abono.key);
        if (keyParts) return keyParts[0] === `R${reference}` && keyParts[2] === datePart;
        return referenceTokens(abono.reference).includes(reference);
      });
      const other = elsewhere ? primary : sameLine;
      const twin = other
        ? { amount: other.abono.amount, method: other.abono.method, date: `${other.pay.student} · ${other.pay.studentId}, ${other.pay.month}`, sameLine: true }
        : sameRef
        ? { amount: sameRef.abono.amount, method: sameRef.abono.method, date: `${sameRef.abono.date || sameRef.abono.paidAt}, ${sameRef.pay.student}, ${sameRef.pay.month}`, sameRef: true }
        : abonosOf(existing).find((abono) => sameAmount(abono.amount, item.amount));
      if (!isPlanless && balance <= 0) {
        status = 'pagado';
        detail = `${month} queda cubierto con las filas de arriba.`;
      } else if (!isPlanless && toCents(item.amount) > toCents(balance)) {
        status = 'excede';
        detail = `Pasa del saldo de ${month} (Q ${formatAmount(balance)}). Regístralo a mano repartido.`;
      } else if (twin) {
        status = 'duplicado';
        detail = twin.sameLine
          ? `Esta misma línea ya se registró: Q ${formatAmount(twin.amount)} a ${twin.date}. Márcalo solo si es otro pago.`
          : twin.sameRef
          ? `La referencia ${item.reference} ya está en un pago de Q ${formatAmount(twin.amount)} (${twin.date}). Márcalo solo si es otro pago.`
          : `Ya tiene un abono igual: Q ${formatAmount(twin.amount)} por ${twin.method} (${twin.date || twin.paidAt}). Márcalo solo si es otro pago.`;
      } else if (isPlanless) {
        status = 'listo_sin_plan';
        detail = paidBefore ? `Pago adicional en ${month} (sin plan asignado).` : `Listo para ${month} (sin plan asignado).`;
      } else if (sameAmount(item.amount, balance)) {
        status = 'completo';
        detail = paidBefore ? `Completa ${month}.` : `Cubre ${month}.`;
      } else {
        status = 'abono';
        detail = `Abono: quedan Q ${formatAmount(roundMoney(balance - item.amount))} de ${month}.`;
      }
      if (required.source === 'abrir_mes' && ['completo', 'abono', 'duplicado'].includes(status)) detail += ` Abre el cobro de ${month}.`;
    }
    item.status = status;
    item.detail = detail;
    // Un posible repetido se puede registrar, pero nunca va marcado de entrada.
    const ready = ['completo', 'abono', 'duplicado', 'listo_sin_plan'].includes(status);
    if (!ready) item.include = false;
    else if (item.include === null) item.include = status !== 'duplicado' && item.confidence === 'alta';
    if (item.include) {
      const runKey = `${student.id}|${item.period}`;
      running.set(runKey, roundMoney((running.get(runKey) || 0) + item.amount));
    }
  }
}

const RECONCILE_STATUS = {
  completo: ['Listo', 'is-paid'],
  listo_sin_plan: ['Listo · sin plan', 'is-paid'],
  abono: ['Abono', 'is-paid'],
  registrado: ['Registrado', 'is-paid'],
  sin_alumno: ['Sin alumno', 'is-due'],
  duplicado: ['¿Repetido?', 'is-mora'],
  excede: ['Revisar monto', 'is-mora'],
  pagado: ['Ya pagado', ''],
  ya_cargado: ['Ya cargado', ''],
  sin_cuota: ['Sin plan', 'is-mora']
};

function reconcilePeriodOptions(selected) {
  const base = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
  const periods = [-2, -1, 0, 1].map((offset) => monthKey(new Date(base.getFullYear(), base.getMonth() + offset, 1)));
  if (!periods.includes(selected)) periods.push(selected);
  return periods.sort().map((value) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(monthLabel(parseDayKey(`${value}-01`)))}</option>`).join('');
}

function reconcileStudentOptions(item) {
  const sorted = [...state.students].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const suggested = (item.candidates || []).map((id) => studentById(id)).filter(Boolean);
  const option = (student) => `<option value="${escapeHtml(student.id)}" ${student.id === item.studentId ? 'selected' : ''}>${escapeHtml(student.name)} · ${escapeHtml(student.id)}</option>`;
  return `<option value="">— Elige al alumno —</option>${suggested.length ? `<optgroup label="Sugeridos">${suggested.map(option).join('')}</optgroup><optgroup label="Todos">` : ''}${sorted.filter((student) => !suggested.includes(student)).map(option).join('')}${suggested.length ? '</optgroup>' : ''}`;
}

function countLabel(value, one, many) {
  return `${value} ${value === 1 ? one : many}`;
}

function reconcileResultsMarkup() {
  const r = reconcileState();
  if (!r.table) return '';
  const items = r.items.filter((item) => !item.skip);
  const skipped = r.items.length - items.length;
  const chosen = items.filter((item) => item.include);
  const total = roundMoney(chosen.reduce((sum, item) => sum + item.amount, 0));
  const count = (status) => items.filter((item) => item.status === status).length;
  const mappingMarkup = RECONCILE_FIELDS.map(([field, label]) => `
    <label class="field"><span>${escapeHtml(label)}</span><select data-reconcile-map="${field}"><option value="">${field === 'amount' ? '— Elige la columna —' : '(ninguna)'}</option>${r.table.headers.map((header, index) => `<option value="${index}" ${r.mapping[field] === index ? 'selected' : ''}>${escapeHtml(header)}</option>`).join('')}</select></label>`).join('');
  const rows = items.map((item) => {
    const [label, pill] = RECONCILE_STATUS[item.status] || ['Revisar', 'is-due'];
    const ready = ['completo', 'abono', 'duplicado', 'listo_sin_plan'].includes(item.status);
    return `<tr data-reconcile-row="${item.index}">
      <td data-label="Registrar"><input type="checkbox" data-reconcile-include="${item.index}" ${item.include ? 'checked' : ''} ${ready && !r.busy ? '' : 'disabled'} aria-label="Registrar la fila ${item.index + 1}" /></td>
      <td data-label="Del listado"><strong>${escapeHtml(item.name || item.cells.filter(Boolean).slice(0, 2).join(' · ') || `Fila ${item.index + 1}`)}</strong><small>${escapeHtml([item.date, item.reference ? `ref ${item.reference}` : ''].filter(Boolean).join(' · '))}</small></td>
      <td data-label="Monto"><strong>Q ${escapeHtml(formatAmount(item.amount))}</strong></td>
      <td data-label="Alumno"><select data-reconcile-student="${item.index}" ${item.status === 'registrado' || r.busy ? 'disabled' : ''} aria-label="Alumno de la fila ${item.index + 1}">${reconcileStudentOptions(item)}</select>${item.studentId && item.confidence === 'media' && !item.manual ? `<small>${item.why === 'homonimo' ? 'Hay otro alumno con el mismo nombre: revisa que sea este.' : 'Coincide solo una palabra del nombre: revísalo.'}</small>` : ''}</td>
      <td data-label="Mes"><select data-reconcile-period="${item.index}" ${item.status === 'registrado' || r.busy ? 'disabled' : ''} aria-label="Mes de la fila ${item.index + 1}">${reconcilePeriodOptions(item.period)}</select></td>
      <td data-label="Estado"><span class="status-pill ${pill}">${escapeHtml(label)}</span><small>${escapeHtml(item.detail || '')}</small></td>
    </tr>`;
  }).join('');
  const matchedIds = new Set(items.filter((item) => item.studentId && (item.include || item.status === 'registrado')).map((item) => `${item.studentId}|${item.period}`));
  const stillDue = state.payments.filter((pay) => pay.period === r.period && pay.status !== 'Pagado' && !matchedIds.has(`${pay.studentId}|${pay.period}`));
  return `
    <section class="section">
      <div class="section-head"><div><h2>Columnas del listado</h2><p>La app las adivina por el encabezado. Si alguna no es, cámbiala.</p></div></div>
      <div class="form-grid reconcile-mapping">${mappingMarkup}</div>
    </section>
    <section class="section">
      <div class="section-head"><div><h2>${items.length === 1 ? '1 pago en el listado' : `${items.length} pagos en el listado`}</h2><p>${[
        countLabel(count('completo') + count('abono') + count('listo_sin_plan'), 'listo', 'listos'),
        count('sin_alumno') ? `${count('sin_alumno')} sin alumno` : '',
        count('duplicado') ? countLabel(count('duplicado'), 'posible repetido', 'posibles repetidos') : '',
        count('pagado') + count('ya_cargado') ? `${count('pagado') + count('ya_cargado')} ${count('pagado') + count('ya_cargado') === 1 ? 'ya estaba' : 'ya estaban'}` : '',
        count('registrado') ? countLabel(count('registrado'), 'registrado ahora', 'registrados ahora') : '',
        skipped ? (skipped === 1 ? '1 fila sin monto (o de totales) se ignora' : `${skipped} filas sin monto (o de totales) se ignoran`) : ''
      ].filter(Boolean).join(' · ')}.</p></div></div>
      ${r.mapping.amount === undefined ? '<p class="modal-note">Elige arriba la columna del monto para ver los pagos.</p>' : `<div class="table-wrap table-wrap--stack reconcile-table"><table class="data-table"><thead><tr><th scope="col"><span class="sr-only">Registrar</span></th><th scope="col">Del listado</th><th scope="col">Monto</th><th scope="col">Alumno</th><th scope="col">Mes</th><th scope="col">Estado</th></tr></thead><tbody>${rows || '<tr><td colspan="6"><div class="empty-state"><strong>Sin pagos</strong>Ninguna fila tiene un monto mayor que cero.</div></td></tr>'}</tbody></table></div>`}
      <p class="payment-meta" id="reconcileMessage" role="status">${escapeHtml(r.note || '')}</p>
      <div class="form-actions"><button class="button button--light" type="button" data-reconcile-reset ${r.busy ? 'disabled' : ''}>Empezar otro listado</button><button class="button button--red" type="button" data-reconcile-register ${chosen.length && !r.busy ? '' : 'disabled'}>${r.busy ? 'Registrando…' : chosen.length ? `Registrar ${chosen.length === 1 ? '1 pago' : `${chosen.length} pagos`} · Q ${escapeHtml(formatAmount(total))}` : 'Marca los pagos a registrar'}</button></div>
    </section>
    ${stillDue.length ? `<section class="section">
      <div class="section-head"><div><h2>Pendientes de ${escapeHtml(monthLabel(parseDayKey(`${r.period}-01`)))} que no salen en este listado</h2><p>${stillDue.length === 1 ? '1 alumno' : `${stillDue.length} alumnos`}. Puede que hayan pagado por otro medio: revísalos en Pagos.</p></div></div>
      <p class="payment-meta reconcile-missing">${stillDue.slice(0, 40).map((pay) => `${escapeHtml(pay.student)} (Q ${escapeHtml(formatAmount(balanceOf(pay)))})`).join(' · ')}${stillDue.length > 40 ? ` y ${stillDue.length - 40} más` : ''}</p>
    </section>` : ''}`;
}

function renderAdminReconcile() {
  const r = reconcileState();
  return `
    <header class="page-heading">
      <div><p class="eyebrow">Pagos · Conciliación</p><h1>Conciliar<br/>listados.</h1><p>Pega el listado de VisaLink, de transferencias o de débitos automáticos que te comparten el día ${PAYMENT_DUE_DAY}. La app busca a cada alumno y registra solo los pagos que marques.</p></div>
      <div class="heading-actions"><button class="button button--light" type="button" data-go="pagos">← Volver a Pagos</button></div>
    </header>
    <section class="section">
      <form id="reconcileForm" class="surface-card">
        <div class="form-grid">
          <label class="field"><span>Origen del listado</span><select name="source" ${r.busy ? 'disabled' : ''}>${RECONCILE_SOURCES.map((value) => `<option ${value === r.source ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select></label>
          <label class="field"><span>Mes que pagan</span><select name="period" ${r.busy ? 'disabled' : ''}>${reconcilePeriodOptions(r.period)}</select></label>
          <label class="field field--wide"><span>Filas del listado</span><textarea name="raw" rows="6" placeholder="Copia las filas en Excel (con la fila de títulos) y pégalas aquí." ${r.busy ? 'disabled' : ''}>${escapeHtml(r.raw)}</textarea></label>
          <label class="field field--wide"><span>O sube el archivo en CSV</span><input type="file" name="file" accept=".csv,.txt,.tsv,text/csv,text/plain" ${r.busy ? 'disabled' : ''} /></label>
        </div>
        <p class="modal-note">Un Excel (.xlsx) se guarda como «CSV» desde Excel, o se copian y pegan sus filas. El mes se puede cambiar en cada fila.</p>
        <div class="form-actions"><button class="button button--red" type="submit" ${r.busy ? 'disabled' : ''}>Revisar listado</button></div>
      </form>
    </section>
    <div id="reconcileResults">${reconcileResultsMarkup()}</div>
  `;
}

function refreshReconcileResults(focusSelector = null) {
  const container = elements.content.querySelector('#reconcileResults');
  if (!container) return;
  container.innerHTML = reconcileResultsMarkup();
  if (focusSelector) container.querySelector(focusSelector)?.focus();
}

function loadReconcileText(text) {
  const r = reconcileState();
  r.raw = text;
  r.table = buildReconcileTable(text);
  r.note = '';
  if (!r.table) {
    r.items = [];
    r.note = 'No se encontraron filas. Copia las filas del listado (con la fila de títulos) y pégalas.';
  } else {
    r.mapping = guessReconcileMapping(r.table);
    r.items = [];
    buildReconcileItems();
  }
  renderAndFocus();
}

function handleReconcileSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const r = reconcileState();
  r.source = form.elements.source.value;
  r.period = form.elements.period.value;
  loadReconcileText(form.elements.raw.value);
}

function handleReconcileFile(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (/\.xlsx?$/i.test(file.name)) {
    reconcileState().note = '';
    showToast('Guárdalo como CSV', 'La app no lee archivos de Excel. En Excel: Archivo › Guardar como › CSV. O copia las filas y pégalas.');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const form = input.closest('form');
    const r = reconcileState();
    r.source = form.elements.source.value;
    r.period = form.elements.period.value;
    loadReconcileText(String(reader.result || ''));
  };
  reader.onerror = () => showToast('No se pudo leer el archivo', 'Intenta de nuevo o copia y pega las filas.');
  reader.readAsText(file);
}

function handleReconcileChange(target) {
  const r = reconcileState();
  if (target.matches('#reconcileForm select[name="source"]')) {
    r.source = target.value;
    if (r.table) { buildReconcileItems(); refreshReconcileResults(); }
    return;
  }
  if (target.matches('#reconcileForm select[name="period"]')) {
    // El mes general vale para las filas que nadie cambió a mano.
    r.period = target.value;
    if (r.table) buildReconcileItems();
    refreshReconcileResults();
    return;
  }
  if (target.matches('[data-reconcile-map]')) {
    const field = target.dataset.reconcileMap;
    if (target.value === '') delete r.mapping[field];
    else r.mapping[field] = Number(target.value);
    buildReconcileItems();
    refreshReconcileResults(`[data-reconcile-map="${field}"]`);
    return;
  }
  const index = Number(target.dataset.reconcileStudent ?? target.dataset.reconcilePeriod ?? target.dataset.reconcileInclude);
  const item = r.items.find((entry) => entry.index === index);
  if (!item) return;
  item.manual = true;
  if (target.matches('[data-reconcile-student]')) {
    // Elegido a mano: cuenta como seguro y se marca si está listo.
    item.studentId = target.value;
    item.confidence = target.value ? 'alta' : 'ninguna';
    item.include = null;
  } else if (target.matches('[data-reconcile-period]')) {
    item.period = target.value;
    item.manualPeriod = true;
    item.include = null;
  } else {
    item.include = target.checked;
  }
  evaluateReconcileItems();
  const attr = target.dataset.reconcileStudent !== undefined ? 'data-reconcile-student' : target.dataset.reconcilePeriod !== undefined ? 'data-reconcile-period' : 'data-reconcile-include';
  refreshReconcileResults(`[${attr}="${index}"]`);
}

async function registerReconcileItems() {
  const r = reconcileState();
  const chosen = r.items.filter((item) => !item.skip && item.include);
  if (!chosen.length || r.busy) return;
  r.busy = true;
  r.note = '';
  refreshReconcileResults();
  let ok = 0;
  let failed = 0;
  let totalAmount = 0;
  for (const item of chosen) {
    try {
      const prepared = preparePaymentRecord({ studentId: item.studentId, period: item.period, amount: item.amount, method: r.source, reference: item.notes });
      const key = item.submitKey || item.key;
      prepared.abono.key = key;
      if (isSupabaseConnected) {
        const server = await syncRemotePayment({
          studentCardId: item.studentId,
          amount: item.amount,
          method: r.source,
          period: item.period,
          receiptNumber: null,
          notes: item.notes,
          idempotencyKey: key
        });
        const confirmed = server.recordedAt ? new Date(server.recordedAt) : TODAY;
        Object.assign(prepared.abono, { id: server.id, amount: server.amount, method: server.method, reference: server.reference ?? item.notes, paidAt: dayKey(confirmed), date: shortDate(confirmed) });
      }
      const record = buildMonthRecord(prepared);
      try {
        commitPaymentRecord({ ...prepared, record });
      } catch (error) {
        if (!isSupabaseConnected) throw error;
        state.payments = [record, ...state.payments.filter((pay) => !(pay.studentId === record.studentId && pay.period === record.period))];
      }
      item.result = { ok: true };
      ok += 1;
      totalAmount += Number(item.amount) || 0;
    } catch (err) {
      item.result = { ok: false, error: isSupabaseConnected ? paymentErrorText(err) : err.message };
      failed += 1;
    }
  }
  r.busy = false;
  if (ok > 0) track('reconcile_registered', { rows: ok, total_amount: totalAmount });
  if (isSupabaseConnected) {
    try {
      const remotePayments = await fetchRemotePayments(state.students);
      if (Array.isArray(remotePayments)) {
        state.payments = remotePayments;
        persistOrWarn(state);
      }
    } catch (err) {
      console.warn('[In Motion] No se pudieron recargar los pagos:', err.message);
    }
  }
  // Las filas con error quedan como estaban para corregirlas y reintentar. Si la base sí
  // la guardó (se perdió la respuesta), al recargar sale como ya registrada y cuenta como hecha.
  r.items.forEach((item) => { if (item.result && !item.result.ok) item.include = null; });
  evaluateReconcileItems();
  ok = 0;
  failed = 0;
  // Una fila cuenta como registrada si su propio pago quedó en la base: su llamada salió
  // bien, o su clave está en un abono de ese mismo alumno y mes (se perdió la respuesta).
  for (const item of chosen) {
    if (item.status === 'registrado' || (item.status === 'ya_cargado' && item.loadedSame)) {
      ok += 1;
      item.status = 'registrado';
      item.detail = 'Registrado.';
    } else {
      failed += 1;
      if (item.result && !item.result.ok) item.detail = item.result.error;
    }
  }
  r.note = failed
    ? `${ok === 1 ? 'Se registró' : 'Se registraron'} ${ok} de ${chosen.length}. ${failed === 1 ? '1 fila no se pudo registrar' : `${failed} filas no se pudieron registrar`}: mira el estado de cada una.`
    : `Listo: ${ok === 1 ? 'se registró 1 pago' : `se registraron ${ok} pagos`}. Puedes volver a cargar este listado sin duplicar nada.`;
  refreshReconcileResults();
  showToast(failed ? 'Conciliación con pendientes' : 'Conciliación lista', r.note);
}

function renderAdminAttendance() {
  // Cada clase con su lista más reciente: cuántos vinieron de cuántos en lista, o si
  // falta pasarla. «Pasar lista» abre la misma pantalla que usa el maestro.
  const classes = [...scheduledClasses()].sort((a, b) => (((a.weekday + 6) % 7) - ((b.weekday + 6) % 7)) || (timeValue(a.time) - timeValue(b.time)));
  const rows = classes.map((item) => {
    const date = listSessionsFor(item, 1)[0];
    const inList = rosterFor(item.id).length;
    const taken = sessionTaken(item.id, date);
    const marked = attendanceFor(item.id, date).length;
    const ended = classEnded(item, date);
    return { item, date, inList, taken, marked, ended };
  });
  const missing = rows.filter((row) => row.ended && !row.taken && row.inList).length;
  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Registro de asistencia</p>
        <h1>Cada llegada<br/>cuenta.</h1>
        <p>La lista más reciente de cada clase. ${missing ? `${missing === 1 ? '1 clase ya terminó' : `${missing} clases ya terminaron`} sin lista.` : 'Todas las clases que ya pasaron tienen lista.'}</p>
      </div>
      <div class="heading-actions">
        ${PASSES_ENABLED ? '<button class="button button--red" type="button" data-open-validate-pass>Validar pase</button>' : ''}
        ${ATTENDANCE_ENABLED ? '<button class="button button--light" type="button" data-open-scan>Simular escáner QR</button>' : ''}
      </div>
    </header>
    <div class="table-wrap table-wrap--stack table-wrap--classes"><table class="data-table"><thead><tr><th scope="col">Clase</th><th scope="col">Fecha y hora</th><th scope="col">Maestro</th><th scope="col">Asistencia</th><th scope="col">Acción</th></tr></thead><tbody>${rows.map((row) => `<tr>
      <td data-label="Clase"><strong>${escapeHtml(row.item.name)}</strong></td>
      <td data-label="Fecha">${escapeHtml(sessionLabel(row.date))} · ${escapeHtml(row.item.time)}</td>
      <td data-label="Maestro">${escapeHtml(row.item.teacherId || DEMO_MODE ? row.item.teacher : 'Por asignar')}</td>
      <td data-label="Asistencia">${row.taken
        ? `<span class="status-pill is-paid">${row.marked} de ${row.inList}</span>`
        : row.ended && row.inList ? '<span class="status-pill is-mora">Sin lista</span>' : `<span class="status-pill">${row.inList ? 'Por pasar' : 'Sin alumnos'}</span>`}</td>
      <td data-label="Acción"><button class="table-action" type="button" data-take-attendance="${escapeHtml(row.item.id)}" data-session-date="${escapeHtml(dayKey(row.date))}">${row.taken ? 'Ver lista' : 'Pasar lista'}</button></td>
    </tr>`).join('')}</tbody></table></div>
    <p class="modal-note">La lista de cada clase son los alumnos activos que la eligieron o cuyo plan la cubre. El maestro asignado puede pasarla o corregirla hasta dos semanas después; administración, cualquier fecha.</p>
  `;
}

let passFilterDate = 'today';
let passFilterType = 'all';
let passFilterPayment = 'all';
let passFilterStatus = 'all';
let passSearchQuery = '';

function filteredPassesList() {
  const passes = state.singlePasses || [];
  return passes.filter((pass) => {
    if (passFilterDate === 'today') {
      if (pass.date !== dayKey(TODAY)) return false;
    } else if (passFilterDate !== 'all' && passFilterDate) {
      if (pass.date !== passFilterDate) return false;
    }
    if (passFilterType !== 'all' && pass.type !== passFilterType) return false;
    if (passFilterPayment !== 'all' && pass.paymentStatus !== passFilterPayment) return false;
    const status = passStatus(pass);
    if (passFilterStatus !== 'all' && status !== passFilterStatus) return false;
    if (passSearchQuery) {
      const q = passSearchQuery.toLowerCase().trim();
      const matchName = (pass.studentName || '').toLowerCase().includes(q);
      const matchCode = (pass.code || '').toLowerCase().includes(q);
      const matchId = (pass.id || '').toLowerCase().includes(q);
      const matchClass = (pass.className || '').toLowerCase().includes(q);
      const matchTeacher = (pass.teacher || '').toLowerCase().includes(q);
      const matchStudentId = (pass.studentId || '').toLowerCase().includes(q);
      if (!matchName && !matchCode && !matchId && !matchClass && !matchTeacher && !matchStudentId) return false;
    }
    return true;
  });
}

function adminPassRows(passes = filteredPassesList()) {
  if (!passes.length) {
    return `<tr><td colspan="9" style="text-align:center;padding:32px 16px"><div class="empty-state"><strong>Sin pases que coincidan</strong>Prueba ajustando los filtros de fecha, tipo o estado, o emite un nuevo pase.</div></td></tr>`;
  }
  return passes.map((pass) => {
    const status = passStatus(pass);
    const isToday = pass.date === dayKey(TODAY);
    return `
      <tr data-pass-row="${escapeHtml(pass.id)}">
        <td><strong class="code-mono">${escapeHtml(pass.code)}</strong></td>
        <td>
          <div class="person-cell">
            <span class="avatar" aria-hidden="true">${escapeHtml(initials(pass.studentName))}</span>
            <div>
              <strong>${escapeHtml(pass.studentName)}</strong>
              <small class="payment-meta">${pass.isVisitor ? `Visitante · ${escapeHtml(pass.contact || 'Sin contacto')}` : `Alumno (${escapeHtml(pass.studentId)})`}</small>
            </div>
          </div>
        </td>
        <td><span class="status-pill ${pass.type === 'trial' ? 'is-trial' : 'is-private'}">${escapeHtml(passTypeLabel(pass.type))}</span></td>
        <td>
          <div><strong>${escapeHtml(pass.className)}</strong></div>
          <small class="payment-meta">${formatDayKeyReadable(pass.date)} · ${escapeHtml(pass.time)}</small>
        </td>
        <td>${escapeHtml(pass.teacher)}</td>
        <td><strong>Q ${escapeHtml(pass.amount)}</strong></td>
        <td>
          <span class="${passPaymentPillClass(pass.paymentStatus)}">${passPaymentStatusLabel(pass.paymentStatus)}</span>
          ${pass.paymentMethod ? `<br/><small class="payment-meta">${escapeHtml(pass.paymentMethod)}</small>` : ''}
        </td>
        <td>
          <span class="${passStatusPillClass(status)}">${passStatusLabel(status)}</span>
          ${status === 'used' && pass.attendedAt ? `<br/><small class="payment-meta">${formatDateTime(pass.attendedAt)}</small>` : ''}
          ${status === 'cancelled' && pass.cancelReason ? `<br/><small class="payment-meta" title="${escapeHtml(pass.cancelReason)}">Cancelado</small>` : ''}
        </td>
        <td>
          <div class="pass-actions-cell">
            <button class="button button--small button--light" type="button" data-view-pass="${escapeHtml(pass.id)}" aria-label="Ver pase ${escapeHtml(pass.code)}">Ver</button>
            ${pass.paymentStatus === 'pending' && pass.status !== 'cancelled' ? `<button class="button button--small button--red" type="button" data-collect-pass="${escapeHtml(pass.id)}" aria-label="Cobrar pase ${escapeHtml(pass.code)}">Cobrar</button>` : ''}
            ${status === 'available' && isToday ? `<button class="button button--small button--red" type="button" data-open-validate-pass="${escapeHtml(pass.code)}" aria-label="Validar asistencia de ${escapeHtml(pass.code)}">Validar</button>` : ''}
            ${status === 'available' ? `<button class="button button--small button--light" type="button" data-cancel-pass="${escapeHtml(pass.id)}" aria-label="Cancelar pase ${escapeHtml(pass.code)}">Anular</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function adminPassCardsMobile(passes = filteredPassesList()) {
  if (!passes.length) {
    return `<div class="empty-state"><strong>Sin pases que coincidan</strong>Prueba cambiando los filtros o emite un nuevo pase.</div>`;
  }
  return passes.map((pass) => {
    const status = passStatus(pass);
    const isToday = pass.date === dayKey(TODAY);
    return `
      <article class="surface-card pass-mobile-card" data-pass-card="${escapeHtml(pass.id)}">
        <div class="pass-mobile-card-top">
          <div class="pass-mobile-card-id">
            <strong class="code-mono">${escapeHtml(pass.code)}</strong>
            <span class="status-pill ${pass.type === 'trial' ? 'is-trial' : 'is-private'}">${escapeHtml(passTypeLabel(pass.type))}</span>
          </div>
          <div class="pass-mobile-card-status">
            <span class="${passStatusPillClass(status)}">${passStatusLabel(status)}</span>
            <span class="${passPaymentPillClass(pass.paymentStatus)}">${passPaymentStatusLabel(pass.paymentStatus)}</span>
          </div>
        </div>

        <div class="pass-mobile-card-person">
          <strong>${escapeHtml(pass.studentName)}</strong>
          <small class="payment-meta">${pass.isVisitor ? `Visitante · ${escapeHtml(pass.contact || 'Sin tel')}` : `Alumno (${escapeHtml(pass.studentId)})`}</small>
        </div>

        <div class="pass-mobile-card-details">
          <div><span class="detail-label">Clase:</span> <strong>${escapeHtml(pass.className)}</strong></div>
          <div><span class="detail-label">Horario:</span> ${formatDayKeyReadable(pass.date)} · ${escapeHtml(pass.time)}</div>
          <div><span class="detail-label">Profesor:</span> ${escapeHtml(pass.teacher)}</div>
          <div><span class="detail-label">Importe:</span> <strong>Q ${escapeHtml(pass.amount)}</strong> ${pass.paymentMethod ? `(${escapeHtml(pass.paymentMethod)})` : ''}</div>
        </div>

        ${status === 'used' && pass.attendedAt ? `
        <div class="pass-mobile-card-usage">
          <small>Asistencia: ${formatDateTime(pass.attendedAt)} por ${escapeHtml(pass.attendedBy || 'Personal')}</small>
          ${pass.attendedPendingAuth ? `<br/><small style="color:var(--brand-red)">* Excepción: cobro pendiente (${escapeHtml(pass.pendingAuthNote || '')})</small>` : ''}
        </div>` : ''}

        ${status === 'cancelled' && pass.cancelReason ? `
        <div class="pass-mobile-card-usage" style="color:var(--brand-red)">
          <small>Cancelado: ${escapeHtml(pass.cancelReason)}</small>
        </div>` : ''}

        <div class="pass-mobile-card-actions">
          <button class="button button--small button--light" type="button" data-view-pass="${escapeHtml(pass.id)}">Ver pase</button>
          ${pass.paymentStatus === 'pending' && pass.status !== 'cancelled' ? `<button class="button button--small button--red" type="button" data-collect-pass="${escapeHtml(pass.id)}">Cobrar</button>` : ''}
          ${status === 'available' && isToday ? `<button class="button button--small button--red" type="button" data-open-validate-pass="${escapeHtml(pass.code)}">Validar</button>` : ''}
          ${status === 'available' ? `<button class="button button--small button--light" type="button" data-cancel-pass="${escapeHtml(pass.id)}">Anular</button>` : ''}
        </div>
      </article>
    `;
  }).join('');
}

function renderAdminPasses() {
  const allPasses = state.singlePasses || [];
  const todayPasses = allPasses.filter((p) => p.date === dayKey(TODAY));
  const pendingAmount = allPasses.filter((p) => p.paymentStatus === 'pending' && passStatus(p) !== 'cancelled').reduce((sum, p) => sum + p.amount, 0);
  const attendedCount = allPasses.filter((p) => p.status === 'used').length;
  const filtered = filteredPassesList();

  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Control de pases · Pruebas y particulares</p>
        <h1>Pases individuales.<br/>Acceso ágil.</h1>
        <p>Emisión, cobro y validación de asistencia para clases de prueba (Q60) y sesiones particulares.</p>
      </div>
      <div class="heading-actions">
        <button class="button button--red" type="button" data-open-create-pass>+ Crear pase</button>
        <button class="button button--light" type="button" data-open-validate-pass>Validar pase</button>
      </div>
    </header>

    <section class="split-grid" style="margin-bottom:24px">
      <article class="surface-card">
        <p class="eyebrow">Pases programados para hoy</p>
        <p class="payment-amount">${todayPasses.length}</p>
        <p class="payment-meta">${todayPasses.filter((p) => passStatus(p) === 'used').length} asistencias ya marcadas hoy.</p>
      </article>
      <article class="surface-card">
        <p class="eyebrow">Cobro pendiente en pases</p>
        <p class="payment-amount">Q ${escapeHtml(pendingAmount.toLocaleString('es-GT'))}</p>
        <p class="payment-meta">${allPasses.filter((p) => p.paymentStatus === 'pending' && passStatus(p) !== 'cancelled').length} pases pendientes de cobro.</p>
      </article>
      <article class="surface-card">
        <p class="eyebrow">Total asistencias con pase</p>
        <p class="payment-amount">${attendedCount}</p>
        <p class="payment-meta">Pases utilizados acumulados en la demo.</p>
      </article>
    </section>

    <section class="pass-filters-section surface-card" style="margin-bottom:24px">
      <div class="pass-filter-controls">
        <div class="pass-date-row">
          <label class="field-inline">
            <span>Fecha:</span>
            <input type="date" id="passDateInput" value="${passFilterDate === 'today' ? dayKey(TODAY) : (passFilterDate === 'all' ? '' : passFilterDate)}" />
          </label>
          <button type="button" class="filter-chip ${passFilterDate === 'today' ? 'is-active' : ''}" data-pass-date="today">Hoy</button>
          <button type="button" class="filter-chip ${passFilterDate === 'all' ? 'is-active' : ''}" data-pass-date="all">Todas las fechas</button>
        </div>

        <label class="search-box pass-search-box">
          <span aria-hidden="true">⌕</span>
          <span class="sr-only">Buscar pase</span>
          <input id="passSearchInput" type="search" placeholder="Buscar por nombre, alumno o código..." value="${escapeHtml(passSearchQuery)}" autocomplete="off" />
        </label>
      </div>

      <div class="filter-group-stack">
        <div class="filter-row" role="group" aria-label="Filtrar por tipo de pase">
          <span class="filter-group-label">Tipo:</span>
          <button class="filter-chip ${passFilterType === 'all' ? 'is-active' : ''}" type="button" data-pass-type="all">Todos</button>
          <button class="filter-chip ${passFilterType === 'trial' ? 'is-active' : ''}" type="button" data-pass-type="trial">Pruebas (Q60)</button>
          <button class="filter-chip ${passFilterType === 'private' ? 'is-active' : ''}" type="button" data-pass-type="private">Particulares</button>
        </div>

        <div class="filter-row" role="group" aria-label="Filtrar por pago">
          <span class="filter-group-label">Pago:</span>
          <button class="filter-chip ${passFilterPayment === 'all' ? 'is-active' : ''}" type="button" data-pass-pay="all">Todos</button>
          <button class="filter-chip ${passFilterPayment === 'paid' ? 'is-active' : ''}" type="button" data-pass-pay="paid">Pagados</button>
          <button class="filter-chip ${passFilterPayment === 'pending' ? 'is-active' : ''}" type="button" data-pass-pay="pending">Pendientes</button>
        </div>

        <div class="filter-row" role="group" aria-label="Filtrar por estado del pase">
          <span class="filter-group-label">Estado:</span>
          <button class="filter-chip ${passFilterStatus === 'all' ? 'is-active' : ''}" type="button" data-pass-status="all">Todos</button>
          <button class="filter-chip ${passFilterStatus === 'available' ? 'is-active' : ''}" type="button" data-pass-status="available">Disponibles</button>
          <button class="filter-chip ${passFilterStatus === 'used' ? 'is-active' : ''}" type="button" data-pass-status="used">Utilizados</button>
          <button class="filter-chip ${passFilterStatus === 'cancelled' ? 'is-active' : ''}" type="button" data-pass-status="cancelled">Cancelados</button>
          <button class="filter-chip ${passFilterStatus === 'expired' ? 'is-active' : ''}" type="button" data-pass-status="expired">Vencidos</button>
        </div>
      </div>
    </section>

    <div class="section-head" style="margin-top:20px">
      <div>
        <h2>Listado de pases</h2>
        <p id="passListCount">${filtered.length} pase${filtered.length === 1 ? '' : 's'} encontrado${filtered.length === 1 ? '' : 's'}.</p>
      </div>
    </div>

    <div class="table-wrap pass-table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Código</th>
            <th scope="col">Persona</th>
            <th scope="col">Tipo</th>
            <th scope="col">Clase y horario</th>
            <th scope="col">Profesor</th>
            <th scope="col">Importe</th>
            <th scope="col">Pago</th>
            <th scope="col">Estado</th>
            <th scope="col">Acción</th>
          </tr>
        </thead>
        <tbody id="passTableBody">
          ${adminPassRows(filtered)}
        </tbody>
      </table>
    </div>

    <div class="pass-cards-mobile" id="passCardsMobile">
      ${adminPassCardsMobile(filtered)}
    </div>

    <p class="modal-note" style="margin-top:24px">Demostración local: los pases y sus asistencias se almacenan en este navegador y no consumen créditos de planes regulares.</p>
  `;
}

// ---------------------------------------------------------------------------
// Tutor: vista de solo lectura. Ve a sus propios hijos y nada mas. Sin pagar,
// sin justificar ausencias y sin estadisticas: eso no esta en el arranque.
// ---------------------------------------------------------------------------

function childCardMarkup(child) {
  const next = nextClassForStudent(child.id);
  const last = lastAttendanceFor(child.id);
  const payment = monthlyPaymentFor(child.id);
  const plan = planForStudent(child.id);
  const paid = payment?.status === 'Pagado';
  const withoutPlan = !payment && plan.noPlan;
  const level = child.level && child.level !== 'Sin nivel' ? ` · ${child.level}` : '';
  return `
    <article class="surface-card child-card">
      <div class="person-cell">
        <span class="avatar" aria-hidden="true">${escapeHtml(initials(child.name))}</span>
        <span><strong>${escapeHtml(child.name)}</strong><small>${escapeHtml(child.id)}${escapeHtml(level)}</small></span>
      </div>
      <dl class="child-facts">
        <div><dt>Próxima clase</dt><dd>${next ? `<strong>${escapeHtml(next.name)}</strong>${escapeHtml(next.day)} · ${escapeHtml(next.time)} · ${escapeHtml(next.teacher)}` : 'Todavía no tiene clases asignadas. Recepción las agrega con su plan.'}</dd></div>
        <div><dt>Mensualidad de ${escapeHtml(monthName(TODAY))}</dt><dd>${withoutPlan
          ? 'Recepción está completando su plan. No tienes que hacer nada.'
          : `<strong>${payment ? escapeHtml(`Q ${formatAmount(shownMonthAmount(payment))}`) : escapeHtml(priceText(plan.price))} <span class="status-pill ${paid ? 'is-paid' : (paymentStatus(payment) === 'En mora' ? 'is-mora' : 'is-due')}">${escapeHtml(paymentStatus(payment))}</span></strong>${escapeHtml(plan.noPlan ? 'Plan por confirmar en recepción' : plan.planName)}${payment ? '' : ' · todavía no se ha abierto el mes'}`}</dd></div>
        ${last ? `<div><dt>Última asistencia</dt><dd>${escapeHtml(last.label)} · ${escapeHtml(last.className)}</dd></div>` : ''}
      </dl>
      <div class="form-actions">
        ${withoutPlan ? '' : `<button class="button button--light button--small" type="button" data-child-payment="${escapeHtml(child.id)}" aria-label="Ver mensualidad de ${escapeHtml(child.name)}">Ver mensualidad</button>`}
        <button class="button button--small" type="button" data-child-carnet="${escapeHtml(child.id)}" aria-label="Ver carné de ${escapeHtml(child.name)}">Ver carné</button>
      </div>
    </article>
  `;
}

function consentCardMarkup(guardian) {
  const hasConsent = Boolean(guardian?.consentSignedAt);
  const signed = hasConsent ? parseDayKey(guardian.consentSignedAt) : null;
  const isDemo = Boolean(guardian?.isDemo);

  if (!hasConsent) {
    return `
      <article class="surface-card">
        <p class="eyebrow">Manejo de datos de menores</p>
        <h3>Sin constancia registrada</h3>
        <p class="payment-meta">${escapeHtml(guardian.name)}<br/>No se ha registrado una constancia de consentimiento para este encargado.</p>
        <p class="payment-meta" style="margin-top:16px">Como encargado, solo puedes ver la información de tus hijos.</p>
        <div class="form-actions"><button class="button button--light button--small" type="button" data-open-consent>Ver constancia</button></div>
      </article>
    `;
  }

  return `
    <article class="surface-card">
      <p class="eyebrow">Manejo de datos de menores${isDemo ? ' · Ejemplo demo' : ''}</p>
      <h3>Consentimiento firmado</h3>
      <p class="payment-meta">${escapeHtml(guardian.name)}<br/>Firmado el ${escapeHtml(shortDate(signed))} ${signed.getFullYear()}${isDemo ? ' (ejemplo demo)' : ''}</p>
      <p class="payment-meta" style="margin-top:16px">Como encargado, solo puedes ver la información de tus hijos.</p>
      <div class="form-actions"><button class="button button--light button--small" type="button" data-open-consent>Ver constancia</button></div>
    </article>
  `;
}

function renderGuardianHome() {
  const guardian = currentGuardian();
  if (isSupabaseConnected && !guardian) {
    return `
      <header class="page-heading">
        <div>
          <p class="eyebrow">${escapeHtml(shortDayLabel(TODAY))}</p>
          <h1>Hola,<br/><span>Sin perfil de encargado.</span></h1>
        </div>
      </header>
      <div class="empty-state">
        <strong>Perfil de encargado no vinculado</strong>
        Tu cuenta (${escapeHtml(authenticatedUser?.email || '')}) no tiene un perfil de encargado asociado.
      </div>
    `;
  }
  const children = childrenOf(guardian);
  const firstName = guardian?.firstName || (guardian?.name ? guardian.name.split(' ')[0] : 'Encargado');
  // De todos los hijos, el que baila primero.
  const upcoming = children
    .map((child) => ({ child, next: nextClassForStudent(child.id) }))
    .filter((entry) => entry.next)
    .sort((a, b) => a.next.startsAt - b.next.startsAt)[0];
  const hello = `${greeting()}, ${firstName}`;
  const stage = upcoming
    ? stageFrame({
      hello,
      live: upcoming.next.isOngoing,
      main: stageClock(upcoming.next, { verb: `baila ${upcoming.child.name.split(' ')[0]}`, meta: `${upcoming.child.name.split(' ')[0]} · ${upcoming.next.teacher} · ${upcoming.next.room}` }),
      actions: `
        <button class="button button--red" type="button" data-child-carnet="${escapeHtml(upcoming.child.id)}" aria-label="Ver carné de ${escapeHtml(upcoming.child.name)}">Ver carné</button>
        <button class="button stage-ghost" type="button" data-class-detail="${escapeHtml(upcoming.next.id)}" data-context-date="${escapeHtml(dayKey(upcoming.next.date))}">Ver detalles</button>`
    })
    : stageFrame({
      hello,
      main: stageText({
        when: '¡Bailando se vive mejor!',
        title: children.length ? 'Su próxima clase aparecerá aquí' : 'Todavía no hay alumnos a tu cargo',
        text: children.length ? 'Recepción está completando su horario.' : 'Pide en recepción que vinculen a tus hijos con tu cuenta.'
      }),
      actions: children.length ? '<button class="button button--red" type="button" data-go="carnet">Ver carnés</button>' : ''
    });
  return `
    ${stage}
    ${feedbackReplyNotice()}
    ${analyticsNoticeCard()}
    ${children.length || guardian ? `<section class="section">
      <div class="section-head"><div><h2>A tu cargo</h2><p>Clase, mensualidad y carné. Esta vista es de solo consulta.</p></div></div>
      <div class="cards-grid">
        ${children.map(childCardMarkup).join('')}
        ${guardian ? consentCardMarkup(guardian) : ''}
      </div>
    </section>` : ''}
    ${homePromptCard()}
    ${feedbackCard()}
  `;
}

function guardianCarnetMarkup() {
  const child = studentById(activeChildId);
  if (!child) return '<div class="empty-state"><strong>Sin alumnos a cargo</strong>No hay ningún alumno seleccionado o vinculado a este encargado.</div>';
  const next = nextClassForStudent(child.id);
  return `
    <div class="member-card-wrap">
      ${memberCardMarkup(child)}
      <aside class="surface-card member-info-card">
        <div>
          <p class="eyebrow">Recepción</p>
          <h2>${escapeHtml(child.name.split(' ')[0])} en la academia</h2>
          <p class="payment-meta">${next ? `Muestra este carné al llegar a <strong>${escapeHtml(next.name)}</strong>, ${escapeHtml(next.day.toLowerCase())} a las ${escapeHtml(next.time)}.` : 'Muestra este carné en recepción al llegar a la academia.'} El carné es permanente y no caduca con el ciclo de pago.</p>
        </div>
        <div class="member-info-badges">
          <div class="info-badge">
            <span class="info-badge-label">N.º de carné</span>
            <strong>${escapeHtml(child.id)}</strong>
          </div>
          <div class="info-badge">
            <span class="info-badge-label">Nivel asignado</span>
            <strong>${escapeHtml(child.level)}</strong>
          </div>
        </div>
      </aside>
    </div>
    ${membershipStatusMarkup(child)}
  `;
}

function updatePassViews() {
  const filtered = filteredPassesList();
  const tableBody = elements.content.querySelector('#passTableBody');
  if (tableBody) tableBody.innerHTML = adminPassRows(filtered);
  const cardsContainer = elements.content.querySelector('#passCardsMobile');
  if (cardsContainer) cardsContainer.innerHTML = adminPassCardsMobile(filtered);
  const countEl = elements.content.querySelector('#passListCount');
  if (countEl) countEl.textContent = `${filtered.length} pase${filtered.length === 1 ? '' : 's'} encontrado${filtered.length === 1 ? '' : 's'}.`;

  // Update active chips
  elements.content.querySelectorAll('[data-pass-date]').forEach((btn) => {
    const active = btn.dataset.passDate === passFilterDate;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  elements.content.querySelectorAll('[data-pass-type]').forEach((btn) => {
    const active = btn.dataset.passType === passFilterType;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  elements.content.querySelectorAll('[data-pass-pay]').forEach((btn) => {
    const active = btn.dataset.passPay === passFilterPayment;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  elements.content.querySelectorAll('[data-pass-status]').forEach((btn) => {
    const active = btn.dataset.passStatus === passFilterStatus;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function openCreatePassModal() {
  if (!allowPassAction(true)) return;
  openModal({
    title: 'Crear nuevo pase',
    eyebrow: 'Pruebas y particulares · Emisión',
    body: `
      <form id="createPassForm" class="form-stack">
        <fieldset class="form-group">
          <legend class="field-legend">¿Para quién es el pase?</legend>
          <div class="radio-row">
            <label class="radio-label">
              <input type="radio" name="personType" value="visitor" checked id="createPassPersonVisitor" />
              <span>Visitante nuevo</span>
            </label>
            <label class="radio-label">
              <input type="radio" name="personType" value="student" id="createPassPersonStudent" />
              <span>Alumno registrado</span>
            </label>
          </div>

          <div id="visitorFields" class="form-subfields" style="margin-top:12px">
            <label class="field">
              <span>Nombre completo *</span>
              <input type="text" name="visitorName" id="createPassVisitorName" placeholder="Ej. Mariana Morales" required />
            </label>
            <label class="field">
              <span>Teléfono / Contacto *</span>
              <input type="tel" name="visitorContact" id="createPassVisitorContact" placeholder="Ej. 5555-4421" required />
            </label>
            <p class="modal-note">No se requiere contratar un plan ni inscribir al visitante en el padrón regular.</p>
          </div>

          <div id="studentFields" class="form-subfields is-hidden" style="margin-top:12px">
            <label class="field">
              <span>Seleccionar alumno *</span>
              <select name="studentId" id="createPassStudentSelect" data-student-search>
                ${[...state.students].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((s) => `<option value="${escapeHtml(s.id)}" data-search="${studentSearchText(s)}">${escapeHtml(s.name)} (${escapeHtml(s.id)}) · ${escapeHtml(s.plan)}</option>`).join('')}
              </select>
            </label>
            <p class="modal-note">Este pase no consume clases del plan regular ni modifica su saldo.</p>
          </div>
        </fieldset>

        <fieldset class="form-group">
          <legend class="field-legend">Tipo de clase</legend>
          <div class="radio-row">
            <label class="radio-label">
              <input type="radio" name="passType" value="trial" checked id="createPassTypeTrial" />
              <span>Clase de prueba (Q60)</span>
            </label>
            <label class="radio-label">
              <input type="radio" name="passType" value="private" id="createPassTypePrivate" />
              <span>Clase particular</span>
            </label>
          </div>
        </fieldset>

        <label class="field">
          <span>Importe acordado (Q) *</span>
          <input type="number" name="amount" id="createPassAmount" value="60" min="0.01" step="0.01" readonly required />
          <span class="field-hint" id="createPassAmountHint">Precio fijado para clase de prueba: Q60.</span>
        </label>

        <fieldset class="form-group">
          <legend class="field-legend">Clase y programación</legend>
          <label class="field">
            <span>Clase o sesión *</span>
            <select name="classOption" id="createPassClassSelect">
              ${classData.map((c) => `<option value="${escapeHtml(c.id)}" data-teacher="${escapeHtml(c.teacher)}" data-time="${escapeHtml(c.time)}">${escapeHtml(c.name)} · ${escapeHtml(c.teacher)} (${WEEKDAY_SHORT[c.weekday]} ${escapeHtml(c.time)})</option>`).join('')}
              <option value="custom">Sesión particular personalizada...</option>
            </select>
          </label>

          <div id="customSessionFields" class="form-subfields is-hidden" style="margin-top:12px">
            <label class="field">
              <span>Nombre de la sesión / Disciplina *</span>
              <input type="text" name="customClassName" id="createPassCustomClassName" placeholder="Ej. Técnica de Giros Salsa" />
            </label>
          </div>

          <div class="split-grid-2" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
            <label class="field">
              <span>Fecha de la clase *</span>
              <input type="date" name="passDate" id="createPassDate" value="${dayKey(TODAY)}" required />
            </label>
            <label class="field">
              <span>Horario *</span>
              <input type="text" name="passTime" id="createPassTime" value="6:00 PM" placeholder="Ej. 6:00 PM" required />
            </label>
          </div>

          <label class="field" style="margin-top:12px">
            <span>Profesor asignado *</span>
            <select name="passTeacher" id="createPassTeacher">
              ${[...new Set(classData.map(c => c.teacher).filter(Boolean))].map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('')}
            </select>
          </label>

          <p class="modal-note" id="createPassVigenciaNote" style="margin-top:8px">Vigencia: Válido hasta el final del día de la clase seleccionada (23:59 hrs).</p>
        </fieldset>

        <fieldset class="form-group">
          <legend class="field-legend">Estado del pago</legend>
          <div class="radio-row">
            <label class="radio-label">
              <input type="radio" name="paymentStatus" value="pending" checked id="createPassPayPending" />
              <span>Pendiente de pago</span>
            </label>
            <label class="radio-label">
              <input type="radio" name="paymentStatus" value="paid" id="createPassPayPaid" />
              <span>Pagado ahora</span>
            </label>
          </div>

          <div id="paymentMethodFields" class="form-subfields is-hidden" style="margin-top:12px">
            <label class="field">
              <span>Método de pago *</span>
              <select name="paymentMethod" id="createPassPaymentMethod">
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Tarjeta">Tarjeta</option>
              </select>
            </label>
            <label class="field">
              <span>Referencia / Comprobante</span>
              <input type="text" name="paymentReference" id="createPassPaymentRef" placeholder="Ej. REC-1234 o Boleta 567" />
            </label>
          </div>
        </fieldset>

        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit" id="createPassSubmitBtn">Emitir pase</button>
        </div>
      </form>
    `
  });
  updateCreatePassForm();
  const form = document.querySelector('#createPassForm');
  const selected = classData.find(c => c.id === form.elements.classOption.value);
  if (selected) form.elements.passDate.value = dayKey(addDays(new Date(), (selected.weekday - new Date().getDay() + 7) % 7));
  updateCreatePassForm();
}

function updateCreatePassForm() {
  const form = document.querySelector('#createPassForm');
  if (!form) return;

  const isVisitor = form.elements.personType?.value === 'visitor';
  const visitorFields = form.querySelector('#visitorFields');
  const studentFields = form.querySelector('#studentFields');
  const visitorName = form.querySelector('#createPassVisitorName');
  const visitorContact = form.querySelector('#createPassVisitorContact');

  if (visitorFields) visitorFields.classList.toggle('is-hidden', !isVisitor);
  if (studentFields) studentFields.classList.toggle('is-hidden', isVisitor);
  if (visitorName) visitorName.required = isVisitor;
  if (visitorContact) visitorContact.required = isVisitor;

  const isTrial = form.elements.passType?.value === 'trial';
  const amountInput = form.querySelector('#createPassAmount');
  const amountHint = form.querySelector('#createPassAmountHint');

  if (amountInput) {
    if (isTrial) {
      amountInput.value = '60';
      amountInput.readOnly = true;
      if (amountHint) amountHint.textContent = 'Precio fijado para clase de prueba: Q60.';
    } else {
      amountInput.readOnly = false;
      if (amountInput.dataset.previousType !== 'private') amountInput.value = '';
      // El importe particular lo ingresa administración, sin precio sugerido.
      if (amountHint) amountHint.textContent = 'Ingresa el importe acordado para la clase particular (mayor a Q0).';
    }
  }

  if (amountInput) amountInput.dataset.previousType = isTrial ? 'trial' : 'private';

  const isCustomClass = form.elements.classOption?.value === 'custom';
  const customFields = form.querySelector('#customSessionFields');
  const customInput = form.querySelector('#createPassCustomClassName');
  if (customFields) customFields.classList.toggle('is-hidden', !isCustomClass);
  if (customInput) customInput.required = isCustomClass;

  if (!isCustomClass) {
    const selectedOption = form.elements.classOption?.selectedOptions?.[0];
    if (selectedOption) {
      if (selectedOption.dataset.teacher && form.elements.passTeacher) {
        form.elements.passTeacher.value = selectedOption.dataset.teacher;
      }
      if (selectedOption.dataset.time && form.elements.passTime) {
        form.elements.passTime.value = selectedOption.dataset.time;
      }
    }
  }

  const isPaid = form.elements.paymentStatus?.value === 'paid';
  const paymentFields = form.querySelector('#paymentMethodFields');
  if (paymentFields) paymentFields.classList.toggle('is-hidden', !isPaid);

  const dateVal = form.elements.passDate?.value;
  const vigenciaNote = form.querySelector('#createPassVigenciaNote');
  if (vigenciaNote && dateVal) {
    vigenciaNote.textContent = `Vigencia: Válido hasta las 23:59 del ${formatDayKeyReadable(dateVal)}.`;
  }
}

function handleCreatePassSubmit(event) {
  event.preventDefault();
  if (!allowPassAction(true)) return;
  const form = event.target;
  const submitBtn = form.querySelector('#createPassSubmitBtn');
  if (submitBtn?.disabled) return;
  submitBtn.disabled = true;

  const isVisitor = form.elements.personType.value === 'visitor';
  let studentId = null;
  let studentName = '';
  let contact = '';

  if (isVisitor) {
    studentName = cleanText(form.elements.visitorName.value, 80);
    contact = cleanText(form.elements.visitorContact.value, 80);
    if (!studentName) {
      submitBtn.disabled = false;
      showToast('Datos incompletos', 'Ingresa el nombre completo del visitante.');
      return;
    }
    if (!contact) {
      submitBtn.disabled = false;
      showToast('Datos incompletos', 'Ingresa el teléfono o contacto del visitante.');
      return;
    }
  } else {
    studentId = form.elements.studentId.value;
    const student = studentById(studentId);
    if (!student) {
      submitBtn.disabled = false;
      showToast('Alumno inválido', 'Selecciona un alumno válido.');
      return;
    }
    studentName = student.name;
    contact = student.phone || '';
  }

  const passType = form.elements.passType.value === 'private' ? 'private' : 'trial';
  const amount = passType === 'trial' ? 60 : Number(form.elements.amount.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    submitBtn.disabled = false;
    showToast('Importe inválido', 'El importe de una clase particular debe ser mayor a cero.');
    return;
  }

  const classOption = form.elements.classOption.value;
  let classId = classOption;
  let className = '';
  let teacher = form.elements.passTeacher.value;
  const date = form.elements.passDate.value || dayKey(TODAY);
  const time = cleanText(form.elements.passTime.value, 30) || '6:00 PM';

  if (classOption === 'custom') {
    classId = `particular-${Date.now()}`;
    className = cleanText(form.elements.customClassName.value, 80) || 'Clase particular';
  } else {
    const regularClass = classData.find((c) => c.id === classOption);
    className = regularClass?.name || 'Clase regular';
  }

  const selectedClass = classData.find(c => c.id === classOption);
  const selectedDate = new Date(`${date}T12:00:00`);
  if (!isValidDayKey(date) || date < dayKey(new Date()) || !teacher ||
      (classOption === 'custom' && passType !== 'private') ||
      (classOption !== 'custom' && (!selectedClass || selectedDate.getDay() !== selectedClass.weekday))) {
    submitBtn.disabled = false;
    showToast('Revisa la programación', 'Elige una fecha vigente que coincida con el día de la clase. Las sesiones personalizadas son para particulares.');
    return;
  }

  const validUntil = `${date}T23:59:59`;
  const paymentStatus = form.elements.paymentStatus.value === 'paid' ? 'paid' : 'pending';
  const paymentMethod = paymentStatus === 'paid' ? (form.elements.paymentMethod?.value || 'Efectivo') : null;
  const paymentReference = paymentStatus === 'paid' ? cleanText(form.elements.paymentReference?.value, 80) : '';

  const code = generatePassCode();
  const id = `PASS-${code}`;

  const newPass = {
    id,
    code,
    type: passType,
    isVisitor,
    studentId,
    studentName,
    contact,
    classId,
    className,
    teacher,
    date,
    time,
    validUntil,
    amount,
    paymentStatus,
    paymentMethod,
    paidAt: paymentStatus === 'paid' ? dayKey(TODAY) : null,
    paymentReference,
    status: 'available',
    cancelReason: null,
    cancelledAt: null,
    cancelledBy: null,
    attendedAt: null,
    attendedBy: null,
    attendedPendingAuth: false,
    pendingAuthNote: null,
    createdAt: dayKey(TODAY)
  };

  const nextState = structuredClone(state);
  if (!Array.isArray(nextState.singlePasses)) nextState.singlePasses = [];
  nextState.singlePasses.unshift(newPass);

  try {
    persistState(nextState);
    showToast('Pase emitido', `Pase ${code} creado para ${studentName}.`);
    openPassModal(newPass.id);
    if (activeRoute === 'pases') {
      updatePassViews();
    }
  } catch (error) {
    submitBtn.disabled = false;
    showToast('Error al guardar', error.message);
  }
}

function openPassModal(passId) {
  const pass = passById(passId);
  if (!pass) return;
  const status = passStatus(pass);

  openModal({
    title: `Pase de clase · ${pass.code}`,
    eyebrow: `${passTypeLabel(pass.type)} · Identificación digital`,
    body: `
      <div class="pass-ticket-print" id="passTicketPrint">
        <div class="pass-ticket-header">
          <div class="pass-ticket-brand">
            <img src="./assets/inmotion-logo.svg" alt="In Motion" style="height:24px" />
            <span class="status-pill ${pass.type === 'trial' ? 'is-trial' : 'is-private'}">${escapeHtml(passTypeLabel(pass.type))}</span>
          </div>
          <span class="${passStatusPillClass(status)}">${passStatusLabel(status)}</span>
        </div>

        <div class="pass-ticket-body">
          <div class="pass-qr-container">
            ${passQrMarkup(pass)}
            <div class="pass-code-display">
              <small>CÓDIGO CORTO</small>
              <strong class="code-mono">${escapeHtml(pass.code)}</strong>
            </div>
          </div>

          <div class="pass-details-list">
            <div class="pass-detail-item">
              <span class="detail-label">Persona:</span>
              <span class="detail-val"><strong>${escapeHtml(pass.studentName)}</strong></span>
              <small class="payment-meta">${pass.isVisitor ? `Visitante · Tel: ${escapeHtml(pass.contact)}` : `Alumno (${escapeHtml(pass.studentId)})`}</small>
            </div>

            <div class="pass-detail-item">
              <span class="detail-label">Clase / Sesión:</span>
              <span class="detail-val">${escapeHtml(pass.className)}</span>
            </div>

            <div class="pass-detail-grid">
              <div class="pass-detail-item">
                <span class="detail-label">Fecha:</span>
                <span class="detail-val">${formatDayKeyReadable(pass.date)}</span>
              </div>
              <div class="pass-detail-item">
                <span class="detail-label">Horario:</span>
                <span class="detail-val">${escapeHtml(pass.time)}</span>
              </div>
            </div>

            <div class="pass-detail-grid">
              <div class="pass-detail-item">
                <span class="detail-label">Profesor:</span>
                <span class="detail-val">${escapeHtml(pass.teacher)}</span>
              </div>
              <div class="pass-detail-item">
                <span class="detail-label">Importe:</span>
                <span class="detail-val"><strong>Q ${escapeHtml(pass.amount)}</strong></span>
              </div>
            </div>

            <div class="pass-detail-item">
              <span class="detail-label">Estado del pago:</span>
              <span class="${passPaymentPillClass(pass.paymentStatus)}">${passPaymentStatusLabel(pass.paymentStatus)} ${pass.paymentMethod ? `(${escapeHtml(pass.paymentMethod)})` : ''}</span>
            </div>

            <div class="pass-detail-item">
              <span class="detail-label">Vigencia:</span>
              <small class="payment-meta">Hasta las 23:59 del ${formatDayKeyReadable(pass.date)}</small>
            </div>

            ${status === 'used' && pass.attendedAt ? `
            <div class="pass-detail-item pass-usage-box">
              <span class="detail-label">Asistencia registrada:</span>
              <small>${formatDateTime(pass.attendedAt)} por ${escapeHtml(pass.attendedBy || 'Personal')}</small>
              ${pass.attendedPendingAuth ? `<br/><small style="color:var(--brand-red)">* Excepción: Autorizado con cobro pendiente (${escapeHtml(pass.pendingAuthNote || '')})</small>` : ''}
            </div>` : ''}

            ${status === 'cancelled' && pass.cancelReason ? `
            <div class="pass-detail-item pass-cancel-box">
              <span class="detail-label" style="color:var(--brand-red)">Pase cancelado:</span>
              <small>${escapeHtml(pass.cancelReason)} (${formatDateTime(pass.cancelledAt)})</small>
            </div>` : ''}
          </div>
        </div>

        <p class="modal-note pass-demo-notice">Demostración local: los datos residen en este navegador. Para operar entre dispositivos se requiere backend centralizado.</p>

        <div class="modal-actions-bar">
          <button class="button button--light" type="button" data-print-pass>Imprimir / Guardar pase ⤓</button>
          ${status === 'available' && pass.date === dayKey(TODAY) ? `<button class="button button--red" type="button" data-modal-validate="${escapeHtml(pass.code)}">Validar asistencia</button>` : ''}
          ${pass.paymentStatus === 'pending' && status !== 'cancelled' && activeRole === 'admin' ? `<button class="button button--light" type="button" data-modal-open-collect="${escapeHtml(pass.id)}">Registrar cobro</button>` : ''}
          <button class="button button--light" type="button" data-close-modal>Cerrar</button>
        </div>
      </div>
    `
  });
}

function openValidatePassModal(initialCode = null) {
  if (!allowPassAction()) return;
  const query = initialCode ? String(initialCode).trim() : '';
  const foundPass = query ? passByCode(query) : null;

  if (query && !foundPass) {
    openModal({
      title: 'Validar pase individual',
      eyebrow: 'Control de acceso · Búsqueda',
      body: `
        <div class="banner banner--danger" style="margin-bottom:20px">
          <strong>Código no encontrado o mal formado</strong>
          <p>No se encontró ningún pase con el código “${escapeHtml(query)}”. Verifica que el código corto de 6 caracteres o identificador esté bien escrito.</p>
        </div>
        <form id="validatePassSearchForm" class="form-stack">
          <label class="field">
            <span>Código del pase (6 caracteres o ID completo)</span>
            <input type="text" name="passCode" id="validatePassInput" placeholder="Ej. 8F2K9M o INM-PASS-8F2K9M" value="${escapeHtml(query)}" autofocus required />
          </label>
          <div class="form-actions">
            <button class="button button--light" type="button" data-close-modal>Cerrar</button>
            <button class="button button--red" type="submit">Buscar pase</button>
          </div>
        </form>
      `
    });
    return;
  }

  if (foundPass) {
    openModal({
      title: `Validar pase · ${foundPass.code}`,
      eyebrow: 'Control de acceso · Confirmación',
      body: renderValidationPassCard(foundPass)
    });
    return;
  }

  const todayPasses = (state.singlePasses || []).filter((p) => p.date === dayKey(TODAY));
  openModal({
    title: 'Validar pase individual',
    eyebrow: 'Control de acceso · Recepción y maestros',
    body: `
      <div class="camera-status-banner surface-card" style="margin-bottom:20px">
        <p class="eyebrow" style="color:var(--brand-red)">Lector de cámara</p>
        <p class="payment-meta" style="margin:4px 0 0 0">
          <strong>Escaneo por cámara pendiente:</strong> En este prototipo (sin dependencias añadidas) no hay lector de cámara en vivo. Valida ingresando el código del pase o seleccionando un pase programado para hoy.
        </p>
      </div>

      <form id="validatePassSearchForm" class="form-stack" style="margin-bottom:24px">
        <label class="field">
          <span>Código corto o identificador de pase</span>
          <input type="text" name="passCode" id="validatePassInput" placeholder="Ej. 8F2K9M o INM-PASS-8F2K9M" autocomplete="off" autofocus required />
        </label>
        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit">Buscar y validar</button>
        </div>
      </form>

      ${todayPasses.length ? `
      <div class="section-head" style="margin-top:16px">
        <div>
          <h3>Pases programados para hoy</h3>
          <p>Toca un pase para abrir su validación directa.</p>
        </div>
        <span class="tag">${todayPasses.length}</span>
      </div>
      <div class="quick-pass-list">
        ${todayPasses.map((p) => {
          const s = passStatus(p);
          return `
            <button type="button" class="quick-pass-card" data-open-validate-pass="${escapeHtml(p.code)}">
              <div class="quick-pass-card-left">
                <strong class="code-mono">${escapeHtml(p.code)}</strong>
                <span><strong>${escapeHtml(p.studentName)}</strong> · ${escapeHtml(p.className)}</span>
                <small class="payment-meta">${escapeHtml(p.time)} · Prof. ${escapeHtml(p.teacher)}</small>
              </div>
              <div class="quick-pass-card-right">
                <span class="${passStatusPillClass(s)}">${passStatusLabel(s)}</span>
                <span class="${passPaymentPillClass(p.paymentStatus)}">${passPaymentStatusLabel(p.paymentStatus)} (Q${p.amount})</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
      ` : '<p class="modal-note">No hay pases programados para hoy en la demo. Ingresa el código para buscar en otras fechas.</p>'}
    `
  });
}

function renderValidationPassCard(pass) {
  const status = passStatus(pass);
  const isToday = pass.date === dayKey(TODAY);
  const isFuture = pass.date > dayKey(TODAY);

  return `
    <div class="validation-card-wrap">
      <div class="surface-card validation-summary-card">
        <div class="validation-header-row">
          <div>
            <span class="status-pill ${pass.type === 'trial' ? 'is-trial' : 'is-private'}">${escapeHtml(passTypeLabel(pass.type))}</span>
            <h3 style="margin-top:8px">${escapeHtml(pass.studentName)}</h3>
            <p class="payment-meta">${pass.isVisitor ? `Visitante · Tel: ${escapeHtml(pass.contact)}` : `Alumno regular (${escapeHtml(pass.studentId)})`}</p>
          </div>
          <div style="text-align:right">
            <span class="code-mono" style="font-size:1.1rem">${escapeHtml(pass.code)}</span>
            <div style="margin-top:8px">
              <span class="${passStatusPillClass(status)}">${passStatusLabel(status)}</span>
            </div>
            <div style="margin-top:4px">
              <span class="${passPaymentPillClass(pass.paymentStatus)}">${passPaymentStatusLabel(pass.paymentStatus)}</span>
            </div>
          </div>
        </div>

        <hr style="margin:16px 0;border:none;border-top:1px solid rgba(255,255,255,0.08)" />

        <div class="validation-info-grid">
          <div><span class="detail-label">Clase:</span> <strong>${escapeHtml(pass.className)}</strong></div>
          <div><span class="detail-label">Fecha:</span> ${formatDayKeyReadable(pass.date)}</div>
          <div><span class="detail-label">Horario:</span> ${escapeHtml(pass.time)}</div>
          <div><span class="detail-label">Profesor:</span> ${escapeHtml(pass.teacher)}</div>
          <div><span class="detail-label">Importe:</span> <strong>Q ${escapeHtml(pass.amount)}</strong></div>
          <div><span class="detail-label">Vigencia:</span> Hasta 23:59 del día de clase</div>
        </div>
      </div>

      ${status === 'cancelled' ? `
      <div class="banner banner--danger" style="margin-top:20px">
        <strong>🚫 Pase cancelado</strong>
        <p>Este pase fue cancelado el ${formatDateTime(pass.cancelledAt)} por ${escapeHtml(pass.cancelledBy || 'Administración')}.<br/>Motivo: “${escapeHtml(pass.cancelReason || 'Sin motivo')}”. No permite registrar asistencia.</p>
      </div>
      <div class="form-actions" style="margin-top:16px">
        <button class="button button--light" type="button" data-retry-validate>Buscar otro pase</button>
      </div>
      ` : ''}

      ${status === 'used' ? `
      <div class="banner banner--info" style="margin-top:20px">
        <strong>✓ Asistencia ya registrada</strong>
        <p>Este pase ya fue utilizado el ${formatDateTime(pass.attendedAt)} por ${escapeHtml(pass.attendedBy || 'Personal')}.
        ${pass.attendedPendingAuth ? `<br/><em>* Ingreso autorizado con cobro pendiente: ${escapeHtml(pass.pendingAuthNote || '')}</em>` : ''}
        <br/>No se duplican registros de asistencia.</p>
      </div>
      <div class="form-actions" style="margin-top:16px">
        <button class="button button--light" type="button" data-retry-validate>Buscar otro pase</button>
      </div>
      ` : ''}

      ${status === 'expired' ? `
      <div class="banner banner--danger" style="margin-top:20px">
        <strong>⏱ Pase vencido</strong>
        <p>La vigencia de este pase finalizó (${formatDayKeyReadable(pass.date)} a las 23:59). No permite registrar asistencia.</p>
      </div>
      <div class="form-actions" style="margin-top:16px">
        <button class="button button--light" type="button" data-retry-validate>Buscar otro pase</button>
      </div>
      ` : ''}

      ${status === 'available' && isFuture ? `
      <div class="banner banner--warning" style="margin-top:20px">
        <strong>📅 Fecha anterior a la clase</strong>
        <p>Este pase corresponde a la clase programada para el <strong>${formatDayKeyReadable(pass.date)}</strong>. Todavía no corresponde utilizarlo.</p>
      </div>
      <div class="form-actions" style="margin-top:16px">
        <button class="button button--light" type="button" data-retry-validate>Buscar otro pase</button>
      </div>
      ` : ''}

      ${status === 'available' && !isFuture && pass.paymentStatus === 'paid' ? `
      <div class="banner banner--success" style="margin-top:20px">
        <strong>✓ Pase disponible y pagado (Q ${pass.amount})</strong>
        <p>El pase está al día y listo para registrar la llegada del alumno.</p>
      </div>
      <form id="confirmPassAttendanceForm" style="margin-top:16px">
        <input type="hidden" name="passId" value="${escapeHtml(pass.id)}" />
        <div class="form-actions">
          <button class="button button--light" type="button" data-retry-validate>Buscar otro</button>
          <button class="button button--red" type="submit" id="confirmAttendanceBtn">Confirmar asistencia</button>
        </div>
      </form>
      ` : ''}

      ${status === 'available' && !isFuture && pass.paymentStatus === 'pending' ? `
      <div class="banner banner--warning" style="margin-top:20px">
        <strong>⚠️ Cobro pendiente: Q ${pass.amount}</strong>
        <p>Este pase no ha sido liquidado en el sistema.</p>
      </div>

      ${activeRole === 'teacher' ? `
      <p class="modal-note" style="color:var(--brand-red);margin-top:12px">
        Como maestro puedes ver el cobro pendiente, pero no puedes registrar cobros ni autorizar excepciones. Por favor indica al alumno pasar por recepción o administración.
      </p>
      <div class="form-actions" style="margin-top:16px">
        <button class="button button--light" type="button" data-retry-validate>Buscar otro pase</button>
      </div>
      ` : `
      <div class="pending-admin-actions" style="margin-top:16px">
        <div class="filter-row" style="margin-bottom:16px">
          <button class="button button--red" type="button" data-modal-open-collect="${escapeHtml(pass.id)}">Registrar cobro de Q ${escapeHtml(pass.amount)} primero</button>
          <button class="button button--light" type="button" data-retry-validate>Volver</button>
        </div>

        <details class="exception-details surface-card" style="margin-top:16px;padding:16px">
          <summary class="exception-summary" style="cursor:pointer;font-weight:600">Autorizar entrada con pago pendiente (Excepción)</summary>
          <form id="authPendingAttendanceForm" style="margin-top:16px">
            <input type="hidden" name="passId" value="${escapeHtml(pass.id)}" />
            <p class="payment-meta">Puedes permitir el acceso excepcional. El pase se marcará como utilizado pero el cobro permanecerá pendiente.</p>
            <label class="field" style="margin-top:12px">
              <span>Nota de autorización / Motivo *</span>
              <input type="text" name="pendingNote" placeholder="Ej. Autorizado por administración: pagará al salir" required />
            </label>
            <label class="student-check" style="margin:12px 0;display:flex;align-items:center;gap:8px">
              <input type="checkbox" name="confirmPendingAuth" required />
              <span>Confirmo autorizar la asistencia manteniendo el cobro como pendiente</span>
            </label>
            <div class="form-actions">
              <button class="button button--red" type="submit" id="authPendingSubmitBtn">Autorizar asistencia excepcional</button>
            </div>
          </form>
        </details>
      </div>
      `}
      ` : ''}
    </div>
  `;
}

function handleValidatePassSearchSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const input = form.querySelector('#validatePassInput');
  const code = input ? input.value.trim() : '';
  if (!code) return;
  openValidatePassModal(code);
}

function handleConfirmPassAttendanceSubmit(event) {
  event.preventDefault();
  if (!allowPassAction(false)) return;
  const form = event.target;
  const submitBtn = form.querySelector('#confirmAttendanceBtn');
  if (submitBtn?.disabled) return;
  submitBtn.disabled = true;

  const passId = form.elements.passId.value;
  const pass = passById(passId);
  if (!canUsePass(pass)) return;
  if (!pass) {
    showToast('Pase no encontrado', 'El pase no existe o fue eliminado.');
    return;
  }

  const status = passStatus(pass);
  if (status === 'cancelled') {
    showToast('Pase cancelado', 'Este pase fue cancelado y no puede utilizarse.');
    return;
  }
  if (status === 'used') {
    showToast('Asistencia ya registrada', 'Este pase ya fue utilizado anteriormente.');
    return;
  }
  if (status === 'expired') {
    showToast('Pase vencido', 'La vigencia del pase ha finalizado.');
    return;
  }
  if (pass.date > dayKey(TODAY)) {
    showToast('Fecha no corresponde', `La clase es el ${formatDayKeyReadable(pass.date)}. No se puede registrar antes.`);
    return;
  }

  const nextState = structuredClone(state);
  const targetPass = nextState.singlePasses.find((p) => p.id === passId);
  if (!targetPass) return;

  targetPass.status = 'used';
  targetPass.attendedAt = new Date().toISOString();
  targetPass.attendedBy = roleConfig[activeRole]?.label || activeRole;

  try {
    persistState(nextState);
    showToast('Asistencia registrada', `Asistencia confirmada para ${pass.studentName} (${pass.className}).`);
    openValidatePassModal(pass.code);
    if (activeRoute === 'pases') updatePassViews();
    if (activeRoute === 'asistencia') renderApp();
  } catch (err) {
    submitBtn.disabled = false;
    showToast('Error al guardar', err.message);
  }
}

function handleAuthPendingAttendanceSubmit(event) {
  event.preventDefault();
  if (!allowPassAction(true)) return;
  const form = event.target;
  const submitBtn = form.querySelector('#authPendingSubmitBtn');
  if (submitBtn?.disabled) return;
  submitBtn.disabled = true;

  const passId = form.elements.passId.value;
  const note = cleanText(form.elements.pendingNote.value, 200);
  const confirmed = form.elements.confirmPendingAuth.checked;

  if (!note || !confirmed) {
    submitBtn.disabled = false;
    showToast('Confirmación requerida', 'Debes ingresar una nota de autorización y marcar la casilla de confirmación.');
    return;
  }

  const pass = passById(passId);
  if (!canUsePass(pass, true)) return;
  if (!pass) return;

  const nextState = structuredClone(state);
  const targetPass = nextState.singlePasses.find((p) => p.id === passId);
  if (!targetPass) return;

  targetPass.status = 'used';
  targetPass.attendedAt = new Date().toISOString();
  targetPass.attendedBy = 'Administración (MB)';
  targetPass.attendedPendingAuth = true;
  targetPass.pendingAuthNote = note;

  try {
    persistState(nextState);
    showToast('Entrada autorizada', `Asistencia excepcional autorizada con cobro pendiente (Q ${pass.amount}).`);
    openValidatePassModal(pass.code);
    if (activeRoute === 'pases') updatePassViews();
    if (activeRoute === 'asistencia') renderApp();
  } catch (err) {
    submitBtn.disabled = false;
    showToast('Error al guardar', err.message);
  }
}

function openCollectPassPaymentModal(passId) {
  if (!allowPassAction(true)) return;
  const pass = passById(passId);
  if (!pass) return;

  openModal({
    title: 'Registrar cobro de pase',
    eyebrow: 'Administración · Registro de cobro',
    body: `
      <form id="collectPassPaymentForm" class="form-stack">
        <input type="hidden" name="passId" value="${escapeHtml(pass.id)}" />
        <div class="surface-card" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <strong>${escapeHtml(pass.studentName)}</strong>
              <p class="payment-meta">${escapeHtml(pass.className)} (${formatDayKeyReadable(pass.date)})</p>
            </div>
            <strong class="code-mono">${escapeHtml(pass.code)}</strong>
          </div>
          <p class="payment-amount" style="margin-top:12px">Q ${escapeHtml(pass.amount)}</p>
        </div>

        <label class="field">
          <span>Método de pago *</span>
          <select name="method" required>
            ${PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('')}
          </select>
        </label>

        <label class="field">
          <span>Referencia o número de comprobante</span>
          <input type="text" name="reference" placeholder="Ej. Boleta 4892, Voucher POS o Efectivo en mano" />
        </label>

        <p class="modal-note">El registro actualiza el estado de pago del pase. No modifica saldos de planes ni emite factura FEL.</p>

        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit" id="collectPassSubmitBtn">Confirmar cobro</button>
        </div>
      </form>
    `
  });
}

function handleCollectPassPaymentSubmit(event) {
  event.preventDefault();
  if (!allowPassAction(true)) return;
  const form = event.target;
  const submitBtn = form.querySelector('#collectPassSubmitBtn');
  if (submitBtn?.disabled) return;
  submitBtn.disabled = true;

  const passId = form.elements.passId.value;
  const method = form.elements.method.value;
  const reference = cleanText(form.elements.reference.value, 80);

  const pass = passById(passId);
  if (!pass || pass.paymentStatus === 'paid' || pass.status === 'cancelled') { showToast('Cobro no disponible', 'El pase ya fue pagado, fue cancelado o no existe.'); return; }
  if (!pass) {
    showToast('Pase no encontrado', 'El pase no existe.');
    return;
  }

  const nextState = structuredClone(state);
  const targetPass = nextState.singlePasses.find((p) => p.id === passId);
  if (!targetPass) return;

  targetPass.paymentStatus = 'paid';
  targetPass.paymentMethod = method;
  targetPass.paidAt = dayKey(TODAY);
  targetPass.paymentReference = reference;

  try {
    persistState(nextState);
    showToast('Cobro registrado', `Se registró el pago de Q ${pass.amount} (${method}) para ${pass.studentName}.`);
    openValidatePassModal(pass.code);
    if (activeRoute === 'pases') updatePassViews();
  } catch (err) {
    submitBtn.disabled = false;
    showToast('Error al registrar cobro', err.message);
  }
}

function openCancelPassModal(passId) {
  if (!allowPassAction(true)) return;
  const pass = passById(passId);
  if (!pass) return;

  openModal({
    title: 'Cancelar pase individual',
    eyebrow: 'Administración · Anulación',
    body: `
      <form id="cancelPassForm" class="form-stack">
        <input type="hidden" name="passId" value="${escapeHtml(pass.id)}" />
        <div class="surface-card" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <strong>${escapeHtml(pass.studentName)}</strong>
              <p class="payment-meta">${escapeHtml(pass.className)} · ${formatDayKeyReadable(pass.date)}</p>
            </div>
            <strong class="code-mono">${escapeHtml(pass.code)}</strong>
          </div>
        </div>

        <div class="banner banner--warning" style="margin-bottom:16px">
          <strong>Advertencia de anulación</strong>
          <p>Esta acción cancelará el pase y no permitirá registrar asistencia con él. El registro permanecerá en el historial administrativo sin borrar datos ni generar devoluciones automáticas.</p>
        </div>

        <label class="field">
          <span>Motivo de cancelación *</span>
          <textarea name="cancelReason" rows="3" placeholder="Ej. El alumno canceló con anticipación por viaje..." required></textarea>
        </label>

        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Volver</button>
          <button class="button button--red" type="submit" id="cancelPassSubmitBtn">Confirmar cancelación</button>
        </div>
      </form>
    `
  });
}

function handleCancelPassSubmit(event) {
  event.preventDefault();
  if (!allowPassAction(true)) return;
  const form = event.target;
  const submitBtn = form.querySelector('#cancelPassSubmitBtn');
  if (submitBtn?.disabled) return;
  submitBtn.disabled = true;

  const passId = form.elements.passId.value;
  const reason = cleanText(form.elements.cancelReason.value, 200);
  if (!reason) {
    submitBtn.disabled = false;
    showToast('Motivo requerido', 'Ingresa el motivo de la cancelación.');
    return;
  }

  const pass = passById(passId);
  if (!pass || passStatus(pass) !== 'available') { showToast('No se puede cancelar', 'Solo se pueden cancelar pases disponibles.'); return; }
  if (!pass) return;

  const nextState = structuredClone(state);
  const targetPass = nextState.singlePasses.find((p) => p.id === passId);
  if (!targetPass) return;

  targetPass.status = 'cancelled';
  targetPass.cancelReason = reason;
  targetPass.cancelledAt = new Date().toISOString();
  targetPass.cancelledBy = 'Administración';

  try {
    persistState(nextState);
    showToast('Pase cancelado', `Pase ${pass.code} ha sido anulado con motivo: ${reason}.`);
    closeModal();
    if (activeRoute === 'pases') updatePassViews();
  } catch (err) {
    submitBtn.disabled = false;
    showToast('Error al cancelar', err.message);
  }
}

function renderGuardianCard() {
  const guardian = currentGuardian();
  if (isSupabaseConnected && !guardian) {
    return `
      <header class="page-heading"><div><p class="eyebrow">Identificación digital</p><h1>El carné<br/>de tus hijos.</h1></div></header>
      <div class="empty-state"><strong>Sin perfil de encargado</strong>No tienes un perfil de encargado vinculado.</div>
    `;
  }
  const children = childrenOf(guardian);
  if (!children.some((child) => child.id === activeChildId)) activeChildId = children[0]?.id || null;
  return `
    <header class="page-heading"><div><p class="eyebrow">Identificación digital</p><h1>El carné<br/>de tus hijos.</h1><p>El carné es permanente y no caduca. Se muestra en recepción para registrar la llegada; el estado de la mensualidad se consulta aparte. El encargado no marca la asistencia.</p></div></header>
    ${children.length > 0 ? `
      <div class="filter-row" role="group" aria-label="Elegir alumno">
        ${children.map((child) => `<button class="filter-chip ${child.id === activeChildId ? 'is-active' : ''}" type="button" aria-pressed="${child.id === activeChildId}" data-child-select="${escapeHtml(child.id)}">${escapeHtml(child.name)}</button>`).join('')}
      </div>
      <div id="guardianCarnet">${guardianCarnetMarkup()}</div>
    ` : '<div class="empty-state"><strong>Sin alumnos a cargo</strong>No hay carnés disponibles porque no tienes alumnos asociados.</div>'}
  `;
}

const renderers = {
  'student:inicio': renderStudentHome,
  'student:clases': renderStudentClasses,
  'student:planes': renderPlans,
  'guardian:planes': renderPlans,
  'student:carnet': renderStudentCard,
  'teacher:inicio': renderTeacherHome,
  'teacher:agenda': renderTeacherAgenda,
  'teacher:asistencia': () => (CLASS_LIST_ENABLED ? renderTeacherAttendance() : attendanceComingSoon()),
  'admin:inicio': renderAdminHome,
  'admin:alumnos': renderAdminStudents,
  'admin:pagos': renderAdminPayments,
  'admin:conciliar': renderAdminReconcile,
  'admin:datos': renderAdminAcademyData,
  'admin:accesos': renderAdminAccess,
  'admin:comentarios': renderAdminFeedback,
  'admin:encuesta': renderAdminSurvey,
  'admin:analitica': renderAdminAnalytics,
  'admin:asistencia': () => (CLASS_LIST_ENABLED ? renderAdminAttendance() : attendanceComingSoon()),
  'admin:lista': () => (CLASS_LIST_ENABLED ? renderTeacherAttendance() : attendanceComingSoon()),
  'admin:pases': () => (PASSES_ENABLED ? renderAdminPasses() : passesComingSoon()),
  'guardian:inicio': renderGuardianHome,
  'guardian:carnet': renderGuardianCard
};

function initials(name) {
  return String(name).split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
}

// El fondo del dialogo es un <button> con tabindex="-1": entraba en la lista y
// quedaba como primer elemento del ciclo, asi que Shift+Tab desde el primer
// control real no daba la vuelta y el foco se escapaba de la ventana.
function modalFocusables() {
  return [...elements.modalLayer.querySelectorAll(FOCUSABLE_SELECTOR)]
    .filter((node) => !node.hasAttribute('inert') && node.tabIndex >= 0 && node.getClientRects().length > 0);
}

// Mientras el dialogo esta abierto el resto de la pagina no recibe foco ni se
// anuncia: inert cubre puntero y teclado, aria-hidden cubre el lector.
function setBackgroundInert(active) {
  [elements.app, elements.access].forEach((node) => {
    if (!node) return;
    node.inert = active;
    if (active) node.setAttribute('aria-hidden', 'true');
    else node.removeAttribute('aria-hidden');
  });
}

// En iPhone el teclado no achica la pantalla: tapa la parte de abajo, que es justo donde
// vive la hoja del modal. Por eso la capa del modal se ajusta al área visible (visualViewport)
// y el campo con el foco se vuelve a centrar cuando el teclado termina de abrir.
function syncModalWithVisualViewport() {
  if (!elements.modalLayer || elements.modalLayer.classList.contains('is-hidden')) return;
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const maxH = Math.max(220, Math.floor(vv.height - 16));
    elements.modal.style.setProperty('--modal-max-height', `${maxH}px`);
    elements.modalLayer.style.top = `${Math.round(vv.offsetTop)}px`;
    elements.modalLayer.style.height = `${Math.round(vv.height)}px`;
    elements.modalLayer.style.bottom = 'auto';
  }
  keepFocusedFieldVisible();
}

function keepFocusedFieldVisible() {
  const field = document.activeElement;
  if (!field || !elements.modal.contains(field) || !['INPUT', 'TEXTAREA', 'SELECT'].includes(field.tagName)) return;
  const box = field.getBoundingClientRect();
  const area = elements.modal.getBoundingClientRect();
  if (box.top < area.top + 70 || box.bottom > area.bottom - 20) {
    field.scrollIntoView({ block: 'center' });
  }
}

function resetModalViewport() {
  elements.modalLayer.style.top = '';
  elements.modalLayer.style.height = '';
  elements.modalLayer.style.bottom = '';
  elements.modal.style.removeProperty('--modal-max-height');
}

function openModal({ title, eyebrow = 'Acción demo', body }) {
  if (elements.modalLayer.classList.contains('is-hidden')) lastFocusedElement = document.activeElement;
  elements.modalTitle.textContent = title;
  elements.modalEyebrow.textContent = eyebrow;
  elements.modalBody.innerHTML = body;
  elements.modalBody.querySelectorAll('select[data-student-search]').forEach(attachStudentSearch);
  elements.modalLayer.classList.remove('is-hidden');
  elements.modalLayer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  syncModalWithVisualViewport();

  const isTouchMobile = window.matchMedia('(max-width: 768px)').matches || ('ontouchstart' in window);
  if (isTouchMobile) {
    elements.modal?.focus?.({ preventScroll: true });
  } else {
    const firstInBody = elements.modalBody.querySelector(FOCUSABLE_SELECTOR);
    (firstInBody || elements.modalLayer.querySelector('.icon-button[data-close-modal]') || elements.modal)?.focus?.({ preventScroll: true });
  }
  setBackgroundInert(true);
}

// El render puede reemplazar el elemento que abrio el dialogo: si ya no existe,
// el foco vuelve a un destino valido en vez de caer al fondo de la pagina.
function restoreFocus() {
  const previous = lastFocusedElement;
  lastFocusedElement = null;
  if (previous?.isConnected && typeof previous.focus === 'function' && !previous.disabled) {
    previous.focus({ preventScroll: true });
    return;
  }
  const fallback = elements.app.classList.contains('is-hidden')
    ? document.querySelector(ACCESS_FOCUS_SELECTOR)
    : elements.content;
  fallback?.focus?.({ preventScroll: true });
}

function closeModal() {
  // Cerrar por Escape, por el fondo o por la X equivale a cancelar la solicitud.
  const pending = webMcpResolver;
  webMcpResolver = null;
  elements.modalLayer.classList.add('is-hidden');
  elements.modalLayer.setAttribute('aria-hidden', 'true');
  resetModalViewport();
  elements.modal.style.removeProperty('--modal-max-height');
  setBackgroundInert(false);
  document.body.classList.remove('modal-open');
  restoreFocus();
  pending?.(false);
}

function trapModalTab(event) {
  const targets = modalFocusables();
  if (!targets.length) {
    event.preventDefault();
    elements.modal?.focus();
    return;
  }
  const first = targets[0];
  const last = targets[targets.length - 1];
  const active = document.activeElement;
  const outside = !elements.modalLayer.contains(active);
  if (event.shiftKey && (outside || active === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (outside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

async function handleResetPassword(button) {
  const student = state.students.find((item) => item.id === button.dataset.resetPassword);
  if (!student) return;
  if (!window.confirm(`¿Reiniciar la contraseña de ${student.name}? La actual deja de funcionar.`)) return;
  const result = button.closest('.surface-card').querySelector('[data-reset-password-result]');
  button.disabled = true;
  button.textContent = 'Reiniciando…';
  try {
    const password = await resetStudentPassword(student.id);
    track('password_reset_by_admin');
    result.innerHTML = `Contraseña temporal: <strong style="font-size:1.1rem;letter-spacing:0.08em">${escapeHtml(password)}</strong><br/>Díctasela o envíasela por WhatsApp. Entra con su teléfono y esta contraseña.`;
    result.hidden = false;
    button.textContent = 'Generar otra';
  } catch (err) {
    showToast('No se pudo reiniciar', err.message);
    button.textContent = 'Reiniciar contraseña';
  } finally {
    button.disabled = false;
  }
}

function showToast(title, detail) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<i></i><span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail)}</small></span>`;
  elements.toastRegion.appendChild(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

let webMcpResolver = null;

// WebMCP no escribe nada sin que la solicitud se vea y se apruebe en pantalla.
function confirmWebMcpWrite({ title, lines, confirmLabel }) {
  return new Promise((resolve) => {
    if (webMcpResolver) {
      resolve(false);
      return;
    }
    webMcpResolver = resolve;
    openModal({
      title,
      eyebrow: 'Solicitud de un asistente de IA',
      body: `
        <article class="surface-card">
          <p class="eyebrow">Se va a registrar</p>
          ${lines.map((line) => `<p class="payment-meta">${escapeHtml(line)}</p>`).join('')}
        </article>
        <p class="modal-note" style="margin-top:16px">Nada se guarda hasta que confirmes. Si cancelas, la solicitud se rechaza y el estado no cambia.</p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="button" id="confirmWebMcp">${escapeHtml(confirmLabel)}</button></div>
      `
    });
  });
}

function resolveWebMcp(value) {
  const resolver = webMcpResolver;
  webMcpResolver = null;
  closeModal();
  resolver?.(value);
}

function scanClasses() {
  const student = currentStudent();
  if (!student) return [];
  const teacher = currentTeacher();
  return classesForStudent(student.id).filter((item) =>
    (activeRole !== 'teacher' || (teacher && item.id === activeClassId && ((item.teacherId && item.teacherId === teacher.id) || item.teacher === teacher.name))));
}

function openScanModal() {
  if (!ATTENDANCE_ENABLED) {
    showToast('Asistencia · Próximamente', 'Muy pronto podrás registrar tu asistencia con el carné QR.');
    return;
  }
  TODAY = new Date();
  const student = currentStudent();
  if (!student) {
    showToast('Acción no disponible', 'No hay un alumno seleccionado o vinculado para escanear.');
    return;
  }
  const lifecycle = studentLifecycleStatus(student);
  if (lifecycle === 'suspended') {
    openModal({
      title: 'Carné suspendido',
      eyebrow: `Asistencia QR · ${student.id}`,
      body: `
        <div class="delete-blocked-card" style="margin-bottom:16px">
          <p class="delete-blocked-lead">El carné de este alumno está suspendido y no puede utilizarse para registrar asistencia.</p>
          ${student.suspensionReason ? `<p class="payment-meta">Motivo: <em>${escapeHtml(student.suspensionReason)}</em></p>` : ''}
          ${student.suspendedUntil ? `<p class="payment-meta">Vigencia de suspensión hasta: ${escapeHtml(shortDate(parseDayKey(student.suspendedUntil)))}</p>` : ''}
        </div>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cerrar</button></div>
      `
    });
    return;
  }
  if (lifecycle === 'archived') {
    openModal({
      title: 'Carné inactivo',
      eyebrow: `Asistencia QR · ${student.id}`,
      body: `
        <div class="delete-blocked-card" style="margin-bottom:16px">
          <p class="delete-blocked-lead">El carné de este alumno pertenece a un expediente archivado y no puede registrar asistencias.</p>
        </div>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cerrar</button></div>
      `
    });
    return;
  }
  const classes = scanClasses();
  const activeClass = findClass(activeClassId) || scheduledClasses()[0];
  const sessionDate = activeClass?.date ? dayKey(activeClass.date) : dayKey(TODAY);
  openModal({
    title: 'Escanear carné',
    eyebrow: 'Asistencia QR · Simulación',
    body: `
      <div class="scan-stage"><span class="scan-line"></span><p class="scan-copy">Alinea el código dentro del recuadro</p></div>
      <p class="modal-note">${isSupabaseConnected ? 'Modo conectado' : 'Demo local'}: no se activa la cámara. El botón simula la lectura del carné ${escapeHtml(student.id)}.</p>
      ${classes.length ? `<label class="field"><span>Clase · ${escapeHtml(student.name)}</span><select id="scanClass">${classes.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === activeClassId ? 'selected' : ''}>${escapeHtml(item.name)} · ${escapeHtml(item.time)} (${escapeHtml(item.day)})</option>`).join('')}</select></label>
      <div class="form-actions"><button class="button button--red" type="button" id="simulateScan" data-session-date="${escapeHtml(sessionDate)}">Simular lectura</button></div>`
        : `<p class="modal-note">${escapeHtml(student.name.split(' ')[0])} no tiene una clase asignada en esta sesión. No se registrará ninguna asistencia.</p>`}
    `
  });
}

// ---------------------------------------------------------------------------
// Buscador de alumno para los selectores largos (pago, pase, ver como alumno).
// Con 80+ alumnos, deslizar el <select> es lento: se antepone un campo donde se
// escribe parte del nombre, el carné o el teléfono y el <select> se reduce a
// los que coinciden, sin perder el orden. El <select> sigue siendo el que
// guarda el valor, así que los formularios no cambian.
function normalizeSearchText(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function studentSearchText(student) {
  const phone = student.phone || '';
  return escapeHtml(normalizeSearchText(`${student.name} ${student.id} ${phone} ${phone.replace(/\D/g, '')}`));
}

function attachStudentSearch(select) {
  if (select.dataset.searchReady) return;
  select.dataset.searchReady = 'true';
  const allOptions = [...select.options];
  if (allOptions.length < 6) return;
  const label = select.closest('label');
  const labelText = label?.querySelector('span')?.textContent?.replace(/\s*\*$/, '') || 'Alumno';
  select.setAttribute('aria-label', labelText);
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'student-search-input';
  input.placeholder = 'Escribe nombre o teléfono para buscar';
  input.autocomplete = 'off';
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('enterkeyhint', 'done');
  input.setAttribute('aria-label', `Buscar ${labelText.toLowerCase()}`);
  const hint = document.createElement('small');
  hint.className = 'student-search-hint';
  hint.setAttribute('role', 'status');
  select.before(input);
  select.after(hint);

  input.addEventListener('keydown', (event) => {
    // Enter no envía el formulario: solo cierra el teclado y deja elegido el alumno.
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    }
  });
  input.addEventListener('input', () => {
    const terms = normalizeSearchText(input.value).split(/\s+/).filter(Boolean);
    const matches = terms.length
      ? allOptions.filter((option) => terms.every((term) => (option.dataset.search || normalizeSearchText(option.text)).includes(term)))
      : allOptions;
    if (!matches.length) {
      hint.textContent = 'Ningún alumno coincide. Revisa cómo está escrito.';
      return;
    }
    const previous = select.value;
    select.replaceChildren(...matches);
    if (!matches.some((option) => option.value === previous)) select.value = matches[0].value;
    hint.textContent = terms.length
      ? (matches.length === 1 ? `Elegido: ${matches[0].text}` : `${matches.length} alumnos coinciden. Elige uno en la lista.`)
      : '';
    if (select.value !== previous) select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function openPaymentModal(studentId = null, period = monthKey(TODAY)) {
  const defaultStudent = studentId ? studentById(studentId) : (currentStudent() || state.students[0]);
  if (!defaultStudent) {
    showToast('Sin alumnos', 'No hay alumnos registrados para procesar pagos.');
    return;
  }
  const student = defaultStudent;
  const periods = [...new Set([monthKey(TODAY), monthKey(nextMonthDate()), period, ...pendingPayments().map((item) => item.period)])].sort();
  openModal({
    title: 'Registrar pago',
    eyebrow: 'Administración · Registro interno',
    body: `
      <form id="paymentForm">
        <div class="form-grid">
          <label class="field field--wide"><span>Alumno</span><select name="studentId" required data-student-search>${[...state.students].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((item) => `<option value="${escapeHtml(item.id)}" data-search="${studentSearchText(item)}" ${item.id === student.id ? 'selected' : ''}>${escapeHtml(item.name)} · ${escapeHtml(item.id)}</option>`).join('')}</select></label>
          <label class="field"><span>Concepto</span><select name="concept"><option value="mensualidad">Mensualidad</option>${Object.entries(EXTRA_PAYMENT_CONCEPTS).map(([value, item]) => `<option value="${escapeHtml(value)}">${escapeHtml(item.label)} · Q ${escapeHtml(formatAmount(item.amount()))}</option>`).join('')}</select></label>
          <label class="field"><span>Monto (Q)</span><input name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" required /></label>
          <div class="field field--wide" data-payment-quick-amounts hidden>
            <span>Tarifas frecuentes (opcional)</span>
            <div class="quick-amount-chips">
              <button class="filter-chip" type="button" data-quick-amount="${SCHEDULE_FEES.newStudentFirstMonth}">Q ${escapeHtml(formatAmount(SCHEDULE_FEES.newStudentFirstMonth))} · Promo</button>
              ${membershipPlans.map((plan) => `<button class="filter-chip" type="button" data-quick-amount="${escapeHtml(plan.price)}">Q ${escapeHtml(formatAmount(plan.price))} · ${escapeHtml(plan.planName.replace(' In Motion', '').replace(' Pass', ''))}</button>`).join('')}
            </div>
          </div>
          <label class="field"><span>Método</span><select name="method" required>${PAYMENT_METHODS.map((value) => `<option>${escapeHtml(value)}</option>`).join('')}</select></label>
          <label class="field"><span>Mes aplicado</span><select name="period">${periods.map((value) => `<option value="${escapeHtml(value)}" ${value === period ? 'selected' : ''}>${escapeHtml(monthLabel(parseDayKey(`${value}-01`)))}</option>`).join('')}</select></label>
          <label class="field"><span>Referencia</span><input name="reference" placeholder="Ej. voucher 1842" /></label>
          <label class="field field--wide field-check" data-promo-field hidden><input type="checkbox" name="promo" /> <span>Promoción alumno nuevo: primer mes a Q ${escapeHtml(formatAmount(SCHEDULE_FEES.newStudentFirstMonth))}</span></label>
        </div>
        <p class="modal-note">Este registro no realiza ningún cobro, no procesa tarjetas y no genera factura FEL. Pon el monto que la persona pagó: si ya tiene plan y paga menos del saldo, queda como abono.</p>
        <p class="payment-meta" id="paymentFormMessage" role="status"></p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--light" type="submit" data-keep-open="1">Guardar y otro</button><button class="button button--red" type="submit">Guardar pago</button></div>
      </form>
    `
  });
  updatePaymentForm();
}

// Nunca pagó una mensualidad: puede llevar la promoción de alumno nuevo.
function isNewStudentForPromo(studentId) {
  return !state.payments.some((item) => item.studentId === studentId && paidAmountOf(item) > 0);
}

function extraPaymentFor(studentId, concept, period) {
  return extraPayments.find((item) => item.studentId === studentId && item.concept === concept && item.period === period) || null;
}

function updatePaymentForm() {
  const form = document.querySelector('#paymentForm');
  if (!form) return;
  const studentId = form.elements.studentId.value;
  const period = form.elements.period.value;
  const concept = form.elements.concept?.value || 'mensualidad';
  const promoField = form.querySelector('[data-promo-field]');
  const quickAmountsField = form.querySelector('[data-payment-quick-amounts]');
  const submitButtons = form.querySelectorAll('[type="submit"]');
  const setSubmitDisabled = (flag) => submitButtons.forEach((btn) => { btn.disabled = Boolean(flag); });
  const message = document.querySelector('#paymentFormMessage');
  if (concept !== 'mensualidad') {
    const extra = EXTRA_PAYMENT_CONCEPTS[concept];
    const done = extraPaymentFor(studentId, concept, period);
    if (promoField) promoField.hidden = true;
    if (quickAmountsField) quickAmountsField.hidden = true;
    form.elements.amount.value = extra.amount();
    form.elements.amount.readOnly = true;
    form.elements.amount.removeAttribute('max');
    delete form.dataset.amountFor;
    setSubmitDisabled(Boolean(done));
    message.textContent = done
      ? `${extra.label} de ${monthLabel(parseDayKey(`${period}-01`))} ya está registrada (${done.date}).`
      : `${extra.label}: Q ${formatAmount(extra.amount())}. No cambia el estado de la mensualidad.`;
    return;
  }
  const required = requiredPaymentFor(studentId, period);
  const existing = required.existing;
  const isPlanless = required.source === 'sin_plan';
  const paid = !isPlanless && existing?.status === 'Pagado';
  const paidBefore = paidAmountOf(existing);
  const monthText = monthLabel(parseDayKey(`${period}-01`));
  if (quickAmountsField) quickAmountsField.hidden = !isPlanless;
  // La promo cambia la cuota de una mensualidad ya abierta y sin abonos (apply_new_student_promo).
  const promoAvailable = !isPlanless && !paid && !paidBefore && required.amount !== null && required.source !== 'abrir_mes'
    && isNewStudentForPromo(studentId) && required.amount > SCHEDULE_FEES.newStudentFirstMonth;
  if (promoField) promoField.hidden = !promoAvailable;
  if (!promoAvailable && form.elements.promo) form.elements.promo.checked = false;
  const usePromo = promoAvailable && form.elements.promo?.checked;
  const fee = required.amount === null ? null : (usePromo ? SCHEDULE_FEES.newStudentFirstMonth : required.amount);
  const balance = fee === null ? null : Math.max(0, roundMoney(fee - paidBefore));
  const amountInput = form.elements.amount;
  amountInput.readOnly = false;
  if (balance) amountInput.max = String(balance);
  else amountInput.removeAttribute('max');
  // El monto se propone con el saldo del mes solo al cambiar de alumno, mes o promo:
  // lo que la persona escribió se respeta.
  const amountFor = isPlanless ? `${studentId}|${period}|sin_plan` : `${studentId}|${period}|${usePromo ? 'promo' : ''}|${balance}`;
  if (form.dataset.amountFor !== amountFor) {
    amountInput.value = balance ? balance : '';
    form.dataset.amountFor = amountFor;
  }
  const typed = Number(amountInput.value);
  const typedValid = amountInput.value !== '' && Number.isFinite(typed) && typed > 0 && Math.abs(typed * 100 - Math.round(typed * 100)) < 1e-6;
  if (isPlanless) {
    setSubmitDisabled(!typedValid);
    message.textContent = paidBefore
      ? `${monthText}: este alumno no tiene plan asignado aún (ya tiene Q ${formatAmount(paidBefore)} registrados). Puedes agregar otro pago o abono libre y asignarle el plan después.`
      : `${monthText}: alumno sin plan asignado. Escribe cuánto pagó (o toca una tarifa); podrás asignarle su plan después en «Completar datos».`;
    return;
  }
  const overBalance = typedValid && balance !== null && toCents(typed) > toCents(balance);
  setSubmitDisabled(paid || !balance || overBalance || (amountInput.value !== '' && !typedValid));
  if (paid) {
    message.textContent = 'Este mes ya está pagado. El registro existente se conserva y no se puede reemplazar desde este formulario.';
    return;
  }
  if (required.amount === null) {
    message.textContent = required.source === 'sin_cuota'
      ? `Este alumno no tiene mensualidad registrada para ${monthText}. Elige otro mes o revisa su plan.`
      : `El plan guardado de este alumno (${studentById(studentId)?.plan || 'sin nombre'}) no figura en el catálogo. No se le asigna una cuota: corrige el plan del alumno antes de registrar el pago.`;
    return;
  }
  if (!balance) {
    message.textContent = `La mensualidad de ${monthText} ya está cubierta.`;
    return;
  }
  const parts = [];
  parts.push(paidBefore
    ? `${monthText}: cuota Q ${formatAmount(fee)}, ya abonó Q ${formatAmount(paidBefore)}. Saldo: Q ${formatAmount(balance)}.`
    : usePromo
      ? `Primer mes de alumno nuevo: Q ${formatAmount(fee)} en lugar de Q ${formatAmount(required.amount)}.`
      : `Mensualidad de ${monthText}: Q ${formatAmount(fee)}.`);
  if (required.source === 'abrir_mes') parts.push(`El cobro de ${monthText} todavía no estaba abierto para este alumno: se abre al guardar, con su plan (${required.plan.planName}).`);
  if (amountInput.value !== '' && !typedValid) parts.push('Escribe un monto mayor que cero, con dos decimales como máximo.');
  else if (overBalance) parts.push(`El monto no puede pasar del saldo (Q ${formatAmount(balance)}). Lo que sobre va en otro mes o en otro concepto.`);
  else if (typedValid && toCents(typed) < toCents(balance)) parts.push(`Queda como abono: el mes sigue pendiente con saldo de Q ${formatAmount(roundMoney(balance - typed))}.`);
  else if (!paidBefore && !usePromo) parts.push('No cancela deudas de otros meses.');
  message.textContent = parts.join(' ');
}

function openNewStudentModal() {
  openModal({
    title: 'Nuevo alumno',
    eyebrow: DEMO_MODE ? 'Administración · Datos demo' : 'Administración',
    body: `
      <form id="studentForm">
        <div class="form-grid">
          <label class="field field--wide"><span>Nombre completo</span><input name="name" required placeholder="Nombre y apellido" /></label>
          <label class="field"><span>Plan</span><select name="plan"><option value="">Sin plan por ahora</option>${membershipPlans.map((item) => `<option ${item.id === DEFAULT_PLAN.id ? 'selected' : ''}>${escapeHtml(item.planName)}</option>`).join('')}</select></label>
          <label class="field"><span>Teléfono</span><input name="phone" inputmode="tel" placeholder="5555-0000" /></label>
          <label class="field field--wide"><span>Notas internas</span><textarea name="notes" placeholder="Opcional"></textarea></label>
        </div>
        <p class="modal-note">${DEMO_MODE ? 'Los datos se guardan únicamente en este navegador para demostrar el flujo.' : 'Se le asigna su carné al guardar. Su usuario para entrar a la app se crea aparte.'}</p>
        <p class="payment-meta" id="studentFormMessage" role="status"></p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="submit">Crear alumno</button></div>
      </form>
    `
  });
}

function openClassDetail(classId, contextDate = null) {
  const item = findClass(classId);
  if (!item) return;
  const student = currentStudent();
  const isEnrolled = student ? (student.classIds || []).includes(item.id) : false;
  const rosterCount = rosterFor(item.id).length;

  let targetDate = null;
  if (contextDate) {
    targetDate = typeof contextDate === 'string' ? parseDayKey(contextDate) : new Date(contextDate);
  } else if (item.date) {
    targetDate = new Date(item.date);
  } else {
    targetDate = nextDateFor(item.weekday);
  }

  const dateFormatted = longDate(targetDate);
  const dayName = dayLabel(targetDate);
  const eyebrowText = `${dayName} · ${dateFormatted} · ${item.time}`;

  openModal({
    title: item.name,
    eyebrow: eyebrowText,
    body: `
      <div class="surface-card" style="padding:20px;margin-bottom:16px">
        <p class="eyebrow">Detalle de clase</p>
        <h3>${escapeHtml(item.level)}</h3>
        <p class="payment-meta">
          <strong>Horario:</strong> ${escapeHtml(item.time)} (${escapeHtml(dateFormatted)})<br/>
          <strong>Profesor:</strong> ${escapeHtml(item.teacher)}<br/>
          <strong>Salón:</strong> ${escapeHtml(item.room)}${DEMO_MODE ? `<br/>
          <strong>Cupos:</strong> ${escapeHtml(capacityText(item))} ocupados · ${escapeHtml(rosterCount)} alumno${rosterCount === 1 ? '' : 's'} inscrito${rosterCount === 1 ? '' : 's'} en la demo` : ''}
        </p>
        ${isEnrolled ? '<p style="margin-top:12px"><span class="tag tag--red">Estás inscrito en esta clase</span></p>' : '<p style="margin-top:12px"><span class="tag tag--dark">Clase disponible en catálogo</span></p>'}
      </div>
      <p class="modal-note">Esta pantalla es de consulta. La inscripción a una clase la administra la academia${DEMO_MODE ? '; el prototipo no habilita reservas por sesión' : ''}.</p>
      <div class="form-actions">
        ${canRequestSongFor(item.id) ? `<button class="button button--red" type="button" data-open-music-modal="${escapeHtml(item.id)}">Pedir una canción para esta clase 🎶</button>` : ''}
        <button class="button button--light" type="button" data-close-modal>Cerrar</button>
      </div>
    `
  });
}


function openStudentPayment() {
  const student = currentStudent();
  if (!student) {
    showToast('Sin alumno', 'No hay una ficha de alumno vinculada.');
    return;
  }
  const payment = monthlyPaymentFor(student.id);
  const plan = planForStudent(student.id);
  const paid = payment?.status === 'Pagado';
  openModal({
    title: paid ? 'Comprobante interno' : payment ? (studentPaymentLabel(student.id, payment) === 'Pendiente' ? 'Mensualidad pendiente' : 'Mensualidad') : 'Mensualidad sin registro',
    eyebrow: monthLabel(TODAY),
    body: `
      <article class="surface-card"><p class="eyebrow">${escapeHtml(studentPaymentLabel(student.id, payment))}</p><p class="payment-amount">Q ${escapeHtml(payment ? formatAmount(shownMonthAmount(payment)) : '—')}</p><p class="payment-meta">${paid ? `${escapeHtml(payment.method)} · ` : ''}${escapeHtml(paymentDateText(payment))}${abonoSummary(payment) ? `<br/>${escapeHtml(abonoSummary(payment))}` : ''}<br/>${escapeHtml(plan.planName)}${planReviewTag(plan)} · ${escapeHtml(priceText(plan.price))}${plan.needsReview ? '' : ' al mes'}</p></article>
      <p class="modal-note" style="margin-top:16px">La academia cobra por sus medios habituales. La app solo refleja el registro interno; no hay pasarela ni pago con tarjeta.</p>
    `
  });
}

function openConsentModal() {
  const guardian = currentGuardian();
  if (!guardian) {
    showToast('Sin encargado', 'No hay un encargado vinculado para consultar el consentimiento.');
    return;
  }
  const hasConsent = Boolean(guardian.consentSignedAt);
  const signed = hasConsent ? parseDayKey(guardian.consentSignedAt) : null;
  const isDemo = Boolean(guardian.isDemo);

  if (!hasConsent) {
    openModal({
      title: 'Constancia de consentimiento',
      eyebrow: 'Menores de edad',
      body: `
        <article class="surface-card">
          <p class="eyebrow">Estado de consentimiento</p>
          <h3>Sin constancia registrada</h3>
          <p class="payment-meta">No existe evidencia de consentimiento firmada para ${escapeHtml(guardian.name)} en los registros de la academia.</p>
          <p class="payment-meta" style="margin-top:12px">Como encargado, solo puedes ver la información de tus hijos.</p>
        </article>
        <p class="modal-note" style="margin-top:16px">El consentimiento se firma directamente con la academia. Después, administración registra la constancia en la ficha del encargado.</p>
        <div class="form-actions"><button class="button button--red" type="button" data-close-modal>Entendido</button></div>
      `
    });
    return;
  }

  openModal({
    title: 'Constancia de consentimiento',
    eyebrow: isDemo ? 'Menores de edad · Ejemplo demo' : 'Menores de edad',
    body: `
      <article class="surface-card">
        <p class="eyebrow">Firmado el ${escapeHtml(shortDate(signed))} ${signed.getFullYear()}${isDemo ? ' (demostración)' : ''}</p>
        <p class="payment-meta">Como encargado, solo puedes ver la información de tus hijos.</p>
      </article>
      <p class="modal-note" style="margin-top:16px">El consentimiento se firma con la academia fuera del sistema. Esta pantalla no contiene el documento: solo deja constancia de que existe y de su fecha.</p>
      <div class="form-actions"><button class="button button--red" type="button" data-close-modal>Entendido</button></div>
    `
  });
}

function openChildPayment(studentId) {
  const child = studentById(studentId);
  if (!child) return;
  const payment = monthlyPaymentFor(child.id);
  const paid = payment?.status === 'Pagado';
  openModal({
    title: `Mensualidad · ${child.name}`,
    eyebrow: monthLabel(TODAY),
    body: `
      <article class="surface-card">
        <p class="eyebrow">${escapeHtml(paymentStatus(payment))}</p>
        <p class="payment-amount">Q ${payment ? escapeHtml(formatAmount(shownMonthAmount(payment))) : '—'}</p>
        <p class="payment-meta">${paid ? `${escapeHtml(payment.method)} · ` : ''}${escapeHtml(paymentDateText(payment))}${abonoSummary(payment) ? `<br/>${escapeHtml(abonoSummary(payment))}` : ''}<br/>${escapeHtml(planForStudent(child.id).planName)}${planReviewTag(planForStudent(child.id))} · ${escapeHtml(priceText(planForStudent(child.id).price))}${planForStudent(child.id).needsReview ? '' : ' al mes'}</p>
      </article>
      <p class="modal-note" style="margin-top:16px">La academia cobra por sus medios habituales. La app solo refleja el registro interno; no hay pasarela ni pago con tarjeta.</p>
    `
  });
}

// El comprobante separa el mes al que se aplica el pago de la fecha en que se
// registro: antes mostraba un texto libre que no distinguia una cosa de la otra.
function openReceipt(paymentId) {
  const payment = state.payments.find((item) => item.id === paymentId);
  if (!payment) return;
  const abonos = abonosOf(payment);
  const fullDate = (key, fallback) => (key ? `${shortDate(parseDayKey(key))} ${parseDayKey(key).getFullYear()}` : fallback || 'Sin fecha registrada');
  const paid = payment.status === 'Pagado';
  // Un solo pago: el comprobante de siempre. Varios: la lista de abonos del mes.
  const body = abonos.length <= 1 && paid
    ? `<article class="surface-card"><p class="eyebrow">Pago registrado</p><p class="payment-amount">Q ${escapeHtml(formatAmount(paidAmountOf(payment)))}</p><h3>${escapeHtml(payment.student)}</h3><p class="payment-meta">Mes aplicado · ${escapeHtml(payment.month)}<br/>Registrado el · ${escapeHtml(fullDate(payment.paidAt, payment.date))}<br/>Método · ${escapeHtml(payment.method)}${payment.reference ? `<br/>Referencia · ${escapeHtml(payment.reference)}` : ''}</p></article>`
    : `<article class="surface-card"><p class="eyebrow">${paid ? 'Mes pagado en abonos' : 'Abonos del mes'}</p><p class="payment-amount">Q ${escapeHtml(formatAmount(paidAmountOf(payment)))} <small>de Q ${escapeHtml(formatAmount(payment.amount))}</small></p><h3>${escapeHtml(payment.student)}</h3><p class="payment-meta">Mes aplicado · ${escapeHtml(payment.month)}${paid ? '' : `<br/>Saldo pendiente · Q ${escapeHtml(formatAmount(balanceOf(payment)))}`}</p>
        <ul class="abono-list">${abonos.map((item) => `<li><strong>Q ${escapeHtml(formatAmount(item.amount))}</strong> · ${escapeHtml(item.method)} · ${escapeHtml(fullDate(item.paidAt, item.date))}${item.reference ? `<br/><small>${escapeHtml(item.reference)}</small>` : ''}</li>`).join('')}</ul></article>`;
  openModal({
    title: paid ? 'Comprobante interno' : 'Abonos',
    eyebrow: `${payment.student} · ${payment.month}`,
    body: `
      ${body}
      <p class="modal-note" style="margin-top:16px">Registro interno de la academia. No es factura FEL ni comprobante tributario.</p>
    `
  });
}

// Datos de contacto de la ficha. Correo, cumpleaños y emergencia los llena el
// alumno en «Mis datos»; mientras no lo haga se muestra como pendiente.
function studentDetailLines(student) {
  const pending = 'Sin registrar';
  let birth = pending;
  if (student.birthDate) {
    try {
      birth = new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'long', year: 'numeric' }).format(parseDayKey(student.birthDate));
    } catch {
      birth = student.birthDate;
    }
  }
  const emergency = [student.emergencyName, student.emergencyPhone].filter(Boolean).join(' · ') || pending;
  const hasPaidMonth = monthlyPaymentFor(student.id)?.status === 'Pagado';
  const lines = [
    ['Teléfono', student.phone || pending],
    ['Nivel', student.level && student.level !== 'Sin nivel' ? student.level : pending],
    ['Estado de pago', isSupabaseConnected && !student.plan ? (hasPaidMonth ? 'Pagado este mes (falta asignar plan)' : 'Sin plan cargado') : studentPaymentStatus(student.id)]
  ];
  if (isSupabaseConnected) {
    lines.push(['Correo', student.email || pending], ['Cumpleaños', birth], ['Contacto de emergencia', emergency]);
  }
  return lines;
}

function openStudentDetail(studentId) {
  const student = state.students.find((item) => item.id === studentId);
  if (!student) return;
  const enrolled = classesForStudent(student.id);
  const st = studentLifecycleStatus(student);

  let statusBadgeMarkup = '';
  let statusBannerMarkup = '';
  if (st === 'suspended') {
    statusBadgeMarkup = '<span class="status-pill is-mora">Suspendido</span>';
    statusBannerMarkup = `
      <div class="student-detail-status-banner is-suspended">
        <strong>Alumno suspendido</strong>
        <span>Motivo: ${escapeHtml(student.suspensionReason || 'Sin motivo registrado')}</span>
        ${student.suspendedAt ? `<span>Fecha de suspensión: ${escapeHtml(shortDate(parseDayKey(student.suspendedAt)))}</span>` : ''}
        ${student.suspendedUntil ? `<span>Suspendido hasta: ${escapeHtml(shortDate(parseDayKey(student.suspendedUntil)))}</span>` : '<span>Vigencia: Indefinida</span>'}
        <small class="payment-meta">El carné está bloqueado para registrar asistencia.</small>
      </div>
    `;
  } else if (st === 'archived') {
    statusBadgeMarkup = '<span class="status-pill is-archived">Archivado</span>';
    statusBannerMarkup = `
      <div class="student-detail-status-banner is-archived">
        <strong>Expediente archivado</strong>
        ${student.archivedAt ? `<span>Archivado el: ${escapeHtml(shortDate(parseDayKey(student.archivedAt)))}</span>` : ''}
        ${student.suspensionReason ? `<span>Motivo previo de suspensión: ${escapeHtml(student.suspensionReason)}</span>` : ''}
        <small class="payment-meta">Excluido de la lista principal de alumnos. Todo el historial se conserva.</small>
      </div>
    `;
  } else {
    statusBadgeMarkup = '<span class="status-pill is-paid">Activo</span>';
  }

  let actionsMenuItems = '';
  if (isSupabaseConnected) {
    actionsMenuItems = `
      <div style="padding:10px 14px;font-size:0.75rem;color:var(--text-muted);border-bottom:1px solid var(--border-soft);line-height:1.4">
        Gestión de estado no disponible en modo Supabase.
      </div>
      <button class="dropdown-action-item" type="button" disabled style="opacity:0.5;cursor:not-allowed"><span>⏸</span> Suspender alumno</button>
      <button class="dropdown-action-item" type="button" disabled style="opacity:0.5;cursor:not-allowed"><span>📁</span> Archivar alumno</button>
      <button class="dropdown-action-item dropdown-action-item--danger" type="button" disabled style="opacity:0.5;cursor:not-allowed"><span>🗑</span> Eliminar registro</button>
    `;
  } else if (st === 'active') {
    actionsMenuItems = `
      <button class="dropdown-action-item" type="button" data-student-action="suspend" data-student-id="${escapeHtml(student.id)}"><span>⏸</span> Suspender alumno</button>
      <button class="dropdown-action-item" type="button" data-student-action="archive" data-student-id="${escapeHtml(student.id)}"><span>📁</span> Archivar alumno</button>
      <button class="dropdown-action-item dropdown-action-item--danger" type="button" data-student-action="delete" data-student-id="${escapeHtml(student.id)}"><span>🗑</span> Eliminar registro</button>
    `;
  } else if (st === 'suspended') {
    actionsMenuItems = `
      <button class="dropdown-action-item" type="button" data-student-action="reactivate" data-student-id="${escapeHtml(student.id)}"><span>▶</span> Reactivar alumno</button>
      <button class="dropdown-action-item" type="button" data-student-action="archive" data-student-id="${escapeHtml(student.id)}"><span>📁</span> Archivar alumno</button>
      <button class="dropdown-action-item dropdown-action-item--danger" type="button" data-student-action="delete" data-student-id="${escapeHtml(student.id)}"><span>🗑</span> Eliminar registro</button>
    `;
  } else if (st === 'archived') {
    actionsMenuItems = `
      <button class="dropdown-action-item" type="button" data-student-action="restore" data-student-id="${escapeHtml(student.id)}"><span>↩</span> Reactivar alumno</button>
      <button class="dropdown-action-item dropdown-action-item--danger" type="button" data-student-action="delete" data-student-id="${escapeHtml(student.id)}"><span>🗑</span> Eliminar registro</button>
    `;
  }

  openModal({
    title: student.name,
    eyebrow: `Ficha ${student.id}`,
    body: `
      <article class="surface-card">
        <div class="person-cell">
          <span class="avatar" style="width:54px;height:54px" aria-hidden="true">${escapeHtml(initials(student.name))}</span>
          <div>
            <strong>${escapeHtml(student.name)}</strong>
            <small>${escapeHtml(planForStudent(student.id).planName)} · ${statusBadgeMarkup}</small>
          </div>
        </div>
        ${statusBannerMarkup}
        <p class="payment-meta" style="margin-top:16px">
          ${studentDetailLines(student).map(([label, value]) => `${escapeHtml(label)} · ${escapeHtml(value)}`).join('<br/>')}
        </p>
        ${student.notes ? `<p class="payment-meta" style="margin-top:10px">Notas internas · ${escapeHtml(student.notes)}</p>` : ''}
      </article>

      <article class="surface-card" style="margin-top:16px">
        <p class="eyebrow">Clases inscritas</p>
        ${enrolled.length
          ? `<p class="payment-meta">${enrolled.map((item) => `${escapeHtml(item.name)} · ${escapeHtml(WEEKDAY_SHORT[item.weekday])} ${escapeHtml(item.time)}`).join('<br/>')}</p>`
          : '<p class="payment-meta">Sin clases asignadas. Mientras no tenga inscripciones no aparece en el calendario del alumno ni en ninguna lista de asistencia.</p>'}
        <div class="form-actions" style="margin-top:12px">
          <button class="button button--red button--small" type="button" data-student-classes="${escapeHtml(student.id)}" aria-label="Gestionar clases de ${escapeHtml(student.name)}">Gestionar clases</button>
        </div>
      </article>

      ${isSupabaseConnected ? `
      <article class="surface-card" style="margin-top:16px">
        <p class="eyebrow">Su portal</p>
        <p class="payment-meta">Mira la app tal como la ve ${escapeHtml(student.name.split(' ')[0])}. Es solo para mirar; nada se guarda.</p>
        <div class="form-actions" style="margin-top:12px">
          <button class="button button--light button--small" type="button" data-preview-student="${escapeHtml(student.id)}">Ver como este alumno</button>
        </div>
      </article>` : ''}

      ${isSupabaseConnected && authenticatedProfile?.role === 'admin' ? `
      <article class="surface-card" style="margin-top:16px">
        <p class="eyebrow">Contraseña</p>
        <p class="payment-meta">Si ${escapeHtml(student.name.split(' ')[0])} olvidó su contraseña, genera una temporal y díctasela. Al entrar con ella, la app le pide crear una nueva.</p>
        <div class="form-actions" style="margin-top:12px">
          <button class="button button--light button--small" type="button" data-reset-password="${escapeHtml(student.id)}">Reiniciar contraseña</button>
        </div>
        <p class="payment-meta" data-reset-password-result hidden style="margin-top:12px"></p>
      </article>` : ''}

      ${isSupabaseConnected ? '' : `<article class="surface-card" style="margin-top:16px">
        <div class="section-head" style="margin-bottom:0">
          <div>
            <p class="eyebrow">Gestión de ficha</p>
            <h3 style="margin:2px 0 0;font-size:1.05rem">Opciones del alumno</h3>
          </div>
          <details class="more-actions-menu" id="studentMoreActionsMenu">
            <summary class="button button--light button--small" aria-haspopup="true">Más acciones ▾</summary>
            <div class="more-actions-dropdown">
              ${actionsMenuItems}
            </div>
          </details>
        </div>
      </article>`}

      ${DEMO_MODE ? '<p class="modal-note" style="margin-top:16px">Ficha demo sin información sensible real.</p>' : ''}
    `
  });
}

function openSuspendStudentModal(studentId) {
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'La suspensión de alumnos no está disponible en modo conectado con Supabase.');
    return;
  }
  const student = studentById(studentId);
  if (!student) return;
  openModal({
    title: `Suspender a ${student.name}`,
    eyebrow: `Estado del alumno · ${student.id}`,
    body: `
      <form id="suspendStudentForm" data-student-id="${escapeHtml(student.id)}">
        <p class="modal-note">La suspensión no borra pagos, asistencias, clases ni historial. Mientras esté suspendido, el alumno no podrá registrar asistencia con su carné ni aparecerá en las listas de clase.</p>
        <div class="form-grid" style="margin-top:16px">
          <label class="field field--wide">
            <span>Motivo de suspensión (requerido)</span>
            <input name="suspensionReason" required placeholder="Ej. Pausa por viaje, motivo de salud..." autocomplete="off" />
          </label>
          <label class="field field--wide">
            <span>Fecha opcional de finalización</span>
            <input name="suspendedUntil" type="date" min="${dayKey(TODAY)}" />
          </label>
        </div>
        <p class="payment-meta" id="suspendFormMessage" role="status" style="margin-top:8px"></p>
        <div class="form-actions" style="margin-top:20px">
          <button class="button button--light" type="button" data-student-detail="${escapeHtml(student.id)}">Cancelar</button>
          <button class="button button--red" type="submit">Confirmar suspensión</button>
        </div>
      </form>
    `
  });
}

function handleSuspendStudentSubmit(event) {
  event.preventDefault();
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'La suspensión de alumnos no está disponible en modo conectado con Supabase.');
    closeModal();
    return;
  }
  const form = event.target;
  const studentId = form.dataset.studentId;
  const student = studentById(studentId);
  if (!student) return;
  const data = new FormData(form);
  const reason = cleanText(data.get('suspensionReason'), 200);
  if (!reason) {
    const msg = form.querySelector('#suspendFormMessage');
    if (msg) msg.textContent = 'Por favor ingresa un motivo para la suspensión.';
    return;
  }
  const until = cleanText(data.get('suspendedUntil'), 20) || null;
  student.status = 'suspended';
  student.lifecycleStatus = 'suspended';
  student.suspensionReason = reason;
  student.suspendedAt = dayKey(TODAY);
  student.suspendedUntil = until;
  persistState();
  showToast('Alumno suspendido', `${student.name} ha sido suspendido temporalmente.`);
  openStudentDetail(student.id);
  if (!elements.app.classList.contains('is-hidden')) {
    updateStudentTableView();
  }
}

function openReactivateStudentModal(studentId) {
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'La reactivación de alumnos no está disponible en modo conectado con Supabase.');
    return;
  }
  const student = studentById(studentId);
  if (!student) return;
  const wasArchived = studentLifecycleStatus(student) === 'archived';
  openModal({
    title: `Reactivar a ${student.name}`,
    eyebrow: `Estado del alumno · ${student.id}`,
    body: `
      <form id="reactivateStudentForm" data-student-id="${escapeHtml(student.id)}">
        <p class="modal-note">¿Quieres reactivar a <strong>${escapeHtml(student.name)}</strong>? ${wasArchived ? 'Volverá a aparecer en la lista de alumnos activos.' : 'Podrá registrar asistencia con su carné y volverá a las listas de sus clases.'}</p>
        ${student.suspensionReason ? `<p class="payment-meta">Motivo de suspensión previo: <em>${escapeHtml(student.suspensionReason)}</em></p>` : ''}
        <div class="form-actions" style="margin-top:20px">
          <button class="button button--light" type="button" data-student-detail="${escapeHtml(student.id)}">Cancelar</button>
          <button class="button button--red" type="submit">Reactivar alumno</button>
        </div>
      </form>
    `
  });
}

function handleReactivateStudentSubmit(event) {
  event.preventDefault();
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'La reactivación de alumnos no está disponible en modo conectado con Supabase.');
    closeModal();
    return;
  }
  const form = event.target;
  const studentId = form.dataset.studentId;
  const student = studentById(studentId);
  if (!student) return;
  student.status = 'active';
  student.lifecycleStatus = 'active';
  student.suspendedAt = null;
  student.suspendedUntil = null;
  student.suspensionReason = '';
  student.archivedAt = null;
  persistState();
  showToast('Alumno reactivado', `${student.name} vuelve a estar activo.`);
  openStudentDetail(student.id);
  if (!elements.app.classList.contains('is-hidden')) {
    updateStudentTableView();
  }
}

function openArchiveStudentModal(studentId) {
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'El archivado de alumnos no está disponible en modo conectado con Supabase.');
    return;
  }
  const student = studentById(studentId);
  if (!student) return;
  const isSuspended = studentLifecycleStatus(student) === 'suspended';
  openModal({
    title: `Archivar a ${student.name}`,
    eyebrow: `Gestión de expediente · ${student.id}`,
    body: `
      <form id="archiveStudentForm" data-student-id="${escapeHtml(student.id)}">
        <p class="modal-note">Al archivar a <strong>${escapeHtml(student.name)}</strong>, lo quitas de la lista principal sin borrar sus pagos, asistencias ni clases. Puedes encontrarlo y reactivarlo desde el filtro “Archivados”.</p>
        ${isSuspended ? `<p class="payment-meta">ℹ Se conservará el registro y motivo de suspensión: <em>${escapeHtml(student.suspensionReason)}</em>.</p>` : ''}
        <div class="form-actions" style="margin-top:20px">
          <button class="button button--light" type="button" data-student-detail="${escapeHtml(student.id)}">Cancelar</button>
          <button class="button button--red" type="submit">Archivar alumno</button>
        </div>
      </form>
    `
  });
}

function handleArchiveStudentSubmit(event) {
  event.preventDefault();
  if (isSupabaseConnected) {
    showToast('Operación bloqueada', 'El archivado de alumnos no está disponible en modo conectado con Supabase.');
    closeModal();
    return;
  }
  const form = event.target;
  const studentId = form.dataset.studentId;
  const student = studentById(studentId);
  if (!student) return;
  student.status = 'archived';
  student.lifecycleStatus = 'archived';
  student.archivedAt = dayKey(TODAY);
  persistState();
  showToast('Alumno archivado', `${student.name} ha sido archivado.`);
  openStudentDetail(student.id);
  if (!elements.app.classList.contains('is-hidden')) {
    updateStudentTableView();
  }
}

function handleDeleteStudentAction(studentId) {
  if (isSupabaseConnected) {
    showToast('Eliminación bloqueada', 'La eliminación permanente no está disponible en modo conectado con Supabase.');
    return;
  }
  const check = canDeleteStudent(studentId);
  if (!check.canDelete) {
    return openDeleteBlockedModal(studentId, check.reasons);
  }
  return openDeleteConfirmModal(studentId);
}

function openDeleteBlockedModal(studentId, reasons) {
  const student = studentById(studentId);
  if (!student) return;
  openModal({
    title: 'No se puede eliminar este alumno',
    eyebrow: `Acción bloqueada · ${student.id}`,
    body: `
      <div class="delete-blocked-card">
        <p class="delete-blocked-lead">No se puede eliminar este alumno porque tiene historial asociado. Puedes archivarlo para conservar los registros.</p>
        <div class="delete-reasons-list">
          <p class="payment-meta"><strong>Historial detectado:</strong></p>
          <ul>
            ${reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
          </ul>
        </div>
      </div>
      <div class="form-actions" style="margin-top:20px">
        <button class="button button--light" type="button" data-student-detail="${escapeHtml(student.id)}">Volver a la ficha</button>
        <button class="button button--red" type="button" data-student-action="archive" data-student-id="${escapeHtml(student.id)}">Archivar en su lugar</button>
      </div>
    `
  });
}

function openDeleteConfirmModal(studentId) {
  const student = studentById(studentId);
  if (!student) return;
  openModal({
    title: `Eliminar permanentemente`,
    eyebrow: `Acción destructiva · ${student.id}`,
    body: `
      <form id="deleteStudentForm" data-student-id="${escapeHtml(student.id)}">
        <div class="danger-zone-box">
          <p><strong>Atención:</strong> Esta acción es definitiva y <strong>no se puede deshacer</strong>. Se eliminará permanentemente la ficha de <strong>${escapeHtml(student.name)}</strong> (${escapeHtml(student.id)}).</p>
          <p class="modal-note">El alumno no tiene pagos, asistencias, pases ni clases vinculadas. Se eliminará únicamente este registro sin afectar a ningún otro alumno.</p>
          <label class="field field--wide" style="margin-top:16px">
            <span>Para confirmar la eliminación, escribe <strong>ELIMINAR</strong> en mayúsculas:</span>
            <input id="deleteConfirmInput" type="text" autocomplete="off" placeholder="Escribe ELIMINAR" required style="font-weight:700;letter-spacing:1px" />
          </label>
        </div>
        <div class="form-actions" style="margin-top:20px">
          <button class="button button--light" type="button" data-student-detail="${escapeHtml(student.id)}">Cancelar</button>
          <button class="button button--red" type="submit" id="deleteConfirmSubmitBtn" disabled>Eliminar definitivamente</button>
        </div>
      </form>
    `
  });
}

function handleDeleteStudentSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const studentId = form.dataset.studentId;
  const input = form.querySelector('#deleteConfirmInput');
  if (input?.value.trim() !== 'ELIMINAR') return;
  if (isSupabaseConnected) {
    showToast('Eliminación bloqueada', 'La eliminación permanente no está disponible en modo conectado con Supabase.');
    return;
  }
  const check = canDeleteStudent(studentId);
  if (!check.canDelete) {
    openDeleteBlockedModal(studentId, check.reasons);
    return;
  }
  const student = studentById(studentId);
  const studentName = student?.name || studentId;
  state.students = state.students.filter((s) => s.id !== studentId);
  state.payments = state.payments.filter((p) => p.studentId !== studentId);
  if (activeChildId === studentId) activeChildId = null;
  persistState();
  closeModal();
  showToast('Alumno eliminado', `El registro de ${studentName} fue eliminado permanentemente.`);
  renderAndFocus();
}

// ---------------------------------------------------------------------------
// Inscripcion en clases. Asigna y retira clases de la semana, nada mas: no es
// reserva por sesion ni lista de espera, no toca pagos y no borra asistencias
// ya registradas. Persiste en classIds con el mismo almacenamiento existente.
// ---------------------------------------------------------------------------
function openStudentClassesModal(studentId) {
  const student = studentById(studentId);
  if (!student) return;
  const selected = student.classIds || [];
  openModal({
    title: `Clases de ${student.name}`,
    eyebrow: `Inscripciones · ${student.id}`,
    body: `
      <form id="enrollmentForm" data-student-id="${escapeHtml(student.id)}">
        <p class="modal-note">Marca las clases en las que queda inscrito. ${DEMO_MODE ? 'Se guarda en este navegador, no' : 'No'} reserva sesiones ni crea lista de espera y no modifica pagos.</p>
        <div class="attendance-roster" role="group" aria-label="Clases de la semana">
          ${scheduledClasses().map((item) => {
            const isOn = selected.includes(item.id);
            return `
          <label class="student-check">
            <input type="checkbox" name="classIds" value="${escapeHtml(item.id)}" ${isOn ? 'checked' : ''} />
            <span class="avatar" aria-hidden="true">${escapeHtml(WEEKDAY_SHORT[item.weekday])}</span>
            <span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(WEEKDAY_SHORT[item.weekday])} ${escapeHtml(item.time)} · ${escapeHtml(item.room)} · ${escapeHtml(item.level)}</small></span>
            <span>${isOn ? 'Inscrito' : 'Sin inscribir'}</span>
          </label>`;
          }).join('')}
        </div>
        ${DEMO_MODE ? '<p class="modal-note">Los cupos que muestra el calendario son cifras de referencia de la demo (una academia de 50 alumnos): no se calculan con estas inscripciones y no representan disponibilidad real.</p>' : ''}
        <p class="payment-meta" id="enrollmentFormMessage" role="status"></p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="submit">Guardar inscripciones</button></div>
      </form>
    `
  });
}

async function handleEnrollmentSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const message = document.querySelector('#enrollmentFormMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const student = studentById(form.dataset.studentId);
  if (!student) {
    if (message) message.textContent = (DEMO_MODE ? 'El alumno ya no existe en esta demo. Cierra y vuelve a abrir la ficha.' : 'No se encontró al alumno. Cierra y vuelve a abrir la ficha.');
    return;
  }
  const knownClassIds = classData.map((item) => item.id);
  const classIds = [...new Set([...form.querySelectorAll('input[name="classIds"]:checked')]
    .map((input) => input.value)
    .filter((value) => knownClassIds.includes(value)))];
  const before = student.classIds || [];
  const added = classIds.filter((id) => !before.includes(id)).length;
  const removed = before.filter((id) => !classIds.includes(id)).length;

  if (isSupabaseConnected) {
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Guardando...';
      }
      await syncRemoteEnrollments({ studentCardId: student.id, classIds });
    } catch (err) {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Guardar inscripciones';
      }
      if (message) message.textContent = `Error al sincronizar inscripciones: ${err.message}`;
      return;
    }
  }

  try {
    // attendanceLog no se toca: retirar una inscripcion no borra las sesiones
    // ya registradas de ese alumno.
    persistState({
      ...state,
      students: state.students.map((item) => (item.id === student.id ? { ...item, classIds } : item))
    });
  } catch (error) {
    if (message) message.textContent = error.message;
    return;
  }
  closeModal();
  const detail = added || removed
    ? `${student.name} · ${added} asignada${added === 1 ? '' : 's'}, ${removed} retirada${removed === 1 ? '' : 's'}`
    : `${student.name} · sin cambios`;
  showToast('Inscripciones guardadas', detail);
  renderAndFocus();
}

const WEEKDAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function weekdayList(days) {
  const names = days.map((d) => WEEKDAY_NAMES[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0] || '';
}

// El alumno marca a qué clases de su plan va de verdad. Con Night o Full tiene acceso a
// muchas, pero solo aparece en la lista de las que eligió.
function openMyClassesModal() {
  const student = currentStudent();
  if (!student) return;
  const plan = planForStudent(student.id);
  const rule = PLAN_CLASS_RULES[plan.id];
  const groups = planClassGroups(plan);
  const selected = student.classIds || [];
  if (!rule || !groups.length) {
    const current = classData.filter((item) => selected.includes(item.id));
    openModal({
      title: 'Elegir mis clases',
      eyebrow: 'Mis clases',
      body: `
        <p class="modal-note">La academia todavía no ha registrado tu plan. Cuando lo haga, aquí vas a poder marcar las clases a las que vas. Si ya pagaste, avisa en recepción.</p>
        ${current.length ? `<p class="payment-meta">Por ahora estás inscrito en: ${escapeHtml(current.map((item) => `${item.name} (${WEEKDAY_NAMES[item.weekday]})`).join(', '))}.</p>` : ''}
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cerrar</button></div>
      `
    });
    return;
  }
  const single = rule.maxGroups === 1;
  openModal({
    title: 'Elegir mis clases',
    eyebrow: `${plan.planName} · ${priceText(plan.price)}`,
    body: `
      <form id="myClassesForm">
        <p class="modal-note">${escapeHtml(plan.description)} ${single ? 'Elige la clase a la que vas.' : 'Marca las clases a las que vas; así apareces en la lista de asistencia de cada una.'}</p>
        <div class="attendance-roster" role="group" aria-label="Clases de tu plan">
          ${groups.map((group) => {
            const isOn = group.classIds.some((id) => selected.includes(id));
            return `
          <label class="student-check">
            <input type="${single ? 'radio' : 'checkbox'}" name="classGroup" value="${escapeHtml(group.classIds.join(','))}" ${isOn ? 'checked' : ''} />
            <span class="avatar" aria-hidden="true" style="font-size:.66rem;line-height:1.1;text-align:center">${group.weekdays.map((d) => escapeHtml(WEEKDAY_SHORT[d])).join('<br/>')}</span>
            <span><strong>${escapeHtml(group.name)}</strong><small>${escapeHtml(weekdayList(group.weekdays))} · ${escapeHtml(group.time)}</small></span>
            <span>${isOn ? 'Inscrito' : ''}</span>
          </label>`;
          }).join('')}
        </div>
        <p class="payment-meta" id="myClassesMessage" role="status"></p>
        <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="submit">Guardar mis clases</button></div>
      </form>
    `
  });
}

async function handleMyClassesSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const message = document.querySelector('#myClassesMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const student = currentStudent();
  if (!student) return;
  const picked = [...new Set([...form.querySelectorAll('input[name="classGroup"]:checked')]
    .flatMap((input) => input.value.split(',')))];
  let classIds = picked;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Guardando...';
  try {
    if (isSupabaseConnected) {
      classIds = await setMyClasses(picked);
      track('classes_selected', { count: classIds.length });
    }
    persistState({
      ...state,
      students: state.students.map((item) => (item.id === student.id ? { ...item, classIds } : item))
    });
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Guardar mis clases';
    if (message) message.textContent = err.message;
    return;
  }
  closeModal();
  showToast('Clases guardadas', picked.length ? 'Ya apareces en la lista de esas clases.' : 'No quedaste inscrito en ninguna clase.');
  renderAndFocus();
}

async function handleMyContactSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const message = document.querySelector('#myContactMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const email = String(form.email.value || '').trim();
  message.style.color = 'var(--red)';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    message.textContent = 'Revisa el correo: parece que le falta algo.';
    return form.email.focus();
  }
  const birthError = form.birth_date.value ? birthDateError(form.birth_date.value) : '';
  if (birthError) {
    message.textContent = birthError;
    return form.birth_date.focus();
  }
  submitBtn.disabled = true;
  message.textContent = '';
  try {
    const nextBirthDate = form.birth_date.value;
    const nextEmergName = String(form.emergency_contact_name.value || '').trim();
    const nextEmergPhone = String(form.emergency_contact_phone.value || '').trim();
    const changedFields = [];
    if ((authenticatedProfile?.email || '') !== email) changedFields.push('email');
    if ((authenticatedProfile?.birth_date || '') !== nextBirthDate) changedFields.push('birth_date');
    if ((authenticatedProfile?.emergency_contact_name || '') !== nextEmergName) changedFields.push('emergency_contact_name');
    if ((authenticatedProfile?.emergency_contact_phone || '') !== nextEmergPhone) changedFields.push('emergency_contact_phone');
    authenticatedProfile = await updateMyContact({
      email,
      birth_date: nextBirthDate,
      emergency_contact_name: nextEmergName,
      emergency_contact_phone: nextEmergPhone
    });
    track('contact_updated', { fields: changedFields });
    syncOwnBirthday();
    message.style.color = '';
    message.textContent = 'Listo, tus datos quedaron guardados.';
    renderApp();
  } catch (err) {
    message.textContent = err.message;
  } finally {
    submitBtn.disabled = false;
  }
}

// Cumpleaños: cada quien lo agrega en su propio perfil (profiles.birth_date, migración 009).
// Mientras falte, el inicio de alumnos, maestros, administración y encargados lo pide.
const BIRTHDAY_MIN = '1920-01-01';

function birthdayParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { year, month, day };
}

function birthDateError(value) {
  const parts = birthdayParts(value);
  if (!parts) return 'Revisa la fecha: elige día, mes y año.';
  if (value < BIRTHDAY_MIN) return 'Revisa el año de tu cumpleaños.';
  if (value > dayKey(new Date())) return 'Esa fecha todavía no llega. Revisa el año.';
  return '';
}

// «4 de diciembre», sin año: es lo que se celebra.
function birthdayLabel(value) {
  const parts = birthdayParts(value);
  if (!parts) return '';
  return new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'long' }).format(new Date(2000, parts.month - 1, parts.day));
}

function birthdayPromptCard() {
  if (!isSupabaseConnected || studentPreviewId || !authenticatedProfile || authenticatedProfile.birth_date || promptPostponed('cumple')) return '';
  return `
    <section class="section birthday-prompt-section">
      <article class="surface-card birthday-prompt prompt-card">
        <p class="eyebrow">Tu cumpleaños</p>
        <h2>¿Cuándo cumples años?</h2>
        <p class="payment-meta">Agrégalo para que en In Motion podamos celebrarte. Lo puedes cambiar cuando quieras en «Mis datos».</p>
        <form id="birthdayPromptForm" class="birthday-prompt-form" novalidate>
          <label class="field">
            <span>Fecha de nacimiento</span>
            <input class="input" type="date" name="birth_date" min="${BIRTHDAY_MIN}" max="${escapeHtml(dayKey(TODAY))}" required />
          </label>
          <button class="button button--red" type="submit">Guardar cumpleaños</button>
        </form>
        <button class="text-button" type="button" data-prompt-later="cumple">Ahora no</button>
        <p class="payment-meta" id="birthdayPromptMessage" role="status"></p>
      </article>
    </section>`;
}

// Avisos que le piden algo a la persona: uno a la vez, para que el inicio no empiece con
// una pila de formularios. Primero la encuesta (tiene fecha de cierre), después cumpleaños
// y datos de contacto. Mientras no conteste el aviso de privacidad, los demás esperan.
const PROMPT_LATER_DAYS = 7;

function promptLaterKey(id) {
  return `inmotion_prompt_later_${id}_${authenticatedUser?.id || 'demo'}`;
}

function promptPostponed(id) {
  try {
    return Number(localStorage.getItem(promptLaterKey(id))) > Date.now();
  } catch {
    return false;
  }
}

function postponePrompt(id) {
  try {
    localStorage.setItem(promptLaterKey(id), String(Date.now() + PROMPT_LATER_DAYS * 86400000));
  } catch {}
  renderApp({ keepScroll: true });
  showToast('Sin problema', `Te lo recordamos en ${PROMPT_LATER_DAYS} días.`);
}

function homePromptCard() {
  if (analyticsNoticeCard()) return '';
  return surveyCard() || birthdayPromptCard() || contactPromptCard();
}

function contactPromptCard() {
  if (!isSupabaseConnected || studentPreviewId || !authenticatedProfile || authenticatedProfile.email || promptPostponed('contacto')) return '';
  return `
    <section class="section">
      <article class="surface-card prompt-card">
        <p class="eyebrow">Completa tus datos</p>
        <h2>¿Cómo te avisamos de cambios?</h2>
        <p class="payment-meta">Agrega tu correo y un contacto de emergencia. Toma menos de un minuto.</p>
        <div class="feedback-card-actions"><button class="button button--red button--small" type="button" data-open-my-data>Completar mis datos</button><button class="text-button" type="button" data-prompt-later="contacto">Ahora no</button></div>
      </article>
    </section>`;
}

function analyticsNoticeCard() {
  if (!isSupabaseConnected || DEMO_MODE || studentPreviewId || !authenticatedProfile || authenticatedProfile.analytics_notice_seen_at) return '';
  const role = authenticatedProfile.role || activeRole;
  const intro = role === 'teacher' || role === 'admin'
    ? 'Para mejorar la app, registramos cómo la usas: cuándo entras, qué pantallas abres, qué videos ves y cuánto de cada uno, qué buscas, las acciones que haces en la app (por ejemplo pasar lista o registrar un pago, con su monto), desde qué tipo de dispositivo entras y los errores que te salgan.'
    : role === 'guardian'
      ? 'Para mejorar la app, registramos cómo la usas: cuándo entras, qué pantallas abres, qué videos ves y cuánto de cada uno, qué pasos repasas, qué buscas en los videos, desde qué tipo de dispositivo entras y los errores que te salgan.'
      : 'Para mejorar la app y las clases, registramos cómo la usas: cuándo entras, qué pantallas abres, qué videos ves y cuánto de cada uno, qué pasos repasas, qué buscas en los videos, desde qué tipo de dispositivo entras y los errores que te salgan.';
  return `
    <section class="section analytics-notice-section">
      <article class="analytics-notice">
        <p><strong>Tu privacidad</strong> Registramos cómo usas la app para mejorarla. Solo lo ve la administración de In Motion.</p>
        <div class="analytics-notice-actions">
          <button class="button button--red button--small" type="button" data-analytics-notice="accept">Entendido</button>
          <button class="button button--light button--small" type="button" data-analytics-notice="opt-out">No registrar mi uso</button>
        </div>
        <details>
          <summary>Qué se guarda y por cuánto tiempo</summary>
          <p>${escapeHtml(intro)} No lo vendemos ni lo compartimos con nadie, y no usamos herramientas de terceros. Se guarda unos 13 meses y después se borra.</p>
          <p>Si prefieres que no registremos tu uso, puedes apagarlo aquí o cuando quieras en «Mis datos y contraseña».</p>
        </details>
      </article>
    </section>`;
}

async function handleAnalyticsNoticeAction(action, button) {
  const container = button.closest('.analytics-notice');
  const buttons = container ? [...container.querySelectorAll('button')] : [button];
  buttons.forEach((btn) => { btn.disabled = true; });
  try {
    if (action === 'opt-out') {
      authenticatedProfile = await setMyAnalyticsPrefs({ noticeSeen: true, optOut: true });
      await stopAnalytics({ logout: false });
      renderApp();
      showToast('Listo: ya no registramos tu uso.', '');
    } else {
      authenticatedProfile = await setMyAnalyticsPrefs({ noticeSeen: true });
      renderApp();
    }
  } catch (err) {
    buttons.forEach((btn) => { btn.disabled = false; });
    showToast('No se guardó', friendlyError(err));
  }
}

// Lleva el cumpleaños recién guardado a las listas que ya están en pantalla.
function syncOwnBirthday() {
  const profileId = authenticatedProfile?.id;
  if (!profileId) return;
  const birthDate = authenticatedProfile.birth_date || null;
  if (state.students.some((item) => item.profileId === profileId)) {
    try {
      persistState({ ...state, students: state.students.map((item) => (item.profileId === profileId ? { ...item, birthDate } : item)) });
    } catch {
      // Ya quedó guardado en la base; si el navegador no deja escribir, la próxima sincronización lo trae.
    }
  }
  staffProfiles = staffProfiles.map((person) => (person.id === profileId ? { ...person, birthDate } : person));
}

async function handleBirthdayPromptSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const message = document.querySelector('#birthdayPromptMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const value = form.birth_date.value;
  message.style.color = 'var(--red)';
  const error = value ? birthDateError(value) : 'Elige tu fecha de nacimiento.';
  if (error) {
    message.textContent = error;
    return form.birth_date.focus();
  }
  submitBtn.disabled = true;
  submitBtn.textContent = 'Guardando...';
  message.textContent = '';
  try {
    authenticatedProfile = await updateMyContact({ birth_date: value });
    track('birthday_saved', { from: 'tarjeta' });
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Guardar cumpleaños';
    message.textContent = err.message;
    return;
  }
  syncOwnBirthday();
  showToast('¡Anotado!', `Tu cumpleaños quedó guardado: ${birthdayLabel(value)}.`);
  renderAndFocus();
}

// Administración: quién cumple años este mes (alumnos activos y equipo).
function birthdaysThisMonth() {
  const month = TODAY.getMonth() + 1;
  const seen = new Set();
  const people = [];
  const add = (profileId, name, role, birthDate) => {
    const parts = birthdayParts(birthDate);
    if (!parts || parts.month !== month || seen.has(profileId)) return;
    seen.add(profileId);
    // Quien nació un 29 de febrero lo celebra el 28 en los años que no son bisiestos.
    const lastDay = new Date(TODAY.getFullYear(), month, 0).getDate();
    people.push({ name, role, day: Math.min(parts.day, lastDay), birthDate });
  };
  state.students
    .filter((item) => item.lifecycleStatus !== 'suspended' && item.lifecycleStatus !== 'archived')
    .forEach((item) => add(item.profileId || item.id, item.name, 'Alumno', item.birthDate));
  staffProfiles.forEach((person) => add(person.id, person.name, staffRoleLabel(person.role), person.birthDate));
  return people.sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, 'es'));
}

function adminBirthdaysSection() {
  if (!isSupabaseConnected) return '';
  const today = TODAY.getDate();
  const people = birthdaysThisMonth();
  const ahead = people.filter((person) => person.day >= today);
  const past = people.length - ahead.length;
  // Un alumno puede tener más de un carné: se cuenta por perfil, sin las filas que solo vienen de las listas de clase.
  const profiles = new Map();
  activeStudents()
    .filter((item) => !item.fromRoster)
    .forEach((item) => {
      const key = item.profileId || item.id;
      if (!profiles.get(key)?.birthDate) profiles.set(key, item);
    });
  const withBirthday = [...profiles.values()].filter((item) => birthdayParts(item.birthDate)).length;
  const whenLabel = (day) => (day === today ? '¡Hoy!' : day === today + 1 ? 'Mañana' : `En ${day - today} días`);
  return `
    <section class="section">
      <div class="section-head"><div><h2>Cumpleaños de ${escapeHtml(monthName(TODAY))}</h2><p>${withBirthday} de ${profiles.size} alumnos ya agregaron el suyo en «Mis datos».${past ? ` Este mes ya ${past === 1 ? 'pasó 1' : `pasaron ${past}`}.` : ''}</p></div></div>
      ${ahead.length ? `<ul class="birthday-row">${ahead.map((person) => `
        <li class="${person.day === today ? 'is-today' : ''}"><b>${person.day}</b><span><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml(whenLabel(person.day))} · ${escapeHtml(person.role)}</small></span></li>`).join('')}</ul>` : `<p class="quiet-line">Nadie más cumple años en lo que queda del mes, o todavía no lo agregan en la app.</p>`}
    </section>`;
}

async function handleChangePassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.querySelector('#changePasswordMessage');
  const submitBtn = document.querySelector('#changePasswordSubmit');
  const password = String(form.password.value || '');
  message.style.color = 'var(--red)';
  if (password.length < 8) {
    message.textContent = 'Usa al menos 8 caracteres.';
    return form.password.focus();
  }
  if (password !== form.confirm.value) {
    message.textContent = 'Las dos contraseñas no coinciden.';
    return form.confirm.focus();
  }
  submitBtn.disabled = true;
  message.textContent = '';
  try {
    authenticatedUser = await updatePassword(password) || authenticatedUser;
    track('password_changed', { first_time: false });
    form.reset();
    message.style.color = '';
    message.textContent = 'Listo. Usa tu nueva contraseña la próxima vez que ingreses.';
  } catch (err) {
    message.textContent = err.message;
  } finally {
    submitBtn.disabled = false;
  }
}

function openProfile() {
  if (studentPreviewId) {
    return showToast('Vista de alumno', 'Aquí el alumno ve y cambia sus datos y su contraseña. En la vista previa no se abre para no mezclarlo con tu cuenta.');
  }
  if (isSupabaseConnected && authenticatedProfile) {
    const roleLabels = { student: 'Alumno', teacher: 'Maestro', admin: 'Administración', guardian: 'Encargado' };
    const fullName = `${authenticatedProfile.first_name || ''} ${authenticatedProfile.last_name || ''}`.trim() || authenticatedUser?.email || 'Usuario';
    const roleTitle = roleLabels[authenticatedProfile.role] || activeRole;
    const loginEmail = authenticatedUser?.email || '';
    let meta = loginEmail.endsWith('@tel.inmotion.invalid')
      ? `Ingresas con tu teléfono ${authenticatedProfile.phone || loginEmail.slice(3, 7) + '-' + loginEmail.slice(7, 11)}`
      : `Cuenta: ${loginEmail}`;
    if (activeRole === 'student') {
      const student = currentStudent();
      meta = student ? `Carné: ${student.id} · Plan: ${student.plan || 'sin registrar'}` : 'Ficha de alumno sin vincular';
    } else if (activeRole === 'teacher') {
      const classes = teacherClasses();
      meta = `${classes.length} clase${classes.length === 1 ? '' : 's'} asignada${classes.length === 1 ? '' : 's'}`;
    } else if (activeRole === 'guardian') {
      const kids = childrenOf(currentGuardian()).map((c) => c.name);
      meta = kids.length ? `${kids.join(' y ')} a su cargo` : 'Sin alumnos a cargo';
    }
    openModal({
      title: fullName,
      eyebrow: roleConfig[activeRole]?.label || activeRole,
      body: `
        <article class="surface-card">
          <div class="person-cell">
            <span class="avatar" style="width:58px;height:58px">${escapeHtml(initials(fullName) || roleConfig[activeRole]?.initials)}</span>
            <span><strong>${escapeHtml(fullName)}</strong><small>${escapeHtml(roleTitle)}</small></span>
          </div>
          <p class="payment-meta" style="margin-top:22px">${escapeHtml(meta)}</p>
        </article>
        <form id="myContactForm" class="modal-form" style="margin-top:18px" novalidate>
          <p class="eyebrow">Mis datos</p>
          <label class="field">
            <span>Tu cumpleaños (fecha de nacimiento)</span>
            <input class="input" type="date" name="birth_date" min="${BIRTHDAY_MIN}" max="${escapeHtml(dayKey(TODAY))}" value="${escapeHtml(authenticatedProfile.birth_date || '')}" />
          </label>
          <label class="field">
            <span>Correo electrónico</span>
            <input class="input" type="email" name="email" autocomplete="email" value="${escapeHtml(authenticatedProfile.email || '')}" placeholder="tucorreo@ejemplo.com" />
          </label>
          <label class="field">
            <span>Contacto de emergencia</span>
            <input class="input" type="text" name="emergency_contact_name" autocomplete="off" value="${escapeHtml(authenticatedProfile.emergency_contact_name || '')}" placeholder="Nombre y parentesco" />
          </label>
          <label class="field">
            <span>Teléfono de emergencia</span>
            <input class="input" type="tel" name="emergency_contact_phone" autocomplete="off" value="${escapeHtml(authenticatedProfile.emergency_contact_phone || '')}" placeholder="5555-5555" />
          </label>
          <p class="payment-meta">${activeRole === 'student' || activeRole === 'guardian' ? 'Tu nombre y tu teléfono de ingreso los cambia la academia. Si hay un error, avisa en recepción.' : 'Tu nombre y tu teléfono de ingreso se cambian desde la base de la academia.'}</p>
          <p class="payment-meta" id="myContactMessage" role="status"></p>
          <div class="form-actions">
            <button class="button button--light" type="submit">Guardar mis datos</button>
          </div>
        </form>
        ${activeRole !== 'admin' && FEEDBACK_ENABLED ? '<p class="payment-meta feedback-profile-cta" style="margin-top:16px">¿Algo que quieras decirle a la academia? <button class="text-button" type="button" data-open-feedback>Enviar un comentario</button></p>' : ''}
        <section class="surface-card analytics-privacy-box" style="margin-top:18px">
          <p class="eyebrow">Privacidad</p>
          <label class="analytics-toggle">
            <input type="checkbox" id="analyticsOptInToggle" ${authenticatedProfile.analytics_opt_out ? '' : 'checked'} />
            <span><strong>Registrar cómo uso la app</strong><small>Nos ayuda a mejorar la app. Solo lo ve la administración de In Motion.</small></span>
          </label>
        </section>
        <form id="changePasswordForm" class="modal-form" style="margin-top:18px">
          <p class="eyebrow">Cambiar contraseña</p>
          ${passwordFieldMarkup({ id: 'changePasswordInput', name: 'password', label: 'Nueva contraseña', autocomplete: 'new-password', minlength: 8, required: true })}
          ${passwordFieldMarkup({ id: 'changePasswordConfirm', name: 'confirm', label: 'Repite la nueva contraseña', autocomplete: 'new-password', minlength: 8, required: true })}
          <p class="payment-meta" id="changePasswordMessage" role="status"></p>
          <div class="form-actions">
            <button class="button button--light" type="submit" id="changePasswordSubmit">Guardar contraseña</button>
            <button class="button button--red" type="button" id="profileSignOut">Cerrar sesión</button>
          </div>
        </form>
      `
    });
    document.querySelector('#profileSignOut')?.addEventListener('click', async () => {
      closeModal();
      await handleSignOut();
    });
    document.querySelector('#changePasswordForm')?.addEventListener('submit', handleChangePassword);
    document.querySelector('#analyticsOptInToggle')?.addEventListener('change', async (event) => {
      const toggle = event.currentTarget;
      const optedIn = toggle.checked;
      toggle.disabled = true;
      try {
        authenticatedProfile = await setMyAnalyticsPrefs({ optOut: !optedIn });
        if (!optedIn) await stopAnalytics({ logout: false });
        else startAnalytics({ uid: authenticatedUser?.id, role: activeRole, silent: true });
        showToast('Guardado.', '');
      } catch (err) {
        toggle.checked = !optedIn;
        showToast('No se guardó', friendlyError(err));
      } finally {
        toggle.disabled = false;
      }
    });
    return;
  }

  const student = studentById(DEMO_STUDENT_ID);
  const guardian = currentGuardian();
  const children = childrenOf(guardian).map((child) => child.name);
  const profiles = {
    student: [student?.name || 'Alumno demo', `Alumno · ${planForStudent(DEMO_STUDENT_ID).planName}`, student?.id || DEMO_STUDENT_ID],
    teacher: [TEACHER_NAME, 'Maestro', `${teacherClasses().length} clase${teacherClasses().length === 1 ? '' : 's'} asignada${teacherClasses().length === 1 ? '' : 's'}`],
    admin: ['Majo Borrayo', 'Administración', 'Acceso de demostración'],
    guardian: [guardian?.name || 'Encargado demo', 'Encargado', children.length ? `${children.join(' y ')} a su cargo` : 'Sin alumnos a cargo']
  };
  const [name, role, meta] = profiles[activeRole] || profiles.student;
  openModal({
    title: name,
    eyebrow: roleConfig[activeRole].label,
    body: `
      <article class="surface-card"><div class="person-cell"><span class="avatar" style="width:58px;height:58px">${escapeHtml(roleConfig[activeRole].initials)}</span><span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(role)}</small></span></div><p class="payment-meta" style="margin-top:22px">${escapeHtml(meta)}</p></article>
      <p class="modal-note" style="margin-top:16px">Perfil ficticio para recorrer el prototipo. No existe autenticación ni cuenta real.</p>
    `
  });
}

async function simulateScan() {
  TODAY = new Date();
  const student = currentStudent();
  const target = scanClasses().find((item) => item.id === document.querySelector('#scanClass')?.value);
  const sessionDate = document.querySelector('#simulateScan')?.dataset?.sessionDate || dayKey(TODAY);
  try {
    if (!student) throw new Error(isSupabaseConnected ? 'No hay un alumno seleccionado o vinculado para registrar la lectura.' : 'El alumno de la demostración ya no existe. Reinicia la demo.');
    const scanLifecycle = studentLifecycleStatus(student);
    if (scanLifecycle === 'suspended') throw new Error('El alumno está suspendido. Su carné no puede utilizarse para registrar asistencia.');
    if (scanLifecycle === 'archived') throw new Error('El alumno está archivado. Su carné no está activo.');
    if (!target) throw new Error('No hay una clase válida para registrar esta lectura.');

    if (isSupabaseConnected) {
      await syncRemoteAttendance({
        studentCardId: student.id,
        classId: target.id,
        sessionDate,
        method: 'qr_scan'
      });
    }

    recordAttendance(target.id, [student.id], sessionDate);
  } catch (error) {
    showToast('No se registró la asistencia', error.message);
    return;
  }
  closeModal();
  showToast('Asistencia registrada', `${student.name} · ${target.name} · ${target.time}`);
  renderAndFocus();
}

function openResetModal() {
  openModal({
    title: 'Reiniciar demostración',
    eyebrow: 'Datos locales',
    body: `
      <p class="modal-note">Se borran los alumnos, pagos y asistencias creados en este navegador y la demo vuelve a su estado inicial. No afecta ningún dato real.</p>
      <p class="payment-meta" id="resetMessage" role="status"></p>
      <div class="form-actions"><button class="button button--light" type="button" data-close-modal>Cancelar</button><button class="button button--red" type="button" id="confirmReset">Sí, reiniciar</button></div>
    `
  });
}

function resetDemo() {
  // Se escribe el estado inicial encima del guardado: nada se borra antes de
  // comprobar que el reinicio se puede persistir.
  const fresh = createDefaultState();
  fresh.role = activeRole;
  try {
    persistState(fresh);
  } catch (error) {
    const message = document.querySelector('#resetMessage');
    if (message) message.textContent = error.message;
    return;
  }
  activeClassId = classData[0].id;
  activeRoute = 'inicio';
  activeChildId = null;
  closeModal();
  showToast('Demo reiniciada', 'Los datos volvieron a su estado inicial.');
  renderAndFocus();
}

function openWhatsAppPaymentModal(paymentId) {
  const payment = state.payments.find((p) => p.id === paymentId);
  if (!payment) return;
  const student = studentById(payment.studentId);
  const firstName = student?.name ? student.name.trim().split(/\s+/)[0] : 'Alumno';
  // Con abonos se recuerda solo el saldo.
  const amountStr = formatAmount(balanceOf(payment) || payment.amount);
  const message = generatePaymentReminderMessage({
    firstName,
    month: payment.month,
    amount: amountStr,
    partial: paidAmountOf(payment) > 0
  });
  const rawPhone = student?.phone || '';
  const normalized = normalizePhoneNumber(rawPhone);
  const waUrl = normalized ? buildWhatsAppUrl(normalized, message) : '';
  const hasValidPhone = Boolean(normalized);

  openModal({
    title: 'Recordatorio de pago',
    eyebrow: 'Mensualidad pendiente · WhatsApp',
    body: `
      <article class="surface-card">
        <div class="person-cell">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(payment.student))}</span>
          <div>
            <strong>${escapeHtml(payment.student)}</strong>
            <small>${escapeHtml(payment.studentId)}</small>
          </div>
        </div>
        <p class="payment-meta" style="margin-top:16px">
          <strong>Teléfono:</strong> ${escapeHtml(hasValidPhone ? rawPhone : 'Sin teléfono válido')}<br/>
          <strong>Pendiente:</strong> ${escapeHtml(payment.month)} · Q ${escapeHtml(amountStr)}
        </p>
      </article>
      <div class="whatsapp-preview-card">
        <p class="eyebrow">Vista previa del mensaje</p>
        <p class="whatsapp-preview-text">${escapeHtml(message)}</p>
      </div>
      <p class="modal-note">WhatsApp se abrirá con el mensaje listo para que lo revises y lo envíes. Los pagos y registros no cambian.</p>
      <div class="form-actions">
        <button class="button button--light" type="button" data-close-modal>Cancelar</button>
        <button class="button button--red" type="button" data-open-whatsapp="${escapeHtml(waUrl)}" ${hasValidPhone ? '' : 'disabled aria-disabled="true"'}>${hasValidPhone ? 'Abrir WhatsApp' : 'Sin teléfono válido'}</button>
      </div>
    `
  });
}

function openWhatsAppAttendanceModal(studentId) {
  const alerts = detectConsecutiveAbsences();
  const alert = alerts.find((a) => a.student.id === studentId);
  if (!alert) {
    showToast('Sin ausencias registradas', 'Este alumno no presenta dos ausencias consecutivas comprobables.');
    return;
  }

  const { student, guardian, isGuardian, targetPhone, isValidPhone, sessions } = alert;
  const firstName = student.name ? student.name.trim().split(/\s+/)[0] : 'Alumno';
  const tutorName = guardian?.name || 'Encargado';
  const studentName = student.name;

  const message = generateAbsenceFollowupMessage({
    isGuardian,
    tutorName,
    studentName,
    firstName
  });

  const waUrl = isValidPhone ? buildWhatsAppUrl(alert.normalizedPhone, message) : '';
  const [s1, s2] = sessions;

  openModal({
    title: 'Seguimiento de asistencia',
    eyebrow: 'Mensaje de asistencia · WhatsApp',
    body: `
      <article class="surface-card">
        <div class="person-cell">
          <span class="avatar" aria-hidden="true">${escapeHtml(initials(student.name))}</span>
          <div>
            <strong>${escapeHtml(student.name)}</strong>
            <small>${escapeHtml(student.id)}${isGuardian ? ` · Encargado: ${escapeHtml(guardian.name)}` : ' · Alumno adulto'}</small>
          </div>
        </div>
        <p class="payment-meta" style="margin-top:16px">
          ${isGuardian ? `<strong>Encargado:</strong> ${escapeHtml(guardian.name)}<br/>` : ''}
          <strong>Teléfono:</strong> ${escapeHtml(isValidPhone ? targetPhone : 'Sin teléfono válido')}<br/>
          <strong>Clases ausentes:</strong><br/>
          · ${escapeHtml(s1.name)} (${escapeHtml(s1.fullDateLabel || shortDate(s1.sessionDate))}, ${escapeHtml(s1.time)})<br/>
          · ${escapeHtml(s2.name)} (${escapeHtml(s2.fullDateLabel || shortDate(s2.sessionDate))}, ${escapeHtml(s2.time)})
        </p>
      </article>
      <div class="whatsapp-preview-card">
        <p class="eyebrow">Vista previa del mensaje</p>
        <p class="whatsapp-preview-text">${escapeHtml(message)}</p>
      </div>
      <p class="modal-note">WhatsApp se abrirá con el mensaje listo para que lo revises y lo envíes. Las asistencias y registros no cambian.</p>
      <div class="form-actions">
        <button class="button button--light" type="button" data-close-modal>Cancelar</button>
        <button class="button button--red" type="button" data-open-whatsapp="${escapeHtml(waUrl)}" ${isValidPhone ? '' : 'disabled aria-disabled="true"'}>${isValidPhone ? 'Abrir WhatsApp' : 'Sin teléfono válido'}</button>
      </div>
    `
  });
}

function handleModalClick(event) {
  if (event.target.closest('#confirmWebMcp')) return resolveWebMcp(true);
  if (event.target.closest('[data-open-feedback]')) return openFeedbackModal();
  if (event.target.closest('[data-clear-rating]')) return clearFeedbackRating();
  const clearReplyBtn = event.target.closest('[data-feedback-clear-reply]');
  if (clearReplyBtn) return handleFeedbackClearReply(clearReplyBtn);
  const randomizeMoodBtn = event.target.closest('[data-randomize-mood]');
  if (randomizeMoodBtn) {
    const pool = MUSIC_MOODS.filter((m) => m.id !== currentSelectedMoodId);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || MUSIC_MOODS[0];
    currentSelectedMoodId = chosen.id;
    const input = elements.modalLayer.querySelector('#selectedMoodIdInput');
    if (input) input.value = chosen.id;
    elements.modalLayer.querySelectorAll('[data-select-mood]').forEach((btn) => {
      const selected = btn.dataset.selectMood === chosen.id;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });
    return;
  }
  const selectMoodBtn = event.target.closest('[data-select-mood]');
  if (selectMoodBtn) {
    const moodId = selectMoodBtn.dataset.selectMood;
    currentSelectedMoodId = moodId;
    const input = elements.modalLayer.querySelector('#selectedMoodIdInput');
    if (input) input.value = moodId;
    elements.modalLayer.querySelectorAll('[data-select-mood]').forEach((btn) => {
      const selected = btn === selectMoodBtn;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });
    return;
  }
  const openMusicFromModal = event.target.closest('[data-open-music-modal]');
  if (openMusicFromModal) {
    return openMusicSuggestionModal(openMusicFromModal.dataset.openMusicModal || null);
  }
  const previewStudentBtn = event.target.closest('[data-preview-student]');
  if (previewStudentBtn) return startStudentPreview(previewStudentBtn.dataset.previewStudent);
  const resetPasswordBtn = event.target.closest('[data-reset-password]');
  if (resetPasswordBtn) return handleResetPassword(resetPasswordBtn);
  const studentClasses = event.target.closest('[data-student-classes]');
  if (studentClasses) return openStudentClassesModal(studentClasses.dataset.studentClasses);
  if (event.target.closest('[data-print-pass]')) {
    window.print();
    return;
  }
  const modalVal = event.target.closest('[data-modal-validate]');
  if (modalVal) return openValidatePassModal(modalVal.dataset.modalValidate || null);
  const modalColl = event.target.closest('[data-modal-open-collect]');
  if (modalColl) return openCollectPassPaymentModal(modalColl.dataset.modalOpenCollect);
  const modalCancel = event.target.closest('[data-cancel-pass]');
  if (modalCancel) return openCancelPassModal(modalCancel.dataset.cancelPass);
  const studentActionBtn = event.target.closest('[data-student-action]');
  if (studentActionBtn) {
    const action = studentActionBtn.dataset.studentAction;
    const studentId = studentActionBtn.dataset.studentId;
    if (action === 'suspend') return openSuspendStudentModal(studentId);
    if (action === 'reactivate' || action === 'restore') return openReactivateStudentModal(studentId);
    if (action === 'archive') return openArchiveStudentModal(studentId);
    if (action === 'delete') return handleDeleteStudentAction(studentId);
  }
  const studentDetailModalBtn = event.target.closest('[data-student-detail]');
  if (studentDetailModalBtn) return openStudentDetail(studentDetailModalBtn.dataset.studentDetail);

  const quickPass = event.target.closest('[data-open-validate-pass]');
  if (quickPass) return openValidatePassModal(quickPass.dataset.openValidatePass || null);
  const accessInvite = event.target.closest('[data-access-invite]');
  if (accessInvite) return openAccessInvite(accessInvite.dataset.accessInvite);
  const accessPrepare = event.target.closest('[data-access-prepare]');
  if (accessPrepare) return prepareAccessInvite(accessPrepare);
  const accessRemind = event.target.closest('[data-access-remind]');
  if (accessRemind) return openAccessInvite(accessRemind.dataset.accessRemind, { ready: true });
  const accessSent = event.target.closest('[data-access-sent]');
  if (accessSent) return void setTimeout(() => noteAccessInvite(accessSent.dataset.accessSent), 300);
  const openWa = event.target.closest('[data-open-whatsapp]');
  if (openWa) {
    const url = openWa.dataset.openWhatsapp;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    closeModal();
    showToast('WhatsApp abierto', 'Se preparó la conversación en WhatsApp.');
    return;
  }
  if (event.target.closest('[data-retry-validate]')) return openValidatePassModal(null);
  const quickAmountBtn = event.target.closest('[data-quick-amount]');
  if (quickAmountBtn) {
    const form = quickAmountBtn.closest('#paymentForm');
    if (form?.elements.amount) {
      form.elements.amount.value = quickAmountBtn.dataset.quickAmount;
      updatePaymentForm();
      form.elements.amount.focus();
    }
    return;
  }
  if (event.target.closest('[data-close-modal]')) return closeModal();
  if (event.target.closest('#simulateScan')) return simulateScan();
  if (event.target.closest('#confirmReset')) return resetDemo();
}

function handleModalSubmit(event) {
  if (event.target.id === 'paymentForm') handlePaymentSubmit(event);
  if (event.target.id === 'studentForm') handleStudentSubmit(event);
  if (event.target.id === 'staffForm') handleStaffSubmit(event);
  if (event.target.id === 'suspendStudentForm') handleSuspendStudentSubmit(event);
  if (event.target.id === 'reactivateStudentForm') handleReactivateStudentSubmit(event);
  if (event.target.id === 'archiveStudentForm') handleArchiveStudentSubmit(event);
  if (event.target.id === 'deleteStudentForm') handleDeleteStudentSubmit(event);
  if (event.target.id === 'enrollmentForm') handleEnrollmentSubmit(event);
  if (event.target.id === 'myClassesForm') handleMyClassesSubmit(event);
  if (event.target.id === 'myContactForm') handleMyContactSubmit(event);
  if (event.target.id === 'musicSuggestionForm') handleMusicSuggestionSubmit(event);
  if (event.target.id === 'createPassForm') handleCreatePassSubmit(event);
  if (event.target.id === 'validatePassSearchForm') handleValidatePassSearchSubmit(event);
  if (event.target.id === 'confirmPassAttendanceForm') handleConfirmPassAttendanceSubmit(event);
  if (event.target.id === 'authPendingAttendanceForm') handleAuthPendingAttendanceSubmit(event);
  if (event.target.id === 'collectPassPaymentForm') handleCollectPassPaymentSubmit(event);
  if (event.target.id === 'cancelPassForm') handleCancelPassSubmit(event);
  if (event.target.id === 'feedbackForm') handleFeedbackSubmit(event);
  if (event.target.id === 'feedbackReplyForm') handleFeedbackReplySubmit(event);
  if (event.target.id === 'surveyForm') handleSurveySubmit(event);
}

function handleModalInput(event) {
  if (event.target.closest('#surveyForm')) return handleSurveyInput(event.target);
  if (event.target.id === 'deleteConfirmInput') {
    const submitBtn = elements.modalLayer.querySelector('#deleteConfirmSubmitBtn');
    if (submitBtn) {
      submitBtn.disabled = event.target.value.trim() !== 'ELIMINAR';
    }
  }
  if (event.target.closest('#feedbackForm') && event.target.name === 'message') {
    const counter = elements.modalLayer.querySelector('#feedbackCharCount');
    if (counter) counter.textContent = `${event.target.value.length} / 1000`;
  }
}

// ---------------------------------------------------------------------------
// Mientras la demo solo admita liquidaciones completas, el importe de un
// registro no es libre: es la cuota correspondiente al mes solicitado (según
// membresía u obligación registrada). Si no hay información suficiente, no se
// inventan importes.
// ---------------------------------------------------------------------------
function requiredPaymentFor(studentId, period) {
  const existing = state.payments.find((item) => item.studentId === studentId && item.period === period);
  const student = studentById(studentId);
  const plan = planForStudent(studentId);

  // En modo Supabase, validar contra la membresía del mes solicitado
  if (isSupabaseConnected) {
    const mems = student?.memberships || [];
    const mem = mems.find((m) => (m.period === period) || (m.start_date && m.start_date.slice(0, 7) === period));
    if (!mem && existing?.membershipId && Number.isFinite(existing.amount) && existing.amount > 0) {
      return {
        existing,
        plan,
        source: 'membresia',
        amount: Number(existing.amount),
        period
      };
    }
    if (!mem) {
      // Sin mensualidad del mes: el pago la abre con el último plan no cancelado
      // (migración 015, igual que «Abrir cobros»). Sin plan se registra con monto libre.
      const openPlan = planByName(student?.activePlan === undefined ? student?.plan : student.activePlan);
      if (openPlan && Number.isFinite(openPlan.price) && openPlan.price > 0) {
        return { existing, plan: openPlan, source: 'abrir_mes', amount: openPlan.price, period };
      }
      return { existing, plan, source: student?.plan && !openPlan ? 'plan_desconocido' : 'sin_plan', amount: null, period };
    }
    if (!Number.isFinite(Number(mem.price))) {
      return {
        existing,
        plan,
        source: 'sin_cuota',
        amount: null,
        period
      };
    }
    return {
      existing,
      plan,
      source: 'membresia',
      amount: Number(mem.price),
      period
    };
  }

  // En modo demo / almacenamiento local:
  // Si existe una obligación registrada para ese mes en particular, esa es su cuota.
  if (existing && Number.isFinite(existing.amount) && !existing.withoutPlan) {
    return {
      existing,
      plan,
      source: 'deuda',
      amount: existing.amount,
      period
    };
  }

  // Si no hay deuda previa, se usa el plan vigente; sin plan queda en monto libre.
  return {
    existing: existing || null,
    plan,
    source: Number.isFinite(plan.price) ? 'plan' : (student?.plan ? 'plan_desconocido' : 'sin_plan'),
    amount: Number.isFinite(plan.price) ? plan.price : null,
    period
  };
}

// Comparacion en centavos: 450 y 450.00 son el mismo importe.
function sameAmount(a, b) {
  return toCents(a) === toCents(b);
}

function unpayableMonthMessage(required, student) {
  if (required.source === 'sin_cuota') {
    return student?.plan
      ? `Este alumno no tiene mensualidad registrada para ${monthLabel(parseDayKey(`${required.period}-01`))} y su plan no tiene cuota conocida. Revisa su plan en «Completar datos».`
      : 'Este alumno todavía no tiene su plan cargado, así que no hay mensualidad que registrar. Cárgalo en «Completar datos» y vuelve a intentarlo.';
  }
  return `El plan guardado de este alumno (${student?.plan || 'sin nombre'}) no figura en el catálogo, así que no hay cuota que registrar. Corrige el plan del alumno antes de registrar el pago.`;
}

// Valida un pago o abono de mensualidad sin guardarlo. El monto puede ser menor que el
// saldo del mes (abono), nunca mayor: lo que sobre va en otro mes o en otro concepto.
function preparePaymentRecord({ studentId, period, amount, method, reference = '' }) {
  TODAY = new Date();
  const student = studentById(studentId);
  if (!student) throw new Error('Alumno no encontrado.');
  if (!PERIOD_PATTERN.test(String(period))) throw new Error('Elige un período válido.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('El monto debe ser mayor que cero.');
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) throw new Error('El monto puede tener como máximo dos decimales.');
  if (!PAYMENT_METHODS.includes(method)) throw new Error('Método de pago no válido.');
  const required = requiredPaymentFor(student.id, period);
  const existing = required.existing;
  const isPlanless = required.source === 'sin_plan';
  if (!isPlanless && existing?.status === 'Pagado') throw new Error('Este mes ya está pagado. El registro existente no se reemplazó.');
  if (!isPlanless && required.amount === null) throw new Error(unpayableMonthMessage(required, student));
  if (!isPlanless) {
    const balance = roundMoney(required.amount - paidAmountOf(existing));
    const month = monthLabel(parseDayKey(`${period}-01`));
    if (balance <= 0) throw new Error(`La mensualidad de ${month} ya está cubierta.`);
    if (toCents(amount) > toCents(balance)) {
      throw new Error(`El saldo de ${month} es Q ${formatAmount(balance)}. Registra hasta ese monto: lo que sobre va en otro mes o en otro concepto.`);
    }
  }
  const abono = {
    id: nextPaymentId(),
    amount: roundMoney(amount),
    method,
    paidAt: dayKey(TODAY),
    date: shortDate(TODAY),
    reference: String(reference)
  };
  return { student, required, existing, abono };
}

// La mensualidad del mes con un abono más. Queda «Pagado» cuando lo abonado llega a la cuota.
function buildMonthRecord({ student, required, existing, abono }) {
  const previous = abonosOf(existing);
  const abonos = abono.key && previous.some((item) => item.key === abono.key) ? previous : [...previous, abono];
  const paidAmount = roundMoney(abonos.reduce((sum, item) => sum + item.amount, 0));
  const isPlanless = required.source === 'sin_plan';
  const quota = isPlanless ? paidAmount : required.amount;
  const complete = abonos.length > 0 && (isPlanless || toCents(paidAmount) >= toCents(quota));
  const period = required.period;
  const last = abonos[abonos.length - 1];
  return {
    ...(existing || {}),
    id: existing?.id || abono.id,
    withoutPlan: isPlanless,
    studentId: student.id,
    student: student.name,
    month: monthLabel(parseDayKey(`${period}-01`)),
    period,
    amount: quota,
    paidAmount,
    abonos,
    method: complete ? abonosMethodLabel(abonos) : 'Pendiente',
    date: complete ? last.date : (existing?.date || ''),
    paidAt: complete ? last.paidAt : null,
    dueDate: complete ? null : (existing?.dueDate || (required.source === 'abrir_mes' ? `${period}-${String(PAYMENT_DUE_DAY).padStart(2, '0')}` : null)),
    status: complete ? 'Pagado' : 'Pendiente',
    reference: complete ? last.reference : (existing?.reference || '')
  };
}

function commitPaymentRecord({ student, required, record }) {
  const exists = state.payments.some((item) => item.studentId === record.studentId && item.period === record.period);
  const nextPayments = exists
    ? state.payments.map((item) => (item.studentId === record.studentId && item.period === record.period ? record : item))
    : [record, ...state.payments];

  // La mensualidad del mes en memoria: se completa al cubrir la cuota y, si el pago
  // abrió el mes (migración 015), se agrega para que el siguiente abono la encuentre.
  const nextStudents = state.students.map((item) => {
    if (item.id !== student.id) return item;
    const mems = Array.isArray(item.memberships) ? item.memberships : [];
    const matches = (mem) => (mem.period === record.period) || (!mem.period && mem.start_date && mem.start_date.slice(0, 7) === record.period);
    let nextMems = mems.map((mem) => (matches(mem) && mem.status === 'past_due' && record.status === 'Pagado' ? { ...mem, status: 'active' } : mem));
    if (isSupabaseConnected && required?.source === 'abrir_mes' && !mems.some((mem) => matches(mem) && mem.status !== 'cancelled')) {
      nextMems = [{
        plan_name: required.plan.planName,
        price: required.amount,
        status: record.status === 'Pagado' ? 'active' : 'past_due',
        period: record.period,
        start_date: `${record.period}-01`,
        due_date: record.dueDate,
        created_at: new Date().toISOString()
      }, ...nextMems];
    }
    return { ...item, memberships: nextMems };
  });

  persistState({ ...state, students: nextStudents, payments: nextPayments });
  return record;
}

function registerPayment({ studentId, period, amount, method, reference = '' }) {
  const prepared = preparePaymentRecord({ studentId, period, amount, method, reference });
  const record = buildMonthRecord(prepared);
  return commitPaymentRecord({ ...prepared, record });
}

// Deja en memoria la mensualidad del mes con el precio de la promoción, para que la
// validación de liquidación completa compare contra Q250 y no contra el plan.
function applyPromoLocally(studentId, period, price) {
  state.students = state.students.map((item) => {
    if (item.id !== studentId || !Array.isArray(item.memberships)) return item;
    return { ...item, memberships: item.memberships.map((mem) => ((mem.period === period || mem.start_date?.slice(0, 7) === period) ? { ...mem, price } : mem)) };
  });
  const existing = state.payments.find((item) => item.studentId === studentId && item.period === period);
  if (existing) {
    state.payments = state.payments.map((item) => (item === existing ? { ...item, amount: price } : item));
  } else {
    const student = studentById(studentId);
    state.payments = [{ id: nextPaymentId(), studentId, student: student?.name || studentId, month: monthLabel(parseDayKey(`${period}-01`)), period, amount: price, method: 'Pendiente', date: '', paidAt: null, dueDate: null, status: 'Pendiente', reference: 'Promoción alumno nuevo' }, ...state.payments];
  }
}

async function handleExtraPaymentSubmit(form, data) {
  const message = document.querySelector('#paymentFormMessage');
  const submitButtons = form.querySelectorAll('button[type="submit"]');
  const primarySubmitBtn = form.querySelector('button[type="submit"]:not([data-keep-open])') || submitButtons[0];
  const concept = String(data.get('concept'));
  const extra = EXTRA_PAYMENT_CONCEPTS[concept];
  const student = studentById(data.get('studentId'));
  const period = String(data.get('period'));
  const method = String(data.get('method'));
  if (!extra || !student) {
    message.textContent = 'Revisa el alumno y el concepto.';
    return;
  }
  if (extraPaymentFor(student.id, concept, period)) {
    message.textContent = `${extra.label} de ${monthLabel(parseDayKey(`${period}-01`))} ya está registrada.`;
    return;
  }
  const record = {
    id: `${concept.slice(0, 3).toUpperCase()}-${student.id}-${period}`,
    studentId: student.id,
    student: student.name,
    concept,
    period,
    amount: extra.amount(),
    method,
    paidAt: dayKey(TODAY),
    date: shortDate(TODAY)
  };
  if (isSupabaseConnected) {
    submitButtons.forEach((btn) => { btn.disabled = true; });
    if (primarySubmitBtn) primarySubmitBtn.textContent = 'Guardando en la nube...';
    try {
      const result = await registerExtraPayment({
        studentCardId: student.id,
        concept,
        period,
        amount: record.amount,
        method,
        receiptNumber: record.id,
        notes: String(data.get('reference') || ''),
        idempotencyKey: record.id
      });
      if (result.recordedAt) {
        record.paidAt = guatemalaDateStr(result.recordedAt);
        record.date = formatShortDateLocal(result.recordedAt);
      }
      track('payment_registered', { source: 'registrar', concept, method, amount: record.amount });
    } catch (err) {
      submitButtons.forEach((btn) => { btn.disabled = false; });
      if (primarySubmitBtn) primarySubmitBtn.textContent = 'Guardar pago';
      message.textContent = `Error remoto: ${err.message}. Puedes corregir o reintentar sin duplicar.`;
      return;
    }
  }
  extraPayments = [record, ...extraPayments];
  closeModal();
  showToast('Pago guardado', `${record.student} · ${extra.label} · Q ${formatAmount(record.amount)} · ${record.method}`);
  renderAndFocus();
}

function formatShortDateLocal(value) {
  return shortDate(new Date(value));
}

async function handlePaymentSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const message = document.querySelector('#paymentFormMessage');
  const submitButtons = form.querySelectorAll('button[type="submit"]');
  const primarySubmitBtn = form.querySelector('button[type="submit"]:not([data-keep-open])') || submitButtons[0];
  const keepOpen = event.submitter?.dataset.keepOpen === '1';

  if ((data.get('concept') || 'mensualidad') !== 'mensualidad') return handleExtraPaymentSubmit(form, data);

  const usePromo = data.get('promo') === 'on' && !form.querySelector('[data-promo-field]')?.hidden;
  if (usePromo) {
    const promoStudentId = String(data.get('studentId'));
    const promoPeriod = String(data.get('period'));
    const promoPrice = SCHEDULE_FEES.newStudentFirstMonth;
    if (isSupabaseConnected) {
      try {
        submitButtons.forEach((btn) => { btn.disabled = true; });
        await applyNewStudentPromo(promoStudentId, promoPeriod, promoPrice);
      } catch (err) {
        submitButtons.forEach((btn) => { btn.disabled = false; });
        message.textContent = `No se pudo aplicar la promoción: ${err.message}`;
        return;
      }
    }
    applyPromoLocally(promoStudentId, promoPeriod, promoPrice);
  }

  let prepared;
  try {
    prepared = preparePaymentRecord({
      studentId: data.get('studentId'),
      period: data.get('period'),
      amount: Number(data.get('amount')),
      method: data.get('method'),
      reference: data.get('reference') || ''
    });
  } catch (error) {
    if (message) message.textContent = error.message;
    return;
  }

  const { student, abono } = prepared;

  let isDuplicatePayment = false;
  // Si está conectado a Supabase, la confirmación remota es obligatoria antes de guardar
  if (isSupabaseConnected) {
    // Un abono por intento: reintentar el mismo envío (misma clave) no lo duplica,
    // y un abono nuevo del mismo mes lleva su propia clave.
    const attempt = `${student.id}|${prepared.required.period}|${abono.amount}|${abono.method}|${abono.reference}`;
    if (form.dataset.attempt !== attempt) {
      form.dataset.attempt = attempt;
      form.dataset.attemptKey = `PAY-${student.id}-${prepared.required.period}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    }
    try {
      submitButtons.forEach((btn) => { btn.disabled = true; });
      if (primarySubmitBtn) primarySubmitBtn.textContent = 'Guardando en la nube...';
      if (message) message.textContent = '';
      const serverResult = await syncRemotePayment({
        studentCardId: student.id,
        amount: abono.amount,
        method: abono.method,
        period: prepared.required.period,
        // El número lo da la base (REC-…): el correlativo local se repetiría entre equipos.
        receiptNumber: null,
        notes: abono.reference,
        idempotencyKey: form.dataset.attemptKey
      });

      // El abono que se muestra es el que confirmó el servidor, con su fecha.
      const confirmedDate = serverResult.recordedAt ? new Date(serverResult.recordedAt) : TODAY;
      abono.id = serverResult.id;
      abono.amount = serverResult.amount;
      abono.method = serverResult.method;
      abono.reference = serverResult.reference ?? abono.reference;
      abono.paidAt = dayKey(confirmedDate);
      abono.date = shortDate(confirmedDate);
      abono.key = form.dataset.attemptKey;
      isDuplicatePayment = Boolean(serverResult.isDuplicate);

      if (serverResult.isDuplicate) {
        showToast('Pago ya confirmado', `Este pago de ${student.name} ya estaba guardado (${abono.date}). No se registró dos veces.`);
      }
    } catch (err) {
      submitButtons.forEach((btn) => { btn.disabled = false; });
      if (primarySubmitBtn) primarySubmitBtn.textContent = 'Guardar pago';
      if (message) {
        message.textContent = `${paymentErrorText(err)} Puedes corregir o reintentar sin duplicar.`;
      }
      return;
    }
  }

  const record = buildMonthRecord(prepared);
  try {
    commitPaymentRecord({ ...prepared, record });
  } catch (error) {
    // Ya quedó en la nube: se muestra aunque este navegador no lo pueda guardar.
    if (!isSupabaseConnected) {
      if (message) message.textContent = error.message;
      return;
    }
    console.warn('[In Motion] Pago confirmado en servidor pero falló persistencia/render:', error.message);
    state.payments = [record, ...state.payments.filter((item) => !(item.studentId === record.studentId && item.period === record.period))];
  }
  const balance = balanceOf(record);
  if (isSupabaseConnected && !isDuplicatePayment) {
    track('payment_registered', { source: 'registrar', concept: 'mensualidad', method: abono.method, amount: abono.amount, partial: balance > 0 });
  }
  const toastTitle = balance ? 'Abono guardado' : 'Pago guardado';
  const toastBody = balance
    ? `${student.name} · Q ${formatAmount(abono.amount)} · ${abono.method}. Saldo de ${record.month}: Q ${formatAmount(balance)}.`
    : `${student.name} · Q ${formatAmount(abono.amount)} · ${abono.method}. ${record.month} queda pagado.`;
  if (keepOpen) {
    if (primarySubmitBtn) primarySubmitBtn.textContent = 'Guardar pago';
    form.elements.amount.value = '';
    form.elements.reference.value = '';
    delete form.dataset.amountFor;
    delete form.dataset.attempt;
    delete form.dataset.attemptKey;
    const searchInput = form.querySelector('.student-search-input');
    if (searchInput) {
      searchInput.value = '';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    updatePaymentForm();
    showToast(toastTitle, toastBody);
    renderApp();
    (searchInput || form.elements.studentId)?.focus();
    if (isSupabaseConnected) refreshRemotePayments();
    return;
  }
  closeModal();
  showToast(toastTitle, toastBody);
  renderAndFocus();
  if (isSupabaseConnected) refreshRemotePayments();
}

// Los errores de la base que la app conoce, en claro. Si falta la migración 015, la base
// vieja rechaza cualquier monto distinto de la cuota exacta o un segundo pago del mes.
function paymentErrorText(err) {
  const text = String(err?.message || '');
  if (/Este alumno no tiene plan cargado/i.test(text)) {
    return 'Para registrar pagos sin plan en la nube falta correr la migración 019 (docs/migrations/019_pagos_sin_plan.sql) en Supabase.';
  }
  if (/no coincide con la cuota exacta|ya existe un pago registrado para este alumno en el período|No se encontró una cuota o membresía registrada/i.test(text)) {
    return 'La base todavía no acepta abonos ni montos distintos de la cuota: falta correr la migración 015 (docs/migrations/015_abonos_y_conciliacion.sql) en Supabase.';
  }
  return friendlyError(err, 'No se pudo guardar el pago.');
}

// Vuelve a leer los pagos de la base después de guardar: la cuota y el estado del mes
// que manda la base reemplazan el cálculo local.
async function refreshRemotePayments() {
  try {
    const remotePayments = await fetchRemotePayments(state.students);
    if (!Array.isArray(remotePayments)) return;
    state.payments = remotePayments;
    persistOrWarn(state);
    if (activeRole === 'admin' && ['pagos', 'conciliar'].includes(activeRoute) && elements.modalLayer.classList.contains('is-hidden')) renderApp();
  } catch (err) {
    console.warn('[In Motion] No se pudieron recargar los pagos:', err.message);
  }
}

async function handleStudentSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const message = document.querySelector('#studentFormMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const name = String(data.get('name') || '').trim().replace(/\s+/g, ' ');
  if (name.length < 3) {
    if (message) message.textContent = 'Escribe el nombre completo del alumno.';
    return;
  }
  const rawPlan = String(data.get('plan') || '').trim();
  const selectedPlanName = PLAN_NAMES.includes(rawPlan) ? rawPlan : null;
  const selectedPlan = selectedPlanName ? planByName(selectedPlanName) : null;

  const student = {
    id: nextStudentId(),
    name: name.slice(0, 80),
    initials: initials(name),
    plan: selectedPlanName,
    phone: String(data.get('phone') || '').trim().slice(0, 24) || 'Sin registrar',
    status: 'active',
    suspensionReason: '',
    suspendedAt: null,
    suspendedUntil: null,
    archivedAt: null,
    level: 'Sin nivel',
    classIds: [],
    notes: String(data.get('notes') || '').trim().slice(0, 280),
    memberships: []
  };

  let remoteRow = null;
  let remoteConfirmed = false;

  if (isSupabaseConnected) {
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Guardando en la nube...';
      }
      remoteRow = await createRemoteStudent({
        id: student.id,
        name: student.name,
        phone: student.phone,
        plan: student.plan,
        planPrice: selectedPlan?.price || null,
        level: student.level,
        notes: student.notes
      });
      remoteConfirmed = true;
      track('student_created', { plan: student.plan || 'sin_plan', level: student.level });
    } catch (err) {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Crear alumno';
      }
      if (message) message.textContent = `Error al guardar en Supabase: ${err.message}`;
      return;
    }
  }

  const currentPeriod = monthKey(TODAY);

  // Si se confirmó en Supabase, incorporar identificadores remotos y membresía
  if (isSupabaseConnected && remoteRow) {
    student.profileId = remoteRow.profile_id;
    student.cardId = remoteRow.card_id;
    student.id = remoteRow.card_number || student.id;

    if (remoteRow.membership_id) {
      const newMembership = {
        id: remoteRow.membership_id,
        student_id: remoteRow.profile_id,
        plan_name: student.plan,
        price: selectedPlan?.price || 0,
        status: 'past_due',
        period: currentPeriod,
        start_date: dayKey(TODAY),
        end_date: dayKey(addDays(TODAY, 30))
      };
      student.memberships = [newMembership];

      // Incorporar la obligación de pago pendiente en state.payments para este período
      const pendingPayment = {
        id: `MEM-${remoteRow.membership_id.slice(0, 8)}`,
        membershipId: remoteRow.membership_id,
        studentId: student.id,
        studentUuid: remoteRow.profile_id,
        student: student.name,
        month: monthLabel(parseDayKey(`${currentPeriod}-01`)),
        period: currentPeriod,
        amount: Number(selectedPlan?.price) || 0,
        method: 'Pendiente',
        reference: `Membresía: ${student.plan}`,
        date: 'Sin fecha de vencimiento',
        paidAt: null,
        dueDate: null,
        status: 'Pendiente'
      };
      state.payments = [pendingPayment, ...state.payments.filter((p) => !(p.studentId === student.id && p.period === currentPeriod))];
    }
  } else if (!isSupabaseConnected) {
    // Modo demo: si tiene plan con precio, crear obligación pendiente en state.payments
    if (selectedPlan && Number.isFinite(selectedPlan.price) && selectedPlan.price > 0) {
      const pendingPayment = {
        id: `P-${currentPeriod}-${student.id}`,
        studentId: student.id,
        student: student.name,
        month: monthLabel(parseDayKey(`${currentPeriod}-01`)),
        period: currentPeriod,
        amount: selectedPlan.price,
        method: 'Pendiente',
        reference: `Plan: ${student.plan}`,
        date: 'Sin fecha de vencimiento',
        paidAt: null,
        dueDate: null,
        status: 'Pendiente'
      };
      state.payments = [pendingPayment, ...state.payments.filter((p) => !(p.studentId === student.id && p.period === currentPeriod))];
    }
  }

  // Incorporar alumno al estado en memoria
  state.students = [student, ...state.students.filter((s) => s.id !== student.id)];

  // Persistir en almacenamiento local y actualizar interfaz
  try {
    persistState(state);
  } catch (storageError) {
    console.warn('[In Motion] Fallo de localStorage al persistir nuevo alumno:', storageError.message);
    if (remoteConfirmed) {
      closeModal();
      showToast('Alumno creado en la nube', `${student.name} (${student.id}) fue creado en Supabase. Advertencia: no se pudo guardar en este navegador (${storageError.message}). Puedes registrar su pago o consultar su ficha.`);
      renderAndFocus();
      return;
    } else {
      if (message) message.textContent = storageError.message;
      return;
    }
  }

  try {
    closeModal();
    showToast('Alumno creado', `${student.name} · ${isSupabaseConnected ? 'guardado en la nube' : 'registro local'}`);
    renderAndFocus();
  } catch (renderError) {
    console.error('[In Motion] Error al actualizar la interfaz tras alta de alumno:', renderError);
    if (remoteConfirmed) {
      showToast('Alumno creado en la nube', `${student.name} (${student.id}) ya fue creado en Supabase. Falla de interfaz: ${renderError.message}. Puedes consultar la ficha del alumno.`);
    }
  }
}

function registerWebMcpTools() {
  const context = document.modelContext;
  if (!context?.registerTool) return;
  const lifecycle = new AbortController();
  const register = (tool) => {
    try {
      void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => {});
    } catch {
      // WebMCP es opcional; la interfaz visible sigue disponible.
    }
  };

  register({
    name: 'read_demo_schedule',
    title: 'Consultar horario demo',
    description: 'Devuelve las clases visibles en el horario de demostración de In Motion.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, untrustedContentHint: false },
    execute() {
      TODAY = new Date();
      return { classes: scheduledClasses().map(({ id, day, dateLabel, time, name, teacher, room }) => ({ id, day, date: dateLabel, time, name, teacher, room })) };
    }
  });

  register({
    name: 'register_demo_attendance',
    title: 'Registrar asistencia demo',
    description: 'Marca a un alumno existente como presente en una clase del prototipo y actualiza la interfaz visible.',
    inputSchema: {
      type: 'object',
      properties: { classId: { type: 'string' }, studentId: { type: 'string' } },
      required: ['classId', 'studentId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, untrustedContentHint: false },
    async execute(input) {
      if (isSupabaseConnected) {
        throw new Error('Esta herramienta demo está bloqueada en modo conectado con Supabase. Usa la interfaz de asistencia conectada.');
      }
      const classItem = classData.find((item) => item.id === input?.classId);
      const student = state.students.find((item) => item.id === input?.studentId);
      if (!classItem) throw new Error('Clase demo no encontrada.');
      if (!student) throw new Error('Alumno demo no encontrado.');
      const mcpLifecycle = studentLifecycleStatus(student);
      if (mcpLifecycle === 'suspended') {
        throw new Error(`El alumno ${student.name} está suspendido. No se puede registrar su asistencia.`);
      }
      if (mcpLifecycle === 'archived') {
        throw new Error(`El alumno ${student.name} está archivado. No se puede registrar su asistencia.`);
      }
      const approved = await confirmWebMcpWrite({
        title: 'Confirmar asistencia',
        lines: [`Alumno · ${student.name} (${student.id})`, `Clase · ${classItem.name} · ${classItem.time}`, `Fecha · ${longDate(new Date())}`],
        confirmLabel: 'Sí, registrar asistencia'
      });
      if (!approved) throw new Error('La confirmación se canceló en pantalla. No se registró ninguna asistencia.');
      if (isSupabaseConnected) {
        throw new Error('Esta herramienta demo está bloqueada en modo conectado con Supabase. No se modificó el estado.');
      }
      recordAttendance(classItem.id, [student.id], dayKey(new Date()));
      if (!elements.app.classList.contains('is-hidden')) renderAndFocus();
      return { classId: classItem.id, studentId: student.id, status: 'present' };
    }
  });

  register({
    name: 'register_demo_payment',
    title: 'Registrar pago demo',
    description: 'Registra localmente un pago ya realizado fuera de la plataforma; no cobra ni procesa tarjetas. El monto puede ser la mensualidad completa o un abono menor al saldo del mes; nunca más que el saldo.',
    inputSchema: {
      type: 'object',
      properties: {
        studentId: { type: 'string' },
        amount: { type: 'number', exclusiveMinimum: 0 },
        method: { type: 'string', enum: PAYMENT_METHODS }
      },
      required: ['studentId', 'amount', 'method'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, untrustedContentHint: false },
    async execute(input) {
      if (isSupabaseConnected) {
        throw new Error('Esta herramienta demo está bloqueada en modo conectado con Supabase. Los pagos deben confirmarse remotamente en la nube.');
      }
      const student = state.students.find((item) => item.id === input?.studentId);
      if (!student) throw new Error('Alumno demo no encontrado.');
      const period = monthKey(new Date());
      // Valida antes de pedir confirmación (no guarda nada).
      const preview = preparePaymentRecord({ studentId: student.id, period, amount: Number(input?.amount), method: input?.method });
      const balance = roundMoney(preview.required.amount - paidAmountOf(preview.existing));
      const approved = await confirmWebMcpWrite({
        title: 'Confirmar pago',
        lines: [
          `Alumno · ${student.name} (${student.id})`,
          `Monto · Q ${formatAmount(input?.amount)} (${sameAmount(input?.amount, balance) ? 'cubre el saldo del mes' : `abono; quedan Q ${formatAmount(roundMoney(balance - Number(input?.amount)))}`})`,
          `Cuota del mes · Q ${formatAmount(preview.required.amount)}`,
          `Método · ${input?.method}`,
          `Mes aplicado · ${monthLabel(new Date())}`
        ],
        confirmLabel: 'Sí, registrar pago'
      });
      if (!approved) throw new Error('La confirmación se canceló en pantalla. No se registró ningún pago.');
      if (isSupabaseConnected) {
        throw new Error('Esta herramienta demo está bloqueada en modo conectado con Supabase. No se modificó el estado.');
      }
      const record = registerPayment({ studentId: input?.studentId, amount: Number(input?.amount), method: input?.method, period });
      if (!elements.app.classList.contains('is-hidden')) renderAndFocus();
      return { paymentId: record.id, studentId: record.studentId, amount: Number(input?.amount), balance: balanceOf(record), status: 'recorded' };
    }
  });
}

async function handleAttendanceSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const classId = form.dataset.classId;
  const sessionDate = form.dataset.sessionDate;
  const studentIds = [...form.querySelectorAll('input[name="attendance"]:checked')].map((input) => input.value);
  const scope = [...form.querySelectorAll('input[name="attendance"]')].map((input) => input.value);
  const submitBtn = form.querySelector('button[type="submit"]');

  if (isSupabaseConnected) {
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Guardando en la nube...';
      }
      await syncSessionAttendances({
        classId,
        sessionDate,
        presentStudentCards: studentIds,
        scopeStudentCards: scope,
        method: 'manual_list'
      });
      const daysAgo = Math.max(0, Math.round((parseDayKey(dayKey(TODAY)) - parseDayKey(sessionDate)) / 86400000));
      track('attendance_saved', { class_id: classId, present: studentIds.length, total: scope.length, days_ago: daysAgo });
    } catch (error) {
      showToast('No se guardó la lista', friendlyError(error));
      return;
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Guardar lista';
      }
    }
  }

  try {
    recordAttendance(classId, studentIds, sessionDate, { replaceDay: true, scope });
  } catch (error) {
    showToast('No se guardó la asistencia', error.message);
    return;
  }
  takenSessions.add(`${classId}|${sessionDate}`);
  activeSessionKey = sessionDate;
  showToast('Lista guardada', `${studentIds.length} de ${scope.length} presente${scope.length === 1 ? '' : 's'}.`);
  renderAndFocus();
}

function openClassAttendance(classId, sessionDate = null) {
  if (findClass(classId)) {
    activeClassId = classId;
    listClassId = classId;
  }
  activeSessionKey = sessionDate;
  // Administración pasa lista sin cambiar de portal (antes la mandaba al de maestro).
  const route = activeRole === 'admin' ? 'lista' : 'asistencia';
  if (activeRole !== 'admin') activeRole = 'teacher';
  activeRoute = route;
  history.pushState(null, '', `#/${route}`);
  renderAndFocus();
}

function applyClassFilter(button) {
  elements.content.querySelectorAll('.filter-row [data-class-filter]').forEach((chip) => {
    const active = chip.dataset.classFilter === button.dataset.classFilter;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
  const filter = button.dataset.classFilter;
  const classes = scheduledClasses();
  const filtered = filter === 'today' ? classes.filter((item) => item.day === 'Hoy')
    : filter === 'initial' ? classes.filter((item) => item.level.toLowerCase().includes('inicial'))
    : filter === 'intermediate' ? classes.filter((item) => item.level.toLowerCase().includes('intermedio'))
    : filter === 'advanced' ? classes.filter((item) => item.level.toLowerCase().includes('avanzado'))
    : classes;
  elements.content.querySelector('#studentSchedule').innerHTML = scheduleList(filtered);
}

// Se redibuja solo el carne para no perder la posicion de scroll al cambiar de hijo.
function applyChildSelect(button) {
  activeChildId = button.dataset.childSelect;
  elements.content.querySelectorAll('[data-child-select]').forEach((chip) => {
    const active = chip === button;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
  const panel = elements.content.querySelector('#guardianCarnet');
  if (panel) panel.innerHTML = guardianCarnetMarkup();
}

function applyPaymentFilter(button) {
  elements.content.querySelectorAll('[data-payment-filter]').forEach((chip) => {
    const active = chip === button;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
  const filter = button.dataset.paymentFilter;
  const filtered = filter === 'all' ? state.payments : state.payments.filter((item) => paymentStatus(item) === filter);
  elements.content.querySelector('#paymentTableBody').innerHTML = adminPaymentRows(filtered, filter === 'all'
    ? { title: 'Sin pagos registrados', detail: 'Registra el primer cobro con “+ Registrar pago”.' }
    : { title: 'Sin pagos con este estado', detail: 'Prueba con otro filtro o mira todos los registros.' });
}

function applyStudentFilter(button) {
  studentStatusFilter = button.dataset.studentFilter;
  studentRowsShown = STUDENT_ROWS_STEP;
  elements.content.querySelectorAll('[data-student-filter]').forEach((chip) => {
    const active = chip === button;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  });
  updateStudentTableView();
}

function updateStudentTableView() {
  const searchInput = elements.content.querySelector('#studentSearch');
  const query = searchInput ? searchInput.value : studentSearchQuery;
  studentSearchQuery = query;
  const filtered = filteredAdminStudents(state.students, studentStatusFilter, query);
  const totalInFilter = state.students.filter((s) => {
    const st = studentLifecycleStatus(s);
    if (studentStatusFilter === 'active') return st === 'active';
    if (studentStatusFilter === 'suspended') return st === 'suspended';
    if (studentStatusFilter === 'archived') return st === 'archived';
    return true;
  }).length;

  const tableBody = elements.content.querySelector('#studentTableBody');
  if (tableBody) tableBody.innerHTML = studentRows(filtered);

  const status = elements.content.querySelector('#studentSearchStatus');
  if (status) {
    status.textContent = query.trim()
      ? `${filtered.length} de ${totalInFilter} alumnos.`
      : `${filtered.length} alumno${filtered.length === 1 ? '' : 's'}.`;
  }
}

// Un solo manejador delegado para toda la página: el contenido se redibuja en cada
// render y enganchar listeners elemento por elemento los iba duplicando.
function handleContentClick(event) {
  TODAY = new Date();
  const find = (selector) => event.target.closest(selector);

  if (find('[data-end-preview]')) return endStudentPreview();
  const previewBtn = find('[data-preview-student]');
  if (previewBtn) return startStudentPreview(previewBtn.dataset.previewStudent);
  if (studentPreviewId && find('[data-open-my-data], [data-open-scan], [data-student-payment], [data-register-for], [data-open-payment], [data-open-music-modal], [data-toggle-music-status], [data-toggle-music-like], [data-open-feedback], [data-open-my-feedback]')) {
    return showToast('Vista de alumno', 'Aquí el alumno podría usar este botón. En la vista previa no se abre para no tocar datos reales.');
  }

  if (find('[data-open-my-classes]')) return openMyClassesModal();
  if (find('[data-open-my-data]')) return openProfile();
  if (find('[data-open-survey]')) return openSurveyModal();
  if (find('[data-survey-later]')) return postponeSurvey();
  const promptLaterBtn = find('[data-prompt-later]');
  if (promptLaterBtn) return postponePrompt(promptLaterBtn.dataset.promptLater);
  if (find('[data-open-feedback]')) return openFeedbackModal();
  if (find('[data-open-my-feedback]')) return openMyFeedbackModal();
  const feedbackStatusBtn = find('[data-feedback-status]');
  if (feedbackStatusBtn) {
    feedbackFilter.status = feedbackStatusBtn.dataset.feedbackStatus || null;
    feedbackLimit = 50;
    feedbackInboxAt = 0;
    return loadFeedbackInbox();
  }
  const feedbackSetBtn = find('[data-feedback-set]');
  if (feedbackSetBtn) return handleFeedbackStatusChange(feedbackSetBtn);
  const feedbackReplyBtn = find('[data-feedback-reply]');
  if (feedbackReplyBtn) return openFeedbackReplyModal(feedbackReplyBtn.dataset.feedbackId);
  if (find('[data-feedback-more]')) {
    feedbackLimit += 50;
    feedbackInboxAt = 0;
    return loadFeedbackInbox();
  }

  const scheduleClassBtn = find('[data-toggle-schedule-class]');
  if (scheduleClassBtn) {
    const classId = scheduleClassBtn.dataset.toggleScheduleClass;
    if (selectedScheduleClassIds.has(classId)) {
      selectedScheduleClassIds.delete(classId);
    } else {
      selectedScheduleClassIds.add(classId);
    }
    updateScheduleViews();
    return;
  }

  const scheduleAction = find('[data-schedule-action]');
  if (scheduleAction) {
    const action = scheduleAction.dataset.scheduleAction;
    if (action === 'select-all') {
      SCHEDULE_CLASSES.forEach((c) => selectedScheduleClassIds.add(c.id));
    } else if (action === 'clear-selection') {
      selectedScheduleClassIds.clear();
    }
    updateScheduleViews();
    return;
  }

  const attendanceAction = find('[data-attendance-action]');
  if (attendanceAction) {
    const form = elements.content.querySelector('#attendanceForm');
    if (form) {
      const shouldCheck = attendanceAction.dataset.attendanceAction === 'check-all';
      form.querySelectorAll('input[name="attendance"]:not(:disabled)').forEach((input) => {
        input.checked = shouldCheck;
        const label = input.closest('.student-check')?.querySelector('span:last-child');
        if (label) label.textContent = shouldCheck ? 'Presente' : 'Sin registro';
      });
      updateRosterCount();
    }
    return;
  }

  const adminExport = find('[data-admin-export]');
  if (adminExport) return exportTableToCsv(adminExport.dataset.adminExport);

  const ddTab = find('[data-dd-tab]');
  if (ddTab) {
    academyDataTab = ddTab.dataset.ddTab;
    return renderApp();
  }
  const ddFilter = find('[data-dd-filter]');
  if (find('[data-dd-more]')) {
    academyDataShown += ACADEMY_DATA_STEP;
    return refreshAcademyDataView();
  }
  if (ddFilter) {
    academyDataShown = ACADEMY_DATA_STEP;
    academyDataFilter = ddFilter.dataset.ddFilter;
    elements.content.querySelectorAll('[data-dd-filter]').forEach((chip) => {
      chip.classList.toggle('is-active', chip === ddFilter);
      chip.setAttribute('aria-pressed', String(chip === ddFilter));
    });
    return refreshAcademyDataView();
  }
  const ddSave = find('[data-dd-save]');
  if (ddSave) return saveAcademyDataRow(ddSave.dataset.ddSave);
  if (find('[data-dd-save-all]')) return saveAllAcademyData();
  if (find('[data-dd-suggest-plans]')) return applyAcademyDataSuggestedPlans();
  const ddApplyPlan = find('[data-dd-apply-plan]');
  if (ddApplyPlan) {
    const student = studentById(ddApplyPlan.dataset.ddApplyPlan);
    if (student) {
      const draft = { ...academyDataDraft(student), planId: ddApplyPlan.dataset.planId };
      academyDataDrafts.set(student.id, draft);
      academyDataSaved.delete(student.id);
      refreshAcademyDataRow(student.id);
    }
    return;
  }
  const payTab = find('[data-pay-tab]');
  if (payTab) {
    paymentsTab = payTab.dataset.payTab;
    return renderApp();
  }
  const qpFilter = find('[data-qp-filter]');
  if (qpFilter) {
    quickPayFilter = qpFilter.dataset.qpFilter;
    elements.content.querySelectorAll('[data-qp-filter]').forEach((chip) => {
      chip.classList.toggle('is-active', chip === qpFilter);
      chip.setAttribute('aria-pressed', String(chip === qpFilter));
    });
    return refreshQuickPayView();
  }
  const qpFill = find('[data-qp-fill]');
  if (qpFill) {
    const period = activeQuickPayPeriod();
    const student = studentById(qpFill.dataset.qpFill);
    if (student) {
      const key = quickPayKey(student.id, period);
      const draft = { ...quickPayDraft(student, period), amount: qpFill.dataset.qpAmount };
      quickPayDrafts.set(key, draft);
      quickPaySaved.delete(key);
      refreshQuickPayRow(student.id);
    }
    return;
  }
  const qpSave = find('[data-qp-save]');
  if (qpSave) return saveQuickPayRow(qpSave.dataset.qpSave);
  if (find('[data-qp-save-all]')) return saveAllQuickPays();
  if (find('[data-reconcile-register]')) return registerReconcileItems();
  if (find('[data-reconcile-reset]')) {
    reconcile = null;
    return renderAndFocus();
  }
  if (find('[data-open-staff]')) return openStaffModal();

  const planDetail = find('[data-plan-detail]');
  if (planDetail) return openPlanDetail(planDetail.dataset.planDetail);
  const go = find('[data-go]');
  if (go) return routeTo(go.dataset.go);
  const accessInvite = find('[data-access-invite]');
  if (accessInvite) return openAccessInvite(accessInvite.dataset.accessInvite);
  const accessChip = find('[data-access-filter]');
  if (accessChip) {
    accessFilter = accessChip.dataset.accessFilter;
    accessOpenLevel = null;
    return renderApp({ keepScroll: true });
  }
  const accessLevel = find('.access-group > summary');
  if (accessLevel) accessOpenLevel = accessLevel.parentElement.open ? null : accessLevel.parentElement.dataset.accessLevel;
  if (find('[data-open-scan]')) return openScanModal();
  if (find('[data-open-payment]')) return openPaymentModal();
  if (find('[data-open-student]')) return openNewStudentModal();
  if (find('[data-student-payment]')) return openStudentPayment();

  const analyticsNoticeBtn = find('[data-analytics-notice]');
  if (analyticsNoticeBtn) {
    return handleAnalyticsNoticeAction(analyticsNoticeBtn.dataset.analyticsNotice, analyticsNoticeBtn);
  }

  const toggleMusicStatusBtn = find('[data-toggle-music-status]');
  if (toggleMusicStatusBtn) {
    const id = toggleMusicStatusBtn.dataset.toggleMusicStatus;
    const item = (state.musicSuggestions || []).find((s) => s.id === id);
    if (item) {
      const nextStatus = item.status === 'accepted' ? 'pending' : 'accepted';
      if (isSupabaseConnected) {
        reviewSongRequest(id, nextStatus, item.liked)
          .then(() => { item.status = nextStatus; track('song_reviewed', { status: nextStatus, liked: Boolean(item.liked) }); renderAndFocus(); })
          .catch((err) => showToast('No se guardó', friendlyError(err)));
        return;
      }
      item.status = nextStatus;
      persistOrWarn({ ...state });
      renderAndFocus();
      showToast(
        nextStatus === 'accepted' ? '¡Agregada a la playlist! 🎧' : 'Sugerencia pendiente',
        `"${item.song || item.artist || 'Canción'}" ${nextStatus === 'accepted' ? 'quedó lista para la clase' : 'volvió a pendientes'}.`
      );
    }
    return;
  }

  const toggleMusicLikeBtn = find('[data-toggle-music-like]');
  if (toggleMusicLikeBtn) {
    const id = toggleMusicLikeBtn.dataset.toggleMusicLike;
    const item = (state.musicSuggestions || []).find((s) => s.id === id);
    if (item) {
      if (isSupabaseConnected) {
        reviewSongRequest(id, item.status, !item.liked)
          .then(() => { item.liked = !item.liked; track('song_reviewed', { status: item.status, liked: Boolean(item.liked) }); renderAndFocus(); })
          .catch((err) => showToast('No se guardó', friendlyError(err)));
        return;
      }
      item.liked = !item.liked;
      persistOrWarn({ ...state });
      renderAndFocus();
      showToast(
        item.liked ? '¡Te gustó esta canción! ❤️' : 'Reacción retirada',
        `Reacción actualizada para "${item.song || item.artist || 'Canción'}".`
      );
    }
    return;
  }

  const openMusicModalBtn = find('[data-open-music-modal]');
  if (openMusicModalBtn) {
    return openMusicSuggestionModal(openMusicModalBtn.dataset.openMusicModal || null);
  }

  const teacherMusicFilterBtn = find('[data-teacher-music-filter]');
  if (teacherMusicFilterBtn) {
    musicTeacherFilter = teacherMusicFilterBtn.dataset.teacherMusicFilter;
    renderAndFocus();
    return;
  }

  const calNav = find('[data-calendar-nav]');
  if (calNav) {
    const delta = Number(calNav.dataset.calendarNav) || 0;
    studentCalendarDate = addDays(studentCalendarDate, delta);
    updateStudentCalendarUI();
    return;
  }

  if (find('[data-calendar-today]')) {
    studentCalendarDate = startOfDay(TODAY);
    updateStudentCalendarUI();
    return;
  }

  const calSelect = find('[data-calendar-select]');
  if (calSelect) {
    studentCalendarDate = parseDayKey(calSelect.dataset.calendarSelect);
    updateStudentCalendarUI();
    return;
  }

  const calFilter = find('[data-calendar-filter]');
  if (calFilter) {
    studentCalendarFilter = calFilter.dataset.calendarFilter;
    updateStudentCalendarUI();
    return;
  }

  const calJump = find('[data-calendar-jump]');
  if (calJump) {
    studentCalendarDate = parseDayKey(calJump.dataset.calendarJump);
    return routeTo('clases');
  }

  const attendance = find('[data-take-attendance]');
  if (attendance) {
    if (!CLASS_LIST_ENABLED) return showToast('Asistencia · Próximamente', 'Muy pronto podrás registrar la asistencia desde la app.');
    return openClassAttendance(attendance.dataset.takeAttendance, attendance.dataset.sessionDate || null);
  }
  const attendanceSession = find('[data-attendance-session]');
  if (attendanceSession) {
    activeSessionKey = attendanceSession.dataset.attendanceSession;
    return renderAndFocus();
  }
  const detail = find('[data-class-detail]');
  if (detail) return openClassDetail(detail.dataset.classDetail, detail.dataset.contextDate || null);
  const register = find('[data-register-for]');
  if (register) return openPaymentModal(register.dataset.registerFor, register.dataset.paymentPeriod);
  const openMonth = find('[data-open-month]');
  if (openMonth) return handleOpenMonth(openMonth);
  const waPayment = find('[data-whatsapp-payment]');
  if (waPayment) return openWhatsAppPaymentModal(waPayment.dataset.whatsappPayment);
  const waAttendance = find('[data-whatsapp-attendance]');
  if (waAttendance) return openWhatsAppAttendanceModal(waAttendance.dataset.whatsappAttendance);
  const receipt = find('[data-receipt]');
  if (receipt) return openReceipt(receipt.dataset.receipt);
  const studentDetail = find('[data-student-detail]');
  if (studentDetail) return openStudentDetail(studentDetail.dataset.studentDetail);
  const classRoster = find('[data-class-roster]');
  if (classRoster) return openClassRosterModal(classRoster.dataset.classRoster);

  const childCarnet = find('[data-child-carnet]');
  if (childCarnet) {
    activeChildId = childCarnet.dataset.childCarnet;
    return routeTo('carnet');
  }
  const childSelect = find('[data-child-select]');
  if (childSelect) return applyChildSelect(childSelect);
  const childPayment = find('[data-child-payment]');
  if (childPayment) return openChildPayment(childPayment.dataset.childPayment);
  if (find('[data-open-consent]')) return openConsentModal();

  const classFilter = find('[data-class-filter]');
  if (classFilter) return applyClassFilter(classFilter);
  const paymentFilter = find('[data-payment-filter]');
  if (paymentFilter) return applyPaymentFilter(paymentFilter);
  if (find('[data-more-students]')) {
    studentRowsShown += STUDENT_ROWS_STEP;
    return updateStudentTableView();
  }
  const studentFilter = find('[data-student-filter]');
  if (studentFilter) return applyStudentFilter(studentFilter);

  if (!PASSES_ENABLED && find('[data-open-create-pass], [data-open-validate-pass]')) {
    return showToast('Pases · Próximamente', 'Muy pronto podrás emitir y validar pases desde la app.');
  }
  if (find('[data-open-create-pass]')) return openCreatePassModal();
  const openVal = find('[data-open-validate-pass]');
  if (openVal) return openValidatePassModal(openVal.dataset.openValidatePass || null);
  const viewPass = find('[data-view-pass]');
  if (viewPass) return openPassModal(viewPass.dataset.viewPass);
  const collectPass = find('[data-collect-pass]');
  if (collectPass) return openCollectPassPaymentModal(collectPass.dataset.collectPass);
  const cancelPass = find('[data-cancel-pass]');
  if (cancelPass) return openCancelPassModal(cancelPass.dataset.cancelPass);

  const passDateBtn = find('[data-pass-date]');
  if (passDateBtn) {
    passFilterDate = passDateBtn.dataset.passDate;
    const customInput = elements.content.querySelector('#passDateInput');
    if (passFilterDate === 'today' && customInput) customInput.value = dayKey(TODAY);
    if (passFilterDate === 'all' && customInput) customInput.value = '';
    updatePassViews();
    return;
  }
  const passTypeBtn = find('[data-pass-type]');
  if (passTypeBtn) {
    passFilterType = passTypeBtn.dataset.passType;
    updatePassViews();
    return;
  }
  const passPayBtn = find('[data-pass-pay]');
  if (passPayBtn) {
    passFilterPayment = passPayBtn.dataset.passPay;
    updatePassViews();
    return;
  }
  const passStatusBtn = find('[data-pass-status]');
  if (passStatusBtn) {
    passFilterStatus = passStatusBtn.dataset.passStatus;
    updatePassViews();
    return;
  }
}

function handleContentInput(event) {
  if (event.target.matches('[data-roster-search]')) {
    const q = event.target.value.trim().toLowerCase();
    elements.content.querySelectorAll('.student-check[data-roster-name]').forEach((row) => {
      row.hidden = Boolean(q) && !row.dataset.rosterName.includes(q);
    });
    return;
  }
  if (event.target.id === 'passSearchInput') {
    passSearchQuery = event.target.value;
    updatePassViews();
    return;
  }
  if (event.target.id === 'passDateInput') {
    passFilterDate = event.target.value || 'all';
    updatePassViews();
    return;
  }
  if (event.target.closest('#studentSearch')) {
    studentSearchQuery = event.target.value;
    updateStudentTableView();
    return;
  }
  if (event.target.id === 'academyDataSearch') {
    academyDataQuery = event.target.value;
    refreshAcademyDataView();
    return;
  }
  if (event.target.id === 'quickPaySearch') {
    quickPayQuery = event.target.value;
    refreshQuickPayView();
    return;
  }
  if (event.target.matches('input[data-dd-field]')) handleAcademyDataChange(event.target);
  if (event.target.matches('input[data-qp-field]')) handleQuickPayChange(event.target);
  if (event.target.matches('#reconcileForm textarea[name="raw"]')) reconcileState().raw = event.target.value;
}

function handleContentSubmit(event) {
  if (event.target.id === 'attendanceForm') handleAttendanceSubmit(event);
  if (event.target.id === 'reconcileForm') handleReconcileSubmit(event);
  if (event.target.id === 'birthdayPromptForm') handleBirthdayPromptSubmit(event);
}

document.querySelectorAll('[data-enter-role]').forEach((button) => button.addEventListener('click', () => enterDemo(button.dataset.enterRole, button.dataset.entryRoute || 'inicio')));
document.querySelector('#exitDemo').addEventListener('click', () => {
  if (isSupabaseConnected) {
    handleSignOut();
  } else {
    leaveDemo();
  }
});
document.querySelector('#resetDemo')?.addEventListener('click', openResetModal);
elements.content.addEventListener('click', handleContentClick);
elements.content.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    const interactive = event.target.closest('[role="button"][data-class-detail]');
    if (interactive && interactive.tagName !== 'BUTTON') {
      event.preventDefault();
      interactive.click();
    }
  }
});
elements.content.addEventListener('input', handleContentInput);
elements.content.addEventListener('submit', handleContentSubmit);
elements.content.addEventListener('change', (event) => {
  if (event.target.id === 'passDateInput') {
    passFilterDate = event.target.value || 'all';
    updatePassViews();
    return;
  }
  if (event.target.matches('[data-feedback-topic]')) {
    feedbackFilter.topic = event.target.value || null;
    feedbackLimit = 50;
    feedbackInboxAt = 0;
    return loadFeedbackInbox();
  }
  if (event.target.matches('select[data-dd-field], input[data-dd-field][type="checkbox"]')) return handleAcademyDataChange(event.target);
  if (event.target.id === 'quickPayPeriod') {
    quickPayPeriod = event.target.value;
    return renderApp();
  }
  if (event.target.id === 'quickPayDefaultMethod') {
    quickPayDefaultMethod = event.target.value;
    return refreshQuickPayView();
  }
  if (event.target.matches('select[data-qp-field]')) return handleQuickPayChange(event.target);
  if (event.target.matches('#reconcileForm input[type="file"]')) return handleReconcileFile(event.target);
  if (event.target.matches('#reconcileForm select, [data-reconcile-map], [data-reconcile-student], [data-reconcile-period], [data-reconcile-include]')) return handleReconcileChange(event.target);
  if (event.target.matches('[data-assign-teacher]')) return handleAssignTeacher(event.target);
  if (event.target.matches('[data-attendance-class]')) {
    listClassId = event.target.value;
    activeSessionKey = null;
    return renderAndFocus();
  }
  if (event.target.matches('input[name="attendance"]')) {
    const label = event.target.closest('.student-check')?.querySelector('span:last-child');
    if (label) label.textContent = event.target.checked ? 'Presente' : 'Sin registro';
    updateRosterCount();
  }
});

function updateRosterCount() {
  const counter = elements.content.querySelector('[data-roster-count]');
  if (counter) counter.textContent = elements.content.querySelectorAll('#attendanceForm input[name="attendance"]:checked').length;
}
elements.modalLayer.addEventListener('click', handleModalClick);
elements.modalLayer.addEventListener('submit', handleModalSubmit);
elements.modalLayer.addEventListener('input', handleModalInput);
elements.modalLayer.addEventListener('change', (event) => {
  if (event.target.closest('#paymentForm') && ['studentId', 'period', 'concept', 'promo'].includes(event.target.name)) updatePaymentForm();
  if (event.target.closest('#createPassForm')) updateCreatePassForm();
  if (event.target.closest('#feedbackForm') && event.target.name === 'topic') {
    updateFeedbackClassField(event.target.closest('#feedbackForm'));
    const feedbackMsg = elements.modalLayer.querySelector('#feedbackMessage');
    if (feedbackMsg) feedbackMsg.textContent = '';
  }
});
// El monto se escribe a mano: el aviso de saldo se actualiza mientras se teclea.
elements.modalLayer.addEventListener('input', (event) => {
  if (event.target.closest('#paymentForm') && event.target.name === 'amount') updatePaymentForm();
});

// Estabilizar inputs en modal al abrir teclado móvil
elements.modalLayer.addEventListener('focusin', (event) => {
  const target = event.target;
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
    // Dos pasadas: el teclado de iPhone tarda unos 300 ms en terminar de abrir.
    setTimeout(syncModalWithVisualViewport, 120);
    setTimeout(syncModalWithVisualViewport, 450);
  }
});

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncModalWithVisualViewport);
  window.visualViewport.addEventListener('scroll', syncModalWithVisualViewport);
}
document.querySelector('#profileButton').addEventListener('click', openProfile);
document.querySelector('#accountLink')?.addEventListener('click', () => {
  setMenuOpen(false);
  openProfile();
});
document.querySelector('#studentPreviewLink')?.addEventListener('click', () => {
  setMenuOpen(false);
  if (studentPreviewId) return endStudentPreview();
  openStudentPreviewPicker();
});

elements.roleSwitcher.addEventListener('change', (event) => {
  if (isSupabaseConnected) {
    event.preventDefault();
    elements.roleSwitcher.value = activeRole;
    showToast('Modo conectado activo', 'El rol está determinado por tu sesión autenticada en Supabase.');
    return;
  }
  if (!roleConfig[event.target.value]) return;
  activeRole = event.target.value;
  activeRoute = 'inicio';
  const saved = persistOrWarn({ ...state, role: activeRole });
  history.pushState(null, '', '#/inicio');
  renderApp();
  if (saved) showToast('Vista actualizada', `Ahora estás viendo ${roleConfig[activeRole].label.toLowerCase()}.`);
});

elements.menuButton.addEventListener('click', () => {
  setMenuOpen(!elements.app.classList.contains('menu-open'), { moveFocus: true });
});

// Con el menu abierto en movil, la barra lateral tapa el boton hamburguesa:
// se cierra con su propio boton o tocando fuera de ella (el fondo oscurecido).
elements.sidebarClose?.addEventListener('click', () => {
  setMenuOpen(false);
  elements.menuButton.focus();
});

document.addEventListener('click', (event) => {
  if (!elements.app.classList.contains('menu-open')) return;
  if (elements.sidebar?.contains(event.target) || elements.menuButton.contains(event.target)) return;
  setMenuOpen(false);
});

MOBILE_QUERY.addEventListener('change', syncMenuState);
syncMenuState();

document.addEventListener('click', (event) => {
  const routeLink = event.target.closest('[data-route]');
  if (!routeLink) return;
  event.preventDefault();
  routeTo(routeLink.dataset.route);
});

document.addEventListener('keydown', (event) => {
  const modalOpen = !elements.modalLayer.classList.contains('is-hidden');
  if (modalOpen && event.key === 'Escape') return closeModal();
  if (modalOpen && event.key === 'Tab') return trapModalTab(event);
  if (event.key === 'Escape' && elements.app.classList.contains('menu-open')) {
    setMenuOpen(false);
    elements.menuButton.focus();
  }
});

window.addEventListener('popstate', () => {
  const route = window.location.hash.replace('#/', '') || 'inicio';
  activeRoute = route;
  if (!elements.app.classList.contains('is-hidden')) renderApp();
});

if (DEMO_MODE && state.role) {
  activeRole = state.role;
  activeRoute = window.location.hash.replace('#/', '') || 'inicio';
  window.setTimeout(() => {
    elements.access.classList.add('is-hidden');
    elements.app.classList.remove('is-hidden');
    renderApp();
    showPromoIfDue();
  }, 2450);
}

// Si al abrir se descartaron registros ilegibles, se dice en pantalla en vez de
// dejar que el usuario descubra solo que le faltan datos.
if (recoveryReport) {
  const parts = [
    recoveryReport.students ? `${recoveryReport.students} alumno${recoveryReport.students === 1 ? '' : 's'}` : '',
    recoveryReport.payments ? `${recoveryReport.payments} pago${recoveryReport.payments === 1 ? '' : 's'}` : '',
    recoveryReport.attendance ? `${recoveryReport.attendance} asistencia${recoveryReport.attendance === 1 ? '' : 's'}` : ''
  ].filter(Boolean);
  showToast(
    recoveryReport.fatal ? 'Demo reiniciada' : 'Datos recuperados',
    recoveryReport.fatal
      ? 'Los datos guardados no se pudieron leer y se volvió al estado inicial.'
      : `Se descartaron registros ilegibles: ${parts.join(', ')}. El resto se conservó.`
  );
}

async function handleSignOut() {
  const userId = authenticatedUser?.id;
  await stopAnalytics();
  studentPreviewId = null;
  setReadOnlyPreview(false);
  hideNewPasswordStep();
  await signOut();
  clearCurrentSessionState();
  forgetLocalUserData(userId);
  isSupabaseConnected = false;
  authenticatedUser = null;
  authenticatedProfile = null;
  rememberRoleForCatalog(null);
  clearLocalAuthCache(true);
  state = loadState();
  activeRole = state.role || 'student';
  updateShell();
  leaveDemo();
  showToast('Sesión cerrada', DEMO_MODE ? 'Has vuelto al modo demostración local.' : 'Hasta pronto.');
}

// La intro completa tapa la pantalla 2.45 s desde que se pinta (inmotionIntroAt, en
// index.html). Con sesión guardada (html[data-boot]) la cortina no se abre sola: espera a que
// el portal esté listo, para no mostrar el formulario de ingreso a quien ya entró. Desde la
// segunda apertura del día (data-boot="quick") el logo va quieto y no hay espera mínima.
const BOOT_MODE = document.documentElement.dataset.boot || '';
const INTRO_DONE_AT = BOOT_MODE === 'quick' ? 0 : (window.inmotionIntroAt ?? performance.now()) + 2450;

function introTimeLeft() {
  return Math.max(0, INTRO_DONE_AT - performance.now());
}

let introWaitTimers = [];
if (BOOT_MODE) {
  const hint = document.querySelector('#introHint');
  const say = (text, delay) => window.setTimeout(() => { if (hint) hint.textContent = text; }, delay);
  introWaitTimers = [say('Abriendo tu portal…', introTimeLeft() + 900), say('Tu conexión está lenta. Seguimos intentando…', introTimeLeft() + 8000)];
}

function finishIntro() {
  introWaitTimers.forEach((timer) => window.clearTimeout(timer));
  if (document.documentElement.dataset.boot) document.querySelector('#intro')?.classList.add('is-leaving');
}

let entryTimer = 0;
function enterAuthenticatedApp() {
  const route = window.location.hash.replace('#/', '') || 'inicio';
  entryTimer = window.setTimeout(() => {
    enterDemo(activeRole, route);
    finishIntro();
  }, introTimeLeft());
}

// El servidor puede rechazar la sesión mientras la intro todavía tapa la pantalla: sin
// cancelar la entrada pendiente, el portal se abriría después encima del acceso.
function cancelPendingEntry() {
  window.clearTimeout(entryTimer);
  window.setTimeout(finishIntro, introTimeLeft());
}

// El catálogo de videos (raíz del sitio) no carga Supabase: solo lee este rol para
// mostrar «Gestión del catálogo» al equipo y no a los alumnos.
const CATALOG_ROLE_KEY = 'inmotion_catalog_role';
function rememberRoleForCatalog(role) {
  try {
    if (role) localStorage.setItem(CATALOG_ROLE_KEY, role);
    else {
      localStorage.removeItem(CATALOG_ROLE_KEY);
      localStorage.removeItem(CATALOG_STUDENT_KEY);
    }
  } catch {}
}

// El catálogo abre con los videos del nivel del alumno: solo nivel y clases, sin nombre ni carné.
const CATALOG_STUDENT_KEY = 'inmotion_catalog_student';
function rememberStudentForCatalog() {
  try {
    const student = activeRole === 'student' && !studentPreviewId ? currentStudent() : null;
    if (student) localStorage.setItem(CATALOG_STUDENT_KEY, JSON.stringify({ level: student.level || '', classIds: student.classIds || [] }));
    else localStorage.removeItem(CATALOG_STUDENT_KEY);
  } catch {}
}

// Aplica una sesión recién iniciada o restaurada. En modo login una cuenta sin rol
// válido no entra: mostrarle el portal de alumno por defecto sería darle otra vista.
async function applyAuthenticatedSession(res, { restored = false } = {}) {
  const role = res.profile?.role;
  if (!DEMO_MODE && !roleConfig[role]) {
    await signOut();
    throw new Error('Tu cuenta todavía no tiene un perfil asignado. Pide a recepción que lo active.');
  }
  clearCurrentSessionState();
  authenticatedUser = res.user;
  authenticatedProfile = res.profile;
  isSupabaseConnected = true;
  if (roleConfig[role]) activeRole = role;
  rememberRoleForCatalog(role);
  state = loadState();
  await syncWithSupabase();
  if (!DEMO_MODE) startAnalytics({ uid: res.user?.id, role: activeRole, optOut: Boolean(res.profile?.analytics_opt_out), restored });
}

function loginErrorMessage(err) {
  const text = String(err?.message || '');
  if (/invalid login credentials|invalid_grant/i.test(text)) return 'El teléfono o la contraseña no coinciden.';
  if (/email not confirmed/i.test(text)) return 'Tu correo todavía no está confirmado. Revisa tu bandeja de entrada.';
  if (/failed to fetch|load failed|network/i.test(text)) return 'No hay conexión. Revisa tu internet e intenta de nuevo.';
  if (/rate limit|too many/i.test(text)) return 'Van muchos intentos seguidos. Espera un minuto y vuelve a probar.';
  return text || 'No se pudo iniciar sesión. Intenta de nuevo.';
}

let loginFailures = 0;

// «Pedir ayuda por WhatsApp»: lleva el teléfono que la persona ya escribió, para que
// recepción encuentre su ficha sin preguntar.
function updateAccessHelpLink() {
  const link = document.querySelector('#accessHelpLink');
  if (!link) return;
  const typed = document.querySelector('#accessLoginForm')?.login.value.trim() || '';
  const phone = normalizePhoneNumber(typed);
  link.href = buildWhatsAppUrl(SUPPORT_WHATSAPP, `Hola, necesito ayuda para entrar a la app de In Motion.${phone ? ` Mi teléfono es ${typed}.` : ''}`);
}

// Las invitaciones traen el teléfono en el enlace (#tel=55551234) para que la persona solo
// escriba su contraseña. Va después del # porque esa parte nunca viaja al servidor.
function prefillLoginFromLink() {
  const match = window.location.hash.match(/^#tel=(\d{8})$/);
  if (!match) return;
  history.replaceState(null, '', window.location.pathname + window.location.search);
  const form = document.querySelector('#accessLoginForm');
  if (form) form.login.value = `${match[1].slice(0, 4)}-${match[1].slice(4)}`;
}

async function handleAccessLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const errEl = document.querySelector('#accessLoginError');
  const submitBtn = document.querySelector('#accessLoginSubmit');
  const loginId = String(form.login.value || '').trim();
  const password = String(form.password.value || '');
  if (!loginId || !password) {
    errEl.textContent = 'Escribe tu número de teléfono y tu contraseña.';
    (loginId ? form.password : form.login).focus();
    return;
  }
  const email = loginIdToEmail(loginId);
  if (!email) {
    errEl.textContent = 'Escribe tu número de 8 dígitos, por ejemplo 5555-1234.';
    form.login.focus();
    return;
  }
  errEl.textContent = '';
  submitBtn.disabled = true;
  submitBtn.firstChild.textContent = 'Ingresando… ';
  try {
    const res = await signInWithPassword(email, password);
    await applyAuthenticatedSession(res);
    track('login', { method: loginId.includes('@') ? 'email' : 'phone', failed_attempts_before: takeFailedLogins() });
    form.reset();
    if (mustChangePassword(res.user, res.profile)) {
      showNewPasswordStep(res.profile?.first_name, password);
      return;
    }
    enterDemo(activeRole, 'inicio');
    showToast('Sesión iniciada', `Hola, ${res.profile?.first_name || loginId}.`);
  } catch (err) {
    noteFailedLogin();
    errEl.textContent = loginErrorMessage(err);
    loginFailures += 1;
    if (loginFailures >= 2) document.querySelector('.access-help')?.classList.add('is-highlighted');
    form.password.select();
    form.password.focus();
  } finally {
    submitBtn.disabled = false;
    submitBtn.firstChild.textContent = 'Ingresar ';
  }
}

document.querySelector('#accessLoginForm')?.addEventListener('submit', handleAccessLogin);
document.querySelector('#accessLoginForm')?.login.addEventListener('input', updateAccessHelpLink);
if (!DEMO_MODE) {
  prefillLoginFromLink();
  updateAccessHelpLink();
}
loadPracticeVideos();
// Lo que cambió durante la visita (un aviso contestado, el cumpleaños) queda en lo guardado.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && isSupabaseConnected && !supabaseSyncError) saveBootSnapshot();
});

// Primer ingreso: la contraseña que llegó por WhatsApp sirve una sola vez para entrar
// y la persona pone una propia antes de ver la app (mustChangePassword en supabase.js).
let initialPassword = '';

function showNewPasswordStep(firstName, typedPassword = '') {
  initialPassword = typedPassword;
  const form = document.querySelector('#accessNewPasswordForm');
  if (!form) return enterDemo(activeRole, 'inicio');
  resetPasswordToggles(form);
  document.querySelector('#accessLoginForm').hidden = true;
  document.querySelectorAll('[data-first-login-hide]').forEach((el) => { el.hidden = true; });
  document.querySelector('#accessNewPasswordGreeting').textContent = firstName ? `Hola, ${firstName}.` : 'Hola.';
  form.hidden = false;
  elements.access.classList.remove('is-hidden');
  elements.app.classList.add('is-hidden');
  form.password.focus();
}

function hideNewPasswordStep() {
  initialPassword = '';
  const form = document.querySelector('#accessNewPasswordForm');
  if (!form || form.hidden) return;
  form.reset();
  form.hidden = true;
  document.querySelector('#accessNewPasswordError').textContent = '';
  document.querySelector('#accessLoginForm').hidden = false;
  document.querySelectorAll('[data-first-login-hide]').forEach((el) => { el.hidden = false; });
}

async function handleNewPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const errEl = document.querySelector('#accessNewPasswordError');
  const submitBtn = document.querySelector('#accessNewPasswordSubmit');
  const password = String(form.password.value || '');
  if (password.length < 8) {
    errEl.textContent = 'Usa al menos 8 caracteres.';
    return form.password.focus();
  }
  if (initialPassword && password === initialPassword) {
    errEl.textContent = 'Escribe una contraseña distinta a la que te enviamos.';
    return form.password.focus();
  }
  if (password !== form.confirm.value) {
    errEl.textContent = 'Las dos contraseñas no coinciden.';
    return form.confirm.focus();
  }
  errEl.textContent = '';
  submitBtn.disabled = true;
  try {
    authenticatedUser = await updatePassword(password) || authenticatedUser;
    track('password_changed', { first_time: true });
    hideNewPasswordStep();
    enterDemo(activeRole, 'inicio');
    showToast('Contraseña guardada', 'Desde ahora ingresa con tu teléfono y esta contraseña.');
  } catch (err) {
    errEl.textContent = loginErrorMessage(err);
  } finally {
    submitBtn.disabled = false;
  }
}

document.querySelector('#accessNewPasswordForm')?.addEventListener('submit', handleNewPassword);
document.querySelector('#accessNewPasswordExit')?.addEventListener('click', () => handleSignOut());
if (!DEMO_MODE) {
  const exitButton = document.querySelector('#exitDemo');
  if (exitButton) exitButton.innerHTML = 'Cerrar sesión <span>↙</span>';
}

function openAuthModal() {
  if (isSupabaseConnected) {
    openModal({
      title: 'Sesión autenticada en Supabase',
      eyebrow: 'Conexión a la nube',
      body: `
        <article class="surface-card">
          <div class="person-cell">
            <span class="avatar" style="width:52px;height:52px">${escapeHtml(roleConfig[activeRole]?.initials || 'IM')}</span>
            <span>
              <strong>${escapeHtml(authenticatedUser?.email || 'Usuario conectado')}</strong>
              <small>Rol asignado: ${escapeHtml(roleConfig[activeRole]?.label || activeRole)}</small>
            </span>
          </div>
          <p class="payment-meta" style="margin-top:16px">
            Estás conectado en tiempo real con Supabase. Las operaciones se validan con RLS y procedimientos transaccionales.
          </p>
        </article>
        <div class="form-actions" style="margin-top:20px">
          <button class="button button--light" type="button" data-close-modal>Cerrar</button>
          <button class="button button--red" type="button" id="confirmSignOut">Cerrar sesión remota</button>
        </div>
      `
    });
    document.querySelector('#confirmSignOut')?.addEventListener('click', async () => {
      closeModal();
      await handleSignOut();
    });
  } else {
    openModal({
      title: 'Iniciar sesión en Supabase',
      eyebrow: 'Conexión a la nube',
      body: `
        <p class="modal-note">Inicia sesión para ingresar en modo conectado con permisos RLS según tu rol oficial.</p>
        <form id="authLoginForm" class="modal-form">
          <label class="field">
            <span>Correo electrónico</span>
            <input class="input" type="email" name="email" required autocomplete="username" placeholder="ejemplo@inmotion.gt" />
          </label>
          ${passwordFieldMarkup({ id: 'authLoginPassword', name: 'password', label: 'Contraseña', autocomplete: 'current-password', required: true, placeholder: '••••••••' })}
          <p class="payment-meta" id="authErrorMessage" role="status" style="color:var(--red)"></p>
          <div class="form-actions">
            <button class="button button--light" type="button" data-close-modal>Cancelar</button>
            <button class="button button--primary" type="submit" id="submitAuthLogin">Conectar</button>
          </div>
        </form>
      `
    });
    const authForm = document.querySelector('#authLoginForm');
    authForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.querySelector('#authErrorMessage');
      const submitBtn = document.querySelector('#submitAuthLogin');
      const fd = new FormData(authForm);
      const email = fd.get('email');
      const password = fd.get('password');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Conectando...';
      }
      if (errEl) errEl.textContent = '';
      try {
        const res = await signInWithPassword(email, password);
        await applyAuthenticatedSession(res);
        if (!DEMO_MODE) {
          track('login', { method: String(email || '').includes('@') ? 'email' : 'phone', failed_attempts_before: takeFailedLogins() });
        }
        closeModal();
        showToast('Sesión iniciada', `Conectado como ${res.profile?.first_name || email} · Rol: ${activeRole}`);
        renderAndFocus();
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Conectar';
        }
        if (errEl) errEl.textContent = err.message;
      }
    });
  }
}

// Trae de nuevo todo lo remoto sin redibujar (Completar datos lo usa tras cada fila).
// Todas las consultas salen a la vez: en fila, cada una sumaba su viaje al servidor y el
// portal tardaba segundos en abrir con datos móviles. Lo que necesita el mapa de carnés
// (pagos, asistencias, canciones) espera a los alumnos por dentro, no antes de pedir.
async function loadRemoteData() {
  const role = activeRole;
  const seesRosters = role === 'teacher' || role === 'admin';
  const studentsReady = fetchRemoteStudents();
  const rostersReady = seesRosters ? fetchClassRosters() : null;
  // Las listas traen a los alumnos que el maestro no ve por inscripción: sin ellas no se
  // pueden leer sus marcas de asistencia.
  const cardsReady = Promise.all([studentsReady, rostersReady]);

  const [remoteClasses, remoteStudents, remotePayments, rosterRows, sessions, remoteAttendance, staff, extras, songs, feedback, survey, access] = await Promise.all([
    fetchRemoteClasses(),
    studentsReady,
    fetchRemotePayments(studentsReady),
    rostersReady,
    seesRosters ? fetchRemoteSessions() : [],
    fetchRemoteAttendance(cardsReady),
    role === 'admin' ? fetchRemoteStaff() : null,
    role === 'admin' ? fetchRemoteExtraPayments(studentsReady) : null,
    // Rockola: se enciende solo si la base ya tiene la tabla (migración 013).
    ['student', 'teacher'].includes(role) ? fetchSongRequests(role, cardsReady) : null,
    // Comentarios: se encienden solo si la base ya tiene la tabla (migración 018).
    role === 'admin' ? fetchFeedbackInbox({ limit: 0 }).catch(() => null) : fetchMyFeedback(),
    // Encuesta: solo alumnos, si la base tiene una abierta que no han contestado (migración 020).
    role === 'student' ? fetchMySurvey() : null,
    // Accesos: la pantalla avisa si la base todavía no tiene la función (migración 021).
    role === 'admin' ? fetchAccessOverview().catch(() => null) : null
  ]);

  // Las respuestas remotas vacías reemplazan el ámbito: nunca se mezclan con datos demo.
  if (Array.isArray(remoteClasses)) classData = remoteClasses;
  if (Array.isArray(remoteStudents)) state.students = remoteStudents;
  if (Array.isArray(remotePayments)) state.payments = remotePayments;
  if (Array.isArray(remoteAttendance)) state.attendanceLog = remoteAttendance;

  classRosters = null;
  if (rosterRows) {
    classRosters = new Map();
    for (const row of rosterRows) {
      if (!classRosters.has(row.classId)) classRosters.set(row.classId, []);
      classRosters.get(row.classId).push(row);
      if (!studentById(row.studentId)) {
        const name = `${row.firstName} ${row.lastName}`.trim() || 'Alumno In Motion';
        state.students.push({
          id: row.studentId, profileId: row.profileId, name, firstName: row.firstName, lastName: row.lastName,
          initials: initials(name) || 'IM', plan: row.plan, classIds: [], memberships: [], phone: 'Sin registrar',
          status: 'active', lifecycleStatus: 'active', level: 'Sin nivel', fromRoster: true
        });
      }
    }
  }
  if (seesRosters) takenSessions = new Set(sessions);
  if (role === 'admin') {
    staffProfiles = staff;
    extraPayments = extras;
    accessOverview = access;
  }

  MUSIC_ENABLED = Array.isArray(songs);
  if (songs) state.musicSuggestions = songs.map(decorateSongRequest);

  if (role === 'admin') {
    feedbackCounts = feedback?.counts || null;
    FEEDBACK_ENABLED = Boolean(feedbackCounts);
  } else {
    FEEDBACK_ENABLED = Array.isArray(feedback);
    myFeedback = feedback || [];
  }
  surveyOpen = Boolean(survey && survey.survey_id === SURVEY.id && !survey.answered);

  persistState(state);
  rememberStudentForCatalog();
  saveBootSnapshot();
}

// Completa una canción de la base con lo que pinta la tarjeta: clase, maestro y etiqueta.
function decorateSongRequest(raw) {
  const item = classData.find((entry) => entry.id === raw.classId);
  const mood = findMusicMood(raw.moodId);
  const student = studentById(raw.studentId);
  return {
    ...raw,
    studentName: raw.studentName || student?.name || 'Alumno',
    className: item?.name || 'Clase',
    teacherName: item?.teacher || '',
    moodId: mood.id,
    moodEmoji: mood.emoji,
    moodLabel: mood.label
  };
}

async function syncWithSupabase() {
  if (!isSupabaseConnected) return;
  try {
    await loadRemoteData();
    supabaseSyncError = null;

    if (!elements.app.classList.contains('is-hidden')) {
      renderApp();
    }
  } catch (err) {
    supabaseSyncError = err.message;
    console.warn('[In Motion] No se pudo sincronizar con Supabase:', err.message);
    if (!elements.app.classList.contains('is-hidden')) {
      renderApp();
    }
    showToast('No se pudieron cargar tus datos', 'Revisa tu conexión e intenta de nuevo.');
  }
}

// ------------------------------------------------------------------------------
// Apertura inmediata (alumnos y encargados)
// Al reabrir con sesión se pinta lo último que se cargó en este dispositivo y, mientras
// la persona ya lo ve, se valida la sesión y se traen los datos nuevos. Maestros y
// administración esperan los datos frescos: trabajan sobre listas y cobros que cambian.
// ------------------------------------------------------------------------------
const BOOT_SNAPSHOT_PREFIX = 'inmotion-academy-snapshot-';
const BOOT_SNAPSHOT_VERSION = 1;
const BOOT_SNAPSHOT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const BOOT_SNAPSHOT_ROLES = ['student', 'guardian'];

// Lo que ve la persona, en un solo objeto: sirve para guardarlo y para saber si cambió.
function bootSnapshotData() {
  return {
    classes: classData,
    students: state.students,
    payments: state.payments,
    attendanceLog: state.attendanceLog,
    musicSuggestions: state.musicSuggestions,
    music: MUSIC_ENABLED,
    feedback: FEEDBACK_ENABLED,
    myFeedback,
    survey: surveyOpen
  };
}

function saveBootSnapshot() {
  if (DEMO_MODE || studentPreviewId || !authenticatedUser?.id || !BOOT_SNAPSHOT_ROLES.includes(authenticatedProfile?.role)) return;
  try {
    localStorage.setItem(BOOT_SNAPSHOT_PREFIX + authenticatedUser.id, JSON.stringify({
      version: BOOT_SNAPSHOT_VERSION, savedAt: Date.now(), profile: authenticatedProfile, data: bootSnapshotData()
    }));
  } catch {} // Sin espacio o almacenamiento bloqueado: la próxima vez abre como antes.
}

function readBootSnapshot() {
  const session = peekStoredSession();
  if (DEMO_MODE || !session) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(BOOT_SNAPSHOT_PREFIX + session.user.id));
    const usable = saved?.version === BOOT_SNAPSHOT_VERSION
      && Date.now() - Number(saved.savedAt) < BOOT_SNAPSHOT_MAX_AGE_MS
      && BOOT_SNAPSHOT_ROLES.includes(saved.profile?.role)
      && saved.profile.user_id === session.user.id
      && Array.isArray(saved.data?.classes) && Array.isArray(saved.data?.students)
      && !mustChangePassword(session.user, saved.profile);
    return usable ? { user: session.user, profile: saved.profile, data: saved.data } : null;
  } catch {
    return null;
  }
}

// Al cerrar sesión no queda nada de la persona en el dispositivo.
function forgetLocalUserData(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(BOOT_SNAPSHOT_PREFIX + userId);
    localStorage.removeItem(`inmotion-academy-user-${userId}`);
  } catch {}
}

function openFromSnapshot({ user, profile, data }) {
  clearCurrentSessionState();
  primeStoredSession(profile);
  authenticatedUser = user;
  authenticatedProfile = profile;
  isSupabaseConnected = true;
  activeRole = profile.role;
  rememberRoleForCatalog(activeRole);
  classData = data.classes;
  state = {
    ...createEmptyConnectedState(),
    students: data.students,
    payments: data.payments || [],
    attendanceLog: data.attendanceLog || [],
    musicSuggestions: data.musicSuggestions || []
  };
  MUSIC_ENABLED = Boolean(data.music);
  FEEDBACK_ENABLED = Boolean(data.feedback);
  myFeedback = data.myFeedback || [];
  surveyOpen = Boolean(data.survey);
  startAnalytics({ uid: user.id, role: activeRole, optOut: Boolean(profile.analytics_opt_out), restored: true, cached: true });
  enterAuthenticatedApp();
}

// Segunda mitad de la apertura inmediata: con la persona ya adentro, valida y actualiza.
async function refreshAfterSnapshot() {
  const before = JSON.stringify([authenticatedProfile, bootSnapshotData()]);
  try {
    const session = await restoreSession();
    if (!session?.profile) return expireToLogin();
    if (session.profile.role !== activeRole || mustChangePassword(session.user, session.profile)) {
      // Cambió su rol o administración le reinició la contraseña: se vuelve a entrar completo.
      await stopAnalytics({ logout: false });
      await applyAuthenticatedSession(session, { restored: true });
      if (mustChangePassword(session.user, session.profile)) {
        cancelPendingEntry();
        showNewPasswordStep(session.profile.first_name);
      } else enterDemo(activeRole, 'inicio');
      return;
    }
    authenticatedUser = session.user;
    authenticatedProfile = session.profile;
    await loadRemoteData();
    supabaseSyncError = null;
  } catch (err) {
    console.warn('[In Motion] Se muestran los datos guardados:', err.message);
    supabaseSyncError = err.message;
    supabaseSyncStale = true;
  }
  if (supabaseSyncError || JSON.stringify([authenticatedProfile, bootSnapshotData()]) !== before) renderWhenIdle();
}

// Redibuja sin mover la pantalla. Si la persona está escribiendo en el contenido, espera a
// que termine: un redibujo le borraría lo que lleva.
function renderWhenIdle() {
  if (elements.app.classList.contains('is-hidden')) return;
  const typing = document.activeElement?.closest?.('#mainContent input:not([type="checkbox"]), #mainContent textarea, #mainContent select');
  if (typing) {
    typing.addEventListener('blur', () => window.setTimeout(renderWhenIdle, 0), { once: true });
    return;
  }
  renderApp({ keepScroll: true });
}

// La sesión guardada ya no sirve: vuelve al acceso con el teléfono puesto y el motivo.
function expireToLogin() {
  cancelPendingEntry();
  const email = String(authenticatedUser?.email || '');
  const phone = email.match(/^502(\d{4})(\d{4})@/);
  const userId = authenticatedUser?.id;
  closeModal();
  clearCurrentSessionState();
  forgetLocalUserData(userId);
  isSupabaseConnected = false;
  authenticatedUser = null;
  authenticatedProfile = null;
  rememberRoleForCatalog(null);
  state = loadState();
  updateShell();
  leaveDemo();
  const form = document.querySelector('#accessLoginForm');
  if (form && email) form.login.value = phone ? `${phone[1]}-${phone[2]}` : email;
  document.querySelector('#accessLoginError').textContent = 'Tu sesión venció. Escribe tu contraseña para volver a entrar.';
  form?.password.focus();
}

async function initSessionAndBoot() {
  registerWebMcpTools();
  elements.demoBadge?.addEventListener('click', openAuthModal);

  const snapshot = readBootSnapshot();
  if (snapshot) {
    openFromSnapshot(snapshot);
    updateShell();
    return refreshAfterSnapshot();
  }

  const hadSession = !DEMO_MODE && Boolean(peekStoredSession());
  try {
    const authSession = await restoreSession();
    if (authSession && authSession.profile) {
      await applyAuthenticatedSession(authSession, { restored: true });
      if (!DEMO_MODE && mustChangePassword(authSession.user, authSession.profile)) {
        window.setTimeout(() => {
          showNewPasswordStep(authSession.profile?.first_name);
          finishIntro();
        }, introTimeLeft());
      } else if (!DEMO_MODE) enterAuthenticatedApp();
    } else {
      isSupabaseConnected = false;
      state = loadState();
      if (hadSession) document.querySelector('#accessLoginError').textContent = 'Tu sesión venció. Escribe tu contraseña para volver a entrar.';
      window.setTimeout(finishIntro, introTimeLeft());
    }
  } catch (e) {
    console.warn('[In Motion] No se pudo restaurar la sesión:', e.message);
    isSupabaseConnected = false;
    state = loadState();
    if (!DEMO_MODE) {
      // Sin conexión la sesión sigue guardada: se ofrece reintentar, no volver a escribir la contraseña.
      if (e.offline) showOfflineNotice();
      else document.querySelector('#accessLoginError').textContent = loginErrorMessage(e);
    }
    window.setTimeout(finishIntro, introTimeLeft());
  }
  updateShell();
}

function showOfflineNotice() {
  const form = document.querySelector('#accessLoginForm');
  const notice = document.querySelector('#accessOffline');
  if (!notice) return;
  if (form) form.hidden = true;
  notice.hidden = false;
  notice.querySelector('button')?.addEventListener('click', () => window.location.reload(), { once: true });
}

window.inmotionAuth = {
  signInWithPassword,
  signOut,
  restoreSession,
  refreshSession,
  getAuthenticatedProfile,
  clearLocalAuthCache
};

// ==============================================================================
// USO DE LA APP (ANALÍTICA PROPIA, migración 017 - solo administración)
// ==============================================================================
const ANALYTICS_EVENT_LABELS = {
  app_open: 'Abrió la app',
  login: 'Inició sesión',
  password_changed: 'Cambió contraseña',
  logout: 'Cerró sesión',
  screen_view: 'Abrió una pantalla',
  videos_link_click: 'Tocó enlace a videos',
  promo_shown: 'Vio anuncio',
  promo_click: 'Tocó anuncio',
  birthday_saved: 'Guardó cumpleaños',
  contact_updated: 'Actualizó sus datos',
  classes_selected: 'Eligió sus clases',
  song_requested: 'Pidió una canción',
  song_reviewed: 'Revisó una canción',
  attendance_saved: 'Guardó una lista',
  payment_registered: 'Registró un pago',
  reconcile_registered: 'Concilió pagos',
  month_charges_opened: 'Abrió cobros del mes',
  student_created: 'Creó un alumno',
  staff_created: 'Agregó al equipo',
  password_reset_by_admin: 'Reinició una contraseña',
  access_invite_sent: 'Invitó por WhatsApp',
  student_preview_started: 'Abrió vista de alumno',
  analytics_viewed: 'Abrió Uso de la app',
  pwa_installed: 'Instaló la app',
  app_error: 'Error en la app',
  catalog_search: 'Buscó en videos',
  catalog_filter: 'Filtró videos',
  catalog_tab: 'Cambió pestaña de videos',
  upload_panel_opened: 'Abrió gestión de videos',
  video_open: 'Abrió un video',
  video_play: 'Reprodujo un video',
  video_progress: 'Avanzó en un video',
  video_complete: 'Terminó un video',
  video_close: 'Cerró un video',
  step_jump: 'Saltó a un paso',
  video_speed: 'Cambió velocidad',
  video_mirror: 'Usó modo espejo',
  video_ab_loop: 'Activó bucle A-B',
  video_saved: 'Guardó un video'
};

const ANALYTICS_PORTAL_LABELS = {
  student: 'Alumno',
  teacher: 'Maestro',
  admin: 'Administración',
  guardian: 'Encargado'
};

const ANALYTICS_ROUTE_LABELS = (() => {
  const map = {
    catalogo: 'Videos',
    'admin:conciliar': 'Administración · Conciliar listados',
    'admin:lista': 'Administración · Pasar lista'
  };
  for (const [role, cfg] of Object.entries(roleConfig)) {
    const portal = ANALYTICS_PORTAL_LABELS[role] || cfg.label || role;
    for (const [route, label] of cfg.routes || []) {
      map[`${role}:${route}`] = `${portal} · ${label}`;
    }
  }
  return map;
})();

const ANALYTICS_CACHE_TTL_MS = 60 * 1000;
const analyticsCache = new Map();
const analyticsUi = {
  range: '30d',
  role: 'student',
  level: 'all',
  peopleSearch: '',
  onlyNeverUsed: false,
  data: null,
  requestSeq: 0
};

function analyticsEventLabel(name) {
  return ANALYTICS_EVENT_LABELS[name] || name || '—';
}

function analyticsRouteLabel(route) {
  if (!route) return '—';
  return ANALYTICS_ROUTE_LABELS[route] || route;
}

function analyticsRoleLabel(role) {
  return ANALYTICS_PORTAL_LABELS[role] || role || '—';
}

function analyticsShiftDate(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function analyticsDateBounds(range) {
  const to = guatemalaDateStr();
  if (range === 'today') return { from: to, to, days: 1 };
  if (range === '7d') return { from: analyticsShiftDate(to, -6), to, days: 7 };
  if (range === '90d') return { from: analyticsShiftDate(to, -89), to, days: 90 };
  if (range === 'ytd') {
    const from = `${to.slice(0, 4)}-01-01`;
    const diff = Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1);
    return { from, to, days: diff };
  }
  return { from: analyticsShiftDate(to, -29), to, days: 30 };
}

function analyticsLevelsList() {
  const set = new Set();
  for (const s of state.students || []) {
    if (s.level && String(s.level).trim()) set.add(String(s.level).trim());
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

function analyticsFormatDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m} min ${rem} s` : `${m} min`;
}

function analyticsFormatRelative(isoOrYmd) {
  if (!isoOrYmd) return 'nunca';
  const todayStr = guatemalaDateStr();
  const targetStr = guatemalaDateStr(isoOrYmd);
  const diffDays = Math.round((Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${targetStr}T00:00:00Z`)) / 86400000);
  if (diffDays <= 0) return 'hoy';
  if (diffDays === 1) return 'ayer';
  if (diffDays < 30) return `hace ${diffDays} días`;
  return formatShortDate(isoOrYmd);
}

function analyticsFormatCohort(ymd) {
  if (!ymd) return '—';
  // Sin año: «Semana del 23 nov».
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  if (!m || !d) return '—';
  return `Semana del ${d} ${months[m - 1]}`;
}

function analyticsFormatTimeGT(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-GT', {
      timeZone: 'America/Guatemala',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(11, 16);
  }
}

function analyticsFormatNum(value, decimals = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return decimals > 0 ? n.toFixed(decimals) : Math.round(n).toLocaleString('es-GT');
}

function analyticsEmpty(text = 'Todavía no hay datos en este rango.') {
  return `<div class="empty-state analytics-empty">${escapeHtml(text)}</div>`;
}

function analyticsErrorText(err) {
  const msg = String(err?.message || '');
  if (err?.status === 404 || /Could not find the function|404|PGRST202/i.test(msg)) {
    return 'Falta ejecutar la migración 017 en Supabase.';
  }
  if (/statement timeout|canceling statement|57014|timeout/i.test(msg)) {
    return 'El rango es muy grande, prueba con uno más corto.';
  }
  return friendlyError(err, 'No se pudo cargar la analítica de uso.');
}

function renderAdminAnalytics() {
  if (!isSupabaseConnected || DEMO_MODE) {
    return `
      <header class="page-heading">
        <div>
          <p class="eyebrow">Administración</p>
          <h1>Uso de la app</h1>
          <p>Actividad de alumnos, maestros y equipo en la app y en el catálogo de videos.</p>
        </div>
      </header>
      <div class="empty-state"><strong>Sin datos en demostración</strong>La analítica de uso solo funciona con datos reales.</div>
    `;
  }

  const levels = analyticsLevelsList();
  if (analyticsUi.role !== 'student') analyticsUi.level = 'all';
  else if (analyticsUi.level !== 'all' && !levels.includes(analyticsUi.level)) analyticsUi.level = 'all';

  queueMicrotask(() => loadAnalytics());

  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Administración</p>
        <h1>Uso de la app</h1>
        <p>Cómo se usan la app y los videos, separado por rol y nivel. Datos propios en Supabase.</p>
      </div>
    </header>
    <section class="section analytics-filters-section">
      <div class="analytics-filters" id="analyticsFilters">
        <label class="field">
          <span>Rango</span>
          <select class="input" id="analyticsRangeFilter">
            <option value="today" ${analyticsUi.range === 'today' ? 'selected' : ''}>Hoy</option>
            <option value="7d" ${analyticsUi.range === '7d' ? 'selected' : ''}>7 días</option>
            <option value="30d" ${analyticsUi.range === '30d' ? 'selected' : ''}>30 días</option>
            <option value="90d" ${analyticsUi.range === '90d' ? 'selected' : ''}>90 días</option>
            <option value="ytd" ${analyticsUi.range === 'ytd' ? 'selected' : ''}>Este año</option>
          </select>
        </label>
        <label class="field">
          <span>Rol</span>
          <select class="input" id="analyticsRoleFilter">
            <option value="all" ${analyticsUi.role === 'all' ? 'selected' : ''}>Todos</option>
            <option value="student" ${analyticsUi.role === 'student' ? 'selected' : ''}>Alumnos</option>
            <option value="teacher" ${analyticsUi.role === 'teacher' ? 'selected' : ''}>Maestros</option>
            <option value="admin" ${analyticsUi.role === 'admin' ? 'selected' : ''}>Administración</option>
            <option value="guardian" ${analyticsUi.role === 'guardian' ? 'selected' : ''}>Encargados</option>
          </select>
        </label>
        ${analyticsUi.role === 'student' ? `
        <label class="field">
          <span>Nivel</span>
          <select class="input" id="analyticsLevelFilter">
            <option value="all" ${analyticsUi.level === 'all' ? 'selected' : ''}>Todos</option>
            ${levels.map((lvl) => `<option value="${escapeHtml(lvl)}" ${analyticsUi.level === lvl ? 'selected' : ''}>${escapeHtml(lvl)}</option>`).join('')}
          </select>
        </label>` : ''}
        <div class="analytics-filters-action">
          <button class="button button--light button--small" type="button" id="analyticsRefreshBtn">Actualizar</button>
        </div>
      </div>
    </section>
    <div id="analyticsBody" class="analytics-body">
      <div class="empty-state">Cargando…</div>
    </div>
  `;
}

async function loadAnalytics({ force = false } = {}) {
  if (!isSupabaseConnected || DEMO_MODE || activeRole !== 'admin' || activeRoute !== 'analitica') return;
  const body = document.querySelector('#analyticsBody');
  if (!body) return;

  bindAnalyticsFilterControls();

  const { from, to, days } = analyticsDateBounds(analyticsUi.range);
  const roles = analyticsUi.role === 'all' ? null : [analyticsUi.role];
  const level = analyticsUi.role === 'student' && analyticsUi.level !== 'all' ? analyticsUi.level : null;
  const cacheKey = `${from}|${to}|${analyticsUi.role}|${level || 'all'}`;
  const cached = !force ? analyticsCache.get(cacheKey) : null;
  // Se cuenta antes de usar la caché: así una respuesta lenta de otro filtro ya no pinta encima.
  const seq = ++analyticsUi.requestSeq;

  if (cached && Date.now() - cached.at < ANALYTICS_CACHE_TTL_MS) {
    analyticsUi.data = cached.data;
    paintAnalyticsBody(body, cached.data);
    return;
  }

  body.innerHTML = '<div class="empty-state">Cargando…</div>';

  try {
    const data = await fetchAnalyticsDashboard({ from, to, roles, level });
    if (seq !== analyticsUi.requestSeq) return;
    analyticsCache.set(cacheKey, { at: Date.now(), data });
    analyticsUi.data = data;
    track('analytics_viewed', { days });
    const currentBody = document.querySelector('#analyticsBody');
    if (currentBody) paintAnalyticsBody(currentBody, data);
  } catch (err) {
    if (seq !== analyticsUi.requestSeq) return;
    const currentBody = document.querySelector('#analyticsBody');
    if (currentBody) {
      currentBody.innerHTML = `<div class="empty-state analytics-error"><strong>No se pudo cargar</strong>${escapeHtml(analyticsErrorText(err))}</div>`;
    }
  }
}

function bindAnalyticsFilterControls() {
  const filters = document.querySelector('#analyticsFilters');
  if (!filters || filters.dataset.bound) return;
  filters.dataset.bound = '1';

  filters.querySelector('#analyticsRangeFilter')?.addEventListener('change', (e) => {
    analyticsUi.range = e.currentTarget.value;
    loadAnalytics();
  });
  filters.querySelector('#analyticsRoleFilter')?.addEventListener('change', (e) => {
    analyticsUi.role = e.currentTarget.value;
    if (analyticsUi.role !== 'student') analyticsUi.level = 'all';
    renderApp();
  });
  filters.querySelector('#analyticsLevelFilter')?.addEventListener('change', (e) => {
    analyticsUi.level = e.currentTarget.value;
    loadAnalytics();
  });
  filters.querySelector('#analyticsRefreshBtn')?.addEventListener('click', () => {
    loadAnalytics({ force: true });
  });
}

function paintAnalyticsBody(container, data) {
  if (!data || typeof data !== 'object') {
    container.innerHTML = analyticsEmpty();
    return;
  }
  const k = data.kpis || {};
  const byDay = Array.isArray(data.active_by_day) ? data.active_by_day : [];
  const byWeek = Array.isArray(data.active_by_week) ? data.active_by_week : [];
  const funnel = Array.isArray(data.funnel) ? data.funnel : [];
  const retention = Array.isArray(data.retention) ? data.retention : [];
  const topScreens = Array.isArray(data.top_screens) ? data.top_screens : [];
  const features = Array.isArray(data.features) ? data.features : [];
  const videos = Array.isArray(data.videos) ? data.videos : [];
  const steps = Array.isArray(data.steps) ? data.steps : [];
  const searches = Array.isArray(data.searches) ? data.searches : [];
  const byLevel = Array.isArray(data.by_level) ? data.by_level : [];
  const devices = Array.isArray(data.devices) ? data.devices : [];
  const heatmap = Array.isArray(data.heatmap) ? data.heatmap : [];
  const errors = Array.isArray(data.errors) ? data.errors : [];
  const people = Array.isArray(data.people) ? data.people : [];

  const videoTitleMap = new Map(videos.map((v) => [String(v.video_id), v.title || v.video_id]));

  container.innerHTML = `
    ${renderAnalyticsKpis(k)}
    ${renderAnalyticsActiveByDay(byDay)}
    ${renderAnalyticsActiveByWeek(byWeek)}
    ${renderAnalyticsFunnel(funnel)}
    ${renderAnalyticsRetention(retention)}
    ${renderAnalyticsTopScreens(topScreens)}
    ${renderAnalyticsFeatures(features)}
    ${renderAnalyticsVideos(videos)}
    ${renderAnalyticsSteps(steps, videoTitleMap)}
    ${renderAnalyticsSearches(searches)}
    ${renderAnalyticsByLevel(byLevel)}
    ${renderAnalyticsDevices(devices)}
    ${renderAnalyticsHeatmap(heatmap)}
    ${renderAnalyticsErrors(errors)}
    ${renderAnalyticsPeopleSection(people)}
  `;

  bindAnalyticsBodyEvents(container, people);
}

function renderAnalyticsKpis(k) {
  const neverUsed = Number(k.people_never_used) || 0;
  const withAccount = Number(k.people_with_account) || 0;
  return `
    <section class="section">
      <div class="section-head"><div><h2>Resumen</h2><p>Indicadores principales del rango seleccionado.</p></div></div>
      <div class="analytics-kpi-grid">
        <article class="surface-card analytics-kpi"><span>Personas activas</span><strong>${escapeHtml(analyticsFormatNum(k.active_users))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Sesiones</span><strong>${escapeHtml(analyticsFormatNum(k.sessions))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Minutos por sesión</span><strong>${escapeHtml(analyticsFormatNum(k.avg_session_minutes, 1))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Activos hoy / 7 días / 30 días</span><strong>${escapeHtml(analyticsFormatNum(k.dau))} / ${escapeHtml(analyticsFormatNum(k.wau))} / ${escapeHtml(analyticsFormatNum(k.mau))}</strong></article>
        <article class="surface-card analytics-kpi">
          <span>Con cuenta que nunca entraron</span>
          <strong>${escapeHtml(analyticsFormatNum(neverUsed))} <small>de ${escapeHtml(analyticsFormatNum(withAccount))}</small></strong>
          ${neverUsed > 0 ? '<button class="analytics-kpi-link" type="button" data-analytics-filter-never>Ver quiénes son ↓</button>' : ''}
        </article>
        <article class="surface-card analytics-kpi"><span>Videos abiertos</span><strong>${escapeHtml(analyticsFormatNum(k.video_opens))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Videos terminados</span><strong>${escapeHtml(analyticsFormatNum(k.video_completes))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Ingresos</span><strong>${escapeHtml(analyticsFormatNum(k.logins))}</strong></article>
        <article class="surface-card analytics-kpi"><span>Pagos registrados por el equipo</span><strong>${escapeHtml(analyticsFormatNum(k.payments_registered))}</strong></article>
      </div>
    </section>
  `;
}

function renderAnalyticsActiveByDay(rows) {
  const maxUsers = Math.max(1, ...rows.map((r) => Number(r.users) || 0));
  return `
    <section class="section">
      <div class="section-head"><div><h2>Activos por día</h2><p>Personas activas cada día; pasa el cursor o toca una barra para ver sesiones.</p></div></div>
      ${rows.length ? `
        <div class="surface-card analytics-chart-scroll">
          <div class="analytics-bars" role="list">
            ${rows.map((row) => {
              const users = Number(row.users) || 0;
              const sessions = Number(row.sessions) || 0;
              const pct = Math.max(4, Math.round((users / maxUsers) * 100));
              const tip = `${formatShortDate(row.day)}: ${users} persona${users === 1 ? '' : 's'} · ${sessions} sesi${sessions === 1 ? 'ón' : 'ones'}`;
              return `
                <div class="analytics-bar-col" role="listitem" title="${escapeHtml(tip)}" tabindex="0" aria-label="${escapeHtml(tip)}">
                  <span class="analytics-bar-val">${escapeHtml(users)}</span>
                  <div class="analytics-bar-track"><div class="analytics-bar-fill" style="height:${pct}%"></div></div>
                  <span class="analytics-bar-label">${escapeHtml(formatShortDate(row.day))}</span>
                </div>`;
            }).join('')}
          </div>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsActiveByWeek(rows) {
  const weekMap = new Map();
  for (const r of rows) {
    const w = r.week || '';
    if (!weekMap.has(w)) weekMap.set(w, { week: w, student: 0, teacher: 0, admin: 0, guardian: 0, total: 0 });
    const entry = weekMap.get(w);
    const val = Number(r.users) || 0;
    if (entry[r.role] !== undefined) entry[r.role] += val;
    entry.total += val;
  }
  const weeks = [...weekMap.values()].sort((a, b) => a.week.localeCompare(b.week));
  const maxTotal = Math.max(1, ...weeks.map((w) => w.total));
  const roleOrder = [
    ['student', 'Alumno'],
    ['teacher', 'Maestro'],
    ['admin', 'Administración'],
    ['guardian', 'Encargado']
  ];
  return `
    <section class="section">
      <div class="section-head"><div><h2>Activos por semana y rol</h2><p>Personas activas cada semana (empieza lunes) separadas por rol.</p></div></div>
      ${weeks.length ? `
        <div class="surface-card">
          <div class="analytics-legend">
            ${roleOrder.map(([key, label]) => `<span><i class="analytics-dot analytics-dot--${key}"></i>${escapeHtml(label)}</span>`).join('')}
          </div>
          <div class="analytics-chart-scroll">
            <div class="analytics-bars analytics-bars--stacked" role="list">
              ${weeks.map((w) => {
                const totalPct = Math.max(6, Math.round((w.total / maxTotal) * 100));
                const tip = `${formatShortDate(w.week)}: ${roleOrder.map(([k, l]) => `${l} ${w[k]}`).join(' · ')}`;
                return `
                  <div class="analytics-bar-col" role="listitem" title="${escapeHtml(tip)}" tabindex="0" aria-label="${escapeHtml(tip)}">
                    <span class="analytics-bar-val">${escapeHtml(w.total)}</span>
                    <div class="analytics-bar-track">
                      <div class="analytics-bar-stack" style="height:${totalPct}%">
                        ${roleOrder.map(([k]) => (w[k] ? `<div class="analytics-stack-seg analytics-stack-seg--${k}" style="flex:${w[k]}"></div>` : '')).join('')}
                      </div>
                    </div>
                    <span class="analytics-bar-label">${escapeHtml(formatShortDate(w.week))}</span>
                  </div>`;
              }).join('')}
            </div>
          </div>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsFunnel(rows) {
  const first = Math.max(1, Number(rows[0]?.users) || 0);
  const stepNames = {
    app_open: 'Entra a la app',
    catalog: 'Abre los videos',
    video_open: 'Abre un video',
    video_complete: 'Termina un video'
  };
  return `
    <section class="section">
      <div class="section-head"><div><h2>Embudo</h2><p>Recorrido en orden: cada paso cuenta solo si ocurrió después del anterior.</p></div></div>
      ${rows.length && Number(rows[0]?.users) > 0 ? `
        <div class="surface-card analytics-funnel">
          ${rows.map((row, idx) => {
            const users = Number(row.users) || 0;
            const pctOfFirst = Math.round((users / first) * 100);
            const prevUsers = idx > 0 ? Number(rows[idx - 1]?.users) || 0 : users;
            const dropPct = idx > 0 && prevUsers > 0 ? Math.round(((prevUsers - users) / prevUsers) * 100) : 0;
            const label = stepNames[row.step] || row.step;
            return `
              <div class="analytics-funnel-row">
                <div class="analytics-funnel-head">
                  <strong>${idx + 1}. ${escapeHtml(label)}</strong>
                  <span>${escapeHtml(analyticsFormatNum(users))} (${pctOfFirst}%)${idx > 0 && dropPct > 0 ? ` · <em class="analytics-drop">-${dropPct}%</em>` : ''}</span>
                </div>
                <div class="analytics-hbar-track"><div class="analytics-hbar-fill" style="width:${Math.max(users ? 3 : 0, pctOfFirst)}%"></div></div>
              </div>`;
          }).join('')}
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsRetention(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Retención semanal</h2><p>Porcentaje de cada cohorte semanal que volvió a entrar en semanas siguientes.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table analytics-retention-table">
            <thead>
              <tr>
                <th scope="col">Cohorte</th>
                <th scope="col">Personas</th>
                ${[0, 1, 2, 3, 4, 5, 6, 7].map((w) => `<th scope="col">Semana ${w}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((row) => {
                const size = Number(row.size) || 0;
                const weeks = Array.isArray(row.weeks) ? row.weeks : [];
                return `
                  <tr>
                    <td>${escapeHtml(analyticsFormatCohort(row.cohort))}</td>
                    <td>${escapeHtml(size)}</td>
                    ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                      const val = weeks[i];
                      if (val == null || size <= 0) return '<td class="analytics-ret-empty"></td>';
                      const pct = Math.round((Number(val) / size) * 100);
                      const mix = Math.round(Math.min(85, 8 + pct * 0.72));
                      const textClass = pct >= 55 ? ' is-strong' : '';
                      return `<td class="analytics-ret-cell${textClass}" style="background:color-mix(in srgb, var(--red) ${mix}%, transparent)" title="${escapeHtml(`${val} de ${size}`)}">${pct}%</td>`;
                    }).join('')}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsTopScreens(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Pantallas más vistas</h2><p>Vistas, personas y tiempo promedio antes del siguiente paso.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Pantalla</th><th scope="col">Vistas</th><th scope="col">Personas</th><th scope="col">Tiempo promedio</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>${escapeHtml(analyticsRouteLabel(r.route))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.views))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                  <td>${escapeHtml(analyticsFormatDuration(r.avg_seconds))}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsFeatures(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Funciones más usadas</h2><p>Acciones realizadas en la app y el catálogo, separadas por rol.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Función</th><th scope="col">Rol</th><th scope="col">Veces</th><th scope="col">Personas</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>${escapeHtml(analyticsEventLabel(r.event))}</td>
                  <td>${escapeHtml(analyticsRoleLabel(r.role))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.count))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsVideos(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Videos</h2><p>Aperturas, finalización, cobertura promedio, pasos vistos y retención por hitos (25 / 50 / 75 / 90%).</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Video</th>
                <th scope="col">Aperturas</th>
                <th scope="col">Personas</th>
                <th scope="col">Terminados</th>
                <th scope="col">% visto</th>
                <th scope="col">% de pasos vistos</th>
                <th scope="col">Minutos vistos</th>
                <th scope="col">Hitos 25·50·75·90</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((v) => {
                const opens = Number(v.opens) || 0;
                const completes = Number(v.completes) || 0;
                const compPct = opens ? Math.round((completes / opens) * 100) : 0;
                const maxPct = v.avg_max_pct != null ? `${Math.round(Number(v.avg_max_pct))}%` : '—';
                const stepsPct = v.avg_steps_seen_pct != null ? `${Math.round(Number(v.avg_steps_seen_pct))}%` : '';
                const base = Math.max(1, opens, Number(v.p25) || 0);
                const milestones = [
                  ['25%', Number(v.p25) || 0],
                  ['50%', Number(v.p50) || 0],
                  ['75%', Number(v.p75) || 0],
                  ['90%', Number(v.p90) || 0]
                ];
                return `
                  <tr>
                    <td>${escapeHtml(v.title || v.video_id || '—')}</td>
                    <td>${escapeHtml(analyticsFormatNum(opens))}</td>
                    <td>${escapeHtml(analyticsFormatNum(v.users))}</td>
                    <td>${escapeHtml(analyticsFormatNum(completes))} (${compPct}%)</td>
                    <td>${escapeHtml(maxPct)}</td>
                    <td>${escapeHtml(stepsPct)}</td>
                    <td>${escapeHtml(analyticsFormatNum(v.watched_minutes, 1))}</td>
                    <td>
                      <div class="analytics-mini-bars" title="${escapeHtml(milestones.map(([l, n]) => `${l}: ${n}`).join(' · '))}">
                        ${milestones.map(([l, n]) => `<span class="analytics-mini-bar" style="height:${Math.max(10, Math.round((n / base) * 100))}%" aria-label="${escapeHtml(`${l}: ${n}`)}"></span>`).join('')}
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsSteps(rows, videoTitleMap) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Pasos más buscados</h2><p>Pasos a los que más saltaron o pusieron en repetición.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Paso</th><th scope="col">Video</th><th scope="col">Saltos</th><th scope="col">Repeticiones</th><th scope="col">Personas</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>${escapeHtml(r.step_name || '—')}</td>
                  <td>${escapeHtml(videoTitleMap.get(String(r.video_id)) || r.video_id || '—')}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.jumps))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.repeats))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
      <p class="payment-meta analytics-note">Además de los saltos, cada video cuenta qué pasos se reprodujeron (columna “% de pasos vistos” en Videos).</p>
    </section>
  `;
}

function renderAnalyticsSearches(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Búsquedas</h2><p>Términos escritos en el buscador del catálogo de videos.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Búsqueda</th><th scope="col">Veces</th><th scope="col">Sin resultados</th><th scope="col">Personas</th></tr></thead>
            <tbody>
              ${rows.map((r) => {
                const zero = Number(r.zero_results) || 0;
                return `
                  <tr class="${zero > 0 ? 'analytics-row-zero' : ''}">
                    <td>
                      <strong>${escapeHtml(r.query || '—')}</strong>
                      ${zero > 0 ? '<small class="analytics-zero-note">Nadie encontró nada: ¿falta un video o el paso tiene otro nombre?</small>' : ''}
                    </td>
                    <td>${escapeHtml(analyticsFormatNum(r.count))}</td>
                    <td>${escapeHtml(analyticsFormatNum(zero))}</td>
                    <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsByLevel(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Por nivel</h2><p>Uso de alumnos agrupado por nivel.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Nivel</th><th scope="col">Personas</th><th scope="col">Sesiones</th><th scope="col">Videos abiertos</th><th scope="col">Videos terminados</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td>${escapeHtml(r.level || 'Sin nivel')}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.sessions))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.video_opens))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.video_completes))}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsDevices(rows) {
  if (!rows.length) {
    return `
      <section class="section">
        <div class="section-head"><div><h2>Dispositivos</h2><p>Tipo de dispositivo, sistema operativo y app instalada frente a navegador.</p></div></div>
        ${analyticsEmpty()}
      </section>
    `;
  }
  const typeTotals = { mobile: 0, tablet: 0, desktop: 0 };
  const osTotals = { iOS: 0, Android: 0, otros: 0 };
  const modeTotals = { pwa: 0, browser: 0 };
  for (const r of rows) {
    const s = Number(r.sessions) || 0;
    if (r.device_type === 'mobile') typeTotals.mobile += s;
    else if (r.device_type === 'tablet') typeTotals.tablet += s;
    else typeTotals.desktop += s;
    if (r.os === 'iOS') osTotals.iOS += s;
    else if (r.os === 'Android') osTotals.Android += s;
    else osTotals.otros += s;
    if (r.pwa) modeTotals.pwa += s;
    else modeTotals.browser += s;
  }
  const renderGroup = (title, items) => {
    const sum = Math.max(1, items.reduce((acc, [, v]) => acc + v, 0));
    return `
      <article class="surface-card analytics-device-card">
        <h3>${escapeHtml(title)}</h3>
        ${items.map(([label, val]) => {
          const pct = Math.round((val / sum) * 100);
          return `
            <div class="analytics-device-row">
              <div class="analytics-funnel-head"><span>${escapeHtml(label)}</span><strong>${escapeHtml(analyticsFormatNum(val))} (${pct}%)</strong></div>
              <div class="analytics-hbar-track"><div class="analytics-hbar-fill" style="width:${Math.max(val ? 3 : 0, pct)}%"></div></div>
            </div>`;
        }).join('')}
      </article>`;
  };
  return `
    <section class="section">
      <div class="section-head"><div><h2>Dispositivos</h2><p>Sesiones según dispositivo, sistema operativo y forma de acceso.</p></div></div>
      <div class="analytics-device-grid">
        ${renderGroup('Tipo de dispositivo', [['Móvil', typeTotals.mobile], ['Tablet', typeTotals.tablet], ['Computadora', typeTotals.desktop]])}
        ${renderGroup('Sistema operativo', [['iOS', osTotals.iOS], ['Android', osTotals.Android], ['Otros', osTotals.otros]])}
        ${renderGroup('Forma de acceso', [['App instalada', modeTotals.pwa], ['Navegador', modeTotals.browser]])}
      </div>
    </section>
  `;
}

function renderAnalyticsHeatmap(rows) {
  const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const grid = new Map();
  let maxVal = 0;
  for (const r of rows) {
    const val = Number(r.sessions) || 0;
    grid.set(`${r.dow}-${r.hour}`, val);
    if (val > maxVal) maxVal = val;
  }
  return `
    <section class="section">
      <div class="section-head"><div><h2>Horario de uso</h2><p>Sesiones por día y hora de Guatemala (0 a 23 h).</p></div></div>
      ${rows.length && maxVal > 0 ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="analytics-heatmap">
            <thead>
              <tr>
                <th scope="col">Día</th>
                ${Array.from({ length: 24 }, (_, h) => `<th scope="col">${h}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${days.map((dayName, idx) => {
                const dow = idx + 1;
                return `
                  <tr>
                    <th scope="row">${dayName}</th>
                    ${Array.from({ length: 24 }, (_, h) => {
                      const val = grid.get(`${dow}-${h}`) || 0;
                      const mix = val ? Math.round(Math.min(90, 12 + (val / maxVal) * 78)) : 0;
                      const style = val ? `background:color-mix(in srgb, var(--red) ${mix}%, transparent)` : '';
                      return `<td style="${style}" title="${escapeHtml(`${dayName} ${String(h).padStart(2, '0')}:00 — ${val} sesi${val === 1 ? 'ón' : 'ones'}`)}">${val || ''}</td>`;
                    }).join('')}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function renderAnalyticsErrors(rows) {
  return `
    <section class="section">
      <div class="section-head"><div><h2>Errores</h2><p>Errores de JavaScript registrados en dispositivos de los usuarios.</p></div></div>
      ${rows.length ? `
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead><tr><th scope="col">Mensaje</th><th scope="col">Veces</th><th scope="col">Personas</th><th scope="col">Última vez</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td><code>${escapeHtml(r.message || 'Error')}</code></td>
                  <td>${escapeHtml(analyticsFormatNum(r.count))}</td>
                  <td>${escapeHtml(analyticsFormatNum(r.users))}</td>
                  <td>${escapeHtml(r.last ? formatShortDate(r.last) : '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : analyticsEmpty('Sin errores en este rango.')}
    </section>
  `;
}

function filterAnalyticsPeople(people) {
  const q = analyticsUi.peopleSearch.trim().toLowerCase();
  return [...people]
    .filter((p) => {
      if (analyticsUi.onlyNeverUsed && !(p.has_account && !p.last_seen)) return false;
      if (!q) return true;
      return `${p.name || ''} ${p.card_number || ''}`.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (!a.last_seen && !b.last_seen) return (a.name || '').localeCompare(b.name || '', 'es');
      if (!a.last_seen) return 1;
      if (!b.last_seen) return -1;
      return String(b.last_seen).localeCompare(String(a.last_seen));
    });
}

function renderAnalyticsPeopleRows(people) {
  const list = filterAnalyticsPeople(people);
  if (!list.length) {
    return `<tr><td colspan="9" class="payment-meta" style="text-align:center;padding:18px">No hay personas que coincidan con el filtro.</td></tr>`;
  }
  return list.map((p) => `
    <tr class="analytics-person-row" data-analytics-person="${escapeHtml(p.id)}" tabindex="0" role="button" aria-label="Ver línea de tiempo de ${escapeHtml(p.name || 'persona')}">
      <td><strong>${escapeHtml(p.name || 'Sin nombre')}</strong></td>
      <td>${escapeHtml(analyticsRoleLabel(p.role))}</td>
      <td>${escapeHtml(p.level || '—')}</td>
      <td>${escapeHtml(p.card_number || '—')}</td>
      <td>${escapeHtml(analyticsFormatRelative(p.last_seen))}</td>
      <td>${escapeHtml(analyticsFormatNum(p.sessions))}</td>
      <td>${escapeHtml(analyticsFormatNum(p.active_days))}</td>
      <td>${escapeHtml(analyticsFormatNum(p.video_opens))}</td>
      <td>${escapeHtml(analyticsFormatNum(p.video_completes))}</td>
    </tr>`).join('');
}

function renderAnalyticsPeopleSection(people) {
  return `
    <section class="section" id="analyticsPeopleSection">
      <div class="section-head">
        <div><h2>Personas</h2><p>Toca una fila para ver su línea de tiempo detallada.</p></div>
        <span class="tag">${escapeHtml(people.length)}</span>
      </div>
      ${people.length ? `
        <div class="analytics-people-bar">
          <input class="input" type="search" id="analyticsPeopleSearch" value="${escapeHtml(analyticsUi.peopleSearch)}" placeholder="Buscar por nombre o carné" aria-label="Buscar persona por nombre o carné" />
          <button class="filter-chip ${analyticsUi.onlyNeverUsed ? 'is-active' : ''}" type="button" id="analyticsNeverUsedToggle" aria-pressed="${analyticsUi.onlyNeverUsed}">Nunca entraron</button>
        </div>
        <div class="table-wrap analytics-table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col">Rol</th>
                <th scope="col">Nivel</th>
                <th scope="col">Carné</th>
                <th scope="col">Última vez</th>
                <th scope="col">Sesiones</th>
                <th scope="col">Días activos</th>
                <th scope="col">Videos abiertos</th>
                <th scope="col">Videos terminados</th>
              </tr>
            </thead>
            <tbody id="analyticsPeopleTbody">
              ${renderAnalyticsPeopleRows(people)}
            </tbody>
          </table>
        </div>` : analyticsEmpty()}
    </section>
  `;
}

function bindAnalyticsBodyEvents(container, people) {
  container.querySelector('[data-analytics-filter-never]')?.addEventListener('click', () => {
    analyticsUi.onlyNeverUsed = true;
    const toggle = container.querySelector('#analyticsNeverUsedToggle');
    if (toggle) {
      toggle.classList.add('is-active');
      toggle.setAttribute('aria-pressed', 'true');
    }
    const tbody = container.querySelector('#analyticsPeopleTbody');
    if (tbody) tbody.innerHTML = renderAnalyticsPeopleRows(people);
    container.querySelector('#analyticsPeopleSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  container.querySelector('#analyticsPeopleSearch')?.addEventListener('input', (e) => {
    analyticsUi.peopleSearch = e.currentTarget.value;
    const tbody = container.querySelector('#analyticsPeopleTbody');
    if (tbody) tbody.innerHTML = renderAnalyticsPeopleRows(people);
  });

  container.querySelector('#analyticsNeverUsedToggle')?.addEventListener('click', (e) => {
    analyticsUi.onlyNeverUsed = !analyticsUi.onlyNeverUsed;
    e.currentTarget.classList.toggle('is-active', analyticsUi.onlyNeverUsed);
    e.currentTarget.setAttribute('aria-pressed', String(analyticsUi.onlyNeverUsed));
    const tbody = container.querySelector('#analyticsPeopleTbody');
    if (tbody) tbody.innerHTML = renderAnalyticsPeopleRows(people);
  });

  const openFromRow = (row) => {
    const id = row?.dataset?.analyticsPerson;
    if (!id) return;
    const person = people.find((p) => String(p.id) === String(id));
    if (person) openAnalyticsPersonModal(person);
  };

  container.querySelector('#analyticsPeopleTbody')?.addEventListener('click', (e) => {
    openFromRow(e.target.closest('[data-analytics-person]'));
  });
  container.querySelector('#analyticsPeopleTbody')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const row = e.target.closest('[data-analytics-person]');
      if (row) {
        e.preventDefault();
        openFromRow(row);
      }
    }
  });
}

function formatAnalyticsPropsSummary(ev) {
  const p = ev.props || {};
  const parts = [];
  if (ev.event === 'screen_view' && ev.route) parts.push(analyticsRouteLabel(ev.route));
  if (p.title) parts.push(p.title);
  if (p.step_name) parts.push(`Paso: ${p.step_name}`);
  if (p.query) parts.push(`«${p.query}»`);
  if (p.max_pct != null) parts.push(`${Math.round(Number(p.max_pct))}% visto`);
  else if (p.milestone != null) parts.push(`${p.milestone}%`);
  if (p.watched_seconds != null) parts.push(analyticsFormatDuration(p.watched_seconds));
  if (p.amount != null) parts.push(`Q ${formatAmount(p.amount)}`);
  if (p.concept) parts.push(p.concept);
  if (p.from) parts.push(p.from);
  if (p.message) parts.push(p.message);
  return parts.join(' · ');
}

async function openAnalyticsPersonModal(person) {
  const subtitle = [analyticsRoleLabel(person.role), person.level, person.card_number].filter(Boolean).join(' · ');
  openModal({
    title: person.name || 'Línea de tiempo',
    eyebrow: subtitle || 'Uso de la app',
    body: '<div id="analyticsPersonTimeline" class="analytics-timeline"><p class="payment-meta">Cargando línea de tiempo…</p></div>'
  });

  try {
    const events = await fetchAnalyticsPerson(person.id, 300);
    const target = document.querySelector('#analyticsPersonTimeline');
    if (!target) return;
    if (!Array.isArray(events) || !events.length) {
      target.innerHTML = analyticsEmpty('Todavía no hay actividad registrada para esta persona.');
      return;
    }
    const groups = [];
    const bySession = new Map();
    for (const ev of events) {
      const sid = ev.session_id || 'sin-sesion';
      if (!bySession.has(sid)) {
        const g = { sid, date: ev.at ?? ev.occurred_at, items: [] };
        bySession.set(sid, g);
        groups.push(g);
      }
      bySession.get(sid).items.push(ev);
    }
    target.innerHTML = groups.map((g) => `
      <article class="surface-card analytics-session-group">
        <p class="eyebrow">Sesión · ${escapeHtml(g.date ? formatShortDate(g.date) : '—')}</p>
        <ul class="analytics-timeline-list">
          ${g.items.map((ev) => {
            const detail = formatAnalyticsPropsSummary(ev);
            return `
              <li>
                <span class="analytics-tl-time">${escapeHtml(analyticsFormatTimeGT(ev.at ?? ev.occurred_at))}</span>
                <span class="analytics-tl-body"><strong>${escapeHtml(analyticsEventLabel(ev.event))}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</span>
              </li>`;
          }).join('')}
        </ul>
      </article>`).join('');
  } catch (err) {
    const target = document.querySelector('#analyticsPersonTimeline');
    if (target) target.innerHTML = `<div class="empty-state">${escapeHtml(analyticsErrorText(err))}</div>`;
  }
}

document.addEventListener('click', (event) => {
  const link = event.target?.closest?.('a[href^="../index.html"]');
  if (!link) return;
  const href = link.getAttribute('href') || '';
  const from = href.includes('#subir-video') ? 'subir_video'
    : href.includes('#video=') ? 'video_sugerido'
    : link.classList.contains('nav-item--videos') ? 'nav'
    : 'inicio';
  track('videos_link_click', { from });
}, true);

// ==============================================================================
// COMENTARIOS DE ALUMNOS (migración 018)
// Nunca registrar eventos en analítica (017) ni escribir el texto en console.log.
// ==============================================================================
function feedbackUuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function feedbackTopicLabel(topic) {
  const found = FEEDBACK_TOPICS.find(([key]) => key === topic);
  return found ? found[1] : (topic || 'Otro');
}

function feedbackRoleWord(role) {
  if (role === 'teacher') return 'maestro';
  if (role === 'guardian') return 'encargado';
  if (role === 'admin') return 'administración';
  return 'alumno';
}

function feedbackRoleTitle(role) {
  if (role === 'teacher') return 'Maestro';
  if (role === 'guardian') return 'Encargado';
  if (role === 'admin') return 'Administración';
  return 'Alumno';
}

function feedbackStarsMarkup(rating) {
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) return '';
  return `<span class="feedback-star-display" aria-label="${n} de 5 estrellas">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}

function feedbackCard() {
  if (!FEEDBACK_ENABLED || activeRole === 'admin' || studentPreviewId) return '';
  return `
    <section class="section">
      <article class="surface-card feedback-card">
        <p class="eyebrow">Tu opinión</p>
        <h2>¿Cómo vamos?</h2>
        <p class="payment-meta">Cuéntanos qué te gusta y qué podemos mejorar de las clases, los maestros, los videos o la app. Lo lee la administración de In Motion.</p>
        <div class="feedback-card-actions">
          <button class="button button--red button--small" type="button" data-open-feedback>Enviar un comentario</button>
          ${myFeedback.length > 0 ? `<button class="text-button" type="button" data-open-my-feedback>Mis comentarios (${escapeHtml(myFeedback.length)})</button>` : ''}
        </div>
      </article>
    </section>`;
}

function feedbackReplyNotice() {
  if (!FEEDBACK_ENABLED || activeRole === 'admin' || studentPreviewId) return '';
  const unseen = myFeedback.filter((item) => item.reply && !item.reply_seen_at).length;
  if (!unseen) return '';
  return `
    <section class="section">
      <article class="surface-card feedback-reply-notice">
        <p class="eyebrow">Respuesta de la academia</p>
        <h2>${unseen === 1 ? 'La academia respondió tu comentario' : `La academia respondió ${escapeHtml(unseen)} comentarios`}</h2>
        <div class="feedback-card-actions">
          <button class="button button--red button--small" type="button" data-open-my-feedback>Ver respuesta</button>
        </div>
      </article>
    </section>`;
}

function feedbackClassOptionLabel(item, includeTeacher) {
  const day = WEEKDAY_SHORT[item.weekday] || item.day || '';
  const base = `${day} ${item.time} · ${item.name}`.trim();
  return includeTeacher && item.teacher ? `${base} · ${item.teacher}` : base;
}

function feedbackClassOptionsHtml(topic) {
  const includeTeacher = topic === 'maestros';
  const all = Array.isArray(classData) ? classData : [];
  const optionHtml = (item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(feedbackClassOptionLabel(item, includeTeacher))}</option>`;
  let primary = [];
  if (activeRole === 'student') primary = classesForStudent(currentStudent()?.id) || [];
  else if (activeRole === 'teacher') primary = teacherClasses() || [];
  const primaryIds = new Set(primary.map((item) => item.id));
  const others = all.filter((item) => !primaryIds.has(item.id));
  let html = '<option value="">No es de una clase en particular</option>';
  if (primary.length) {
    html += `<optgroup label="Tus clases">${primary.map(optionHtml).join('')}</optgroup>`;
    if (others.length) html += `<optgroup label="Otras clases">${others.map(optionHtml).join('')}</optgroup>`;
  } else {
    html += all.map(optionHtml).join('');
  }
  return html;
}

function updateFeedbackClassField(form) {
  if (!form) return;
  const wrap = form.querySelector('[data-feedback-class-wrap]');
  const select = form.querySelector('select[name="class_id"]');
  const topic = form.querySelector('input[name="topic"]:checked')?.value || '';
  if (!wrap || !select) return;
  const show = topic === 'clases' || topic === 'maestros';
  wrap.hidden = !show;
  if (!show) {
    select.value = '';
    return;
  }
  const prev = select.value;
  select.innerHTML = feedbackClassOptionsHtml(topic);
  if (prev && [...select.options].some((opt) => opt.value === prev)) select.value = prev;
}

function openFeedbackModal() {
  feedbackClientId = feedbackUuid();
  const roleWord = feedbackRoleWord(activeRole);
  openModal({
    title: 'Enviar un comentario',
    eyebrow: 'Tu opinión',
    body: `
      <form id="feedbackForm" class="modal-form" novalidate>
        <div class="field">
          <span>¿Sobre qué es?</span>
          <div class="feedback-topics" role="radiogroup" aria-label="¿Sobre qué es?">
            ${FEEDBACK_TOPICS.map(([key, label]) => `
              <label class="feedback-topic-chip">
                <input type="radio" name="topic" value="${escapeHtml(key)}" />
                <span>${escapeHtml(label)}</span>
              </label>`).join('')}
          </div>
        </div>
        <label class="field" data-feedback-class-wrap hidden>
          <span>¿Qué clase? (opcional)</span>
          <select class="input" name="class_id">${feedbackClassOptionsHtml('')}</select>
        </label>
        <div class="field">
          <span>¿Cómo calificas tu experiencia? (opcional)</span>
          <div class="feedback-stars-row">
            <div class="feedback-stars" role="radiogroup" aria-label="Calificación de 1 a 5">
              ${[5, 4, 3, 2, 1].map((n) => `
                <input type="radio" id="feedbackRating${n}" name="rating" value="${n}" />
                <label for="feedbackRating${n}" aria-label="${n} de 5" title="${n} de 5">★</label>`).join('')}
            </div>
            <button class="text-button" type="button" data-clear-rating>Quitar calificación</button>
          </div>
        </div>
        <label class="field">
          <span>Tu comentario</span>
          <textarea class="input" name="message" maxlength="1000" rows="5" placeholder="¿Qué te gustó? ¿Qué cambiarías?"></textarea>
          <div class="feedback-char-count" id="feedbackCharCount">0 / 1000</div>
        </label>
        <div class="field">
          <label class="feedback-anon-check">
            <input type="checkbox" name="anonymous" />
            <span><strong>Enviar sin mi nombre</strong></span>
          </label>
          <p class="payment-meta feedback-anon-help">La academia no verá tu nombre ni tu carné, solo que eres ${escapeHtml(roleWord)} y la clase si la elegiste. Así no te podrá responder, y tu comentario le llega al día siguiente.</p>
        </div>
        <p class="payment-meta" id="feedbackMessage" role="status"></p>
        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          <button class="button button--red" type="submit">Enviar comentario</button>
        </div>
      </form>
    `
  });
}

function clearFeedbackRating() {
  const form = elements.modalLayer.querySelector('#feedbackForm');
  if (!form) return;
  form.querySelectorAll('input[name="rating"]').forEach((input) => { input.checked = false; });
}

async function handleFeedbackSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const msgEl = form.querySelector('#feedbackMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const topic = form.querySelector('input[name="topic"]:checked')?.value || '';
  const classId = form.querySelector('select[name="class_id"]')?.value || '';
  const rating = form.querySelector('input[name="rating"]:checked')?.value || '';
  const rawMessage = String(form.querySelector('textarea[name="message"]')?.value || '');
  const anonymous = Boolean(form.querySelector('input[name="anonymous"]')?.checked);

  if (msgEl) {
    msgEl.style.color = 'var(--red)';
    msgEl.textContent = '';
  }
  if (!topic) {
    if (msgEl) msgEl.textContent = 'Elige sobre qué es tu comentario.';
    form.querySelector('input[name="topic"]')?.focus();
    return;
  }
  if (rawMessage.trim().length < 3) {
    if (msgEl) msgEl.textContent = 'Escribe tu comentario (al menos unas palabras).';
    form.querySelector('textarea[name="message"]')?.focus();
    return;
  }

  if (!isSupabaseConnected) {
    closeModal();
    showToast('Demostración', 'En la demostración el comentario no se envía.');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando…';
  }
  try {
    await submitFeedback({
      clientId: feedbackClientId,
      topic,
      message: rawMessage.trim(),
      rating: rating ? Number(rating) : null,
      classId: classId || null,
      anonymous
    });
    closeModal();
    showToast('¡Gracias!', anonymous
      ? 'Tu comentario anónimo le llegará a la academia mañana.'
      : 'Tu comentario le llegó a la academia. Si te responden, lo verás aquí en tu Inicio.');
    if (!anonymous) {
      myFeedback = (await fetchMyFeedback()) || myFeedback;
    }
    renderAndFocus();
  } catch (err) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enviar comentario';
    }
    if (msgEl) msgEl.textContent = friendlyError(err, 'No se pudo enviar. Revisa tu conexión e intenta de nuevo.');
  }
}

function feedbackUserStatusLabel(status) {
  if (status === 'leido') return 'Leído por la academia';
  if (status === 'resuelto') return 'Resuelto';
  return 'Enviado';
}

async function openMyFeedbackModal() {
  const listHtml = myFeedback.length
    ? `<div class="feedback-list">${myFeedback.map((item) => `
        <article class="surface-card feedback-item">
          <div class="feedback-item-head">
            <span class="tag">${escapeHtml(feedbackTopicLabel(item.topic))}</span>
            ${feedbackStarsMarkup(item.rating)}
            <span>${escapeHtml(formatShortDateLocal(item.created_at))}</span>
            <span class="tag">${escapeHtml(feedbackUserStatusLabel(item.status))}</span>
          </div>
          <p class="feedback-item-message">${escapeHtml(item.message)}</p>
          ${item.reply ? `
            <div class="feedback-reply">
              <p class="feedback-reply-head">Respuesta de la academia · ${escapeHtml(item.replied_at ? formatShortDateLocal(item.replied_at) : '')}</p>
              <p class="feedback-reply-body">${escapeHtml(item.reply)}</p>
            </div>` : ''}
        </article>`).join('')}</div>`
    : '<div class="empty-state">Todavía no has enviado comentarios con tu nombre.</div>';

  openModal({
    title: 'Mis comentarios',
    eyebrow: 'Tu opinión',
    body: `
      ${listHtml}
      <div class="feedback-modal-footer">
        <p class="payment-meta">Los comentarios anónimos no aparecen aquí.</p>
        <button class="button button--red button--small" type="button" data-open-feedback>Enviar otro comentario</button>
      </div>
    `
  });

  const hasUnseen = myFeedback.some((item) => item.reply && !item.reply_seen_at);
  if (isSupabaseConnected && hasUnseen) {
    await markFeedbackRepliesSeen();
    const nowIso = new Date().toISOString();
    myFeedback = myFeedback.map((item) => (item.reply && !item.reply_seen_at ? { ...item, reply_seen_at: nowIso } : item));
    renderApp();
  }
}


function renderAdminFeedback() {
  if (!isSupabaseConnected || DEMO_MODE) {
    return `
      <header class="page-heading">
        <div>
          <p class="eyebrow">Administración</p>
          <h1>Comentarios</h1>
          <p>Lo que alumnos, encargados y maestros le dicen a la academia.</p>
        </div>
      </header>
      <div class="empty-state"><strong>Sin datos en demostración</strong>Los comentarios solo funcionan con datos reales.</div>
    `;
  }

  const key = JSON.stringify({ ...feedbackFilter, limit: feedbackLimit });
  const fresh = feedbackInbox && feedbackInboxKey === key && (Date.now() - feedbackInboxAt) < 60000;
  if (!fresh) queueMicrotask(() => loadFeedbackInbox());

  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Administración</p>
        <h1>Comentarios</h1>
        <p>Lo que alumnos, encargados y maestros le dicen a la academia.</p>
      </div>
    </header>
    <div id="feedbackInboxBody">${fresh ? feedbackInboxMarkup(feedbackInbox) : '<div class="empty-state">Cargando…</div>'}</div>
  `;
}

async function loadFeedbackInbox() {
  if (!isSupabaseConnected || DEMO_MODE || activeRole !== 'admin' || activeRoute !== 'comentarios') return;
  const body = document.querySelector('#feedbackInboxBody');
  if (!body) return;
  const key = JSON.stringify({ ...feedbackFilter, limit: feedbackLimit });
  body.innerHTML = '<div class="empty-state">Cargando…</div>';
  try {
    const result = await fetchFeedbackInbox({ ...feedbackFilter, limit: feedbackLimit });
    feedbackInbox = result;
    feedbackInboxAt = Date.now();
    feedbackInboxKey = key;
    if (result?.counts) feedbackCounts = result.counts;
    const currentBody = document.querySelector('#feedbackInboxBody');
    if (currentBody) currentBody.innerHTML = feedbackInboxMarkup(result);
  } catch (err) {
    const currentBody = document.querySelector('#feedbackInboxBody');
    if (currentBody) {
      const text = err?.missingMigration ? 'Falta ejecutar la migración 018 en Supabase.' : friendlyError(err, 'No se pudieron cargar los comentarios.');
      currentBody.innerHTML = `<div class="empty-state"><strong>No se pudo cargar</strong>${escapeHtml(text)}</div>`;
    }
  }
}

function feedbackInboxItemMarkup(item) {
  const dateLabel = item.anonymous ? formatShortDateLocal(item.created_at) : formatDateTime(item.created_at);
  const roleLabel = feedbackRoleTitle(item.author_role);
  const who = item.anonymous
    ? `Anónimo · ${roleLabel}`
    : [item.author_name || 'Sin nombre', item.card_number, item.author_level, roleLabel].filter(Boolean).join(' · ');
  const classParts = item.class_name
    ? [WEEKDAY_SHORT[item.class_weekday] ? `${WEEKDAY_SHORT[item.class_weekday]} ${item.class_time || ''}`.trim() : (item.class_time || ''), item.class_name, item.class_teacher].filter(Boolean).join(' · ')
    : '';
  const waUrl = !item.anonymous && item.author_phone
    ? buildWhatsAppUrl(item.author_phone, `Hola ${item.author_name || ''}, te escribimos de In Motion por tu comentario en la app.`)
    : '';
  return `
    <article class="surface-card feedback-item">
      <div class="feedback-item-head">
        <span class="tag">${escapeHtml(feedbackTopicLabel(item.topic))}</span>
        ${feedbackStarsMarkup(item.rating)}
        <span>${escapeHtml(dateLabel)}</span>
        <span class="tag">${escapeHtml(FEEDBACK_STATUS_LABELS[item.status] || item.status)}</span>
      </div>
      <p class="feedback-item-who">${escapeHtml(who)}</p>
      ${classParts ? `<p class="feedback-item-class">Clase: ${escapeHtml(classParts)}</p>` : ''}
      <p class="feedback-item-message">${escapeHtml(item.message)}</p>
      ${item.reply ? `
        <div class="feedback-reply">
          <p class="feedback-reply-head">Respondió ${escapeHtml(item.replied_by_name || 'Administración')} · ${escapeHtml(item.replied_at ? formatDateTime(item.replied_at) : '')}</p>
          <p class="feedback-reply-body">${escapeHtml(item.reply)}</p>
          ${item.reply_seen_at ? '<p class="feedback-reply-seen">La persona ya la vio</p>' : ''}
        </div>` : ''}
      <div class="feedback-item-actions">
        ${item.status === 'nuevo' ? `<button class="button button--light button--small" type="button" data-feedback-set="leido" data-feedback-id="${escapeHtml(item.id)}">Marcar leído</button>` : ''}
        ${item.status !== 'resuelto' ? `<button class="button button--light button--small" type="button" data-feedback-set="resuelto" data-feedback-id="${escapeHtml(item.id)}">Resolver</button>` : ''}
        ${item.status === 'resuelto' || item.status === 'leido' ? `<button class="button button--light button--small" type="button" data-feedback-set="nuevo" data-feedback-id="${escapeHtml(item.id)}">Volver a nuevo</button>` : ''}
        ${!item.anonymous ? `<button class="button button--red button--small" type="button" data-feedback-reply data-feedback-id="${escapeHtml(item.id)}">${item.reply ? 'Editar respuesta' : 'Responder'}</button>` : ''}
        ${waUrl ? `<a class="button button--light button--small" href="${escapeHtml(waUrl)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      </div>
    </article>`;
}

function feedbackInboxMarkup(data) {
  const counts = data?.counts || { nuevo: 0, leido: 0, resuelto: 0, total: 0 };
  const rating = data?.rating_30d || { avg: null, count: 0 };
  const byTopic = data?.by_topic || {};
  const items = Array.isArray(data?.items) ? data.items : [];
  const filteredTotal = Number(data?.filtered_total) || items.length;
  const tabs = [
    ['nuevo', `Nuevos (${counts.nuevo || 0})`],
    ['leido', `Leídos (${counts.leido || 0})`],
    ['resuelto', `Resueltos (${counts.resuelto || 0})`],
    ['', `Todos (${counts.total || 0})`]
  ];
  const emptyText = feedbackFilter.status === 'nuevo' && !feedbackFilter.topic
    ? 'No hay comentarios nuevos.'
    : 'No hay comentarios con este filtro.';

  return `
    <div class="feedback-summary-grid">
      <article class="surface-card feedback-summary-card">
        <span>Nuevos</span>
        <strong>${escapeHtml(counts.nuevo || 0)}</strong>
      </article>
      <article class="surface-card feedback-summary-card">
        <span>Calificación de los últimos 30 días</span>
        ${Number(rating.count) > 0
          ? `<strong>★ ${escapeHtml(Number(rating.avg).toFixed(1))}</strong><small>de ${escapeHtml(rating.count)} calificaci${Number(rating.count) === 1 ? 'ón' : 'ones'}</small>`
          : '<strong>Sin calificaciones</strong>'}
      </article>
      <article class="surface-card feedback-summary-card">
        <span>Total recibidos</span>
        <strong>${escapeHtml(counts.total || 0)}</strong>
      </article>
    </div>
    <div class="feedback-filters-bar">
      <div class="feedback-status-tabs" role="group" aria-label="Filtrar por estado">
        ${tabs.map(([val, label]) => {
          const active = (feedbackFilter.status || '') === val;
          return `<button class="filter-chip ${active ? 'is-active' : ''}" type="button" data-feedback-status="${escapeHtml(val)}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
        }).join('')}
      </div>
      <select class="input feedback-topic-select" data-feedback-topic aria-label="Filtrar por tema">
        <option value="" ${!feedbackFilter.topic ? 'selected' : ''}>Todos los temas</option>
        ${FEEDBACK_TOPICS.map(([key, label]) => {
          const openCount = Number(byTopic[key]) || 0;
          const text = openCount > 0 ? `${label} (${openCount})` : label;
          return `<option value="${escapeHtml(key)}" ${feedbackFilter.topic === key ? 'selected' : ''}>${escapeHtml(text)}</option>`;
        }).join('')}
      </select>
    </div>
    ${items.length
      ? `<div class="feedback-list">${items.map(feedbackInboxItemMarkup).join('')}</div>`
      : `<div class="empty-state">${escapeHtml(emptyText)}</div>`}
    ${items.length < filteredTotal
      ? '<div class="feedback-more-wrap"><button class="button button--light button--small" type="button" data-feedback-more>Ver más</button></div>'
      : ''}
  `;
}

async function handleFeedbackStatusChange(button) {
  const id = button.dataset.feedbackId;
  const status = button.dataset.feedbackSet;
  if (!id || !status) return;
  button.disabled = true;
  try {
    await updateFeedback({ id, status });
    feedbackInboxAt = 0;
    showToast('Guardado.', '');
    await loadFeedbackInbox();
  } catch (err) {
    button.disabled = false;
    showToast('No se guardó', friendlyError(err));
  }
}

function openFeedbackReplyModal(id) {
  const item = (feedbackInbox?.items || []).find((entry) => String(entry.id) === String(id));
  if (!item || item.anonymous) return;
  openModal({
    title: 'Responder comentario',
    eyebrow: 'Comentarios',
    body: `
      <div class="feedback-quote">${escapeHtml(item.message)}</div>
      <form id="feedbackReplyForm" class="modal-form" data-feedback-id="${escapeHtml(item.id)}" novalidate>
        <label class="field">
          <span>Respuesta</span>
          <textarea class="input" name="reply" maxlength="1000" rows="5" placeholder="Escribe tu respuesta…">${escapeHtml(item.reply || '')}</textarea>
        </label>
        <p class="payment-meta">Le aparece a la persona en su Inicio de la app.</p>
        <p class="payment-meta" id="feedbackReplyMessage" role="status"></p>
        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Cancelar</button>
          ${item.reply ? `<button class="button button--light" type="button" data-feedback-clear-reply data-feedback-id="${escapeHtml(item.id)}">Borrar respuesta</button>` : ''}
          <button class="button button--red" type="submit">Enviar respuesta</button>
        </div>
      </form>
    `
  });
}

async function handleFeedbackReplySubmit(event) {
  event.preventDefault();
  const form = event.target;
  const id = form.dataset.feedbackId;
  const msgEl = form.querySelector('#feedbackReplyMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const reply = String(form.querySelector('textarea[name="reply"]')?.value || '').trim();
  if (msgEl) {
    msgEl.style.color = 'var(--red)';
    msgEl.textContent = '';
  }
  if (!reply) {
    if (msgEl) msgEl.textContent = 'Escribe la respuesta.';
    form.querySelector('textarea[name="reply"]')?.focus();
    return;
  }
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Enviando…';
  }
  try {
    await updateFeedback({ id, reply });
    feedbackInboxAt = 0;
    closeModal();
    showToast('Respuesta enviada.', '');
    await loadFeedbackInbox();
  } catch (err) {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Enviar respuesta';
    }
    if (msgEl) msgEl.textContent = friendlyError(err, 'No se pudo enviar la respuesta.');
  }
}

async function handleFeedbackClearReply(button) {
  const id = button.dataset.feedbackId;
  if (!id) return;
  button.disabled = true;
  try {
    await updateFeedback({ id, reply: '' });
    feedbackInboxAt = 0;
    closeModal();
    showToast('Guardado.', '');
    await loadFeedbackInbox();
  } catch (err) {
    button.disabled = false;
    showToast('No se guardó', friendlyError(err));
  }
}

initSessionAndBoot();

// ==============================================================================
// ENCUESTA DE ALUMNOS (migración 020)
// Anónima: nunca registrar eventos en analítica (017) ni escribir respuestas en console.log.
// ==============================================================================
function surveyLaterKey() {
  return `inmotion_survey_later_${SURVEY.id}_${authenticatedUser?.id || 'demo'}`;
}

function surveyPostponed() {
  try {
    return Number(localStorage.getItem(surveyLaterKey())) > Date.now();
  } catch {
    return false;
  }
}

function postponeSurvey() {
  try {
    localStorage.setItem(surveyLaterKey(), String(Date.now() + SURVEY_LATER_DAYS * 86400000));
  } catch {}
  surveyOpen = false;
  renderAndFocus();
  showToast('Sin problema', `Te lo recordamos en ${SURVEY_LATER_DAYS} días.`);
}

function surveyCard() {
  if (!surveyOpen || activeRole !== 'student' || studentPreviewId || surveyPostponed()) return '';
  return `
    <section class="section">
      <article class="surface-card survey-card">
        <p class="eyebrow">Encuesta · 1 minuto</p>
        <h2>${escapeHtml(SURVEY.title)}</h2>
        <p class="payment-meta">Cuéntanos qué quieres bailar, a qué hora y qué mejorarías. Es anónima.</p>
        <div class="feedback-card-actions">
          <button class="button button--red button--small" type="button" data-open-survey>Contestar</button>
          <button class="text-button" type="button" data-survey-later>Ahora no</button>
        </div>
      </article>
    </section>`;
}

function surveyQuestionVisible(question) {
  if (!question.showIf) return true;
  const [parent, option] = question.showIf;
  return (surveyDraft[parent] || []).includes(option);
}

function surveyFieldMarkup(question) {
  const value = surveyDraft[question.id];
  const name = `survey_${question.id}`;
  if (question.type === 'text') {
    const attrs = `class="input" name="${name}" maxlength="${question.max}" aria-label="${escapeHtml(question.label)}"`;
    return question.long
      ? `<textarea ${attrs} rows="3" placeholder="Opcional">${escapeHtml(value || '')}</textarea>`
      : `<input type="text" ${attrs} value="${escapeHtml(value || '')}" />`;
  }
  const scale = question.type === 'scale';
  const options = scale
    ? Array.from({ length: question.max + 1 }, (_, n) => [String(n), String(n)])
    : question.options;
  const chosen = scale ? [String(value ?? '')] : (value || []);
  const inputType = scale || question.max === 1 ? 'radio' : 'checkbox';
  return `
    <div class="feedback-topics ${scale ? 'survey-scale' : ''}">
      ${options.map(([key, label]) => `
        <label class="feedback-topic-chip">
          <input type="${inputType}" name="${name}" value="${escapeHtml(key)}" ${chosen.includes(key) ? 'checked' : ''} />
          <span>${escapeHtml(label)}</span>
        </label>`).join('')}
    </div>`;
}

function openSurveyModal() {
  let number = 0;
  openModal({
    title: SURVEY.title,
    eyebrow: 'Encuesta anónima',
    body: `
      <form id="surveyForm" class="modal-form survey-form" novalidate>
        <p class="payment-meta">Puedes saltarte lo que no quieras contestar. La academia ve los resultados de todos juntos, sin tu nombre. Se contesta una sola vez.</p>
        ${SURVEY.questions.map((question) => {
          if (!question.sub) number += 1;
          return `
            <fieldset class="survey-question ${question.sub ? 'is-sub' : ''}" data-survey-question="${question.id}" ${surveyQuestionVisible(question) ? '' : 'hidden'}>
              <legend>${question.sub ? '' : `${number}. `}${escapeHtml(question.label)}</legend>
              ${question.help ? `<p class="payment-meta">${escapeHtml(question.help)}</p>` : ''}
              ${surveyFieldMarkup(question)}
            </fieldset>`;
        }).join('')}
        <p class="payment-meta">En los textos, no escribas tu nombre si quieres seguir en anónimo. Si necesitas que te respondan, usa «¿Cómo vamos?» en tu Inicio.</p>
        <p class="survey-message" id="surveyMessage" role="status"></p>
        <div class="form-actions">
          <button class="button button--light" type="button" data-close-modal>Seguir después</button>
          <button class="button button--red" type="submit">Enviar respuestas</button>
        </div>
      </form>`
  });
}

// Guarda cada cambio en memoria: si se cierra el diálogo sin enviar, no se pierde lo marcado.
function handleSurveyInput(input) {
  const question = SURVEY.questions.find((entry) => `survey_${entry.id}` === input.name);
  if (!question) return;
  const form = input.closest('#surveyForm');
  const message = form.querySelector('#surveyMessage');
  message.textContent = '';
  if (question.type === 'text') {
    surveyDraft[question.id] = input.value;
    return;
  }
  if (question.type === 'scale') {
    surveyDraft[question.id] = Number(input.value);
    return;
  }
  const checked = [...form.querySelectorAll(`input[name="${input.name}"]:checked`)].map((item) => item.value);
  if (checked.length > question.max) {
    input.checked = false;
    showToast(`Máximo ${question.max}`, 'Quita una opción para elegir otra.');
    return;
  }
  surveyDraft[question.id] = checked;
  SURVEY.questions.filter((entry) => entry.showIf?.[0] === question.id).forEach((entry) => {
    form.querySelector(`[data-survey-question="${entry.id}"]`).hidden = !surveyQuestionVisible(entry);
  });
}

function surveyAnswers() {
  const answers = {};
  SURVEY.questions.filter(surveyQuestionVisible).forEach(({ id, type }) => {
    const value = type === 'text' ? String(surveyDraft[id] || '').trim() : surveyDraft[id];
    if (type === 'scale' ? Number.isInteger(value) : value?.length) answers[id] = value;
  });
  return answers;
}

async function handleSurveySubmit(event) {
  event.preventDefault();
  const form = event.target;
  const message = form.querySelector('#surveyMessage');
  const submitBtn = form.querySelector('button[type="submit"]');
  const answers = surveyAnswers();
  if (!Object.keys(answers).length) {
    message.textContent = 'Contesta al menos una pregunta.';
    return;
  }
  if (!isSupabaseConnected) {
    closeModal();
    showToast('Demostración', 'En la demostración la encuesta no se envía.');
    return;
  }
  submitBtn.disabled = true;
  submitBtn.textContent = 'Enviando…';
  try {
    const result = await submitSurvey(SURVEY.id, answers);
    surveyOpen = false;
    surveyDraft = {};
    closeModal();
    renderAndFocus();
    showToast('¡Gracias!', result?.duplicate ? 'Ya teníamos tus respuestas.' : 'Tus respuestas nos ayudan a planear el 2027.');
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Enviar respuestas';
    message.textContent = friendlyError(err, 'No se pudo enviar. Revisa tu conexión e intenta de nuevo.');
  }
}

// Resultados ficticios para `?demo`.
const SURVEY_DEMO_RESULTS = {
  opens_at: '2026-12-22T00:00:00-06:00', closes_at: '2027-01-19T00:00:00-06:00',
  total: 24, min: 5, ready: true, students: 60,
  answered: { baile: 24, dias: 22, horario: 22, ritmo: 23, actividades: 20, app: 18, recomienda: 21 },
  counts: {
    baile: { salsa: 11, bachata: 15, bachata_sensual: 13, salsa_cubana: 6, pachanga: 4, merengue: 3, lady_style: 7, urbano: 2, kpop: 1, otro: 2 },
    dias: { lunes: 12, martes: 14, miercoles: 13, jueves: 15, viernes: 5, sabado: 9, domingo: 2 },
    horario: { manana: 2, mediodia: 1, tarde: 4, noche: 17, noche_tarde: 12 },
    ritmo: { lento: 3, bien: 17, rapido: 3 },
    actividades: { talleres: 14, sociales: 16, presentaciones: 6, privadas: 5, salidas: 11 },
    app: { videos: 9, horarios: 5, pagos: 3, musica: 4, avisos: 7, otra: 1, nada: 4 }
  },
  recommend: { avg: 8.7, promoters: 13, passives: 6, detractors: 2 },
  texts: { baile_otro: ['Kizomba', 'Zouk'], cambio: ['Más sociales los viernes.', 'Que los videos salgan el mismo día de la clase.'] }
};

function renderAdminSurvey() {
  if (isSupabaseConnected) queueMicrotask(loadSurveyResults);
  return `
    <header class="page-heading">
      <div>
        <p class="eyebrow">Administración</p>
        <h1>Encuesta</h1>
        <p>${escapeHtml(SURVEY.title)}. Resultados de todos juntos, sin nombres.</p>
      </div>
    </header>
    <div id="surveyResults">${isSupabaseConnected ? '<div class="empty-state">Cargando…</div>' : surveyResultsMarkup(SURVEY_DEMO_RESULTS)}</div>`;
}

async function loadSurveyResults() {
  let html;
  try {
    html = surveyResultsMarkup(await fetchSurveyResults(SURVEY.id));
  } catch (err) {
    html = `<div class="empty-state"><strong>No se pudo cargar</strong>${escapeHtml(friendlyError(err, 'No se pudieron cargar los resultados.'))}</div>`;
  }
  // Si mientras cargaba se cambió de pantalla, el contenedor ya no existe.
  const body = document.querySelector('#surveyResults');
  if (body) body.innerHTML = html;
}

function surveyPeriodText(data) {
  const day = (date) => new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'long', timeZone: 'America/Guatemala' }).format(date);
  const opens = new Date(data.opens_at);
  const lastMoment = new Date(new Date(data.closes_at).getTime() - 1000);
  const now = new Date();
  if (now < opens) return `Abre el ${day(opens)}`;
  return now <= lastMoment ? `Abierta hasta el ${day(lastMoment)}` : `Cerró el ${day(lastMoment)}`;
}

function surveyResultsMarkup(data) {
  const total = Number(data?.total) || 0;
  const students = Number(data?.students) || 0;
  const recommend = data.recommend || {};
  const scored = (recommend.promoters || 0) + (recommend.passives || 0) + (recommend.detractors || 0);
  const summary = `
    <div class="feedback-summary-grid">
      <article class="surface-card feedback-summary-card"><span>Respuestas</span><strong>${escapeHtml(total)}</strong><small>de ${escapeHtml(students)} alumnos con cuenta</small></article>
      <article class="surface-card feedback-summary-card"><span>Nos recomendarían</span><strong>${scored ? `${escapeHtml(Number(recommend.avg).toFixed(1))} de 10` : '—'}</strong><small>promedio</small></article>
      <article class="surface-card feedback-summary-card"><span>Fechas</span><strong>${escapeHtml(surveyPeriodText(data))}</strong></article>
    </div>`;
  if (!data.ready) {
    return `${summary}<div class="empty-state"><strong>Todavía hay pocas respuestas</strong>Los resultados aparecen desde ${escapeHtml(data.min)} respuestas, para que no se pueda adivinar quién contestó qué.</div>`;
  }
  const bars = (rows, base) => `
    <ul class="survey-bars">
      ${rows.map(([label, count]) => {
        const percent = base ? Math.round((count / base) * 100) : 0;
        return `<li><span>${escapeHtml(label)}</span><span class="survey-bar-value">${percent}% <small>(${escapeHtml(count)})</small></span><span class="survey-bar" aria-hidden="true"><i style="width:${percent}%"></i></span></li>`;
      }).join('')}
    </ul>`;
  const blocks = SURVEY.questions.map((question) => {
    let content;
    let base = Number(data.answered?.[question.id]) || 0;
    if (question.type === 'choice') {
      const counts = data.counts?.[question.id] || {};
      const rows = question.options.map(([key, label]) => [label, Number(counts[key]) || 0]);
      // Días, horas y ritmo tienen su propio orden; lo demás va de más a menos votado.
      if (!['dias', 'horario', 'ritmo'].includes(question.id)) rows.sort((a, b) => b[1] - a[1]);
      content = bars(rows, base);
    } else if (question.type === 'scale') {
      content = bars([['9 y 10: nos recomiendan', recommend.promoters || 0], ['7 y 8: contentos', recommend.passives || 0], ['0 a 6: hay que escucharlos', recommend.detractors || 0]], scored);
    } else {
      const items = data.texts?.[question.id] || [];
      if (!items.length) return '';
      base = items.length;
      content = `<ul class="survey-texts">${items.map((text) => `<li>${escapeHtml(text)}</li>`).join('')}</ul>`;
    }
    return `
      <article class="surface-card survey-result">
        <h2>${escapeHtml(question.id === 'horario' ? '¿A qué hora les queda mejor?' : question.label)}</h2>
        <p class="payment-meta">${base === 1 ? '1 persona contestó' : `${escapeHtml(base)} personas contestaron`}${question.type === 'choice' && question.max > 1 ? ' · podían elegir varias' : ''}</p>
        ${content}
      </article>`;
  }).join('');
  return `${summary}<div class="survey-results">${blocks}</div>`;
}
