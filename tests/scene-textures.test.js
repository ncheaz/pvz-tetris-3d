import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PLANTS, PIECE_TYPES, COLS, TOTAL_ROWS, LANES } from '../src/engine/constants.js';
import { GameEngine } from '../src/engine/gameEngine.js';
import {
  PLANT_PALETTES,
  TEXTURE_SPECS,
  paintPlantTexture,
  createPlantTexture,
  createGrassTexture,
  createWoodTexture,
  getPlantPalette,
  isDomCanvasAvailable,
} from '../src/scene/textures.js';
import {
  WELL_LAYOUT,
  cellToWorld,
  laneToWorldZ,
  zombieXToWorldX,
  createPlantBlockMesh,
  createGhostBlockMesh,
  createWellGroup,
  createZombieVisual,
  createPeashooterDefender,
  createSunflowerDefender,
  createLawnmower,
  createProjectileMesh,
  createHouseGroup,
  createFenceGroup,
  createCloud,
  createSunOrb,
  updateZombieHpBar,
  setZombieChilled,
} from '../src/scene/entities.js';
import { ParticleSystem, PARTICLE_PRESETS } from '../src/scene/particles.js';
import {
  CAMERA_PRESETS,
  CAMERA_PRESET_NAMES,
  LawnScene,
  createLawnScene,
  getCameraPresets,
} from '../src/scene/lawnScene.js';

function createMockContext() {
  const calls = { fill: 0, stroke: 0, gradient: 0, arc: 0 };
  const gradient = { addColorStop() {} };
  return {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    createLinearGradient() {
      calls.gradient += 1;
      return gradient;
    },
    fillRect() {
      calls.fill += 1;
    },
    strokeRect() {
      calls.stroke += 1;
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    arc() {
      calls.arc += 1;
    },
    ellipse() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    fill() {
      calls.fill += 1;
    },
    stroke() {
      calls.stroke += 1;
    },
  };
}

afterEach(() => {
  // no global mocks are installed
});

describe('procedural texture specs and palettes', () => {
  it('defines palettes for all 7 PvZ plant tetrominoes matching engine constants', () => {
    expect(Object.keys(PLANT_PALETTES).sort()).toEqual([...PIECE_TYPES].sort());
    for (const type of PIECE_TYPES) {
      const palette = getPlantPalette(type);
      expect(palette).toBeTruthy();
      expect(palette.type).toBe(type);
      expect(palette.plantId).toBe(PLANTS[type].plantId);
      expect(palette.color).toBe(PLANTS[type].color);
      expect(palette.accent).toBe(PLANTS[type].accent);
      expect(palette.motif).toBeTruthy();
    }
    expect(PLANT_PALETTES.I.motif).toBe('peashooter');
    expect(PLANT_PALETTES.O.motif).toBe('wallnut');
    expect(PLANT_PALETTES.T.motif).toBe('sunflower');
    expect(PLANT_PALETTES.S.motif).toBe('chomper');
    expect(PLANT_PALETTES.Z.motif).toBe('cherrybomb');
    expect(PLANT_PALETTES.J.motif).toBe('snowpea');
    expect(PLANT_PALETTES.L.motif).toBe('torchwood');
  });

  it('declares canvas texture specifications', () => {
    expect(TEXTURE_SPECS.plantSize).toBeGreaterThanOrEqual(128);
    expect(TEXTURE_SPECS.grassTileSize).toBeGreaterThanOrEqual(256);
    expect(TEXTURE_SPECS.woodPlankSize).toBeGreaterThanOrEqual(128);
    expect(TEXTURE_SPECS.plantBlockFace.innerFaceInset).toBeGreaterThan(0);
  });

  it('paints every plant motif onto a 2D context without errors', () => {
    for (const type of PIECE_TYPES) {
      const ctx = createMockContext();
      const palette = paintPlantTexture(ctx, type, 256);
      expect(palette).toBe(PLANT_PALETTES[type]);
      expect(ctx.calls.fill).toBeGreaterThan(0);
      expect(ctx.calls.stroke).toBeGreaterThan(0);
      expect(ctx.calls.gradient).toBeGreaterThan(0);
    }
    const ctx = createMockContext();
    expect(paintPlantTexture(ctx, 'NOPE', 256)).toBeNull();
    expect(paintPlantTexture(null, 'I', 256)).toBeNull();
  });

  it('safe-falls back when no DOM canvas exists (Node environment)', () => {
    expect(isDomCanvasAvailable()).toBe(false);
    expect(createPlantTexture('I')).toBeNull();
    expect(createPlantTexture('NOPE')).toBeNull();
    expect(createGrassTexture()).toBeNull();
    expect(createWoodTexture()).toBeNull();
  });
});

describe('3D entity builders', () => {
  it('maps engine board/lane/zombie coordinates into world space', () => {
    expect(WELL_LAYOUT.left).toBe(-5);
    expect(WELL_LAYOUT.right).toBe(5);
    const leftBottom = cellToWorld(0, TOTAL_ROWS - 1);
    expect(leftBottom.x).toBeCloseTo(-4.5, 5);
    expect(leftBottom.y).toBeCloseTo(0.5, 5);
    const rightTop = cellToWorld(COLS - 1, 2);
    expect(rightTop.x).toBeCloseTo(4.5, 5);
    expect(rightTop.y).toBeCloseTo(19.5, 5);
    expect(laneToWorldZ(0)).toBeCloseTo(-4, 5);
    expect(laneToWorldZ(LANES - 1)).toBeCloseTo(4, 5);
    expect(zombieXToWorldX(1)).toBeCloseTo(19, 5);
    expect(zombieXToWorldX(0)).toBeCloseTo(6.5, 5);
  });

  it('builds textured plant block and ghost meshes for all 7 plants', () => {
    for (const type of PIECE_TYPES) {
      const block = createPlantBlockMesh(type);
      expect(block.userData.type).toBe(type);
      expect(block.children.length).toBeGreaterThanOrEqual(1);
      const body = block.children[0];
      expect(body.material.isMeshPhysicalMaterial).toBe(true);
      expect(body.material.clearcoat).toBeGreaterThan(0);
      const ghost = createGhostBlockMesh(type);
      expect(ghost.userData.isGhostBlock).toBe(true);
      expect(ghost.children.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('builds the garden-planter well with board/active/ghost groups', () => {
    const well = createWellGroup();
    const { boardGroup, ghostGroup, activeGroup } = well.userData;
    expect(boardGroup).toBeTruthy();
    expect(ghostGroup).toBeTruthy();
    expect(activeGroup).toBeTruthy();
    expect(well.children.length).toBeGreaterThan(8);
  });

  it('builds zombie rigs for every archetype with hats, HP bars, and chill tint', () => {
    for (const type of ['basic', 'conehead', 'buckethead', 'flag']) {
      const rig = createZombieVisual(type);
      expect(rig.userData.type).toBe(type);
      expect(rig.userData.hpFill).toBeTruthy();
      expect(rig.userData.armLeft).toBeTruthy();
      expect(rig.userData.armRight).toBeTruthy();
      if (type !== 'basic') expect(rig.userData.hat).toBeTruthy();
      updateZombieHpBar(rig, 15, 30);
      expect(rig.userData.hpFill.scale.x).toBeCloseTo(0.5, 5);
      updateZombieHpBar(rig, 0, 30);
      expect(rig.userData.hpFill.scale.x).toBeGreaterThan(0);
      setZombieChilled(rig, true);
      expect(rig.userData.chilled).toBe(true);
      setZombieChilled(rig, false);
      expect(rig.userData.chilled).toBe(false);
    }
  });

  it('keeps zombie chill tinting to emissive-capable materials only', () => {
    for (const type of ['basic', 'conehead', 'buckethead', 'flag']) {
      const rig = createZombieVisual(type);
      const { tintMaterials } = rig.userData;
      expect(tintMaterials.length).toBeGreaterThan(0);
      for (const mat of tintMaterials) {
        expect(mat.emissive).toBeTruthy();
        expect(mat.emissive.isColor).toBe(true);
        expect(mat.isMeshStandardMaterial).toBe(true);
      }
      // Eye whites/pupils are MeshBasicMaterial and must not be tinted.
      const basicEyes = [];
      rig.traverse((node) => {
        if (node.isMesh && node.material.isMeshBasicMaterial && node.geometry?.type === 'SphereGeometry') {
          basicEyes.push(node.material);
        }
      });
      for (const mat of basicEyes) {
        expect(tintMaterials).not.toContain(mat);
        expect(mat.emissive).toBeUndefined();
      }
      expect(() => setZombieChilled(rig, true)).not.toThrow();
      expect(() => setZombieChilled(rig, false)).not.toThrow();
      for (const mat of basicEyes) {
        expect(mat.emissive).toBeUndefined();
      }
    }
  });

  it('builds defenders, lawnmowers, projectiles, and backyard props', () => {
    const pea = createPeashooterDefender();
    expect(pea.userData.kind).toBe('peashooter');
    expect(pea.userData.headGroup).toBeTruthy();
    const sunflower = createSunflowerDefender();
    expect(sunflower.userData.kind).toBe('sunflower');
    const mower = createLawnmower();
    expect(mower.userData.kind).toBe('lawnmower');
    for (const kind of ['pea', 'snow', 'fire', 'cherry']) {
      const proj = createProjectileMesh(kind);
      expect(proj.userData.kind).toBe(kind);
    }
    expect(createHouseGroup().children.length).toBeGreaterThan(10);
    expect(createFenceGroup().children.length).toBeGreaterThan(10);
    expect(createCloud(1.5).children.length).toBeGreaterThan(0);
    expect(createSunOrb().userData.kind).toBe('sun');
  });
});

describe('3D particle VFX system', () => {
  it('spawns and updates bursts and shockwaves safely without a scene', () => {
    const particles = new ParticleSystem(null);
    expect(Object.keys(PARTICLE_PRESETS)).toEqual(
      expect.arrayContaining(['sun', 'leaf', 'soil', 'fire', 'frost', 'spark']),
    );
    particles.spawnBurst({ x: 0, y: 5, z: 0 }, { type: 'leaf', count: 8 });
    particles.explosion({ x: 0, y: 5, z: 0 });
    particles.frostBurst({ x: 1, y: 2, z: 3 }, 6);
    expect(particles.activeCount).toBeGreaterThan(8);
    for (let i = 0; i < 120; i += 1) particles.update(0.05);
    expect(particles.activeCount).toBe(0);
    particles.dispose();
  });
});

describe('camera presets and scene fallback', () => {
  it('exposes the 3 designed camera presets in cycle order', () => {
    expect([...CAMERA_PRESET_NAMES]).toEqual(['classic', 'isometric', 'dramatic']);
    expect(getCameraPresets()).toBe(CAMERA_PRESETS);
    expect(CAMERA_PRESETS.classic.position).toEqual([1.8, 11.6, 31.2]);
    expect(CAMERA_PRESETS.classic.lookAt).toEqual([1.8, 10.2, 0]);
    expect(CAMERA_PRESETS.isometric.position).toEqual([-7.5, 16.5, 24.5]);
    expect(CAMERA_PRESETS.isometric.lookAt).toEqual([1.8, 9.2, 0]);
    expect(CAMERA_PRESETS.dramatic.position).toEqual([2.2, 7.2, 25.0]);
    expect(CAMERA_PRESETS.dramatic.lookAt).toEqual([1.5, 10.6, 0]);
    for (const name of CAMERA_PRESET_NAMES) {
      const preset = CAMERA_PRESETS[name];
      expect(preset.position.every(Number.isFinite)).toBe(true);
      expect(preset.lookAt.every(Number.isFinite)).toBe(true);
    }
  });

  it('gracefully falls back to 2D rendering when WebGL/DOM is unavailable', () => {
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
    expect(scene).toBeInstanceOf(LawnScene);
    expect(scene.mode).toBe('fallback-2d');
    expect(container.children.length).toBe(0); // no DOM canvas in Node

    const info = scene.getRendererInfo();
    expect(info.mode).toBe('fallback-2d');
    expect(info.cameraPreset).toBe('classic');
    expect(info.canvasWidth).toBeGreaterThan(0);
    expect(info.canvasHeight).toBeGreaterThan(0);

    expect(scene.setCameraPreset('isometric')).toBe('isometric');
    expect(scene.getRendererInfo().cameraPreset).toBe('isometric');
    expect(scene.cycleCameraPreset()).toBe('dramatic');
    expect(scene.cycleCameraPreset()).toBe('classic');
    expect(scene.setCameraPreset('unknown')).toBe('classic');
    for (const inherited of ['toString', 'constructor', 'hasOwnProperty']) {
      expect(scene.setCameraPreset(inherited)).toBe('classic');
      expect(scene._applyCameraPreset(inherited)).toBe(false);
      expect(scene.getRendererInfo().cameraPreset).toBe('classic');
    }

    // Rejecting prototype keys must also be safe in WebGL mode where a preset
    // lookup would otherwise be spread into camera.position.set(...).
    scene.mode = 'webgl';
    scene.camera = {
      position: { set: vi.fn() },
      lookAt: vi.fn(),
      updateProjectionMatrix: vi.fn(),
    };
    expect(scene.setCameraPreset('toString')).toBe('classic');
    expect(scene._applyCameraPreset('constructor')).toBe(false);
    expect(scene.camera.position.set).not.toHaveBeenCalled();
    scene.mode = 'fallback-2d';
    scene.camera = null;

    const hooks = scene.getAtmosphereHooks();
    expect(hooks).toEqual(
      expect.objectContaining({
        scene: null,
        sunLight: null,
        hemiLight: null,
        fog: null,
        wellGroup: null,
      }),
    );
    expect(typeof hooks.skyColor).toBe('string');

    const engine = new GameEngine({ seed: 7 });
    engine.start('adventure');
    engine.tick(5000); // spawns zombies and advances gravity
    const snapshot = engine.getSnapshot();
    expect(() => scene.render(snapshot, 16)).not.toThrow();
    expect(() => scene.render(null, 16)).not.toThrow();
    expect(() => scene.handleEvent('lineClear', { rows: [21], lines: 1 })).not.toThrow();
    expect(() => scene.handleEvent('explosion', {})).not.toThrow();
    expect(() => scene.handleEvent('peaVolley', { targetLanes: [0, 2] })).not.toThrow();
    expect(() => scene.resize()).not.toThrow();
    expect(() => scene.dispose()).not.toThrow();
  });

  it('renders fallback zombies marching from the right spawn toward the left porch', () => {
    const container = {
      clientWidth: 1000,
      clientHeight: 600,
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
      removeChild() {},
    };
    const drawZombieBodyX = (engineX) => {
      const rects = [];
      const ctx = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        createLinearGradient() {
          return { addColorStop() {} };
        },
        fillRect(x, y, w, h) {
          rects.push({ x, y, w, h });
        },
        strokeRect() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        fill() {},
        stroke() {},
      };
      const scene = createLawnScene(container);
      scene.canvas = { width: 1000, height: 600 };
      scene._ctx = ctx;
      scene._renderFallback({
        board: [],
        active: null,
        zombies: [{ id: 1, type: 'basic', lane: 0, x: engineX, hp: 30, maxHp: 30 }],
      });
      const body = rects.find((r) => r.w === 20 && r.h === 30);
      expect(body).toBeTruthy();
      scene.dispose();
      return body.x + 10;
    };

    const spawnX = drawZombieBodyX(1);
    const breachX = drawZombieBodyX(0);
    expect(spawnX).toBeCloseTo(960, 5);
    expect(breachX).toBeCloseTo(560, 5);
    expect(spawnX).toBeGreaterThan(breachX);
  });

  it('reports render failures and switches to 2D fallback after repeated failures', () => {
    const container = {
      clientWidth: 1024,
      clientHeight: 768,
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
      removeChild() {},
    };
    const errors = [];
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scene = createLawnScene(container, {
      onRenderError: (error) => errors.push(error),
      renderFailureThreshold: 3,
    });
    try {
      scene.mode = 'webgl';
      scene.renderer = { render: vi.fn(), dispose: vi.fn() };
      scene.scene = {};
      scene.camera = {};
      scene._syncBoard = () => {
        throw new Error('sync boom');
      };

      expect(() => scene.render({ board: [] }, 16)).not.toThrow();
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toBe('sync boom');
      expect(consoleSpy).toHaveBeenCalled();
      expect(scene.mode).toBe('webgl');

      scene.render({ board: [] }, 16);
      expect(scene.mode).toBe('webgl');
      scene.render({ board: [] }, 16);
      expect(scene.mode).toBe('fallback-2d');
      expect(scene.renderer).toBeNull();
    } finally {
      consoleSpy.mockRestore();
    }
    expect(() => scene.dispose()).not.toThrow();
  });

  it('declares required renderer settings and extension hooks in the scene source', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/scene/lawnScene.js'),
      'utf8',
    );
    expect(source).toContain('preserveDrawingBuffer: true');
    expect(source).toContain('THREE.PCFSoftShadowMap');
    expect(source).toContain('THREE.ACESFilmicToneMapping');
    expect(source).toContain('getAtmosphereHooks');
    expect(source).toContain('dataset.renderer');
    expect(source).toContain('fallback-2d');
  });
});
