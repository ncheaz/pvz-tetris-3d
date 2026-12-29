// PvZ Seed-Packet HUD for Lawnfall.
// Pure DOM layer: no Three.js imports. Observes engine snapshots and forwards
// user intents through handler callbacks supplied by the app controller.

import { PLANTS, PIECE_TYPES, POWER_UPS, MODES } from '../engine/constants.js';
import { getCells, getBoundingSize } from '../engine/tetrominoes.js';

const MODE_META = Object.freeze({
  adventure: {
    title: 'Adventure Waves',
    desc: 'Classic wave defense',
    icon: '🧟',
  },
  zen: {
    title: 'Zen Garden',
    desc: 'Gentle endless stacking',
    icon: '🌿',
  },
  blitz: {
    title: 'Crazy Dave Blitz',
    desc: '2-minute score attack',
    icon: '⏱',
  },
});

const POWER_UP_ICONS = Object.freeze({
  cherryBomb: '🍒',
  iceShroom: '❄',
  jalapeno: '🌶',
});

const POWER_UP_IMAGES = Object.freeze({
  cherryBomb: '/assets/plants/cherrybomb.jpg',
  iceShroom: '/assets/plants/ice-shroom.jpg',
  jalapeno: '/assets/plants/jalapeno.jpg',
});

const START_CREST_IMAGES = Object.freeze([
  '/assets/plants/peashooter.jpg',
  '/assets/plants/sunflower.jpg',
  '/assets/plants/wallnut.jpg',
  '/assets/plants/cherrybomb.jpg',
]);

const POWER_UP_TESTIDS = Object.freeze({
  cherryBomb: 'powerup-cherry',
  iceShroom: 'powerup-ice',
  jalapeno: 'powerup-jalapeno',
});

const GAMEOVER_COPY = Object.freeze({
  zombies: {
    title: 'THE ZOMBIES ATE YOUR BRAINS!',
    subtitle: 'The horde broke through your last lawnmower.',
  },
  topout: {
    title: 'THE WELL TOPPED OUT!',
    subtitle: 'The garden planter overflowed with plants and zombies.',
  },
  time: {
    title: "TIME'S UP!",
    subtitle: 'Crazy Dave Blitz has ended — here is your harvest.',
  },
});

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function buildPlantLegend() {
  return PIECE_TYPES.map((type) => {
    const plant = PLANTS[type];
    const thumbUrl = `/assets/plants/${plant.plantId}.jpg`;
    return `<li class="legend-item" title="${escapeHtml(plant.trait)}">
      <img class="plant-guide-thumb" src="${escapeHtml(thumbUrl)}" alt="" aria-hidden="true" loading="eager" style="border-color:${plant.accent}" />
      <span class="legend-key">${type}</span>
      <span class="legend-name">${escapeHtml(plant.name)}</span>
    </li>`;
  }).join('');
}

function buildStartCrest() {
  return `<div class="start-crest" aria-hidden="true">
    ${START_CREST_IMAGES.map(
      (src) =>
        `<span class="crest-medallion"><img src="${escapeHtml(src)}" alt="" loading="eager" /></span>`,
    ).join('')}
  </div>`;
}

function buildModeButtons() {
  return MODES.map((mode) => {
    const meta = MODE_META[mode] || { title: mode, desc: '', icon: '🎮' };
    const selected = mode === 'adventure';
    return `<button
      class="mode-btn${selected ? ' selected' : ''}"
      data-testid="mode-${mode}"
      data-mode="${mode}"
      type="button"
      aria-pressed="${selected ? 'true' : 'false'}"
    >
      <span class="mode-icon">${meta.icon}</span>
      <span class="mode-title">${escapeHtml(meta.title)}</span>
      <span class="mode-desc">${escapeHtml(meta.desc)}</span>
    </button>`;
  }).join('');
}

function buildPowerUpButtons() {
  return Object.entries(POWER_UPS)
    .map(([id, def]) => {
      const icon = POWER_UP_ICONS[id] || '✨';
      const artUrl = POWER_UP_IMAGES[id];
      return `<button
        class="seed-packet packet-${id}"
        data-testid="${POWER_UP_TESTIDS[id]}"
        data-powerup="${id}"
        data-cost="${def.cost}"
        type="button"
        title="${escapeHtml(def.name)} (${def.cost} Sun) — key ${def.key}"
      >
        <span class="packet-key">${def.key}</span>
        ${
          artUrl
            ? `<img class="seed-packet-art" src="${escapeHtml(artUrl)}" alt="" aria-hidden="true" loading="eager" />`
            : `<span class="packet-icon">${icon}</span>`
        }
        <span class="packet-text">
          <span class="packet-name">${escapeHtml(def.name)}</span>
          <span class="packet-cost">☀ ${def.cost}</span>
        </span>
      </button>`;
    })
    .join('');
}

function buildMarkup() {
  return `
    <section class="start-screen screen-overlay" data-testid="start-screen">
      <div class="start-card">
        <div class="start-kicker">🌻 PLANTS vs. ZOMBIES × TETRIS 🌻</div>
        <h1 class="game-title">LAWNFALL</h1>
        ${buildStartCrest()}
        <p class="game-subtitle">Plants vs. Zombies 3D Tetris</p>
        <p class="game-tagline">Stack the plant packets, clear lines to fire lawn volleys, and blast the zombie horde before it reaches your porch.</p>
        <div class="mode-picker" role="group" aria-label="Game mode">
          ${buildModeButtons()}
        </div>
        <button class="play-btn" data-testid="start-game-btn" type="button">PLAY!</button>
        <div class="controls-cheat">
          <span><b>← →</b> Move</span>
          <span><b>↑ / X</b> Rotate</span>
          <span><b>Z</b> Rotate CCW</span>
          <span><b>↓</b> Soft Drop</span>
          <span><b>Space</b> Hard Drop</span>
          <span><b>C</b> Hold</span>
          <span><b>1 2 3</b> Power-Ups</span>
          <span><b>V</b> Camera</span>
          <span><b>P</b> Pause</span>
        </div>
      </div>
    </section>

    <section class="gameplay-hud" data-testid="gameplay-hud" hidden>
      <header class="top-bar">
        <div class="brand-chip">
          <span class="brand-icon">🌻</span>
          <span class="brand-name">LAWNFALL</span>
        </div>

        <div class="seed-bank">
          <div class="sun-bank" title="Sun currency">
            <span class="sun-icon">☀</span>
            <div class="sun-text">
              <span class="sun-label">SUN</span>
              <strong data-testid="sun-count">50</strong>
            </div>
          </div>
          <div class="packet-row">
            ${buildPowerUpButtons()}
          </div>
        </div>

        <div class="stats-strip">
          <div class="stat">
            <span class="stat-label">SCORE</span>
            <strong data-testid="score-value">0</strong>
          </div>
          <div class="stat">
            <span class="stat-label">HIGH</span>
            <strong data-testid="highscore-value">0</strong>
          </div>
          <div class="stat">
            <span class="stat-label">LEVEL</span>
            <strong data-testid="level-value">1</strong>
          </div>
          <div class="stat">
            <span class="stat-label">LINES</span>
            <strong data-testid="lines-value">0</strong>
          </div>
        </div>

        <div class="top-actions">
          <button class="hud-btn camera-btn" data-testid="camera-btn" type="button" title="Cycle camera (V)">
            <span class="btn-icon">📷</span>
            <span data-role="camera-label">Classic</span>
          </button>
          <button class="hud-btn pause-btn" data-testid="pause-btn" type="button" title="Pause (P)">
            <span class="btn-icon">⏸</span>
            <span>Pause</span>
          </button>
          <div class="hud-extensions" data-testid="hud-extensions"></div>
        </div>
      </header>

      <div class="wave-strip">
        <div class="wave-info">
          <span class="wave-label">WAVE</span>
          <strong data-testid="wave-value">1</strong>
          <div class="wave-meter" data-testid="wave-progress" role="progressbar" aria-label="Wave progress">
            <div class="wave-meter-fill" data-role="wave-fill"></div>
          </div>
        </div>
        <div class="strip-chips">
          <span class="strip-chip threat-chip" title="Zombies on the lawn">
            🧟 <strong data-testid="zombie-count">0</strong>
          </span>
          <span class="strip-chip mower-chip" title="Lawnmowers remaining">
            🚜 <strong data-testid="lawnmowers-value">2</strong>
          </span>
          <span class="strip-chip timer-chip" data-role="timer-wrap" hidden>
            ⏱ <strong data-testid="time-value">2:00</strong>
          </span>
          <span class="strip-chip freeze-chip" data-role="freeze-chip" hidden>
            ❄ <strong data-role="freeze-value">0.0s</strong>
          </span>
        </div>
      </div>

      <aside class="sidebar left-sidebar">
        <div class="panel hold-panel">
          <h2>HOLD <span class="panel-hint">C</span></h2>
          <div class="preview-box" data-testid="hold-preview"></div>
        </div>
        <div class="panel legend-panel">
          <h2>PLANT GUIDE</h2>
          <ul class="plant-legend">${buildPlantLegend()}</ul>
        </div>
      </aside>

      <aside class="sidebar right-sidebar">
        <div class="panel next-panel">
          <h2>NEXT</h2>
          <div class="next-preview" data-testid="next-preview"></div>
        </div>
        <div class="panel defense-panel">
          <h2>DEFENSE</h2>
          <div class="defense-row"><span>Combo</span><strong data-role="combo-value">0</strong></div>
          <div class="defense-row"><span>Back-to-Back</span><strong data-role="b2b-value">—</strong></div>
          <div class="defense-row"><span>Defeated</span><strong data-role="defeated-value">0</strong></div>
          <div class="defense-row"><span>Power-Ups</span><strong data-role="powerups-value">0</strong></div>
        </div>
        <div class="action-banner" data-testid="action-banner">DEFEND THE LAWN</div>
      </aside>
    </section>

    <div class="screen-overlay pause-overlay" data-testid="pause-overlay" hidden>
      <div class="modal-card">
        <h2>GARDEN PAUSED</h2>
        <p class="modal-subtitle">The zombies are politely waiting...</p>
        <div class="modal-actions">
          <button class="primary-btn" data-testid="resume-btn" type="button">Resume</button>
          <button class="secondary-btn" data-testid="pause-restart-btn" type="button">Restart</button>
        </div>
      </div>
    </div>

    <div class="screen-overlay gameover-overlay" data-testid="gameover-overlay" hidden>
      <div class="modal-card danger-card">
        <h2 data-testid="gameover-title">GAME OVER</h2>
        <p class="modal-subtitle" data-role="gameover-subtitle"></p>
        <div class="gameover-stats">
          <div><span>Score</span><strong data-role="go-score">0</strong></div>
          <div><span>Lines</span><strong data-role="go-lines">0</strong></div>
          <div><span>Wave</span><strong data-role="go-wave">1</strong></div>
          <div><span>Zombies Defeated</span><strong data-role="go-zombies">0</strong></div>
        </div>
        <button class="primary-btn" data-testid="restart-btn" type="button">PLAY AGAIN</button>
      </div>
    </div>
  `;
}

function renderPiecePreview(container, type) {
  container.innerHTML = '';
  if (!type || !PLANTS[type]) {
    const empty = document.createElement('div');
    empty.className = 'preview-empty';
    empty.textContent = '—';
    container.appendChild(empty);
    return;
  }

  const plant = PLANTS[type];
  const { width, height } = getBoundingSize(type, 0);
  const filled = new Set(getCells(type, 0).map(([x, y]) => `${x}:${y}`));

  const grid = document.createElement('div');
  grid.className = 'piece-grid';
  grid.dataset.piece = type;
  grid.style.gridTemplateColumns = `repeat(${width}, var(--preview-cell))`;
  grid.style.gridTemplateRows = `repeat(${height}, var(--preview-cell))`;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = document.createElement('span');
      cell.className = 'piece-cell';
      if (filled.has(`${x}:${y}`)) {
        cell.classList.add('filled');
        cell.style.backgroundColor = plant.color;
        cell.style.borderColor = plant.accent;
        cell.title = plant.name;
      }
      grid.appendChild(cell);
    }
  }
  container.appendChild(grid);
}

export class GameHud {
  constructor(root, handlers = {}) {
    this.root = root || null;
    this.handlers = handlers || {};
    this.selectedMode = 'adventure';
    this._lastSnapshot = null;
    this._previewState = { hold: '', next: '' };
    this._cameraPreset = 'classic';

    if (!this.root) return;
    this.root.innerHTML = buildMarkup();
    this._queryElements();
    this._bindEvents();
    this._renderOverlays({ status: 'idle' });
    this._updateCameraLabel('classic');
  }

  _queryElements() {
    const q = (selector) => this.root.querySelector(selector);
    this.el = {
      startScreen: q('[data-testid="start-screen"]'),
      gameplayHud: q('[data-testid="gameplay-hud"]'),
      startBtn: q('[data-testid="start-game-btn"]'),
      modeButtons: [...this.root.querySelectorAll('.mode-btn')],
      sunCount: q('[data-testid="sun-count"]'),
      powerUpButtons: {
        cherryBomb: q('[data-testid="powerup-cherry"]'),
        iceShroom: q('[data-testid="powerup-ice"]'),
        jalapeno: q('[data-testid="powerup-jalapeno"]'),
      },
      score: q('[data-testid="score-value"]'),
      highScore: q('[data-testid="highscore-value"]'),
      level: q('[data-testid="level-value"]'),
      lines: q('[data-testid="lines-value"]'),
      wave: q('[data-testid="wave-value"]'),
      waveFill: q('[data-role="wave-fill"]'),
      zombieCount: q('[data-testid="zombie-count"]'),
      lawnmowers: q('[data-testid="lawnmowers-value"]'),
      timerWrap: q('[data-role="timer-wrap"]'),
      timeValue: q('[data-testid="time-value"]'),
      freezeChip: q('[data-role="freeze-chip"]'),
      freezeValue: q('[data-role="freeze-value"]'),
      holdPreview: q('[data-testid="hold-preview"]'),
      nextPreview: q('[data-testid="next-preview"]'),
      actionBanner: q('[data-testid="action-banner"]'),
      cameraBtn: q('[data-testid="camera-btn"]'),
      cameraLabel: q('[data-role="camera-label"]'),
      pauseBtn: q('[data-testid="pause-btn"]'),
      hudExtensions: q('[data-testid="hud-extensions"]'),
      pauseOverlay: q('[data-testid="pause-overlay"]'),
      resumeBtn: q('[data-testid="resume-btn"]'),
      pauseRestartBtn: q('[data-testid="pause-restart-btn"]'),
      gameoverOverlay: q('[data-testid="gameover-overlay"]'),
      gameoverTitle: q('[data-testid="gameover-title"]'),
      gameoverSubtitle: q('[data-role="gameover-subtitle"]'),
      restartBtn: q('[data-testid="restart-btn"]'),
      goScore: q('[data-role="go-score"]'),
      goLines: q('[data-role="go-lines"]'),
      goWave: q('[data-role="go-wave"]'),
      goZombies: q('[data-role="go-zombies"]'),
      combo: q('[data-role="combo-value"]'),
      b2b: q('[data-role="b2b-value"]'),
      defeated: q('[data-role="defeated-value"]'),
      powerUpsUsed: q('[data-role="powerups-value"]'),
    };
  }

  _bindEvents() {
    for (const button of this.el.modeButtons) {
      button.addEventListener('click', () => {
        this.setSelectedMode(button.dataset.mode);
      });
    }

    if (this.el.startBtn) {
      this.el.startBtn.addEventListener('click', () => {
        this.handlers.onStart?.(this.selectedMode);
      });
    }

    for (const [id, button] of Object.entries(this.el.powerUpButtons)) {
      if (!button) continue;
      button.addEventListener('click', () => {
        if (button.disabled) return;
        this.handlers.onPowerUp?.(id);
      });
    }

    this.el.pauseBtn?.addEventListener('click', () => {
      this.handlers.onTogglePause?.();
    });

    this.el.cameraBtn?.addEventListener('click', () => {
      this.handlers.onCycleCamera?.();
    });

    this.el.resumeBtn?.addEventListener('click', () => {
      this.handlers.onResume?.();
    });

    this.el.pauseRestartBtn?.addEventListener('click', () => {
      this.handlers.onRestart?.();
    });

    this.el.restartBtn?.addEventListener('click', () => {
      this.handlers.onRestart?.();
    });
  }

  getSelectedMode() {
    return this.selectedMode;
  }

  setSelectedMode(mode) {
    if (!MODES.includes(mode)) return;
    this.selectedMode = mode;
    for (const button of this.el?.modeButtons || []) {
      const isSelected = button.dataset.mode === mode;
      button.classList.toggle('selected', isSelected);
      button.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }
  }

  showStartScreen() {
    if (!this.root) return;
    if (this.el.startScreen) this.el.startScreen.hidden = false;
    if (this.el.gameplayHud) this.el.gameplayHud.hidden = true;
    if (this.el.pauseOverlay) this.el.pauseOverlay.hidden = true;
    if (this.el.gameoverOverlay) this.el.gameoverOverlay.hidden = true;
  }

  showGameplay() {
    if (!this.root) return;
    if (this.el.startScreen) this.el.startScreen.hidden = true;
    if (this.el.gameplayHud) this.el.gameplayHud.hidden = false;
    if (this.el.pauseOverlay) this.el.pauseOverlay.hidden = true;
    if (this.el.gameoverOverlay) this.el.gameoverOverlay.hidden = true;
  }

  setCameraPreset(name) {
    this._cameraPreset = name || this._cameraPreset;
    this._updateCameraLabel(this._cameraPreset);
  }

  _updateCameraLabel(name) {
    if (!this.el?.cameraLabel) return;
    const label = String(name || 'classic');
    this.el.cameraLabel.textContent = label.charAt(0).toUpperCase() + label.slice(1);
  }

  update(snapshot) {
    if (!this.root || !snapshot) return;
    this._lastSnapshot = snapshot;
    const status = snapshot.status || 'idle';

    if (status === 'idle') {
      if (this.el.startScreen) this.el.startScreen.hidden = false;
      if (this.el.gameplayHud) this.el.gameplayHud.hidden = true;
    } else {
      if (this.el.startScreen) this.el.startScreen.hidden = true;
      if (this.el.gameplayHud) this.el.gameplayHud.hidden = false;
    }

    this._renderStats(snapshot);
    this._renderPowerUps(snapshot);
    this._renderPreviews(snapshot);
    this._renderOverlays(snapshot);
  }

  _renderStats(snapshot) {
    const set = (el, value) => {
      if (el) el.textContent = String(value);
    };

    set(this.el.sunCount, snapshot.sun ?? 0);
    set(this.el.score, snapshot.score ?? 0);
    set(this.el.highScore, snapshot.highScore ?? 0);
    set(this.el.level, snapshot.level ?? 1);
    set(this.el.lines, snapshot.lines ?? 0);
    set(this.el.wave, snapshot.wave ?? 1);
    set(this.el.zombieCount, Array.isArray(snapshot.zombies) ? snapshot.zombies.length : 0);
    set(this.el.lawnmowers, snapshot.lawnmowers ?? 0);

    const progress = Math.max(0, Math.min(1, Number(snapshot.waveProgress) || 0));
    if (this.el.waveFill) this.el.waveFill.style.width = `${Math.round(progress * 100)}%`;

    const isBlitz = snapshot.mode === 'blitz' && snapshot.timeRemainingMs !== null && snapshot.timeRemainingMs !== undefined;
    if (this.el.timerWrap) this.el.timerWrap.hidden = !isBlitz;
    if (isBlitz) set(this.el.timeValue, formatTime(snapshot.timeRemainingMs));

    const freezeTimer = Number(snapshot.freezeTimer) || 0;
    if (this.el.freezeChip) this.el.freezeChip.hidden = freezeTimer <= 0;
    if (freezeTimer > 0) set(this.el.freezeValue, `${(freezeTimer / 1000).toFixed(1)}s`);

    const stats = snapshot.stats || {};
    set(this.el.combo, snapshot.combo ?? 0);
    set(this.el.b2b, snapshot.backToBack ? 'ACTIVE' : '—');
    set(this.el.defeated, stats.zombiesDefeated ?? 0);
    set(this.el.powerUpsUsed, stats.powerUpsUsed ?? 0);

    const banner = snapshot.lastActionBanner || 'DEFEND THE LAWN';
    if (this.el.actionBanner && this.el.actionBanner.textContent !== banner) {
      this.el.actionBanner.textContent = banner;
      this.el.actionBanner.classList.remove('pop');
      // Restart the pop animation without forcing layout in non-DOM environments.
      if (typeof this.el.actionBanner.getBoundingClientRect === 'function') {
        void this.el.actionBanner.offsetWidth;
      }
      this.el.actionBanner.classList.add('pop');
    }
  }

  _renderPowerUps(snapshot) {
    const sun = Number(snapshot.sun) || 0;
    const canAct = snapshot.status === 'playing';
    for (const [id, button] of Object.entries(this.el.powerUpButtons)) {
      if (!button) continue;
      const def = POWER_UPS[id];
      const affordable = sun >= def.cost;
      button.disabled = !canAct || !affordable;
      button.classList.toggle('insufficient', !affordable);
      button.classList.toggle('ready', canAct && affordable);
      button.setAttribute('aria-disabled', button.disabled ? 'true' : 'false');
      if (id === 'iceShroom') {
        button.classList.toggle('active', (Number(snapshot.freezeTimer) || 0) > 0);
      }
    }
  }

  _renderPreviews(snapshot) {
    const holdSig = `${snapshot.hold || ''}:${snapshot.holdLocked ? '1' : '0'}`;
    if (holdSig !== this._previewState.hold) {
      this._previewState.hold = holdSig;
      renderPiecePreview(this.el.holdPreview, snapshot.hold);
      if (this.el.holdPreview) {
        this.el.holdPreview.classList.toggle('locked', Boolean(snapshot.holdLocked));
      }
    }

    const queue = Array.isArray(snapshot.nextQueue) ? snapshot.nextQueue : [];
    const nextSig = queue.slice(0, 4).join(',');
    if (nextSig !== this._previewState.next) {
      this._previewState.next = nextSig;
      if (this.el.nextPreview) {
        this.el.nextPreview.innerHTML = '';
        for (const type of queue.slice(0, 4)) {
          const slot = document.createElement('div');
          slot.className = 'next-slot';
          slot.dataset.piece = type;
          renderPiecePreview(slot, type);
          this.el.nextPreview.appendChild(slot);
        }
      }
    }
  }

  _renderOverlays(snapshot) {
    const status = snapshot.status || 'idle';
    if (this.el.pauseOverlay) this.el.pauseOverlay.hidden = status !== 'paused';
    const showGameOver = status === 'gameover';
    if (this.el.gameoverOverlay) this.el.gameoverOverlay.hidden = !showGameOver;

    if (showGameOver) {
      const copy = GAMEOVER_COPY[snapshot.gameOverReason] || {
        title: 'GAME OVER',
        subtitle: 'The lawn defense has ended.',
      };
      if (this.el.gameoverTitle) this.el.gameoverTitle.textContent = copy.title;
      if (this.el.gameoverSubtitle) this.el.gameoverSubtitle.textContent = copy.subtitle;
      if (this.el.goScore) this.el.goScore.textContent = String(snapshot.score ?? 0);
      if (this.el.goLines) this.el.goLines.textContent = String(snapshot.lines ?? 0);
      if (this.el.goWave) this.el.goWave.textContent = String(snapshot.wave ?? 1);
      if (this.el.goZombies) {
        this.el.goZombies.textContent = String(snapshot.stats?.zombiesDefeated ?? 0);
      }
    }
  }
}
