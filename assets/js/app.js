import { APP_CONFIG } from './config.js';
import { track } from './analytics.js';
import { createAdminPanel } from './admin-panel.js';
import { fetchSheetData } from './data-source.js';
import { buildFilterState, applyFilters, getUniqueFieldValues, getActiveFilters } from './filters.js';
import { renderVideoCards } from './ui-cards.js';
import { createVideoModal } from './ui-modal.js';
import { normalizeVideoRecords, sortVideoRecords } from './video-model.js';
import { getSavedVideos, getRecentVideos } from './storage.js';

const elements = {
  searchInput: document.querySelector('#searchInput'),
  periodFilter: document.querySelector('#periodFilter'),
  styleFilter: document.querySelector('#styleFilter'),
  levelFilter: document.querySelector('#levelFilter'),
  sortOrder: document.querySelector('#sortOrder'),
  clearFiltersBtn: document.querySelector('#clearFiltersBtn'),
  activeFiltersBar: document.querySelector('#activeFiltersBar'),
  cardsGrid: document.querySelector('#cardsGrid'),
  resultsMeta: document.querySelector('#resultsMeta'),
  loadingState: document.querySelector('#loadingState'),
  errorState: document.querySelector('#errorState'),
  errorMessage: document.querySelector('#errorMessage'),
  retryBtn: document.querySelector('#retryBtn'),
  emptyState: document.querySelector('#emptyState'),
  emptyTitle: document.querySelector('#emptyTitle'),
  emptyMessage: document.querySelector('#emptyMessage'),
  emptyClearBtn: document.querySelector('#emptyClearBtn'),
  videoModal: document.querySelector('#videoModal'),
  viewTabs: document.querySelectorAll('.view-tab'),
  badgeCountAll: document.querySelector('#badgeCountAll'),
  badgeCountSaved: document.querySelector('#badgeCountSaved'),
  badgeCountRecent: document.querySelector('#badgeCountRecent')
};

// Videos oficiales alojados en Supabase Storage (Salsa, Principiante niveles 0 a 4)
export const PRACTICE_PRESET_RECORDS = [
  {
    id: 'salsa-parejas-lvl3',
    stableId: 'salsa-parejas-lvl3',
    step_name: 'Salsa en Parejas · Principiante Nivel 3',
    style: 'Salsa',
    level: 'Principiante · Nivel 3',
    date: '2026-10-07',
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_lvl3.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_lvl4.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_shine_lvl3.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/salsa_shine_lvl4.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_enchufe.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_lvl0.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_shine_principiantes_1.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_principiantes_1.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_principiantes_2.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_shine_principiantes_2.mp4',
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
    video_url: 'https://qwjlixqtbcchyiwynfmv.supabase.co/storage/v1/object/public/dance-videos/Salsa_parejas_intermedios_1.mp4',
    thumbnail_url: './assets/thumbnails/thumb-salsa-parejas-intermedios-1.webp',
    tags: ['salsa', 'parejas', 'intermedio', 'intermedios', 'nivel-1', 'figura', 'giro'],
    notes: 'Combinaciones en pareja de Intermedios 1. Repite cada paso con la lista de pasos y usa el bucle A-B para pulir la vuelta.'
  }
];

const state = {
  records: [],
  filtered: [],
  missingColumns: [],
  filters: buildFilterState(),
  sortOrder: 'recent'
};

let currentEmptyAction = null;
let appOpenTracked = false;
let lastTrackedSearch = '';

const modal = createVideoModal(elements.videoModal, {
  getSearchText: () => state.filters.searchText,
  onSaveToggle: (record, isSaved) => {
    track('video_saved', { video_id: record?.stableId || record?.id, saved: Boolean(isSaved) });
    updateBadgesAndTabState();
    if (state.filters.view === 'saved') {
      renderCatalog();
    }
  }
});

const adminPanel = createAdminPanel({
  config: APP_CONFIG,
  onCatalogReload: loadVideos
});

/**
 * @param {boolean} isLoading
 */
function setLoading(isLoading) {
  elements.loadingState.classList.toggle('hidden', !isLoading);
}

/**
 * @param {string} message
 */
function showError(message) {
  elements.errorMessage.textContent = message;
  elements.errorState.classList.remove('hidden');
}

function hideError() {
  elements.errorState.classList.add('hidden');
}

/**
 * @param {{ title: string; message: string; showClearAction: boolean; actionLabel?: string; onAction?: () => void }} options
 */
function showEmptyState({ title, message, showClearAction, actionLabel = 'Limpiar filtros', onAction }) {
  elements.emptyTitle.textContent = title;
  elements.emptyMessage.textContent = message;
  elements.emptyClearBtn.classList.toggle('hidden', !showClearAction);
  elements.emptyClearBtn.textContent = actionLabel;
  currentEmptyAction = onAction || resetFilters;
  elements.emptyState.classList.remove('hidden');
}

function hideEmptyState() {
  elements.emptyState.classList.add('hidden');
}

/**
 * @param {HTMLSelectElement} select
 * @param {string[]} values
 * @param {string} allLabel
 */
function populateSelect(select, values, allLabel) {
  if (!select) return;
  const currentValue = select.value || 'all';
  select.innerHTML = '';

  const allOption = document.createElement('option');
  allOption.value = 'all';
  allOption.textContent = allLabel;
  select.appendChild(allOption);

  values.forEach((value) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  });

  select.value = values.includes(currentValue) ? currentValue : 'all';
}

function updateBadgesAndTabState() {
  const savedIds = new Set(getSavedVideos());
  const recentIds = new Set(getRecentVideos());

  const savedCount = state.records.filter((r) => savedIds.has(r.stableId) || savedIds.has(r.id)).length;
  const recentCount = state.records.filter((r) => recentIds.has(r.stableId) || recentIds.has(r.id)).length;

  if (elements.badgeCountAll) elements.badgeCountAll.textContent = String(state.records.length);
  if (elements.badgeCountSaved) elements.badgeCountSaved.textContent = String(savedCount);
  if (elements.badgeCountRecent) elements.badgeCountRecent.textContent = String(recentCount);

  elements.viewTabs?.forEach((tab) => {
    const viewName = tab.getAttribute('data-view');
    const isActive = viewName === state.filters.view;
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    if (isActive) {
      tab.className =
        'view-tab inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold text-white transition bg-primary shadow-glow';
    } else {
      tab.className =
        'view-tab inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-300 transition hover:text-white bg-transparent';
    }
  });
}

function updateResultsMeta() {
  const total = state.records.length;
  const showing = state.filtered.length;

  if (total === 0) {
    elements.resultsMeta.textContent = 'Aún no se han cargado videos.';
    return;
  }

  let scopeLabel = 'videos';
  if (state.filters.view === 'saved') scopeLabel = 'guardados';
  if (state.filters.view === 'recent') scopeLabel = 'vistos recientemente';

  const scopeTotal = state.filters.view === 'saved'
    ? state.records.filter(r => getSavedVideos().includes(r.stableId || r.id)).length
    : state.filters.view === 'recent'
      ? state.records.filter(r => getRecentVideos().includes(r.stableId || r.id)).length
      : total;
  const baseText = `Mostrando ${showing} de ${scopeTotal} ${scopeLabel}`;

  if (state.missingColumns.length > 0) {
    elements.resultsMeta.textContent = `${baseText} (Columnas faltantes: ${state.missingColumns.join(', ')})`;
    return;
  }

  elements.resultsMeta.textContent = baseText;
}

function renderActiveFilterChips() {
  if (!elements.activeFiltersBar) return;
  elements.activeFiltersBar.innerHTML = '';

  const activeFilters = getActiveFilters(state.filters);
  if (activeFilters.length === 0) {
    elements.activeFiltersBar.classList.add('hidden');
    return;
  }
  elements.activeFiltersBar.classList.remove('hidden');

  const fragment = document.createDocumentFragment();

  activeFilters.forEach(({ key, label }) => {
    const chip = document.createElement('span');
    chip.className =
      'inline-flex items-center gap-1.5 rounded-full bg-primary/15 border border-primary/30 px-3 py-1 text-xs font-medium text-white';

    const text = document.createElement('span');
    text.textContent = label;
    chip.appendChild(text);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'text-slate-400 hover:text-white transition-colors focus:outline-none ml-0.5';
    removeBtn.setAttribute('aria-label', `Quitar filtro ${label}`);
    removeBtn.innerHTML = '<span class="material-symbols-outlined text-sm">close</span>';

    removeBtn.addEventListener('click', () => {
      if (key === 'searchText') {
        state.filters.searchText = '';
        elements.searchInput.value = '';
      } else if (key === 'period') {
        state.filters.period = 'all';
        if (elements.periodFilter) elements.periodFilter.value = 'all';
      } else if (key === 'style') {
        state.filters.style = 'all';
        if (elements.styleFilter) elements.styleFilter.value = 'all';
      } else if (key === 'level') {
        state.filters.level = 'all';
        if (elements.levelFilter) elements.levelFilter.value = 'all';
      }
      renderCatalog();
    });

    chip.appendChild(removeBtn);
    fragment.appendChild(chip);
  });

  elements.activeFiltersBar.appendChild(fragment);
}

function renderCatalog() {
  const savedList = getSavedVideos();
  const recentList = getRecentVideos();

  const filtered = applyFilters(state.records, state.filters, {
    savedIds: savedList,
    recentIds: recentList
  });

  if (state.filters.view === 'recent') {
    state.filtered = filtered;
  } else {
    state.filtered = sortVideoRecords(filtered, state.sortOrder);
  }

  hideError();
  hideEmptyState();
  updateBadgesAndTabState();
  renderActiveFilterChips();

  if (state.records.length === 0) {
    renderVideoCards({ container: elements.cardsGrid, records: [], onCardClick: () => { } });
    updateResultsMeta();
    showEmptyState({
      title: 'No hay videos disponibles aún',
      message: 'La hoja no devolvió filas. Agrega entradas a tu hoja y actualiza, o verifica la pestaña seleccionada (gid).',
      showClearAction: false
    });
    return;
  }

  if (state.filtered.length === 0) {
    renderVideoCards({ container: elements.cardsGrid, records: [], onCardClick: () => { } });
    updateResultsMeta();

    const activeChips = getActiveFilters(state.filters);
    if (state.filters.view === 'saved' && activeChips.length === 0) {
      showEmptyState({
        title: 'No tienes videos guardados',
        message: 'Pulsa el icono de marcador en cualquier tarjeta o en el reproductor para tener tus pasos favoritos a mano.',
        showClearAction: true,
        actionLabel: 'Ver todos los videos',
        onAction: () => setView('all')
      });
    } else if (state.filters.view === 'recent' && activeChips.length === 0) {
      showEmptyState({
        title: 'No has abierto videos recientemente',
        message: 'Los videos que reproduzcas aparecerán aquí para que retomes tu práctica cómodamente.',
        showClearAction: true,
        actionLabel: 'Ver todos los videos',
        onAction: () => setView('all')
      });
    } else {
      showEmptyState({
        title: 'No se encontraron videos',
        message: 'Intenta con otro término de búsqueda o limpia los filtros de fecha, estilo o nivel.',
        showClearAction: true,
        actionLabel: 'Limpiar filtros',
        onAction: resetFilters
      });
    }
    return;
  }

  renderVideoCards({
    container: elements.cardsGrid,
    records: state.filtered,
    onCardClick: (record) => modal.open(record, state.filtered),
    onSaveToggle: (record, isSaved) => {
      track('video_saved', { video_id: record?.stableId || record?.id, saved: Boolean(isSaved) });
      updateBadgesAndTabState();
      if (state.filters.view === 'saved') {
        renderCatalog();
      }
    }
  });

  updateResultsMeta();
}

function setView(view) {
  state.filters.view = view;
  track('catalog_tab', { view });
  renderCatalog();
}

function resetFilters() {
  state.filters.searchText = '';
  state.filters.period = 'all';
  state.filters.style = 'all';
  state.filters.level = 'all';
  state.sortOrder = 'recent';
  lastTrackedSearch = '';

  if (elements.searchInput) elements.searchInput.value = '';
  if (elements.periodFilter) elements.periodFilter.value = 'all';
  if (elements.styleFilter) elements.styleFilter.value = 'all';
  if (elements.levelFilter) elements.levelFilter.value = 'all';
  if (elements.sortOrder) elements.sortOrder.value = 'recent';

  renderCatalog();
}

/**
 * @returns {Promise<void>}
 */
async function loadVideos() {
  setLoading(true);
  hideError();
  hideEmptyState();

  try {
    // Usar exclusivamente los videos de salsa de PRACTICE_PRESET_RECORDS
    state.records = [...PRACTICE_PRESET_RECORDS];
    state.missingColumns = [];
    adminPanel.syncRecords(state.records);

    populateSelect(elements.styleFilter, getUniqueFieldValues(state.records, 'style'), 'Todos los estilos');
    populateSelect(elements.levelFilter, getUniqueFieldValues(state.records, 'level'), 'Todos los niveles');

    renderCatalog();
    if (!appOpenTracked) {
      appOpenTracked = true;
      track('app_open', { load_ms: Math.round(performance.now()), videos: state.records.length });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error desconocido al cargar los videos.';
    showError(message);
    updateResultsMeta();
  } finally {
    setLoading(false);
  }
}

/**
 * @param {(...args: any[]) => void} callback
 * @param {number} waitMs
 * @returns {(...args: any[]) => void}
 */
function debounce(callback, waitMs) {
  let timeoutId;

  return (...args) => {
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => callback(...args), waitMs);
  };
}

function bindEvents() {
  elements.searchInput?.addEventListener(
    'input',
    debounce((event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      state.filters.searchText = target.value;
      renderCatalog();
    }, 150)
  );

  elements.searchInput?.addEventListener(
    'input',
    debounce((event) => {
      const target = /** @type {HTMLInputElement} */ (event.target);
      const query = target.value.trim().toLowerCase().slice(0, 60);
      if (!query || query === lastTrackedSearch) return;
      lastTrackedSearch = query;
      track('catalog_search', { query, results_count: state.filtered.length });
    }, 1500)
  );

  elements.periodFilter?.addEventListener('change', (event) => {
    const target = /** @type {HTMLSelectElement} */ (event.target);
    state.filters.period = target.value;
    renderCatalog();
    track('catalog_filter', { key: 'period', value: target.value });
  });

  elements.styleFilter?.addEventListener('change', (event) => {
    const target = /** @type {HTMLSelectElement} */ (event.target);
    state.filters.style = target.value;
    renderCatalog();
    track('catalog_filter', { key: 'style', value: target.value });
  });

  elements.levelFilter?.addEventListener('change', (event) => {
    const target = /** @type {HTMLSelectElement} */ (event.target);
    state.filters.level = target.value;
    renderCatalog();
    track('catalog_filter', { key: 'level', value: target.value });
  });

  elements.sortOrder?.addEventListener('change', (event) => {
    const target = /** @type {HTMLSelectElement} */ (event.target);
    state.sortOrder = target.value;
    renderCatalog();
    track('catalog_filter', { key: 'sort', value: target.value });
  });

  const staffToolsSection = document.getElementById('staffToolsSection');
  staffToolsSection?.addEventListener('toggle', () => {
    if (staffToolsSection.open) track('upload_panel_opened');
  });
  // Si el panel ya viene abierto al cargar, el evento toggle no se dispara.
  if (staffToolsSection?.open) track('upload_panel_opened');

  elements.viewTabs?.forEach((tab) => {
    tab.addEventListener('click', () => {
      const view = tab.getAttribute('data-view') || 'all';
      setView(view);
    });
  });

  elements.clearFiltersBtn?.addEventListener('click', resetFilters);
  elements.emptyClearBtn?.addEventListener('click', () => {
    if (typeof currentEmptyAction === 'function') {
      currentEmptyAction();
    } else {
      resetFilters();
    }
  });
  elements.retryBtn?.addEventListener('click', loadVideos);

  window.addEventListener('catalog-storage-updated', () => {
    updateBadgesAndTabState();
    // Sincronizar las tarjetas también cuando se guarda desde el reproductor.
    renderCatalog();
  });
}

function init() {
  bindEvents();
  void adminPanel.init();
  void loadVideos();
}

init();

