// Unified local asset registry, loader, and procedural bump-map helper for
// Lawnfall's PvZ x Tetris backyard. All assets live under /assets/ so there
// are zero external URLs or CORS surprises. Every function degrades cleanly
// when running headless (Node/Vitest/jsdom) without throwing or logging.

import * as THREE from 'three';
import { PLANTS, PIECE_TYPES } from '../engine/constants.js';

/** Frozen manifest of local static assets served from /assets/. */
export const ASSET_MANIFEST = Object.freeze({
  env: Object.freeze({
    suburbanHorizon: '/assets/env/suburban-horizon.jpg',
  }),
  textures: Object.freeze({
    lawnTurf: '/assets/textures/lawn-turf.jpg',
    pottingSoil: '/assets/textures/potting-soil.jpg',
    weatheredCedar: '/assets/textures/weathered-cedar.jpg',
    gardenStone: '/assets/textures/garden-stone.jpg',
  }),
  plants: Object.freeze({
    peashooter: '/assets/plants/peashooter.jpg',
    wallnut: '/assets/plants/wallnut.jpg',
    sunflower: '/assets/plants/sunflower.jpg',
    chomper: '/assets/plants/chomper.jpg',
    cherrybomb: '/assets/plants/cherrybomb.jpg',
    snowpea: '/assets/plants/snowpea.jpg',
    torchwood: '/assets/plants/torchwood.jpg',
  }),
  powerUps: Object.freeze({
    cherryBomb: '/assets/plants/cherrybomb.jpg',
    iceShroom: '/assets/plants/ice-shroom.jpg',
    jalapeno: '/assets/plants/jalapeno.jpg',
  }),
  sprites: Object.freeze({
    zombieEmblem: '/assets/sprites/zombie-emblem.jpg',
  }),
});

/** Repeat factors for tileable PBR surface textures. */
export const TILEABLE_TEXTURE_CONFIG = Object.freeze({
  lawnTurf: Object.freeze({ repeatX: 8, repeatY: 6 }),
  pottingSoil: Object.freeze({ repeatX: 2, repeatY: 4 }),
  weatheredCedar: Object.freeze({ repeatX: 2, repeatY: 2 }),
  gardenStone: Object.freeze({ repeatX: 5, repeatY: 5 }),
});

const POWER_UP_ASSET_ALIASES = Object.freeze({
  cherryBomb: 'cherryBomb',
  cherrybomb: 'cherryBomb',
  iceShroom: 'iceShroom',
  iceShroomPowerUp: 'iceShroom',
  'ice-shroom': 'iceShroom',
  jalapeno: 'jalapeno',
});

/** Resolve a piece type ('I'..'L'), plantId, or power-up id to its local URL. */
export function getPlantAssetUrl(typeOrId) {
  if (typeof typeOrId !== 'string' || !typeOrId) return null;
  const normalized = typeOrId.trim();
  if (!normalized) return null;

  // Piece types map through the engine PLANTS table to a plantId.
  const upper = normalized.toUpperCase();
  if (Object.hasOwn(PLANTS, upper)) {
    const plantId = PLANTS[upper].plantId;
    return ASSET_MANIFEST.plants[plantId] || null;
  }

  const lower = normalized.toLowerCase();
  if (Object.hasOwn(ASSET_MANIFEST.plants, lower)) {
    return ASSET_MANIFEST.plants[lower];
  }
  if (Object.hasOwn(ASSET_MANIFEST.powerUps, normalized)) {
    return ASSET_MANIFEST.powerUps[normalized];
  }
  if (Object.hasOwn(POWER_UP_ASSET_ALIASES, normalized)) {
    return ASSET_MANIFEST.powerUps[POWER_UP_ASSET_ALIASES[normalized]] || null;
  }
  if (Object.hasOwn(POWER_UP_ASSET_ALIASES, lower)) {
    return ASSET_MANIFEST.powerUps[POWER_UP_ASSET_ALIASES[lower]] || null;
  }
  return null;
}

/** Resolve the local zombie portrait/emblem used in the Almanac and HUD. */
export function getZombieAssetUrl() {
  return ASSET_MANIFEST.sprites.zombieEmblem;
}

/** Resolve a power-up id ('cherryBomb', 'iceShroom', 'jalapeno') to its local URL. */
export function getPowerUpAssetUrl(id) {
  if (typeof id !== 'string' || !id) return null;
  if (Object.hasOwn(ASSET_MANIFEST.powerUps, id)) return ASSET_MANIFEST.powerUps[id];
  const alias = POWER_UP_ASSET_ALIASES[id] || POWER_UP_ASSET_ALIASES[id.toLowerCase()];
  return alias ? ASSET_MANIFEST.powerUps[alias] || null : null;
}

/** Flat list of every manifest entry keyed for texture loading. */
export function getManifestEntries() {
  const entries = [];
  const pushGroup = (group, entriesObj) => {
    for (const [key, url] of Object.entries(entriesObj)) {
      entries.push({ group, key, url });
    }
  };
  pushGroup('env', ASSET_MANIFEST.env);
  pushGroup('textures', ASSET_MANIFEST.textures);
  pushGroup('plants', ASSET_MANIFEST.plants);
  pushGroup('powerUps', ASSET_MANIFEST.powerUps);
  pushGroup('sprites', ASSET_MANIFEST.sprites);
  return entries;
}

/** Count unique local asset files in the manifest. */
export function countManifestAssets() {
  return new Set(getManifestEntries().map((entry) => entry.url)).size;
}

function isJsdomEnvironment() {
  try {
    if (typeof navigator === 'undefined') return false;
    const ua = String(navigator.userAgent || '');
    return /jsdom/i.test(ua);
  } catch {
    return false;
  }
}

function canUseDomCanvas() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  if (isJsdomEnvironment()) return false;
  return true;
}

function canUseTextureLoader() {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return false;
  if (isJsdomEnvironment()) return false;
  return true;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const BUMP_SIZE = 256;

function paintBumpPattern(ctx, kind, size) {
  const random = seededRandom(0xb0a7d1e);
  const put = (shade, alpha = 1) => {
    const v = Math.max(0, Math.min(255, Math.round(shade)));
    const color = `rgba(${v}, ${v}, ${v}, ${alpha})`;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
  };

  if (kind === 'weatheredCedar') {
    put(132);
    ctx.fillRect(0, 0, size, size);
    const planks = 4;
    const plankH = size / planks;
    for (let i = 0; i < planks; i += 1) {
      const y = i * plankH;
      put(i % 2 === 0 ? 154 : 118);
      ctx.fillRect(0, y, size, plankH);
      // Deep plank seam
      put(48);
      ctx.fillRect(0, y, size, Math.max(2, size * 0.012));
      // Fine wavy grain ridges
      for (let g = 0; g < 9; g += 1) {
        const gy = y + plankH * (0.1 + g * 0.1);
        put(g % 2 === 0 ? 188 : 88, 0.35);
        ctx.lineWidth = Math.max(1, size * 0.004);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(
          size * 0.3,
          gy + (random() - 0.5) * 12,
          size * 0.65,
          gy + (random() - 0.5) * 12,
          size,
          gy,
        );
        ctx.stroke();
      }
    }
    // Knots
    for (let i = 0; i < 3; i += 1) {
      const kx = size * (0.2 + random() * 0.6);
      const ky = plankH * (0.2 + Math.floor(random() * planks) * 1 + random() * 0.6);
      put(70, 0.5);
      ctx.beginPath();
      ctx.ellipse(kx, ky, size * 0.025, size * 0.015, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (kind === 'pottingSoil') {
    put(96);
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 1600; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.004 + random() * 0.014);
      const shade = random() > 0.5 ? 168 + random() * 60 : 30 + random() * 40;
      put(shade, 0.55);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Occasional pebbles and root twigs
    for (let i = 0; i < 40; i += 1) {
      const x = random() * size;
      const y = random() * size;
      put(205, 0.5);
      ctx.beginPath();
      ctx.ellipse(x, y, size * 0.014, size * 0.008, random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (kind === 'gardenStone') {
    put(118);
    ctx.fillRect(0, 0, size, size);
    // Mottled stone faces
    for (let i = 0; i < 900; i += 1) {
      const x = random() * size;
      const y = random() * size;
      put(random() > 0.5 ? 148 + random() * 40 : 82 + random() * 30, 0.35);
      ctx.beginPath();
      ctx.arc(x, y, size * (0.006 + random() * 0.02), 0, Math.PI * 2);
      ctx.fill();
    }
    // Mortar joints: offset flagstone grid
    put(38, 0.9);
    ctx.lineWidth = Math.max(2, size * 0.016);
    const rows = 4;
    const rowH = size / rows;
    for (let r = 0; r < rows; r += 1) {
      const y = r * rowH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const cols = 3;
      const colW = size / cols;
      const offset = r % 2 === 0 ? 0 : colW / 2;
      for (let c = 0; c <= cols; c += 1) {
        const x = (c * colW + offset) % size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowH);
        ctx.stroke();
      }
    }
    return;
  }

  if (kind === 'lawnTurf') {
    put(120);
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2200; i += 1) {
      const x = random() * size;
      const y = random() * size;
      const len = size * (0.012 + random() * 0.03);
      put(random() > 0.5 ? 188 + random() * 50 : 50 + random() * 45, 0.5);
      ctx.lineWidth = Math.max(1, size * 0.004);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (random() - 0.5) * len * 0.6, y - len);
      ctx.stroke();
    }
    return;
  }

  // Default: sculpted ceramic plant tile bevel + embossed center.
  put(128);
  ctx.fillRect(0, 0, size, size);
  // Raised bevel frame
  const inset = size * 0.09;
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, 'rgba(232,232,232,0.85)');
  grad.addColorStop(0.5, 'rgba(150,150,150,0.5)');
  grad.addColorStop(1, 'rgba(48,48,48,0.9)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = size * 0.075;
  ctx.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
  // Recessed inner panel
  put(96, 0.35);
  ctx.fillRect(size * 0.2, size * 0.2, size * 0.6, size * 0.6);
  // Fine ceramic speckle
  for (let i = 0; i < 700; i += 1) {
    const x = random() * size;
    const y = random() * size;
    put(random() > 0.5 ? 196 : 64, 0.3);
    ctx.beginPath();
    ctx.arc(x, y, size * (0.002 + random() * 0.005), 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Build a lightweight procedural grayscale bump CanvasTexture for PBR relief.
 * Returns null when no real DOM canvas is available (Node/jsdom/headless).
 */
export function createProceduralBumpTexture(kind = 'plantTile', options = {}) {
  if (!canUseDomCanvas()) return null;
  const normalizedKind = String(kind || 'plantTile');
  const size = Math.max(32, Math.floor(Number(options.size) || BUMP_SIZE));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    paintBumpPattern(ctx, normalizedKind, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.name = `bump-${normalizedKind}`;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (Number.isFinite(Number(options.repeatX)) || Number.isFinite(Number(options.repeatY))) {
      texture.repeat.set(Number(options.repeatX) || 1, Number(options.repeatY) || 1);
    }
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

function resolveAnisotropy(options, maxAnisotropy) {
  const requested = Number.isFinite(Number(options.anisotropy)) ? Number(options.anisotropy) : 4;
  let cap = Number.isFinite(Number(maxAnisotropy)) ? Number(maxAnisotropy) : 0;
  if (!cap && options.renderer && options.renderer.capabilities) {
    try {
      const getMax = options.renderer.capabilities.getMaxAnisotropy;
      if (typeof getMax === 'function') cap = Number(getMax.call(options.renderer.capabilities)) || 0;
    } catch {
      cap = 0;
    }
  }
  const base = Math.max(1, requested);
  return cap > 0 ? Math.max(1, Math.min(base, cap)) : base;
}

function configureLoadedTexture(texture, key, anisotropy) {
  if (!texture) return texture;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  const tileable = TILEABLE_TEXTURE_CONFIG[key];
  if (tileable) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(tileable.repeatX, tileable.repeatY);
  }
  texture.needsUpdate = true;
  return texture;
}

function buildBumpTextures() {
  const bumps = {};
  for (const key of Object.keys(TILEABLE_TEXTURE_CONFIG)) {
    bumps[key] = createProceduralBumpTexture(key);
  }
  bumps.plantTile = createProceduralBumpTexture('plantTile');
  return bumps;
}

/**
 * Load every local asset in ASSET_MANIFEST through THREE.TextureLoader.
 *
 * Returns a live result object:
 *   { loadedCount, failedCount, totalCount, textures, bumpTextures, ready }
 * In Node/headless environments returns the clean fallback:
 *   { loadedCount: 0, totalCount, textures: {} }
 * without throwing or logging.
 */
export function loadSceneAssets(options = {}) {
  const entries = getManifestEntries();
  const uniqueByUrl = new Map();
  for (const entry of entries) {
    if (!uniqueByUrl.has(entry.url)) uniqueByUrl.set(entry.url, []);
    uniqueByUrl.get(entry.url).push(entry);
  }
  const totalCount = uniqueByUrl.size;

  if (!canUseTextureLoader()) {
    return { loadedCount: 0, totalCount, textures: {} };
  }

  let loader = options.textureLoader;
  if (!loader || typeof loader.load !== 'function') {
    try {
      loader = new THREE.TextureLoader();
    } catch {
      return { loadedCount: 0, totalCount, textures: {} };
    }
  }

  const anisotropy = resolveAnisotropy(options, options.maxAnisotropy);
  const result = {
    loadedCount: 0,
    failedCount: 0,
    totalCount,
    textures: {},
    bumpTextures: buildBumpTextures(),
    ready: null,
  };

  let resolveReady;
  result.ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let completed = 0;
  const finishOne = () => {
    completed += 1;
    if (completed >= uniqueByUrl.size && typeof resolveReady === 'function') {
      resolveReady(result);
    }
  };

  if (uniqueByUrl.size === 0) {
    if (typeof resolveReady === 'function') resolveReady(result);
    return result;
  }

  for (const [url, urlEntries] of uniqueByUrl.entries()) {
    const primary = urlEntries[0];
    try {
      loader.load(
        url,
        (texture) => {
          configureLoadedTexture(texture, primary.key, anisotropy);
          for (const entry of urlEntries) {
            if (texture && typeof texture.clone === 'function' && entry !== primary) {
              // Share the underlying image while allowing per-usage UV repeat tweaks.
              const clone = texture.clone();
              clone.colorSpace = texture.colorSpace;
              clone.anisotropy = anisotropy;
              const tileable = TILEABLE_TEXTURE_CONFIG[entry.key];
              if (tileable) {
                clone.wrapS = THREE.RepeatWrapping;
                clone.wrapT = THREE.RepeatWrapping;
                clone.repeat.set(tileable.repeatX, tileable.repeatY);
              }
              clone.needsUpdate = true;
              result.textures[entry.key] = clone;
            } else {
              result.textures[entry.key] = texture;
            }
          }
          result.loadedCount += 1;
          if (typeof options.onAssetLoaded === 'function') {
            try {
              options.onAssetLoaded({
                key: primary.key,
                url,
                texture: result.textures[primary.key] || texture,
                loadedCount: result.loadedCount,
                failedCount: result.failedCount,
                totalCount: result.totalCount,
              });
            } catch {
              /* listener failures must never break asset loading */
            }
          }
          finishOne();
        },
        undefined,
        (error) => {
          result.failedCount += 1;
          if (typeof options.onAssetError === 'function') {
            try {
              options.onAssetError({ key: primary.key, url, error });
            } catch {
              /* ignore */
            }
          }
          finishOne();
        },
      );
    } catch {
      result.failedCount += 1;
      finishOne();
    }
  }

  return result;
}

/** Dispose all textures held by a loadSceneAssets() result. */
export function disposeSceneAssets(assets) {
  if (!assets || typeof assets !== 'object') return;
  const seen = new Set();
  const disposeMap = (map) => {
    if (!map || typeof map !== 'object') return;
    for (const texture of Object.values(map)) {
      if (!texture || seen.has(texture)) continue;
      seen.add(texture);
      if (typeof texture.dispose === 'function') {
        try {
          texture.dispose();
        } catch {
          /* ignore */
        }
      }
    }
  };
  disposeMap(assets.textures);
  disposeMap(assets.bumpTextures);
}

export { PIECE_TYPES };
