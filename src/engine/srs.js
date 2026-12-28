// Super Rotation System wall-kick tables and T-Spin corner classifier.
// Pure JavaScript: no DOM, no Three.js, no scene/ui imports.

import { COLS, TOTAL_ROWS } from './constants.js';

// Standard SRS offset tables. Each entry is [dx, dySrs] where +y is UP.
// The engine's board rows grow downward, so tests apply dy = -dySrs.
export const KICKS_JLSTZ = Object.freeze({
  '0>1': Object.freeze([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]),
  '1>0': Object.freeze([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]]),
  '1>2': Object.freeze([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]]),
  '2>1': Object.freeze([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]),
  '2>3': Object.freeze([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]),
  '3>2': Object.freeze([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]),
  '3>0': Object.freeze([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]),
  '0>3': Object.freeze([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]),
});

export const KICKS_I = Object.freeze({
  '0>1': Object.freeze([[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]]),
  '1>0': Object.freeze([[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]]),
  '1>2': Object.freeze([[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]),
  '2>1': Object.freeze([[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]]),
  '2>3': Object.freeze([[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]]),
  '3>2': Object.freeze([[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]]),
  '3>0': Object.freeze([[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]]),
  '0>3': Object.freeze([[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]]),
});

function normalizeRotation(rotation) {
  return ((rotation % 4) + 4) % 4;
}

/**
 * Return row-space kick offsets [dx, dyRow] for a rotation transition.
 * Returns [[0, 0]] for O pieces.
 */
export function getKickTests(type, fromRotation, toRotation) {
  if (type === 'O') return [[0, 0]];
  const from = normalizeRotation(fromRotation);
  const to = normalizeRotation(toRotation);
  const table = type === 'I' ? KICKS_I : KICKS_JLSTZ;
  const entries = table[`${from}>${to}`];
  if (!entries) return [[0, 0]];
  return entries.map(([dx, dySrs]) => [dx, dySrs === 0 ? 0 : -dySrs]);
}

/**
 * Try to rotate a piece using SRS wall kicks.
 * `isValid(nx, ny, nextRotation)` must return true when the placement is legal.
 * Returns { rotation, x, y, kickIndex } or null when every kick fails.
 */
export function tryRotate({ type, rotation, x, y, direction = 1, isValid }) {
  const from = normalizeRotation(rotation);
  const to = normalizeRotation(from + (direction < 0 ? -1 : 1));
  const kicks = getKickTests(type, from, to);
  for (let kickIndex = 0; kickIndex < kicks.length; kickIndex += 1) {
    const [dx, dy] = kicks[kickIndex];
    const nx = x + dx;
    const ny = y + dy;
    if (isValid(nx, ny, to)) {
      return { rotation: to, x: nx, y: ny, kickIndex };
    }
  }
  return null;
}

/** True when a board cell is occupied or out of bounds (treated as solid). */
export function isCellBlocked(board, x, y) {
  if (x < 0 || x >= COLS || y < 0 || y >= TOTAL_ROWS) return true;
  const row = board && board[y];
  return Boolean(row && row[x]);
}

// Diagonal corner order: [top-left, top-right, bottom-left, bottom-right].
// "Front" corners depend on which way the T nub points.
const FRONT_CORNER_INDICES = Object.freeze({
  0: Object.freeze([0, 1]), // T points up: top corners
  1: Object.freeze([1, 3]), // T points right: right corners
  2: Object.freeze([2, 3]), // T points down: bottom corners
  3: Object.freeze([0, 2]), // T points left: left corners
});

/**
 * Classify a T-Spin at lock time. Center of the T (3x3 matrix) is (x + 1, y + 1).
 * Returns 'none' | 'mini' | 'full'.
 */
export function classifyTSpin({
  board,
  x,
  y,
  rotation = 0,
  lastAction = null,
  kickIndex = 0,
  type = 'T',
} = {}) {
  if (type !== 'T' || lastAction !== 'rotate') return 'none';
  const rot = normalizeRotation(rotation);
  const cornerCoords = [
    [x, y],
    [x + 2, y],
    [x, y + 2],
    [x + 2, y + 2],
  ];
  const occupied = cornerCoords.map(([cx, cy]) => isCellBlocked(board, cx, cy));
  const filledCount = occupied.reduce((sum, filled) => sum + (filled ? 1 : 0), 0);
  if (filledCount < 3) return 'none';

  const frontIndices = FRONT_CORNER_INDICES[rot];
  const frontFilled = frontIndices.reduce((sum, idx) => sum + (occupied[idx] ? 1 : 0), 0);

  if (frontFilled <= 1 && kickIndex < 4) return 'mini';
  return 'full';
}

/** Count occupied/out-of-bounds diagonal corners around the T center. */
export function countTSpinCorners(board, x, y) {
  const coords = [
    [x, y],
    [x + 2, y],
    [x, y + 2],
    [x + 2, y + 2],
  ];
  return coords.reduce((sum, [cx, cy]) => sum + (isCellBlocked(board, cx, cy) ? 1 : 0), 0);
}
