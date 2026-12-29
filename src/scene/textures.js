// Procedural CanvasTexture generators for Lawnfall's PvZ backyard.
// Every generator degrades gracefully when no DOM canvas is available (Node/tests).

import * as THREE from 'three';
import { PLANTS, PIECE_TYPES } from '../engine/constants.js';

export const PLANT_MOTIFS = Object.freeze({
  I: 'peashooter',
  O: 'wallnut',
  T: 'sunflower',
  S: 'chomper',
  Z: 'cherrybomb',
  J: 'snowpea',
  L: 'torchwood',
});

export const TEXTURE_SPECS = Object.freeze({
  plantSize: 256,
  grassTileSize: 512,
  woodPlankSize: 256,
  plantBlockFace: Object.freeze({
    width: 256,
    height: 256,
    borderWidth: 22,
    innerFaceInset: 46,
  }),
});

/** Pure data palette for each of the 7 PvZ plant tetrominoes. */
export const PLANT_PALETTES = Object.freeze(
  PIECE_TYPES.reduce((acc, type) => {
    const plant = PLANTS[type];
    acc[type] = Object.freeze({
      type,
      plantId: plant.plantId,
      name: plant.name,
      color: plant.color,
      accent: plant.accent,
      motif: PLANT_MOTIFS[type],
    });
    return acc;
  }, {}),
);

export function getPlantPalette(type) {
  return PLANT_PALETTES[type] || null;
}

export function isDomCanvasAvailable() {
  return (
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    typeof window !== 'undefined'
  );
}

/** Create a DOM canvas if available; returns null in headless environments. */
export function createCanvas(width, height) {
  if (!isDomCanvasAvailable()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function safeContext(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function shade(hex, amount) {
  const value = Number.parseInt(String(hex).replace('#', ''), 16);
  if (!Number.isFinite(value)) return hex;
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(((value >> 16) & 255) + amount);
  const g = clamp(((value >> 8) & 255) + amount);
  const b = clamp((value & 255) + amount);
  return `rgb(${r}, ${g}, ${b})`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawFace(ctx, cx, cy, r = 16, eyeSpread = 18) {
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.arc(cx - eyeSpread, cy, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + eyeSpread, cy, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx - eyeSpread - 3, cy - 4, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + eyeSpread - 3, cy - 4, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawPeashooter(ctx, size, color, accent) {
  // Leafy stem & iconic pea-shooter head
  ctx.strokeStyle = shade(accent, -10);
  ctx.lineWidth = size * 0.06;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.78);
  ctx.quadraticCurveTo(size * 0.45, size * 0.6, size * 0.5, size * 0.48);
  ctx.stroke();
  ctx.fillStyle = shade(color, 18);
  ctx.beginPath();
  ctx.ellipse(size * 0.36, size * 0.72, size * 0.14, size * 0.35, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.42, size * 0.19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(color, -18);
  roundRect(ctx, size * 0.62, size * 0.35, size * 0.24, size * 0.14, size * 0.07);
  ctx.fill();
  ctx.fillStyle = '#0e3b12';
  ctx.beginPath();
  ctx.arc(size * 0.86, size * 0.42, size * 0.05, 0, Math.PI * 2);
  ctx.fill();
  drawFace(ctx, size * 0.44, size * 0.4, size * 0.085, size * 0.07);
}

function drawWallnut(ctx, size, color, accent) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.52, size * 0.3, size * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = size * 0.035;
  ctx.stroke();
  // Cracked shell groove
  ctx.beginPath();
  ctx.moveTo(size * 0.56, size * 0.2);
  ctx.lineTo(size * 0.5, size * 0.38);
  ctx.lineTo(size * 0.58, size * 0.46);
  ctx.stroke();
  drawFace(ctx, size * 0.5, size * 0.48, size * 0.11, size * 0.1);
  ctx.strokeStyle = '#3b2210';
  ctx.lineWidth = size * 0.03;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.62, size * 0.08, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
}

function drawSunflower(ctx, size, color, accent) {
  ctx.fillStyle = color;
  const cx = size * 0.5;
  const cy = size * 0.46;
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const px = cx + Math.cos(angle) * size * 0.27;
    const py = cy + Math.sin(angle) * size * 0.27;
    ctx.beginPath();
    ctx.ellipse(px, py, size * 0.115, size * 0.065, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.19, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(accent, 32);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.13, 0, Math.PI * 2);
  ctx.fill();
  drawFace(ctx, cx, cy - size * 0.01, size * 0.075, size * 0.065);
  ctx.strokeStyle = '#4a2e05';
  ctx.lineWidth = size * 0.025;
  ctx.beginPath();
  ctx.arc(cx, cy + size * 0.04, size * 0.055, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
}

function drawChomper(ctx, size, color, accent) {
  ctx.fillStyle = accent;
  roundRect(ctx, size * 0.36, size * 0.52, size * 0.28, size * 0.34, size * 0.12);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.42, size * 0.27, size * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  // Open toothy maw
  ctx.fillStyle = '#2a0b3d';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.45, size * 0.17, size * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8f4ff';
  for (let i = 0; i < 5; i += 1) {
    const x = size * 0.36 + i * size * 0.07;
    ctx.beginPath();
    ctx.moveTo(x, size * 0.38);
    ctx.lineTo(x + size * 0.035, size * 0.46);
    ctx.lineTo(x + size * 0.07, size * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, size * 0.53);
    ctx.lineTo(x + size * 0.035, size * 0.45);
    ctx.lineTo(x + size * 0.07, size * 0.53);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.78, size * 0.2, size * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawCherryBomb(ctx, size, color, accent) {
  ctx.strokeStyle = '#2e7d32';
  ctx.lineWidth = size * 0.04;
  ctx.beginPath();
  ctx.moveTo(size * 0.38, size * 0.42);
  ctx.quadraticCurveTo(size * 0.5, size * 0.18, size * 0.64, size * 0.36);
  ctx.stroke();
  ctx.fillStyle = '#2e7d32';
  ctx.beginPath();
  ctx.ellipse(size * 0.56, size * 0.2, size * 0.12, size * 0.06, -0.5, 0, Math.PI * 2);
  ctx.fill();
  const cherry = (cx, cy, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = size * 0.025;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.32, cy - r * 0.32, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  };
  cherry(size * 0.36, size * 0.58, size * 0.19);
  cherry(size * 0.66, size * 0.56, size * 0.18);
  drawFace(ctx, size * 0.36, size * 0.58, size * 0.07, size * 0.065);
  drawFace(ctx, size * 0.66, size * 0.56, size * 0.065, size * 0.06);
}

function drawSnowPea(ctx, size, color, accent) {
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.45, size * 0.33, 0, Math.PI * 2);
  ctx.fill();
  drawPeashooter(ctx, size, color, accent);
  // Frosty snowflake crystal
  ctx.strokeStyle = '#e8f7ff';
  ctx.lineWidth = size * 0.03;
  const fx = size * 0.72;
  const fy = size * 0.24;
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(fx - Math.cos(angle) * size * 0.1, fy - Math.sin(angle) * size * 0.1);
    ctx.lineTo(fx + Math.cos(angle) * size * 0.1, fy + Math.sin(angle) * size * 0.1);
    ctx.stroke();
  }
}

function drawTorchwood(ctx, size, color, accent) {
  // Burning timber log
  ctx.fillStyle = accent;
  roundRect(ctx, size * 0.28, size * 0.32, size * 0.44, size * 0.46, size * 0.1);
  ctx.fill();
  ctx.fillStyle = color;
  roundRect(ctx, size * 0.32, size * 0.36, size * 0.36, size * 0.38, size * 0.08);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = size * 0.025;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(size * 0.37, size * 0.44 + i * size * 0.09);
    ctx.lineTo(size * 0.63, size * 0.44 + i * size * 0.09);
    ctx.stroke();
  }
  // Animated-looking flame crown
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.08);
  ctx.quadraticCurveTo(size * 0.66, size * 0.26, size * 0.56, size * 0.38);
  ctx.quadraticCurveTo(size * 0.5, size * 0.28, size * 0.44, size * 0.38);
  ctx.quadraticCurveTo(size * 0.34, size * 0.26, size * 0.5, size * 0.08);
  ctx.fill();
  ctx.fillStyle = '#fff59d';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.17);
  ctx.quadraticCurveTo(size * 0.58, size * 0.27, size * 0.53, size * 0.34);
  ctx.quadraticCurveTo(size * 0.48, size * 0.28, size * 0.5, size * 0.17);
  ctx.fill();
  drawFace(ctx, size * 0.5, size * 0.55, size * 0.085, size * 0.08);
}

const PLANT_DRAWERS = Object.freeze({
  I: drawPeashooter,
  O: drawWallnut,
  T: drawSunflower,
  S: drawChomper,
  Z: drawCherryBomb,
  J: drawSnowPea,
  L: drawTorchwood,
});

/**
 * Draw a plant block texture onto a 2D context.
 * Exported for deterministic rendering tests with a mock context if needed.
 */
export function paintPlantTexture(ctx, type, size = TEXTURE_SPECS.plantSize) {
  const palette = PLANT_PALETTES[type];
  if (!ctx || !palette) return null;
  const { color, accent } = palette;

  // Rich shaded base tile with wooden/soil border
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, shade(color, 26));
  gradient.addColorStop(0.55, color);
  gradient.addColorStop(1, shade(color, -28));
  ctx.fillStyle = gradient;
  roundRect(ctx, 0, 0, size, size, size * 0.12);
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = size * 0.06;
  roundRect(ctx, size * 0.04, size * 0.04, size * 0.92, size * 0.92, size * 0.11);
  ctx.stroke();

  // Inner specular face
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  roundRect(ctx, size * 0.13, size * 0.11, size * 0.74, size * 0.38, size * 0.08);
  ctx.fill();

  // Subtle garden leaf dots in the corners
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let i = 0; i < 5; i += 1) {
    const px = size * (0.14 + ((i * 0.19) % 0.72));
    const py = size * (0.84 - ((i * 0.13) % 0.2));
    ctx.beginPath();
    ctx.arc(px, py, size * 0.018, 0, Math.PI * 2);
    ctx.fill();
  }

  const drawer = PLANT_DRAWERS[type] || drawPeashooter;
  drawer(ctx, size, color, accent);
  return palette;
}

/** Generate a procedural CanvasTexture for the given plant type. */
export function createPlantTexture(type, options = {}) {
  const palette = PLANT_PALETTES[type];
  if (!palette) return null;
  const size = options.size || TEXTURE_SPECS.plantSize;
  const canvas = createCanvas(size, size);
  const ctx = safeContext(canvas);
  if (!canvas || !ctx) return null;
  try {
    paintPlantTexture(ctx, type, size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = options.anisotropy || 4;
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

/** Checkered bright/dark lush backyard grass texture. */
export function createGrassTexture(options = {}) {
  const size = options.size || TEXTURE_SPECS.grassTileSize;
  const canvas = createCanvas(size, size);
  const ctx = safeContext(canvas);
  if (!canvas || !ctx) return null;
  try {
    const half = size / 2;
    const tiles = [
      { x: 0, y: 0, color: '#7ed957' },
      { x: half, y: 0, color: '#5fbf3f' },
      { x: 0, y: half, color: '#5fbf3f' },
      { x: half, y: half, color: '#7ed957' },
    ];
    for (const tile of tiles) {
      ctx.fillStyle = tile.color;
      ctx.fillRect(tile.x, tile.y, half, half);
    }
    // Draw grass blades deterministically across the tile
    let seed = 1337;
    const nextRandom = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 420; i += 1) {
      const x = nextRandom() * size;
      const y = nextRandom() * size;
      const len = size * (0.014 + nextRandom() * 0.025);
      const light = nextRandom() > 0.5;
      ctx.strokeStyle = light ? 'rgba(190,255,150,0.35)' : 'rgba(30,105,35,0.35)';
      ctx.lineWidth = Math.max(1, size * 0.005);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (nextRandom() - 0.5) * len, y - len);
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (options.repeatX || options.repeatY) {
      texture.repeat.set(options.repeatX || 1, options.repeatY || 1);
    }
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

/** Rustic cedar plank texture for the garden-planter well, fence, and porch. */
export function createWoodTexture(options = {}) {
  const size = options.size || TEXTURE_SPECS.woodPlankSize;
  const canvas = createCanvas(size, size);
  const ctx = safeContext(canvas);
  if (!canvas || !ctx) return null;
  try {
    const base = options.tint || '#a66c3c';
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    const plankCount = 4;
    const plankHeight = size / plankCount;
    for (let i = 0; i < plankCount; i += 1) {
      const y = i * plankHeight;
      ctx.fillStyle = i % 2 === 0 ? shade(base, 8) : shade(base, -12);
      ctx.fillRect(0, y, size, plankHeight);
      ctx.strokeStyle = 'rgba(60, 32, 12, 0.55)';
      ctx.lineWidth = Math.max(2, size * 0.012);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      // Wood grain curves
      ctx.strokeStyle = 'rgba(80, 44, 18, 0.3)';
      ctx.lineWidth = Math.max(1, size * 0.006);
      for (let g = 0; g < 3; g += 1) {
        const gy = y + plankHeight * (0.25 + g * 0.25);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.3, gy - 6, size * 0.6, gy + 6, size, gy);
        ctx.stroke();
      }
    }
    // Nail heads
    ctx.fillStyle = '#3f2a1c';
    for (let i = 0; i < plankCount; i += 1) {
      const y = i * plankHeight + plankHeight * 0.5;
      for (const x of [size * 0.08, size * 0.92]) {
        ctx.beginPath();
        ctx.arc(x, y, size * 0.012, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (options.repeatX || options.repeatY) {
      texture.repeat.set(options.repeatX || 1, options.repeatY || 1);
    }
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

export { shade };
