// Tetromino shapes (4 SRS rotation states each) and the seeded 7-bag randomizer.
// Pure JavaScript: safe to import from Node tests without DOM or Three.js.

import { PIECE_TYPES } from './constants.js';

// Rotation states are listed 0 (spawn), 1 (R / 90 CW), 2 (180), 3 (L / 270 CW).
// Shapes follow standard SRS bounding matrices: 4x4 for I, 3x3 for the rest.
const RAW_SHAPES = {
  I: [
    ['....', 'XXXX', '....', '....'],
    ['..X.', '..X.', '..X.', '..X.'],
    ['....', '....', 'XXXX', '....'],
    ['.X..', '.X..', '.X..', '.X..'],
  ],
  O: [
    ['.XX', '.XX', '...'],
    ['.XX', '.XX', '...'],
    ['.XX', '.XX', '...'],
    ['.XX', '.XX', '...'],
  ],
  T: [
    ['.X.', 'XXX', '...'],
    ['.X.', '.XX', '.X.'],
    ['...', 'XXX', '.X.'],
    ['.X.', 'XX.', '.X.'],
  ],
  S: [
    ['.XX', 'XX.', '...'],
    ['.X.', '.XX', '..X'],
    ['...', '.XX', 'XX.'],
    ['X..', 'XX.', '.X.'],
  ],
  Z: [
    ['XX.', '.XX', '...'],
    ['..X', '.XX', '.X.'],
    ['...', 'XX.', '.XX'],
    ['.X.', 'XX.', 'X..'],
  ],
  J: [
    ['X..', 'XXX', '...'],
    ['.XX', '.X.', '.X.'],
    ['...', 'XXX', '..X'],
    ['.X.', '.X.', 'XX.'],
  ],
  L: [
    ['..X', 'XXX', '...'],
    ['.X.', '.X.', '.XX'],
    ['...', 'XXX', 'X..'],
    ['XX.', '.X.', '.X.'],
  ],
};

function parseMatrix(rows) {
  return rows.map((row) => row.split('').map((ch) => (ch === 'X' ? 1 : 0)));
}

export const SHAPES = Object.freeze(
  Object.fromEntries(
    PIECE_TYPES.map((type) => [
      type,
      Object.freeze(RAW_SHAPES[type].map((state) => Object.freeze(parseMatrix(state).map((r) => Object.freeze(r))))),
    ]),
  ),
);

const CELL_CACHE = new Map();

/** Return relative [x, y] cell offsets for a piece type and rotation state. */
export function getCells(type, rotation = 0) {
  const states = SHAPES[type];
  if (!states) throw new Error(`Unknown tetromino type: ${type}`);
  const rot = ((rotation % 4) + 4) % 4;
  const key = `${type}:${rot}`;
  if (!CELL_CACHE.has(key)) {
    const matrix = states[rot];
    const cells = [];
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix[y].length; x += 1) {
        if (matrix[y][x]) cells.push(Object.freeze([x, y]));
      }
    }
    CELL_CACHE.set(key, Object.freeze(cells));
  }
  return CELL_CACHE.get(key);
}

/** Return the raw 0/1 matrix for a piece type and rotation state. */
export function getShape(type, rotation = 0) {
  const states = SHAPES[type];
  if (!states) throw new Error(`Unknown tetromino type: ${type}`);
  return states[((rotation % 4) + 4) % 4];
}

/** Return pixel/unit extents of a rotation state's bounding matrix. */
export function getBoundingSize(type, rotation = 0) {
  const matrix = getShape(type, rotation);
  return { width: matrix[0].length, height: matrix.length };
}

/** Deterministic mulberry32 PRNG seeded with a 32-bit unsigned integer. */
export function createRng(seed = Date.now()) {
  let state = Number(seed) >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle of the 7 piece types using the supplied RNG. */
export function createShuffledBag(rng) {
  const bag = PIECE_TYPES.slice();
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** Seeded 7-bag randomizer: every 7 draws contains each piece exactly once. */
export class BagRandomizer {
  constructor(seed = Date.now()) {
    this.reset(seed);
  }

  reset(seed = Date.now()) {
    this.seed = Number(seed) >>> 0;
    this.rng = createRng(this.seed);
    this.buffer = [];
    this.totalDrawn = 0;
    return this;
  }

  _refill() {
    this.buffer.push(...createShuffledBag(this.rng));
  }

  next() {
    if (this.buffer.length === 0) this._refill();
    this.totalDrawn += 1;
    return this.buffer.shift();
  }

  /** Peek the next `count` pieces without consuming them. */
  peek(count = 1) {
    while (this.buffer.length < count) this._refill();
    return this.buffer.slice(0, count);
  }
}

export function createBagRandomizer(seed = Date.now()) {
  return new BagRandomizer(seed);
}
