import { describe, it, expect } from 'vitest';
import { GameEngine } from '../src/engine/gameEngine.js';
import { COLS, TOTAL_ROWS, LAWNMOWERS_START, TIMING, POWER_UPS } from '../src/engine/constants.js';

const PLANT_IDS = {
  I: 'peashooter',
  O: 'wallnut',
  T: 'sunflower',
  S: 'chomper',
  Z: 'cherrybomb',
  J: 'snowpea',
  L: 'torchwood',
};

function makeCell(type = 'O') {
  return { type, plantId: PLANT_IDS[type] };
}

function fillRow(engine, y, skipCols = [], type = 'O') {
  for (let x = 0; x < COLS; x += 1) {
    if (!skipCols.includes(x)) engine.board[y][x] = makeCell(type);
  }
}

function setPiece(engine, type, rotation, x, y) {
  engine.active = { type, rotation, x, y, plantId: PLANT_IDS[type] };
  engine.lastAction = null;
  engine.lastKickIndex = 0;
  engine.lockTimer = 0;
  engine.lockResets = 0;
  engine.dropAccumulator = 0;
}

function resetWell(engine) {
  engine.board = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
  setPiece(engine, 'I', 0, 3, 0);
}

function collectEvents(engine) {
  const events = [];
  engine.on('*', ({ type, payload }) => events.push({ type, payload }));
  return events;
}

describe('Full-lifecycle integration', () => {
  it('runs Start -> actions -> volley -> Sun -> power-ups -> waves -> lawnmowers -> game over -> restart', () => {
    const engine = new GameEngine({ seed: 1234 });
    const events = collectEvents(engine);

    // --- Start -------------------------------------------------------------
    expect(engine.getSnapshot().status).toBe('idle');
    engine.start('adventure');
    let snap = engine.getSnapshot();
    expect(snap.status).toBe('playing');
    expect(snap.mode).toBe('adventure');
    expect(snap.sun).toBe(50);
    expect(snap.lawnmowers).toBe(LAWNMOWERS_START);
    expect(snap.nextQueue).toHaveLength(4);
    expect(events.some((e) => e.type === 'start')).toBe(true);

    // --- Move / Rotate / Hold / Hard Drop ----------------------------------
    const firstType = engine.active.type;
    const nextType = engine.nextQueue[0];
    expect(engine.hold()).toBe(true);
    expect(engine.holdPiece).toBe(firstType);
    expect(engine.active.type).toBe(nextType);
    expect(engine.holdLocked).toBe(true);
    expect(engine.hold()).toBe(false);

    expect(engine.moveLeft()).toBe(true);
    expect(engine.rotateCW()).toBe(true);
    const scoreBeforeDrop = engine.score;
    expect(engine.hardDrop()).toBe(true);
    expect(engine.holdLocked).toBe(false);
    expect(engine.score).toBeGreaterThan(scoreBeforeDrop);
    expect(engine.board.flat().some((cell) => cell && cell.type === nextType)).toBe(true);
    expect(JSON.parse(JSON.stringify(engine.getSnapshot()))).toEqual(engine.getSnapshot());

    // --- Line Clear Volley + Sun award -------------------------------------
    engine.zombies.length = 0;
    const target = engine.spawnZombie({ type: 'basic', lane: 0, x: 0.6, hp: 30 });
    fillRow(engine, 21, [0]);
    setPiece(engine, 'I', 1, -2, 0);
    engine.hardDrop();

    expect(engine.lines).toBe(1);
    expect(engine.zombies).not.toContain(target);
    expect(engine.stats.zombiesDefeated).toBe(1);
    expect(engine.sun).toBe(50 + 15);
    expect(events.some((e) => e.type === 'peaVolley' && e.payload.damage === 35)).toBe(true);
    expect(events.some((e) => e.type === 'zombieDefeated')).toBe(true);
    expect(engine.getSnapshot().lastActionBanner).toContain('SINGLE');

    // --- Passive Sky Sun economy -------------------------------------------
    engine.spawnTimer = 0;
    for (let i = 0; i < 12; i += 1) {
      resetWell(engine);
      engine.zombies.length = 0;
      engine.tick(1000);
    }
    expect(engine.sun).toBe(65 + 25);
    expect(events.some((e) => e.type === 'skySun')).toBe(true);

    // --- Ice-Shroom freezes gravity and zombies ----------------------------
    engine.zombies.length = 0;
    const frozenZombie = engine.spawnZombie({ type: 'basic', lane: 2, x: 0.7, hp: 30 });
    setPiece(engine, 'O', 0, 3, 0);
    expect(engine.usePowerUp('iceShroom')).toBe(true);
    expect(engine.sun).toBe(90 - POWER_UPS.iceShroom.cost);
    expect(engine.freezeTimer).toBe(TIMING.iceShroomFreezeMs);
    engine.tick(2000);
    expect(frozenZombie.x).toBeCloseTo(0.7, 8);
    expect(engine.active.y).toBe(0);
    expect(engine.freezeTimer).toBe(4000);
    expect(events.some((e) => e.type === 'freeze')).toBe(true);

    // --- Cherry Bomb clears bottom rows and damages zombies ----------------
    engine.addSun(200);
    engine.zombies.length = 0;
    engine.board = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
    fillRow(engine, 21);
    fillRow(engine, 20);
    fillRow(engine, 18, [0]);
    const tank = engine.spawnZombie({ type: 'buckethead', lane: 1, x: 0.8, hp: 200 });
    const sunBeforeCherry = engine.sun;
    expect(engine.usePowerUp('cherryBomb')).toBe(true);
    expect(engine.sun).toBe(sunBeforeCherry - POWER_UPS.cherryBomb.cost);
    expect(engine.board[20].every((cell) => cell === null)).toBe(true);
    expect(engine.board[21].every((cell) => cell === null)).toBe(true);
    expect(engine.board[18].some((cell) => cell)).toBe(true);
    expect(tank.hp).toBe(50);
    expect(events.some((e) => e.type === 'explosion')).toBe(true);
    expect(events.some((e) => e.type === 'powerUpUsed' && e.payload.id === 'cherryBomb')).toBe(true);

    // --- Jalapeno clears highest occupied row and scorches closest lane ----
    engine.zombies.length = 0;
    engine.board = Array.from({ length: TOTAL_ROWS }, () => Array(COLS).fill(null));
    engine.board[20][0] = makeCell('L');
    engine.board[19][1] = makeCell('L');
    engine.board[18][2] = makeCell('L');
    const laneZombie = engine.spawnZombie({ type: 'buckethead', lane: 2, x: 0.45, hp: 200 });
    const otherLane = engine.spawnZombie({ type: 'basic', lane: 4, x: 0.9, hp: 30 });
    const sunBeforeJalapeno = engine.sun;
    expect(engine.usePowerUp('jalapeno')).toBe(true);
    expect(engine.sun).toBe(sunBeforeJalapeno - POWER_UPS.jalapeno.cost);
    expect(engine.board[20][1]).toEqual(makeCell('L'));
    expect(engine.board[19][2]).toEqual(makeCell('L'));
    expect(engine.board[20][0]).toBeNull();
    expect(laneZombie.hp).toBe(200 - 120);
    expect(otherLane.hp).toBe(30);
    expect(events.some((e) => e.type === 'jalapenoBlast')).toBe(true);
    expect(events.some((e) => e.type === 'powerUpUsed' && e.payload.id === 'jalapeno')).toBe(true);

    // --- Zombie wave progression -------------------------------------------
    engine.zombies.length = 0;
    engine.spawnTimer = 0;
    const startingWave = engine.wave;
    for (let i = 0; i < 200; i += 1) {
      resetWell(engine);
      engine.zombies.length = 0;
      engine.tick(200);
    }
    expect(engine.wave).toBeGreaterThan(startingWave);
    expect(events.some((e) => e.type === 'zombieSpawned')).toBe(true);
    expect(events.some((e) => e.type === 'waveStart')).toBe(true);
    expect(engine.stats.powerUpsUsed).toBe(3);

    // --- First lawnmower save ----------------------------------------------
    engine.zombies.length = 0;
    engine.spawnTimer = 0;
    engine.freezeTimer = 0;
    resetWell(engine);
    const breacherOne = engine.spawnZombie({ type: 'basic', lane: 0, x: 0.01, hp: 30 });
    const near = engine.spawnZombie({ type: 'basic', lane: 1, x: 0.3, hp: 30 });
    const far = engine.spawnZombie({ type: 'conehead', lane: 2, x: 0.6, hp: 65 });
    engine.tick(500);
    expect(engine.lawnmowers).toBe(1);
    expect(engine.status).toBe('playing');
    expect(engine.zombies).not.toContain(breacherOne);
    expect(engine.zombies).not.toContain(near);
    expect(engine.zombies).toContain(far);
    expect(far.x).toBeGreaterThan(0.6);
    expect(events.filter((e) => e.type === 'lawnmowerTriggered')).toHaveLength(1);

    // --- Second lawnmower save ---------------------------------------------
    engine.zombies.length = 0;
    engine.spawnTimer = 0;
    const breacherTwo = engine.spawnZombie({ type: 'basic', lane: 3, x: 0.005, hp: 30 });
    engine.tick(500);
    expect(engine.lawnmowers).toBe(0);
    expect(engine.status).toBe('playing');
    expect(engine.zombies).not.toContain(breacherTwo);
    expect(events.filter((e) => e.type === 'lawnmowerTriggered')).toHaveLength(2);

    // --- Third breach ends the game with zombies ---------------------------
    engine.spawnTimer = 0;
    engine.spawnZombie({ type: 'basic', lane: 4, x: 0.005, hp: 30 });
    engine.tick(500);
    expect(engine.status).toBe('gameover');
    expect(engine.gameOverReason).toBe('zombies');
    const gameOverEvent = events.find((e) => e.type === 'gameOver');
    expect(gameOverEvent).toBeTruthy();
    expect(gameOverEvent.payload.reason).toBe('zombies');
    snap = engine.getSnapshot();
    expect(snap.status).toBe('gameover');
    expect(snap.gameOverReason).toBe('zombies');
    expect(snap.highScore).toBeGreaterThan(0);

    // Ticks after game over are ignored.
    const finalScore = engine.score;
    engine.tick(5000);
    expect(engine.score).toBe(finalScore);

    // --- Restart preserves high score and resets the run -------------------
    const highScore = engine.highScore;
    engine.restart();
    snap = engine.getSnapshot();
    expect(snap.status).toBe('playing');
    expect(snap.mode).toBe('adventure');
    expect(snap.score).toBe(0);
    expect(snap.highScore).toBe(highScore);
    expect(snap.lines).toBe(0);
    expect(snap.sun).toBe(50);
    expect(snap.lawnmowers).toBe(LAWNMOWERS_START);
    expect(snap.zombies).toHaveLength(0);
    expect(snap.freezeTimer).toBe(0);
    expect(snap.gameOverReason).toBeNull();
    expect(snap.stats).toEqual({
      tetrises: 0,
      tSpins: 0,
      zombiesDefeated: 0,
      powerUpsUsed: 0,
      maxCombo: 0,
    });
    expect(events.some((e) => e.type === 'restart')).toBe(true);
  });
});
