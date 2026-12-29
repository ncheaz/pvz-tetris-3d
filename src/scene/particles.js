// Lightweight 3D particle burst system for Lawnfall's PvZ VFX:
// sun orbs, leaves/soil, fireballs, frost flakes, sparks, and shockwaves.

import * as THREE from 'three';

const MAX_PARTICLES = 320;

export const PARTICLE_PRESETS = Object.freeze({
  sun: Object.freeze({ color: 0xe0b85c, size: 0.16, speed: 2.2, life: 0.85, gravity: -1.4, shape: 'sphere' }),
  leaf: Object.freeze({ color: 0x7a9a62, size: 0.14, speed: 2.8, life: 0.75, gravity: 5.5, shape: 'box' }),
  soil: Object.freeze({ color: 0x66503f, size: 0.12, speed: 2.4, life: 0.7, gravity: 7.5, shape: 'box' }),
  fire: Object.freeze({ color: 0xd98a52, size: 0.19, speed: 4.2, life: 0.65, gravity: 1.0, shape: 'sphere' }),
  cherry: Object.freeze({ color: 0xb34642, size: 0.22, speed: 5.0, life: 0.75, gravity: 2.5, shape: 'sphere' }),
  frost: Object.freeze({ color: 0x9cc0d2, size: 0.13, speed: 2.6, life: 0.95, gravity: 1.6, shape: 'box' }),
  spark: Object.freeze({ color: 0xe6cf8a, size: 0.1, speed: 3.6, life: 0.45, gravity: 2.0, shape: 'sphere' }),
  dust: Object.freeze({ color: 0xc9bfb2, size: 0.11, speed: 1.5, life: 0.5, gravity: 0.8, shape: 'box' }),
});

const shapeGeometries = {
  sphere: new THREE.SphereGeometry(1, 7, 6),
  box: new THREE.BoxGeometry(1, 1, 1),
};

export class ParticleSystem {
  constructor(scene = null) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'particle-fx';
    if (scene && scene.add) scene.add(this.group);
    this.particles = [];
    this.shockwaves = [];
  }

  get activeCount() {
    return this.particles.length + this.shockwaves.length;
  }

  spawnBurst(position, options = {}) {
    if (!position) return [];
    const preset = PARTICLE_PRESETS[options.type] || PARTICLE_PRESETS.leaf;
    const count = Math.max(1, Math.min(80, Math.floor(options.count ?? 12)));
    const origin = new THREE.Vector3(position.x ?? 0, position.y ?? 0, position.z ?? 0);
    const color = options.color ?? preset.color;
    const size = options.size ?? preset.size;
    const speed = options.speed ?? preset.speed;
    const life = options.life ?? preset.life;
    const gravity = options.gravity ?? preset.gravity;
    const spread = options.spread ?? 1;
    const geometry = shapeGeometries[preset.shape] || shapeGeometries.sphere;
    const spawned = [];

    for (let i = 0; i < count; i += 1) {
      if (this.particles.length >= MAX_PARTICLES) {
        const oldest = this.particles.shift();
        if (oldest && oldest.mesh.parent) oldest.mesh.parent.remove(oldest.mesh);
      }
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geometry, material);
      const scale = size * (0.65 + Math.random() * 0.75);
      mesh.scale.setScalar(scale);
      mesh.position.copy(origin);
      if (options.z !== undefined) mesh.position.z += options.z;

      const theta = Math.random() * Math.PI * 2;
      const horiz = speed * spread * (0.35 + Math.random() * 0.85);
      const vel = new THREE.Vector3(
        Math.cos(theta) * horiz,
        speed * (0.35 + Math.random() * 0.9) * spread,
        Math.sin(theta) * horiz * 0.6,
      );
      if (options.direction) {
        vel.x += options.direction.x * speed * 0.5;
        vel.y += options.direction.y * speed * 0.5;
        vel.z += options.direction.z * speed * 0.5;
      }

      const particle = {
        mesh,
        velocity: vel,
        gravity,
        age: 0,
        life: life * (0.75 + Math.random() * 0.5),
        spin: (Math.random() - 0.5) * 6,
        baseScale: scale,
      };
      this.group.add(mesh);
      this.particles.push(particle);
      spawned.push(particle);
    }
    return spawned;
  }

  spawnShockwave(position, options = {}) {
    if (!position) return null;
    const color = options.color ?? 0xe0b85c;
    const geometry = new THREE.RingGeometry(0.35, 0.52, 28);
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position.x ?? 0, position.y ?? 0, position.z ?? 0);
    if (options.faceCamera !== false) mesh.rotation.x = options.rotationX ?? 0;
    const shockwave = {
      mesh,
      age: 0,
      life: options.life ?? 0.65,
      maxScale: options.maxScale ?? 6,
      color,
    };
    this.group.add(mesh);
    this.shockwaves.push(shockwave);
    return shockwave;
  }

  // --- Convenience VFX recipes ---------------------------------------------

  sunBurst(position, count = 10) {
    return this.spawnBurst(position, { type: 'sun', count });
  }

  plantBurst(position, count = 14) {
    const leaves = this.spawnBurst(position, { type: 'leaf', count: Math.ceil(count / 2) });
    const soil = this.spawnBurst(position, { type: 'soil', count: Math.floor(count / 2) });
    return leaves.concat(soil);
  }

  frostBurst(position, count = 16) {
    return this.spawnBurst(position, { type: 'frost', count, speed: 3.1, spread: 1.2 });
  }

  fireBurst(position, count = 14) {
    return this.spawnBurst(position, { type: 'fire', count, speed: 4.4 });
  }

  explosion(position, radius = 4.5) {
    this.spawnShockwave(position, { color: 0xd98a52, maxScale: radius, life: 0.7 });
    this.spawnBurst(position, { type: 'fire', count: 26, speed: 6.2, spread: 1.5 });
    this.spawnBurst(position, { type: 'cherry', count: 16, speed: 5.4, spread: 1.3 });
    this.spawnBurst(position, { type: 'spark', count: 20, speed: 5.8, spread: 1.4 });
  }

  update(dtSeconds) {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(dtSeconds, 0.1) : 0;
    if (dt <= 0) return;

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.group.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.velocity.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.rotation.x += p.spin * dt;
      p.mesh.rotation.y += p.spin * 0.7 * dt;
      const progress = p.age / p.life;
      const scale = p.baseScale * (1 - progress * 0.65);
      p.mesh.scale.setScalar(Math.max(0.001, scale));
      p.mesh.material.opacity = Math.max(0, 1 - progress * progress);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const wave = this.shockwaves[i];
      wave.age += dt;
      if (wave.age >= wave.life) {
        this.group.remove(wave.mesh);
        wave.mesh.geometry.dispose();
        wave.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = wave.age / wave.life;
      const scale = 1 + progress * wave.maxScale;
      wave.mesh.scale.setScalar(scale);
      wave.mesh.material.opacity = Math.max(0, 0.85 * (1 - progress));
    }
  }

  clear() {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      if (p.mesh.material) p.mesh.material.dispose();
    }
    this.particles.length = 0;
    for (const wave of this.shockwaves) {
      this.group.remove(wave.mesh);
      if (wave.mesh.geometry) wave.mesh.geometry.dispose();
      if (wave.mesh.material) wave.mesh.material.dispose();
    }
    this.shockwaves.length = 0;
  }

  dispose() {
    this.clear();
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
  }
}

export function createParticleSystem(scene) {
  return new ParticleSystem(scene);
}
