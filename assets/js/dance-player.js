/**
 * ==============================================================================
 * IN MOTION DANCE ACADEMY - MOTOR DEL REPRODUCTOR DE BAILE (DANCE LEARNING PLAYER)
 * Reproductor de video especializado para aprender y entrenar pasos de danza.
 * - Modo Espejo (Flip horizontal por GPU)
 * - Bucle A-B (Repetición continua de compases / cuentas de baile)
 * - Control de velocidad (0.75x para desglose técnico, 1.25x para reto de tempo)
 * - Marcadores visuales interactivos y micro-ajustes
 * - Pantalla completa que llena el teléfono: gira los videos horizontales y esconde los controles
 * ==============================================================================
 */

/**
 * Formatea segundos a mm:ss o mm:ss.d
 * @param {number} seconds
 * @param {boolean} includeDecimals
 * @returns {string}
 */
export function formatTime(seconds, includeDecimals = false) {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const pad = (n) => String(n).padStart(2, '0');

  if (includeDecimals) {
    const dec = Math.floor((seconds % 1) * 10);
    return `${pad(mins)}:${pad(secs)}.${dec}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Escapa caracteres HTML para inyección segura en plantillas
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * @typedef {Object} DancePlayerOptions
 * @property {string} videoUrl
 * @property {string} [poster] Imagen que se ve mientras el video no arranca
 * @property {string} [title]
 * @property {string[]} [tags]
 * @property {Array<{ t: number, name: string }>} [steps] Pasos del video con su segundo de inicio
 * @property {string} [stepQuery] Texto buscado: si coincide con pasos, solo se muestran esos y el video empieza en el primero
 * @property {string} [style]
 * @property {string} [level]
 * @property {boolean} [initialMirror]
 * @property {number} [initialSpeed]
 * @property {number|null} [initialLoopA]
 * @property {number|null} [initialLoopB]
 * @property {boolean} [initialLoopActive]
 * @property {(isMirrored: boolean) => void} [onMirrorChange]
 * @property {(speed: number) => void} [onSpeedChange]
 * @property {(a: number|null, b: number|null, active: boolean) => void} [onLoopChange]
 * @property {(index: number, step: { t: number, name: string }, mode: 'jump' | 'loop' | 'repeat') => void} [onStepJump]
 * @property {(active: boolean, byRotation?: boolean) => void} [onFullscreenChange] byRotation: entró al girar el teléfono, sin tocar nada
 * @property {(isVertical: boolean, dims?: { width: number, height: number }) => void} [onOrientationDetected]
 */

// «Velocidad» en pantalla completa es un solo botón: cada toque pasa a la siguiente.
const SPEED_CYCLE = [1, 0.75, 0.5, 1.25];

/**
 * Crea e inicializa el reproductor de baile dentro de un contenedor DOM
 * @param {HTMLElement} container
 * @param {DancePlayerOptions} options
 */
export function createDancePlayer(container, options = {}) {
  let isMirrored = Boolean(options.initialMirror);
  let playbackSpeed = options.initialSpeed || 1.0;
  let pointA = options.initialLoopA !== undefined ? options.initialLoopA : null;
  let pointB = options.initialLoopB !== undefined ? options.initialLoopB : null;
  let isLoopActive = Boolean(options.initialLoopActive || (pointA !== null && pointB !== null));
  let isScrubbing = false;
  let tags = Array.isArray(options.tags) ? [...options.tags] : [];
  let steps = normalizeSteps(options.steps);
  let currentStepIndex = -1;
  let stepQuery = String(options.stepQuery || '').trim();
  let matchedSteps = findMatchingSteps(steps, stepQuery);
  let showAllSteps = matchedSteps.length === 0;
  let pendingStepSeek = matchedSteps.length ? steps[matchedSteps[0]].t : null;

  // Construir HTML del reproductor optimizado para celular y pantalla completa
  container.innerHTML = `
    <div class="dance-player" tabindex="0" role="region" aria-label="Reproductor de video para aprendizaje de baile">
      <!-- Escenario de Video -->
      <div class="dance-video-stage" data-element="stage">
        <video class="dance-video ${isMirrored ? 'is-mirrored' : ''}" 
               playsinline 
               preload="metadata"
               ${options.poster ? `poster="${escapeHtml(options.poster)}"` : ''}
               crossorigin="anonymous">
          <source src="${options.videoUrl || ''}" type="video/mp4">
          Tu navegador no soporta reproducción de video HTML5.
        </video>

        <!-- Top HUD Flotante: Título, Badges y Botón Salir -->
        <div class="dance-overlay-top" data-element="overlayTop">
          <div class="dance-fs-title-wrap">
            <span class="dance-fs-title">${escapeHtml(options.title || 'In Motion')}</span>
            ${(options.style || options.level) ? `<span class="dance-fs-subtitle">${escapeHtml([options.style, options.level].filter(Boolean).join(' • '))}</span>` : ''}
          </div>

          <div class="dance-overlay-badges">
            <span class="dance-status-badge dance-status-badge--mirror" data-element="mirrorBadge" style="${isMirrored ? '' : 'display: none;'}">
              <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 14px;">flip</span>
              <span>Espejo</span>
            </span>

            <span class="dance-status-badge dance-status-badge--speed" data-element="speedBadge" style="${playbackSpeed !== 1.0 ? '' : 'display: none;'}">
              <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 14px;">speed</span>
              <span data-element="speedBadgeText">${playbackSpeed}x</span>
            </span>

            <span class="dance-status-badge dance-status-badge--loop" data-element="loopBadge" style="${isLoopActive ? '' : 'display: none;'}">
              <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 14px;">repeat</span>
              <span data-element="loopBadgeText">Bucle A-B</span>
            </span>

            <!-- Botón salir directo para móvil en pantalla completa -->
            <button type="button" class="dance-fs-close-btn" data-element="fsExitTopBtn" title="Salir de pantalla completa">
              <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 18px;">fullscreen_exit</span>
              <span>Salir</span>
            </button>
          </div>
        </div>

        <!-- Indicador central flotante de Play/Pausa animado -->
        <div class="dance-center-icon" data-element="centerIcon">
          <span class="material-symbols-outlined" aria-hidden="true" data-element="centerIconSymbol" style="font-size: 40px;">play_arrow</span>
        </div>
      </div>

      <!-- Bottom HUD Flotante (Línea de tiempo + Controles esenciales) -->
      <div class="dance-bottom-hud" data-element="bottomHud">
        <!-- Barra de tiempo y marcadores A-B -->
        <div class="dance-timeline-wrap">
          <div class="dance-timeline-bar" data-element="timelineBar" role="slider" aria-label="Línea de tiempo" tabindex="0">
            <div class="dance-progress-fill" data-element="progressFill"></div>
            <div class="dance-loop-region" data-element="loopRegion"></div>
            <div class="dance-marker dance-marker-a" data-element="markerA" title="Punto A">A</div>
            <div class="dance-marker dance-marker-b" data-element="markerB" title="Punto B">B</div>
          </div>

          <div class="dance-time-row">
            <span data-element="currentTimeText">00:00</span>
            <span data-element="durationText">00:00</span>
          </div>
        </div>

        <!-- Panel de Controles -->
        <div class="dance-controls-panel">
          <!-- Fila 1: Transporte principal, Espejo, Velocidades y Pantalla completa -->
          <div class="dance-controls-row">
            <div class="dance-controls-group">
              <!-- Play / Pausa -->
              <button type="button" class="dance-btn dance-btn--primary dance-btn--icon" data-element="playBtn" aria-label="Reproducir" title="Reproducir / Pausar (Espacio)">
                <span class="material-symbols-outlined" aria-hidden="true" data-element="playBtnIcon" style="font-size: 22px;">play_arrow</span>
              </button>

              <!-- Salto -3s (repasar la cuenta del paso) -->
              <button type="button" class="dance-btn" data-element="skipBackBtn" title="Retroceder 3 segundos (Repetir cuenta)">
                <span>−3 s</span>
              </button>

              <!-- Salto +3s -->
              <button type="button" class="dance-btn" data-element="skipForwardBtn" title="Avanzar 3 segundos">
                <span>+3 s</span>
              </button>
            </div>

            <!-- Selector de Velocidades y Botones Clave -->
            <div class="dance-controls-group">
              <span class="dance-speed-label" style="font-size: 11px; font-weight: 700; color: #94a3b8; margin-right: 2px;">VEL:</span>
              <div class="dance-speed-group" role="group" aria-label="Velocidad de reproducción">
                <button type="button" class="dance-speed-btn ${playbackSpeed === 0.5 ? 'is-active' : ''}" data-speed="0.5" title="0.5x (Cámara lenta)">0.5x</button>
                <button type="button" class="dance-speed-btn ${playbackSpeed === 0.75 ? 'is-active' : ''}" data-speed="0.75" title="0.75x (Desglose técnico y conteo)">0.75x</button>
                <button type="button" class="dance-speed-btn ${playbackSpeed === 1.0 ? 'is-active' : ''}" data-speed="1.0" title="1.0x (Tempo normal)">1.0x</button>
                <button type="button" class="dance-speed-btn ${playbackSpeed === 1.25 ? 'is-active' : ''}" data-speed="1.25" title="1.25x (Reto de velocidad y agilidad)">1.25x</button>
              </div>

              <!-- Velocidad en un solo botón (pantalla completa angosta) -->
              <button type="button" class="dance-btn dance-speed-cycle" data-element="speedCycleBtn" title="Cambiar velocidad"></button>

              <!-- Botón MODO ESPEJO -->
              <button type="button" class="dance-btn dance-btn--mirror ${isMirrored ? 'is-active' : ''}" data-element="mirrorBtn" title="Modo Espejo (Atajo: M)">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 18px;">flip</span>
                <span>Espejo</span>
              </button>

              <!-- Abre los pasos y el bucle A-B sobre el video (solo en pantalla completa) -->
              <button type="button" class="dance-btn dance-practice-btn" data-element="practiceBtn" aria-expanded="false" title="Pasos y bucle A-B">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 18px;">format_list_numbered</span>
                <span>Pasos</span>
              </button>

              <!-- Botón Pantalla Completa -->
              <button type="button" class="dance-btn dance-btn--icon" data-element="fullscreenBtn" aria-label="Pantalla completa" title="Pantalla completa (Atajo: F)">
                <span class="material-symbols-outlined" aria-hidden="true" data-element="fullscreenIcon" style="font-size: 18px;">fullscreen</span>
              </button>
            </div>
          </div>

          <!-- Fila 2: Panel de Bucle A-B (Loop de entrenamiento) -->
          <div class="dance-loop-panel">
            <div class="dance-loop-info">
              <div class="dance-loop-title">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 15px; color: #22c55e;">all_inclusive</span>
                <span>Bucle de práctica (Loop A-B)</span>
              </div>
              <div class="dance-loop-times" data-element="loopTimesDisplay">
                ${pointA !== null || pointB !== null ? `A: ${formatTime(pointA || 0, true)} ➔ B: ${formatTime(pointB || 0, true)}` : 'Sin puntos fijados'}
              </div>
            </div>

            <div class="dance-controls-group dance-loop-actions">
              <!-- Botón Marcar A -->
              <button type="button" class="dance-btn" data-element="markABtn" title="Fijar Punto A en el segundo actual (Atajo: A)">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px; color: #22c55e;">flag</span>
                <span>Marcar [A]</span>
              </button>

              <!-- Botón Marcar B -->
              <button type="button" class="dance-btn" data-element="markBBtn" title="Fijar Punto B en el segundo actual (Atajo: B)">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px; color: #3b82f6;">flag</span>
                <span>Marcar [B]</span>
              </button>

              <!-- Alternar Bucle Activo -->
              <button type="button" class="dance-btn dance-btn--loop ${isLoopActive ? 'is-active' : ''}" data-element="toggleLoopBtn" title="Activar/Desactivar repetición (Atajo: L)">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px;">repeat</span>
                <span data-element="toggleLoopBtnText">${isLoopActive ? 'Bucle ON' : 'Bucle OFF'}</span>
              </button>

              <!-- Limpiar Puntos -->
              <button type="button" class="dance-btn" data-element="clearLoopBtn" title="Borrar puntos A y B">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px;">close</span>
                <span>Limpiar</span>
              </button>
            </div>
          </div>

          <!-- Fila 2b: Pasos del video (toca uno para ir a ese momento) -->
          <div class="dance-steps-panel" data-element="stepsPanel" ${steps.length ? '' : 'hidden'}>
            <div class="dance-steps-head">
              <div class="dance-loop-title">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 15px; color: #e20c14;">format_list_numbered</span>
                <span data-element="stepsTitle">Pasos del video</span>
              </div>
              <button type="button" class="dance-btn" data-element="stepsToggleBtn" hidden></button>
              <button type="button" class="dance-btn dance-btn--loop" data-element="repeatStepBtn" title="Repetir en bucle el paso que estás viendo">
                <span class="material-symbols-outlined" aria-hidden="true" style="font-size: 16px;">repeat_one</span>
                <span>Repetir este paso</span>
              </button>
            </div>
            <div class="dance-steps-list" data-element="stepsList" role="list">
              ${renderStepsHtml(steps)}
            </div>
          </div>

          <!-- Fila 3: Etiquetas del Paso (Ocultas en pantalla completa) -->
          <div class="dance-tags-row" data-element="tagsRow">
            ${renderTagsHtml(tags)}
          </div>

          <!-- Fila 4: Consejos de atajos (Ocultos en pantalla completa y móvil) -->
          <div class="dance-shortcuts-hint">
            <span><kbd>Espacio</kbd> Play/Pausa</span>
            <span><kbd>M</kbd> Modo Espejo</span>
            <span><kbd>A</kbd> Fijar A</span>
            <span><kbd>B</kbd> Fijar B</span>
            <span><kbd>L</kbd> Bucle</span>
            <span><kbd>F</kbd> Pantalla completa</span>
            <span><kbd>←</kbd> <kbd>→</kbd> ±3 seg</span>
            <span><kbd>1</kbd> 0.75x</span>
            <span><kbd>2</kbd> 1.0x</span>
            <span><kbd>3</kbd> 1.25x</span>
          </div>
        </div>
      </div>
    </div>
  `;

  // Referencias a elementos
  const playerRoot = container.querySelector('.dance-player');
  const stage = container.querySelector('[data-element="stage"]');
  const video = container.querySelector('video');
  const mirrorBadge = container.querySelector('[data-element="mirrorBadge"]');
  const speedBadge = container.querySelector('[data-element="speedBadge"]');
  const speedBadgeText = container.querySelector('[data-element="speedBadgeText"]');
  const loopBadge = container.querySelector('[data-element="loopBadge"]');
  const loopBadgeText = container.querySelector('[data-element="loopBadgeText"]');
  const fsExitTopBtn = container.querySelector('[data-element="fsExitTopBtn"]');
  const centerIcon = container.querySelector('[data-element="centerIcon"]');
  const centerIconSymbol = container.querySelector('[data-element="centerIconSymbol"]');
  const timelineBar = container.querySelector('[data-element="timelineBar"]');
  const progressFill = container.querySelector('[data-element="progressFill"]');
  const loopRegion = container.querySelector('[data-element="loopRegion"]');
  const markerA = container.querySelector('[data-element="markerA"]');
  const markerB = container.querySelector('[data-element="markerB"]');
  const currentTimeText = container.querySelector('[data-element="currentTimeText"]');
  const durationText = container.querySelector('[data-element="durationText"]');
  const playBtn = container.querySelector('[data-element="playBtn"]');
  const playBtnIcon = container.querySelector('[data-element="playBtnIcon"]');
  const skipBackBtn = container.querySelector('[data-element="skipBackBtn"]');
  const skipForwardBtn = container.querySelector('[data-element="skipForwardBtn"]');
  const speedCycleBtn = container.querySelector('[data-element="speedCycleBtn"]');
  const practiceBtn = container.querySelector('[data-element="practiceBtn"]');
  const mirrorBtn = container.querySelector('[data-element="mirrorBtn"]');
  const fullscreenBtn = container.querySelector('[data-element="fullscreenBtn"]');
  const fullscreenIcon = container.querySelector('[data-element="fullscreenIcon"]');
  const markABtn = container.querySelector('[data-element="markABtn"]');
  const markBBtn = container.querySelector('[data-element="markBBtn"]');
  const toggleLoopBtn = container.querySelector('[data-element="toggleLoopBtn"]');
  const toggleLoopBtnText = container.querySelector('[data-element="toggleLoopBtnText"]');
  const clearLoopBtn = container.querySelector('[data-element="clearLoopBtn"]');
  const loopTimesDisplay = container.querySelector('[data-element="loopTimesDisplay"]');
  const tagsRow = container.querySelector('[data-element="tagsRow"]');
  const speedButtons = container.querySelectorAll('.dance-speed-btn');
  const stepsPanel = container.querySelector('[data-element="stepsPanel"]');
  const stepsList = container.querySelector('[data-element="stepsList"]');
  const repeatStepBtn = container.querySelector('[data-element="repeatStepBtn"]');
  const stepsTitle = container.querySelector('[data-element="stepsTitle"]');
  const stepsToggleBtn = container.querySelector('[data-element="stepsToggleBtn"]');

  // Inicializar audio y velocidad
  try {
    video.preservesPitch = true;
    video.playbackRate = playbackSpeed;
  } catch {
    // Si preservesPitch no está soportado en browsers antiguos
  }
  paintSpeedCycle();

  function renderTagsHtml(tagsList) {
    if (!tagsList || !tagsList.length) {
      return '<span style="font-size: 11px; color: #64748b; font-style: italic;">Sin etiquetas asignadas.</span>';
    }
    return tagsList
      .map(
        (t) =>
          `<span class="dance-tag-chip"><span class="material-symbols-outlined" aria-hidden="true" style="font-size: 12px;">sell</span>${escapeHtml(
            t
          )}</span>`
      )
      .join('');
  }

  function normalizeSteps(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((step) => step && step.name && Number.isFinite(Number(step.t)))
      .map((step) => ({ t: Math.max(0, Number(step.t)), name: String(step.name) }))
      .sort((a, b) => a.t - b.t);
  }

  function normalizeStepText(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Índices de los pasos cuyo nombre contiene el texto buscado. */
  function findMatchingSteps(list, query) {
    const q = normalizeStepText(query);
    if (!q) return [];
    return list.reduce((acc, step, i) => {
      if (normalizeStepText(step.name).includes(q)) acc.push(i);
      return acc;
    }, []);
  }

  /** Con una búsqueda que coincide, muestra solo esos pasos y un botón para ver todos. */
  function applyStepFilter() {
    if (!stepsList) return;
    const filtering = matchedSteps.length > 0 && !showAllSteps;
    stepsList.querySelectorAll('.dance-step-chip').forEach((chip, i) => {
      chip.hidden = filtering && !matchedSteps.includes(i);
    });
    if (stepsTitle) {
      stepsTitle.textContent = filtering
        ? matchedSteps.length === 1
          ? 'Paso que buscaste'
          : 'Pasos que buscaste'
        : 'Pasos del video';
    }
    if (stepsToggleBtn) {
      stepsToggleBtn.hidden = matchedSteps.length === 0;
      stepsToggleBtn.textContent = showAllSteps ? 'Solo lo que buscaste' : `Ver los ${steps.length} pasos`;
    }
  }

  function renderStepsHtml(stepsList) {
    return stepsList
      .map(
        (step, i) =>
          `<button type="button" class="dance-step-chip" role="listitem" data-step-index="${i}" title="Ir a ${escapeHtml(step.name)}">` +
          `<span class="dance-step-time">${formatTime(step.t)}</span>` +
          `<span class="dance-step-name">${escapeHtml(step.name)}</span>` +
          `</button>`
      )
      .join('');
  }

  function getStepIndexAt(time) {
    let index = -1;
    for (let i = 0; i < steps.length; i++) {
      if (time + 0.05 >= steps[i].t) index = i;
      else break;
    }
    return index;
  }

  function getStepEnd(index) {
    if (index + 1 < steps.length) return steps[index + 1].t;
    const dur = video.duration;
    return dur && !isNaN(dur) && dur > 0 ? dur : steps[index].t + 10;
  }

  function updateActiveStep() {
    if (!steps.length || !stepsList) return;
    const index = getStepIndexAt(video.currentTime || 0);
    if (index === currentStepIndex) return;
    currentStepIndex = index;
    stepsList.querySelectorAll('.dance-step-chip').forEach((chip, i) => {
      const isCurrent = i === index;
      chip.classList.toggle('is-current', isCurrent);
      if (isCurrent) chip.setAttribute('aria-current', 'true');
      else chip.removeAttribute('aria-current');
    });
    showCurrentStep();
  }

  /** Corre la fila de pasos hasta el que se está viendo. */
  function showCurrentStep() {
    const chip = stepsList?.querySelector('.dance-step-chip.is-current');
    if (!chip || stepsList.scrollWidth <= stepsList.clientWidth) return;
    const left = chip.offsetLeft - stepsList.offsetLeft - (stepsList.clientWidth - chip.offsetWidth) / 2;
    stepsList.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  }

  function loopStep(index) {
    if (index < 0 || index >= steps.length) return;
    pointA = steps[index].t;
    pointB = Math.max(pointA + 0.2, getStepEnd(index));
    isLoopActive = true;
    updateLoopState();
    video.currentTime = pointA;
    updateActiveStep();
  }

  function goToStep(index) {
    if (index < 0 || index >= steps.length) return;
    const mode = isLoopActive ? 'loop' : 'jump';
    // Si ya estás repitiendo un paso, el nuevo paso también se repite.
    if (isLoopActive) {
      loopStep(index);
    } else {
      video.currentTime = steps[index].t;
      updateActiveStep();
    }
    if (typeof options.onStepJump === 'function') {
      options.onStepJump(index, steps[index], mode);
    }
    const playing = video.play();
    if (playing && typeof playing.catch === 'function') playing.catch(() => {});
  }

  function flashCenterIcon(iconName) {
    if (!centerIcon || !centerIconSymbol) return;
    centerIconSymbol.textContent = iconName;
    centerIcon.classList.remove('animate-pop');
    void centerIcon.offsetWidth; // Forzar reflujo
    centerIcon.classList.add('animate-pop');
    setTimeout(() => {
      centerIcon.classList.remove('animate-pop');
    }, 400);
  }

  // Actualizar marcadores de la línea de tiempo
  function updateTimelineMarkers() {
    const dur = video.duration;
    if (!dur || isNaN(dur) || dur <= 0) {
      markerA.classList.remove('is-visible');
      markerB.classList.remove('is-visible');
      loopRegion.classList.remove('is-active');
      return;
    }

    if (pointA !== null) {
      const pctA = Math.max(0, Math.min(100, (pointA / dur) * 100));
      markerA.style.left = `${pctA}%`;
      markerA.classList.add('is-visible');
    } else {
      markerA.classList.remove('is-visible');
    }

    if (pointB !== null) {
      const pctB = Math.max(0, Math.min(100, (pointB / dur) * 100));
      markerB.style.left = `${pctB}%`;
      markerB.classList.add('is-visible');
    } else {
      markerB.classList.remove('is-visible');
    }

    if (pointA !== null && pointB !== null && pointB > pointA) {
      const pctA = Math.max(0, Math.min(100, (pointA / dur) * 100));
      const pctB = Math.max(0, Math.min(100, (pointB / dur) * 100));
      loopRegion.style.left = `${pctA}%`;
      loopRegion.style.width = `${pctB - pctA}%`;
      loopRegion.classList.add('is-active');
    } else {
      loopRegion.classList.remove('is-active');
    }

    // Actualizar visualizador de texto
    if (pointA !== null || pointB !== null) {
      const textA = pointA !== null ? formatTime(pointA, true) : '--:--';
      const textB = pointB !== null ? formatTime(pointB, true) : '--:--';
      const delta = (pointA !== null && pointB !== null && pointB > pointA)
        ? ` (${(pointB - pointA).toFixed(1)}s)`
        : '';
      loopTimesDisplay.textContent = `A: ${textA} ➔ B: ${textB}${delta}`;
    } else {
      loopTimesDisplay.textContent = 'Sin puntos fijados';
    }
  }

  // Gestión del bucle en tiempo real
  function checkLoopBounds() {
    if (!isLoopActive || pointA === null || pointB === null) return;
    if (pointB <= pointA) return;

    if (video.currentTime >= pointB || video.currentTime < pointA) {
      video.currentTime = pointA;
      if (video.paused) {
        video.play().catch(() => {});
      }
    }
  }

  // --- ACCIONES PRINCIPALES ---

  function togglePlay() {
    if (video.paused) {
      video.play().catch((err) => console.warn('[DancePlayer] Error al reproducir:', err));
    } else {
      video.pause();
    }
  }

  function toggleMirror(force) {
    isMirrored = typeof force === 'boolean' ? force : !isMirrored;
    video.classList.toggle('is-mirrored', isMirrored);
    mirrorBtn.classList.toggle('is-active', isMirrored);
    mirrorBadge.style.display = isMirrored ? 'inline-flex' : 'none';
    if (typeof options.onMirrorChange === 'function') {
      options.onMirrorChange(isMirrored);
    }
  }

  function paintSpeedCycle() {
    speedCycleBtn.textContent = `${playbackSpeed}x`;
    speedCycleBtn.setAttribute('aria-label', `Velocidad ${playbackSpeed}x. Toca para cambiarla`);
    speedCycleBtn.classList.toggle('is-active', playbackSpeed !== 1);
  }

  function setSpeed(speed) {
    playbackSpeed = Number(speed) || 1.0;
    try {
      video.playbackRate = playbackSpeed;
    } catch {}

    speedButtons.forEach((btn) => {
      const val = parseFloat(btn.dataset.speed);
      btn.classList.toggle('is-active', val === playbackSpeed);
    });
    paintSpeedCycle();

    if (playbackSpeed !== 1.0) {
      speedBadge.style.display = 'inline-flex';
      speedBadgeText.textContent = `${playbackSpeed}x`;
    } else {
      speedBadge.style.display = 'none';
    }

    if (typeof options.onSpeedChange === 'function') {
      options.onSpeedChange(playbackSpeed);
    }
  }

  function markPointA(time) {
    const target = typeof time === 'number' ? time : video.currentTime;
    pointA = Math.max(0, target);
    if (pointB !== null && pointB <= pointA) {
      pointB = null; // Reiniciar B si queda antes de A
    }
    isLoopActive = pointB !== null;
    updateLoopState();
  }

  function markPointB(time) {
    const target = typeof time === 'number' ? time : video.currentTime;
    if (pointA !== null && target <= pointA) {
      // Si se marca B antes de A, fijamos A en 0
      pointA = 0;
    }
    pointB = Math.max(pointA !== null ? pointA + 0.2 : 0, target);
    isLoopActive = true;
    updateLoopState();
  }

  function toggleLoop(force) {
    if (pointA === null || pointB === null) {
      // Si no hay puntos, sugerimos fijar A en el momento actual
      if (pointA === null) markPointA();
      return;
    }
    isLoopActive = typeof force === 'boolean' ? force : !isLoopActive;
    updateLoopState();
  }

  function clearLoop() {
    pointA = null;
    pointB = null;
    isLoopActive = false;
    updateLoopState();
  }

  function updateLoopState() {
    toggleLoopBtn.classList.toggle('is-active', isLoopActive);
    toggleLoopBtnText.textContent = isLoopActive ? 'Bucle ON' : 'Bucle OFF';
    loopBadge.style.display = isLoopActive ? 'inline-flex' : 'none';
    if (pointA !== null && pointB !== null) {
      loopBadgeText.textContent = `Bucle [${formatTime(pointA)} ➔ ${formatTime(pointB)}]`;
    } else {
      loopBadgeText.textContent = 'Bucle A-B';
    }
    updateTimelineMarkers();

    if (typeof options.onLoopChange === 'function') {
      options.onLoopChange(pointA, pointB, isLoopActive);
    }
  }

  function nudge(point, delta) {
    if (point === 'a' && pointA !== null) {
      pointA = Math.max(0, pointA + delta);
      if (pointB !== null && pointA >= pointB) pointA = Math.max(0, pointB - 0.2);
    } else if (point === 'b' && pointB !== null) {
      pointB = Math.max((pointA || 0) + 0.2, pointB + delta);
    }
    updateLoopState();
  }

  function skip(seconds) {
    video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
  }

  // --- PANTALLA COMPLETA ---
  // Todo cuelga de la clase `is-fullscreen`. La pantalla completa del navegador se suma donde existe
  // (computadora, Android, iPad); el iPhone solo la da para el reproductor de Apple, que no tiene
  // espejo ni pasos, así que ahí el reproductor cubre la ventana con CSS.
  // Un video horizontal en un teléfono parado se gira para llenar la pantalla: con
  // `screen.orientation.lock` si el navegador deja, o con CSS (`is-rotated`).
  const landscapeQuery = window.matchMedia('(orientation: landscape)');
  let isFsActive = false;
  let nativeFsTriggered = false;
  let sawLandscape = false;
  let hudTimer = null;
  let fsExitAt = -Infinity;

  function isPhone() {
    return window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  }

  function isHorizontalVideo() {
    return video.videoWidth > video.videoHeight;
  }

  function isRotated() {
    return playerRoot.classList.contains('is-rotated') && !landscapeQuery.matches;
  }

  function isHudHidden() {
    return playerRoot.classList.contains('is-hud-hidden');
  }

  function clearHudHideTimer() {
    if (hudTimer) {
      clearTimeout(hudTimer);
      hudTimer = null;
    }
  }

  // Los controles se esconden solos. También en pausa (con más tiempo), para poder ver los pies
  // en el cuadro detenido; pero no antes de la primera reproducción ni al terminar el video.
  function scheduleHudHide() {
    clearHudHideTimer();
    if (!isFsActive) return;
    if (video.paused && (!video.played.length || video.ended)) return;
    const practiceOpen = playerRoot.classList.contains('is-practice-open');
    const delay = practiceOpen ? 7000 : video.paused ? 4000 : 2800;
    hudTimer = setTimeout(() => {
      if (!isFsActive) return;
      if (isScrubbing) scheduleHudHide();
      else playerRoot.classList.add('is-hud-hidden');
    }, delay);
  }

  function wakeHud() {
    playerRoot.classList.remove('is-hud-hidden');
    scheduleHudHide();
  }

  function setPracticeOpen(open) {
    playerRoot.classList.toggle('is-practice-open', open);
    practiceBtn.classList.toggle('is-active', open);
    practiceBtn.setAttribute('aria-expanded', String(open));
    if (open) showCurrentStep();
  }

  function updateFullscreenButtons(inFs) {
    fullscreenBtn.setAttribute('title', inFs ? 'Salir de pantalla completa (Atajo: F)' : 'Pantalla completa (Atajo: F)');
    fullscreenBtn.setAttribute('aria-label', inFs ? 'Salir de pantalla completa' : 'Pantalla completa');
    if (fullscreenIcon) {
      fullscreenIcon.textContent = inFs ? 'fullscreen_exit' : 'fullscreen';
    }
  }

  function nativeFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function exitNativeFullscreen() {
    const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
    if (!exitFs || !nativeFullscreenElement()) return;
    try {
      const res = exitFs.call(document);
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {}
  }

  /** Video horizontal en un teléfono parado: se gira para que llene la pantalla. */
  async function turnForVideo() {
    if (!isFsActive || !isPhone() || !isHorizontalVideo() || landscapeQuery.matches) return;
    if (nativeFsTriggered && screen.orientation && typeof screen.orientation.lock === 'function') {
      try {
        await screen.orientation.lock('landscape');
        await new Promise((resolve) => setTimeout(resolve, 600)); // lo que tarda la pantalla en girar
      } catch {}
    }
    if (isFsActive && !landscapeQuery.matches) playerRoot.classList.add('is-rotated');
  }

  function enterFullscreenMode({ byRotation = false } = {}) {
    if (isFsActive) return;
    isFsActive = true;
    sawLandscape = landscapeQuery.matches;
    playerRoot.classList.add('is-fullscreen');
    document.body.classList.add('dance-fs-locked');

    // Expandir contenedor modal padre para ocupar 100% de la pantalla sin cortes
    const modal = playerRoot.closest('#videoModal');
    if (modal) {
      modal.classList.add('has-fullscreen-player');
    }

    updateFullscreenButtons(true);
    wakeHud();
    options.onFullscreenChange?.(true, byRotation);

    // Se pide sobre el contenedor y no sobre el reproductor: el navegador le pone `transform: none`
    // al elemento en pantalla completa y anularía el giro.
    const requestFs = container.requestFullscreen || container.webkitRequestFullscreen;
    let request;
    if (requestFs && !nativeFullscreenElement()) {
      nativeFsTriggered = true;
      try {
        request = requestFs.call(container, { navigationUI: 'hide' });
      } catch (err) {
        request = Promise.reject(err);
      }
    }
    Promise.resolve(request)
      .catch(() => {
        nativeFsTriggered = false;
      })
      .then(() => {
        // Si salió antes de que el navegador respondiera, no dejarlo en pantalla completa.
        if (isFsActive) turnForVideo();
        else exitNativeFullscreen();
      });
  }

  function exitFullscreenMode() {
    if (!isFsActive) return;
    isFsActive = false;
    fsExitAt = performance.now();
    nativeFsTriggered = false;
    playerRoot.classList.remove('is-fullscreen', 'is-hud-hidden', 'is-rotated');
    setPracticeOpen(false);
    document.body.classList.remove('dance-fs-locked');

    const modal = playerRoot.closest('#videoModal');
    if (modal) {
      modal.classList.remove('has-fullscreen-player');
    }

    updateFullscreenButtons(false);
    clearHudHideTimer();
    try {
      screen.orientation?.unlock?.();
    } catch {}
    exitNativeFullscreen();
    options.onFullscreenChange?.(false);
  }

  function toggleFullscreen() {
    if (isFsActive) {
      exitFullscreenMode();
    } else {
      enterFullscreenMode();
    }
  }

  function handleFsChange() {
    if (!nativeFullscreenElement() && nativeFsTriggered) {
      exitFullscreenMode();
    }
  }

  // Con un video horizontal, girar el teléfono entra a pantalla completa y volver a pararlo sale.
  function handleOrientationChange() {
    if (!isPhone() || !isHorizontalVideo()) return;
    if (landscapeQuery.matches) {
      if (isFsActive) sawLandscape = true;
      else enterFullscreenMode({ byRotation: true });
    } else if (isFsActive && sawLandscape) {
      exitFullscreenMode();
    }
  }

  // Alto real de los controles: con el teléfono parado, el video usa el espacio que queda libre arriba.
  // El ancho se mide aquí y no con @media porque, girado con CSS, la ventana sigue siendo angosta:
  // `is-row`, el panel de pasos cabe en dos filas; `is-wide`, además, todos los controles con texto.
  const hudObserver = new ResizeObserver(([entry]) => {
    playerRoot.style.setProperty('--hud-height', `${Math.ceil(entry.target.offsetHeight)}px`);
    playerRoot.classList.toggle('is-wide', entry.target.offsetWidth >= 640);
    playerRoot.classList.toggle('is-row', entry.target.offsetWidth >= 480);
  });
  hudObserver.observe(container.querySelector('[data-element="bottomHud"]'));

  document.addEventListener('fullscreenchange', handleFsChange);
  document.addEventListener('webkitfullscreenchange', handleFsChange);
  landscapeQuery.addEventListener?.('change', handleOrientationChange);

  // Con los controles escondidos, el primer toque solo los muestra. No se muestran al apoyar el dedo
  // sino al soltarlo (clic): si no, el mismo toque pausaba el video o caía en un botón recién aparecido.
  let tapWakesHud = false;
  playerRoot.addEventListener('pointerdown', (e) => {
    tapWakesHud = isHudHidden() && e.pointerType !== 'mouse';
    if (!tapWakesHud) wakeHud();
  });
  playerRoot.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || !isHudHidden()) wakeHud();
  });

  // --- EVENT LISTENERS DEL VIDEO ---

  video.addEventListener('play', () => {
    playBtnIcon.textContent = 'pause';
    playBtn.setAttribute('aria-label', 'Pausar');
    flashCenterIcon('play_arrow');
    scheduleHudHide();
  });

  video.addEventListener('pause', () => {
    // Un bucle que llega al final del video vuelve a empezar solo: no es una pausa de la persona.
    if (!video.paused || (isLoopActive && video.ended)) return;
    playBtnIcon.textContent = 'play_arrow';
    playBtn.setAttribute('aria-label', 'Reproducir');
    flashCenterIcon('pause');
    wakeHud();
  });

  function checkOrientation() {
    if (video.videoWidth && video.videoHeight) {
      const isVertical = video.videoHeight > video.videoWidth;
      stage.classList.toggle('is-vertical', isVertical);
      playerRoot.classList.toggle('is-vertical', isVertical);
      if (isFsActive && !playerRoot.classList.contains('is-rotated')) turnForVideo();

      if (typeof options.onOrientationDetected === 'function') {
        options.onOrientationDetected(isVertical, {
          width: video.videoWidth,
          height: video.videoHeight
        });
      }
    }
  }

  video.addEventListener('loadedmetadata', () => {
    durationText.textContent = formatTime(video.duration);
    updateTimelineMarkers();
    checkOrientation();
  });

  video.addEventListener('canplay', checkOrientation);

  video.addEventListener('timeupdate', () => {
    if (!isScrubbing) {
      currentTimeText.textContent = formatTime(video.currentTime);
      const dur = video.duration;
      if (dur && !isNaN(dur) && dur > 0) {
        const pct = (video.currentTime / dur) * 100;
        progressFill.style.width = `${pct}%`;
      }
    }
    checkLoopBounds();
    updateActiveStep();
  });

  // Pasos del video
  applyStepFilter();
  // Si llegaste buscando un paso, el video empieza en ese paso.
  function seekToSearchedStep() {
    if (pendingStepSeek === null) return;
    video.currentTime = pendingStepSeek;
    pendingStepSeek = null;
    updateActiveStep();
  }
  video.addEventListener('loadedmetadata', seekToSearchedStep);
  if (video.readyState >= 1) seekToSearchedStep();
  if (stepsToggleBtn) {
    stepsToggleBtn.addEventListener('click', () => {
      showAllSteps = !showAllSteps;
      applyStepFilter();
    });
  }
  if (stepsList) {
    stepsList.addEventListener('click', (e) => {
      const chip = e.target.closest('.dance-step-chip');
      if (!chip) return;
      goToStep(Number(chip.dataset.stepIndex));
    });
  }
  if (repeatStepBtn) {
    repeatStepBtn.addEventListener('click', () => {
      const index = Math.max(0, getStepIndexAt(video.currentTime || 0));
      loopStep(index);
      if (typeof options.onStepJump === 'function' && steps[index]) {
        options.onStepJump(index, steps[index], 'repeat');
      }
      const playing = video.play();
      if (playing && typeof playing.catch === 'function') playing.catch(() => {});
    });
  }

  // Clic en el video reproduce/pausa o despierta controles en móvil
  // El segundo clic de un doble clic en «Salir» cae sobre el video: no cuenta.
  const justLeftFullscreen = () => performance.now() - fsExitAt < 500;
  stage.addEventListener('click', (e) => {
    if (justLeftFullscreen()) return;
    if (e.target.closest('.dance-status-badge') || e.target.closest('.dance-fs-close-btn')) return;

    if (tapWakesHud) {
      tapWakesHud = false;
      wakeHud();
      return;
    }

    togglePlay();
  });

  // Doble clic con el mouse, como en cualquier reproductor. En el teléfono, dos toques son dos toques.
  stage.addEventListener('dblclick', () => {
    if (window.matchMedia('(pointer: fine)').matches && !justLeftFullscreen()) toggleFullscreen();
  });

  // Barra de progreso y scrubber
  function seekTo(event) {
    const rect = timelineBar.getBoundingClientRect();
    // Girada con CSS, la barra corre de arriba hacia abajo en la pantalla.
    const along = isRotated() ? (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width;
    const pct = Math.max(0, Math.min(1, along));
    if (video.duration) {
      video.currentTime = pct * video.duration;
      progressFill.style.width = `${pct * 100}%`;
      currentTimeText.textContent = formatTime(video.currentTime);
    }
  }

  timelineBar.addEventListener('pointerdown', (e) => {
    isScrubbing = true;
    seekTo(e);
    timelineBar.setPointerCapture(e.pointerId);
  });

  timelineBar.addEventListener('pointermove', (e) => {
    if (isScrubbing) {
      seekTo(e);
    }
  });

  function endScrub() {
    isScrubbing = false;
  }
  timelineBar.addEventListener('pointerup', endScrub);
  timelineBar.addEventListener('pointercancel', endScrub);

  // Botones de control
  playBtn.addEventListener('click', togglePlay);
  skipBackBtn.addEventListener('click', () => skip(-3));
  skipForwardBtn.addEventListener('click', () => skip(3));
  mirrorBtn.addEventListener('click', () => toggleMirror());
  fullscreenBtn.addEventListener('click', toggleFullscreen);
  practiceBtn.addEventListener('click', () => {
    setPracticeOpen(!playerRoot.classList.contains('is-practice-open'));
    scheduleHudHide();
  });
  speedCycleBtn.addEventListener('click', () => {
    setSpeed(SPEED_CYCLE[(SPEED_CYCLE.indexOf(playbackSpeed) + 1) % SPEED_CYCLE.length]);
  });

  if (fsExitTopBtn) {
    fsExitTopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      exitFullscreenMode();
    });
  }

  speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setSpeed(parseFloat(btn.dataset.speed));
    });
  });

  markABtn.addEventListener('click', () => markPointA());
  markBBtn.addEventListener('click', () => markPointB());
  toggleLoopBtn.addEventListener('click', () => toggleLoop());
  clearLoopBtn.addEventListener('click', clearLoop);

  // Atajos de teclado (cuando no se está escribiendo en un input)
  function handleKeyDown(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    // Cmd+F, Cmd+A, Ctrl+L… son del navegador, no del reproductor.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isFsActive) wakeHud();

    if (e.code === 'Escape' && isFsActive) {
      e.preventDefault();
      exitFullscreenMode();
    } else if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'KeyM') {
      e.preventDefault();
      toggleMirror();
    } else if (e.code === 'KeyA') {
      e.preventDefault();
      markPointA();
    } else if (e.code === 'KeyB') {
      e.preventDefault();
      markPointB();
    } else if (e.code === 'KeyL') {
      e.preventDefault();
      toggleLoop();
    } else if (e.code === 'KeyF') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      skip(-3);
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      skip(3);
    } else if (e.code === 'Digit1') {
      e.preventDefault();
      setSpeed(0.75);
    } else if (e.code === 'Digit2') {
      e.preventDefault();
      setSpeed(1.0);
    } else if (e.code === 'Digit3') {
      e.preventDefault();
      setSpeed(1.25);
    }
  }

  window.addEventListener('keydown', handleKeyDown);

  // Inicializar estado inicial
  updateLoopState();

  // API pública del reproductor
  return {
    videoElement: video,
    rootElement: playerRoot,
    setSource(url, meta = {}) {
      video.pause();
      video.src = url;
      video.load();
      if (meta.tags) {
        tags = [...meta.tags];
        tagsRow.innerHTML = renderTagsHtml(tags);
      }
      if (meta.steps !== undefined) {
        steps = normalizeSteps(meta.steps);
        currentStepIndex = -1;
        if (stepsList) stepsList.innerHTML = renderStepsHtml(steps);
        if (stepsPanel) stepsPanel.hidden = !steps.length;
        stepQuery = String(meta.stepQuery || '').trim();
        matchedSteps = findMatchingSteps(steps, stepQuery);
        showAllSteps = matchedSteps.length === 0;
        pendingStepSeek = matchedSteps.length ? steps[matchedSteps[0]].t : null;
        applyStepFilter();
      }
      if (meta.initialLoopA !== undefined) pointA = meta.initialLoopA;
      if (meta.initialLoopB !== undefined) pointB = meta.initialLoopB;
      isLoopActive = Boolean(pointA !== null && pointB !== null);
      updateLoopState();
      checkOrientation();
    },
    toggleMirror,
    setSpeed,
    markPointA,
    markPointB,
    toggleLoop,
    clearLoop,
    toggleFullscreen,
    isFullscreen: () => isFsActive,
    exitFullscreen: exitFullscreenMode,
    play() {
      return video.play();
    },
    pause() {
      video.pause();
    },
    destroy() {
      window.removeEventListener('keydown', handleKeyDown);
      hudObserver.disconnect();
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      landscapeQuery.removeEventListener?.('change', handleOrientationChange);
      clearHudHideTimer();
      exitFullscreenMode();
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
      container.innerHTML = '';
    }
  };
}
