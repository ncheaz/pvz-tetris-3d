// 3D Three.js entities for Lawnfall: garden-planter well, plant blocks,
// zombies, Peashooter defenders, lawnmowers, projectiles, and backyard props.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  COLS,
  VISIBLE_ROWS,
  BUFFER_ROWS,
  TOTAL_ROWS,
  PLANTS,
  LANES,
  ZOMBIE_ARCHETYPES,
} from '../engine/constants.js';

export const WELL_LAYOUT = Object.freeze({
  left: -5,
  right: 5,
  bottom: 0,
  top: VISIBLE_ROWS,
  cellSize: 1,
  centerX: 0,
  centerY: VISIBLE_ROWS / 2,
});

export const ZOMBIE_WORLD_RANGE = Object.freeze({
  minX: 6.5,
  maxX: 19,
  spawnX: 19,
});

/** Convert engine board coordinates to world space inside the garden well. */
export function cellToWorld(col, row) {
  return {
    x: WELL_LAYOUT.left + col * WELL_LAYOUT.cellSize + WELL_LAYOUT.cellSize / 2,
    y: TOTAL_ROWS - 1 - row + 0.5,
  };
}

/** Convert engine lane index (0..4) to world z coordinate on the right lawn. */
export function laneToWorldZ(lane) {
  const clamped = Math.max(0, Math.min(LANES - 1, lane));
  const span = 8; // z -4 .. +4
  return -span / 2 + (clamped / (LANES - 1)) * span;
}

/** Convert engine zombie x (1.0 spawn -> 0.0 porch) to world x on the right lawn. */
export function zombieXToWorldX(engineX) {
  return ZOMBIE_WORLD_RANGE.minX + engineX * (ZOMBIE_WORLD_RANGE.maxX - ZOMBIE_WORLD_RANGE.minX);
}

const ZOMBIE_COLORS = Object.freeze({
  skin: 0x7e8f71,
  skinDark: 0x66765c,
  coat: 0x54483e,
  coatDark: 0x3e352d,
  shirt: 0xd9d0bf,
  tie: 0x7c2d2a,
  pants: 0x3d4a50,
  boot: 0x26221e,
  cone: 0xb86228,
  coneStripe: 0xe8dcc6,
  bucket: 0x8c979e,
  bucketRim: 0x768289,
  flag: 0xa43b36,
  pole: 0x6f5b4d,
  chilled: 0x4f93b8,
  hpGreen: 0x7fae5a,
  hpYellow: 0xc9a94a,
  hpRed: 0xa43b36,
});

function roundedBox(size, radiusSegments = 3, radius = 0.09) {
  return new RoundedBoxGeometry(size, size, size, radiusSegments, radius);
}

let sharedTextures = null;
const materialBindings = [];

/** Lazily generate shared textures once per scene module lifetime. */
export function ensureSharedTextures() {
  if (sharedTextures) return sharedTextures;
  sharedTextures = {};
  return sharedTextures;
}

export function registerSharedTextures({
  plantTextures = {},
  grassTexture = null,
  woodTexture = null,
  assets = null,
  bumpTextures = null,
} = {}) {
  if (!sharedTextures) sharedTextures = {};
  sharedTextures.plantTextures = plantTextures;
  sharedTextures.grassTexture = grassTexture;
  sharedTextures.woodTexture = woodTexture;
  sharedTextures.assets = assets || null;
  sharedTextures.bumpTextures = bumpTextures || (assets && assets.bumpTextures) || {};
  return sharedTextures;
}

function getLoadedTexture(key) {
  if (!key || !sharedTextures || !sharedTextures.assets) return null;
  const textures = sharedTextures.assets.textures;
  return textures && textures[key] ? textures[key] : null;
}

function getBumpTexture(key) {
  if (!key || !sharedTextures) return null;
  const bumps = sharedTextures.bumpTextures || {};
  return bumps[key] || null;
}

function getPlantTexture(type) {
  const plant = PLANTS[type];
  const loaded = plant ? getLoadedTexture(plant.plantId) : null;
  if (loaded) return loaded;
  return sharedTextures && sharedTextures.plantTextures ? sharedTextures.plantTextures[type] || null : null;
}

function getWoodTexture() {
  const loaded = getLoadedTexture('weatheredCedar');
  if (loaded) return loaded;
  return sharedTextures ? sharedTextures.woodTexture : null;
}

function getAssetTexture(key, fallback = null) {
  return getLoadedTexture(key) || fallback;
}

function applyMaterialBinding(binding) {
  const {
    material,
    mapKey,
    bumpKey,
    fallbackColor,
    mappedColor,
    fallbackMap,
    bumpScale,
  } = binding;
  if (!material) return;
  const map = getAssetTexture(mapKey, fallbackMap || null);
  const bump = bumpKey ? getBumpTexture(bumpKey) : null;
  material.map = map || null;
  material.bumpMap = bump || null;
  material.bumpScale = bump ? bumpScale : 0;
  material.color.setHex(map ? mappedColor : fallbackColor);
  material.needsUpdate = true;
}

function bindTextureMaterial(material, options) {
  const binding = { ...options, material };
  materialBindings.push(binding);
  applyMaterialBinding(binding);
  return material;
}

function updatePlantMaterial(type, materials) {
  if (!materials || !materials.mainMat) return;
  const plant = PLANTS[type] || PLANTS.I;
  const texture = getPlantTexture(type);
  const bump = getBumpTexture('plantTile');
  const mat = materials.mainMat;
  mat.map = texture || null;
  mat.bumpMap = bump || null;
  mat.bumpScale = bump ? 0.035 : 0;
  if (texture) mat.color.setHex(0xffffff);
  else mat.color.set(plant.color);
  mat.needsUpdate = true;
}

/** Re-bind loaded local assets into shared materials after async texture decode. */
export function refreshSharedTextures() {
  for (const binding of materialBindings) applyMaterialBinding(binding);
  for (const [type, materials] of blockMaterialCache.entries()) {
    updatePlantMaterial(type, materials);
  }
}

// ---------------------------------------------------------------------------
// 3D Plant Blocks & Ghost Pieces
// ---------------------------------------------------------------------------

const blockGeometryCache = new Map();
const blockMaterialCache = new Map();
const ghostMaterialCache = new Map();

function getBlockGeometry(size = 0.94, segments = 3, radius = 0.09) {
  const key = `${size.toFixed(2)}:${segments}:${radius.toFixed(2)}`;
  if (!blockGeometryCache.has(key)) {
    blockGeometryCache.set(key, new RoundedBoxGeometry(size, size, size, segments, radius));
  }
  return blockGeometryCache.get(key);
}

function getPlantMaterials(type) {
  if (blockMaterialCache.has(type)) return blockMaterialCache.get(type);
  const plant = PLANTS[type] || PLANTS.I;
  const texture = getPlantTexture(type);
  const bump = getBumpTexture('plantTile');
  const baseColor = new THREE.Color(plant.color);
  const accent = new THREE.Color(plant.accent);
  const mainMat = new THREE.MeshPhysicalMaterial({
    color: texture ? 0xffffff : baseColor,
    map: texture || null,
    bumpMap: bump || null,
    bumpScale: bump ? 0.035 : 0,
    roughness: 0.42,
    metalness: 0.06,
    clearcoat: 0.28,
    clearcoatRoughness: 0.35,
    emissive: accent,
    emissiveIntensity: 0.06,
  });
  mainMat.name = `plant-block-material-${type}`;
  const materials = {
    mainMat,
    plant,
  };
  blockMaterialCache.set(type, materials);
  return materials;
}

/** Build a sculpted chamfered 3D plant block mapped with its local PvZ tile. */
export function createPlantBlockMesh(type) {
  const { mainMat, plant } = getPlantMaterials(type);
  const group = new THREE.Group();
  group.name = `plant-block-${type}`;
  group.userData = { type, plantId: plant.plantId, isPlantBlock: true };

  const body = new THREE.Mesh(getBlockGeometry(0.94, 3, 0.09), mainMat);
  body.name = `plant-block-body-${type}`;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  return group;
}

/** Build a single translucent sculpted ghost block for landing projection. */
export function createGhostBlockMesh(type) {
  const plant = PLANTS[type] || PLANTS.I;
  let mats = ghostMaterialCache.get(type);
  if (!mats) {
    const color = new THREE.Color(plant.color);
    const geometry = getBlockGeometry(0.9, 2, 0.08);
    mats = {
      geometry,
      edgeGeometry: new THREE.EdgesGeometry(geometry),
      fill: new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
      line: new THREE.LineBasicMaterial({
        color: color.clone().lerp(new THREE.Color(0xdfe6e0), 0.45),
        transparent: true,
        opacity: 0.55,
      }),
    };
    ghostMaterialCache.set(type, mats);
  }
  const group = new THREE.Group();
  group.userData = { type, isGhostBlock: true };
  const fill = new THREE.Mesh(mats.geometry, mats.fill);
  fill.name = `ghost-block-body-${type}`;
  group.add(fill);
  const edges = new THREE.LineSegments(mats.edgeGeometry, mats.line);
  group.add(edges);
  return group;
}

// ---------------------------------------------------------------------------
// Garden-Planter Tetris Well
// ---------------------------------------------------------------------------

function buildIvyVine(side) {
  const vine = new THREE.Group();
  vine.name = side < 0 ? 'ivy-vine-left' : 'ivy-vine-right';
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f5a37, roughness: 0.9 });
  const leafMats = [
    new THREE.MeshStandardMaterial({ color: 0x4f6b45, roughness: 0.86 }),
    new THREE.MeshStandardMaterial({ color: 0x435d3b, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ color: 0x5c7750, roughness: 0.84 }),
  ];
  const leafGeo = new THREE.SphereGeometry(0.17, 7, 5);
  const outerX = side * 5.82;
  const stemPoints = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    stemPoints.push(
      new THREE.Vector3(
        outerX + side * Math.sin(t * 4.2) * 0.16,
        20.6 - t * 12.8,
        0.55 + Math.sin(t * 5.1 + side) * 0.12,
      ),
    );
  }
  const curve = new THREE.CatmullRomCurve3(stemPoints);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.055, 5, false), stemMat);
  stem.name = `${vine.name}-stem`;
  stem.castShadow = true;
  vine.add(stem);

  for (let i = 0; i < 26; i += 1) {
    const t = (i + 0.5) / 26;
    const point = curve.getPoint(t);
    const leaf = new THREE.Mesh(leafGeo, leafMats[i % leafMats.length]);
    const angle = i * 2.37 + (side < 0 ? 0.4 : 1.7);
    leaf.position.set(
      point.x + Math.cos(angle) * 0.2,
      point.y + Math.sin(angle * 1.4) * 0.16,
      point.z + Math.sin(angle) * 0.16,
    );
    leaf.scale.set(1.05, 0.88, 0.42);
    leaf.rotation.set(angle * 0.5, angle, side * 0.35);
    leaf.castShadow = true;
    vine.add(leaf);
  }
  return vine;
}

/** Build the ornate mossy-stone & weathered-cedar garden-planter Tetris well. */
export function createWellGroup() {
  const group = new THREE.Group();
  group.name = 'garden-planter-well';

  const fallbackWood = sharedTextures ? sharedTextures.woodTexture : null;
  const woodMat = bindTextureMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 }),
    {
      mapKey: 'weatheredCedar',
      bumpKey: 'weatheredCedar',
      fallbackColor: 0x8a6a4e,
      mappedColor: 0xd9c4a6,
      fallbackMap: fallbackWood,
      bumpScale: 0.04,
    },
  );
  woodMat.name = 'planter-cedar-material';
  const darkWoodMat = bindTextureMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 }),
    {
      mapKey: 'weatheredCedar',
      bumpKey: 'weatheredCedar',
      fallbackColor: 0x5b3a1e,
      mappedColor: 0xa88f72,
      fallbackMap: fallbackWood,
      bumpScale: 0.045,
    },
  );
  darkWoodMat.name = 'planter-dark-cedar-material';
  const soilMat = bindTextureMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 }),
    {
      mapKey: 'pottingSoil',
      bumpKey: 'pottingSoil',
      fallbackColor: 0x3d2c20,
      mappedColor: 0x6b5c4f,
      bumpScale: 0.05,
    },
  );
  soilMat.name = 'planter-potting-soil-material';
  const stoneMat = bindTextureMaterial(
    new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 }),
    {
      mapKey: 'gardenStone',
      bumpKey: 'gardenStone',
      fallbackColor: 0x8f887a,
      mappedColor: 0xd9d2c3,
      bumpScale: 0.05,
    },
  );
  stoneMat.name = 'planter-limestone-material';
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2b3036,
    metalness: 0.72,
    roughness: 0.38,
  });
  ironMat.name = 'planter-wrought-iron-material';

  // Mossy limestone base plinth anchoring the planter onto the lawn
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.62, 2.3), stoneMat);
  plinth.name = 'planter-stone-plinth';
  plinth.position.set(0, -0.72, -0.05);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // Deep damp potting-soil backplate
  const backplate = new THREE.Mesh(new THREE.BoxGeometry(10, 20.4, 0.35), soilMat);
  backplate.name = 'planter-soil-backplate';
  backplate.position.set(0, WELL_LAYOUT.centerY, -0.55);
  backplate.receiveShadow = true;
  group.add(backplate);

  // Subtle darker soil bed just behind the grid, giving depth
  const soilBed = new THREE.Mesh(new THREE.BoxGeometry(9.8, 20.1, 0.12), soilMat);
  soilBed.name = 'planter-soil-bed';
  soilBed.position.set(0, WELL_LAYOUT.centerY, -0.36);
  soilBed.receiveShadow = true;
  group.add(soilBed);

  // Weathered cedar planter beams: left, right, top, bottom rails
  const leftRail = new THREE.Mesh(new THREE.BoxGeometry(0.62, 21.6, 1.35), woodMat);
  leftRail.name = 'planter-rail-left';
  leftRail.position.set(WELL_LAYOUT.left - 0.31, 10.2, 0);
  leftRail.castShadow = true;
  leftRail.receiveShadow = true;
  group.add(leftRail);

  const rightRail = leftRail.clone();
  rightRail.name = 'planter-rail-right';
  rightRail.position.x = WELL_LAYOUT.right + 0.31;
  group.add(rightRail);

  const topRail = new THREE.Mesh(new THREE.BoxGeometry(10.7, 0.6, 1.35), woodMat);
  topRail.name = 'planter-rail-top';
  topRail.position.set(0, WELL_LAYOUT.top + 0.3, 0);
  topRail.castShadow = true;
  group.add(topRail);

  const bottomRail = new THREE.Mesh(new THREE.BoxGeometry(10.7, 0.7, 1.5), darkWoodMat);
  bottomRail.name = 'planter-rail-bottom';
  bottomRail.position.set(0, WELL_LAYOUT.bottom - 0.35, 0);
  bottomRail.castShadow = true;
  group.add(bottomRail);

  // Corner posts with caps + wrought-iron corner brackets
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * 5.35;
      const cy = sy < 0 ? -0.35 : 20.55;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.9, 1.6), darkWoodMat);
      post.name = 'planter-corner-post';
      post.position.set(cx, cy, 0);
      post.castShadow = true;
      group.add(post);

      // L-shaped wrought-iron bracket wrapping the outer corner
      const bracketH = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.18), ironMat);
      bracketH.name = 'planter-iron-bracket';
      bracketH.position.set(cx + sx * 0.05, cy + sy * 0.42, 0.82);
      group.add(bracketH);
      const bracketV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.18), ironMat);
      bracketV.position.set(cx + sx * 0.38, cy, 0.82);
      group.add(bracketV);
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), ironMat);
      stud.position.set(cx + sx * 0.38, cy + sy * 0.42, 0.9);
      group.add(stud);
    }
  }

  // Recessed Tetris grid hairlines + subtle corner notch ticks
  const gridPoints = [];
  for (let c = 0; c <= COLS; c += 1) {
    const x = WELL_LAYOUT.left + c;
    gridPoints.push(x, 0, 0.02, x, VISIBLE_ROWS, 0.02);
  }
  for (let r = 0; r <= VISIBLE_ROWS; r += 1) {
    const y = r;
    gridPoints.push(WELL_LAYOUT.left, y, 0.02, WELL_LAYOUT.right, y, 0.02);
  }
  // Corner notches at cell intersections for a recessed socket read
  for (let c = 0; c <= COLS; c += 1) {
    for (let r = 0; r <= VISIBLE_ROWS; r += 1) {
      const x = WELL_LAYOUT.left + c;
      const y = r;
      const tick = 0.11;
      gridPoints.push(x - tick, y, 0.03, x + tick, y, 0.03);
      gridPoints.push(x, y - tick, 0.03, x, y + tick, 0.03);
    }
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
  const gridMat = new THREE.LineBasicMaterial({
    color: 0x8f8a6e,
    transparent: true,
    opacity: 0.14,
  });
  const grid = new THREE.LineSegments(gridGeo, gridMat);
  grid.name = 'planter-grid-hairlines';
  group.add(grid);

  // Subtle olive rim marker at the top of the well
  const bufferRim = new THREE.Mesh(
    new THREE.BoxGeometry(10.4, 0.06, 1.05),
    new THREE.MeshBasicMaterial({ color: 0x7c8663, transparent: true, opacity: 0.2 }),
  );
  bufferRim.name = 'planter-top-rim-marker';
  bufferRim.position.set(0, WELL_LAYOUT.top, 0);
  group.add(bufferRim);

  // Trailing 3D botanical ivy vines clinging to the outer posts
  group.add(buildIvyVine(-1), buildIvyVine(1));

  const boardGroup = new THREE.Group();
  boardGroup.name = 'board-blocks';
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'ghost-piece';
  const activeGroup = new THREE.Group();
  activeGroup.name = 'active-piece';
  group.add(boardGroup, ghostGroup, activeGroup);

  group.userData = { boardGroup, ghostGroup, activeGroup };
  return group;
}

// ---------------------------------------------------------------------------
// Zombies
// ---------------------------------------------------------------------------

function makeBox(w, h, d, color, roughness = 0.8, metalness = 0.05) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function hasEmissiveChannel(material) {
  return Boolean(
    material &&
      material.emissive &&
      typeof material.emissive === 'object' &&
      material.emissive.isColor,
  );
}

function tagMaterials(root, bucket) {
  root.traverse((node) => {
    if (
      node.isMesh &&
      hasEmissiveChannel(node.material) &&
      !bucket.includes(node.material)
    ) {
      bucket.push(node.material);
    }
  });
}

/**
 * Create an animated PvZ zombie rig facing left (-x) toward the porch.
 * Returns a group with userData references used by LawnScene for walk,
 * chill tint, and HP-bar updates.
 */
export function createZombieVisual(type = 'basic') {
  const archetype = ZOMBIE_ARCHETYPES[type] || ZOMBIE_ARCHETYPES.basic;
  const group = new THREE.Group();
  group.name = `zombie-${type}`;

  const body = new THREE.Group();
  group.add(body);

  // Legs
  const legLeft = makeBox(0.2, 0.62, 0.22, ZOMBIE_COLORS.pants);
  legLeft.position.set(0, 0.31, -0.17);
  const legRight = legLeft.clone();
  legRight.material = legLeft.material.clone();
  legRight.position.set(0, 0.31, 0.17);
  body.add(legLeft, legRight);

  // Boots
  const bootLeft = makeBox(0.3, 0.14, 0.24, ZOMBIE_COLORS.boot);
  bootLeft.position.set(-0.04, 0.07, -0.17);
  const bootRight = bootLeft.clone();
  bootRight.material = bootLeft.material.clone();
  bootRight.position.set(-0.04, 0.07, 0.17);
  body.add(bootLeft, bootRight);

  // Torso (ragged coat)
  const torso = makeBox(0.44, 0.78, 0.56, ZOMBIE_COLORS.coat);
  torso.position.set(0, 1.0, 0);
  body.add(torso);
  const shirt = makeBox(0.2, 0.34, 0.3, ZOMBIE_COLORS.shirt);
  shirt.name = 'zombie-shirt';
  shirt.position.set(-0.23, 1.08, 0);
  body.add(shirt);
  // Crooked muted burgundy necktie mounted on the front (-x) face of the shirt
  const tie = makeBox(0.06, 0.42, 0.13, ZOMBIE_COLORS.tie, 0.78, 0.02);
  tie.name = 'zombie-tie';
  tie.position.set(-0.365, 1.0, 0.02);
  tie.rotation.x = 0.16;
  body.add(tie);

  // Arms reach forward toward the left (-x)
  const shoulderZ = 0.37;
  const armLeftPivot = new THREE.Group();
  armLeftPivot.position.set(0, 1.3, -shoulderZ);
  const armLeft = makeBox(0.62, 0.17, 0.17, ZOMBIE_COLORS.coat);
  armLeft.position.set(-0.27, -0.05, 0);
  const handLeft = makeBox(0.16, 0.16, 0.16, ZOMBIE_COLORS.skin);
  handLeft.position.set(-0.6, -0.05, 0);
  armLeftPivot.add(armLeft, handLeft);
  armLeftPivot.rotation.z = -0.18;
  body.add(armLeftPivot);

  const armRightPivot = new THREE.Group();
  armRightPivot.position.set(0, 1.3, shoulderZ);
  const armRight = makeBox(0.62, 0.17, 0.17, ZOMBIE_COLORS.coat);
  armRight.material = armRight.material.clone();
  armRight.position.set(-0.27, -0.05, 0);
  const handRight = makeBox(0.16, 0.16, 0.16, ZOMBIE_COLORS.skin);
  handRight.material = handLeft.material.clone();
  handRight.position.set(-0.6, -0.05, 0);
  armRightPivot.add(armRight, handRight);
  armRightPivot.rotation.z = -0.18;
  body.add(armRightPivot);

  // Head
  const head = new THREE.Group();
  head.position.set(-0.06, 1.68, 0);
  const skull = new THREE.Mesh(
    new THREE.SphereGeometry(0.29, 14, 12),
    new THREE.MeshStandardMaterial({ color: ZOMBIE_COLORS.skin, roughness: 0.85 }),
  );
  skull.scale.set(1, 1.05, 0.92);
  skull.castShadow = true;
  head.add(skull);

  const jaw = makeBox(0.3, 0.12, 0.28, ZOMBIE_COLORS.skinDark);
  jaw.position.set(-0.12, -0.2, 0);
  head.add(jaw);

  for (const ez of [-0.12, 0.12]) {
    const eyeWhite = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xf5f5dc }),
    );
    eyeWhite.position.set(-0.25, 0.06, ez);
    head.add(eyeWhite);
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x1b1b1b }),
    );
    pupil.position.set(-0.3, 0.06, ez);
    head.add(pupil);
  }
  body.add(head);

  let hat = null;
  if (archetype.type === 'conehead') {
    hat = new THREE.Group();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.25, 0.6, 12),
      new THREE.MeshStandardMaterial({ color: ZOMBIE_COLORS.cone, roughness: 0.55 }),
    );
    cone.position.y = 0.36;
    cone.castShadow = true;
    hat.add(cone);
    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.155, 0.2, 0.12, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: ZOMBIE_COLORS.coneStripe, roughness: 0.6 }),
    );
    stripe.position.y = 0.28;
    hat.add(stripe);
    hat.position.set(0, 0.2, 0);
    head.add(hat);
  } else if (archetype.type === 'buckethead') {
    hat = new THREE.Group();
    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.3, 0.42, 14),
      new THREE.MeshPhysicalMaterial({
        color: ZOMBIE_COLORS.bucket,
        roughness: 0.3,
        metalness: 0.82,
        clearcoat: 0.2,
        clearcoatRoughness: 0.35,
      }),
    );
    bucket.position.y = 0.27;
    bucket.castShadow = true;
    hat.add(bucket);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.025, 6, 16),
      new THREE.MeshPhysicalMaterial({
        color: ZOMBIE_COLORS.bucketRim,
        metalness: 0.84,
        roughness: 0.26,
        clearcoat: 0.18,
      }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.08;
    hat.add(rim);
    hat.position.set(0, 0.18, 0);
    head.add(hat);
  } else if (archetype.type === 'flag') {
    hat = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8),
      new THREE.MeshStandardMaterial({ color: ZOMBIE_COLORS.pole, roughness: 0.7 }),
    );
    pole.position.set(0, 0.55, 0);
    pole.castShadow = true;
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.42, 6, 1),
      new THREE.MeshStandardMaterial({
        color: ZOMBIE_COLORS.flag,
        side: THREE.DoubleSide,
        roughness: 0.65,
        emissive: 0x7f0000,
        emissiveIntensity: 0.2,
      }),
    );
    flag.position.set(0.33, 0.98, 0);
    hat.add(pole, flag);
    hat.userData.flag = flag;
    hat.position.set(0.12, 0.35, -0.12);
    hat.rotation.z = 0.15;
    body.add(hat);
  }

  // Floating HP bar
  const hpGroup = new THREE.Group();
  hpGroup.position.set(0, 2.28, 0);
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.13),
    new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.8 }),
  );
  hpGroup.add(hpBg);
  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.08),
    new THREE.MeshBasicMaterial({ color: ZOMBIE_COLORS.hpGreen }),
  );
  hpFill.position.z = 0.005;
  hpGroup.add(hpFill);
  group.add(hpGroup);

  const tintMaterials = [];
  tagMaterials(body, tintMaterials);

  group.userData = {
    type: archetype.type,
    body,
    head,
    hat,
    armLeft: armLeftPivot,
    armRight: armRightPivot,
    legLeft,
    legRight,
    hpGroup,
    hpFill,
    hpWidth: 0.84,
    tintMaterials,
    chilled: false,
    walkPhase: Math.random() * Math.PI * 2,
  };

  return group;
}

/** Apply chilled cyan emissive treatment to a zombie rig. */
export function setZombieChilled(group, chilled) {
  const data = group && group.userData;
  if (!data || data.chilled === chilled) return;
  data.chilled = chilled;
  for (const mat of data.tintMaterials) {
    if (!hasEmissiveChannel(mat)) continue;
    if (chilled) {
      mat.emissive = new THREE.Color(ZOMBIE_COLORS.chilled);
      mat.emissiveIntensity = 0.55;
    } else {
      mat.emissive = new THREE.Color(0x000000);
      mat.emissiveIntensity = 0;
    }
  }
  if (data.hpFill) data.hpFill.material.color.setHex(chilled ? 0x6ea9c4 : ZOMBIE_COLORS.hpGreen);
}

/** Update a zombie HP bar fill width/color. */
export function updateZombieHpBar(group, hp, maxHp) {
  const data = group && group.userData;
  if (!data || !data.hpFill) return;
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  data.hpFill.scale.x = Math.max(0.001, ratio);
  data.hpFill.position.x = -(1 - ratio) * (data.hpWidth / 2);
  if (!data.chilled) {
    data.hpFill.material.color.setHex(ratio > 0.6 ? ZOMBIE_COLORS.hpGreen : ratio > 0.3 ? ZOMBIE_COLORS.hpYellow : ZOMBIE_COLORS.hpRed);
  }
}

// ---------------------------------------------------------------------------
// Lawn Defenders, Lawnmowers & Projectiles
// ---------------------------------------------------------------------------

/** Stylized 3D Peashooter defender perched beside the garden rim. */
export function createPeashooterDefender() {
  const group = new THREE.Group();
  group.name = 'defender-peashooter';

  const green = new THREE.MeshStandardMaterial({ color: 0x54874b, roughness: 0.58 });
  const darkGreen = new THREE.MeshStandardMaterial({ color: 0x365c33, roughness: 0.62 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0x63965a, roughness: 0.48 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.28, 14), darkGreen);
  base.position.y = 0.14;
  base.castShadow = true;
  group.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 10), green);
  stem.position.y = 0.65;
  stem.castShadow = true;
  group.add(stem);

  // Leaves
  for (const side of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), green);
    leaf.scale.set(0.45, 0.16, 1.0);
    leaf.position.set(0.05 * side, 0.5, 0.28 * side);
    leaf.rotation.x = side * 0.5;
    group.add(leaf);
  }

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.25, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), headMat);
  head.castShadow = true;
  headGroup.add(head);

  // Snout points right (+x) toward the zombie lawn
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.46, 12), green);
  snout.rotation.z = Math.PI / 2;
  snout.position.set(0.44, 0.02, 0);
  snout.castShadow = true;
  headGroup.add(snout);
  const muzzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12),
    new THREE.MeshStandardMaterial({ color: 0x1f3a22, roughness: 0.82 }),
  );
  muzzle.rotation.z = Math.PI / 2;
  muzzle.position.set(0.69, 0.02, 0);
  headGroup.add(muzzle);

  // Eyes
  for (const ez of [-0.16, 0.16]) {
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x111111 }),
    );
    eye.position.set(0.26, 0.16, ez);
    headGroup.add(eye);
  }

  group.add(headGroup);
  group.userData = {
    kind: 'peashooter',
    headGroup,
    muzzleOffset: new THREE.Vector3(0.75, 1.27, 0),
    recoil: 0,
    bobPhase: Math.random() * Math.PI * 2,
  };
  return group;
}

/** Stylized 3D Sunflower defender. */
export function createSunflowerDefender() {
  const group = new THREE.Group();
  group.name = 'defender-sunflower';

  const green = new THREE.MeshStandardMaterial({ color: 0x54874b, roughness: 0.58 });
  const yellow = new THREE.MeshStandardMaterial({
    color: 0xc99c3c,
    roughness: 0.52,
    emissive: 0x8a6417,
    emissiveIntensity: 0.14,
  });
  const brown = new THREE.MeshStandardMaterial({ color: 0x6d4527, roughness: 0.72 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.24, 12), green);
  base.position.y = 0.12;
  group.add(base);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.8, 10), green);
  stem.position.y = 0.6;
  stem.castShadow = true;
  group.add(stem);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.18, 0);

  const center = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), brown);
  center.scale.set(1, 1, 0.75);
  center.castShadow = true;
  headGroup.add(center);

  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), yellow);
    petal.scale.set(1.3, 0.55, 0.5);
    petal.position.set(Math.cos(angle) * 0.38, Math.sin(angle) * 0.38, -0.02);
    petal.rotation.z = angle;
    headGroup.add(petal);
  }

  for (const ez of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x1a1a1a }),
    );
    eye.position.set(ez, 0.06, 0.24);
    headGroup.add(eye);
  }

  group.add(headGroup);
  group.userData = {
    kind: 'sunflower',
    headGroup,
    recoil: 0,
    bobPhase: Math.random() * Math.PI * 2,
  };
  return group;
}

/** Classic red PvZ lawnmower facing right (+x). */
export function createLawnmower() {
  const group = new THREE.Group();
  group.name = 'lawnmower';

  const red = new THREE.MeshPhysicalMaterial({
    color: 0x9c3832,
    roughness: 0.38,
    metalness: 0.35,
    clearcoat: 0.4,
    clearcoatRoughness: 0.3,
  });
  const darkRed = new THREE.MeshStandardMaterial({ color: 0x6e2521, roughness: 0.62 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.32, metalness: 0.8 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x262624, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.82), red);
  body.position.y = 0.38;
  body.castShadow = true;
  group.add(body);

  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.56), darkRed);
  engine.position.set(-0.12, 0.72, 0);
  engine.castShadow = true;
  group.add(engine);

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.07, 0.07), metal);
  handle.position.set(-0.62, 0.92, 0);
  handle.rotation.z = 0.5;
  group.add(handle);

  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.82, 14), metal);
  blade.rotation.x = Math.PI / 2;
  blade.position.set(0.5, 0.28, 0);
  group.add(blade);

  for (const wx of [-0.36, 0.42]) {
    for (const wz of [-0.46, 0.46]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 12), tire);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.2, wz);
      wheel.castShadow = true;
      group.add(wheel);
    }
  }

  group.userData = { kind: 'lawnmower' };
  return group;
}

/** Glowing 3D projectile mesh for Pea / Snow Pea / Torchwood / Cherry blasts. */
export function createProjectileMesh(kind = 'pea') {
  const palette = {
    pea: { color: 0x6fa35f, emissive: 0x355c2d },
    snow: { color: 0x8fb8cc, emissive: 0x3a6478 },
    fire: { color: 0xd9944f, emissive: 0x8f4a1a },
    cherry: { color: 0xb34642, emissive: 0x6b2421 },
  };
  const style = palette[kind] || palette.pea;
  const material = new THREE.MeshStandardMaterial({
    color: style.color,
    emissive: style.emissive,
    emissiveIntensity: 0.85,
    roughness: 0.3,
    metalness: 0.1,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), material);
  mesh.castShadow = true;
  mesh.userData = { kind };
  return mesh;
}

// ---------------------------------------------------------------------------
// Backyard Environment Props
// ---------------------------------------------------------------------------

/** Cozy wooden porch with white clapboard house facade and striped awning. */
export function createHouseGroup() {
  const group = new THREE.Group();
  group.name = 'backyard-house';

  const white = new THREE.MeshStandardMaterial({ color: 0xdad4c6, roughness: 0.85 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xc9c1b0, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4b3c35, roughness: 0.78 });
  const woodMap = getWoodTexture();
  const porchWood = new THREE.MeshStandardMaterial({
    color: woodMap ? 0xffffff : 0xa66c3c,
    map: woodMap || null,
    roughness: 0.8,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5d3a24, roughness: 0.7 });
  const matMat = new THREE.MeshStandardMaterial({ color: 0x8e3b34, roughness: 0.95 });

  const hx = -10.2;
  // House facade (faces camera at +z)
  const facade = new THREE.Mesh(new THREE.BoxGeometry(7.6, 9.5, 0.6), white);
  facade.position.set(hx, 4.55, -7.6);
  facade.castShadow = true;
  facade.receiveShadow = true;
  group.add(facade);

  // Clapboard horizontal trim strips
  for (let i = 0; i < 9; i += 1) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(7.64, 0.055, 0.12), trim);
    strip.position.set(hx, 0.9 + i * 0.95, -7.27);
    group.add(strip);
  }

  // Roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.7, 6.4), roofMat);
  roof.position.set(hx, 9.6, -6.0);
  roof.rotation.x = 0.12;
  roof.castShadow = true;
  group.add(roof);

  // Door + windows
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.16), doorMat);
  door.position.set(hx + 1.5, 1.15, -7.24);
  group.add(door);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffd54f, metalness: 0.8, roughness: 0.3 }));
  knob.position.set(hx + 1.12, 1.2, -7.12);
  group.add(knob);

  for (const wx of [-1.6, 0.1]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 0.12), trim);
    frame.position.set(hx + wx, 3.9, -7.25);
    group.add(frame);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.02, 1.02),
      new THREE.MeshStandardMaterial({
        color: 0x90caf9,
        emissive: 0x1e88e5,
        emissiveIntensity: 0.18,
        roughness: 0.15,
        metalness: 0.2,
      }),
    );
    glass.position.set(hx + wx, 3.9, -7.17);
    group.add(glass);
  }

  // Porch deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.45, 5.4), porchWood);
  deck.position.set(hx, -0.28, -4.4);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);

  // Porch pillars
  for (const px of [-3.4, 3.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.6, 0.24), trim);
    pillar.position.set(hx + px, 2.1, -2.2);
    pillar.castShadow = true;
    group.add(pillar);
  }

  // Red-and-white striped awning
  const stripeCount = 9;
  const awningWidth = 7.5 / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(awningWidth, 0.12, 2.9),
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0x8e3b34 : 0xe3dac8,
        roughness: 0.75,
      }),
    );
    stripe.position.set(hx - 3.75 + awningWidth / 2 + i * awningWidth, 4.5, -3.9);
    stripe.rotation.x = 0.22;
    stripe.castShadow = true;
    group.add(stripe);
  }

  // Welcome mat
  const mat = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.95), matMat);
  mat.position.set(hx + 1.5, -0.02, -2.2);
  group.add(mat);

  return group;
}

/** Rustic cedar picket fence running behind the garden well. */
export function createFenceGroup() {
  const group = new THREE.Group();
  group.name = 'backyard-fence';
  const woodMap = getWoodTexture();
  const woodMat = new THREE.MeshStandardMaterial({
    color: woodMap ? 0xffffff : 0x9c6b3c,
    map: woodMap || null,
    roughness: 0.85,
  });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x7a4f27, roughness: 0.9 });

  const z = -5.8;
  const startX = -15;
  const endX = 19;
  const spacing = 0.85;
  const picketGeo = new THREE.BoxGeometry(0.38, 2.2, 0.14);
  const tipGeo = new THREE.ConeGeometry(0.27, 0.38, 4);
  for (let x = startX; x <= endX; x += spacing) {
    const picket = new THREE.Mesh(picketGeo, woodMat);
    picket.position.set(x, 0.95, z);
    picket.castShadow = true;
    group.add(picket);
    const tip = new THREE.Mesh(tipGeo, woodMat);
    tip.rotation.y = Math.PI / 4;
    tip.position.set(x, 2.24, z);
    group.add(tip);
  }
  for (const y of [0.55, 1.35]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(endX - startX + 0.5, 0.18, 0.16), postMat);
    rail.position.set((startX + endX) / 2, y, z - 0.12);
    group.add(rail);
  }
  return group;
}

/** Puffy stylized white cloud (animated in LawnScene). */
export function createCloud(scale = 1) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
  });
  const puffs = [
    [0, 0, 0, 1.15],
    [1.05, -0.1, 0.1, 0.85],
    [-1.05, -0.15, 0, 0.8],
    [0.45, 0.45, -0.1, 0.8],
    [-0.45, 0.35, 0.1, 0.72],
  ];
  for (const [x, y, z, r] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
    puff.position.set(x, y, z);
    puff.scale.y = 0.72;
    group.add(puff);
  }
  group.scale.setScalar(scale);
  group.userData = { kind: 'cloud', driftSpeed: 0.25 + Math.random() * 0.4 };
  return group;
}

/** Warm glowing 3D sun orb perched in the upper-right sky. */
export function createSunOrb() {
  const group = new THREE.Group();
  group.name = 'sky-sun';
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(1.75, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xffe4b0 }),
  );
  group.add(orb);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfff0cf,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2;
    const ray = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 4), haloMat);
    ray.position.set(Math.cos(angle) * 2.55, Math.sin(angle) * 2.55, 0);
    ray.rotation.z = angle - Math.PI / 2;
    group.add(ray);
  }
  group.userData = { kind: 'sun' };
  return group;
}

/** Marker object for fallback 2D renderer constants. */
export const SCENE_COLORS = Object.freeze({
  sky: 0x9ab9cf,
  skyCss: '#9ab9cf',
  grassLight: '#8fa87a',
  grassDark: '#738c62',
  hpGreen: '#7fae5a',
  hpYellow: '#c9a94a',
  hpRed: '#a43b36',
  chilled: '#6ea9c4',
});
