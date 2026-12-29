import { describe, it, expect } from 'vitest';
import {
  COLS,
  TOTAL_ROWS,
  PIECE_TYPES,
  PLANTS,
  SPAWN_X,
  SPAWN_Y,
} from '../src/engine/constants.js';
import {
  SHAPES,
  getCells,
  getShape,
  createBagRandomizer,
  createRng,
  BagRandomizer,
} from '../src/engine/tetrominoes.js';
import {
  KICKS_I,
  KICKS_JLSTZ,
  getKickTests,
  tryRotate,
  classifyTSpin,
  countTSpinCorners,
} from '../src/engine/srs.js';

function emptyBoard() {
  return Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
}

function canPlace(type, rotation, pieceX, pieceY, board) {
  return getCells(type, rotation).every(([cx, cy]) => {
    const bx = pieceX + cx;
    const by = pieceY + cy;
    if (bx < 0 || bx >= COLS || by < 0 || by >= TOTAL_ROWS) return false;
    return !board[by][bx];
  });
}

describe('engine constants and plant metadata', () => {
  it('defines a 10x22 well with 2 hidden buffer rows', () => {
    expect(COLS).toBe(10);
    expect(TOTAL_ROWS).toBe(22);
    expect(SPAWN_X).toBe(3);
    expect(SPAWN_Y).toBe(0);
  });

  it('maps all 7 PvZ plants with distinct colors and accents', () => {
    expect(PIECE_TYPES).toEqual(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);
    const colors = new Set();
    for (const type of PIECE_TYPES) {
      const plant = PLANTS[type];
      expect(plant).toBeTruthy();
      expect(plant.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(plant.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(plant.name.length).toBeGreaterThan(0);
      colors.add(plant.color);
    }
    expect(colors.size).toBe(7);
    expect(PLANTS.I.name).toBe('Peashooter Vine');
    expect(PLANTS.O.name).toBe('Wall-Nut Fortress');
    expect(PLANTS.T.name).toBe('Sunflower');
    expect(PLANTS.S.name).toBe('Chomper');
    expect(PLANTS.Z.name).toBe('Cherry Bomb');
    expect(PLANTS.J.name).toBe('Snow Pea');
    expect(PLANTS.L.name).toBe('Torchwood');
  });
});

describe('seeded 7-bag randomizer', () => {
  it('deals each of the 7 plant tetrominoes exactly once per bag with seed 42', () => {
    const bag = createBagRandomizer(42);
    const drawn = Array.from({ length: 7 }, () => bag.next());
    expect(new Set(drawn).size).toBe(7);
    expect([...drawn].sort()).toEqual([...PIECE_TYPES].sort());
  });

  it('keeps every consecutive block of 7 draws a complete permutation across bags', () => {
    const bag = createBagRandomizer(12345);
    for (let block = 0; block < 10; block += 1) {
      const drawn = Array.from({ length: 7 }, () => bag.next());
      expect(new Set(drawn)).toEqual(new Set(PIECE_TYPES));
    }
  });

  it('is deterministic for the same seed and differs across seeds', () => {
    const a = new BagRandomizer(77);
    const b = new BagRandomizer(77);
    const seqA = Array.from({ length: 14 }, () => a.next());
    const seqB = Array.from({ length: 14 }, () => b.next());
    expect(seqA).toEqual(seqB);

    const c = new BagRandomizer(78);
    const seqC = Array.from({ length: 14 }, () => c.next());
    expect(seqC).not.toEqual(seqA);
  });

  it('peek does not consume pieces and matches subsequent draws', () => {
    const bag = createBagRandomizer(9);
    const preview = bag.peek(4);
    expect(preview).toHaveLength(4);
    expect(Array.from({ length: 4 }, () => bag.next())).toEqual(preview);
  });

  it('seeded RNG yields values in [0, 1)', () => {
    const rng = createRng(5);
    for (let i = 0; i < 50; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('tetromino shapes and rotations', () => {
  it('provides 4 valid rotation states of 4 cells for every tetromino', () => {
    for (const type of PIECE_TYPES) {
      expect(SHAPES[type]).toHaveLength(4);
      for (let rot = 0; rot < 4; rot += 1) {
        const cells = getCells(type, rot);
        expect(cells).toHaveLength(4);
        const unique = new Set(cells.map(([x, y]) => `${x},${y}`));
        expect(unique.size).toBe(4);
        const matrix = getShape(type, rot);
        const expectedSize = type === 'I' ? 4 : 3;
        expect(matrix).toHaveLength(expectedSize);
        for (const row of matrix) expect(row).toHaveLength(expectedSize);
      }
    }
  });

  it('gives I and T distinct rotations while O is invariant', () => {
    const iStates = new Set([0, 1, 2, 3].map((r) => JSON.stringify(getCells('I', r))));
    expect(iStates.size).toBe(4);
    const tStates = new Set([0, 1, 2, 3].map((r) => JSON.stringify(getCells('T', r))));
    expect(tStates.size).toBe(4);
    const oStates = new Set([0, 1, 2, 3].map((r) => JSON.stringify(getCells('O', r))));
    expect(oStates.size).toBe(1);
  });

  it('rotates every tetromino through 4 CW rotations back to its spawn state', () => {
    for (const type of PIECE_TYPES) {
      if (type === 'O') continue; // O rotation is invariant in SRS
      for (let rot = 0; rot < 4; rot += 1) {
        const cells = getCells(type, rot);
        const size = getShape(type, rot).length;
        const rotated = cells.map(([cx, cy]) => [size - 1 - cy, cx]);
        const expected = getCells(type, (rot + 1) % 4);
        expect(new Set(rotated.map(([x, y]) => `${x},${y}`))).toEqual(
          new Set(expected.map(([x, y]) => `${x},${y}`)),
        );
      }
    }
  });

  it('spawns every piece inside the hidden buffer area without collision', () => {
    const board = emptyBoard();
    for (const type of PIECE_TYPES) {
      expect(canPlace(type, 0, SPAWN_X, SPAWN_Y, board)).toBe(true);
      for (const [cx, cy] of getCells(type, 0)) {
        expect(SPAWN_Y + cy).toBeLessThan(2);
      }
    }
  });
});

describe('SRS wall kicks', () => {
  it('exposes standard 5-test kick tables for JLSTZ and I', () => {
    for (const key of Object.keys(KICKS_JLSTZ)) {
      expect(KICKS_JLSTZ[key]).toHaveLength(5);
    }
    for (const key of Object.keys(KICKS_I)) {
      expect(KICKS_I[key]).toHaveLength(5);
    }
    expect(getKickTests('O', 0, 1)).toEqual([[0, 0]]);
    // Row-space Y is inverted from SRS (+y upward).
    expect(getKickTests('T', 0, 1)[2]).toEqual([-1, -1]);
    expect(getKickTests('I', 1, 2)[2]).toEqual([2, 0]);
  });

  it('kicks a vertical I flush against the left wall rightward on CW rotate', () => {
    const board = emptyBoard();
    // State 1 has cells in matrix column 2; x = -2 puts them in column 0.
    const start = { type: 'I', rotation: 1, x: -2, y: 5 };
    expect(canPlace('I', 1, start.x, start.y, board)).toBe(true);

    const result = tryRotate({
      ...start,
      direction: 1,
      isValid: (nx, ny, rot) => canPlace('I', rot, nx, ny, board),
    });
    expect(result).not.toBeNull();
    expect(result.rotation).toBe(2);
    expect(result.x).toBe(0);
    expect(result.y).toBe(5);
    expect(result.kickIndex).toBe(2);
    expect(canPlace('I', 2, result.x, result.y, board)).toBe(true);
  });

  it('kicks a vertical I flush against the right wall leftward on CW rotate', () => {
    const board = emptyBoard();
    // State 3 has cells in matrix column 1; x = 8 puts them in column 9.
    const start = { type: 'I', rotation: 3, x: 8, y: 4 };
    expect(canPlace('I', 3, start.x, start.y, board)).toBe(true);

    const result = tryRotate({
      ...start,
      direction: 1,
      isValid: (nx, ny, rot) => canPlace('I', rot, nx, ny, board),
    });
    expect(result).not.toBeNull();
    expect(result.rotation).toBe(0);
    expect(result.x).toBe(6);
    expect(result.kickIndex).toBe(2);
    expect(canPlace('I', 0, result.x, result.y, board)).toBe(true);
  });

  it('kicks a T flush against the left wall rightward on both CW and CCW rotate', () => {
    const board = emptyBoard();
    // State 1 occupies matrix columns 1-2; x = -1 puts them in columns 0-1.
    const start = { type: 'T', rotation: 1, x: -1, y: 6 };
    expect(canPlace('T', 1, start.x, start.y, board)).toBe(true);

    const cw = tryRotate({
      ...start,
      direction: 1,
      isValid: (nx, ny, rot) => canPlace('T', rot, nx, ny, board),
    });
    expect(cw).not.toBeNull();
    expect(cw.rotation).toBe(2);
    expect(cw.x).toBe(0);
    expect(cw.kickIndex).toBe(1);
    expect(canPlace('T', 2, cw.x, cw.y, board)).toBe(true);

    const ccw = tryRotate({
      ...start,
      direction: -1,
      isValid: (nx, ny, rot) => canPlace('T', rot, nx, ny, board),
    });
    expect(ccw).not.toBeNull();
    expect(ccw.rotation).toBe(0);
    expect(ccw.x).toBe(0);
    expect(ccw.kickIndex).toBe(1);
    expect(canPlace('T', 0, ccw.x, ccw.y, board)).toBe(true);
  });

  it('kicks T leftward around an obstacle near the right wall', () => {
    const board = emptyBoard();
    // T state 0 at x=7 fills cols 7..9 on row 6 and (8,5).
    // Place an obstacle to invalidate the un-kicked rotated state, then verify a kick is chosen.
    const start = { type: 'T', rotation: 0, x: 6, y: 5 };
    expect(canPlace('T', 0, start.x, start.y, board)).toBe(true);
    board[7][7] = { type: 'O', plantId: 'wallnut' }; // blocks (x+1, y+2)
    const result = tryRotate({
      ...start,
      direction: 1,
      isValid: (nx, ny, rot) => canPlace('T', rot, nx, ny, board),
    });
    expect(result).not.toBeNull();
    expect(result.kickIndex).toBeGreaterThan(0);
    expect(canPlace('T', result.rotation, result.x, result.y, board)).toBe(true);
  });

  it('returns null when no wall kick produces a valid placement', () => {
    const result = tryRotate({
      type: 'T',
      rotation: 0,
      x: 3,
      y: 5,
      direction: 1,
      isValid: () => false,
    });
    expect(result).toBeNull();
  });
});

describe('T-Spin classifier', () => {
  it('detects a T-Spin Full with 3 occupied corners including both front corners', () => {
    const board = emptyBoard();
    const x = 3;
    const y = 5;
    board[y][x] = { type: 'O', plantId: 'wallnut' };
    board[y][x + 2] = { type: 'O', plantId: 'wallnut' };
    board[y + 2][x] = { type: 'O', plantId: 'wallnut' };

    expect(countTSpinCorners(board, x, y)).toBe(3);
    expect(
      classifyTSpin({ board, x, y, rotation: 0, lastAction: 'rotate', kickIndex: 0 }),
    ).toBe('full');
  });

  it('detects a T-Spin Mini when only one front corner is occupied', () => {
    const board = emptyBoard();
    const x = 3;
    const y = 5;
    board[y][x] = { type: 'O', plantId: 'wallnut' }; // front top-left only
    board[y + 2][x] = { type: 'O', plantId: 'wallnut' };
    board[y + 2][x + 2] = { type: 'O', plantId: 'wallnut' };

    expect(classifyTSpin({ board, x, y, rotation: 0, lastAction: 'rotate', kickIndex: 0 })).toBe('mini');
    // Kick index 4 promotes the mini to a full T-Spin.
    expect(classifyTSpin({ board, x, y, rotation: 0, lastAction: 'rotate', kickIndex: 4 })).toBe('full');
  });

  it('uses rotation-dependent front corners', () => {
    const board = emptyBoard();
    const x = 3;
    const y = 5;
    // Rotation 1 (pointing right) front corners are top-right and bottom-right.
    board[y][x + 2] = { type: 'O', plantId: 'wallnut' };
    board[y + 2][x + 2] = { type: 'O', plantId: 'wallnut' };
    board[y][x] = { type: 'O', plantId: 'wallnut' };
    expect(classifyTSpin({ board, x, y, rotation: 1, lastAction: 'rotate', kickIndex: 0 })).toBe('full');

    const boardMini = emptyBoard();
    boardMini[y][x] = { type: 'O', plantId: 'wallnut' };
    boardMini[y][x + 2] = { type: 'O', plantId: 'wallnut' }; // only 1 front corner for rotation 1
    boardMini[y + 2][x] = { type: 'O', plantId: 'wallnut' };
    expect(classifyTSpin({ board: boardMini, x, y, rotation: 1, lastAction: 'rotate', kickIndex: 0 })).toBe('mini');
  });

  it('requires a successful rotation as the last action and a T piece', () => {
    const board = emptyBoard();
    const x = 3;
    const y = 5;
    board[y][x] = 1;
    board[y][x + 2] = 1;
    board[y + 2][x] = 1;
    expect(classifyTSpin({ board, x, y, rotation: 0, lastAction: 'move', kickIndex: 0 })).toBe('none');
    expect(classifyTSpin({ board, x, y, rotation: 0, lastAction: null, kickIndex: 0 })).toBe('none');
    expect(classifyTSpin({ board, x, y, rotation: 0, lastAction: 'rotate', kickIndex: 0, type: 'L' })).toBe('none');
  });

  it('counts out-of-bounds corners as occupied', () => {
    const board = emptyBoard();
    // T at x=-1: top-left/bottom-left are out of bounds; fill top-right for 3 corners.
    board[5][1] = { type: 'O', plantId: 'wallnut' };
    expect(countTSpinCorners(board, -1, 5)).toBe(3);
    expect(classifyTSpin({ board, x: -1, y: 5, rotation: 0, lastAction: 'rotate', kickIndex: 0 })).toBe('full');
  });

  it('returns none when fewer than 3 corners are occupied', () => {
    const board = emptyBoard();
    board[5][3] = 1;
    board[5][5] = 1;
    expect(classifyTSpin({ board, x: 3, y: 5, rotation: 0, lastAction: 'rotate', kickIndex: 0 })).toBe('none');
  });
});
