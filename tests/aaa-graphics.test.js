// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  PLANTS,
  PIECE_TYPES,
} from '../src/engine/constants.js';
import {
  ATMOSPHERE_PHASES,
  ATMOSPHERE_PHASE_SEQUENCE,
  PLANT_ALMANAC,
  ZOMBIE_ALMANAC,
  LeaderboardStore,
} from '../src/modes/modeRegistry.js';
import {
  ASSET_MANIFEST,
  TILEABLE_TEXTURE_CONFIG,
  countManifestAssets,
  createProceduralBumpTexture,
  disposeSceneAssets,
  getManifestEntries,
  getPlantAssetUrl,
  getPowerUpAssetUrl,
  getZombieAssetUrl,
  loadSceneAssets,
} from '../src/scene/assets.js';
import { createBackyardEnvironment } from '../src/scene/environment.js';
import { DayNightCycle, PUMPKIN_POSITIONS } from '../src/scene/dayNightCycle.js';
import { createLawnScene } from '../src/scene/lawnScene.js';
import {
  createGhostBlockMesh,
  createPlantBlockMesh,
  createWellGroup,
  createZombieVisual,
} from '../src/scene/entities.js';
import { GameHud } from '../src/ui/hud.js';
import { mountAlmanacUI } from '../src/ui/almanacModal.js';

const ROOT = process.cwd();

function assetDiskPath(url) {
  return resolve(ROOT, 'public', String(url).replace(/^\//, ''));
}

function readProjectFile(relativePath) {
  return readFileSync(resolve(ROOT, relativePath), 'utf8');
}

function hexToHsl(value) {
  const hex = typeof value === 'string'
    ? value.replace('#', '')
    : Number(value).toString(16).padStart(6, '0');
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  }
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((g - b) / (max - min) + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / (max - min) + 2) / 6;
    else h = ((r - g) / (max - min) + 4) / 6;
  }
  return { h, s, l };
}

function relativeLuminance(color) {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

const mountedRoots = [];
afterEach(() => {
  while (mountedRoots.length) {
    mountedRoots.pop().remove();
  }
  vi.restoreAllMocks();
});

describe('AAA local asset pack manifest and loader', () => {
  it('lists every sculpted plant, PBR surface, horizon, and zombie asset with local files on disk', () => {
    expect(Object.keys(ASSET_MANIFEST).sort()).toEqual([
      'env',
      'plants',
      'powerUps',
      'sprites',
      'textures',
    ]);

    expect(ASSET_MANIFEST.env.suburbanHorizon).toBe('/assets/env/suburban-horizon.jpg');
    expect(ASSET_MANIFEST.textures).toMatchObject({
      lawnTurf: '/assets/textures/lawn-turf.jpg',
      pottingSoil: '/assets/textures/potting-soil.jpg',
      weatheredCedar: '/assets/textures/weathered-cedar.jpg',
      gardenStone: '/assets/textures/garden-stone.jpg',
    });
    expect(Object.keys(ASSET_MANIFEST.plants).sort()).toEqual([
      'cherrybomb',
      'chomper',
      'peashooter',
      'snowpea',
      'sunflower',
      'torchwood',
      'wallnut',
    ]);
    expect(ASSET_MANIFEST.powerUps).toMatchObject({
      cherryBomb: '/assets/plants/cherrybomb.jpg',
      iceShroom: '/assets/plants/ice-shroom.jpg',
      jalapeno: '/assets/plants/jalapeno.jpg',
    });
    expect(ASSET_MANIFEST.sprites.zombieEmblem).toBe('/assets/sprites/zombie-emblem.jpg');

    const entries = getManifestEntries();
    expect(entries.length).toBeGreaterThanOrEqual(16);
    expect(countManifestAssets()).toBe(15);

    const uniqueUrls = [...new Set(entries.map((entry) => entry.url))];
    for (const url of uniqueUrls) {
      expect(url.startsWith('/assets/')).toBe(true);
      expect(url).not.toMatch(/^https?:\/\//);
      const diskPath = assetDiskPath(url);
      expect(existsSync(diskPath), `${url} must exist in public/assets`).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(10_000);
      const bytes = readFileSync(diskPath).subarray(0, 3);
      // Every local visual asset is a real JPEG, not an empty placeholder.
      expect([...bytes]).toEqual([0xff, 0xd8, 0xff]);
    }
  });

  it('resolves plant, power-up, and zombie URLs for both piece types and plant ids', () => {
    for (const type of PIECE_TYPES) {
      const plant = PLANTS[type];
      expect(getPlantAssetUrl(type)).toBe(`/assets/plants/${plant.plantId}.jpg`);
      expect(getPlantAssetUrl(plant.plantId)).toBe(`/assets/plants/${plant.plantId}.jpg`);
    }
    expect(getPlantAssetUrl('NOPE')).toBeNull();
    expect(getPlantAssetUrl(null)).toBeNull();
    expect(getPowerUpAssetUrl('cherryBomb')).toBe('/assets/plants/cherrybomb.jpg');
    expect(getPowerUpAssetUrl('iceShroom')).toBe('/assets/plants/ice-shroom.jpg');
    expect(getPowerUpAssetUrl('jalapeno')).toBe('/assets/plants/jalapeno.jpg');
    expect(getZombieAssetUrl()).toBe('/assets/sprites/zombie-emblem.jpg');
  });

  it('degrades cleanly in headless jsdom/Node without throwing or logging', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    let result;
    expect(() => {
      result = loadSceneAssets();
    }).not.toThrow();

    expect(result.loadedCount).toBe(0);
    expect(result.totalCount).toBe(countManifestAssets());
    expect(result.textures).toEqual({});
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('loads through an injected TextureLoader with SRGB color space, anisotropy, and repeat config', async () => {
    const originalAgent = window.navigator.userAgent;
    Object.defineProperty(window.navigator, 'userAgent', {
      value: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36',
      configurable: true,
    });

    try {
      // jsdom has no 2D canvas implementation; keep bump-canvas creation in its
      // safe no-canvas path without jsdom's "Not implemented" stderr noise.
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

      const loadedEvents = [];
      const loadedUrls = [];
      const successLoader = {
        load(url, onLoad) {
          loadedUrls.push(url);
          onLoad(new THREE.Texture());
        },
      };

      const result = loadSceneAssets({
        textureLoader: successLoader,
        maxAnisotropy: 2,
        onAssetLoaded: (event) => loadedEvents.push(event),
      });
      await result.ready;

      expect(result.loadedCount).toBe(countManifestAssets());
      expect(result.failedCount).toBe(0);
      expect(result.totalCount).toBe(countManifestAssets());
      expect(loadedEvents).toHaveLength(countManifestAssets());
      expect(new Set(loadedUrls).size).toBe(countManifestAssets());

      for (const key of Object.keys(TILEABLE_TEXTURE_CONFIG)) {
        const texture = result.textures[key];
        expect(texture).toBeTruthy();
        expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(texture.anisotropy).toBe(2);
        expect(texture.wrapS).toBe(THREE.RepeatWrapping);
        expect(texture.wrapT).toBe(THREE.RepeatWrapping);
        expect(texture.repeat.x).toBe(TILEABLE_TEXTURE_CONFIG[key].repeatX);
        expect(texture.repeat.y).toBe(TILEABLE_TEXTURE_CONFIG[key].repeatY);
      }
      expect(result.textures.peashooter.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(result.textures.suburbanHorizon.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(result.textures.iceShroom.anisotropy).toBe(2);
      expect(result.textures.cherryBomb).toBeTruthy();

      const errorEvents = [];
      const partialLoader = {
        load(url, onLoad, _onProgress, onError) {
          if (url.includes('jalapeno')) {
            onError(new Error('simulated 404'));
          } else {
            onLoad(new THREE.Texture());
          }
        },
      };
      const partial = loadSceneAssets({
        textureLoader: partialLoader,
        onAssetError: (event) => errorEvents.push(event),
      });
      await partial.ready;
      expect(partial.loadedCount).toBe(countManifestAssets() - 1);
      expect(partial.failedCount).toBe(1);
      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0].url).toContain('jalapeno');

      expect(() => disposeSceneAssets(result)).not.toThrow();
      expect(() => disposeSceneAssets(partial)).not.toThrow();
    } finally {
      Object.defineProperty(window.navigator, 'userAgent', {
        value: originalAgent,
        configurable: true,
      });
    }
  });

  it('sets non-black grayscale strokeStyle values when painting stroked procedural bump maps (REV-001)', () => {
    const originalAgent = window.navigator.userAgent;
    Object.defineProperty(window.navigator, 'userAgent', {
      value: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36',
      configurable: true,
    });

    try {
      for (const kind of ['weatheredCedar', 'gardenStone', 'lawnTurf']) {
        const recordedStrokes = [];
        const fakeCtx = {
          fillStyle: '#000000',
          strokeStyle: '#000000',
          lineWidth: 1,
          fillRect() {},
          strokeRect() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          bezierCurveTo() {},
          ellipse() {},
          arc() {},
          fill() {},
          stroke() {
            recordedStrokes.push(this.strokeStyle);
          },
          createLinearGradient() {
            return { addColorStop() {} };
          },
        };
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
        const tex = createProceduralBumpTexture(kind, { size: 64 });
        expect(tex).toBeTruthy();
        expect(recordedStrokes.length, `${kind} should stroke relief lines`).toBeGreaterThan(0);
        for (const stroke of recordedStrokes) {
          expect(stroke, `${kind} strokeStyle should use rgba grayscale, not default black`).toMatch(
            /^rgba\(\d+, \d+, \d+, [\d.]+\)$/,
          );
          expect(stroke).not.toBe('#000000');
        }
        tex.dispose();
        vi.restoreAllMocks();
      }
    } finally {
      Object.defineProperty(window.navigator, 'userAgent', {
        value: originalAgent,
        configurable: true,
      });
    }
  });
});

describe('toned-down AAA plant and atmosphere palettes', () => {
  it('uses muted natural plant hex values with bounded saturation', () => {
    expect(PLANTS.I).toMatchObject({ color: '#4f8c56', accent: '#2c5432' });
    expect(PLANTS.O).toMatchObject({ color: '#9c724c', accent: '#593d24' });
    expect(PLANTS.T).toMatchObject({ color: '#cca343', accent: '#7a5b18' });
    expect(PLANTS.S).toMatchObject({ color: '#785282', accent: '#42284a' });
    expect(PLANTS.Z).toMatchObject({ color: '#b34642', accent: '#66211f' });
    expect(PLANTS.J).toMatchObject({ color: '#528ba8', accent: '#294e63' });
    expect(PLANTS.L).toMatchObject({ color: '#bf743b', accent: '#6e3c18' });

    const colors = PIECE_TYPES.flatMap((type) => [PLANTS[type].color, PLANTS[type].accent]);
    for (const hex of colors) {
      const { s } = hexToHsl(hex);
      expect(s, `${hex} should stay toned down`).toBeLessThanOrEqual(0.68);
    }
    const averageSaturation =
      colors.reduce((sum, hex) => sum + hexToHsl(hex).s, 0) / colors.length;
    expect(averageSaturation).toBeLessThan(0.5);
  });

  it('progressively darkens and desaturates the Day/Sunset/Night atmosphere with warm window glow', () => {
    expect([...ATMOSPHERE_PHASE_SEQUENCE]).toEqual(['day', 'sunset', 'night']);

    for (const phaseId of ATMOSPHERE_PHASE_SEQUENCE) {
      const phase = ATMOSPHERE_PHASES[phaseId];
      for (const key of ['skyHex', 'fogHex', 'hemiSkyHex', 'hemiGroundHex', 'horizonTintHex']) {
        const { s } = hexToHsl(phase[key]);
        expect(s, `${phaseId}.${key} saturation`).toBeLessThanOrEqual(0.72);
      }
    }

    const dayHorizon = relativeLuminance(ATMOSPHERE_PHASES.day.horizonTintHex);
    const sunsetHorizon = relativeLuminance(ATMOSPHERE_PHASES.sunset.horizonTintHex);
    const nightHorizon = relativeLuminance(ATMOSPHERE_PHASES.night.horizonTintHex);
    expect(dayHorizon).toBeGreaterThan(sunsetHorizon);
    expect(sunsetHorizon).toBeGreaterThan(nightHorizon);

    expect(ATMOSPHERE_PHASES.day.windowGlow).toBeLessThan(ATMOSPHERE_PHASES.sunset.windowGlow);
    expect(ATMOSPHERE_PHASES.sunset.windowGlow).toBeLessThan(ATMOSPHERE_PHASES.night.windowGlow);
    expect(ATMOSPHERE_PHASES.day.nightFactor).toBeLessThan(ATMOSPHERE_PHASES.sunset.nightFactor);
    expect(ATMOSPHERE_PHASES.sunset.nightFactor).toBeLessThan(ATMOSPHERE_PHASES.night.nightFactor);

    for (const entry of PLANT_ALMANAC) {
      expect(entry.assetUrl).toBe(`/assets/plants/${entry.plantId}.jpg`);
    }
    for (const entry of ZOMBIE_ALMANAC) {
      expect(entry.assetUrl).toBe('/assets/sprites/zombie-emblem.jpg');
    }
  });
});

describe('3D backyard diorama, PBR entities, and coordinated atmosphere', () => {
  it('builds the elaborate suburban backyard structure with horizon, windows, trees, shed, and pollen', () => {
    const env = createBackyardEnvironment();
    try {
      expect(env.group.name).toBe('backyard-environment');
      expect(env.horizonMesh).toBeInstanceOf(THREE.Mesh);
      expect(env.horizonMesh.name).toBe('suburban-horizon-cyclorama');
      expect(env.horizonMesh.geometry).toBeInstanceOf(THREE.CylinderGeometry);
      expect(env.horizonMesh.material.side).toBe(THREE.BackSide);
      expect(env.horizonMesh.material.fog).toBe(true);
      expect(env.horizonMesh.position.z).toBeCloseTo(2, 5);
      expect(env.horizonMesh.position.y).toBeCloseTo(10.5, 5);

      expect(env.windowMaterials.length).toBeGreaterThanOrEqual(3);
      for (const material of env.windowMaterials) {
        expect(material.emissive.getHex()).toBe(0xffc876);
        expect(material.emissiveIntensity).toBeCloseTo(0.05, 5);
      }

      for (const name of [
        'backyard-lawn',
        'cobblestone-path',
        'colonial-house',
        'house-foundation',
        'house-chimney',
        'house-roof-left',
        'porch-railing-top',
        'porch-awning-stripe-1',
        'garden-shed',
        'shed-lantern',
        'cedar-fence',
        'backyard-trees',
        'hedges-and-flowerbeds',
        'watering-can',
        'terracotta-pot-stack',
      ]) {
        expect(env.group.getObjectByName(name), `${name} should exist`).toBeTruthy();
      }

      const trees = env.group.getObjectByName('backyard-trees');
      const oaks = trees.children.filter((tree) => tree.name.startsWith('tree-oak-'));
      const cypresses = trees.children.filter((tree) => tree.name.startsWith('tree-cypress-'));
      expect(oaks.length).toBeGreaterThanOrEqual(3);
      expect(cypresses.length).toBeGreaterThanOrEqual(2);

      expect(env.clouds.length).toBeGreaterThanOrEqual(4);
      expect(env.sunOrb.userData.kind).toBe('sun');
      expect(env.pollenSystem).toBeInstanceOf(THREE.Points);
      expect(env.pollenSystem.name).toBe('sunlit-pollen-motes');
      expect(typeof env.pollenSystem.userData.update).toBe('function');

      const positions = env.pollenSystem.geometry.attributes.position;
      const before = [positions.getX(0), positions.getY(0), positions.getZ(0)];
      env.pollenSystem.userData.update(2.5);
      const after = [positions.getX(0), positions.getY(0), positions.getZ(0)];
      expect(after).not.toEqual(before);
    } finally {
      env.dispose();
    }
  });

  it('attaches the diorama to a scene and disposes it cleanly', () => {
    const scene = new THREE.Scene();
    const env = createBackyardEnvironment({ scene });
    expect(scene.children).toContain(env.group);
    expect(() => env.dispose()).not.toThrow();
    expect(scene.children).not.toContain(env.group);
    expect(() => env.dispose()).not.toThrow();
  });

  it('seats yard props on the lawn, aligns the house gable, and mounts the side window on the right wall', () => {
    const env = createBackyardEnvironment();
    try {
      env.group.updateMatrixWorld(true);
      const box = new THREE.Box3();
      for (const name of [
        'cedar-fence',
        'hedges-and-flowerbeds',
        'porch-terracotta-pot-left',
        'porch-terracotta-pot-right',
        'shed-firewood',
        'terracotta-pot-stack',
      ]) {
        const object = env.group.getObjectByName(name);
        expect(object, `${name} should exist`).toBeTruthy();
        box.setFromObject(object);
        expect(box.min.y, `${name} should rest on the lawn`).toBeLessThanOrEqual(-0.55);
        expect(box.min.y, `${name} should not sink beneath the lawn`).toBeGreaterThanOrEqual(-0.72);
      }

      // Front door must sit flush on the porch deck (not floating above it).
      const porchDeck = env.group.getObjectByName('porch-deck');
      const houseDoor = env.group.getObjectByName('house-door');
      const porchBox = new THREE.Box3().setFromObject(porchDeck);
      const doorBox = new THREE.Box3().setFromObject(houseDoor);
      expect(Math.abs(doorBox.min.y - porchBox.max.y)).toBeLessThanOrEqual(0.05);

      // Zombie necktie must sit in front of the shirt's -x face so it is visible.
      const zombie = createZombieVisual('basic');
      zombie.updateMatrixWorld(true);
      const zombieShirt = zombie.getObjectByName('zombie-shirt');
      const zombieTie = zombie.getObjectByName('zombie-tie');
      expect(zombieShirt).toBeTruthy();
      expect(zombieTie).toBeTruthy();
      const shirtBox = new THREE.Box3().setFromObject(zombieShirt);
      const tieBox = new THREE.Box3().setFromObject(zombieTie);
      expect(tieBox.min.x).toBeLessThan(shirtBox.min.x);

      const firewood = env.group.getObjectByName('shed-firewood');
      const bottomLogs = [];
      firewood.traverse((node) => {
        if (node.isMesh && node.name.includes('-1-')) bottomLogs.push(node);
      });
      expect(bottomLogs).toHaveLength(4);
      for (const log of bottomLogs) {
        box.setFromObject(log);
        expect(box.min.y).toBeLessThanOrEqual(-0.55);
      }

      const gable = env.group.getObjectByName('house-gable');
      const ridge = env.group.getObjectByName('house-roof-ridge');
      const gableBox = new THREE.Box3().setFromObject(gable);
      const ridgeBox = new THREE.Box3().setFromObject(ridge);
      expect(gableBox.max.y).toBeLessThanOrEqual(ridgeBox.max.y);

      const sideWindow = env.group.getObjectByName('house-side-window');
      expect(sideWindow).toBeTruthy();
      expect(sideWindow.rotation.y).toBeCloseTo(Math.PI / 2, 5);
      const windowBox = new THREE.Box3().setFromObject(sideWindow);
      // Flush with the right wall plane x = -7.4, thin along X, wide along Z.
      expect(windowBox.min.x).toBeGreaterThanOrEqual(-7.4001);
      expect(windowBox.max.x - windowBox.min.x).toBeLessThan(0.4);
      expect(windowBox.max.z - windowBox.min.z).toBeGreaterThan(1);
      expect((windowBox.min.z + windowBox.max.z) / 2).toBeCloseTo(-5.9, 1);
    } finally {
      env.dispose();
    }
  });

  it('disposes per-environment cloned textures on teardown without disposing shared source textures', () => {
    const sourceMaps = {
      lawnTurf: new THREE.Texture(),
      gardenStone: new THREE.Texture(),
      weatheredCedar: new THREE.Texture(),
      pottingSoil: new THREE.Texture(),
    };
    const sourceBumps = {
      lawnTurf: new THREE.Texture(),
      gardenStone: new THREE.Texture(),
      weatheredCedar: new THREE.Texture(),
    };
    const env = createBackyardEnvironment({
      textures: { textures: sourceMaps, bumpTextures: sourceBumps },
    });
    const sources = new Set([...Object.values(sourceMaps), ...Object.values(sourceBumps)]);
    const clones = new Set();
    env.group.traverse((node) => {
      if (!node.material) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        for (const key of ['map', 'bumpMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'emissiveMap', 'alphaMap']) {
          const texture = material[key];
          if (texture && !sources.has(texture)) clones.add(texture);
        }
      }
    });
    expect(clones.size).toBeGreaterThan(0);

    const disposedClones = new Set();
    const disposedSources = new Set();
    for (const texture of clones) {
      texture.addEventListener('dispose', () => disposedClones.add(texture));
    }
    for (const texture of sources) {
      texture.addEventListener('dispose', () => disposedSources.add(texture));
    }
    env.dispose();
    expect(disposedClones.size).toBe(clones.size);
    expect(disposedSources.size).toBe(0);
  });

  it('builds beveled MeshPhysicalMaterial plant blocks and an ornate garden planter well', () => {
    for (const type of PIECE_TYPES) {
      const block = createPlantBlockMesh(type);
      // No flat sticker overlay plain: a single sculpted chamfered body mesh.
      expect(block.children).toHaveLength(1);
      const body = block.children[0];
      expect(body.geometry).toBeInstanceOf(RoundedBoxGeometry);
      body.geometry.computeBoundingBox();
      const size = new THREE.Vector3();
      body.geometry.boundingBox.getSize(size);
      expect(size.x).toBeCloseTo(0.94, 2);
      expect(body.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(body.material.roughness).toBeCloseTo(0.42, 5);
      expect(body.material.metalness).toBeCloseTo(0.06, 5);
      expect(body.material.clearcoat).toBeCloseTo(0.28, 5);
      expect(body.material.clearcoatRoughness).toBeCloseTo(0.35, 5);

      const ghost = createGhostBlockMesh(type);
      expect(ghost.userData.isGhostBlock).toBe(true);
      expect(ghost.children.length).toBeGreaterThanOrEqual(2);
    }

    const well = createWellGroup();
    expect(well.name).toBe('garden-planter-well');
    expect(well.getObjectByName('planter-stone-plinth')).toBeTruthy();
    expect(well.getObjectByName('planter-soil-backplate')).toBeTruthy();
    expect(well.getObjectByName('planter-rail-left')).toBeTruthy();
    expect(well.getObjectByName('planter-rail-right')).toBeTruthy();
    expect(well.getObjectByName('planter-iron-bracket')).toBeTruthy();
    expect(well.getObjectByName('planter-grid-hairlines')).toBeTruthy();
    const ivyLeft = well.getObjectByName('ivy-vine-left');
    const ivyRight = well.getObjectByName('ivy-vine-right');
    expect(ivyLeft).toBeTruthy();
    expect(ivyRight).toBeTruthy();
    expect(ivyLeft.children.length).toBeGreaterThan(10);
    expect(ivyRight.children.length).toBeGreaterThan(10);

    const soil = well.getObjectByName('planter-soil-backplate');
    expect(soil.material.name).toBe('planter-potting-soil-material');
    expect(soil.material.roughness).toBeCloseTo(0.96, 5);
    const stone = well.getObjectByName('planter-stone-plinth');
    expect(stone.material.name).toBe('planter-limestone-material');
    expect(stone.material.roughness).toBeCloseTo(0.88, 5);
  });

  it('smoothly grades mapped horizon tint and keeps unmapped fallback sky muted (REV-002)', () => {
    const horizonTex = new THREE.Texture();
    const mappedEnv = createBackyardEnvironment({
      textures: { textures: { suburbanHorizon: horizonTex }, bumpTextures: {} },
    });
    const scene = new THREE.Scene();
    scene.add(mappedEnv.group);
    scene.fog = new THREE.Fog(0xc2d5e0, 46, 112);
    const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.55);
    const hemiLight = new THREE.HemisphereLight(0xd4e4ef, 0x455939, 0.72);
    const horizonMaterial = mappedEnv.horizonMesh.material;
    const cycle = new DayNightCycle({
      atmosphereHooks: {
        scene,
        skyColor: new THREE.Color(ATMOSPHERE_PHASES.day.skyHex),
        sunLight,
        hemiLight,
        fog: scene.fog,
        horizonMaterial,
        windowMaterials: mappedEnv.windowMaterials,
      },
      transitionDuration: 0.05,
    });

    try {
      expect(horizonMaterial.map).toBe(horizonTex);
      expect(horizonMaterial.color.getHex()).toBe(ATMOSPHERE_PHASES.day.horizonTintHex);
      for (const material of mappedEnv.windowMaterials) {
        expect(material.emissiveIntensity).toBeCloseTo(ATMOSPHERE_PHASES.day.windowGlow, 5);
      }

      cycle.update(3, 1000);
      expect(horizonMaterial.color.getHex()).toBe(ATMOSPHERE_PHASES.sunset.horizonTintHex);
      for (const material of mappedEnv.windowMaterials) {
        expect(material.emissiveIntensity).toBeCloseTo(ATMOSPHERE_PHASES.sunset.windowGlow, 5);
      }

      cycle.update(5, 1000);
      expect(horizonMaterial.color.getHex()).toBe(ATMOSPHERE_PHASES.night.horizonTintHex);
      for (const material of mappedEnv.windowMaterials) {
        expect(material.emissiveIntensity).toBeCloseTo(ATMOSPHERE_PHASES.night.windowGlow, 5);
      }

      const nightGlow = mappedEnv.windowMaterials[0].emissiveIntensity;
      cycle.update(1, 20); // Day -> night transition in progress.
      const midGlow = mappedEnv.windowMaterials[0].emissiveIntensity;
      expect(midGlow).toBeGreaterThan(0.05);
      expect(midGlow).toBeLessThan(nightGlow);
    } finally {
      cycle.dispose();
      mappedEnv.dispose();
      horizonTex.dispose();
    }

    // Unmapped horizon fallback must never wash to solid white on Day.
    const unmappedEnv = createBackyardEnvironment();
    const fallbackMaterial = unmappedEnv.horizonMesh.material;
    const fallbackCycle = new DayNightCycle({
      atmosphereHooks: {
        scene: null,
        horizonMaterial: fallbackMaterial,
        windowMaterials: unmappedEnv.windowMaterials,
      },
      transitionDuration: 0,
    });
    try {
      expect(fallbackMaterial.map).toBeNull();
      expect(fallbackMaterial.color.getHex()).toBe(0x9ab9cf);
      const dayLum = relativeLuminance(fallbackMaterial.color);
      fallbackCycle.update(3, 16);
      const sunsetLum = relativeLuminance(fallbackMaterial.color);
      fallbackCycle.update(5, 16);
      const nightLum = relativeLuminance(fallbackMaterial.color);
      expect(dayLum).toBeGreaterThan(sunsetLum);
      expect(sunsetLum).toBeGreaterThan(nightLum);
    } finally {
      fallbackCycle.dispose();
      unmappedEnv.dispose();
    }
  });

  it('keeps boxwood hedges clear of jack-o-lantern pumpkins and lawnmowers', () => {
    const env = createBackyardEnvironment();
    try {
      env.group.updateMatrixWorld(true);
      const hedges = [];
      env.group.traverse((node) => {
        if (node.isMesh && node.name.startsWith('boxwood-hedge-')) hedges.push(node);
      });
      expect(hedges.length).toBeGreaterThanOrEqual(6);

      const protectedSpots = [
        ...PUMPKIN_POSITIONS.map((p) => ({ x: p.x, z: p.z, r: 0.7 })),
        { x: 5.85, z: -4.85, r: 0.6 },
        { x: 5.85, z: 4.85, r: 0.6 },
      ];
      const box = new THREE.Box3();
      for (const hedge of hedges) {
        box.setFromObject(hedge);
        for (const spot of protectedSpots) {
          const overlapsX = box.min.x - spot.r < spot.x && spot.x < box.max.x + spot.r;
          const overlapsZ = box.min.z - spot.r < spot.z && spot.z < box.max.z + spot.r;
          expect(
            overlapsX && overlapsZ,
            `${hedge.name} should not collide with prop at (${spot.x}, ${spot.z})`,
          ).toBe(false);
        }
      }
    } finally {
      env.dispose();
    }
  });

  it('stays safe when optional horizon/window atmosphere hooks are null', () => {
    const cycle = new DayNightCycle({
      atmosphereHooks: {
        scene: null,
        horizonMaterial: null,
        windowMaterials: [null, {}, { emissiveIntensity: 0 }],
      },
      transitionDuration: 0,
    });
    expect(() => {
      cycle.update(3, 16);
      cycle.update(5, 16);
      cycle.dispose();
    }).not.toThrow();
  });

  it('reports AAA renderer telemetry in headless fallback and declares required PBR/IBL settings', () => {
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    const container = {
      clientWidth: 1024,
      clientHeight: 768,
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
      removeChild() {},
    };
    const scene = createLawnScene(container);
    try {
      expect(getContextSpy).toHaveBeenCalled();
      expect(scene.mode).toBe('fallback-2d');
      const info = scene.getRendererInfo();
      expect(info.graphicsProfile).toBe('aaa-pbr');
      expect(info.mode).toBe('fallback-2d');
      expect(info.environmentEnabled).toBe(false);
      expect(info.loadedAssetsCount).toBe(0);
      expect(info.failedAssetsCount).toBe(0);
      expect(info.totalAssetsCount).toBe(countManifestAssets());
      expect(info.canvasWidth).toBeGreaterThan(0);
      expect(info.canvasHeight).toBeGreaterThan(0);

      const hooks = scene.getAtmosphereHooks();
      expect(hooks.horizonMaterial).toBeNull();
      expect(hooks.windowMaterials).toEqual([]);
      expect(() => scene.dispose()).not.toThrow();
    } finally {
      getContextSpy.mockRestore();
    }

    const lawnSceneSource = readProjectFile('src/scene/lawnScene.js');
    expect(lawnSceneSource).toContain('preserveDrawingBuffer: true');
    expect(lawnSceneSource).toContain('THREE.PCFSoftShadowMap');
    expect(lawnSceneSource).toContain('THREE.ACESFilmicToneMapping');
    expect(lawnSceneSource).toContain('toneMappingExposure = 0.96');
    expect(lawnSceneSource).toContain('new THREE.PMREMGenerator(');
    expect(lawnSceneSource).toContain('new RoomEnvironment()');
    expect(lawnSceneSource).toContain('scene.environment = envRT.texture');
    expect(lawnSceneSource).toContain('scene.environmentIntensity = 0.42');
    expect(lawnSceneSource).toContain('0xa8c4dc');
    expect(lawnSceneSource).toContain('createBackyardEnvironment');
    expect(lawnSceneSource).toContain("graphicsProfile: 'aaa-pbr'");

    const entitiesSource = readProjectFile('src/scene/entities.js');
    expect(entitiesSource).toContain('RoundedBoxGeometry');
    expect(entitiesSource).toContain('MeshPhysicalMaterial');
    expect(entitiesSource).toContain('clearcoat: 0.28');
    expect(entitiesSource).toContain('ivy-vine-left');
    expect(entitiesSource).toContain('planter-iron-bracket');
    expect(entitiesSource).toContain('planter-potting-soil-material');
  });
});

describe('HUD Seed Packets, Plant Guide, and Crazy Dave Almanac artwork', () => {
  it('renders real local plant images in the Start crest, Plant Guide, and Seed-Packet power-ups', () => {
    const root = document.createElement('div');
    root.id = 'hud-root';
    document.body.appendChild(root);
    mountedRoots.push(root);

    const hud = new GameHud(root, {});
    try {
      const crestImages = [...root.querySelectorAll('[data-testid="start-screen"] .start-crest img')];
      expect(crestImages).toHaveLength(4);
      for (const img of crestImages) {
        expect(img.getAttribute('src')).toMatch(/^\/assets\/plants\/[a-z-]+\.jpg$/);
        expect(existsSync(assetDiskPath(img.getAttribute('src')))).toBe(true);
      }

      const guideThumbs = [...root.querySelectorAll('.plant-guide-thumb')];
      expect(guideThumbs).toHaveLength(7);
      expect(guideThumbs.map((img) => img.getAttribute('src'))).toEqual(
        PIECE_TYPES.map((type) => `/assets/plants/${PLANTS[type].plantId}.jpg`),
      );
      for (const img of guideThumbs) {
        expect(existsSync(assetDiskPath(img.getAttribute('src')))).toBe(true);
      }

      const expectedPowerUps = {
        'powerup-cherry': '/assets/plants/cherrybomb.jpg',
        'powerup-ice': '/assets/plants/ice-shroom.jpg',
        'powerup-jalapeno': '/assets/plants/jalapeno.jpg',
      };
      for (const [testId, expectedSrc] of Object.entries(expectedPowerUps)) {
        const button = root.querySelector(`[data-testid="${testId}"]`);
        expect(button, `${testId} should exist`).toBeTruthy();
        const img = button.querySelector('img.seed-packet-art');
        expect(img, `${testId} should render seed packet artwork`).toBeTruthy();
        expect(img.getAttribute('src')).toBe(expectedSrc);
        expect(existsSync(assetDiskPath(expectedSrc))).toBe(true);
        // Existing text hooks remain intact beside the artwork.
        expect(button.querySelector('.packet-name').textContent.length).toBeGreaterThan(0);
        expect(button.textContent).toMatch(/☀\s*\d+/);
      }
    } finally {
      hud.showStartScreen();
    }
  });

  it('renders real plant tiles and the zombie emblem in Crazy Dave Almanac cards', () => {
    const root = document.createElement('div');
    root.id = 'hud-root';
    const mountEl = document.createElement('div');
    mountEl.setAttribute('data-testid', 'hud-extensions');
    root.appendChild(mountEl);
    document.body.appendChild(root);
    mountedRoots.push(root);

    const almanac = mountAlmanacUI({
      mountEl,
      overlayRoot: root,
      leaderboardStore: new LeaderboardStore({ storage: createMemoryStorage() }),
    });
    try {
      almanac.open('plants');
      const modal = root.querySelector('[data-testid="almanac-modal"]');
      expect(modal.hidden).toBe(false);

      const plantCards = [...modal.querySelectorAll('.almanac-plant-card')];
      expect(plantCards).toHaveLength(7);
      expect(plantCards.map((card) => card.querySelector('img.almanac-card-art')?.getAttribute('src'))).toEqual(
        PIECE_TYPES.map((type) => `/assets/plants/${PLANTS[type].plantId}.jpg`),
      );
      for (const card of plantCards) {
        const img = card.querySelector('img.almanac-card-art');
        expect(img).toBeTruthy();
        expect(existsSync(assetDiskPath(img.getAttribute('src')))).toBe(true);
      }

      root.querySelector('[data-testid="almanac-tab-zombies"]').click();
      const zombieCards = [...modal.querySelectorAll('.almanac-zombie-card')];
      expect(zombieCards).toHaveLength(4);
      for (const card of zombieCards) {
        const img = card.querySelector('img.almanac-card-art.almanac-zombie-art');
        expect(img).toBeTruthy();
        expect(img.getAttribute('src')).toBe('/assets/sprites/zombie-emblem.jpg');
        expect(existsSync(assetDiskPath(img.getAttribute('src')))).toBe(true);
      }
      expect(modal.querySelector('[data-testid="almanac-panel-zombies"]').hidden).toBe(false);
    } finally {
      almanac.dispose();
    }
  });

  it('keeps the UI layer free of three imports and removes neon CSS washes', () => {
    const uiDir = resolve(ROOT, 'src/ui');
    const uiFiles = readdirSync(uiDir).filter((name) => name.endsWith('.js'));
    expect(uiFiles.length).toBeGreaterThanOrEqual(3);
    for (const fileName of uiFiles) {
      const source = readFileSync(resolve(uiDir, fileName), 'utf8');
      expect(source, `${fileName} must not import three`).not.toMatch(
        /(?:from\s+['"]three(?:\/|['"])|import\s*\(\s*['"]three)/,
      );
    }

    const styleFiles = ['main.css', 'almanac.css', 'audio.css'];
    const combinedCss = styleFiles
      .map((name) => readProjectFile(`src/styles/${name}`))
      .join('\n')
      .toLowerCase();
    for (const neonHex of ['#7ed957', '#3f8f24', '#74c7f7', '#ffd54f']) {
      expect(combinedCss).not.toContain(neonHex);
    }
  });
});
