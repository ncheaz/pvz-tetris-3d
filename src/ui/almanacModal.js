// Crazy Dave's Almanac, atmosphere badge, per-mode leaderboard, and achievements UI.
// Pure DOM layer: no Three.js imports. Reads pure data/stores supplied by the app.

import '../styles/almanac.css';
import { MODES } from '../engine/constants.js';
import {
  ACHIEVEMENTS,
  PLANT_ALMANAC,
  ZOMBIE_ALMANAC,
  getAtmospherePhase,
} from '../modes/modeRegistry.js';

const TABS = Object.freeze(['plants', 'zombies', 'leaderboard']);

const MODE_LABELS = Object.freeze({
  adventure: 'Adventure Waves',
  zen: 'Zen Garden',
  blitz: 'Crazy Dave Blitz',
});

const MODE_ICONS = Object.freeze({
  adventure: '🧟',
  zen: '🌿',
  blitz: '⏱',
});

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildPlantCards() {
  return PLANT_ALMANAC.map(
    (plant) => `
      <article class="almanac-card almanac-plant-card" data-plant-type="${escapeHtml(plant.type)}" data-testid="almanac-plant-${escapeHtml(plant.type)}">
        <div class="almanac-card-head">
          <img class="almanac-card-art" src="${escapeHtml(plant.assetUrl)}" alt="${escapeHtml(plant.name)}" loading="eager" />
          <div>
            <span class="almanac-card-kicker">PIECE ${escapeHtml(plant.type)}</span>
            <h3 class="almanac-card-title">${escapeHtml(plant.name)}</h3>
          </div>
        </div>
        <p class="almanac-card-ability">${escapeHtml(plant.ability)}</p>
        <p class="almanac-card-quip">🧢 Crazy Dave: “${escapeHtml(plant.quip)}”</p>
      </article>`,
  ).join('');
}

function buildZombieCards() {
  return ZOMBIE_ALMANAC.map(
    (zombie) => `
      <article class="almanac-card almanac-zombie-card" data-zombie-id="${escapeHtml(zombie.id)}" data-testid="almanac-zombie-${escapeHtml(zombie.id)}">
        <div class="almanac-card-head">
          <img class="almanac-card-art almanac-zombie-art" src="${escapeHtml(zombie.assetUrl)}" alt="${escapeHtml(zombie.name)}" loading="eager" />
          <div>
            <span class="almanac-card-kicker">ZOMBIE</span>
            <h3 class="almanac-card-title">${escapeHtml(zombie.name)}</h3>
          </div>
        </div>
        <div class="almanac-zombie-stats">
          <span>❤️ HP <strong>${escapeHtml(zombie.hp)}</strong></span>
          <span>💨 Speed <strong>${escapeHtml(zombie.speedLabel)}</strong></span>
        </div>
        <p class="almanac-card-ability">${escapeHtml(zombie.counter)}</p>
      </article>`,
  ).join('');
}

function buildLeaderboardMarkup(leaderboardStore) {
  const store = leaderboardStore;
  const getTop = (mode) => {
    try {
      return store && typeof store.getTopScores === 'function'
        ? store.getTopScores(mode) || []
        : [];
    } catch {
      return [];
    }
  };
  const isUnlocked = (id) => {
    try {
      if (!store) return false;
      if (typeof store.isUnlocked === 'function') return Boolean(store.isUnlocked(id));
      if (typeof store.getUnlockedIds === 'function') {
        return (store.getUnlockedIds() || []).includes(id);
      }
    } catch {
      /* ignore storage failures */
    }
    return false;
  };

  const boards = MODES.map((mode) => {
    const scores = getTop(mode).slice(0, 10);
    const rows = scores.length
      ? scores
          .map(
            (entry, index) => `
              <tr>
                <td class="almanac-rank">#${index + 1}</td>
                <td class="almanac-score">${escapeHtml(entry.score)}</td>
                <td>${escapeHtml(entry.wave ?? 1)}</td>
                <td>${escapeHtml(entry.lines ?? 0)}</td>
              </tr>`,
          )
          .join('')
      : `<tr class="almanac-empty-row"><td colspan="4">No runs recorded yet — defend the lawn!</td></tr>`;
    return `
      <section class="almanac-board" data-board-mode="${escapeHtml(mode)}" data-testid="almanac-board-${escapeHtml(mode)}">
        <h3>${MODE_ICONS[mode] || '🎮'} ${escapeHtml(MODE_LABELS[mode] || mode)}</h3>
        <table class="almanac-table">
          <thead>
            <tr><th>Rank</th><th>Score</th><th>Wave</th><th>Lines</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </section>`;
  }).join('');

  const unlockedCount = ACHIEVEMENTS.filter((achievement) => isUnlocked(achievement.id)).length;
  const badges = ACHIEVEMENTS.map((achievement) => {
    const unlocked = isUnlocked(achievement.id);
    return `
      <article
        class="almanac-achievement-card${unlocked ? ' unlocked' : ' locked'}"
        data-achievement-id="${escapeHtml(achievement.id)}"
        data-unlocked="${unlocked ? 'true' : 'false'}"
        data-testid="almanac-achievement-${escapeHtml(achievement.id)}"
        title="${escapeHtml(achievement.description)}"
      >
        <span class="achievement-icon">${unlocked ? escapeHtml(achievement.icon) : '🔒'}</span>
        <div class="achievement-copy">
          <strong>${escapeHtml(achievement.name)}</strong>
          <span>${escapeHtml(achievement.description)}</span>
          <em>${unlocked ? 'Unlocked' : 'Locked'}</em>
        </div>
      </article>`;
  }).join('');

  return `
    <div class="almanac-leaderboard">
      <div class="almanac-boards">${boards}</div>
    </div>
    <div class="almanac-achievements">
      <h3 class="almanac-achievements-title">🏆 Achievements <span>${unlockedCount} / ${ACHIEVEMENTS.length}</span></h3>
      <div class="almanac-achievement-grid">${badges}</div>
    </div>`;
}

function buildHudMarkup() {
  return `
    <span class="atmosphere-badge" data-testid="atmosphere-badge" data-phase="day" title="Lawn atmosphere">☀️ DAY</span>
    <button class="hud-btn almanac-btn" data-testid="almanac-btn" type="button" title="Open Crazy Dave's Almanac">📖 Almanac</button>
  `;
}

function buildModalMarkup() {
  return `
    <div class="almanac-overlay" data-testid="almanac-modal" hidden>
      <section class="almanac-dialog" role="dialog" aria-modal="true" aria-label="Crazy Dave's Almanac">
        <header class="almanac-header">
          <div>
            <span class="almanac-kicker">🌻 CRAZY DAVE'S GARDEN GUIDE 🌻</span>
            <h2>CRAZY DAVE'S ALMANAC</h2>
          </div>
          <button class="almanac-close-btn" data-testid="almanac-close-btn" type="button" aria-label="Close Almanac">✕</button>
        </header>
        <div class="almanac-tabs" role="tablist" aria-label="Almanac sections">
          <button class="almanac-tab active" data-testid="almanac-tab-plants" data-tab="plants" type="button" role="tab" aria-selected="true">🌱 Plants</button>
          <button class="almanac-tab" data-testid="almanac-tab-zombies" data-tab="zombies" type="button" role="tab" aria-selected="false">🧟 Zombies</button>
          <button class="almanac-tab" data-testid="almanac-tab-leaderboard" data-tab="leaderboard" type="button" role="tab" aria-selected="false">🏆 Leaderboard &amp; Badges</button>
        </div>
        <div class="almanac-body">
          <section class="almanac-panel" data-panel="plants" data-testid="almanac-panel-plants" role="tabpanel">
            <div class="almanac-card-grid">${buildPlantCards()}</div>
          </section>
          <section class="almanac-panel" data-panel="zombies" data-testid="almanac-panel-zombies" role="tabpanel" hidden>
            <div class="almanac-card-grid">${buildZombieCards()}</div>
          </section>
          <section class="almanac-panel" data-panel="leaderboard" data-testid="almanac-panel-leaderboard" role="tabpanel" hidden>
            <div class="almanac-leaderboard-root" data-role="leaderboard-content"></div>
          </section>
        </div>
      </section>
    </div>
  `;
}

export function mountAlmanacUI({
  mountEl,
  overlayRoot,
  leaderboardStore = null,
  onOpen = null,
  onClose = null,
} = {}) {
  if (typeof document === 'undefined') {
    return {
      open() {},
      close() {},
      isOpen: () => false,
      setAtmosphere() {},
      refresh() {},
      dispose() {},
    };
  }

  const hudContainer = mountEl || null;
  const modalHost = overlayRoot || hudContainer || document.body;
  let hudWrapper = null;
  let modalEl = null;
  let modalMarkupInserted = false;

  if (hudContainer) {
    hudWrapper = document.createElement('span');
    hudWrapper.className = 'almanac-hud-mounted';
    hudWrapper.innerHTML = buildHudMarkup();
    hudContainer.appendChild(hudWrapper);
  }

  if (modalHost) {
    const template = document.createElement('div');
    template.innerHTML = buildModalMarkup();
    modalEl = template.firstElementChild;
    modalHost.appendChild(modalEl);
    modalMarkupInserted = true;
  }

  const badgeEl = hudWrapper?.querySelector('[data-testid="atmosphere-badge"]') || null;
  const openBtn = hudWrapper?.querySelector('[data-testid="almanac-btn"]') || null;
  const closeBtn = modalEl?.querySelector('[data-testid="almanac-close-btn"]') || null;
  const tabButtons = modalEl ? [...modalEl.querySelectorAll('.almanac-tab')] : [];
  const panels = modalEl ? [...modalEl.querySelectorAll('.almanac-panel')] : [];
  const leaderboardRoot = modalEl?.querySelector('[data-role="leaderboard-content"]') || null;

  let openState = false;
  let activeTab = 'plants';
  let disposed = false;

  const refresh = () => {
    if (!leaderboardRoot) return;
    leaderboardRoot.innerHTML = buildLeaderboardMarkup(leaderboardStore);
  };

  const setTab = (tab) => {
    const nextTab = TABS.includes(tab) ? tab : 'plants';
    activeTab = nextTab;
    for (const button of tabButtons) {
      const isActive = button.dataset.tab === nextTab;
      button.classList.toggle('active', isActive);
      button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.panel !== nextTab;
    }
    if (nextTab === 'leaderboard') refresh();
  };

  const setAtmosphere = (phaseInfo) => {
    if (!badgeEl) return;
    const meta =
      typeof phaseInfo === 'string'
        ? getAtmospherePhase(phaseInfo)
        : phaseInfo && typeof phaseInfo === 'object'
          ? phaseInfo
          : getAtmospherePhase('day');
    const base = getAtmospherePhase(meta.phase || meta.id || 'day');
    const id = base.id;
    const icon = meta.icon || base.icon;
    const label = meta.label || base.label;
    badgeEl.textContent = `${icon} ${label}`;
    badgeEl.dataset.phase = id;
    badgeEl.setAttribute(
      'title',
      id === 'night'
        ? 'Spooky foggy night over the lawn'
        : id === 'sunset'
          ? 'Golden sunset over the lawn'
          : 'Sunny day over the lawn',
    );
  };

  const open = (tab) => {
    if (disposed || !modalEl) return;
    const validTab = TABS.includes(tab) ? tab : activeTab;
    setTab(validTab);
    refresh();
    modalEl.hidden = false;
    if (!openState) {
      openState = true;
      onOpen?.();
    }
  };

  const close = () => {
    if (disposed || !modalEl) return;
    const wasOpen = openState;
    openState = false;
    modalEl.hidden = true;
    if (wasOpen) onClose?.();
  };

  const isOpen = () => !disposed && openState;

  const onOpenButtonClick = () => open('plants');
  const onCloseButtonClick = () => close();
  const onTabClick = (event) => {
    const tab = event.currentTarget?.dataset?.tab;
    if (tab) setTab(tab);
  };
  const onOverlayClick = (event) => {
    if (event.target === modalEl) close();
  };
  const onDocumentKeyDown = (event) => {
    if (!openState) return;
    if (event.code === 'Escape' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  openBtn?.addEventListener('click', onOpenButtonClick);
  closeBtn?.addEventListener('click', onCloseButtonClick);
  tabButtons.forEach((button) => button.addEventListener('click', onTabClick));
  modalEl?.addEventListener('click', onOverlayClick);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', onDocumentKeyDown, true);
  }

  // Initial paint.
  refresh();
  setAtmosphere('day');

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    openState = false;
    openBtn?.removeEventListener('click', onOpenButtonClick);
    closeBtn?.removeEventListener('click', onCloseButtonClick);
    tabButtons.forEach((button) => button.removeEventListener('click', onTabClick));
    modalEl?.removeEventListener('click', onOverlayClick);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('keydown', onDocumentKeyDown, true);
    }
    hudWrapper?.remove();
    if (modalMarkupInserted) modalEl?.remove();
    hudWrapper = null;
    modalEl = null;
  };

  return {
    open,
    close,
    isOpen,
    setAtmosphere,
    refresh,
    dispose,
  };
}
