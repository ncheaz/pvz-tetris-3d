// Dynamic Three.js Day -> Sunset -> Foggy Night atmosphere controller.
// Attaches to the hooks exposed by LawnScene#getAtmosphereHooks() and remains
// a safe no-op tracker when the scene is unavailable (2D fallback / Node).

import * as THREE from 'three';
import {
  ATMOSPHERE_PHASES,
  getAtmospherePhase,
  getAtmospherePhaseForWave,
} from '../modes/modeRegistry.js';

const DEFAULT_TRANSITION_SECONDS = 0.85;
const FIREFLY_COUNT = 28;
const HORIZON_FALLBACK_HEX = 0x9ab9cf;
const PUMPKIN_POSITIONS = Object.freeze([
  Object.freeze({ x: -5.8, z: 1.4 }),
  Object.freeze({ x: 5.6, z: 2.6 }),
]);

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function smoothstep(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finiteOr(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function createAtmosphereSample(phase) {
  return {
    sky: new THREE.Color(phase.skyHex),
    fog: new THREE.Color(phase.fogHex),
    fogNear: phase.fogNear,
    fogFar: phase.fogFar,
    sun: new THREE.Color(phase.sunHex),
    sunIntensity: phase.sunIntensity,
    hemiSky: new THREE.Color(phase.hemiSkyHex),
    hemiGround: new THREE.Color(phase.hemiGroundHex),
    hemiIntensity: phase.hemiIntensity,
    nightFactor: phase.nightFactor,
    horizonTint: new THREE.Color(
      phase.horizonTintHex === undefined ? 0xffffff : phase.horizonTintHex,
    ),
    windowGlow: finiteOr(phase.windowGlow, 0),
  };
}

function copySample(dest, src) {
  dest.sky.copy(src.sky);
  dest.fog.copy(src.fog);
  dest.fogNear = src.fogNear;
  dest.fogFar = src.fogFar;
  dest.sun.copy(src.sun);
  dest.sunIntensity = src.sunIntensity;
  dest.hemiSky.copy(src.hemiSky);
  dest.hemiGround.copy(src.hemiGround);
  dest.hemiIntensity = src.hemiIntensity;
  dest.nightFactor = src.nightFactor;
  dest.horizonTint.copy(src.horizonTint);
  dest.windowGlow = src.windowGlow;
}

function lerpSample(dest, from, to, t) {
  dest.sky.copy(from.sky).lerp(to.sky, t);
  dest.fog.copy(from.fog).lerp(to.fog, t);
  dest.fogNear = from.fogNear + (to.fogNear - from.fogNear) * t;
  dest.fogFar = from.fogFar + (to.fogFar - from.fogFar) * t;
  dest.sun.copy(from.sun).lerp(to.sun, t);
  dest.sunIntensity = from.sunIntensity + (to.sunIntensity - from.sunIntensity) * t;
  dest.hemiSky.copy(from.hemiSky).lerp(to.hemiSky, t);
  dest.hemiGround.copy(from.hemiGround).lerp(to.hemiGround, t);
  dest.hemiIntensity = from.hemiIntensity + (to.hemiIntensity - from.hemiIntensity) * t;
  dest.nightFactor = from.nightFactor + (to.nightFactor - from.nightFactor) * t;
  dest.horizonTint.copy(from.horizonTint).lerp(to.horizonTint, t);
  dest.windowGlow = from.windowGlow + (to.windowGlow - from.windowGlow) * t;
}

function disposeGroup(root) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  root.traverse((node) => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.material) {
      if (Array.isArray(node.material)) {
        for (const mat of node.material) materials.add(mat);
      } else {
        materials.add(node.material);
      }
    }
  });
  for (const geometry of geometries) {
    if (geometry && typeof geometry.dispose === 'function') geometry.dispose();
  }
  for (const material of materials) {
    if (material && typeof material.dispose === 'function') material.dispose();
  }
}

export class DayNightCycle {
  constructor({ atmosphereHooks = null, transitionDuration = DEFAULT_TRANSITION_SECONDS } = {}) {
    this.hooks = atmosphereHooks && typeof atmosphereHooks === 'object' ? atmosphereHooks : {};
    this.scene = this.hooks.scene && typeof this.hooks.scene === 'object' ? this.hooks.scene : null;
    this.transitionDuration =
      Number.isFinite(Number(transitionDuration)) && Number(transitionDuration) >= 0
        ? Number(transitionDuration)
        : DEFAULT_TRANSITION_SECONDS;

    const initialPhase = ATMOSPHERE_PHASES.day;
    this.currentPhase = initialPhase.id;
    this.targetPhase = initialPhase.id;
    this.phase = initialPhase.id;
    this._targetMeta = initialPhase;

    this._from = createAtmosphereSample(initialPhase);
    this._to = createAtmosphereSample(initialPhase);
    this._current = createAtmosphereSample(initialPhase);
    this._transitionElapsed = this.transitionDuration;
    this.time = 0;

    this._skyColor = new THREE.Color(initialPhase.skyHex);
    if (this.hooks.skyColor && this.hooks.skyColor.isColor) {
      this._skyColor.copy(this.hooks.skyColor);
    }

    this.nightPropsGroup = null;
    this.pumpkins = [];
    this.fireflies = [];
    this._fireflyMaterial = null;
    this._disposed = false;

    if (this.scene && typeof this.scene.add === 'function') {
      this._buildNightProps();
    }
    this._applyAtmosphere();
    this._updateNightProps(0);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  update(wave, dtMs = 16) {
    if (typeof wave === 'string') {
      return this.setPhase(wave);
    }
    const nextPhaseId = getAtmospherePhaseForWave(wave);
    const dt = Number.isFinite(Number(dtMs)) ? Math.max(0, Number(dtMs)) : 16;
    this._beginTransition(nextPhaseId, dt === 0 ? { advanceOnly: true } : {});
    this._advance(dt);
    return this.getState();
  }

  setPhase(phaseId, { immediate = false } = {}) {
    const phase = getAtmospherePhase(phaseId);
    this._beginTransition(phase.id, { immediate });
    if (immediate) {
      this._advance(0);
    } else {
      this._applyAtmosphere();
      this._updateNightProps(0);
    }
    return this.getState();
  }

  getState() {
    const meta = ATMOSPHERE_PHASES[this.targetPhase] || ATMOSPHERE_PHASES.day;
    return {
      phase: meta.id,
      label: meta.label,
      icon: meta.icon,
      nightFactor: this._current.nightFactor,
    };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this.nightPropsGroup) {
      if (this.scene && typeof this.scene.remove === 'function') {
        this.scene.remove(this.nightPropsGroup);
      } else if (this.nightPropsGroup.parent && typeof this.nightPropsGroup.parent.remove === 'function') {
        this.nightPropsGroup.parent.remove(this.nightPropsGroup);
      }
      disposeGroup(this.nightPropsGroup);
      this.nightPropsGroup = null;
    }
    this.pumpkins = [];
    this.fireflies = [];
    this._fireflyMaterial = null;
  }

  // -------------------------------------------------------------------------
  // Transition state
  // -------------------------------------------------------------------------

  _beginTransition(nextPhaseId, { immediate = false } = {}) {
    const meta = ATMOSPHERE_PHASES[nextPhaseId] || ATMOSPHERE_PHASES.day;
    const changed = meta.id !== this.targetPhase;
    this.targetPhase = meta.id;
    this.currentPhase = meta.id;
    this.phase = meta.id;
    this._targetMeta = meta;

    if (!changed && !immediate) return;
    if (changed) {
      copySample(this._from, this._current);
      this._to = createAtmosphereSample(meta);
      this._transitionElapsed = 0;
    }
    if (immediate || this.transitionDuration <= 0) {
      copySample(this._current, this._to);
      copySample(this._from, this._current);
      this._transitionElapsed = this.transitionDuration;
    }
  }

  _advance(dtMs) {
    const dtSeconds = Math.max(0, Math.min(0.5, (Number(dtMs) || 0) / 1000));
    this.time += dtSeconds;
    if (this.transitionDuration > 0) {
      this._transitionElapsed = Math.min(
        this.transitionDuration,
        this._transitionElapsed + dtSeconds,
      );
    }
    const t =
      this.transitionDuration <= 0
        ? 1
        : smoothstep(this._transitionElapsed / this.transitionDuration);
    lerpSample(this._current, this._from, this._to, t);
    this._applyAtmosphere();
    this._updateNightProps(dtSeconds);
  }

  // -------------------------------------------------------------------------
  // Apply interpolated palette to Three.js scene hooks
  // -------------------------------------------------------------------------

  _applyAtmosphere() {
    const hooks = this.hooks || {};
    const sample = this._current;
    const scene = this.scene;

    if (hooks.skyColor && hooks.skyColor.isColor) {
      hooks.skyColor.copy(sample.sky);
    }
    if (scene) {
      if (scene.background && scene.background.isColor) {
        scene.background.copy(sample.sky);
      } else if (scene.background === null || scene.background === undefined) {
        this._skyColor.copy(sample.sky);
        scene.background = this._skyColor;
      }
    }

    const fog = hooks.fog || (scene ? scene.fog : null);
    if (fog) {
      if (fog.color && fog.color.isColor) fog.color.copy(sample.fog);
      if (typeof fog.near === 'number') fog.near = sample.fogNear;
      if (typeof fog.far === 'number') fog.far = sample.fogFar;
    }

    const sun = hooks.sunLight;
    if (sun) {
      if (sun.color && sun.color.isColor) sun.color.copy(sample.sun);
      if (typeof sun.intensity === 'number') sun.intensity = sample.sunIntensity;
    }

    const hemi = hooks.hemiLight;
    if (hemi) {
      if (hemi.color && hemi.color.isColor) hemi.color.copy(sample.hemiSky);
      if (hemi.groundColor && hemi.groundColor.isColor) {
        hemi.groundColor.copy(sample.hemiGround);
      }
      if (typeof hemi.intensity === 'number') hemi.intensity = sample.hemiIntensity;
    }

    // Curved panoramic horizon tint (null-safe in headless/fallback mode).
    // When no panoramic texture map is attached yet (loading/fallback), tint
    // the muted sky fallback base color instead of washing the dome to white.
    const horizonMaterial = hooks.horizonMaterial;
    if (horizonMaterial && horizonMaterial.color && horizonMaterial.color.isColor) {
      if (horizonMaterial.map) {
        horizonMaterial.color.copy(sample.horizonTint);
      } else {
        horizonMaterial.color.setHex(HORIZON_FALLBACK_HEX).multiply(sample.horizonTint);
      }
    }

    // Warm house & garden-shed window/lantern glow ramps up at Sunset/Night.
    const windowMaterials = hooks.windowMaterials;
    if (windowMaterials) {
      const applyGlow = (material) => {
        if (!material) return;
        if (typeof material.emissiveIntensity === 'number') {
          material.emissiveIntensity = sample.windowGlow;
        }
      };
      if (Array.isArray(windowMaterials)) {
        for (const material of windowMaterials) applyGlow(material);
      } else {
        applyGlow(windowMaterials);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Night props: carved glowing jack-o'-lantern pumpkins + drifting fireflies
  // -------------------------------------------------------------------------

  _buildNightProps() {
    const group = new THREE.Group();
    group.name = 'night-props';
    this.nightPropsGroup = group;

    // Shared firefly geometry/material; each firefly is a tiny glowing orb.
    const fireflyGeometry = new THREE.SphereGeometry(0.085, 8, 6);
    const fireflyMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff59d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    fireflyMaterial.userData.kind = 'firefly-material';
    this._fireflyMaterial = fireflyMaterial;

    const random = createSeededRandom(0x1a2b3c4d);
    for (let i = 0; i < FIREFLY_COUNT; i += 1) {
      const mesh = new THREE.Mesh(fireflyGeometry, fireflyMaterial);
      // Drift over the backyard lawn and zombie approach, above the props.
      const baseX = -3 + random() * 23;
      const baseY = 1.4 + random() * 8.5;
      const baseZ = -7 + random() * 14;
      mesh.position.set(baseX, baseY, baseZ);
      mesh.scale.setScalar(0.9);
      mesh.visible = false;
      mesh.userData = {
        kind: 'firefly',
        baseX,
        baseY,
        baseZ,
        driftPhase: random() * Math.PI * 2,
        driftSpeed: 0.6 + random() * 0.9,
        bobAmplitude: 0.25 + random() * 0.45,
      };
      group.add(mesh);
      this.fireflies.push(mesh);
    }

    const bodyGeometry = new THREE.SphereGeometry(0.62, 16, 12);
    const stemGeometry = new THREE.CylinderGeometry(0.09, 0.12, 0.32, 8);
    const faceGeometry = new THREE.BoxGeometry(0.13, 0.13, 0.06);
    const mouthGeometry = new THREE.BoxGeometry(0.34, 0.09, 0.06);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xf57c1a,
      emissive: 0xb83a00,
      emissiveIntensity: 0.25,
      roughness: 0.72,
      metalness: 0.02,
    });
    const stemMaterial = new THREE.MeshStandardMaterial({
      color: 0x3d6b2a,
      roughness: 0.85,
      metalness: 0,
    });
    const faceMaterial = new THREE.MeshStandardMaterial({
      color: 0xffd54f,
      emissive: 0xffa000,
      emissiveIntensity: 0.6,
      roughness: 0.4,
      metalness: 0,
    });

    PUMPKIN_POSITIONS.forEach((position, index) => {
      const pumpkin = new THREE.Group();
      pumpkin.name = `jack-o-lantern-${index + 1}`;
      pumpkin.position.set(position.x, -0.18, position.z);

      const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
      body.scale.set(1, 0.82, 1);
      body.castShadow = true;
      body.receiveShadow = true;
      pumpkin.add(body);

      const stem = new THREE.Mesh(stemGeometry, stemMaterial);
      stem.position.y = 0.56;
      stem.rotation.z = index === 0 ? -0.18 : 0.14;
      pumpkin.add(stem);

      // Carved glowing eyes and mouth on the camera-facing (+z) side.
      const leftEye = new THREE.Mesh(faceGeometry, faceMaterial);
      leftEye.position.set(-0.2, 0.12, 0.54);
      leftEye.rotation.z = Math.PI / 4;
      pumpkin.add(leftEye);

      const rightEye = new THREE.Mesh(faceGeometry, faceMaterial);
      rightEye.position.set(0.2, 0.12, 0.54);
      rightEye.rotation.z = Math.PI / 4;
      pumpkin.add(rightEye);

      const mouth = new THREE.Mesh(mouthGeometry, faceMaterial);
      mouth.position.set(0, -0.2, 0.54);
      pumpkin.add(mouth);

      const light = new THREE.PointLight(0xff9d3d, 0, 9.5, 2);
      light.position.set(0, 0.75, 0.35);
      light.name = `jack-o-lantern-light-${index + 1}`;
      pumpkin.add(light);

      pumpkin.userData = {
        kind: 'jack-o-lantern',
        light,
        body,
        faceMaterial,
        bodyMaterial,
        flickerPhase: index * 2.1 + 0.4,
      };
      group.add(pumpkin);
      this.pumpkins.push(pumpkin);
    });

    this.scene.add(group);
  }

  _updateNightProps(dtSeconds) {
    if (!this.nightPropsGroup) return;
    const nightFactor = clamp01(this._current.nightFactor);

    for (const pumpkin of this.pumpkins) {
      const data = pumpkin.userData || {};
      const flicker =
        0.82 + Math.sin(this.time * 9.5 + (data.flickerPhase || 0)) * 0.12 +
        Math.sin(this.time * 17.3 + (data.flickerPhase || 0) * 1.7) * 0.06;
      const light = data.light;
      if (light) {
        const glow = clamp01((nightFactor - 0.05) / 0.95);
        light.intensity = glow * 2.6 * flicker;
      }
      const faceMaterial = data.faceMaterial;
      if (faceMaterial) {
        faceMaterial.emissiveIntensity = 0.55 + nightFactor * 2.4 * flicker;
      }
      const bodyMaterial = data.bodyMaterial;
      if (bodyMaterial) {
        bodyMaterial.emissiveIntensity = 0.15 + nightFactor * 0.75 * flicker;
      }
    }

    const fireflyFactor = clamp01((nightFactor - 0.15) / 0.6);
    const fireflyMaterial = this._fireflyMaterial;
    if (fireflyMaterial) {
      fireflyMaterial.opacity = fireflyFactor * 0.95;
    }
    for (const mesh of this.fireflies) {
      const data = mesh.userData || {};
      const drift = this.time * (data.driftSpeed || 0.8);
      mesh.position.x =
        (data.baseX || 0) + Math.sin(drift + (data.driftPhase || 0)) * 1.6;
      mesh.position.y =
        (data.baseY || 0) +
        Math.sin(drift * 1.4 + (data.driftPhase || 0) * 0.7) *
          (data.bobAmplitude || 0.35);
      mesh.position.z =
        (data.baseZ || 0) + Math.cos(drift * 0.8 + (data.driftPhase || 0)) * 1.1;
      const pulse = 0.72 + Math.sin(this.time * 5.2 + (data.driftPhase || 0)) * 0.28;
      mesh.scale.setScalar((0.55 + fireflyFactor * 0.75) * pulse);
      mesh.visible = fireflyFactor > 0.01;
    }
  }
}

export function createDayNightCycle(options = {}) {
  return new DayNightCycle(options);
}

export { FIREFLY_COUNT, PUMPKIN_POSITIONS };
