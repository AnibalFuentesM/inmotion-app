import { getDriveFileId } from './video-model.js';
import { isVideoSaved, toggleSavedVideo } from './storage.js';
import { getStepsForVideoUrl } from './video-steps.js';

/**
 * Build a Google Drive thumbnail URL from a file ID.
 * @param {string} url
 * @returns {string | null}
 */
function getDriveThumbnailUrl(url) {
  const id = getDriveFileId(url);
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w640` : null;
}

const PLACEHOLDER_THUMBNAIL =
  'data:image/svg+xml;charset=UTF-8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#17171a"/></svg>');

/**
 * @param {import('./video-model.js').VideoRecord} record
 * @returns {string}
 */
export function thumbnailFor(record) {
  return record.thumbnail_url || getDriveThumbnailUrl(record.video_url) || PLACEHOLDER_THUMBNAIL;
}

/**
 * «Salsa en Parejas · Principiante Nivel 3» se muestra como título y nivel por separado.
 * @param {import('./video-model.js').VideoRecord} record
 * @returns {string}
 */
export function shortTitle(record) {
  return String(record.step_name || '').split(' · ')[0].replace(' (Footwork)', '') || 'Video';
}

/** «Principiante · Nivel 3» -> «Principiante 3» */
export function shortLevel(level) {
  return String(level || '').replace(/ · Nivel /, ' ');
}

/**
 * @param {import('./video-model.js').VideoRecord} record
 * @returns {string}
 */
export function stepCountLabel(record) {
  const total = getStepsForVideoUrl(record.video_url).length;
  return total ? `${total} paso${total === 1 ? '' : 's'}` : '';
}

/**
 * @param {HTMLElement} button
 * @param {boolean} isSaved
 */
export function paintSaveButton(button, isSaved) {
  const label = isSaved ? 'Quitar de guardados' : 'Guardar video';
  button.setAttribute('aria-label', label);
  button.setAttribute('title', label);
  button.setAttribute('aria-pressed', String(isSaved));
  button.innerHTML = `<span class="material-symbols-outlined${isSaved ? ' is-filled' : ''}" aria-hidden="true">bookmark</span>`;
}

/**
 * @param {import('./video-model.js').VideoRecord} record
 * @param {(record: import('./video-model.js').VideoRecord) => void} onCardClick
 * @param {(record: import('./video-model.js').VideoRecord, isSaved: boolean) => void} [onSaveToggle]
 * @param {boolean} [showLevel] dentro de un grupo el nivel ya está en el título
 * @returns {HTMLElement}
 */
function buildCard(record, onCardClick, onSaveToggle, showLevel) {
  const cardId = record.stableId || record.id;
  const card = document.createElement('article');
  card.className = 'video-card';
  card.dataset.videoId = cardId;

  const image = document.createElement('img');
  image.src = thumbnailFor(record);
  image.alt = '';
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => { image.src = PLACEHOLDER_THUMBNAIL; }, { once: true });

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'card-open';
  open.setAttribute('aria-label', `Ver video: ${record.step_name}`);
  open.innerHTML = '<span class="card-play"><span class="material-symbols-outlined is-filled" aria-hidden="true">play_arrow</span></span>';
  const title = document.createElement('span');
  title.className = 'card-title';
  title.textContent = shortTitle(record);
  const meta = document.createElement('span');
  meta.className = 'card-meta';
  meta.textContent = [showLevel && record.level !== 'Unspecified' ? shortLevel(record.level) : '', stepCountLabel(record)].filter(Boolean).join(' · ');
  open.append(title, meta);
  open.addEventListener('click', () => onCardClick(record));

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'save-video-btn';
  paintSaveButton(saveBtn, isVideoSaved(cardId));
  saveBtn.addEventListener('click', () => {
    const newSaved = toggleSavedVideo(cardId);
    paintSaveButton(saveBtn, newSaved);
    onSaveToggle?.(record, newSaved);
  });

  card.append(image, open, saveBtn);
  return card;
}

/**
 * @param {{
 *  container: HTMLElement;
 *  groups: Array<{ title?: string; tag?: string; records: import('./video-model.js').VideoRecord[] }>;
 *  onCardClick: (record: import('./video-model.js').VideoRecord) => void;
 *  onSaveToggle?: (record: import('./video-model.js').VideoRecord, isSaved: boolean) => void;
 * }} params groups: con título van por nivel; sin título, una sola cuadrícula
 */
export function renderVideoCards({ container, groups, onCardClick, onSaveToggle }) {
  const fragment = document.createDocumentFragment();
  groups.forEach(({ title, tag, records }) => {
    const grid = document.createElement('div');
    grid.className = 'cards';
    records.forEach((record) => grid.appendChild(buildCard(record, onCardClick, onSaveToggle, !title)));
    if (!title) return fragment.appendChild(grid);

    const section = document.createElement('section');
    section.className = 'level-group';
    const head = document.createElement('div');
    head.className = 'level-head';
    const heading = document.createElement('h2');
    heading.textContent = title;
    head.appendChild(heading);
    if (tag) {
      const badge = document.createElement('span');
      badge.textContent = tag;
      head.appendChild(badge);
    }
    section.append(head, grid);
    return fragment.appendChild(section);
  });
  container.replaceChildren(fragment);
}
