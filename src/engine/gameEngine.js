// Lawnfall headless deterministic game engine: Tetris + PvZ lawn defense.
// Pure JavaScript: no DOM, no Three.js, no scene/ui imports.

import {
  COLS,
  TOTAL_ROWS,
  PIECE_TYPES,
  PLANTS,
  SPAWN_X,
  SPAWN_Y,
  TIMING,
  SCORING,
  SUN,
  POWER_UPS,
  VOLLEY,
  LAWNMOWERS_START,
  MODES,
  LANES,
  ZOMBIE_BREACH_X,
  ZOMBIE_SPAWN_X,
  getDropInterval,
} from './constants.js';
import { createBagRandomizer, getCells, createRng } from './tetrominoes.js';
import { tryRotate, classifyTSpin } from './srs.js';
import {
  createZombie,
  chooseZombieType,
  advanceZombie,
  applyDamage,
  applyKnockback,
  chillZombie,
  isBreaching,
  isInLawnmowerSweep,
  snapshotZombie,
  getZombieArchetype,
} from './zombies.js';

const NEXT_QUEUE_LENGTH = 4;

const MODE_RULES = Object.freeze({
  adventure: Object.freeze({
    spawnIntervalMs: TIMING.waveSpawnIntervalMs,
    firstSpawnDelayMs: 1300,
    waveSize: 4,
    maxZombies: 10,
    zombieSpeedFactor: 1,
  }),
  zen: Object.freeze({
    spawnIntervalMs: 6500,
    firstSpawnDelayMs: 2400,
    waveSize: 4,
    maxZombies: 6,
    zombieSpeedFactor: 0.35,
  }),
  blitz: Object.freeze({
    spawnIntervalMs: 1600,
    firstSpawnDelayMs: 700,
    waveSize: 3,
    maxZombies: 14,
    zombieSpeedFactor: 1.15,
  }),
});

function emptyRow() {
  return Array.from({ length: COLS }, () => null);
}

function emptyBoard() {
  return Array.from({ length: TOTAL_ROWS }, () => emptyRow());
}

function createEmptyStats() {
  return {
    tetrises: 0,
    tSpins: 0,
    zombiesDefeated: 0,
    powerUpsUsed: 0,
    maxCombo: 0,
  };
}

const LINE_LABELS = Object.freeze({
  1: 'SINGLE',
  2: 'DOUBLE',
  3: 'TRIPLE',
  4: 'TETRIS!',
});

export class GameEngine {
  constructor(options = {}) {
    this.seed = Number(options.seed ?? Date.now()) >>> 0;
    this.initialMode = MODES.includes(options.mode) ? options.mode : 'adventure';
    const initialHighScore = Number(options.highScore);
    this.highScore = Number.isFinite(initialHighScore) && initialHighScore > 0 ? initialHighScore : 0;
    this._listeners = new Map();
    this.onListenerError =
      typeof options.onListenerError === 'function' ? options.onListenerError : null;
    this._resetState(this.initialMode);
    if (options.autoStart) {
      this.status = 'playing';
    } else {
      this.status = 'idle';
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  _resetState(mode) {
    const resolvedMode = MODES.includes(mode) ? mode : this.initialMode || 'adventure';
    this.mode = resolvedMode;
    this.rules = MODE_RULES[resolvedMode] || MODE_RULES.adventure;

    this.board = emptyBoard();
    this.bag = createBagRandomizer(this.seed);
    this.rng = createRng((this.seed ^ 0x9e3779b9) >>> 0);

    this.nextQueue = [];
    this.active = this._createPiece(this.bag.next());
    this._refillQueue();

    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.combo = 0;
    this.backToBack = false;
    this._hadClearLastLock = false;

    this.holdPiece = null;
    this.holdLocked = false;

    this.sun = SUN.start;
    this.lawnmowers = LAWNMOWERS_START;

    this.wave = 1;
    this.waveProgress = 0;
    this._spawnedInWave = 0;
    this.waveSize = this.rules.waveSize;
    this.zombies = [];
    this._nextZombieId = 1;
    this.freezeTimer = 0;

    this.timeRemainingMs = resolvedMode === 'blitz' ? TIMING.blitzDurationMs : null;
    this.lastActionBanner = '';
    this.gameOverReason = null;
    this.stats = createEmptyStats();

    this.lastAction = null;
    this.lastKickIndex = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.dropAccumulator = 0;
    this.spawnTimer = 0;
    this.spawnThreshold = this.rules.firstSpawnDelayMs;
    this.skySunTimer = 0;
  }

  start(mode) {
    const resolvedMode = MODES.includes(mode) ? mode : this.mode || this.initialMode || 'adventure';
    this._resetState(resolvedMode);
    this.status = 'playing';
    this._emit('start', { mode: this.mode });
    return this;
  }

  pause() {
    if (this.status !== 'playing') return false;
    this.status = 'paused';
    this._emit('pause', {});
    return true;
  }

  resume() {
    if (this.status !== 'paused') return false;
    this.status = 'playing';
    this._emit('resume', {});
    return true;
  }

  togglePause() {
    if (this.status === 'playing') this.pause();
    else if (this.status === 'paused') this.resume();
    return this.status;
  }

  restart() {
    const mode = this.mode;
    this._resetState(mode);
    this.status = 'playing';
    this._emit('restart', { mode: this.mode });
    return this;
  }

  // ---------------------------------------------------------------------------
  // Event bus
  // ---------------------------------------------------------------------------

  on(event, listener) {
    if (typeof listener !== 'function') return () => {};
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this._listeners.delete(event);
    };
  }

  _emit(event, payload = {}) {
    const notify = (name, data) => {
      const set = this._listeners.get(name);
      if (!set || set.size === 0) return;
      for (const listener of [...set]) {
        try {
          listener(data);
        } catch (error) {
          // Listener failures must never break the deterministic simulation,
          // but they must stay diagnosable instead of failing silently.
          if (this.onListenerError) {
            try {
              this.onListenerError(error, { event: name, payload: data });
            } catch (hookError) {
              console.error('[GameEngine] onListenerError callback threw.', hookError);
            }
          }
          console.error(`[GameEngine] Listener for "${name}" threw.`, error);
        }
      }
    };
    notify(event, payload);
    if (event !== '*') {
      notify('*', { type: event, payload });
    }
  }

  // ---------------------------------------------------------------------------
  // Piece helpers
  // ---------------------------------------------------------------------------

  _createPiece(type) {
    return {
      type,
      rotation: 0,
      x: SPAWN_X,
      y: SPAWN_Y,
      plantId: PLANTS[type] ? PLANTS[type].plantId : type,
    };
  }

  _refillQueue() {
    while (this.nextQueue.length < NEXT_QUEUE_LENGTH) {
      this.nextQueue.push(this.bag.next());
    }
  }

  _canPlace(type, rotation, x, y) {
    const cells = getCells(type, rotation);
    for (let i = 0; i < cells.length; i += 1) {
      const bx = x + cells[i][0];
      const by = y + cells[i][1];
      if (bx < 0 || bx >= COLS || by < 0 || by >= TOTAL_ROWS) return false;
      if (this.board[by][bx]) return false;
    }
    return true;
  }

  _isGrounded() {
    if (!this.active) return false;
    return !this._canPlace(this.active.type, this.active.rotation, this.active.x, this.active.y + 1);
  }

  _computeGhostY() {
    if (!this.active) return null;
    const { type, rotation, x } = this.active;
    let gy = this.active.y;
    while (this._canPlace(type, rotation, x, gy + 1)) gy += 1;
    return gy;
  }

  _resetLockDelayOnAction() {
    if (!this._isGrounded()) return;
    if (this.lockResets < TIMING.lockResetLimit) {
      this.lockResets += 1;
      this.lockTimer = 0;
    }
  }

  _spawnPiece(type) {
    this.active = this._createPiece(type);
    this.lastAction = null;
    this.lastKickIndex = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.dropAccumulator = 0;
    if (!this._canPlace(type, 0, SPAWN_X, SPAWN_Y)) {
      this._gameOver('topout');
    }
  }

  _spawnNext() {
    this._refillQueue();
    const nextType = this.nextQueue.shift();
    this._refillQueue();
    this._spawnPiece(nextType);
  }

  // ---------------------------------------------------------------------------
  // Player actions
  // ---------------------------------------------------------------------------

  moveLeft() {
    if (this.status !== 'playing' || !this.active) return false;
    const { type, rotation, x, y } = this.active;
    if (!this._canPlace(type, rotation, x - 1, y)) return false;
    this.active.x = x - 1;
    this.lastAction = 'move';
    this._resetLockDelayOnAction();
    this._emit('move', { direction: -1, x: this.active.x, y });
    return true;
  }

  moveRight() {
    if (this.status !== 'playing' || !this.active) return false;
    const { type, rotation, x, y } = this.active;
    if (!this._canPlace(type, rotation, x + 1, y)) return false;
    this.active.x = x + 1;
    this.lastAction = 'move';
    this._resetLockDelayOnAction();
    this._emit('move', { direction: 1, x: this.active.x, y });
    return true;
  }

  _rotate(direction) {
    if (this.status !== 'playing' || !this.active) return false;
    const { type, rotation, x, y } = this.active;
    const result = tryRotate({
      type,
      rotation,
      x,
      y,
      direction,
      isValid: (nx, ny, nextRotation) => this._canPlace(type, nextRotation, nx, ny),
    });
    if (!result) return false;
    this.active.rotation = result.rotation;
    this.active.x = result.x;
    this.active.y = result.y;
    this.lastAction = 'rotate';
    this.lastKickIndex = result.kickIndex;
    this._resetLockDelayOnAction();
    this._emit('rotate', {
      direction,
      rotation: result.rotation,
      x: result.x,
      y: result.y,
      kickIndex: result.kickIndex,
      kicked: result.kickIndex > 0,
    });
    return true;
  }

  rotateCW() {
    return this._rotate(1);
  }

  rotateCCW() {
    return this._rotate(-1);
  }

  softDrop() {
    if (this.status !== 'playing' || !this.active) return false;
    const { type, rotation, x, y } = this.active;
    if (!this._canPlace(type, rotation, x, y + 1)) return false;
    this.active.y = y + 1;
    this.dropAccumulator = 0;
    this.lockTimer = 0;
    this._addScore(SCORING.softDropPerRow);
    this._emit('softDrop', { distance: 1, points: SCORING.softDropPerRow });
    return true;
  }

  hardDrop() {
    if (this.status !== 'playing' || !this.active) return false;
    const startY = this.active.y;
    const ghostY = this._computeGhostY();
    const distance = ghostY - startY;
    if (distance > 0) {
      this.active.y = ghostY;
      this._addScore(distance * SCORING.hardDropPerRow);
    }
    this._emit('hardDrop', {
      distance,
      points: distance * SCORING.hardDropPerRow,
      y: ghostY,
      type: this.active.type,
    });
    this._lockActive({ hardDrop: true });
    return true;
  }

  hold() {
    if (this.status !== 'playing' || !this.active || this.holdLocked) return false;
    const currentType = this.active.type;
    if (this.holdPiece === null || this.holdPiece === undefined) {
      this.holdPiece = currentType;
      this._spawnNext();
    } else {
      const swappedType = this.holdPiece;
      this.holdPiece = currentType;
      this._spawnPiece(swappedType);
    }
    this.holdLocked = true;
    this._emit('hold', {
      hold: this.holdPiece,
      active: this.active ? this.active.type : null,
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Scoring & Sun
  // ---------------------------------------------------------------------------

  _updateHighScore() {
    if (this.score > this.highScore) this.highScore = this.score;
  }

  _addScore(amount) {
    if (!Number.isFinite(amount) || amount === 0) return;
    this.score += amount;
    this._updateHighScore();
  }

  addSun(amount, source = 'manual') {
    const delta = Number(amount);
    if (!Number.isFinite(delta) || delta === 0) return this.sun;
    const previous = this.sun;
    this.sun = Math.max(0, Math.min(SUN.max, this.sun + delta));
    const applied = this.sun - previous;
    this._emit('sunChanged', { sun: this.sun, delta: applied, source });
    this._emit('sunCollected', { amount: applied, sun: this.sun, source });
    return this.sun;
  }

  _spendSun(cost, source = 'powerUp') {
    if (this.sun < cost) return false;
    this.sun -= cost;
    this._emit('sunChanged', { sun: this.sun, delta: -cost, source });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Power-ups
  // ---------------------------------------------------------------------------

  usePowerUp(id) {
    if (this.status !== 'playing') return false;
    if (typeof id !== 'string' || !Object.hasOwn(POWER_UPS, id)) return false;
    const def = POWER_UPS[id];
    if (!def || typeof def !== 'object') return false;
    if (this.sun < def.cost) {
      this._emit('powerUpDenied', { id, cost: def.cost, sun: this.sun });
      return false;
    }
    if (!this._spendSun(def.cost, 'powerUp')) return false;
    this.stats.powerUpsUsed += 1;

    const payload = { id, name: def.name, cost: def.cost };

    if (id === 'cherryBomb') {
      const clearedRows = [];
      for (let y = TOTAL_ROWS - 1; y >= 0 && clearedRows.length < def.rowsCleared; y -= 1) {
        if (this.board[y].some((cell) => cell)) clearedRows.push(y);
      }
      for (const y of clearedRows) {
        this.board[y] = emptyRow();
      }
      const points = clearedRows.length > 0 ? SCORING.cherryBombPoints * this.level : 0;
      this._addScore(points);
      const targetIds = this._damageAllZombies(def.damage, 'cherryBomb');
      this.lastActionBanner = 'CHERRY BOMB!';
      payload.rowsCleared = clearedRows;
      payload.points = points;
      payload.damage = def.damage;
      payload.targetIds = targetIds;
      this._emit('explosion', {
        source: 'cherryBomb',
        rows: clearedRows,
        damage: def.damage,
      });
    } else if (id === 'iceShroom') {
      this.freezeTimer = Math.max(this.freezeTimer, def.freezeMs);
      const targetIds = [];
      for (const zombie of this.zombies) {
        chillZombie(zombie, TIMING.tSpinChillMs);
        targetIds.push(zombie.id);
      }
      this.lastActionBanner = 'ICE-SHROOM FREEZE!';
      payload.freezeMs = def.freezeMs;
      payload.targetIds = targetIds;
      this._emit('freeze', { duration: def.freezeMs, targetIds: [...targetIds] });
    } else if (id === 'jalapeno') {
      let targetRow = -1;
      for (let y = TOTAL_ROWS - 1; y >= 0; y -= 1) {
        if (this.board[y].some((cell) => cell)) {
          targetRow = y;
          break;
        }
      }
      let points = 0;
      if (targetRow >= 0) {
        for (let y = targetRow; y > 0; y -= 1) {
          this.board[y] = this.board[y - 1];
        }
        this.board[0] = emptyRow();
        points = SCORING.jalapenoPoints * this.level;
        this._addScore(points);
      }
      const closest = this._closestZombie();
      const lane = closest ? closest.lane ?? 0 : null;
      const targetIds = [];
      if (lane !== null) {
        for (const zombie of [...this.zombies]) {
          if ((zombie.lane ?? 0) === lane) {
            targetIds.push(zombie.id);
            this._damageZombie(zombie, def.damage, 'jalapeno');
          }
        }
      }
      this.lastActionBanner = 'JALAPENO!';
      payload.rowCleared = targetRow;
      payload.points = points;
      payload.lane = lane;
      payload.damage = def.damage;
      payload.targetIds = targetIds;
      this._emit('jalapenoBlast', {
        row: targetRow,
        lane,
        damage: def.damage,
        points,
        targetIds: [...targetIds],
      });
    }

    this._emit('powerUpUsed', payload);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Zombies & lawnmowers
  // ---------------------------------------------------------------------------

  _closestZombie() {
    let closest = null;
    for (const zombie of this.zombies) {
      if (!closest || zombie.x < closest.x) closest = zombie;
    }
    return closest;
  }

  spawnZombie(overrides = {}) {
    const type = overrides.type || 'basic';
    const archetype = getZombieArchetype(type);
    const lane =
      Number.isFinite(overrides.lane)
        ? Math.max(0, Math.min(LANES - 1, Math.trunc(overrides.lane)))
        : Math.floor(this.rng() * LANES);
    const id = overrides.id ?? this._nextZombieId++;
    const zombie = createZombie({
      ...overrides,
      id,
      type: archetype.type,
      lane,
      x: Number.isFinite(overrides.x) ? overrides.x : ZOMBIE_SPAWN_X,
    });
    this.zombies.push(zombie);
    this._emit('zombieSpawned', { zombie: snapshotZombie(zombie, this.zombies.length - 1) });
    return zombie;
  }

  _damageZombie(zombie, amount, cause = 'volley') {
    const archetype = getZombieArchetype(zombie.type);
    if (!Number.isFinite(zombie.hp)) zombie.hp = archetype.hp;
    if (!Number.isFinite(zombie.maxHp)) zombie.maxHp = Math.max(archetype.hp, zombie.hp);
    const died = applyDamage(zombie, amount);
    if (died) {
      this._defeatZombie(zombie, cause);
    } else {
      this._emit('zombieHit', {
        id: zombie.id,
        type: zombie.type,
        lane: zombie.lane ?? 0,
        x: zombie.x,
        hp: zombie.hp,
        maxHp: zombie.maxHp,
        damage: amount,
        cause,
      });
    }
    return died;
  }

  _damageAllZombies(amount, cause = 'powerUp') {
    const targetIds = [];
    for (const zombie of [...this.zombies]) {
      targetIds.push(zombie.id);
      this._damageZombie(zombie, amount, cause);
    }
    return targetIds;
  }

  _defeatZombie(zombie, cause = 'volley') {
    const index = this.zombies.indexOf(zombie);
    if (index === -1) return false;
    this.zombies.splice(index, 1);
    const archetype = getZombieArchetype(zombie.type);
    const points = Number.isFinite(zombie.score) ? zombie.score : archetype.score;
    this._addScore(points);
    this.stats.zombiesDefeated += 1;
    this._emit('zombieDefeated', {
      id: zombie.id,
      type: zombie.type,
      lane: zombie.lane ?? 0,
      x: zombie.x,
      points,
      cause,
      remaining: this.zombies.length,
    });
    return true;
  }

  _applyLineVolley(lines, tspin, clearedCells = []) {
    if (lines > 0) {
      const key = lines >= 4 ? 'tetris' : lines === 3 ? 'triple' : lines === 2 ? 'double' : 'single';
      const spec = VOLLEY[key];
      const sorted = [...this.zombies].sort((a, b) => a.x - b.x);
      const maxTargets = spec.targets === Infinity ? sorted.length : spec.targets;
      const targets = sorted.slice(0, maxTargets);
      const targetIds = [];
      const targetLanes = [];
      for (const zombie of targets) {
        targetIds.push(zombie.id);
        targetLanes.push(zombie.lane ?? 0);
        this._damageZombie(zombie, spec.damage, 'volley');
        if (this.zombies.includes(zombie)) {
          applyKnockback(zombie, spec.knockback);
        }
      }

      // Snow Pea (J) blocks chill the leading surviving zombie.
      if (clearedCells.some((cell) => cell.type === 'J')) {
        const lead = this._closestZombie();
        if (lead) chillZombie(lead, 4000);
      }

      this._emit('peaVolley', {
        lines,
        lineCount: lines,
        damage: spec.damage,
        knockback: spec.knockback,
        targetIds,
        targetLanes,
        mega: lines >= 4,
        tspin,
        clearedTypes: clearedCells.map((cell) => cell.type),
      });
    }

    if (tspin && tspin !== 'none') {
      const targetIds = [];
      for (const zombie of [...this.zombies]) {
        targetIds.push(zombie.id);
        chillZombie(zombie, TIMING.tSpinChillMs);
        this._damageZombie(zombie, VOLLEY.tSpinFrostDamage, 'frost');
      }
      this._emit('frostVolley', {
        damage: VOLLEY.tSpinFrostDamage,
        chillMs: TIMING.tSpinChillMs,
        targetIds,
        tspin,
      });
    }
  }

  _updateZombies(dtMs) {
    for (const zombie of this.zombies) {
      advanceZombie(zombie, dtMs, { mode: this.mode });
    }

    if (this.mode === 'zen') {
      // Zen Garden: zombies are gentle and non-lethal; they simply wander off.
      for (let i = this.zombies.length - 1; i >= 0; i -= 1) {
        if (this.zombies[i].x <= 0.02) {
          const [escaped] = this.zombies.splice(i, 1);
          this._emit('zombieEscaped', { id: escaped.id, type: escaped.type });
        }
      }
      return;
    }

    const breaching = this.zombies.filter((zombie) => isBreaching(zombie));
    if (breaching.length === 0) return;

    if (this.lawnmowers > 0) {
      this.lawnmowers -= 1;
      const sweep = this.zombies.filter((zombie) => isInLawnmowerSweep(zombie));
      for (const zombie of sweep) {
        this._defeatZombie(zombie, 'lawnmower');
      }
      for (const zombie of this.zombies) {
        applyKnockback(zombie, VOLLEY.lawnmowerRemainingKnockback);
      }
      this.lastActionBanner =
        this.lawnmowers === 0 ? 'LAST LAWNMOWER USED!' : 'LAWNMOWER SAVE!';
      this._emit('lawnmowerTriggered', {
        lawnmowers: this.lawnmowers,
        remaining: this.lawnmowers,
        swept: sweep.length,
        sweptIds: sweep.map((zombie) => zombie.id),
      });
      return;
    }

    this._gameOver('zombies');
  }

  _spawnWaveTick(dtMs) {
    const maxZombies = this.rules.maxZombies;
    this.spawnTimer += dtMs;
    let guard = 0;
    while (
      this.spawnTimer >= this.spawnThreshold &&
      this.zombies.length < maxZombies &&
      guard < 8
    ) {
      this.spawnTimer -= this.spawnThreshold;
      this.spawnThreshold = this.rules.spawnIntervalMs;
      const type = chooseZombieType(this.rng, this.wave, this._spawnedInWave, this.waveSize);
      const lane = Math.floor(this.rng() * LANES);
      const zombie = this.spawnZombie({ type, lane, x: ZOMBIE_SPAWN_X });
      this._spawnedInWave += 1;
      this.waveProgress = Math.min(1, this._spawnedInWave / this.waveSize);
      if (type === 'flag') {
        this._emit('waveStart', { wave: this.wave, zombieId: zombie.id });
      }
      if (this._spawnedInWave >= this.waveSize) {
        this.wave += 1;
        this._spawnedInWave = 0;
        this.waveProgress = 0;
      }
      guard += 1;
    }
    if (this.zombies.length >= maxZombies) {
      this.spawnTimer = Math.min(this.spawnTimer, this.spawnThreshold);
    }
  }

  // ---------------------------------------------------------------------------
  // Locking, line clears & scoring
  // ---------------------------------------------------------------------------

  _lockActive({ hardDrop = false } = {}) {
    if (!this.active) return;
    const { type, rotation, x, y } = this.active;
    const plantId = PLANTS[type] ? PLANTS[type].plantId : type;

    const tspin = classifyTSpin({
      board: this.board,
      x,
      y,
      rotation,
      lastAction: this.lastAction,
      kickIndex: this.lastKickIndex,
      type,
    });

    for (const [cx, cy] of getCells(type, rotation)) {
      const bx = x + cx;
      const by = y + cy;
      if (by >= 0 && by < TOTAL_ROWS && bx >= 0 && bx < COLS) {
        this.board[by][bx] = { type, plantId };
      }
    }
    this.active = null;

    const clearedRows = [];
    const clearedCells = [];
    for (let row = 0; row < TOTAL_ROWS; row += 1) {
      if (this.board[row].every((cell) => cell)) {
        clearedRows.push(row);
        for (let col = 0; col < COLS; col += 1) {
          const cell = this.board[row][col];
          clearedCells.push({ x: col, y: row, type: cell.type, plantId: cell.plantId });
        }
      }
    }
    if (clearedRows.length > 0) {
      const clearedSet = new Set(clearedRows);
      const remainingRows = this.board.filter((_, row) => !clearedSet.has(row));
      const freshRows = clearedRows.map(() => emptyRow());
      this.board = [...freshRows, ...remainingRows];
    }

    const lines = clearedRows.length;
    this._emit('pieceLock', {
      type,
      x,
      y,
      lines,
      tspin,
      hardDrop: Boolean(hardDrop),
    });
    let points = 0;
    let basePoints = 0;
    let comboBonus = 0;
    let perfectClearBonus = 0;
    let b2bApplied = false;
    let perfectClear = false;
    let sunAwarded = 0;
    const levelAtClear = this.level;

    if (lines > 0) {
      if (this._hadClearLastLock) {
        this.combo += 1;
      } else {
        this.combo = 0;
      }
      this._hadClearLastLock = true;
      if (this.combo > this.stats.maxCombo) this.stats.maxCombo = this.combo;
      if (this.combo >= 1) {
        comboBonus = SCORING.comboUnit * this.combo * levelAtClear;
      }

      if (tspin === 'full') {
        basePoints =
          lines === 1
            ? SCORING.tSpinSingle
            : lines === 2
              ? SCORING.tSpinDouble
              : lines === 3
                ? SCORING.tSpinTriple
                : 0;
      } else if (tspin === 'mini') {
        basePoints = lines === 1 ? SCORING.tSpinMiniSingle : lines === 2 ? 400 : lines === 3 ? 800 : 0;
      } else {
        basePoints = SCORING.lineClear[lines] || 0;
      }

      const difficult = lines === 4 || ((tspin === 'full' || tspin === 'mini') && lines > 0);
      b2bApplied = difficult && this.backToBack;
      const multiplier = b2bApplied ? SCORING.backToBackMultiplier : 1;
      const clearPoints = Math.round(basePoints * levelAtClear * multiplier);

      perfectClear = this.board.every((row) => row.every((cell) => !cell));
      if (perfectClear) {
        perfectClearBonus = SCORING.perfectClear * levelAtClear;
      }

      points = clearPoints + comboBonus + perfectClearBonus;
      this._addScore(points);

      this.lines += lines;
      this.level = Math.floor(this.lines / SCORING.linesPerLevel) + 1;

      if (lines >= 4) this.stats.tetrises += 1;
      if (tspin !== 'none') this.stats.tSpins += 1;

      this.backToBack = difficult;

      const baseSun = SUN.lineClear[lines] || 0;
      const sunflowerCount = clearedCells.filter((cell) => cell.type === 'T').length;
      const sunflowerBonus = Math.min(
        SUN.sunflowerBonusMax,
        sunflowerCount * SUN.sunflowerBonus,
      );
      sunAwarded = baseSun + sunflowerBonus;
      if (sunAwarded > 0) this.addSun(sunAwarded, 'lineClear');

      if (perfectClear) {
        this.lastActionBanner = 'PERFECT CLEAR!';
      } else if (tspin === 'full' || tspin === 'mini') {
        const label = LINE_LABELS[lines] || 'CLEAR';
        this.lastActionBanner = `T-SPIN ${label}${b2bApplied ? ' B2B' : ''}`;
      } else if (lines === 4) {
        this.lastActionBanner = `TETRIS!${b2bApplied ? ' B2B' : ''}`;
      } else {
        this.lastActionBanner = `LINE CLEAR ${LINE_LABELS[lines] || lines}${b2bApplied ? ' B2B' : ''}`;
      }

      this._emit('lineClear', {
        lines,
        lineCount: lines,
        rows: [...clearedRows],
        clearedCells: clearedCells.map((cell) => ({ ...cell })),
        tspin,
        backToBack: b2bApplied,
        b2b: b2bApplied,
        combo: this.combo,
        comboBonus,
        perfectClear,
        basePoints,
        points,
        sunAwarded,
        level: this.level,
      });

      if (tspin !== 'none') {
        this._emit('tSpin', {
          kind: tspin,
          lines,
          points,
          rotation,
          x,
          y,
        });
      }
      if (perfectClear) {
        this._emit('perfectClear', { points: perfectClearBonus, level: levelAtClear });
      }

      this._applyLineVolley(lines, tspin, clearedCells);
      this._emit('scoreChanged', { score: this.score, delta: points });
    } else {
      this.combo = 0;
      this._hadClearLastLock = false;
      if (tspin !== 'none') {
        this.stats.tSpins += 1;
        this.lastActionBanner = 'T-SPIN SPIN';
        this._emit('tSpin', { kind: tspin, lines: 0, points: 0, rotation, x, y });
        this._applyLineVolley(0, tspin, clearedCells);
      }
    }

    this.lastAction = null;
    this.lastKickIndex = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.dropAccumulator = 0;
    this.holdLocked = false;

    if (this.status === 'playing') {
      this._spawnNext();
    }
  }

  // ---------------------------------------------------------------------------
  // Simulation tick
  // ---------------------------------------------------------------------------

  tick(dtMs) {
    if (this.status !== 'playing') return;
    const delta = Number(dtMs);
    if (!Number.isFinite(delta) || delta <= 0) return;

    if (this.mode === 'blitz' && this.timeRemainingMs !== null) {
      this.timeRemainingMs = Math.max(0, this.timeRemainingMs - delta);
      if (this.timeRemainingMs <= 0) {
        this._gameOver('time');
        return;
      }
    }

    let remaining = delta;

    if (this.freezeTimer > 0) {
      const frozen = Math.min(remaining, this.freezeTimer);
      this.freezeTimer -= frozen;
      remaining -= frozen;
      if (this.freezeTimer <= 0) {
        this.freezeTimer = 0;
        this._emit('freezeEnd', {});
      }
      if (remaining <= 0) return;
    }

    // Passive sky-sun drops while actively playing.
    this.skySunTimer += remaining;
    while (this.skySunTimer >= TIMING.skySunIntervalMs) {
      this.skySunTimer -= TIMING.skySunIntervalMs;
      this.addSun(TIMING.skySunAmount, 'sky');
      this._emit('skySun', { amount: TIMING.skySunAmount, sun: this.sun });
    }

    this._spawnWaveTick(remaining);
    this._updateZombies(remaining);
    if (this.status !== 'playing') return;

    this._updateGravity(remaining);
  }

  _updateGravity(dtMs) {
    if (this.status !== 'playing' || !this.active) return;
    const interval = getDropInterval(this.level);
    const { type, rotation, x, y } = this.active;

    if (!this._canPlace(type, rotation, x, y + 1)) {
      this.dropAccumulator = 0;
      this.lockTimer += dtMs;
      if (this.lockTimer >= TIMING.lockDelayMs) {
        this._lockActive();
      }
      return;
    }

    this.lockTimer = 0;
    this.dropAccumulator += dtMs;
    let guard = 0;
    while (this.dropAccumulator >= interval && guard < 64) {
      if (!this._canPlace(type, rotation, this.active.x, this.active.y + 1)) {
        this.dropAccumulator = 0;
        break;
      }
      this.active.y += 1;
      this.dropAccumulator -= interval;
      guard += 1;
    }
    if (!this._canPlace(type, rotation, this.active.x, this.active.y + 1)) {
      this.lockTimer = 0;
    }
  }

  _gameOver(reason) {
    if (this.status === 'gameover') return;
    this.status = 'gameover';
    this.gameOverReason = reason;
    this._updateHighScore();
    this._emit('gameOver', {
      reason,
      score: this.score,
      highScore: this.highScore,
      lines: this.lines,
      level: this.level,
      stats: { ...this.stats },
    });
  }

  // ---------------------------------------------------------------------------
  // Snapshots
  // ---------------------------------------------------------------------------

  getSnapshot() {
    return {
      status: this.status,
      mode: this.mode,
      board: this.board.map((row) =>
        row.map((cell) => (cell ? { type: cell.type, plantId: cell.plantId } : null)),
      ),
      active: this.active
        ? {
            type: this.active.type,
            rotation: this.active.rotation,
            x: this.active.x,
            y: this.active.y,
            plantId: this.active.plantId,
          }
        : null,
      ghostY: this.active ? this._computeGhostY() : null,
      hold: this.holdPiece,
      holdLocked: this.holdLocked,
      nextQueue: [...this.nextQueue],
      score: this.score,
      highScore: this.highScore,
      level: this.level,
      lines: this.lines,
      combo: this.combo,
      backToBack: Boolean(this.backToBack),
      sun: this.sun,
      wave: this.wave,
      waveProgress: this.waveProgress,
      zombies: this.zombies.map((zombie, index) => snapshotZombie(zombie, index)),
      lawnmowers: this.lawnmowers,
      freezeTimer: this.freezeTimer,
      timeRemainingMs: this.mode === 'blitz' ? this.timeRemainingMs : null,
      lastActionBanner: this.lastActionBanner,
      gameOverReason: this.gameOverReason,
      stats: { ...this.stats },
    };
  }
}

export { PIECE_TYPES, POWER_UPS };
