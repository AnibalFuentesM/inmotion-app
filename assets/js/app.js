import { APP_CONFIG } from './config.js';
import { track } from './analytics.js';
import { createAdminPanel } from './admin-panel.js';
import { buildFilterState, applyFilters, getUniqueFieldValues, getActiveFilters } from './filters.js';
import { renderVideoCards, shortLevel, shortTitle, stepCountLabel, thumbnailFor } from './ui-cards.js';
import { createVideoModal } from './ui-modal.js';
import { sortVideoRecords } from './video-model.js';
import { getSavedVideos, getRecentVideos } from './storage.js';
import { PRACTICE_PRESET_RECORDS, videoLevelsFor, recommendedVideos } from './practice-videos.js';

const elements = {
  searchInput: document.querySelector('#searchInput'),
  periodFilter: document.querySelector('#periodFilter'),
  styleFilter: document.querySelector('#styleFilter'),
  levelChips: document.querySelector('#levelChips'),
  filtersToggle: document.querySelector('#filtersToggle'),
  filtersForm: document.querySelector('#filtersForm'),
  sortOrder: document.querySelector('#sortOrder'),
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
  featured: document.querySelector('#featured'),
  featuredImage: document.querySelector('#featuredImage'),
  featuredWhen: document.querySelector('#featuredWhen'),
  featuredTitle: document.querySelector('#featuredTitle'),
  featuredMeta: document.querySelector('#featuredMeta'),
  featuredPlay: document.querySelector('#featuredPlay'),
  featuredUpload: document.querySelector('#featuredUpload'),
  viewTabs: document.querySelectorAll('.view-tab'),
  badgeCountAll: document.querySelector('#badgeCountAll'),
  badgeCountSaved: document.querySelector('#badgeCountSaved'),
  badgeCountRecent: document.querySelector('#badgeCountRecent')
};

const state = {
  records: [],
  filtered: [],
  missingColumns: [],
  filters: buildFilterState(),
  sortOrder: 'recent'
};

// Nivel y clases del alumno, para abrir con lo suyo. Lo deja la academia al entrar
// (rememberStudentForCatalog en academy.js) y lo borra al cerrar sesión.
const student = (() => {
  try {
    return JSON.parse(localStorage.getItem('inmotion_catalog_student') || 'null');
  } catch {
    return null;
  }
})();
const myLevels = student ? videoLevelsFor(student).own : [];

let featuredRecord = null;
let currentEmptyAction = null;
let appOpenTracked = false;
let lastTrackedSearch = '';

const modal = createVideoModal(elements.videoModal, {
  getSearchText: () => state.filters.searchText,
  onSaveToggle: (record, isSaved) => {
    track('video_saved', { video_id: record?.stableId || record?.id, saved: Boolean(isSaved) });
    updateBadgesAndTabState();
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
function showEmptyState({ title, message, showClearAction, actionLabel = 'Quitar filtros', onAction }) {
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
    tab.setAttribute('aria-pressed', String(isActive));
    tab.classList.toggle('is-active', isActive);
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

  // El nivel ya se ve marcado en su fila de botones.
  const activeFilters = getActiveFilters(state.filters).filter(({ key }) => key !== 'level');
  if (activeFilters.length === 0) {
    elements.activeFiltersBar.classList.add('hidden');
    return;
  }
  elements.activeFiltersBar.classList.remove('hidden');

  const fragment = document.createDocumentFragment();

  activeFilters.forEach(({ key, label }) => {
    const chip = document.createElement('span');
    chip.append(label);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.setAttribute('aria-label', `Quitar filtro ${label}`);
    removeBtn.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">close</span>';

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
      }
      renderCatalog();
    });

    chip.appendChild(removeBtn);
    fragment.appendChild(chip);
  });

  elements.activeFiltersBar.appendChild(fragment);
}

// Un botón por nivel que tenga videos; el suyo va primero.
function renderLevelChips() {
  if (!elements.levelChips) return;
  const available = getUniqueFieldValues(state.records, 'level').sort(byLevel);
  const mine = myLevels.filter((level) => available.includes(level));
  const ordered = ['all', ...mine, ...available.filter((level) => !mine.includes(level))];
  elements.levelChips.replaceChildren(...ordered.map((level) => {
    const chip = document.createElement('button');
    const active = state.filters.level === level;
    chip.type = 'button';
    chip.className = `level-chip${active ? ' is-active' : ''}${mine.includes(level) ? ' is-mine' : ''}`;
    chip.dataset.level = level;
    chip.setAttribute('aria-pressed', String(active));
    chip.textContent = level === 'all' ? 'Todos los niveles' : shortLevel(level);
    return chip;
  }));
}

// Principiante antes que Intermedio y Avanzado, y dentro de cada uno por número.
const LEVEL_ORDER = ['Principiante', 'Intermedio', 'Avanzado'];
function byLevel(a, b) {
  const rank = (level) => {
    const index = LEVEL_ORDER.findIndex((name) => level.startsWith(name));
    return index === -1 ? LEVEL_ORDER.length : index;
  };
  return rank(a) - rank(b) || a.localeCompare(b, 'es', { numeric: true });
}

// Sin filtros, los videos van por nivel y el de cada quien primero. Con cualquier filtro o
// búsqueda, una sola cuadrícula con lo que encontró.
function groupsToShow() {
  const { searchText, style, level, view, period } = state.filters;
  const plain = view === 'all' && level === 'all' && style === 'all' && period === 'all' && !searchText.trim() && state.sortOrder === 'recent';
  if (!plain) return [{ records: state.filtered }];
  const levels = getUniqueFieldValues(state.filtered, 'level').sort((a, b) => (
    Number(myLevels.includes(b)) - Number(myLevels.includes(a)) || byLevel(a, b)
  ));
  return levels.map((name) => ({
    title: shortLevel(name),
    tag: myLevels.includes(name) ? 'Tu nivel' : '',
    records: state.filtered.filter((record) => record.level === name)
  }));
}

// El cartel: lo último que abrió, lo de su nivel o lo más nuevo, en ese orden.
function renderFeatured() {
  const newest = sortVideoRecords([...state.records], 'recent')[0];
  if (!newest || !elements.featured) return;
  const recentId = getRecentVideos()[0];
  const last = state.records.find((record) => (record.stableId || record.id) === recentId);
  const suggested = student ? recommendedVideos(student, state.records) : null;
  const when = last ? 'Sigue practicando' : suggested?.videos.length ? (suggested.exact ? 'Para tu nivel' : 'Para empezar') : 'Lo más nuevo';
  featuredRecord = last || suggested?.videos[0] || newest;

  elements.featuredWhen.textContent = when;
  elements.featuredTitle.textContent = shortTitle(featuredRecord);
  elements.featuredMeta.textContent = [shortLevel(featuredRecord.level), stepCountLabel(featuredRecord)].filter(Boolean).join(' · ');
  elements.featuredImage.src = thumbnailFor(featuredRecord);
  elements.featuredImage.hidden = false;
  elements.featuredPlay.hidden = false;
}

function openFromHash() {
  const id = decodeURIComponent((location.hash.match(/^#video=(.+)$/) || [])[1] || '');
  const record = id && state.records.find((item) => (item.stableId || item.id) === id);
  if (!record) return;
  modal.open(record, state.records.filter((item) => item.level === record.level), { source: 'link' });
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
  renderLevelChips();

  if (state.records.length === 0) {
    renderVideoCards({ container: elements.cardsGrid, groups: [], onCardClick: () => {} });
    updateResultsMeta();
    showEmptyState({
      title: 'No hay videos disponibles aún',
      message: 'Muy pronto subimos los primeros.',
      showClearAction: false
    });
    return;
  }

  if (state.filtered.length === 0) {
    renderVideoCards({ container: elements.cardsGrid, groups: [], onCardClick: () => {} });
    updateResultsMeta();

    const activeChips = getActiveFilters(state.filters);
    if (state.filters.view === 'saved' && activeChips.length === 0) {
      showEmptyState({
        title: 'No tienes videos guardados',
        message: 'Toca el marcador de un video para tenerlo a mano aquí. Se guarda solo en este teléfono.',
        showClearAction: true,
        actionLabel: 'Ver todos los videos',
        onAction: () => setView('all')
      });
    } else if (state.filters.view === 'recent' && activeChips.length === 0) {
      showEmptyState({
        title: 'No has abierto videos recientemente',
        message: 'Los videos que veas en este teléfono aparecen aquí para que sigas practicando.',
        showClearAction: true,
        actionLabel: 'Ver todos los videos',
        onAction: () => setView('all')
      });
    } else {
      showEmptyState({
        title: 'No se encontraron videos',
        message: 'Prueba con otra palabra o quita los filtros.',
        showClearAction: true,
        actionLabel: 'Quitar filtros',
        onAction: resetFilters
      });
    }
    return;
  }

  const groups = groupsToShow();
  renderVideoCards({
    container: elements.cardsGrid,
    groups,
    // «Siguiente» sigue el mismo orden en que se ven las tarjetas.
    onCardClick: (record) => modal.open(record, groups.flatMap((group) => group.records)),
    onSaveToggle: (record, isSaved) => {
      track('video_saved', { video_id: record?.stableId || record?.id, saved: Boolean(isSaved) });
      updateBadgesAndTabState();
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
    // Mediodía local: así la fecha no se corre un día y sirven el filtro y el orden por fecha.
    state.records = PRACTICE_PRESET_RECORDS.map((record) => ({ ...record, parsedDate: new Date(`${record.date}T12:00:00`) }));
    state.missingColumns = [];
    adminPanel.syncRecords(state.records);

    populateSelect(elements.styleFilter, getUniqueFieldValues(state.records, 'style'), 'Todos');

    renderFeatured();
    renderCatalog();
    if (!appOpenTracked) {
      elements.featured?.classList.add('is-entering');
      openFromHash();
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

function openStaffPanel() {
  const panel = /** @type {HTMLDetailsElement} */ (document.getElementById('staffToolsSection'));
  panel.open = true;
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  elements.levelChips?.addEventListener('click', (event) => {
    const chip = /** @type {HTMLElement} */ (event.target).closest('[data-level]');
    if (!chip) return;
    state.filters.level = chip.dataset.level;
    renderCatalog();
    elements.levelChips.querySelector('.is-active')?.focus({ preventScroll: true });
    track('catalog_filter', { key: 'level', value: state.filters.level });
  });

  elements.filtersToggle?.addEventListener('click', () => {
    const open = elements.filtersForm.hidden;
    elements.filtersForm.hidden = !open;
    elements.filtersToggle.setAttribute('aria-expanded', String(open));
  });
  elements.filtersForm?.addEventListener('submit', (event) => event.preventDefault());

  elements.featuredPlay?.addEventListener('click', () => {
    if (!featuredRecord) return;
    const sameLevel = state.records.filter((record) => record.level === featuredRecord.level);
    modal.open(featuredRecord, sameLevel, { source: 'featured' });
  });
  elements.featuredUpload?.addEventListener('click', openStaffPanel);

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
  // Desde la academia, el maestro llega con #subir-video directo al panel de subida.
  if (location.hash === '#subir-video' && document.documentElement.dataset.staff) setTimeout(openStaffPanel, 300);
}

init();

