// Three.js 3D backyard lawn renderer for Lawnfall.
// Owns the WebGL scene, camera presets, entity sync, VFX, and a graceful
// 2D canvas fallback when WebGL context creation is unavailable.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  COLS,
  VISIBLE_ROWS,
  BUFFER_ROWS,
  TOTAL_ROWS,
  PIECE_TYPES,
  PLANTS,
  LANES,
} from '../engine/constants.js';
import { getCells } from '../engine/tetrominoes.js';
import {
  createPlantTexture,
  createGrassTexture,
  createWoodTexture,
  PLANT_PALETTES,
} from './textures.js';
import {
  SCENE_COLORS,
  WELL_LAYOUT,
  ZOMBIE_WORLD_RANGE,
  cellToWorld,
  laneToWorldZ,
  zombieXToWorldX,
  registerSharedTextures,
  refreshSharedTextures,
  createWellGroup,
  createPlantBlockMesh,
  createGhostBlockMesh,
  createZombieVisual,
  setZombieChilled,
  updateZombieHpBar,
  createPeashooterDefender,
  createSunflowerDefender,
  createLawnmower,
  createProjectileMesh,
} from './entities.js';
import { createBackyardEnvironment } from './environment.js';
import {
  loadSceneAssets,
  disposeSceneAssets,
  countManifestAssets,
} from './assets.js';
import { createParticleSystem } from './particles.js';

export const CAMERA_PRESET_NAMES = Object.freeze(['classic', 'isometric', 'dramatic']);

export const CAMERA_PRESETS = Object.freeze({
  classic: Object.freeze({
    name: 'classic',
    position: Object.freeze([1.8, 11.6, 31.2]),
    lookAt: Object.freeze([1.8, 10.2, 0]),
  }),
  isometric: Object.freeze({
    name: 'isometric',
    position: Object.freeze([-7.5, 16.5, 24.5]),
    lookAt: Object.freeze([1.8, 9.2, 0]),
  }),
  dramatic: Object.freeze({
    name: 'dramatic',
    position: Object.freeze([2.2, 7.2, 25.0]),
    lookAt: Object.freeze([1.5, 10.6, 0]),
  }),
});

export const DEFENDER_POSITIONS = Object.freeze([
  Object.freeze({ x: 6.55, z: laneToWorldZ(0) + 1, kind: 'peashooter', lane: 0 }),
  Object.freeze({ x: 6.55, z: laneToWorldZ(2), kind: 'sunflower', lane: 2 }),
  Object.freeze({ x: 6.55, z: laneToWorldZ(4) - 1, kind: 'peashooter', lane: 4 }),
]);

export function getCameraPresets() {
  return CAMERA_PRESETS;
}

function disposeObject3D(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  root.traverse((node) => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.material) {
      if (Array.isArray(node.material)) {
        for (const m of node.material) materials.add(m);
      } else {
        materials.add(node.material);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}

export class LawnScene {
  constructor(container = null, options = {}) {
    this.container = container || null;
    this.options = options;
    this.mode = 'fallback-2d';
    this.cameraPreset = 'classic';
    this.time = 0;
    this._listeners = [];
    this._width = 960;
    this._height = 600;
    this._disposed = false;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.skyColor = new THREE.Color(SCENE_COLORS.sky);
    this.sunLight = null;
    this.hemiLight = null;
    this.rimLight = null;
    this.wellGroup = null;
    this.boardGroup = null;
    this.activeGroup = null;
    this.ghostGroup = null;
    this.environment = null;
    this.environmentRT = null;
    this.environmentEnabled = false;
    this.horizonMesh = null;
    this.windowMaterials = [];
    this.pollenSystem = null;
    this.assets = null;
    this._assetsLoadedCount = 0;
    this._assetsFailedCount = 0;
    this._assetsTotalCount = countManifestAssets();

    this._boardBlocks = new Map();
    this._zombieVisuals = new Map();
    this.projectiles = [];
    this.clouds = [];
    this.defenders = [];
    this.lawnmowerMeshes = [];
    this._mowerAnim = null;
    this._activeSig = 'none';
    this._ghostSig = 'none';
    this._fallbackFlash = 0;
    this._renderFailures = 0;
    this._renderErrorReported = false;
    this._renderFailureThreshold =
      Number.isFinite(Number(options.renderFailureThreshold)) &&
      Number(options.renderFailureThreshold) >= 1
        ? Math.floor(Number(options.renderFailureThreshold))
        : 3;

    const { width, height } = this._measureViewport();
    this._width = width;
    this._height = height;

    if (!this._tryInitWebGL()) {
      this._initFallback();
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._resizeHandler = () => this.resize();
      window.addEventListener('resize', this._resizeHandler);
      this._listeners.push(() => window.removeEventListener('resize', this._resizeHandler));
    }
  }

  // -------------------------------------------------------------------------
  // Initialization
  // -------------------------------------------------------------------------

  _measureViewport() {
    let width = 0;
    let height = 0;
    if (this.container) {
      width = Number(this.container.clientWidth) || 0;
      height = Number(this.container.clientHeight) || 0;
    }
    if ((!width || !height) && typeof window !== 'undefined') {
      width = width || Number(window.innerWidth) || 0;
      height = height || Number(window.innerHeight) || 0;
    }
    return {
      width: Math.max(1, width || 960),
      height: Math.max(1, height || 600),
    };
  }

  _tryInitWebGL() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return false;
    }
    let canvas = null;
    let renderer = null;
    try {
      canvas = document.createElement('canvas');
      // Preflight context creation so Three.js never logs its own context error.
      const context =
        canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true }) ||
        canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: true });
      if (!context) return false;

      renderer = new THREE.WebGLRenderer({
        canvas,
        context,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
      });
      const pixelRatio =
        typeof window !== 'undefined' && Number(window.devicePixelRatio)
          ? Math.min(Number(window.devicePixelRatio), 2)
          : 1;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(this._width, this._height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      canvas.dataset.renderer = 'webgl';
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      if (this.container && typeof this.container.appendChild === 'function') {
        this.container.appendChild(canvas);
      }
      this.renderer = renderer;
      this.canvas = canvas;
      this.mode = 'webgl';
      this._setupWorld();
      this._applyCameraPreset(this.cameraPreset);
      return true;
    } catch {
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
      if (renderer && typeof renderer.dispose === 'function') {
        try {
          renderer.dispose();
        } catch {
          /* ignore */
        }
      }
      return false;
    }
  }

  _setupWorld() {
    const scene = new THREE.Scene();
    this.scene = scene;
    this.skyColor = new THREE.Color(SCENE_COLORS.sky);
    scene.background = this.skyColor;
    scene.fog = new THREE.Fog(0xc2d5e0, 46, 112);

    const aspect = this._width / this._height;
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.1, 240);

    // Local high-resolution asset pack (async in browsers, clean no-op in Node).
    const assets = loadSceneAssets({
      renderer: this.renderer,
      onAssetLoaded: () => this._handleAssetLoaded(),
      onAssetError: () => this._handleAssetLoaded(),
    });
    this.assets = assets;
    this._assetsLoadedCount = Number(assets.loadedCount) || 0;
    this._assetsFailedCount = Number(assets.failedCount) || 0;
    this._assetsTotalCount = Number(assets.totalCount) || this._assetsTotalCount;
    if (assets && assets.ready && typeof assets.ready.then === 'function') {
      assets.ready
        .then(() => {
          if (this._disposed || this.mode !== 'webgl' || !this.scene) return;
          this._refreshEnvironmentFromAssets();
        })
        .catch(() => {
          /* asset load failures fall back to procedural materials */
        });
    }

    // Image-Based Lighting via PMREMGenerator + RoomEnvironment.
    this._setupEnvironmentLighting(scene);

    // Procedural fallback textures + shared material bindings for loaded assets.
    const plantTextures = {};
    for (const type of PIECE_TYPES) {
      plantTextures[type] = createPlantTexture(type);
    }
    const grassTexture = createGrassTexture({ repeatX: 9, repeatY: 7 });
    const woodTexture = createWoodTexture({ repeatX: 2, repeatY: 2 });
    registerSharedTextures({
      plantTextures,
      grassTexture,
      woodTexture,
      assets,
      bumpTextures: assets.bumpTextures || null,
    });

    // Three-point outdoor lighting: warm sun, sky/earth hemisphere, cool rim.
    this.hemiLight = new THREE.HemisphereLight(0xd4e4ef, 0x455939, 0.72);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 1.55);
    this.sunLight.position.set(18, 28, 16);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 28;
    this.sunLight.shadow.camera.bottom = -14;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.shadow.bias = -0.0004;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);
    this.sunLight.target.position.set(0, 4, 0);

    this.rimLight = new THREE.DirectionalLight(0xa8c4dc, 0.38);
    this.rimLight.position.set(-16, 14, -14);
    this.rimLight.castShadow = false;
    scene.add(this.rimLight);

    const ambient = new THREE.AmbientLight(0xffffff, 0.12);
    scene.add(ambient);

    // Elaborate 3D suburban backyard diorama (horizon, house, trees, shed).
    this._buildEnvironment(scene);

    // Ornate garden-planter Tetris well
    const wellGroup = createWellGroup();
    scene.add(wellGroup);
    this.wellGroup = wellGroup;
    this.boardGroup = wellGroup.userData.boardGroup;
    this.ghostGroup = wellGroup.userData.ghostGroup;
    this.activeGroup = wellGroup.userData.activeGroup;

    // Garden-rim defenders
    for (const def of DEFENDER_POSITIONS) {
      const group =
        def.kind === 'sunflower' ? createSunflowerDefender() : createPeashooterDefender();
      group.position.set(def.x, 0, def.z);
      scene.add(group);
      this.defenders.push({ group, kind: def.kind, lane: def.lane });
    }

    // Two last-chance lawnmowers beside the garden rim
    for (let i = 0; i < 2; i += 1) {
      const mower = createLawnmower();
      mower.scale.setScalar(0.85);
      const baseZ = i === 0 ? -4.85 : 4.85;
      mower.position.set(5.85, -0.55, baseZ);
      mower.userData.baseX = 5.85;
      mower.userData.baseZ = baseZ;
      scene.add(mower);
      this.lawnmowerMeshes.push(mower);
    }

    this.zombieGroup = new THREE.Group();
    this.zombieGroup.name = 'zombies';
    scene.add(this.zombieGroup);

    this.projectileGroup = new THREE.Group();
    this.projectileGroup.name = 'projectiles';
    scene.add(this.projectileGroup);

    this.particles = createParticleSystem(scene);
    this._rebuildSharedScene = true;
  }

  _setupEnvironmentLighting(scene) {
    this.environmentEnabled = false;
    this.environmentRT = null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnvironment = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnvironment, 0.04);
      this.environmentRT = envRT;
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.42;
      this.environmentEnabled = true;
      if (typeof roomEnvironment.dispose === 'function') roomEnvironment.dispose();
      if (typeof pmrem.dispose === 'function') pmrem.dispose();
    } catch {
      this.environmentEnabled = false;
    }
  }

  _buildEnvironment(scene) {
    if (this.environment || !scene) return;
    const environment = createBackyardEnvironment({
      textures: this.assets,
      scene,
    });
    this.environment = environment;
    this.horizonMesh = environment.horizonMesh || null;
    this.windowMaterials = Array.isArray(environment.windowMaterials)
      ? environment.windowMaterials
      : [];
    this.clouds = Array.isArray(environment.clouds) ? environment.clouds : [];
    this.sunOrb = environment.sunOrb || null;
    this.pollenSystem = environment.pollenSystem || null;
  }

  _refreshEnvironmentFromAssets() {
    if (!this.scene) return;
    if (this.environment && typeof this.environment.dispose === 'function') {
      try {
        this.environment.dispose();
      } catch {
        /* ignore environment rebuild disposal failures */
      }
    }
    this.environment = null;
    refreshSharedTextures();
    this._buildEnvironment(this.scene);
  }

  _handleAssetLoaded() {
    if (!this.assets) return;
    this._assetsLoadedCount = Number(this.assets.loadedCount) || 0;
    this._assetsFailedCount = Number(this.assets.failedCount) || 0;
    this._assetsTotalCount = Number(this.assets.totalCount) || this._assetsTotalCount;
    refreshSharedTextures();
  }

  _initFallback() {
    this.mode = 'fallback-2d';
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.canvas = null;
    this._ctx = null;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = this._width;
        canvas.height = this._height;
        canvas.dataset.renderer = 'fallback-2d';
        canvas.style.display = 'block';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        let ctx = null;
        try {
          ctx = canvas.getContext('2d');
        } catch {
          ctx = null;
        }
        if (this.container && typeof this.container.appendChild === 'function') {
          this.container.appendChild(canvas);
        }
        this.canvas = canvas;
        this._ctx = ctx;
      } catch {
        this.canvas = null;
        this._ctx = null;
      }
    }
    this.skyColor = new THREE.Color(SCENE_COLORS.sky);
  }

  // -------------------------------------------------------------------------
  // Camera presets
  // -------------------------------------------------------------------------

  _applyCameraPreset(name) {
    if (typeof name !== 'string' || !Object.hasOwn(CAMERA_PRESETS, name)) return false;
    const preset = CAMERA_PRESETS[name];
    if (!preset) return false;
    this.cameraPreset = name;
    if (this.mode === 'webgl' && this.camera) {
      this.camera.position.set(...preset.position);
      this.camera.lookAt(...preset.lookAt);
      this.camera.updateProjectionMatrix();
    }
    return true;
  }

  setCameraPreset(name) {
    if (typeof name !== 'string' || !Object.hasOwn(CAMERA_PRESETS, name)) {
      return this.cameraPreset;
    }
    this._applyCameraPreset(name);
    return this.cameraPreset;
  }

  cycleCameraPreset() {
    const index = CAMERA_PRESET_NAMES.indexOf(this.cameraPreset);
    const next = CAMERA_PRESET_NAMES[(index + 1) % CAMERA_PRESET_NAMES.length];
    return this.setCameraPreset(next);
  }

  getRendererInfo() {
    let canvasWidth = this._width;
    let canvasHeight = this._height;
    if (this.mode === 'webgl' && this.renderer && this.renderer.domElement) {
      canvasWidth = this.renderer.domElement.width;
      canvasHeight = this.renderer.domElement.height;
    } else if (this.canvas) {
      canvasWidth = this.canvas.width;
      canvasHeight = this.canvas.height;
    }
    return {
      mode: this.mode,
      cameraPreset: this.cameraPreset,
      canvasWidth,
      canvasHeight,
      environmentEnabled: Boolean(this.environmentEnabled),
      loadedAssetsCount: this._assetsLoadedCount,
      failedAssetsCount: this._assetsFailedCount,
      totalAssetsCount: this._assetsTotalCount,
      graphicsProfile: 'aaa-pbr',
    };
  }

  getAtmosphereHooks() {
    if (this.mode !== 'webgl' || !this.scene) {
      return {
        scene: null,
        skyColor: SCENE_COLORS.skyCss,
        sunLight: null,
        hemiLight: null,
        fog: null,
        wellGroup: null,
        horizonMaterial: null,
        windowMaterials: [],
      };
    }
    const self = this;
    return {
      scene: this.scene,
      skyColor: this.skyColor,
      sunLight: this.sunLight,
      hemiLight: this.hemiLight,
      fog: this.scene.fog,
      wellGroup: this.wellGroup,
      get horizonMaterial() {
        return self.environment && self.environment.horizonMesh
          ? self.environment.horizonMesh.material
          : null;
      },
      get windowMaterials() {
        return self.environment && Array.isArray(self.environment.windowMaterials)
          ? self.environment.windowMaterials
          : [];
      },
    };
  }

  resize(width, height) {
    const measured = this._measureViewport();
    const w = Math.max(1, Math.round(width || measured.width));
    const h = Math.max(1, Math.round(height || measured.height));
    this._width = w;
    this._height = h;
    if (this.mode === 'webgl' && this.renderer && this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    } else if (this.canvas) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  // -------------------------------------------------------------------------
  // Event-driven VFX
  // -------------------------------------------------------------------------

  handleEvent(type, payload = {}) {
    if (this.mode !== 'webgl') {
      if (type === 'explosion' || type === 'peaVolley' || type === 'freeze' || type === 'jalapenoBlast') {
        this._fallbackFlash = 1;
      }
      return;
    }
    if (!this.particles) return;
    const data = payload || {};

    switch (type) {
      case 'lineClear': {
        const rows = Array.isArray(data.rows) ? data.rows : [];
        for (const row of rows) {
          const { y } = cellToWorld(0, row);
          this.particles.plantBurst({ x: 0, y, z: 0.4 }, 14);
        }
        if (data.lines >= 4) {
          this.particles.explosion({ x: 0, y: 10, z: 0.4 }, 9);
        }
        break;
      }
      case 'peaVolley': {
        this._fireVolley(data);
        break;
      }
      case 'frostVolley':
      case 'freeze': {
        this.particles.spawnShockwave(
          { x: 0, y: 10, z: 0.5 },
          { color: 0x81d4fa, maxScale: 14, life: 0.8 },
        );
        this.particles.frostBurst({ x: 12, y: 1, z: 0 }, 20);
        break;
      }
      case 'explosion': {
        this.particles.explosion({ x: 0, y: 8, z: 0.5 }, 10);
        this.particles.explosion({ x: 12, y: 1, z: 0 }, 9);
        break;
      }
      case 'jalapenoBlast': {
        const lane = Number.isFinite(data.lane) ? data.lane : 2;
        this.particles.fireBurst({ x: 12, y: 1, z: laneToWorldZ(lane) }, 26);
        this.particles.spawnShockwave(
          { x: 12, y: 1, z: laneToWorldZ(lane) },
          { color: 0xff7043, maxScale: 7, life: 0.6 },
        );
        if (data.row >= 0) {
          const { y } = cellToWorld(0, data.row);
          this.particles.fireBurst({ x: 0, y, z: 0.4 }, 20);
        }
        break;
      }
      case 'lawnmowerTriggered': {
        this._triggerMowerAnimation();
        this.particles.spawnBurst({ x: 7, y: 0.3, z: 0 }, { type: 'dust', count: 18, speed: 3 });
        break;
      }
      case 'zombieDefeated': {
        const wx = zombieXToWorldX(Number.isFinite(data.x) ? data.x : 0.5);
        const wz = laneToWorldZ(Number.isFinite(data.lane) ? data.lane : 2);
        this.particles.plantBurst({ x: wx, y: 1, z: wz }, 12);
        break;
      }
      case 'hardDrop': {
        this.particles.spawnBurst(
          { x: 0, y: 1, z: 0.4 },
          { type: 'dust', count: 8, speed: 1.8 },
        );
        break;
      }
      case 'sunCollected':
      case 'skySun': {
        this.particles.sunBurst({ x: 14, y: 19, z: -13 }, 8);
        break;
      }
      case 'powerUpUsed': {
        this.particles.sunBurst({ x: 0, y: 18, z: 0.5 }, 10);
        break;
      }
      case 'tSpin': {
        this.particles.spawnBurst({ x: 0, y: 10, z: 0.5 }, { type: 'spark', count: 18, speed: 4 });
        break;
      }
      case 'perfectClear': {
        this.particles.spawnShockwave(
          { x: 0, y: 10, z: 0.5 },
          { color: 0xffd54f, maxScale: 12, life: 0.85 },
        );
        this.particles.sunBurst({ x: 0, y: 10, z: 0.5 }, 24);
        break;
      }
      default:
        break;
    }
  }

  _fireVolley(data = {}) {
    const kinds = data.mega
      ? ['cherry', 'fire']
      : Array.isArray(data.clearedTypes) && data.clearedTypes.includes('J')
        ? ['snow', 'pea']
        : ['pea'];
    const lanes =
      Array.isArray(data.targetLanes) && data.targetLanes.length > 0
        ? data.targetLanes
        : [1, 3];
    const count = data.mega ? 9 : Math.max(2, lanes.length * 2);

    for (let i = 0; i < count; i += 1) {
      const defender = this.defenders[i % this.defenders.length];
      if (!defender) continue;
      const lane = lanes[i % lanes.length];
      const from = new THREE.Vector3(defender.group.position.x + 0.7, 1.25, defender.group.position.z);
      const targetX = zombieXToWorldX(0.35 + (i % 4) * 0.1);
      const to = new THREE.Vector3(targetX, 0.95, laneToWorldZ(lane));
      const kind = kinds[i % kinds.length];
      this._spawnProjectile(from, to, kind);
      defender.group.userData.recoil = 1;
    }
  }

  _spawnProjectile(from, to, kind = 'pea') {
    if (!this.projectileGroup) return null;
    const mesh = createProjectileMesh(kind);
    mesh.position.copy(from);
    this.projectileGroup.add(mesh);
    const direction = new THREE.Vector3().subVectors(to, from);
    const distance = Math.max(0.5, direction.length());
    const speed = kind === 'fire' || kind === 'cherry' ? 24 : 19;
    direction.normalize().multiplyScalar(speed);
    const projectile = { mesh, velocity: direction, life: distance / speed + 0.15, kind };
    this.projectiles.push(projectile);
    return projectile;
  }

  _triggerMowerAnimation() {
    this._mowerAnim = { elapsed: 0, duration: 0.9 };
  }

  // -------------------------------------------------------------------------
  // Per-frame rendering
  // -------------------------------------------------------------------------

  render(snapshot = null, dtMs = 16) {
    if (this._disposed) return;
    const dtSeconds = Math.max(0, Math.min(0.1, (Number(dtMs) || 0) / 1000));
    this.time += dtSeconds;
    if (this.mode !== 'webgl') {
      if (this._fallbackFlash > 0) this._fallbackFlash = Math.max(0, this._fallbackFlash - dtSeconds * 2);
      this._renderFallback(snapshot);
      return;
    }
    if (!this.renderer || !this.scene || !this.camera) return;

    try {
      this._syncBoard(snapshot);
      this._syncActive(snapshot);
      this._syncGhost(snapshot);
      this._syncZombies(snapshot);
      this._syncLawnmowers(snapshot, dtSeconds);
      this._animateEnvironment(dtSeconds);
      this._updateProjectiles(dtSeconds);
      if (this.particles) this.particles.update(dtSeconds);
      this.renderer.render(this.scene, this.camera);
      this._renderFailures = 0;
    } catch (error) {
      // Never let a render failure crash the gameplay loop, but make it visible
      // and switch to the 2D fallback if the failure persists.
      this._reportRenderFailure(error);
    }
  }

  _reportRenderFailure(error) {
    this._renderFailures += 1;
    if (!this._renderErrorReported) {
      this._renderErrorReported = true;
      if (typeof this.options.onRenderError === 'function') {
        try {
          this.options.onRenderError(error);
        } catch (hookError) {
          console.error('[LawnScene] onRenderError callback threw.', hookError);
        }
      }
      console.error('[LawnScene] WebGL render failed; gameplay loop protected.', error);
    }
    if (this._renderFailures >= this._renderFailureThreshold) {
      console.error(
        `[LawnScene] WebGL render failed ${this._renderFailures} consecutive frames; switching to 2D fallback renderer.`,
      );
      this._switchToFallbackRenderer();
    }
  }

  _switchToFallbackRenderer() {
    if (this.mode !== 'webgl') return;
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    if (this.renderer && typeof this.renderer.dispose === 'function') {
      try {
        this.renderer.dispose();
      } catch {
        /* ignore dispose failures during fallback */
      }
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.canvas = null;
    this._renderFailures = 0;
    this._initFallback();
  }

  _syncBoard(snapshot) {
    const board = snapshot && Array.isArray(snapshot.board) ? snapshot.board : [];
    const wanted = new Map();
    for (let row = 0; row < Math.min(board.length, TOTAL_ROWS); row += 1) {
      const cells = board[row];
      if (!Array.isArray(cells)) continue;
      for (let col = 0; col < Math.min(cells.length, COLS); col += 1) {
        const cell = cells[col];
        if (cell && cell.type) wanted.set(`${row}:${col}`, cell.type);
      }
    }

    for (const [key, mesh] of [...this._boardBlocks.entries()]) {
      if (!wanted.has(key) || wanted.get(key) !== mesh.userData.type) {
        this.boardGroup.remove(mesh);
        this._boardBlocks.delete(key);
      }
    }

    for (const [key, type] of wanted.entries()) {
      if (this._boardBlocks.has(key)) continue;
      const [row, col] = key.split(':').map(Number);
      const mesh = createPlantBlockMesh(type);
      const { x, y } = cellToWorld(col, row);
      mesh.position.set(x, y, 0);
      this.boardGroup.add(mesh);
      this._boardBlocks.set(key, mesh);
    }
  }

  _syncActive(snapshot) {
    const active = snapshot && snapshot.active ? snapshot.active : null;
    const sig = active
      ? `${active.type}:${active.rotation}:${active.x}:${active.y}`
      : 'none';
    if (sig === this._activeSig) return;
    this._activeSig = sig;
    if (!this.activeGroup) return;
    while (this.activeGroup.children.length > 0) {
      this.activeGroup.remove(this.activeGroup.children[0]);
    }
    if (!active || !PLANTS[active.type]) return;
    const cells = getCells(active.type, active.rotation);
    for (const [cx, cy] of cells) {
      const col = active.x + cx;
      const row = active.y + cy;
      if (col < 0 || col >= COLS || row < 0 || row >= TOTAL_ROWS) continue;
      const mesh = createPlantBlockMesh(active.type);
      const { x, y } = cellToWorld(col, row);
      mesh.position.set(x, y, 0.02);
      this.activeGroup.add(mesh);
    }
  }

  _syncGhost(snapshot) {
    const active = snapshot && snapshot.active ? snapshot.active : null;
    const ghostY = snapshot ? snapshot.ghostY : null;
    const hasGhost = active && Number.isFinite(ghostY);
    const sig = hasGhost
      ? `${active.type}:${active.rotation}:${active.x}:${ghostY}`
      : 'none';
    if (sig === this._ghostSig) return;
    this._ghostSig = sig;
    if (!this.ghostGroup) return;
    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    if (!hasGhost || !PLANTS[active.type]) return;
    const cells = getCells(active.type, active.rotation);
    for (const [cx, cy] of cells) {
      const col = active.x + cx;
      const row = ghostY + cy;
      if (col < 0 || col >= COLS || row < 0 || row >= TOTAL_ROWS) continue;
      const mesh = createGhostBlockMesh(active.type);
      const { x, y } = cellToWorld(col, row);
      mesh.position.set(x, y, -0.05);
      this.ghostGroup.add(mesh);
    }
  }

  _syncZombies(snapshot) {
    const list = snapshot && Array.isArray(snapshot.zombies) ? snapshot.zombies : [];
    const seen = new Set();

    for (const zombie of list) {
      const key = String(zombie.id);
      seen.add(key);
      let visual = this._zombieVisuals.get(key);
      if (!visual) {
        visual = createZombieVisual(zombie.type);
        this._zombieVisuals.set(key, visual);
        this.zombieGroup.add(visual);
      }
      const wx = zombieXToWorldX(Number.isFinite(zombie.x) ? zombie.x : 1);
      const wz = laneToWorldZ(Number.isFinite(zombie.lane) ? zombie.lane : 0);
      visual.position.set(wx, -0.55, wz);

      const chilled = Boolean(zombie.chilled || zombie.chillTimer > 0);
      setZombieChilled(visual, chilled);
      updateZombieHpBar(visual, zombie.hp, zombie.maxHp);

      const data = visual.userData;
      const freq = chilled ? 3.5 : 7.5;
      const phase = this.time * freq + (data.walkPhase || 0);
      const swing = Math.sin(phase);
      const bob = Math.abs(Math.sin(phase)) * 0.12;
      if (data.body) {
        data.body.position.y = bob;
        data.body.rotation.z = (chilled ? -0.05 : -0.11) + swing * 0.025;
      }
      if (data.armLeft) data.armLeft.rotation.x = swing * 0.55;
      if (data.armRight) data.armRight.rotation.x = -swing * 0.55;
      if (data.legLeft) data.legLeft.rotation.x = swing * 0.45;
      if (data.legRight) data.legRight.rotation.x = -swing * 0.45;
      const flag = data.hat && data.hat.userData && data.hat.userData.flag;
      if (flag) flag.rotation.y = Math.sin(this.time * 9) * 0.4;

      // Keep the floating HP bar facing the camera's +z view.
      if (data.hpGroup) {
        data.hpGroup.position.y = 2.28 + bob;
        data.hpGroup.visible = zombie.hp < zombie.maxHp || data.type !== 'basic';
      }
    }

    for (const [key, visual] of [...this._zombieVisuals.entries()]) {
      if (seen.has(key)) continue;
      this.zombieGroup.remove(visual);
      disposeObject3D(visual);
      this._zombieVisuals.delete(key);
    }
  }

  _syncLawnmowers(snapshot, dtSeconds) {
    const count = snapshot && Number.isFinite(snapshot.lawnmowers) ? snapshot.lawnmowers : 2;
    let animProgress = 0;
    if (this._mowerAnim) {
      this._mowerAnim.elapsed += dtSeconds;
      animProgress = Math.min(1, this._mowerAnim.elapsed / this._mowerAnim.duration);
      if (this._mowerAnim.elapsed >= this._mowerAnim.duration) this._mowerAnim = null;
    }
    const justUsedIndex = Math.max(0, Math.min(1, count));
    this.lawnmowerMeshes.forEach((mower, index) => {
      const baseX = mower.userData.baseX ?? 5.85;
      const baseZ = mower.userData.baseZ ?? 0;
      const isSliding = animProgress > 0 && index === justUsedIndex && animProgress < 1;
      if (isSliding) {
        mower.visible = true;
        mower.position.x = baseX + animProgress * 12.5;
        mower.position.z = baseZ * (1 - animProgress * 0.5);
        mower.rotation.z = Math.sin(animProgress * 22) * 0.04;
      } else {
        mower.visible = index < count;
        mower.position.x = baseX;
        mower.position.z = baseZ;
        mower.rotation.z = 0;
      }
    });
  }

  _animateEnvironment(dtSeconds) {
    if (this.sunOrb) {
      this.sunOrb.rotation.z += dtSeconds * 0.12;
      const pulse = 1 + Math.sin(this.time * 1.4) * 0.035;
      this.sunOrb.scale.setScalar(pulse);
    }
    for (const cloud of this.clouds) {
      cloud.position.x += (cloud.userData.driftSpeed || 0.25) * dtSeconds;
      if (cloud.position.x > 30) cloud.position.x = -26;
    }
    if (
      this.pollenSystem &&
      this.pollenSystem.userData &&
      typeof this.pollenSystem.userData.update === 'function'
    ) {
      this.pollenSystem.userData.update(this.time);
    }
    for (const defender of this.defenders) {
      const data = defender.group.userData;
      const bob = Math.sin(this.time * 2 + (data.bobPhase || 0)) * 0.06;
      defender.group.position.y = bob;
      data.recoil = Math.max(0, (data.recoil || 0) - dtSeconds * 4.5);
      if (data.headGroup) {
        data.headGroup.position.x = -(data.recoil || 0) * 0.16;
        data.headGroup.rotation.z = Math.sin(this.time * 1.6 + (data.bobPhase || 0)) * 0.05;
      }
    }
  }

  _updateProjectiles(dtSeconds) {
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      p.life -= dtSeconds;
      p.mesh.position.addScaledVector(p.velocity, dtSeconds);
      p.mesh.rotation.x += dtSeconds * 7;
      p.mesh.rotation.y += dtSeconds * 5;
      if (p.life <= 0) {
        this.projectileGroup.remove(p.mesh);
        disposeObject3D(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2D fallback renderer
  // -------------------------------------------------------------------------

  _renderFallback(snapshot) {
    const canvas = this.canvas;
    const ctx = this._ctx;
    if (!canvas || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;

    try {
      // Sky + lawn backdrop
      const skyGradient = ctx.createLinearGradient(0, 0, 0, h);
      skyGradient.addColorStop(0, '#8faec4');
      skyGradient.addColorStop(0.45, '#c2d5e0');
      skyGradient.addColorStop(0.46, '#8fa87a');
      skyGradient.addColorStop(1, '#6d855a');
      ctx.fillStyle = skyGradient;
      ctx.fillRect(0, 0, w, h);

      // Checkered lawn bands
      const horizon = h * 0.46;
      const tile = Math.max(24, w / 24);
      for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 24; col += 1) {
          if ((row + col) % 2 === 0) continue;
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(col * tile, horizon + row * ((h - horizon) / 8), tile, (h - horizon) / 8);
        }
      }

      // Sun orb
      ctx.fillStyle = 'rgba(255, 228, 176, 0.9)';
      ctx.beginPath();
      ctx.arc(w * 0.86, h * 0.13, Math.min(w, h) * 0.055, 0, Math.PI * 2);
      ctx.fill();

      // House facade on left
      ctx.fillStyle = '#dad4c6';
      ctx.fillRect(w * 0.04, h * 0.3, w * 0.17, h * 0.5);
      ctx.fillStyle = '#4b3c35';
      ctx.fillRect(w * 0.03, h * 0.26, w * 0.19, h * 0.06);
      ctx.fillStyle = '#a66c3c';
      ctx.fillRect(w * 0.02, h * 0.8, w * 0.21, h * 0.1);
      for (let i = 0; i < 6; i += 1) {
        ctx.fillStyle = i % 2 === 0 ? '#8e3b34' : '#e3dac8';
        ctx.fillRect(w * 0.05 + i * (w * 0.025), h * 0.36, w * 0.025, h * 0.05);
      }

      // Fence behind well
      ctx.fillStyle = '#9c6b3c';
      for (let x = w * 0.25; x < w * 0.52; x += 14) {
        ctx.fillRect(x, h * 0.22, 7, h * 0.16);
      }
      ctx.fillRect(w * 0.24, h * 0.27, w * 0.29, 4);
      ctx.fillRect(w * 0.24, h * 0.32, w * 0.29, 4);

      // Tetris well
      const wellX = w * 0.29;
      const wellY = h * 0.16;
      const cellW = Math.min(w * 0.029, h * 0.034);
      const cellH = (h * 0.72) / VISIBLE_ROWS;
      const bw = cellW * COLS;
      const bh = cellH * VISIBLE_ROWS;
      const wellCenterX = w * 0.38;
      const wx0 = wellCenterX - bw / 2;

      ctx.fillStyle = '#3a3028';
      ctx.fillRect(wx0 - 8, wellY - 8, bw + 16, bh + 16);
      ctx.strokeStyle = '#8a6a4e';
      ctx.lineWidth = 8;
      ctx.strokeRect(wx0 - 8, wellY - 8, bw + 16, bh + 16);
      ctx.strokeStyle = 'rgba(143, 138, 110, 0.22)';
      ctx.lineWidth = 1;
      for (let c = 0; c <= COLS; c += 1) {
        ctx.beginPath();
        ctx.moveTo(wx0 + c * cellW, wellY);
        ctx.lineTo(wx0 + c * cellW, wellY + bh);
        ctx.stroke();
      }
      for (let r = 0; r <= VISIBLE_ROWS; r += 1) {
        ctx.beginPath();
        ctx.moveTo(wx0, wellY + r * cellH);
        ctx.lineTo(wx0 + bw, wellY + r * cellH);
        ctx.stroke();
      }

      const drawBlock = (col, row, type, alpha = 1, stroke = false) => {
        const visibleRow = row - BUFFER_ROWS;
        if (visibleRow < 0 || visibleRow >= VISIBLE_ROWS) return;
        const palette = PLANT_PALETTES[type] || PLANT_PALETTES.I;
        const x = wx0 + col * cellW + 1;
        const y = wellY + visibleRow * cellH + 1;
        ctx.globalAlpha = alpha;
        if (stroke) {
          ctx.strokeStyle = palette.color;
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, cellW - 2, cellH - 2);
          ctx.globalAlpha = 1;
          return;
        }
        ctx.fillStyle = palette.color;
        ctx.fillRect(x, y, cellW - 2, cellH - 2);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(x + 3, y + 3, Math.max(2, (cellW - 2) * 0.25), 3);
        ctx.globalAlpha = 1;
      };

      const board = snapshot && Array.isArray(snapshot.board) ? snapshot.board : [];
      for (let row = 0; row < Math.min(board.length, TOTAL_ROWS); row += 1) {
        const cells = board[row];
        if (!Array.isArray(cells)) continue;
        for (let col = 0; col < Math.min(cells.length, COLS); col += 1) {
          const cell = cells[col];
          if (cell && cell.type) drawBlock(col, row, cell.type);
        }
      }

      const active = snapshot && snapshot.active ? snapshot.active : null;
      if (active && PLANTS[active.type]) {
        const ghostY = snapshot.ghostY;
        if (Number.isFinite(ghostY)) {
          for (const [cx, cy] of getCells(active.type, active.rotation)) {
            drawBlock(active.x + cx, ghostY + cy, active.type, 0.35, true);
          }
        }
        for (const [cx, cy] of getCells(active.type, active.rotation)) {
          drawBlock(active.x + cx, active.y + cy, active.type);
        }
      }

      // Zombie approach lawn lanes
      const lanesLeft = w * 0.56;
      const lanesRight = w * 0.96;
      const zombies = snapshot && Array.isArray(snapshot.zombies) ? snapshot.zombies : [];
      for (let lane = 0; lane < LANES; lane += 1) {
        const zy = h * 0.32 + lane * (h * 0.11);
        ctx.fillStyle = lane % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
        ctx.fillRect(lanesLeft, zy - h * 0.045, lanesRight - lanesLeft, h * 0.09);
      }
      for (const zombie of zombies) {
        const ex = Math.max(0, Math.min(1.2, Number.isFinite(zombie.x) ? zombie.x : 1));
        const zx = lanesLeft + ex * (lanesRight - lanesLeft);
        const zy = h * 0.32 + (Number.isFinite(zombie.lane) ? zombie.lane : 0) * (h * 0.11);
        const chilled = Boolean(zombie.chilled || zombie.chillTimer > 0);
        const bodyColor = chilled ? '#8fb8cc' : '#54483e';
        const skinColor = chilled ? '#b7d4e0' : '#7e8f71';
        ctx.fillStyle = bodyColor;
        ctx.fillRect(zx - 10, zy - 20, 20, 30);
        ctx.fillStyle = skinColor;
        ctx.beginPath();
        ctx.arc(zx, zy - 28, 10, 0, Math.PI * 2);
        ctx.fill();
        if (zombie.type === 'conehead') {
          ctx.fillStyle = '#b86228';
          ctx.beginPath();
          ctx.moveTo(zx, zy - 48);
          ctx.lineTo(zx - 10, zy - 34);
          ctx.lineTo(zx + 10, zy - 34);
          ctx.closePath();
          ctx.fill();
        } else if (zombie.type === 'buckethead') {
          ctx.fillStyle = '#8c979e';
          ctx.fillRect(zx - 11, zy - 44, 22, 14);
        } else if (zombie.type === 'flag') {
          ctx.fillStyle = '#a43b36';
          ctx.fillRect(zx + 8, zy - 46, 18, 12);
          ctx.fillRect(zx + 6, zy - 52, 3, 34);
        }
        if (Number.isFinite(zombie.hp) && Number.isFinite(zombie.maxHp)) {
          const ratio = Math.max(0, Math.min(1, zombie.hp / zombie.maxHp));
          ctx.fillStyle = '#1a1a1a';
          ctx.fillRect(zx - 16, zy - 54, 32, 5);
          ctx.fillStyle = chilled ? '#6ea9c4' : ratio > 0.5 ? '#7fae5a' : '#a43b36';
          ctx.fillRect(zx - 15, zy - 53, 30 * ratio, 3);
        }
      }

      // Garden rim defenders
      const defPositions = [0.25, 0.5, 0.75];
      defPositions.forEach((t, i) => {
        const dx = w * 0.53;
        const dy = h * 0.32 + t * h * 0.44;
        ctx.fillStyle = i === 1 ? '#6d4527' : '#54874b';
        ctx.beginPath();
        ctx.arc(dx, dy, Math.min(w, h) * 0.024, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = i === 1 ? '#c99c3c' : '#365c33';
        ctx.beginPath();
        ctx.arc(dx - 3, dy - 5, Math.min(w, h) * 0.017, 0, Math.PI * 2);
        ctx.fill();
      });

      // Lawnmowers
      const mowerCount = snapshot && Number.isFinite(snapshot.lawnmowers) ? snapshot.lawnmowers : 2;
      for (let i = 0; i < Math.min(2, mowerCount); i += 1) {
        ctx.fillStyle = '#9c3832';
        ctx.fillRect(w * 0.51, h * (0.27 + i * 0.48), w * 0.035, h * 0.04);
        ctx.fillStyle = '#212121';
        ctx.beginPath();
        ctx.arc(w * 0.515, h * (0.275 + i * 0.48), 4, 0, Math.PI * 2);
        ctx.arc(w * 0.54, h * (0.275 + i * 0.48), 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hit / explosion flash
      if (this._fallbackFlash > 0) {
        ctx.fillStyle = `rgba(255, 235, 160, ${this._fallbackFlash * 0.35})`;
        ctx.fillRect(0, 0, w, h);
      }
    } catch {
      // A fallback drawing failure must never break the app.
    }
  }

  dispose() {
    this._disposed = true;
    for (const off of this._listeners) {
      try {
        off();
      } catch {
        /* ignore */
      }
    }
    this._listeners = [];
    if (this.particles) {
      this.particles.dispose();
      this.particles = null;
    }
    if (this.environment && typeof this.environment.dispose === 'function') {
      try {
        this.environment.dispose();
      } catch {
        /* ignore */
      }
      this.environment = null;
    }
    if (this.environmentRT && typeof this.environmentRT.dispose === 'function') {
      try {
        this.environmentRT.dispose();
      } catch {
        /* ignore */
      }
      this.environmentRT = null;
    }
    if (this.assets) {
      disposeSceneAssets(this.assets);
      this.assets = null;
    }
    if (this.mode === 'webgl' && this.renderer) {
      try {
        this.renderer.dispose();
      } catch {
        /* ignore */
      }
    }
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    this._boardBlocks.clear();
    this._zombieVisuals.clear();
  }
}

export function createLawnScene(container, options = {}) {
  return new LawnScene(container, options);
}
