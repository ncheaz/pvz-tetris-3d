// Pure deterministic constants for the Lawnfall engine.
// No DOM, no Three.js, no scene/ui imports.

export const COLS = 10;
export const VISIBLE_ROWS = 20;
export const BUFFER_ROWS = 2;
export const TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS; // 22

export const PIECE_TYPES = Object.freeze(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);

/** Plants vs. Zombies plant identity for each Tetromino. */
export const PLANTS = Object.freeze({
  I: Object.freeze({
    type: 'I',
    plantId: 'peashooter',
    name: 'Peashooter Vine',
    color: '#4f8c56',
    accent: '#2c5432',
    trait: 'Classic long defender; fires emerald peas',
  }),
  O: Object.freeze({
    type: 'O',
    plantId: 'wallnut',
    name: 'Wall-Nut Fortress',
    color: '#9c724c',
    accent: '#593d24',
    trait: 'Sturdy armored shell; solid lawn anchor',
  }),
  T: Object.freeze({
    type: 'T',
    plantId: 'sunflower',
    name: 'Sunflower',
    color: '#cca343',
    accent: '#7a5b18',
    trait: '+10 bonus Sun whenever a Sunflower block is part of a cleared line',
  }),
  S: Object.freeze({
    type: 'S',
    plantId: 'chomper',
    name: 'Chomper',
    color: '#785282',
    accent: '#42284a',
    trait: 'High-bite plant; extra combo impact',
  }),
  Z: Object.freeze({
    type: 'Z',
    plantId: 'cherrybomb',
    name: 'Cherry Bomb',
    color: '#b34642',
    accent: '#66211f',
    trait: 'Explosive crimson blocks; fiery sparks on clear',
  }),
  J: Object.freeze({
    type: 'J',
    plantId: 'snowpea',
    name: 'Snow Pea',
    color: '#528ba8',
    accent: '#294e63',
    trait: 'Icy cyan blocks; chills leading zombie on clear',
  }),
  L: Object.freeze({
    type: 'L',
    plantId: 'torchwood',
    name: 'Torchwood',
    color: '#bf743b',
    accent: '#6e3c18',
    trait: 'Flaming orange timber; scorches armor',
  }),
});

export const SPAWN_X = 3;
export const SPAWN_Y = 0;

export const TIMING = Object.freeze({
  lockDelayMs: 500,
  lockResetLimit: 15,
  baseDropMs: 1000,
  dropFactor: 0.84,
  minDropMs: 80,
  softDropIntervalMs: 45,
  skySunIntervalMs: 12000,
  skySunAmount: 25,
  iceShroomFreezeMs: 6000,
  tSpinChillMs: 5000,
  blitzDurationMs: 120000,
  zombieTickMs: 100,
  waveSpawnIntervalMs: 4200,
});

export function getDropInterval(level) {
  return Math.max(
    TIMING.minDropMs,
    Math.round(TIMING.baseDropMs * Math.pow(TIMING.dropFactor, Math.max(0, level - 1))),
  );
}

export const SCORING = Object.freeze({
  lineClear: Object.freeze({ 1: 100, 2: 300, 3: 500, 4: 800 }),
  tSpinSingle: 800,
  tSpinMiniSingle: 200,
  tSpinDouble: 1200,
  tSpinTriple: 1600,
  backToBackMultiplier: 1.5,
  comboUnit: 50,
  perfectClear: 2000,
  softDropPerRow: 1,
  hardDropPerRow: 2,
  linesPerLevel: 10,
  cherryBombPoints: 400,
  jalapenoPoints: 250,
});

export const SUN = Object.freeze({
  start: 50,
  max: 999,
  passiveAmount: TIMING.skySunAmount,
  lineClear: Object.freeze({ 1: 15, 2: 35, 3: 60, 4: 100 }),
  sunflowerBonus: 10,
  sunflowerBonusMax: 40,
});

export const POWER_UPS = Object.freeze({
  cherryBomb: Object.freeze({
    id: 'cherryBomb',
    name: 'Cherry Bomb',
    key: '1',
    cost: 75,
    damage: 150,
    rowsCleared: 2,
  }),
  iceShroom: Object.freeze({
    id: 'iceShroom',
    name: 'Ice-Shroom',
    key: '2',
    cost: 50,
    freezeMs: TIMING.iceShroomFreezeMs,
  }),
  jalapeno: Object.freeze({
    id: 'jalapeno',
    name: 'Jalapeno',
    key: '3',
    cost: 60,
    damage: 120,
  }),
});

export const ZOMBIE_ARCHETYPES = Object.freeze({
  basic: Object.freeze({ type: 'basic', name: 'Basic Zombie', hp: 30, speed: 0.022, score: 100 }),
  conehead: Object.freeze({ type: 'conehead', name: 'Conehead Zombie', hp: 65, speed: 0.02, score: 200 }),
  buckethead: Object.freeze({ type: 'buckethead', name: 'Buckethead Zombie', hp: 110, speed: 0.017, score: 350 }),
  flag: Object.freeze({ type: 'flag', name: 'Flag Zombie', hp: 90, speed: 0.026, score: 300 }),
});

export const LANES = 5;
export const ZOMBIE_SPAWN_X = 1.0;
export const ZOMBIE_BREACH_X = 0.0;

export const VOLLEY = Object.freeze({
  single: Object.freeze({ targets: 1, damage: 35, knockback: 0.1 }),
  double: Object.freeze({ targets: 2, damage: 55, knockback: 0.15 }),
  triple: Object.freeze({ targets: 3, damage: 85, knockback: 0.22 }),
  tetris: Object.freeze({ targets: Infinity, damage: 160, knockback: 0.35 }),
  tSpinFrostDamage: 40,
  lawnmowerSweepX: 0.45,
  lawnmowerRemainingKnockback: 0.25,
});

export const LAWNMOWERS_START = 2;
export const MAX_COMBO_BONUS = 40;

export const MODES = Object.freeze(['adventure', 'zen', 'blitz']);
