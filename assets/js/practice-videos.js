/**
 * @file practice-videos.js
 * Los videos oficiales para practicar y a qué grupo de la academia le sirve cada uno.
 *
 * Lo usan el catálogo (app.js) y, de forma opcional, el inicio del alumno en /academia/, que
 * lo carga con import() y sigue funcionando si no está. Por eso este archivo es solo datos y
 * funciones puras: no toca la página ni importa nada.
 */

// Videos oficiales en assets/practica/, servidos por Vercel (no por Supabase, para no gastar
// su cuota). Van en caché un año (vercel.json): si un video cambia, cambia su nombre.
export const PRACTICE_PRESET_RECORDS = [
  {
    id: 'salsa-parejas-lvl3',
    stableId: 'salsa-parejas-lvl3',
    step_name: 'Salsa en Parejas · Principiante Nivel 3',
    style: 'Salsa',
    level: 'Principiante · Nivel 3',
    date: '2026-10-07',
    video_url: './assets/practica/Salsa_parejas_lvl3.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-lvl3.webp',
    tags: ['salsa', 'parejas', 'principiante', 'nivel-3', 'figura', 'giro', 'tiempo-1'],
    notes: 'Combinación en pareja de nivel 3. Usa Modo Espejo para guiar la postura y el brazo del lead/follow.'
  },
  {
    id: 'salsa-parejas-lvl4',
    stableId: 'salsa-parejas-lvl4',
    step_name: 'Salsa en Parejas · Principiante Nivel 4',
    style: 'Salsa',
    level: 'Principiante · Nivel 4',
    date: '2026-10-07',
    video_url: './assets/practica/Salsa_parejas_lvl4.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-lvl4.webp',
    tags: ['salsa', 'parejas', 'principiante', 'nivel-4', 'cruce', 'desplazamiento'],
    notes: 'Combinación de nivel 4 con cambio de mano y contratiempo. Prueba el bucle A-B para pulir el 8-count.'
  },
  {
    id: 'salsa-shine-lvl3',
    stableId: 'salsa-shine-lvl3',
    step_name: 'Salsa Shines (Footwork) · Principiante Nivel 3',
    style: 'Salsa',
    level: 'Principiante · Nivel 3',
    date: '2026-10-07',
    video_url: './assets/practica/Salsa_shine_lvl3.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-shine-lvl3.webp',
    tags: ['salsa', 'shines', 'footwork', 'principiante', 'nivel-3', 'pasos-libres', 'coordinacion'],
    notes: 'Secuencia de pasos libres. Desglosa la pisada a 0.75x y acelera a 1.25x cuando lo tengas dominado.'
  },
  {
    id: 'salsa-shine-lvl4',
    stableId: 'salsa-shine-lvl4',
    step_name: 'Salsa Shines (Footwork) · Principiante Nivel 4',
    style: 'Salsa',
    level: 'Principiante · Nivel 4',
    date: '2026-10-07',
    video_url: './assets/practica/salsa_shine_lvl4.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-shine-lvl4.webp',
    tags: ['salsa', 'shines', 'footwork', 'principiante', 'nivel-4', 'sincopa', 'velocidad', 'estilo'],
    notes: 'Footwork sincopado con velocidad. Usa el modo espejo para coordinar pie izquierdo/derecho.'
  },
  {
    id: 'salsa-shine-lvl0',
    stableId: 'salsa-shine-lvl0',
    step_name: 'Salsa Shines (Footwork) · Principiante Nivel 0',
    style: 'Salsa',
    level: 'Principiante · Nivel 0',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_enchufe.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-shine-lvl0.webp',
    tags: ['salsa', 'shines', 'footwork', 'principiante', 'nivel-0', 'pasos-libres'],
    notes: 'Secuencia de pasos libres (shines) para principiantes nivel 0. Usa el Modo Espejo para coordinar pie izquierdo/derecho y practicar la pisada.'
  },
  {
    id: 'salsa-parejas-lvl0',
    stableId: 'salsa-parejas-lvl0',
    step_name: 'Salsa en Parejas · Principiante Nivel 0',
    style: 'Salsa',
    level: 'Principiante · Nivel 0',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_parejas_lvl0.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-lvl0.webp',
    tags: ['salsa', 'parejas', 'principiante', 'nivel-0', 'basico', 'al-lado', 'tiempo-1'],
    notes: 'Paso básico en pareja (al lado) para principiantes nivel 0. Usa el Modo Espejo para guiar la postura y el marco de brazos del lead/follow.'
  },
  {
    id: 'salsa-shine-principiantes-1',
    stableId: 'salsa-shine-principiantes-1',
    step_name: 'Salsa Shines (Footwork) · Principiante Nivel 1',
    style: 'Salsa',
    level: 'Principiante · Nivel 1',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_shine_principiantes_1.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-shine-principiantes-1.webp',
    tags: ['salsa', 'shines', 'footwork', 'principiante', 'nivel-1', 'pasos-libres'],
    notes: 'Secuencia de pasos libres (shines) para principiantes nivel 1. Usa el Modo Espejo para coordinar la pisada y el conteo de tiempos.'
  },
  {
    id: 'salsa-parejas-principiantes-1',
    stableId: 'salsa-parejas-principiantes-1',
    step_name: 'Salsa en Parejas · Principiante Nivel 1',
    style: 'Salsa',
    level: 'Principiante · Nivel 1',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_parejas_principiantes_1.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-principiantes-1.webp',
    tags: ['salsa', 'parejas', 'principiante', 'nivel-1', 'figura', 'giro'],
    notes: 'Combinación en pareja para principiantes nivel 1. Usa el Modo Espejo para guiar la postura y el brazo del lead/follow.'
  },
  {
    id: 'salsa-parejas-principiantes-2',
    stableId: 'salsa-parejas-principiantes-2',
    step_name: 'Salsa en Parejas · Principiante Nivel 2',
    style: 'Salsa',
    level: 'Principiante · Nivel 2',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_parejas_principiantes_2.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-principiantes-2.webp',
    tags: ['salsa', 'parejas', 'principiante', 'nivel-2', 'figura', 'giro'],
    notes: 'Combinación en pareja para principiantes nivel 2. Usa el Modo Espejo para guiar la postura y el brazo del lead/follow.'
  },
  {
    id: 'salsa-shine-principiantes-2',
    stableId: 'salsa-shine-principiantes-2',
    step_name: 'Salsa Shines (Footwork) · Principiante Nivel 2',
    style: 'Salsa',
    level: 'Principiante · Nivel 2',
    date: '2026-10-13',
    video_url: './assets/practica/Salsa_shine_principiantes_2.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-shine-principiantes-2.webp',
    tags: ['salsa', 'shines', 'footwork', 'principiante', 'nivel-2', 'pasos-libres'],
    notes: 'Secuencia de pasos libres (shines) para principiantes nivel 2. Usa el Modo Espejo para coordinar la pisada y el conteo de tiempos.'
  },
  {
    id: 'salsa-parejas-intermedios-1',
    stableId: 'salsa-parejas-intermedios-1',
    step_name: 'Salsa en Parejas · Intermedio Nivel 1',
    style: 'Salsa',
    level: 'Intermedio · Nivel 1',
    date: '2026-11-24',
    video_url: './assets/practica/Salsa_parejas_intermedios_1.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-intermedios-1-v.webp',
    tags: ['salsa', 'parejas', 'intermedio', 'intermedios', 'nivel-1', 'figura', 'giro'],
    notes: 'Combinaciones en pareja de Intermedios 1. Repite cada paso con la lista de pasos y usa el bucle A-B para pulir la vuelta.'
  }
];


const BEGINNER = (n) => `Principiante · Nivel ${n}`;

// Grupo de clase -> niveles de video: `own` son los de su clase y `review`, repaso. Es el mismo
// reparto de la migración 008 (Nivel 1 va a Principiante 1/2, Nivel 2 a Principiante 3/4,
// Nivel 3 y 4 a Intermedio, Nivel 5 a Avanzado). Todavía no hay videos propios de Avanzado ni
// de Salsa Cubana: al subir uno de otro nivel, se agrega aquí.
const GROUP_VIDEO_LEVELS = {
  princ12: { own: [BEGINNER(1), BEGINNER(2)], review: [BEGINNER(0)] },
  princ34: { own: [BEGINNER(3), BEGINNER(4)], review: [] },
  interm12: { own: ['Intermedio · Nivel 1'], review: [BEGINNER(4)] },
  avanzado: { own: [], review: ['Intermedio · Nivel 1', BEGINNER(4)] },
  'salsa-cubana': { own: [], review: [BEGINNER(0), BEGINNER(1)] }
};
const LEVEL_GROUP = {
  'Nivel 1': 'princ12',
  'Nivel 2': 'princ34',
  'Nivel 3': 'interm12',
  'Nivel 4': 'interm12',
  'Nivel 5': 'avanzado',
  'Sábados': 'salsa-cubana'
};
/**
 * Niveles de video para un alumno, según sus clases y, si no ayudan, su nivel en la ficha.
 * @param {{ level?: string, classIds?: string[] }} student
 * @returns {{ levels: string[], own: string[], exact: boolean }} levels: del más al menos
 *   indicado; own: los de su propio nivel; exact: hay alguno de su nivel
 */
export function videoLevelsFor({ level = '', classIds = [] } = {}) {
  const fromClasses = (classIds || []).map((id) => String(id).replace(/-(lun|mar|mie|jue|vie|sab|dom)$/, ''));
  const known = [...new Set([...fromClasses, LEVEL_GROUP[level]])].map((group) => GROUP_VIDEO_LEVELS[group]).filter(Boolean);
  // Quien va a un grupo por nivel y además a Salsa Cubana ve primero lo de su nivel.
  const group = known.find((item) => item.own.length) || known[0] || { own: [], review: [BEGINNER(0), BEGINNER(1)] };
  return { levels: [...group.own, ...group.review], own: group.own, exact: group.own.length > 0 };
}

/**
 * Los videos para un alumno, del más al menos indicado.
 */
export function recommendedVideos(student, records = PRACTICE_PRESET_RECORDS) {
  const { levels, exact } = videoLevelsFor(student);
  const videos = levels.flatMap((level) => records.filter((record) => record.level === level));
  return { videos, exact };
}
