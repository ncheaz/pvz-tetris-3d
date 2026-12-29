// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as THREE from 'three';
import {
  PIECE_TYPES,
  PLANTS,
  ZOMBIE_ARCHETYPES,
  MODES,
} from '../src/engine/constants.js';
import {
  DayNightCycle,
  FIREFLY_COUNT,
  PUMPKIN_POSITIONS,
} from '../src/scene/dayNightCycle.js';
import {
  CAMERA_PRESETS,
  DEFENDER_POSITIONS,
} from '../src/scene/lawnScene.js';
import {
  ATMOSPHERE_PHASES,
  ATMOSPHERE_PHASE_SEQUENCE,
  ACHIEVEMENTS,
  LEADERBOARD_KEY,
  ACHIEVEMENTS_KEY,
  LEADERBOARD_LIMIT,
  PLANT_ALMANAC,
  ZOMBIE_ALMANAC,
  LeaderboardStore,
  getAtmospherePhase,
  getAtmospherePhaseForWave,
} from '../src/modes/modeRegistry.js';
import { mountAlmanacUI } from '../src/ui/almanacModal.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('wave atmosphere schedule', () => {
  it('defines day, sunset, and night phase palettes with expected keys and values', () => {
    expect([...ATMOSPHERE_PHASE_SEQUENCE]).toEqual(['day', 'sunset', 'night']);
    expect(Object.keys(ATMOSPHERE_PHASES).sort()).toEqual(['day', 'night', 'sunset']);

    expect(ATMOSPHERE_PHASES.day).toMatchObject({
      id: 'day',
      label: 'DAY',
      icon: '☀️',
      skyHex: 0x9ab9cf,
      fogHex: 0xc2d5e0,
      fogNear: 46,
      fogFar: 112,
      sunHex: 0xfff0d4,
      sunIntensity: 1.55,
      hemiSkyHex: 0xd4e4ef,
      hemiGroundHex: 0x455939,
      hemiIntensity: 0.72,
      nightFactor: 0,
      horizonTintHex: 0xffffff,
      windowGlow: 0.05,
    });
    expect(ATMOSPHERE_PHASES.sunset).toMatchObject({
      id: 'sunset',
      label: 'SUNSET',
      icon: '🌅',
      skyHex: 0xb87c65,
      fogHex: 0xc48f78,
      fogNear: 40,
      fogFar: 98,
      sunHex: 0xf2b580,
      sunIntensity: 1.15,
      hemiSkyHex: 0xe6bfa0,
      hemiGroundHex: 0x3b2c22,
      hemiIntensity: 0.56,
      nightFactor: 0.45,
      horizonTintHex: 0xe8ad8a,
      windowGlow: 0.65,
    });
    expect(ATMOSPHERE_PHASES.night).toMatchObject({
      id: 'night',
      label: 'NIGHT',
      icon: '🌙',
      skyHex: 0x1d273b,
      fogHex: 0x222f45,
      fogNear: 30,
      fogFar: 82,
      sunHex: 0x8da6cc,
      sunIntensity: 0.62,
      hemiSkyHex: 0x465a7e,
      hemiGroundHex: 0x1a261d,
      hemiIntensity: 0.44,
      nightFactor: 1,
      horizonTintHex: 0x425374,
      windowGlow: 1.35,
    });
  });

  it('maps waves to phases in 2-wave buckets cycling every 6 waves', () => {
    const expected = {
      1: 'day',
      2: 'day',
      3: 'sunset',
      4: 'sunset',
      5: 'night',
      6: 'night',
      7: 'day',
      8: 'day',
      9: 'sunset',
      10: 'sunset',
      11: 'night',
      12: 'night',
      13: 'day',
    };
    for (const [wave, phase] of Object.entries(expected)) {
      expect(getAtmospherePhaseForWave(Number(wave))).toBe(phase);
    }
    // Defensive fallbacks for malformed waves.
    expect(getAtmospherePhaseForWave(0)).toBe('day');
    expect(getAtmospherePhaseForWave(-4)).toBe('day');
    expect(getAtmospherePhaseForWave('nope')).toBe('day');
    expect(getAtmospherePhase('night')).toBe(ATMOSPHERE_PHASES.night);
    expect(getAtmospherePhase('unknown')).toBe(ATMOSPHERE_PHASES.day);
  });
});

describe('Crazy Dave Almanac catalogs and achievements', () => {
  it('lists all 7 PvZ plant tetrominoes aligned with engine constants', () => {
    expect(PLANT_ALMANAC).toHaveLength(7);
    expect(PLANT_ALMANAC.map((entry) => entry.type)).toEqual([...PIECE_TYPES]);
    for (const entry of PLANT_ALMANAC) {
      const plant = PLANTS[entry.type];
      expect(entry.plantId).toBe(plant.plantId);
      expect(entry.name).toBe(plant.name);
      expect(entry.color).toBe(plant.color);
      expect(entry.ability.length).toBeGreaterThan(10);
      expect(entry.quip.length).toBeGreaterThan(10);
    }
  });

  it('lists all 4 zombie archetypes aligned with engine constants', () => {
    expect(ZOMBIE_ALMANAC).toHaveLength(4);
    expect(ZOMBIE_ALMANAC.map((entry) => entry.id).sort()).toEqual(
      Object.keys(ZOMBIE_ARCHETYPES).sort(),
    );
    for (const entry of ZOMBIE_ALMANAC) {
      const archetype = ZOMBIE_ARCHETYPES[entry.id];
      expect(entry.name).toBe(archetype.name);
      expect(entry.hp).toBe(archetype.hp);
      expect(entry.speedLabel).toBeTruthy();
      expect(entry.counter.length).toBeGreaterThan(10);
    }
  });

  it('defines the 6 PvZ achievements with stable ids', () => {
    expect(ACHIEVEMENTS).toHaveLength(6);
    expect(ACHIEVEMENTS.map((achievement) => achievement.id)).toEqual([
      'first-tetris',
      'tspin-botanist',
      'power-gardener',
      'zombie-slayer',
      'sunset-survivor',
      'night-watch',
    ]);
    for (const achievement of ACHIEVEMENTS) {
      expect(achievement.name).toBeTruthy();
      expect(achievement.description).toBeTruthy();
      expect(typeof achievement.check).toBe('function');
    }
  });
});

describe('LeaderboardStore', () => {
  it('stores top-10 scores per mode sorted descending and ignores non-positive scores', () => {
    const storage = createMemoryStorage();
    const store = new LeaderboardStore({ storage });
    expect(store.leaderboardKey).toBe(LEADERBOARD_KEY);
    expect(store.achievementsKey).toBe(ACHIEVEMENTS_KEY);
    expect(LEADERBOARD_LIMIT).toBe(10);

    for (let i = 0; i < 14; i += 1) {
      store.recordRun({
        mode: 'adventure',
        score: (i + 1) * 100,
        wave: 1 + Math.floor(i / 3),
        lines: i * 2,
        date: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`,
      });
    }
    // Zero and negative scores are ignored.
    store.recordRun({ mode: 'adventure', score: 0, wave: 1, lines: 0 });
    store.recordRun({ mode: 'adventure', score: -50, wave: 1, lines: 0 });
    // Unknown modes are ignored.
    expect(store.recordRun({ mode: 'battle-royale', score: 999, wave: 1, lines: 0 })).toEqual([]);

    const top = store.getTopScores('adventure');
    expect(top).toHaveLength(10);
    expect(top.map((entry) => entry.score)).toEqual([
      1400, 1300, 1200, 1100, 1000, 900, 800, 700, 600, 500,
    ]);
    for (let i = 1; i < top.length; i += 1) {
      expect(top[i - 1].score).toBeGreaterThanOrEqual(top[i].score);
    }
    expect(top[0]).toMatchObject({ mode: 'adventure', score: 1400, wave: 5, lines: 26 });

    // Modes are isolated from each other.
    expect(store.getTopScores('zen')).toEqual([]);
    expect(store.getTopScores('blitz')).toEqual([]);
    store.recordRun({ mode: 'zen', score: 250, wave: 2, lines: 4 });
    store.recordRun({ mode: 'blitz', score: 900, wave: 3, lines: 12 });
    expect(store.getTopScores('zen')).toHaveLength(1);
    expect(store.getTopScores('blitz')[0].score).toBe(900);
    expect(store.getTopScores('adventure')).toHaveLength(10);
    expect(store.getTopScores('nope')).toEqual([]);
  });

  it('persists per-mode leaderboards and reloads them across instances', () => {
    const storage = createMemoryStorage();
    const first = new LeaderboardStore({ storage });
    first.recordRun({ mode: 'adventure', score: 1200, wave: 4, lines: 18, date: '2026-02-01' });
    first.recordRun({ mode: 'zen', score: 400, wave: 2, lines: 6, date: '2026-02-02' });

    expect(JSON.parse(storage.getItem(LEADERBOARD_KEY)).adventure).toHaveLength(1);

    const second = new LeaderboardStore({ storage });
    expect(second.getTopScores('adventure')).toEqual([
      { mode: 'adventure', score: 1200, wave: 4, lines: 18, date: '2026-02-01' },
    ]);
    expect(second.getTopScores('zen')).toEqual([
      { mode: 'zen', score: 400, wave: 2, lines: 6, date: '2026-02-02' },
    ]);
  });

  it('survives corrupt or throwing storage without crashing', () => {
    const corrupt = createMemoryStorage();
    corrupt.setItem(LEADERBOARD_KEY, '{not json');
    corrupt.setItem(ACHIEVEMENTS_KEY, 'also bad');
    const fromCorrupt = new LeaderboardStore({ storage: corrupt });
    expect(fromCorrupt.getTopScores('adventure')).toEqual([]);
    expect(fromCorrupt.getUnlockedIds()).toEqual([]);
    expect(() =>
      fromCorrupt.recordRun({ mode: 'adventure', score: 300, wave: 1, lines: 2 }),
    ).not.toThrow();
    expect(fromCorrupt.getTopScores('adventure')).toHaveLength(1);

    const throwing = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    const noop = new LeaderboardStore({ storage: throwing });
    expect(noop.getTopScores('blitz')).toEqual([]);
    expect(() =>
      noop.recordRun({ mode: 'blitz', score: 500, wave: 2, lines: 8 }),
    ).not.toThrow();
    expect(noop.getTopScores('blitz')[0].score).toBe(500);
    expect(noop.evaluateAchievements({ wave: 5 })).toMatchObject({
      newlyUnlocked: ['sunset-survivor', 'night-watch'],
    });
  });
});

describe('achievement evaluation', () => {
  const cases = [
    ['first-tetris', { stats: { tetrises: 1 }, wave: 1 }],
    ['tspin-botanist', { stats: { tSpins: 1 }, wave: 1 }],
    ['power-gardener', { stats: { powerUpsUsed: 1 }, wave: 1 }],
    ['zombie-slayer', { stats: { zombiesDefeated: 5 }, wave: 1 }],
    ['sunset-survivor', { stats: {}, wave: 3 }],
    ['night-watch', { stats: {}, wave: 5 }],
  ];

  for (const [achievementId, snapshot] of cases) {
    it(`unlocks ${achievementId} from its condition`, () => {
      const storage = createMemoryStorage();
      const store = new LeaderboardStore({ storage });
      const result = store.evaluateAchievements(snapshot);
      expect(result.newlyUnlocked).toContain(achievementId);
      expect(result.unlockedIds).toContain(achievementId);
      expect(store.isUnlocked(achievementId)).toBe(true);
    });
  }

  it('does not unlock any achievements on an empty run', () => {
    const store = new LeaderboardStore({ storage: createMemoryStorage() });
    const result = store.evaluateAchievements({ stats: {}, wave: 1 });
    expect(result.unlockedIds).toEqual([]);
    expect(result.newlyUnlocked).toEqual([]);
  });

  it('persists unlocks, reports only newly unlocked ids on repeat calls, and accepts flat snapshots', () => {
    const storage = createMemoryStorage();
    const store = new LeaderboardStore({ storage });

    // Waves 3 and 5 unlock both milestone badges at once.
    const first = store.evaluateAchievements({ stats: { tetrises: 2, tSpins: 1 }, wave: 5 });
    expect(first.newlyUnlocked).toEqual([
      'first-tetris',
      'tspin-botanist',
      'sunset-survivor',
      'night-watch',
    ]);
    expect(first.unlockedIds).toEqual(first.newlyUnlocked);
    expect(JSON.parse(storage.getItem(ACHIEVEMENTS_KEY))).toEqual(first.unlockedIds);

    const repeat = store.evaluateAchievements({ stats: { tetrises: 2, tSpins: 1 }, wave: 5 });
    expect(repeat.newlyUnlocked).toEqual([]);
    expect(repeat.unlockedIds).toEqual(first.unlockedIds);

    // Flat snapshot fields work too, and persistence survives reload.
    const flat = store.evaluateAchievements({
      powerUpsUsed: 1,
      zombiesDefeated: 5,
      wave: 5,
    });
    expect(flat.newlyUnlocked).toEqual(['power-gardener', 'zombie-slayer']);

    const reloaded = new LeaderboardStore({ storage });
    expect(reloaded.getUnlockedIds()).toEqual([
      'first-tetris',
      'tspin-botanist',
      'power-gardener',
      'zombie-slayer',
      'sunset-survivor',
      'night-watch',
    ]);
    expect(reloaded.evaluateAchievements({ wave: 5 }).newlyUnlocked).toEqual([]);
  });
});

describe('DayNightCycle and camera framing polish', () => {
  it('tracks day/sunset/night phases safely when the scene is unavailable', () => {
    const cycle = new DayNightCycle({
      atmosphereHooks: {
        scene: null,
        skyColor: '#9ab9cf',
        sunLight: null,
        hemiLight: null,
        fog: null,
        wellGroup: null,
      },
    });
    expect(cycle.getState()).toEqual({
      phase: 'day',
      label: 'DAY',
      icon: '☀️',
      nightFactor: 0,
    });

    expect(cycle.update(1, 16).phase).toBe('day');
    expect(cycle.update(3, 16).phase).toBe('sunset');
    expect(cycle.update(5, 16).phase).toBe('night');
    expect(cycle.update(7, 16).phase).toBe('day');
    expect(cycle.setPhase('sunset').phase).toBe('sunset');
    expect(cycle.nightPropsGroup).toBeNull();
    expect(cycle.pumpkins).toEqual([]);
    expect(cycle.fireflies).toEqual([]);
    expect(() => {
      cycle.update(5, 500);
      cycle.dispose();
    }).not.toThrow();
  });

  it('attaches pumpkins/fireflies and smoothly transitions lighting, sky, and fog', () => {
    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x9ab9cf);
    scene.background = skyColor;
    scene.fog = new THREE.Fog(0xc2d5e0, 46, 112);
    const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.55);
    const hemiLight = new THREE.HemisphereLight(0xd4e4ef, 0x455939, 0.72);

    const cycle = new DayNightCycle({
      atmosphereHooks: {
        scene,
        skyColor,
        sunLight,
        hemiLight,
        fog: scene.fog,
        wellGroup: null,
      },
      transitionDuration: 0.5,
    });

    const propsGroup = cycle.nightPropsGroup;
    expect(propsGroup).toBeTruthy();
    expect(scene.children).toContain(propsGroup);
    expect(cycle.pumpkins).toHaveLength(2);
    expect(cycle.fireflies).toHaveLength(FIREFLY_COUNT);
    expect(FIREFLY_COUNT).toBe(28);
    expect(PUMPKIN_POSITIONS).toEqual([
      { x: -5.8, z: 1.4 },
      { x: 5.6, z: 2.6 },
    ]);
    expect(cycle.pumpkins.map((p) => [p.position.x, p.position.z])).toEqual([
      [-5.8, 1.4],
      [5.6, 2.6],
    ]);
    expect(cycle.fireflies.every((f) => f.visible === false)).toBe(true);
    expect(cycle.pumpkins.every((p) => p.userData.light.intensity === 0)).toBe(true);

    cycle.update(3, 1000);
    expect(cycle.getState().phase).toBe('sunset');
    expect(cycle.getState().nightFactor).toBeCloseTo(0.45, 5);
    expect(scene.background.getHex()).toBe(0xb87c65);
    expect(scene.fog.color.getHex()).toBe(0xc48f78);
    expect(scene.fog.near).toBeCloseTo(40, 5);
    expect(scene.fog.far).toBeCloseTo(98, 5);
    expect(sunLight.color.getHex()).toBe(0xf2b580);
    expect(sunLight.intensity).toBeCloseTo(1.15, 5);
    expect(hemiLight.color.getHex()).toBe(0xe6bfa0);
    expect(hemiLight.groundColor.getHex()).toBe(0x3b2c22);
    expect(hemiLight.intensity).toBeCloseTo(0.56, 5);
    expect(cycle.fireflies.some((f) => f.visible)).toBe(true);
    expect(cycle._fireflyMaterial.opacity).toBeGreaterThan(0);
    expect(cycle.pumpkins.every((p) => p.userData.light.intensity > 0)).toBe(true);

    cycle.update(5, 1000);
    expect(cycle.getState().phase).toBe('night');
    expect(cycle.getState().nightFactor).toBeCloseTo(1, 5);
    expect(scene.background.getHex()).toBe(0x1d273b);
    expect(scene.fog.color.getHex()).toBe(0x222f45);
    expect(sunLight.color.getHex()).toBe(0x8da6cc);
    expect(sunLight.intensity).toBeCloseTo(0.62, 5);
    expect(hemiLight.intensity).toBeCloseTo(0.44, 5);
    expect(cycle._fireflyMaterial.opacity).toBeCloseTo(0.95, 5);
    expect(cycle.pumpkins.every((p) => p.userData.faceMaterial.emissiveIntensity > 1)).toBe(true);

    // Mid-transition samples stay between the previous and target palettes.
    cycle.update(7, 100);
    const midIntensity = sunLight.intensity;
    expect(midIntensity).toBeGreaterThan(0.62);
    expect(midIntensity).toBeLessThan(1.55);

    cycle.dispose();
    expect(scene.children).not.toContain(propsGroup);
    expect(cycle.nightPropsGroup).toBeNull();
  });

  it('frames the classic camera and defenders clear of the well rim', () => {
    expect(CAMERA_PRESETS.classic.position).toEqual([1.8, 11.6, 31.2]);
    expect(CAMERA_PRESETS.classic.lookAt).toEqual([1.8, 10.2, 0]);
    expect(DEFENDER_POSITIONS).toHaveLength(3);
    for (const defender of DEFENDER_POSITIONS) {
      expect(defender.x).toBe(6.55);
    }
  });
});

describe('Crazy Dave Almanac UI', () => {
  const activeMounts = [];

  afterEach(() => {
    while (activeMounts.length) {
      const entry = activeMounts.pop();
      entry.almanac?.dispose();
      entry.root?.remove();
    }
  });

  function mountAlmanac({ store = new LeaderboardStore({ storage: createMemoryStorage() }), onOpen, onClose } = {}) {
    const root = document.createElement('div');
    root.id = 'hud-root';
    const mountEl = document.createElement('div');
    mountEl.setAttribute('data-testid', 'hud-extensions');
    root.appendChild(mountEl);
    document.body.appendChild(root);
    const almanac = mountAlmanacUI({
      mountEl,
      overlayRoot: root,
      leaderboardStore: store,
      onOpen,
      onClose,
    });
    activeMounts.push({ root, almanac });
    return { root, mountEl, almanac, store };
  }

  it('mounts atmosphere badge, Almanac button, and hidden modal overlay', () => {
    const { root, mountEl, almanac } = mountAlmanac();
    const badge = mountEl.querySelector('[data-testid="atmosphere-badge"]');
    const button = mountEl.querySelector('[data-testid="almanac-btn"]');
    const modal = root.querySelector('[data-testid="almanac-modal"]');

    expect(badge).toBeTruthy();
    expect(button).toBeTruthy();
    expect(button.textContent).toContain('Almanac');
    expect(modal).toBeTruthy();
    expect(modal.hidden).toBe(true);
    expect(almanac.isOpen()).toBe(false);
    expect(badge.textContent).toBe('☀️ DAY');
    expect(badge.dataset.phase).toBe('day');

    const cycle = new DayNightCycle({ atmosphereHooks: { scene: null } });
    almanac.setAtmosphere(cycle.update(3, 16));
    expect(badge.textContent).toBe('🌅 SUNSET');
    expect(badge.dataset.phase).toBe('sunset');
    almanac.setAtmosphere(cycle.update(5, 16));
    expect(badge.textContent).toBe('🌙 NIGHT');
    expect(badge.dataset.phase).toBe('night');
  });

  it('opens with 7 plants, switches to 4 zombies and leaderboard/badges, and closes cleanly', () => {
    const onOpen = vi.fn();
    const onClose = vi.fn();
    const store = new LeaderboardStore({ storage: createMemoryStorage() });
    store.recordRun({ mode: 'adventure', score: 4321, wave: 4, lines: 22 });
    store.evaluateAchievements({ stats: { tetrises: 1 }, wave: 3 });
    const { root, mountEl, almanac } = mountAlmanac({ store, onOpen, onClose });

    const modal = root.querySelector('[data-testid="almanac-modal"]');
    mountEl.querySelector('[data-testid="almanac-btn"]').click();
    expect(almanac.isOpen()).toBe(true);
    expect(modal.hidden).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);

    const plantsPanel = root.querySelector('[data-testid="almanac-panel-plants"]');
    const zombiesPanel = root.querySelector('[data-testid="almanac-panel-zombies"]');
    const leaderboardPanel = root.querySelector('[data-testid="almanac-panel-leaderboard"]');
    expect(plantsPanel.hidden).toBe(false);
    expect(plantsPanel.querySelectorAll('.almanac-plant-card')).toHaveLength(7);

    root.querySelector('[data-testid="almanac-tab-zombies"]').click();
    expect(zombiesPanel.hidden).toBe(false);
    expect(plantsPanel.hidden).toBe(true);
    expect(zombiesPanel.querySelectorAll('.almanac-zombie-card')).toHaveLength(4);

    root.querySelector('[data-testid="almanac-tab-leaderboard"]').click();
    expect(leaderboardPanel.hidden).toBe(false);
    expect(leaderboardPanel.textContent).toContain('4321');
    expect(leaderboardPanel.querySelectorAll('.almanac-achievement-card')).toHaveLength(6);
    expect(
      leaderboardPanel
        .querySelector('[data-achievement-id="first-tetris"]')
        .classList.contains('unlocked'),
    ).toBe(true);
    expect(
      leaderboardPanel
        .querySelector('[data-achievement-id="night-watch"]')
        .classList.contains('locked'),
    ).toBe(true);

    root.querySelector('[data-testid="almanac-close-btn"]').click();
    expect(almanac.isOpen()).toBe(false);
    expect(modal.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
