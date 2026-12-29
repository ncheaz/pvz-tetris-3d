// PvZ zombie archetypes, 5-lane wave helpers, marching and combat utilities.
// Pure JavaScript: no DOM, no Three.js, no scene/ui imports.

import {
  LANES,
  VOLLEY,
  ZOMBIE_ARCHETYPES,
  ZOMBIE_BREACH_X,
  ZOMBIE_SPAWN_X,
} from './constants.js';

export { ZOMBIE_ARCHETYPES };

export const ZOMBIE_MAX_X = 1.25;

export function getZombieArchetype(type) {
  return ZOMBIE_ARCHETYPES[type] || ZOMBIE_ARCHETYPES.basic;
}

/** Create a plain serializable zombie instance positioned on a lawn lane. */
export function createZombie({
  id = null,
  type = 'basic',
  lane = 0,
  x = ZOMBIE_SPAWN_X,
  hp,
  maxHp,
  speed,
  score,
} = {}) {
  const archetype = getZombieArchetype(type);
  const resolvedHp = Number.isFinite(hp) ? hp : archetype.hp;
  return {
    id,
    type: archetype.type,
    name: archetype.name,
    lane: Math.max(0, Math.min(LANES - 1, Math.trunc(lane) || 0)),
    x: Number.isFinite(x) ? x : ZOMBIE_SPAWN_X,
    hp: resolvedHp,
    maxHp: Number.isFinite(maxHp) ? maxHp : Math.max(resolvedHp, archetype.hp),
    speed: Number.isFinite(speed) ? speed : archetype.speed,
    score: Number.isFinite(score) ? score : archetype.score,
    chillTimer: 0,
  };
}

/**
 * Deterministically choose a zombie archetype for the current wave.
 * Wave 1 is gentle (basic only); later waves introduce coneheads,
 * bucketheads, and Flag zombies that announce even-numbered waves.
 */
export function chooseZombieType(rng, wave = 1, indexInWave = 0) {
  if (wave <= 1) return 'basic';
  if (indexInWave === 0 && wave % 2 === 0) return 'flag';
  const roll = rng();
  const bucketChance = Math.min(0.28, 0.06 + wave * 0.02);
  const coneChance = Math.min(0.42, 0.2 + wave * 0.025);
  if (roll < bucketChance) return 'buckethead';
  if (roll < bucketChance + coneChance) return 'conehead';
  return 'basic';
}

/** Advance a single zombie for dtMs according to mode/chill speed modifiers. */
export function advanceZombie(zombie, dtMs, { mode = 'adventure' } = {}) {
  if (!zombie || dtMs <= 0) return zombie;
  const chillTimer = Number(zombie.chillTimer) || 0;
  if (chillTimer > 0) {
    zombie.chillTimer = Math.max(0, chillTimer - dtMs);
  }
  const speed = Number.isFinite(zombie.speed) ? zombie.speed : getZombieArchetype(zombie.type).speed;
  const chillFactor = zombie.chillTimer > 0 ? 0.5 : 1;
  const modeFactor = mode === 'zen' ? 0.35 : mode === 'blitz' ? 1.15 : 1;
  zombie.x -= speed * chillFactor * modeFactor * (dtMs / 1000);
  return zombie;
}

/** Apply damage; returns true when the zombie has been defeated. */
export function applyDamage(zombie, amount) {
  if (!zombie) return false;
  const current = Number.isFinite(zombie.hp) ? zombie.hp : getZombieArchetype(zombie.type).hp;
  zombie.hp = current - Math.max(0, amount);
  return zombie.hp <= 0;
}

export function applyKnockback(zombie, amount, maxX = ZOMBIE_MAX_X) {
  if (!zombie) return zombie;
  zombie.x = Math.min(maxX, zombie.x + Math.max(0, amount));
  return zombie;
}

export function chillZombie(zombie, durationMs = 5000) {
  if (!zombie) return zombie;
  zombie.chillTimer = Math.max(Number(zombie.chillTimer) || 0, durationMs);
  return zombie;
}

export function isBreaching(zombie) {
  return Boolean(zombie) && zombie.x <= ZOMBIE_BREACH_X;
}

export function isInLawnmowerSweep(zombie) {
  return Boolean(zombie) && zombie.x < VOLLEY.lawnmowerSweepX;
}

export function snapshotZombie(zombie, index = 0) {
  const archetype = getZombieArchetype(zombie.type);
  const hp = Number.isFinite(zombie.hp) ? zombie.hp : archetype.hp;
  const chillTimer = Number(zombie.chillTimer) || 0;
  return {
    id: zombie.id ?? `zombie-${index}`,
    type: archetype.type,
    name: archetype.name,
    lane: zombie.lane ?? 0,
    x: zombie.x ?? ZOMBIE_SPAWN_X,
    hp,
    maxHp: Number.isFinite(zombie.maxHp) ? zombie.maxHp : Math.max(hp, archetype.hp),
    speed: Number.isFinite(zombie.speed) ? zombie.speed : archetype.speed,
    score: Number.isFinite(zombie.score) ? zombie.score : archetype.score,
    chillTimer,
    chilled: chillTimer > 0,
  };
}
