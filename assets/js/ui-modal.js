import { formatDisplayDate, getDriveFileId } from './video-model.js';
import { isVideoSaved, toggleSavedVideo, addRecentVideo } from './storage.js';
import { createDancePlayer } from './dance-player.js';
import { getStepsForVideoUrl } from './video-steps.js';
import { paintSaveButton, shortLevel, shortTitle } from './ui-cards.js';
import { track, trackVideo } from './analytics.js';

/**
 * @param {string} url
 * @returns {string | null}
 */
function toDrivePreviewUrl(url) {
  const fileId = getDriveFileId(url);
  if (!fileId) {
    return null;
  }

  return `https://drive.google.com/file/d/${fileId}/preview`;
}

/**
 * @param {string} url
 * @returns {boolean}
 */
function isDirectMediaUrl(url) {
  if (!url) return false;
  return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url) || /supabase\.co\/storage\/v1\/object\//i.test(url);
}

/**
 * @param {string} url
 * @param {string} label
 * @returns {HTMLAnchorElement}
 */
function externalLink(url, label) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noreferrer noopener';
  link.innerHTML = '<span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>';
  link.append(label);
  return link;
}

/**
 * @param {string} videoUrl
 * @param {import('./video-model.js').VideoRecord} [record]
 * @param {(player: any) => void} [onPlayerCreated]
 * @returns {HTMLElement}
 */
function buildPlayer(videoUrl, record, onPlayerCreated, stepQuery = '', onFullscreenChange) {
  const playerWrap = document.createElement('div');
  playerWrap.className = 'modal-player';

  if (!videoUrl) {
    const fallback = document.createElement('p');
    fallback.className = 'note';
    fallback.textContent = 'Este video todavía no tiene archivo.';
    playerWrap.appendChild(fallback);
    return playerWrap;
  }

  // Si es medio directo (MP4, WebM) o Supabase Storage -> Usar reproductor de baile profesional
  if (isDirectMediaUrl(videoUrl)) {
    const playerContainer = document.createElement('div');
    playerWrap.appendChild(playerContainer);
    const videoId = record?.stableId || record?.id;
    const steps = getStepsForVideoUrl(videoUrl);
    let playerReady = false;
    let prevLoopActive = false;
    // «Repetir paso» y el bucle por paso activan el bucle A-B por dentro: eso ya se
    // registra como step_jump, no como video_ab_loop.
    let stepLoopPending = false;
    const dancePlayer = createDancePlayer(playerContainer, {
      videoUrl,
      poster: record?.thumbnail_url || '',
      title: record?.step_name || 'Paso de baile',
      tags: record?.tags || [],
      style: record?.style || '',
      level: record?.level || '',
      steps,
      stepQuery,
      onFullscreenChange,
      onStepJump: (index, step, mode) => {
        if (!playerReady) return;
        if (mode === 'repeat' || mode === 'loop') stepLoopPending = true;
        track('step_jump', { video_id: videoId, step_index: index, step_name: step?.name || '', mode });
      },
      onSpeedChange: (speed) => {
        if (!playerReady) return;
        track('video_speed', { video_id: videoId, speed });
      },
      onMirrorChange: (on) => {
        if (!playerReady) return;
        track('video_mirror', { video_id: videoId, on: Boolean(on) });
      },
      onLoopChange: (_a, _b, active) => {
        const isActive = Boolean(active);
        if (playerReady && isActive && !prevLoopActive) {
          // Se espera al final del clic: si vino de un paso, onStepJump ya marcó stepLoopPending.
          queueMicrotask(() => {
            if (!stepLoopPending) track('video_ab_loop', { video_id: videoId });
            stepLoopPending = false;
          });
        } else {
          stepLoopPending = false;
        }
        prevLoopActive = isActive;
      },
      onOrientationDetected: (isVertical) => {
        const modalPanel = playerWrap.closest('.modal-panel');
        if (modalPanel) {
          modalPanel.classList.toggle('modal-panel--vertical', isVertical);
        }
      }
    });
    playerReady = true;
    const videoEl = playerContainer.querySelector('video');
    const stopTracking = videoEl
      ? trackVideo(videoEl, {
          videoId,
          title: record?.step_name,
          style: record?.style,
          level: record?.level,
          steps
        })
      : null;
    if (typeof onPlayerCreated === 'function') {
      onPlayerCreated(dancePlayer, stopTracking);
    }
    return playerWrap;
  }

  const drivePreviewUrl = toDrivePreviewUrl(videoUrl);
  if (drivePreviewUrl) {
    const iframe = document.createElement('iframe');
    iframe.src = drivePreviewUrl;
    iframe.allow = 'autoplay; encrypted-media; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.title = 'Vista previa del video';

    playerWrap.appendChild(iframe);

    const notice = document.createElement('p');
    notice.className = 'note note--warn';
    notice.textContent = 'Este video está en Google Drive: aquí no funcionan el modo espejo ni el bucle A-B.';
    playerWrap.append(notice, externalLink(videoUrl, 'Abrir el original en Google Drive'));

    return playerWrap;
  }

  playerWrap.appendChild(externalLink(videoUrl, 'Abrir el video en otra pestaña'));
  return playerWrap;
}

const FOCUSABLE_SELECTOR =
  'iframe, a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * @param {HTMLElement} modalElement
 * @param {{ onSaveToggle?: (record: import('./video-model.js').VideoRecord, isSaved: boolean) => void }} [options={}]
 */
export function createVideoModal(modalElement, { onSaveToggle, getSearchText } = {}) {
  const modalBody = modalElement.querySelector('#modalBody');
  const modalTitle = modalElement.querySelector('#modalTitle');
  const modalSubtitle = modalElement.querySelector('#modalSubtitle');
  const modalNavCounter = modalElement.querySelector('#modalNavCounter');
  const modalPrevBtn = modalElement.querySelector('#modalPrevBtn');
  const modalNextBtn = modalElement.querySelector('#modalNextBtn');
  const modalSaveBtn = modalElement.querySelector('#modalSaveBtn');
  const closeButton = modalElement.querySelector('[data-modal-close]');
  const backdrop = modalElement.querySelector('[data-modal-backdrop]');

  if (!modalElement.hasAttribute('tabindex')) {
    modalElement.setAttribute('tabindex', '-1');
  }

  let isOpen = false;
  let lastFocusedElement = null;
  /** @type {import('./video-model.js').VideoRecord[]} */
  let navigationList = [];
  let currentIndex = -1;
  /** @type {import('./video-model.js').VideoRecord | null} */
  let currentRecord = null;
  /** @type {any} */
  let activeDancePlayer = null;
  /** @type {(() => void) | null} */
  let activeVideoStop = null;
  let openSource = 'card';
  let skipNextPop = false;
  let closeAfterPop = false;
  let fullscreenExitAt = -Infinity;

  /**
   * Stop any active video or audio playback immediately.
   */
  function stopPlayback() {
    if (activeVideoStop) {
      try {
        activeVideoStop();
      } catch {
        // Ignore cleanup exceptions
      }
      activeVideoStop = null;
    }
    if (activeDancePlayer) {
      try {
        activeDancePlayer.destroy();
      } catch {
        // Ignore cleanup exceptions
      }
      activeDancePlayer = null;
    }

    const iframes = modalElement.querySelectorAll('iframe');
    iframes.forEach((iframe) => {
      iframe.src = 'about:blank';
      iframe.remove();
    });

    const videos = modalElement.querySelectorAll('video');
    videos.forEach((video) => {
      try {
        video.pause();
      } catch {
        // Ignore playback pause exceptions
      }
      video.removeAttribute('src');
      video.load();
      video.remove();
    });

    const modalPanel = modalElement.querySelector('.modal-panel');
    if (modalPanel) {
      modalPanel.classList.remove('modal-panel--vertical');
    }

    modalElement.classList.remove('has-fullscreen-player');
    document.body.classList.remove('dance-fs-locked');
  }

  /**
   * @param {boolean} isSaved
   */
  function updateModalSaveButton(isSaved) {
    if (!modalSaveBtn) return;
    paintSaveButton(modalSaveBtn, isSaved);
  }

  /**
   * @param {import('./video-model.js').VideoRecord} record
   */
  function renderRecord(record) {
    stopPlayback();
    currentRecord = record;

    // Track as opened / recently viewed
    const videoId = record.stableId || record.id;
    addRecentVideo(videoId);
    const stepQuery = typeof getSearchText === 'function' ? getSearchText() || '' : '';
    const steps = getStepsForVideoUrl(record.video_url);
    const openProps = {
      video_id: videoId,
      title: record.step_name,
      style: record.style,
      level: record.level,
      source: openSource,
      has_steps: steps.length > 0,
      player: isDirectMediaUrl(record.video_url) ? 'dance' : 'drive'
    };
    if (stepQuery.trim()) openProps.step_query = stepQuery.trim().slice(0, 60);
    track('video_open', openProps);

    if (modalTitle) {
      modalTitle.textContent = shortTitle(record);
    }
    if (modalSubtitle) {
      modalSubtitle.textContent = [record.level !== 'Unspecified' ? shortLevel(record.level) : '', formatDisplayDate(record.parsedDate, record.date)].filter(Boolean).join(' · ');
    }

    const total = navigationList.length;
    const currentNum = currentIndex + 1;
    const positionText = total > 1 ? `${currentNum} de ${total}` : '';

    if (modalNavCounter) {
      modalNavCounter.textContent = positionText;
    }

    if (modalPrevBtn) {
      modalPrevBtn.disabled = currentIndex <= 0;
    }
    if (modalNextBtn) {
      modalNextBtn.disabled = currentIndex >= total - 1;
    }

    updateModalSaveButton(isVideoSaved(videoId));

    modalBody.innerHTML = '';
    modalBody.scrollTop = 0;
    modalBody.appendChild(
      buildPlayer(
        record.video_url,
        record,
        (player, stopTracking) => {
          activeDancePlayer = player;
          activeVideoStop = stopTracking || null;
        },
        stepQuery,
        handleFullscreenChange
      )
    );

    if (record.notes?.trim()) {
      const notes = document.createElement('div');
      notes.className = 'modal-notes';
      const heading = document.createElement('h3');
      heading.textContent = 'Para practicar';
      const text = document.createElement('p');
      text.textContent = record.notes.trim();
      notes.append(heading, text);
      modalBody.appendChild(notes);
    }
  }

  /**
   * @param {number} direction
   */
  function navigate(direction) {
    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < navigationList.length) {
      currentIndex = newIndex;
      openSource = 'prev_next';
      renderRecord(navigationList[currentIndex]);
      history.replaceState(history.state, '', videoHash(navigationList[currentIndex]));
    }
  }

  /**
   * @returns {HTMLElement[]}
   */
  function modalFocusables() {
    return [...modalElement.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
      (node) => !node.hasAttribute('inert') && node.tabIndex >= 0 && node.getClientRects().length > 0
    );
  }

  /**
   * @param {boolean} active
   */
  function setBackgroundInert(active) {
    const backgroundElements = document.querySelectorAll('body > nav, body > header, body > main, body > footer');
    backgroundElements.forEach((node) => {
      node.inert = active;
      if (active) {
        node.setAttribute('aria-hidden', 'true');
      } else {
        node.removeAttribute('aria-hidden');
      }
    });
  }

  function restoreFocus() {
    const previous = lastFocusedElement;
    lastFocusedElement = null;

    if (previous?.isConnected && typeof previous.focus === 'function' && !previous.disabled) {
      previous.focus({ preventScroll: true });
      return;
    }

    const previousLabel = previous?.getAttribute('aria-label');
    const fallback = [...document.querySelectorAll('#cardsGrid button')].find(button =>
      previousLabel ? button.getAttribute('aria-label') === previousLabel : button.textContent === previous?.textContent
    ) || document.querySelector('#searchInput');
    fallback?.focus?.({ preventScroll: true });
  }

  /**
   * @param {FocusEvent} event
   */
  function handleFocusIn(event) {
    if (!isOpen) return;

    if (event.target && !modalElement.contains(/** @type {Node} */ (event.target))) {
      event.preventDefault();
      const targets = modalFocusables();
      const target = targets[0] || closeButton || modalElement;
      if (target instanceof HTMLElement) {
        target.focus();
      }
    }
  }

  /**
   * @param {KeyboardEvent} event
   */
  function trapModalTab(event) {
    const targets = modalFocusables();
    if (!targets.length) {
      event.preventDefault();
      modalElement.focus();
      return;
    }

    const first = targets[0];
    const last = targets[targets.length - 1];
    const active = document.activeElement;
    const outside = !modalElement.contains(active);

    if (event.shiftKey && (outside || active === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (outside || active === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  /** @param {import('./video-model.js').VideoRecord} record */
  function videoHash(record) {
    return `#video=${encodeURIComponent(record.stableId || record.id)}`;
  }

  // Abrir un video deja una entrada en el historial: «Atrás» cierra el video en lugar de
  // sacar a la persona del catálogo. Los botones de cerrar regresan por ese mismo camino.
  function requestClose() {
    if (!isOpen) return;
    if (skipNextPop) {
      closeAfterPop = true; // todavía se está quitando la entrada de pantalla completa
      return;
    }
    if (history.state?.catalogVideo) {
      history.go(history.state.playerFullscreen ? -2 : -1);
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
    close();
  }

  // Pantalla completa también deja su entrada: «Atrás» (o el gesto del iPhone) sale de ella y el
  // video sigue abierto. Si se sale con el botón, la entrada se quita sola. Al entrar girando el
  // teléfono no se deja: Safari se salta las entradas creadas sin un toque, y ahí «Atrás» cierra
  // el video, como fuera de pantalla completa.
  function handleFullscreenChange(active, byRotation) {
    if (active) {
      if (!byRotation && !history.state?.playerFullscreen) {
        history.pushState({ ...history.state, playerFullscreen: true }, '');
      }
      return;
    }
    fullscreenExitAt = performance.now();
    if (history.state?.playerFullscreen && !skipNextPop) {
      skipNextPop = true;
      history.back();
    }
  }

  window.addEventListener('popstate', () => {
    if (skipNextPop) {
      skipNextPop = false;
      if (closeAfterPop) requestClose();
      closeAfterPop = false;
      return;
    }
    if (!isOpen || history.state?.playerFullscreen) return;
    if (activeDancePlayer?.isFullscreen()) activeDancePlayer.exitFullscreen();
    // La entrada de un video siempre lleva #video=; si ya no está, se volvió al catálogo.
    if (!location.hash.startsWith('#video=')) close();
  });

  function close() {
    if (!isOpen) return;

    stopPlayback();
    isOpen = false;
    currentRecord = null;
    modalElement.classList.add('hidden');
    modalElement.classList.remove('is-open');
    modalElement.setAttribute('aria-hidden', 'true');
    setBackgroundInert(false);
    document.body.classList.remove('modal-open');
    modalBody.innerHTML = '';

    restoreFocus();
  }

  /**
   * @param {import('./video-model.js').VideoRecord} record
   * @param {import('./video-model.js').VideoRecord[]} [recordsList=[]]
   * @param {{ source?: 'card' | 'featured' | 'link' }} [options] link: se llegó con #video=… y
   *   «Atrás» debe volver a la pantalla anterior, no al catálogo.
   */
  function open(record, recordsList = [], { source = 'card' } = {}) {
    lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Freeze the current list for modal navigation
    navigationList = Array.isArray(recordsList) && recordsList.length > 0 ? [...recordsList] : [record];
    const targetId = record.stableId || record.id;
    const foundIndex = navigationList.findIndex((r) => (r.stableId || r.id) === targetId);
    currentIndex = foundIndex !== -1 ? foundIndex : 0;
    openSource = source;

    renderRecord(navigationList[currentIndex]);

    modalElement.classList.remove('hidden');
    modalElement.classList.add('is-open');
    modalElement.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    isOpen = true;
    if (source !== 'link') history.pushState({ catalogVideo: true }, '', videoHash(navigationList[currentIndex]));

    const firstInBody = modalBody.querySelector(FOCUSABLE_SELECTOR);
    const initialFocus = firstInBody || closeButton || modalElement;
    if (initialFocus instanceof HTMLElement) {
      initialFocus.focus();
    }
    setBackgroundInert(true);
  }

  // Event Listeners
  modalPrevBtn?.addEventListener('click', () => navigate(-1));
  modalNextBtn?.addEventListener('click', () => navigate(1));

  modalSaveBtn?.addEventListener('click', () => {
    if (!currentRecord) return;
    const videoId = currentRecord.stableId || currentRecord.id;
    const newSaved = toggleSavedVideo(videoId);
    updateModalSaveButton(newSaved);
    if (onSaveToggle) {
      onSaveToggle(currentRecord, newSaved);
    }
  });

  // «Salir» de pantalla completa queda encima de la X o del fondo: un doble toque no debe cerrar el video.
  function closeOnClick() {
    if (performance.now() - fullscreenExitAt > 500) requestClose();
  }
  closeButton?.addEventListener('click', closeOnClick);
  backdrop?.addEventListener('click', closeOnClick);

  modalElement.addEventListener('click', (event) => {
    if (event.target === modalElement) {
      closeOnClick();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!isOpen) return;

    if (event.key === 'Tab') {
      trapModalTab(event);
    } else if (event.key === 'Escape') {
      // En pantalla completa, Escape sale de ella (dance-player.js); el video sigue abierto.
      if (!modalElement.classList.contains('has-fullscreen-player')) requestClose();
    } else if (activeDancePlayer) {
      // En el reproductor de baile, ← y → son −3 s y +3 s (dance-player.js), no cambiar de video.
      return;
    } else if (event.key === 'ArrowLeft') {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
      if (currentIndex > 0) {
        navigate(-1);
      }
    } else if (event.key === 'ArrowRight') {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
      if (currentIndex < navigationList.length - 1) {
        navigate(1);
      }
    }
  });

  document.addEventListener('focusin', handleFocusIn);

  return { open, close, isOpen: () => isOpen };
}
