import { describe, it, expect, vi } from 'vitest';
import { GameEngine } from '../src/engine/gameEngine.js';
import { COLS, TOTAL_ROWS, TIMING, POWER_UPS, LAWNMOWERS_START } from '../src/engine/constants.js';
import { snapshotZombie } from '../src/engine/zombies.js';

function createEngine(options = {}) {
  const engine = new GameEngine({ seed: 42, ...options });
  engine.start(options.mode || 'adventure');
  return engine;
}

function makeCell(type = 'O') {
  const plantId = {
    I: 'peashooter',
    O: 'wallnut',
    T: 'sunflower',
    S: 'chomper',
    Z: 'cherrybomb',
    J: 'snowpea',
    L: 'torchwood',
  }[type];
  return { type, plantId };
}

function fillRow(engine, y, skipCols = [], type = 'O') {
  for (let x = 0; x < COLS; x += 1) {
    if (!skipCols.includes(x)) engine.board[y][x] = makeCell(type);
  }
}

function setPiece(engine, type, rotation, x, y) {
  engine.active = { type, rotation, x, y, plantId: type };
  engine.lastAction = null;
  engine.lastKickIndex = 0;
  engine.lockTimer = 0;
  engine.lockResets = 0;
  engine.dropAccumulator = 0;
}

/** Fill the specified bottom rows except column 0 and drop a vertical I into column 0. */
function clearRowsWithVerticalI(engine, rows) {
  for (const row of rows) fillRow(engine, row, [0]);
  setPiece(engine, 'I', 1, -2, 0);
  engine.hardDrop();
}

/** Fill row 21 except the horizontal I landing cells and clear it cleanly. */
function clearSingleRow(engine, anchor = true) {
  if (anchor) engine.board[0][9] = makeCell('O');
  fillRow(engine, 21, [3, 4, 5, 6]);
  setPiece(engine, 'I', 0, 3, 0);
  engine.hardDrop();
  return anchor ? 40 : 40;
}

function collectEvents(engine) {
  const events = [];
  engine.on('*', ({ type, payload }) => events.push({ type, payload }));
  return events;
}

describe('GameEngine movement, ghost projection and lock delay', () => {
  it('moves left/right within walls and rotates the active piece', () => {
    const engine = createEngine();
    setPiece(engine, 'T', 0, 3, 5);
    expect(engine.moveLeft()).toBe(true);
    expect(engine.active.x).toBe(2);
    expect(engine.moveRight()).toBe(true);
    expect(engine.active.x).toBe(3);
    expect(engine.rotateCW()).toBe(true);
    expect(engine.active.rotation).toBe(1);
    expect(engine.rotateCCW()).toBe(true);
    expect(engine.active.rotation).toBe(0);

    while (engine.moveLeft()) {
      /* walk to wall */
    }
    expect(engine.active.x).toBe(0);
    expect(engine.moveLeft()).toBe(false);
    while (engine.moveRight()) {
      /* walk to wall */
    }
    expect(engine.active.x).toBe(7);
    expect(engine.moveRight()).toBe(false);
  });

  it('computes ghostY matching hardDrop landing and awards 2 points per row', () => {
    const engine = createEngine();
    setPiece(engine, 'T', 0, 3, 0);
    const ghostY = engine.getSnapshot().ghostY;
    expect(ghostY).toBe(20);
    engine.hardDrop();
    expect(engine.score).toBe((ghostY - 0) * 2);

    let cells = 0;
    engine.board.forEach((row, y) => {
      row.forEach((cell, x) => {
        if (cell) {
          cells += 1;
          expect(cell.type).toBe('T');
          expect(y).toBeGreaterThanOrEqual(ghostY);
          expect(x).toBeGreaterThanOrEqual(3);
          expect(x).toBeLessThanOrEqual(5);
        }
      });
    });
    expect(cells).toBe(4);
  });

  it('soft drop moves one row and awards 1 point', () => {
    const engine = createEngine();
    setPiece(engine, 'O', 0, 3, 4);
    expect(engine.softDrop()).toBe(true);
    expect(engine.active.y).toBe(5);
    expect(engine.score).toBe(1);
  });

  it('holds a resting piece for 500ms before locking', () => {
    const engine = createEngine();
    setPiece(engine, 'O', 0, 0, 20);
    const lockedType = engine.active.type;
    engine.tick(400);
    expect(engine.active).not.toBeNull();
    expect(engine.active.type).toBe(lockedType);
    expect(engine.board[20][1]).toBeNull();

    engine.tick(100);
    expect(engine.board[20][1]).toEqual({ type: 'O', plantId: 'wallnut' });
    expect(engine.board[21][2]).toEqual({ type: 'O', plantId: 'wallnut' });
  });

  it('resets lock delay on a grounded move, capped at 15 resets', () => {
    const engine = createEngine();
    setPiece(engine, 'O', 0, 0, 20);
    engine.tick(400);
    expect(engine.moveRight()).toBe(true);
    engine.tick(400);
    expect(engine.board[20][1]).toBeNull();
    expect(engine.active.x).toBe(1);
    engine.tick(100);
    expect(engine.board[20][2]).toEqual({ type: 'O', plantId: 'wallnut' });

    const capped = createEngine();
    setPiece(capped, 'O', 0, 0, 20);
    capped.lockResets = TIMING.lockResetLimit;
    capped.lockTimer = 400;
    expect(capped.moveRight()).toBe(true);
    capped.tick(100);
    // No reset left: the 100ms tick pushes the timer past 500ms and locks at x=1.
    expect(capped.board[20][1]).toBeNull();
    expect(capped.board[20][2]).toEqual({ type: 'O', plantId: 'wallnut' });
    expect(capped.board[20][3]).toEqual({ type: 'O', plantId: 'wallnut' });
  });

  it('hold swaps once per piece and unlocks after locking', () => {
    const engine = createEngine();
    const firstType = engine.active.type;
    const nextType = engine.nextQueue[0];

    expect(engine.hold()).toBe(true);
    expect(engine.getSnapshot().hold).toBe(firstType);
    expect(engine.active.type).toBe(nextType);
    expect(engine.holdLocked).toBe(true);
    expect(engine.nextQueue).toHaveLength(4);

    expect(engine.hold()).toBe(false);
    expect(engine.active.type).toBe(nextType);

    engine.hardDrop();
    expect(engine.holdLocked).toBe(false);
    const activeAfterLock = engine.active.type;
    expect(engine.hold()).toBe(true);
    expect(engine.active.type).toBe(firstType);
    expect(engine.getSnapshot().hold).toBe(activeAfterLock);
  });

  it('pause freezes ticks until resumed', () => {
    const engine = createEngine();
    engine.spawnZombie({ type: 'basic', lane: 0, x: 0.8 });
    const beforeY = engine.active.y;
    expect(engine.pause()).toBe(true);
    expect(engine.status).toBe('paused');
    engine.tick(3000);
    expect(engine.active.y).toBe(beforeY);
    expect(engine.zombies[0].x).toBe(0.8);
    expect(engine.togglePause()).toBe('playing');
    engine.tick(1000);
    expect(engine.zombies[0].x).toBeLessThan(0.8);
  });
});

describe('GameEngine line clears, combos, B2B and T-Spins', () => {
  it('scores Single, Double, Triple and Tetris clears by level', () => {
    const single = createEngine();
    clearSingleRow(single, true);
    expect(single.lines).toBe(1);
    expect(single.score).toBe(20 * 2 + 100);
    expect(single.stats.tetrises).toBe(0);

    const double = createEngine();
    double.board[0][9] = makeCell('O');
    clearRowsWithVerticalI(double, [20, 21]);
    expect(double.lines).toBe(2);
    expect(double.score).toBe(18 * 2 + 300);

    const triple = createEngine();
    triple.board[0][9] = makeCell('O');
    clearRowsWithVerticalI(triple, [19, 20, 21]);
    expect(triple.lines).toBe(3);
    expect(triple.score).toBe(18 * 2 + 500);

    const tetris = createEngine();
    tetris.board[0][9] = makeCell('O');
    const events = collectEvents(tetris);
    clearRowsWithVerticalI(tetris, [18, 19, 20, 21]);
    expect(tetris.lines).toBe(4);
    expect(tetris.score).toBe(18 * 2 + 800);
    expect(tetris.stats.tetrises).toBe(1);
    expect(tetris.getSnapshot().lastActionBanner).toContain('TETRIS');
    expect(events.some((e) => e.type === 'peaVolley' && e.payload.mega === true)).toBe(true);
  });

  it('collapses rows after clearing lines so blocks above drop down', () => {
    const single = createEngine();
    single.board[18][9] = makeCell('O');
    clearSingleRow(single, false);
    expect(single.lines).toBe(1);
    expect(single.board[18][9]).toBeNull();
    expect(single.board[19][9]).toEqual(makeCell('O'));
    expect(single.board.every((row) => row.length === COLS)).toBe(true);
    expect(single.board.length).toBe(TOTAL_ROWS);

    const triple = createEngine();
    triple.board[10][9] = makeCell('T');
    clearRowsWithVerticalI(triple, [19, 20, 21]);
    expect(triple.lines).toBe(3);
    expect(triple.board[10][9]).toBeNull();
    expect(triple.board[13][9]).toEqual(makeCell('T'));
  });

  it('keeps simulation isolated and reports listener failures', () => {
    const listenerErrors = [];
    const engine = createEngine({
      onListenerError: (error, meta) => listenerErrors.push({ error, meta }),
    });
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      engine.on('restart', () => {
        throw new Error('listener boom');
      });
      expect(() => engine.restart()).not.toThrow();
      expect(engine.status).toBe('playing');
      expect(listenerErrors).toHaveLength(1);
      expect(listenerErrors[0].error.message).toBe('listener boom');
      expect(listenerErrors[0].meta.event).toBe('restart');
      expect(consoleSpy).toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('awards combo bonus on consecutive clears and resets on a dry lock', () => {
    const engine = createEngine();
    engine.board[0][9] = makeCell('O');
    clearSingleRow(engine, false);
    expect(engine.combo).toBe(0);
    clearSingleRow(engine, false);
    expect(engine.combo).toBe(1);
    // First: 40 hard drop + 100. Second: 40 + 100 + 50 combo.
    expect(engine.score).toBe(40 + 100 + 40 + 100 + 50);

    setPiece(engine, 'O', 0, 0, 0);
    engine.hardDrop();
    expect(engine.combo).toBe(0);
  });

  it('applies Back-to-Back 1.5x multiplier on consecutive Tetrises', () => {
    const engine = createEngine();
    engine.board[0][9] = makeCell('O');
    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);
    expect(engine.score).toBe(18 * 2 + 800);
    expect(engine.backToBack).toBe(true);

    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);
    // Second Tetris: 800 * 1.5 * level 1 = 1200, combo 1 = +50, hard drop 36.
    expect(engine.score).toBe(18 * 2 + 800 + 18 * 2 + 1200 + 50);
    expect(engine.lines).toBe(8);
    expect(engine.level).toBe(1);
  });

  it('increments level every 10 lines and speeds up gravity', () => {
    const engine = createEngine();
    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);
    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);
    clearRowsWithVerticalI(engine, [20, 21]);
    expect(engine.lines).toBe(10);
    expect(engine.level).toBe(2);
  });

  it('awards Perfect Clear bonus when the board is emptied', () => {
    const engine = createEngine();
    clearSingleRow(engine, false);
    // Board empty after clearing row 21 -> +2000 * level 1.
    expect(engine.score).toBe(40 + 100 + 2000);
  });

  it('detects a T-Spin Double, awards 1200 * level, chills zombies and emits events', () => {
    const engine = createEngine();
    // Two rows ready to clear with a T falling into a 3-corner cavity.
    fillRow(engine, 19, [3, 4, 5]);
    fillRow(engine, 20, [4]);
    // Occupied corners around the T center (4, 19).
    engine.board[18][3] = makeCell('O');
    engine.board[18][5] = makeCell('O');

    const zombie = engine.spawnZombie({ type: 'buckethead', lane: 2, x: 0.8, hp: 500 });
    const events = collectEvents(engine);

    setPiece(engine, 'T', 1, 3, 18);
    expect(engine.rotateCW()).toBe(true);
    expect(engine.active.rotation).toBe(2);
    engine.hardDrop();

    expect(engine.lines).toBe(2);
    expect(engine.score).toBe(1200);
    expect(engine.stats.tSpins).toBe(1);
    expect(engine.getSnapshot().lastActionBanner).toContain('T-SPIN DOUBLE');

    const tSpinEvent = events.find((e) => e.type === 'tSpin');
    expect(tSpinEvent).toBeTruthy();
    expect(tSpinEvent.payload.kind).toBe('full');
    expect(events.some((e) => e.type === 'peaVolley')).toBe(true);
    expect(events.some((e) => e.type === 'frostVolley')).toBe(true);

    // Double volley 55 + frost 40, chilled for 5000ms.
    expect(zombie.hp).toBe(500 - 55 - 40);
    expect(zombie.chillTimer).toBe(TIMING.tSpinChillMs);
    expect(engine.getSnapshot().zombies[0].chilled).toBe(true);
  });

  it('awards Sunflower bonus Sun for T blocks in cleared rows (capped at +40)', () => {
    const engine = createEngine();
    clearRowsWithVerticalI(engine, [21]); // no T blocks
    expect(engine.sun).toBe(50 + 15);

    const sunny = createEngine();
    fillRow(sunny, 19, [3, 4, 5]);
    fillRow(sunny, 20, [4]);
    sunny.board[18][3] = makeCell('O');
    sunny.board[18][5] = makeCell('O');
    setPiece(sunny, 'T', 1, 3, 18);
    sunny.rotateCW();
    sunny.hardDrop();
    // Double sun 35 + 4 Sunflower blocks * 10 = 35 + 40 (capped at 40).
    expect(sunny.sun).toBe(50 + 35 + 40);
  });
});

describe('GameEngine zombie waves and volleys', () => {
  it('spawns wave zombies over time and tracks wave progress', () => {
    const engine = createEngine();
    const events = collectEvents(engine);
    engine.tick(1400);
    expect(engine.zombies).toHaveLength(1);
    expect(engine.wave).toBe(1);
    expect(engine.getSnapshot().waveProgress).toBeCloseTo(0.25, 5);
    expect(events.some((e) => e.type === 'zombieSpawned')).toBe(true);

    // Advance through several waves while keeping the well clear of locks.
    for (let i = 0; i < 100; i += 1) {
      engine.board = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
      setPiece(engine, 'I', 0, 3, 0);
      engine.zombies.length = 0;
      engine.tick(200);
    }
    expect(engine.wave).toBeGreaterThanOrEqual(2);
    expect(events.some((e) => e.type === 'waveStart')).toBe(true);
  });

  it('moves zombies toward the porch at their archetype speed', () => {
    const engine = createEngine();
    const zombie = engine.spawnZombie({ type: 'basic', lane: 2, x: 0.8, hp: 30 });
    engine.tick(1000);
    expect(zombie.x).toBeCloseTo(0.8 - 0.022, 5);
    expect(zombie.lane).toBe(2);
  });

  it('single line clear damages and defeats the nearest zombie and emits events', () => {
    const engine = createEngine();
    const zombie = engine.spawnZombie({ type: 'basic', lane: 0, x: 0.6, hp: 30 });
    const events = collectEvents(engine);
    clearRowsWithVerticalI(engine, [21]);

    expect(zombie.hp).toBeLessThanOrEqual(0);
    expect(engine.zombies).toHaveLength(0);
    expect(engine.stats.zombiesDefeated).toBe(1);
    const peaEvent = events.find((e) => e.type === 'peaVolley');
    expect(peaEvent).toBeTruthy();
    expect(peaEvent.payload.damage).toBe(35);
    expect(events.some((e) => e.type === 'zombieDefeated')).toBe(true);
  });

  it('Tetris fires a board-wide 160-damage Cherry Blast with knockback', () => {
    const engine = createEngine();
    const tank = engine.spawnZombie({ type: 'buckethead', lane: 0, x: 0.9, hp: 300 });
    const weak = engine.spawnZombie({ type: 'basic', lane: 1, x: 0.8, hp: 30 });
    const events = collectEvents(engine);
    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);

    expect(tank.hp).toBe(300 - 160);
    expect(tank.x).toBeGreaterThan(0.9);
    expect(weak.hp).toBeLessThanOrEqual(0);
    expect(engine.zombies).toHaveLength(1);
    const peaEvent = events.find((e) => e.type === 'peaVolley');
    expect(peaEvent.payload.mega).toBe(true);
    expect(peaEvent.payload.damage).toBe(160);
    expect(peaEvent.payload.knockback).toBeCloseTo(0.35, 5);
  });

  it('pushing a zombie past the porch triggers a lawnmower save once and then brains', () => {
    const engine = createEngine();
    engine.lawnmowers = 1;
    engine.zombies.length = 0;
    const breacher = engine.spawnZombie({ type: 'basic', lane: 0, x: 0.01, hp: 30 });
    const near = engine.spawnZombie({ type: 'basic', lane: 1, x: 0.3, hp: 30 });
    const far = engine.spawnZombie({ type: 'conehead', lane: 2, x: 0.6, hp: 65 });
    const events = collectEvents(engine);

    engine.tick(500);
    expect(engine.lawnmowers).toBe(0);
    expect(engine.status).toBe('playing');
    expect(engine.zombies).not.toContain(breacher);
    expect(engine.zombies).not.toContain(near);
    expect(engine.zombies).toContain(far);
    expect(far.x).toBeGreaterThan(0.75);
    expect(events.some((e) => e.type === 'lawnmowerTriggered')).toBe(true);

    const lateBreacher = engine.spawnZombie({ type: 'basic', lane: 3, x: 0.005, hp: 30 });
    engine.tick(500);
    expect(lateBreacher).toBeTruthy();
    expect(engine.lawnmowers).toBe(0);
    expect(engine.status).toBe('gameover');
    expect(engine.gameOverReason).toBe('zombies');
    expect(events.some((e) => e.type === 'gameOver' && e.payload.reason === 'zombies')).toBe(true);
  });

  it('starts with 2 lawnmowers by default', () => {
    const engine = createEngine();
    expect(engine.getSnapshot().lawnmowers).toBe(LAWNMOWERS_START);
    expect(engine.getSnapshot().lawnmowers).toBe(2);
  });

  it('top-out on spawn ends the game with reason topout', () => {
    const engine = createEngine();
    // Block spawn columns on rows 0..3 without completing any full row.
    for (let y = 0; y <= 3; y += 1) fillRow(engine, y, [9]);
    setPiece(engine, 'O', 0, 0, 20);
    const events = collectEvents(engine);
    engine.hardDrop();
    expect(engine.status).toBe('gameover');
    expect(engine.gameOverReason).toBe('topout');
    expect(events.some((e) => e.type === 'gameOver' && e.payload.reason === 'topout')).toBe(true);
  });

  it('zen mode zombies are gentle and non-lethal', () => {
    const engine = createEngine({ mode: 'zen' });
    engine.zombies.length = 0;
    engine.spawnZombie({ type: 'basic', lane: 0, x: 0.02, hp: 30 });
    engine.tick(1000);
    expect(engine.status).toBe('playing');
    expect(engine.lawnmowers).toBe(2);
    expect(engine.zombies).toHaveLength(0);
  });

  it('blitz mode counts down the 120s timer and ends with time', () => {
    const engine = createEngine({ mode: 'blitz' });
    expect(engine.getSnapshot().timeRemainingMs).toBe(120000);
    engine.tick(1000);
    expect(engine.getSnapshot().timeRemainingMs).toBe(119000);

    engine.zombies.length = 0;
    engine.spawnTimer = 0;
    engine.timeRemainingMs = 500;
    engine.tick(600);
    expect(engine.status).toBe('gameover');
    expect(engine.gameOverReason).toBe('time');
    expect(engine.getSnapshot().timeRemainingMs).toBe(0);
  });
});

describe('GameEngine Sun economy and power-ups', () => {
  it('starts with 50 Sun and awards passive sky Sun every 12 seconds', () => {
    const engine = createEngine();
    expect(engine.getSnapshot().sun).toBe(50);
    const events = collectEvents(engine);
    for (let i = 0; i < 120; i += 1) {
      engine.board = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
      setPiece(engine, 'I', 0, 3, 0);
      engine.zombies.length = 0;
      engine.tick(100);
    }
    expect(engine.sun).toBe(75);
    expect(events.some((e) => e.type === 'skySun')).toBe(true);
  });

  it('caps Sun at 999 and addSun works', () => {
    const engine = createEngine();
    engine.addSun(5000);
    expect(engine.sun).toBe(999);
  });

  it('awards Sun on line clear (Single +15, Tetris +100)', () => {
    const single = createEngine();
    clearRowsWithVerticalI(single, [21]);
    expect(single.sun).toBe(65);

    const tetris = createEngine();
    clearRowsWithVerticalI(tetris, [18, 19, 20, 21]);
    expect(tetris.sun).toBe(150);
  });

  it('Ice-Shroom deducts 50 Sun and freezes gravity and zombies for 6000ms', () => {
    const engine = createEngine();
    const zombie = engine.spawnZombie({ type: 'basic', lane: 0, x: 0.7, hp: 30 });
    setPiece(engine, 'O', 0, 3, 0);
    const events = collectEvents(engine);

    expect(engine.usePowerUp('iceShroom')).toBe(true);
    expect(engine.sun).toBe(0);
    expect(engine.freezeTimer).toBe(6000);
    expect(engine.stats.powerUpsUsed).toBe(1);
    expect(zombie.chillTimer).toBe(TIMING.tSpinChillMs);
    expect(events.some((e) => e.type === 'powerUpUsed' && e.payload.id === 'iceShroom')).toBe(true);

    engine.tick(2000);
    expect(zombie.x).toBeCloseTo(0.7, 8);
    expect(engine.active.y).toBe(0);
    expect(engine.freezeTimer).toBe(4000);
  });

  it('Cherry Bomb deducts 75 Sun, clears bottom 2 non-empty rows and deals 150 damage', () => {
    const engine = createEngine();
    engine.addSun(50); // 100 Sun
    fillRow(engine, 21);
    fillRow(engine, 20);
    fillRow(engine, 18, [0]);
    const tank = engine.spawnZombie({ type: 'buckethead', lane: 1, x: 0.8, hp: 200 });
    const weak = engine.spawnZombie({ type: 'basic', lane: 2, x: 0.7, hp: 30 });
    const events = collectEvents(engine);
    const scoreBefore = engine.score;

    expect(engine.usePowerUp('cherryBomb')).toBe(true);
    expect(engine.sun).toBe(25);
    expect(engine.board[20].every((c) => c === null)).toBe(true);
    expect(engine.board[21].every((c) => c === null)).toBe(true);
    expect(engine.board[18].some((c) => c)).toBe(true);
    expect(tank.hp).toBe(50);
    expect(weak.hp).toBeLessThanOrEqual(0);
    // 400 Cherry Bomb points + 100 for defeating the basic zombie.
    expect(engine.score - scoreBefore).toBe(400 + 100);
    expect(events.some((e) => e.type === 'powerUpUsed' && e.payload.id === 'cherryBomb')).toBe(true);
    expect(events.some((e) => e.type === 'explosion')).toBe(true);
  });

  it('Jalapeno deducts 60 Sun, clears the lowest occupied row shifting blocks down, and scorches the closest lane', () => {
    const engine = createEngine();
    engine.addSun(10); // 60 Sun
    engine.board[20][0] = makeCell('L');
    engine.board[19][1] = makeCell('L');
    engine.board[18][2] = makeCell('L');
    const laneZombieA = engine.spawnZombie({ type: 'buckethead', lane: 2, x: 0.45, hp: 200 });
    const laneZombieB = engine.spawnZombie({ type: 'conehead', lane: 2, x: 0.8, hp: 100 });
    const otherLane = engine.spawnZombie({ type: 'basic', lane: 4, x: 0.9, hp: 30 });
    const events = collectEvents(engine);
    const scoreBefore = engine.score;

    expect(engine.usePowerUp('jalapeno')).toBe(true);
    expect(engine.sun).toBe(0);
    // Row 20 was removed; blocks on rows 19 and 18 shifted down one row.
    expect(engine.board[20][1]).toEqual(makeCell('L'));
    expect(engine.board[19][2]).toEqual(makeCell('L'));
    expect(engine.board[20][0]).toBeNull();
    // 250 Jalapeno points + 200 for defeating the Conehead in the closest lane.
    expect(engine.score - scoreBefore).toBe(250 + 200);
    expect(laneZombieA.hp).toBe(80);
    expect(laneZombieB.hp).toBeLessThanOrEqual(0);
    expect(otherLane.hp).toBe(30);
    expect(engine.zombies).toContain(otherLane);
    expect(events.some((e) => e.type === 'jalapenoBlast')).toBe(true);
    expect(events.some((e) => e.type === 'powerUpUsed' && e.payload.id === 'jalapeno')).toBe(true);
  });

  it('rejects unaffordable or unknown power-ups without spending Sun', () => {
    const engine = createEngine();
    const events = collectEvents(engine);
    expect(engine.usePowerUp('cherryBomb')).toBe(false);
    expect(engine.sun).toBe(50);
    expect(engine.stats.powerUpsUsed).toBe(0);
    expect(engine.usePowerUp('nope')).toBe(false);
    expect(engine.usePowerUp('iceShroom')).toBe(true);
    expect(engine.sun).toBe(50 - POWER_UPS.iceShroom.cost);
    expect(events.some((e) => e.type === 'powerUpDenied')).toBe(true);
  });

  it('rejects inherited Object.prototype keys as power-up IDs without corrupting state', () => {
    const engine = createEngine();
    const events = collectEvents(engine);
    const before = {
      sun: engine.sun,
      used: engine.stats.powerUpsUsed,
      freezeTimer: engine.freezeTimer,
    };
    for (const inherited of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      expect(engine.usePowerUp(inherited)).toBe(false);
    }
    expect(engine.sun).toBe(before.sun);
    expect(Number.isFinite(engine.sun)).toBe(true);
    expect(engine.stats.powerUpsUsed).toBe(before.used);
    expect(engine.freezeTimer).toBe(before.freezeTimer);
    expect(events.some((e) => e.type === 'powerUpUsed')).toBe(false);
  });
});

describe('GameEngine lifecycle and snapshots', () => {
  it('exposes a plain serializable snapshot with every contract field', () => {
    const engine = createEngine();
    engine.spawnZombie({ type: 'flag', lane: 3, x: 0.9 });
    const snapshot = engine.getSnapshot();
    const required = [
      'status',
      'mode',
      'board',
      'active',
      'ghostY',
      'hold',
      'holdLocked',
      'nextQueue',
      'score',
      'highScore',
      'level',
      'lines',
      'combo',
      'backToBack',
      'sun',
      'wave',
      'waveProgress',
      'zombies',
      'lawnmowers',
      'freezeTimer',
      'timeRemainingMs',
      'lastActionBanner',
      'gameOverReason',
      'stats',
    ];
    for (const key of required) expect(snapshot).toHaveProperty(key);
    expect(snapshot.status).toBe('playing');
    expect(snapshot.mode).toBe('adventure');
    expect(snapshot.board).toHaveLength(TOTAL_ROWS);
    expect(snapshot.nextQueue).toHaveLength(4);
    expect(snapshot.stats).toEqual({
      tetrises: 0,
      tSpins: 0,
      zombiesDefeated: 0,
      powerUpsUsed: 0,
      maxCombo: 0,
    });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    // Snapshot mutations do not leak into live state.
    snapshot.board[0][0] = makeCell('I');
    expect(engine.board[0][0]).toBeNull();
  });

  it('restart resets state but preserves high score', () => {
    const engine = createEngine();
    clearRowsWithVerticalI(engine, [18, 19, 20, 21]);
    engine.spawnZombie({ type: 'basic', lane: 0, x: 0.5 });
    engine.usePowerUp('iceShroom');
    const high = engine.highScore;
    expect(high).toBeGreaterThan(0);

    engine.restart();
    const snap = engine.getSnapshot();
    expect(snap.status).toBe('playing');
    expect(snap.score).toBe(0);
    expect(snap.highScore).toBe(high);
    expect(snap.lines).toBe(0);
    expect(snap.sun).toBe(50);
    expect(snap.lawnmowers).toBe(2);
    expect(snap.zombies).toHaveLength(0);
    expect(snap.freezeTimer).toBe(0);
    expect(snap.stats.zombiesDefeated).toBe(0);
  });

  it('on() returns an unsubscribe function', () => {
    const engine = createEngine();
    let count = 0;
    const off = engine.on('move', () => {
      count += 1;
    });
    engine.moveLeft();
    expect(count).toBe(1);
    off();
    engine.moveRight();
    expect(count).toBe(1);
  });

  it('snapshotZombie produces a serializable plain object', () => {
    const snap = snapshotZombie(
      { id: 7, type: 'conehead', lane: 2, x: 0.5, hp: 40, maxHp: 65, speed: 0.02, score: 200, chillTimer: 100 },
      0,
    );
    expect(snap).toEqual({
      id: 7,
      type: 'conehead',
      name: 'Conehead Zombie',
      lane: 2,
      x: 0.5,
      hp: 40,
      maxHp: 65,
      speed: 0.02,
      score: 200,
      chillTimer: 100,
      chilled: true,
    });
  });
});
