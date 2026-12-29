// Mode definitions, wave atmosphere schedule, Crazy Dave's Almanac catalogs,
// achievements, and per-mode persistent leaderboard.
// Pure JavaScript: no DOM, no Three.js, no scene/ui imports.

import {
  MODES,
  PIECE_TYPES,
  PLANTS,
  ZOMBIE_ARCHETYPES,
} from '../engine/constants.js';

export const LEADERBOARD_KEY = 'pvz-tetris-3d:leaderboard';
export const ACHIEVEMENTS_KEY = 'pvz-tetris-3d:achievements';
export const LEADERBOARD_LIMIT = 10;

/** Visual atmosphere phases cycled every 2 waves. */
export const ATMOSPHERE_PHASES = Object.freeze({
  day: Object.freeze({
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
  }),
  sunset: Object.freeze({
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
  }),
  night: Object.freeze({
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
    nightFactor: 1.0,
    horizonTintHex: 0x425374,
    windowGlow: 1.35,
  }),
});

export const ATMOSPHERE_PHASE_SEQUENCE = Object.freeze(['day', 'sunset', 'night']);

/** Waves 1-2 -> day, 3-4 -> sunset, 5-6 -> night, then cycles. */
export function getAtmospherePhaseForWave(wave) {
  const numeric = Number(wave);
  const safeWave = Number.isFinite(numeric) ? Math.max(1, Math.floor(numeric)) : 1;
  const bucket = Math.floor((safeWave - 1) / 2) % 3;
  return ATMOSPHERE_PHASE_SEQUENCE[bucket];
}

export function getAtmospherePhase(phaseId) {
  return ATMOSPHERE_PHASES[phaseId] || ATMOSPHERE_PHASES.day;
}

const PLANT_ABILITY_QUIPS = Object.freeze({
  I: Object.freeze({
    ability: 'Long straight defender; fires piercing emerald pea volleys down the lane.',
    quip: 'Peas out! Line those blocks up and let the Peashooters do the talking.',
  }),
  O: Object.freeze({
    ability: 'Armored 2x2 anchor that plugs gaps and stabilizes the stack.',
    quip: 'Tough shell, zero complaints. Wall-Nut never skips leg day, eh?',
  }),
  T: Object.freeze({
    ability: '+10 bonus Sun when part of a cleared line; ideal for T-Spin setups.',
    quip: 'Always turn toward the sun! And the bonus Sun, of course.',
  }),
  S: Object.freeze({
    ability: 'High-impact Chomper block that adds bite to combo chains.',
    quip: 'Chomp chomp! Combos always taste better with a little bite.',
  }),
  Z: Object.freeze({
    ability: 'Explosive crimson blocks; clears send cherry sparks flying.',
    quip: 'Ka-boom! Even zombies respect a good crumble.',
  }),
  J: Object.freeze({
    ability: 'Icy cyan blocks that chill the leading zombie on every clear.',
    quip: 'Cool customers, those Snow Peas. Chills the lead zombie right in its tracks.',
  }),
  L: Object.freeze({
    ability: 'Scorching orange timber that burns through heavy zombie armor.',
    quip: 'Light it up! Buckethead armor does not stand a chance against Torchwood.',
  }),
});

/** Crazy Dave's plant almanac, aligned with the 7 engine tetromino identities. */
export const PLANT_ALMANAC = Object.freeze(
  PIECE_TYPES.map((type) => {
    const plant = PLANTS[type];
    const extras = PLANT_ABILITY_QUIPS[type] || { ability: plant.trait, quip: plant.trait };
    return Object.freeze({
      type,
      plantId: plant.plantId,
      name: plant.name,
      color: plant.color,
      accent: plant.accent,
      assetUrl: `/assets/plants/${plant.plantId}.jpg`,
      ability: extras.ability,
      quip: extras.quip,
    });
  }),
);

const ZOMBIE_TACTICS = Object.freeze({
  basic: Object.freeze({
    speedLabel: 'Steady',
    counter: 'A single line-clear volley drops a Basic Zombie before it reaches the porch.',
  }),
  conehead: Object.freeze({
    speedLabel: 'Brisk',
    counter: 'Chip off the traffic cone with focused clears before it closes the gap.',
  }),
  buckethead: Object.freeze({
    speedLabel: 'Slow',
    counter: 'Bucket armor soaks damage—prep heavy combos or save a Cherry Bomb.',
  }),
  flag: Object.freeze({
    speedLabel: 'Fast',
    counter: 'Clear lines the moment it appears and keep a lawnmower ready for its lane.',
  }),
});

/** Crazy Dave's zombie almanac, aligned with the 4 engine zombie archetypes. */
export const ZOMBIE_ALMANAC = Object.freeze(
  Object.values(ZOMBIE_ARCHETYPES).map((archetype) => {
    const tactics = ZOMBIE_TACTICS[archetype.type] || {
      speedLabel: 'Steady',
      counter: 'Clear lines to fire lawn volleys and knock it back.',
    };
    return Object.freeze({
      id: archetype.type,
      type: archetype.type,
      name: archetype.name,
      hp: archetype.hp,
      speed: archetype.speed,
      speedLabel: tactics.speedLabel,
      counter: tactics.counter,
      assetUrl: '/assets/sprites/zombie-emblem.jpg',
    });
  }),
);

function readStat(snapshot, key) {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  const stats = snapshot.stats && typeof snapshot.stats === 'object' ? snapshot.stats : null;
  const value = stats && stats[key] !== undefined ? stats[key] : snapshot[key];
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

/** Six unlockable PvZ achievements and their deterministic unlock rules. */
export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({
    id: 'first-tetris',
    name: 'Tetris Tactician',
    icon: '🌱',
    description: 'Clear 4 lines at once with a single Tetris.',
    check: (snapshot) => readStat(snapshot, 'tetrises') >= 1,
  }),
  Object.freeze({
    id: 'tspin-botanist',
    name: 'T-Spin Botanist',
    icon: '🌀',
    description: 'Execute a T-Spin in the garden planter well.',
    check: (snapshot) => readStat(snapshot, 'tSpins') >= 1,
  }),
  Object.freeze({
    id: 'power-gardener',
    name: 'Power Gardener',
    icon: '🌻',
    description: 'Trigger any PvZ Seed-Packet power-up.',
    check: (snapshot) => readStat(snapshot, 'powerUpsUsed') >= 1,
  }),
  Object.freeze({
    id: 'zombie-slayer',
    name: 'Zombie Slayer',
    icon: '🧟',
    description: 'Defeat 5 zombies in a single run.',
    check: (snapshot) => readStat(snapshot, 'zombiesDefeated') >= 5,
  }),
  Object.freeze({
    id: 'sunset-survivor',
    name: 'Sunset Survivor',
    icon: '🌅',
    description: 'Reach Wave 3 as golden sunset falls over the lawn.',
    check: (snapshot) => readStat(snapshot, 'wave') >= 3,
  }),
  Object.freeze({
    id: 'night-watch',
    name: 'Night Watch',
    icon: '🌙',
    description: 'Reach Wave 5 under spooky foggy night skies.',
    check: (snapshot) => readStat(snapshot, 'wave') >= 5,
  }),
]);

function resolveStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    /* storage can throw in hardened/private environments */
  }
  return null;
}

function normalizeScoreEntry(entry, mode) {
  if (!entry || typeof entry !== 'object') return null;
  const score = Math.floor(Number(entry.score));
  if (!Number.isFinite(score) || score <= 0) return null;
  const waveRaw = Math.floor(Number(entry.wave));
  const linesRaw = Math.floor(Number(entry.lines));
  return {
    mode,
    score,
    wave: Number.isFinite(waveRaw) && waveRaw > 0 ? waveRaw : 1,
    lines: Number.isFinite(linesRaw) && linesRaw > 0 ? linesRaw : 0,
    date:
      typeof entry.date === 'string' && entry.date
        ? entry.date
        : new Date(0).toISOString(),
  };
}

function sortScores(entries) {
  return entries
    .slice()
    .sort((a, b) => b.score - a.score || b.wave - a.wave)
    .slice(0, LEADERBOARD_LIMIT);
}

export class LeaderboardStore {
  constructor({
    storage,
    leaderboardKey = LEADERBOARD_KEY,
    achievementsKey = ACHIEVEMENTS_KEY,
  } = {}) {
    this.storage = resolveStorage(storage);
    this.leaderboardKey = leaderboardKey;
    this.achievementsKey = achievementsKey;
    this._leaderboard = this._loadLeaderboard();
    this._unlockedIds = this._loadAchievements();
  }

  _readJson(key, fallback) {
    if (!this.storage || typeof this.storage.getItem !== 'function') return fallback;
    try {
      const raw = this.storage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }

  _writeJson(key, value) {
    if (!this.storage || typeof this.storage.setItem !== 'function') return false;
    try {
      this.storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  _loadLeaderboard() {
    const raw = this._readJson(this.leaderboardKey, {});
    const board = {};
    for (const mode of MODES) board[mode] = [];
    if (!raw || typeof raw !== 'object') return board;

    if (Array.isArray(raw)) {
      for (const entry of raw) {
        const mode = entry && entry.mode;
        if (!MODES.includes(mode)) continue;
        const normalized = normalizeScoreEntry(entry, mode);
        if (normalized) board[mode].push(normalized);
      }
    } else {
      for (const mode of MODES) {
        const list = Array.isArray(raw[mode]) ? raw[mode] : [];
        for (const entry of list) {
          const normalized = normalizeScoreEntry(entry, mode);
          if (normalized) board[mode].push(normalized);
        }
      }
    }

    for (const mode of MODES) {
      board[mode] = sortScores(board[mode]);
    }
    return board;
  }

  _loadAchievements() {
    const raw = this._readJson(this.achievementsKey, []);
    const source = Array.isArray(raw)
      ? raw
      : raw && Array.isArray(raw.unlockedIds)
        ? raw.unlockedIds
        : [];
    const valid = new Set(ACHIEVEMENTS.map((achievement) => achievement.id));
    return [...new Set(source.filter((id) => valid.has(id)))];
  }

  getTopScores(mode) {
    if (!MODES.includes(mode)) return [];
    return (this._leaderboard[mode] || []).map((entry) => ({ ...entry }));
  }

  recordRun({ mode, score, wave, lines, date } = {}) {
    if (!MODES.includes(mode)) return [];
    const numericScore = Math.floor(Number(score));
    if (!Number.isFinite(numericScore) || numericScore <= 0) {
      return this.getTopScores(mode);
    }
    const waveRaw = Math.floor(Number(wave));
    const linesRaw = Math.floor(Number(lines));
    const entry = {
      mode,
      score: numericScore,
      wave: Number.isFinite(waveRaw) && waveRaw > 0 ? waveRaw : 1,
      lines: Number.isFinite(linesRaw) && linesRaw > 0 ? linesRaw : 0,
      date:
        typeof date === 'string' && date
          ? date
          : new Date().toISOString(),
    };
    const current = this._leaderboard[mode] || [];
    this._leaderboard[mode] = sortScores([...current, entry]);
    this._writeJson(this.leaderboardKey, this._leaderboard);
    return this.getTopScores(mode);
  }

  getUnlockedIds() {
    return [...this._unlockedIds];
  }

  isUnlocked(id) {
    return this._unlockedIds.includes(id);
  }

  evaluateAchievements(snapshot = {}) {
    const unlocked = new Set(this._unlockedIds);
    const newlyUnlocked = [];
    for (const achievement of ACHIEVEMENTS) {
      if (unlocked.has(achievement.id)) continue;
      let earned = false;
      try {
        earned = Boolean(achievement.check(snapshot));
      } catch {
        earned = false;
      }
      if (earned) {
        unlocked.add(achievement.id);
        newlyUnlocked.push(achievement.id);
      }
    }

    if (newlyUnlocked.length > 0) {
      const ordered = ACHIEVEMENTS.map((achievement) => achievement.id).filter((id) =>
        unlocked.has(id),
      );
      this._unlockedIds = ordered;
      this._writeJson(this.achievementsKey, ordered);
    }

    return {
      unlockedIds: ACHIEVEMENTS.map((achievement) => achievement.id).filter((id) =>
        unlocked.has(id),
      ),
      newlyUnlocked,
    };
  }
}
