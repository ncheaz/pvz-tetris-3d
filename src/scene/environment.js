// Elaborate 3D suburban backyard diorama for Lawnfall.
// Builds a curved panoramic neighborhood horizon, a mowed lawn with a
// cobblestone path, a detailed colonial house with glow-capable mullioned
// windows, 3D oak/cypress trees, boxwood hedges, brick flowerbeds, a rustic
// garden shed, garden props, clouds, sun orb, and drifting pollen motes.
//
// Every texture lookup is optional so this module is safe in Node/jsdom tests
// (no WebGL context required) and degrades to clean toned-down materials.

import * as THREE from 'three';
import { LANES } from '../engine/constants.js';

const GROUND_Y = -0.6;

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function resolveTextures(textures) {
  if (!textures || typeof textures !== 'object') {
    return { maps: {}, bumps: {} };
  }
  const maps = textures.textures && typeof textures.textures === 'object'
    ? textures.textures
    : textures;
  const bumps = textures.bumpTextures && typeof textures.bumpTextures === 'object'
    ? textures.bumpTextures
    : {};
  return { maps, bumps };
}

function cloneWithRepeat(texture, repeatX, repeatY, ownedTextures = null) {
  if (!texture) return null;
  try {
    const clone = typeof texture.clone === 'function' ? texture.clone() : texture;
    if (ownedTextures && clone && clone !== texture) ownedTextures.add(clone);
    clone.wrapS = THREE.RepeatWrapping;
    clone.wrapT = THREE.RepeatWrapping;
    if (Number.isFinite(repeatX) && Number.isFinite(repeatY)) {
      clone.repeat.set(repeatX, repeatY);
    }
    clone.needsUpdate = true;
    return clone;
  } catch {
    return texture;
  }
}

function makeShadowed(mesh, cast = true, receive = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

function addBox(parent, width, height, depth, material, x, y, z, name = null) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  if (name) mesh.name = name;
  makeShadowed(mesh);
  parent.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------------
// Curved panoramic horizon cyclorama
// ---------------------------------------------------------------------------

function buildHorizonCyclorama({ maps }) {
  const geometry = new THREE.CylinderGeometry(
    58,
    58,
    34,
    48,
    1,
    true,
    Math.PI * 0.58,
    Math.PI * 0.84,
  );
  const map = maps.suburbanHorizon || null;
  const material = new THREE.MeshBasicMaterial({
    map,
    color: map ? 0xffffff : 0x9ab9cf,
    side: THREE.BackSide,
    fog: true,
    depthWrite: false,
  });
  material.name = 'horizon-cyclorama-material';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'suburban-horizon-cyclorama';
  mesh.position.set(0, 10.5, 2);
  mesh.renderOrder = -10;
  mesh.userData = { kind: 'horizon', hasMap: Boolean(map) };
  return mesh;
}

// ---------------------------------------------------------------------------
// Mowed lawn + lane markers + cobblestone path
// ---------------------------------------------------------------------------

function buildLawn({ maps, bumps, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'backyard-ground';

  const lawnMap = cloneWithRepeat(maps.lawnTurf || null, 9, 7, ownedTextures);
  const lawnBump = cloneWithRepeat(bumps.lawnTurf || null, 9, 7, ownedTextures);
  const lawnMat = new THREE.MeshStandardMaterial({
    color: lawnMap ? 0xe6ebd8 : 0x6d8458,
    map: lawnMap,
    bumpMap: lawnBump,
    bumpScale: lawnBump ? 0.04 : 0,
    roughness: 0.94,
    metalness: 0,
  });

  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(68, 52), lawnMat);
  lawn.name = 'backyard-lawn';
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.set(1, GROUND_Y, 1);
  lawn.receiveShadow = true;
  group.add(lawn);

  // Subtle mower lane markers on the right-side zombie approach lawn.
  const laneMat = new THREE.MeshBasicMaterial({
    color: 0xb7c4a2,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
  });
  const laneGeo = new THREE.PlaneGeometry(13.2, 1.35);
  for (let lane = 0; lane < LANES; lane += 1) {
    const z = -4 + (lane / Math.max(1, LANES - 1)) * 8;
    const stripe = new THREE.Mesh(laneGeo, laneMat);
    stripe.name = `lawn-lane-marker-${lane + 1}`;
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(12.7, -0.585, z);
    group.add(stripe);
  }

  // Cobblestone & flagstone walkway leading from porch steps toward the well.
  const pathGroup = new THREE.Group();
  pathGroup.name = 'cobblestone-path';
  const pathMap = cloneWithRepeat(maps.gardenStone || null, 4, 2, ownedTextures);
  const pathBump = cloneWithRepeat(bumps.gardenStone || null, 4, 2, ownedTextures);
  const pathMat = new THREE.MeshStandardMaterial({
    color: pathMap ? 0xe8e2d5 : 0x9b9384,
    map: pathMap,
    bumpMap: pathBump,
    bumpScale: pathBump ? 0.05 : 0,
    roughness: 0.9,
    metalness: 0.02,
  });

  const pathStrip = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 11.5), pathMat);
  pathStrip.name = 'flagstone-walkway';
  pathStrip.rotation.x = -Math.PI / 2;
  pathStrip.rotation.z = -0.32;
  pathStrip.position.set(-8.4, -0.565, 1.2);
  pathStrip.receiveShadow = true;
  pathGroup.add(pathStrip);

  const stoneGeo = new THREE.CylinderGeometry(0.62, 0.68, 0.14, 10);
  const stoneMat = new THREE.MeshStandardMaterial({
    color: pathMap ? 0xd9d2c3 : 0xa59c8b,
    map: pathMap,
    bumpMap: pathBump,
    bumpScale: pathBump ? 0.04 : 0,
    roughness: 0.92,
    metalness: 0.01,
  });
  const steppingPoints = [
    [-6.1, 3.2, 0.2],
    [-4.9, 2.4, -0.15],
    [-3.8, 1.55, 0.1],
    [-2.7, 0.9, -0.12],
    [-1.7, 0.25, 0.15],
  ];
  steppingPoints.forEach(([x, z, rot], index) => {
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.name = `stepping-stone-${index + 1}`;
    stone.position.set(x, -0.52, z);
    stone.rotation.y = rot;
    stone.scale.set(1, 1, 0.78);
    makeShadowed(stone, false, true);
    pathGroup.add(stone);
  });

  group.add(pathGroup);
  return group;
}

// ---------------------------------------------------------------------------
// Colonial suburban house
// ---------------------------------------------------------------------------

function makeWindowMaterial(windowMaterials) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x394b5c,
    emissive: 0xffc876,
    emissiveIntensity: 0.05,
    roughness: 0.18,
    metalness: 0.35,
  });
  mat.name = 'house-window-glass';
  if (Array.isArray(windowMaterials)) windowMaterials.push(mat);
  return mat;
}

function buildMullionedWindow(parent, x, y, z, width, height, glassMaterial, trimMaterial, paneCols = 2, paneRows = 2) {
  const windowGroup = new THREE.Group();
  windowGroup.name = 'mullioned-window';
  windowGroup.position.set(x, y, z);

  // Outer cream frame
  addBox(windowGroup, width + 0.22, height + 0.22, 0.12, trimMaterial, 0, 0, 0);

  // Glass pane
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), glassMaterial);
  glass.position.z = 0.075;
  windowGroup.add(glass);

  // Cream mullions
  const barMat = trimMaterial;
  const verticalBarGeo = new THREE.BoxGeometry(0.055, height + 0.04, 0.09);
  const horizontalBarGeo = new THREE.BoxGeometry(width + 0.04, 0.055, 0.09);
  for (let c = 1; c < paneCols; c += 1) {
    const bar = new THREE.Mesh(verticalBarGeo, barMat);
    bar.position.set(-width / 2 + (width * c) / paneCols, 0, 0.095);
    windowGroup.add(bar);
  }
  for (let r = 1; r < paneRows; r += 1) {
    const bar = new THREE.Mesh(horizontalBarGeo, barMat);
    bar.position.set(0, -height / 2 + (height * r) / paneRows, 0.095);
    windowGroup.add(bar);
  }

  // Sill
  addBox(windowGroup, width + 0.34, 0.11, 0.22, trimMaterial, 0, -height / 2 - 0.14, 0.08);

  parent.add(windowGroup);
  return windowGroup;
}

function buildColonialHouse({ maps, bumps, windowMaterials, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'colonial-house';
  const hx = -11.2;

  const stoneMap = cloneWithRepeat(maps.gardenStone || null, 2, 1, ownedTextures);
  const stoneBump = cloneWithRepeat(bumps.gardenStone || null, 2, 1, ownedTextures);
  const foundationMat = new THREE.MeshStandardMaterial({
    color: stoneMap ? 0xd9d2c3 : 0x8f887a,
    map: stoneMap,
    bumpMap: stoneBump,
    bumpScale: stoneBump ? 0.05 : 0,
    roughness: 0.88,
    metalness: 0.02,
  });
  const sidingMat = new THREE.MeshStandardMaterial({
    color: 0xdad4c6,
    roughness: 0.82,
    metalness: 0.02,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf0eadb,
    roughness: 0.74,
    metalness: 0.02,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x4b3c35,
    roughness: 0.86,
    metalness: 0.04,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    color: 0x7c4638,
    roughness: 0.9,
    metalness: 0.02,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x5d3a24,
    roughness: 0.68,
    metalness: 0.05,
  });
  const cedarMap = cloneWithRepeat(maps.weatheredCedar || null, 2, 2, ownedTextures);
  const cedarBump = cloneWithRepeat(bumps.weatheredCedar || null, 2, 2, ownedTextures);
  const porchMat = new THREE.MeshStandardMaterial({
    color: cedarMap ? 0xd9c2a4 : 0xa8865f,
    map: cedarMap,
    bumpMap: cedarBump,
    bumpScale: cedarBump ? 0.04 : 0,
    roughness: 0.82,
    metalness: 0.03,
  });
  const awningRed = new THREE.MeshStandardMaterial({ color: 0x8e3b34, roughness: 0.85 });
  const awningCream = new THREE.MeshStandardMaterial({ color: 0xe3dac8, roughness: 0.85 });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2b3036,
    roughness: 0.42,
    metalness: 0.72,
  });
  const terracottaMat = new THREE.MeshStandardMaterial({
    color: 0x9b5b3c,
    roughness: 0.82,
    metalness: 0.02,
  });
  const windowGlassMat = makeWindowMaterial(windowMaterials);

  // Stone foundation (flush with the clapboard wall behind the porch deck)
  addBox(group, 7.9, 1.15, 6.4, foundationMat, hx, 0.0, -6.0, 'house-foundation');

  // Main clapboard body
  addBox(group, 7.6, 8.4, 6.2, sidingMat, hx, 4.35, -6.0, 'house-siding');

  // Horizontal siding battens
  for (let i = 0; i < 9; i += 1) {
    addBox(group, 7.66, 0.06, 0.12, trimMat, hx, 0.85 + i * 0.86, -2.88, `house-siding-batten-${i + 1}`);
  }

  // Pitched slate roof (two angled gable slabs + ridge)
  const roofLeft = addBox(group, 4.65, 0.34, 7.0, roofMat, hx - 1.95, 9.5, -5.9, 'house-roof-left');
  roofLeft.rotation.z = 0.62;
  const roofRight = addBox(group, 4.65, 0.34, 7.0, roofMat, hx + 1.95, 9.5, -5.9, 'house-roof-right');
  roofRight.rotation.z = -0.62;
  addBox(group, 0.42, 0.26, 7.1, roofMat, hx, 10.78, -5.9, 'house-roof-ridge');
  // Eave overhang trim
  addBox(group, 8.7, 0.22, 0.28, trimMat, hx, 8.35, -2.48, 'house-eave-trim');
  // Gable triangle facade (front)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-3.7, 0);
  gableShape.lineTo(3.7, 0);
  gableShape.lineTo(0, 2.25);
  gableShape.closePath();
  const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(gableShape, { depth: 0.45, bevelEnabled: false }), sidingMat);
  gable.name = 'house-gable';
  gable.position.set(hx, 8.55, -3.35);
  makeShadowed(gable);
  group.add(gable);

  // Red-clay brick chimney rising above the roofline
  addBox(group, 1.15, 4.1, 1.15, brickMat, hx + 2.15, 10.45, -6.9, 'house-chimney');
  addBox(group, 1.38, 0.24, 1.38, stoneMatForBrickCap(foundationMat), hx + 2.15, 12.62, -6.9, 'house-chimney-cap');
  // Brick courses
  for (let i = 0; i < 5; i += 1) {
    addBox(group, 1.18, 0.045, 1.18, roofMat, hx + 2.15, 8.9 + i * 0.72, -6.9, `house-chimney-course-${i + 1}`);
  }

  // Front door + brass knob seated directly on the porch deck (top y = -0.10)
  addBox(group, 1.18, 2.3, 0.16, doorMat, hx + 1.55, 1.05, -2.82, 'house-door');
  addBox(group, 1.42, 2.46, 0.12, trimMat, hx + 1.55, 1.13, -2.91);
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xb89352, metalness: 0.78, roughness: 0.3 }),
  );
  knob.name = 'house-door-knob';
  knob.position.set(hx + 1.12, 1.08, -2.72);
  group.add(knob);

  // Mullioned sash windows (two upper, two lower)
  buildMullionedWindow(group, hx - 1.75, 5.55, -2.8, 1.28, 1.52, windowGlassMat, trimMat, 2, 2);
  buildMullionedWindow(group, hx + 0.15, 5.55, -2.8, 1.28, 1.52, windowGlassMat, trimMat, 2, 2);
  buildMullionedWindow(group, hx - 1.75, 1.9, -2.8, 1.28, 1.52, windowGlassMat, trimMat, 2, 2);
  buildMullionedWindow(group, hx + 3.15, 4.3, -2.8, 1.12, 1.42, windowGlassMat, trimMat, 2, 2);
  // Side gable window (mounted on the +X wall, normal facing outward).
  const sideWindow = buildMullionedWindow(
    group,
    hx + 3.86,
    5.55,
    -5.9,
    1.15,
    1.5,
    windowGlassMat,
    trimMat,
    2,
    2,
  );
  sideWindow.name = 'house-side-window';
  sideWindow.rotation.y = Math.PI / 2;

  // Porch deck + steps
  addBox(group, 7.6, 0.44, 4.9, porchMat, hx, -0.32, -0.55, 'porch-deck');
  for (let step = 0; step < 2; step += 1) {
    addBox(
      group,
      2.1,
      0.26,
      0.62,
      porchMat,
      hx + 1.55,
      -0.28 - step * 0.27,
      2.35 + step * 0.55,
      `porch-step-${step + 1}`,
    );
  }

  // Porch turned columns
  const columnPositions = [-3.45, -0.95, 1.55, 3.55];
  columnPositions.forEach((offset, index) => {
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 4.35, 10),
      trimMat,
    );
    column.name = `porch-column-${index + 1}`;
    column.position.set(hx + offset, 2.0, 1.7);
    makeShadowed(column);
    group.add(column);
    const capital = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.48), trimMat);
    capital.position.set(hx + offset, 4.18, 1.7);
    group.add(capital);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.46), trimMat);
    base.position.set(hx + offset, -0.02, 1.7);
    group.add(base);
  });

  // White colonial balustrade railings along the porch front and sides
  const railingTop = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.14, 0.18), trimMat);
  railingTop.name = 'porch-railing-top';
  railingTop.position.set(hx, 1.05, 1.72);
  group.add(railingTop);
  // Leave gap for the steps between x offsets 0.45..2.65
  const railingSegments = [
    [-2.9, 1.42],
    [-1.55, 1.42],
    [3.0, 1.0],
  ];
  for (const [offset, width] of railingSegments) {
    addBox(group, width, 0.1, 0.14, trimMat, hx + offset, 0.25, 1.72, 'porch-railing-bottom');
    const balusterCount = Math.max(2, Math.round(width / 0.34));
    for (let b = 0; b < balusterCount; b += 1) {
      const bx = hx + offset - width / 2 + (width * (b + 0.5)) / balusterCount;
      const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.74, 6), trimMat);
      baluster.position.set(bx, 0.64, 1.72);
      group.add(baluster);
    }
  }
  // Side railings
  for (const [xPos, zPos] of [
    [hx - 3.62, 0.0],
    [hx + 3.68, 0.0],
  ]) {
    addBox(group, 0.14, 0.12, 3.4, trimMat, xPos, 1.02, zPos - 0.4);
    for (let b = 0; b < 8; b += 1) {
      const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 6), trimMat);
      baluster.position.set(xPos, 0.62, zPos - 1.9 + b * 0.43);
      group.add(baluster);
    }
  }

  // Muted brick-red and warm-cream striped fabric awning
  const stripeCount = 10;
  const awningWidth = 7.7 / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    const stripeMat = i % 2 === 0 ? awningRed : awningCream;
    const stripe = addBox(
      group,
      awningWidth,
      0.1,
      2.75,
      stripeMat,
      hx - 3.85 + awningWidth / 2 + i * awningWidth,
      4.42,
      -0.55,
      `porch-awning-stripe-${i + 1}`,
    );
    stripe.rotation.x = 0.2;
  }
  // Awning scalloped front valance
  for (let i = 0; i < 16; i += 1) {
    const scallop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.1, 10, 1, false, 0, Math.PI),
      i % 2 === 0 ? awningRed : awningCream,
    );
    scallop.rotation.z = Math.PI / 2;
    scallop.rotation.y = Math.PI / 2;
    scallop.position.set(hx - 3.6 + i * 0.48, 3.92, 0.85);
    group.add(scallop);
  }

  // Welcome mat
  const mat = addBox(group, 1.8, 0.06, 0.95, awningRed, hx + 1.55, -0.05, 2.25, 'welcome-mat');
  mat.receiveShadow = true;

  // Terracotta flowerpots flanking the steps
  for (const offset of [-0.25, 3.3]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.52, 10), terracottaMat);
    pot.name = `porch-terracotta-pot-${offset < 0 ? 'left' : 'right'}`;
    pot.position.set(hx + offset, GROUND_Y + 0.26, 2.55);
    makeShadowed(pot);
    group.add(pot);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 10), terracottaMat);
    rim.position.set(hx + offset, GROUND_Y + 0.53, 2.55);
    group.add(rim);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x4b633c, roughness: 0.85 });
    const bloomMat = new THREE.MeshStandardMaterial({
      color: offset < 0 ? 0x9a7fa8 : 0xc9983f,
      roughness: 0.72,
    });
    const foliage = new THREE.Mesh(new THREE.SphereGeometry(0.34, 9, 7), foliageMat);
    foliage.position.set(hx + offset, GROUND_Y + 0.76, 2.55);
    foliage.scale.y = 0.8;
    makeShadowed(foliage);
    group.add(foliage);
    for (let f = 0; f < 4; f += 1) {
      const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.1, 7, 5), bloomMat);
      const angle = (f / 4) * Math.PI * 2;
      bloom.position.set(
        hx + offset + Math.cos(angle) * 0.24,
        GROUND_Y + 0.95 + (f % 2) * 0.08,
        2.55 + Math.sin(angle) * 0.24,
      );
      group.add(bloom);
    }
  }

  // Small decorative iron porch lantern housing (glass handled by window list)
  const lanternGlass = new THREE.MeshStandardMaterial({
    color: 0x4b3a24,
    emissive: 0xffc876,
    emissiveIntensity: 0.05,
    roughness: 0.3,
    metalness: 0.1,
  });
  lanternGlass.name = 'porch-lantern-glass';
  if (Array.isArray(windowMaterials)) windowMaterials.push(lanternGlass);
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.4, 0.26), lanternGlass);
  lantern.name = 'porch-lantern';
  lantern.position.set(hx + 1.55, 2.65, -2.68);
  group.add(lantern);
  addBox(group, 0.34, 0.08, 0.34, ironMat, hx + 1.55, 2.9, -2.68);

  return group;
}

function stoneMatForBrickCap(foundationMat) {
  // Reuse the stone material directly for a weathered chimney cap.
  return foundationMat;
}

// ---------------------------------------------------------------------------
// Rustic garden shed with warm lantern
// ---------------------------------------------------------------------------

function buildGardenShed({ maps, bumps, windowMaterials, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'garden-shed';
  const sx = 19.5;
  const sz = -10.5;

  const cedarMap = cloneWithRepeat(maps.weatheredCedar || null, 2, 2, ownedTextures);
  const cedarBump = cloneWithRepeat(bumps.weatheredCedar || null, 2, 2, ownedTextures);
  const wallMat = new THREE.MeshStandardMaterial({
    color: cedarMap ? 0xcbb292 : 0x8e6d4f,
    map: cedarMap,
    bumpMap: cedarBump,
    bumpScale: cedarBump ? 0.05 : 0,
    roughness: 0.88,
    metalness: 0.02,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a3e36, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd9c8aa, roughness: 0.8 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.4, metalness: 0.7 });

  addBox(group, 5.0, 0.55, 4.0, new THREE.MeshStandardMaterial({ color: 0x8f887a, roughness: 0.9 }), sx, GROUND_Y + 0.275, sz, 'shed-foundation');
  addBox(group, 4.7, 3.4, 3.7, wallMat, sx, 1.65, sz, 'shed-walls');
  // Vertical batten trim
  for (let i = 0; i < 8; i += 1) {
    addBox(group, 0.09, 3.35, 0.08, trimMat, sx - 2.2 + i * 0.63, 1.65, sz + 1.88, `shed-batten-${i + 1}`);
  }
  // Pitched shingle roof
  const roofLeft = addBox(group, 2.9, 0.24, 4.3, roofMat, sx - 1.15, 4.18, sz, 'shed-roof-left');
  roofLeft.rotation.z = 0.5;
  const roofRight = addBox(group, 2.9, 0.24, 4.3, roofMat, sx + 1.15, 4.18, sz, 'shed-roof-right');
  roofRight.rotation.z = -0.5;
  addBox(group, 0.28, 0.18, 4.35, roofMat, sx, 4.85, sz, 'shed-roof-ridge');

  // Plank double doors
  addBox(group, 1.62, 2.6, 0.12, wallMat, sx - 0.55, 1.32, sz + 1.9, 'shed-doors');
  addBox(group, 1.88, 2.82, 0.08, trimMat, sx - 0.55, 1.38, sz + 1.84);
  addBox(group, 0.07, 2.56, 0.1, ironMat, sx - 0.55, 1.32, sz + 1.98);
  // Shed side window
  const shedWindowMat = new THREE.MeshStandardMaterial({
    color: 0x33475a,
    emissive: 0xffc876,
    emissiveIntensity: 0.05,
    roughness: 0.2,
    metalness: 0.3,
  });
  shedWindowMat.name = 'shed-window-glass';
  if (Array.isArray(windowMaterials)) windowMaterials.push(shedWindowMat);
  const shedWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.95), shedWindowMat);
  shedWindow.name = 'shed-window';
  shedWindow.position.set(sx + 1.3, 2.15, sz + 1.9);
  group.add(shedWindow);
  addBox(group, 1.25, 1.15, 0.08, trimMat, sx + 1.3, 2.15, sz + 1.85).scale.set(1, 1, 0.4);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.95, 0.06), trimMat);
  crossV.position.set(sx + 1.3, 2.15, sz + 1.96);
  group.add(crossV);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.05, 0.06), trimMat);
  crossH.position.set(sx + 1.3, 2.15, sz + 1.96);
  group.add(crossH);

  // Warm brass porch lantern that glows at dusk/night
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0x5a4526,
    emissive: 0xffc876,
    emissiveIntensity: 0.05,
    roughness: 0.32,
    metalness: 0.25,
  });
  lanternMat.name = 'shed-lantern-glass';
  if (Array.isArray(windowMaterials)) windowMaterials.push(lanternMat);
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.32), lanternMat);
  lantern.name = 'shed-lantern';
  lantern.position.set(sx - 1.75, 2.55, sz + 2.05);
  group.add(lantern);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.24, 4), ironMat);
  lanternCap.position.set(sx - 1.75, 2.9, sz + 2.05);
  lanternCap.rotation.y = Math.PI / 4;
  group.add(lanternCap);
  addBox(group, 0.1, 0.22, 0.1, ironMat, sx - 1.75, 3.1, sz + 2.05);

  // Stacked firewood beside shed, resting on the lawn.
  const firewood = new THREE.Group();
  firewood.name = 'shed-firewood';
  firewood.position.y = GROUND_Y;
  const logMat = new THREE.MeshStandardMaterial({ color: 0x6f543a, roughness: 0.95 });
  const logGeo = new THREE.CylinderGeometry(0.14, 0.15, 0.9, 7);
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < 4; i += 1) {
      const log = new THREE.Mesh(logGeo, logMat);
      log.name = `shed-firewood-log-${row + 1}-${i + 1}`;
      log.position.set(sx - 2.95 - i * 0.01, 0.15 + row * 0.26, sz + 0.4 + i * 0.28);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = 0.2;
      makeShadowed(log);
      firewood.add(log);
    }
  }
  group.add(firewood);

  return group;
}

// ---------------------------------------------------------------------------
// Weathered cedar fence
// ---------------------------------------------------------------------------

function buildCedarFence({ maps, bumps, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'cedar-fence';

  const cedarMap = cloneWithRepeat(maps.weatheredCedar || null, 6, 1, ownedTextures);
  const cedarBump = cloneWithRepeat(bumps.weatheredCedar || null, 6, 1, ownedTextures);
  const woodMat = new THREE.MeshStandardMaterial({
    color: cedarMap ? 0xdcc3a2 : 0x9c6b3c,
    map: cedarMap,
    bumpMap: cedarBump,
    bumpScale: cedarBump ? 0.04 : 0,
    roughness: 0.86,
    metalness: 0.02,
  });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x7a5c40, roughness: 0.9 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x8a8577, roughness: 0.95 });

  const z = -7.2;
  const startX = -4.5;
  const endX = 26;
  const spacing = 0.82;
  const picketGeo = new THREE.BoxGeometry(0.4, 1, 0.14);
  const tipGeo = new THREE.ConeGeometry(0.28, 0.34, 4);
  const random = seededRandom(0xceda4f3);
  let index = 0;
  for (let x = startX; x <= endX; x += spacing) {
    const height = 2.15 + (random() - 0.5) * 0.18;
    const picket = new THREE.Mesh(picketGeo, woodMat);
    picket.name = `fence-picket-${index + 1}`;
    picket.position.set(x, GROUND_Y + height / 2, z + (random() - 0.5) * 0.03);
    picket.scale.y = height;
    picket.rotation.z = (random() - 0.5) * 0.025;
    makeShadowed(picket);
    group.add(picket);
    const tip = new THREE.Mesh(tipGeo, woodMat);
    tip.rotation.y = Math.PI / 4;
    tip.position.set(x, GROUND_Y + height + 0.16, z);
    group.add(tip);
    index += 1;
  }
  // Cap rails and posts
  const span = endX - startX;
  const midX = (startX + endX) / 2;
  for (const yOffset of [0.5, 1.4]) {
    addBox(group, span + 0.5, 0.16, 0.16, capMat, midX, GROUND_Y + yOffset, z - 0.12, `fence-rail-${yOffset}`);
  }
  const postHeight = 2.65;
  for (let x = startX; x <= endX + 0.1; x += 4.2) {
    addBox(group, 0.28, postHeight, 0.28, capMat, x, GROUND_Y + postHeight / 2, z - 0.1, 'fence-post');
    const postCap = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.3, 4), capMat);
    postCap.rotation.y = Math.PI / 4;
    postCap.position.set(x, GROUND_Y + postHeight + 0.15, z - 0.1);
    group.add(postCap);
  }
  // Mossy stone base curbing
  addBox(group, span + 0.8, 0.34, 0.56, curbMat, midX, GROUND_Y + 0.17, z + 0.04, 'fence-stone-curb');
  return group;
}

// ---------------------------------------------------------------------------
// Trees, hedges, and flowerbeds
// ---------------------------------------------------------------------------

function buildTree({ kind, x, z, scale, seed }) {
  const group = new THREE.Group();
  group.name = `tree-${kind}`;
  group.position.set(x, GROUND_Y, z);
  group.scale.setScalar(scale);

  const barkMat = new THREE.MeshStandardMaterial({
    color: kind === 'cypress' ? 0x4a3a2c : 0x5a4634,
    roughness: 0.94,
    metalness: 0.01,
  });
  const foliageColors = kind === 'cypress'
    ? [0x334b35, 0x3d573d, 0x28402d]
    : [0x4b633c, 0x3d5432, 0x5b7047, 0x445a37];
  const random = seededRandom(seed);

  if (kind === 'cypress') {
    const height = 9.5;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.42, height * 0.7, 8),
      barkMat,
    );
    trunk.position.y = height * 0.35;
    makeShadowed(trunk);
    group.add(trunk);
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      const radius = 1.5 * (1 - t * 0.78) + 0.25;
      const mat = new THREE.MeshStandardMaterial({
        color: foliageColors[i % foliageColors.length],
        roughness: 0.9,
        metalness: 0,
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, 2.6, 9), mat);
      cone.position.y = 1.7 + t * height * 0.85;
      cone.rotation.y = random() * Math.PI;
      makeShadowed(cone);
      group.add(cone);
    }
  } else {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.7, 4.6, 9), barkMat);
    trunk.position.y = 2.3;
    makeShadowed(trunk);
    group.add(trunk);
    // Two main limbs
    for (const [side, rot] of [[-1, 0.55], [1, -0.5]]) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 2.9, 8), barkMat);
      limb.position.set(side * 0.72, 4.55, 0);
      limb.rotation.z = rot;
      makeShadowed(limb);
      group.add(limb);
    }
    const canopyCenters = [
      [0, 6.2, 0, 2.15],
      [-1.75, 5.55, 0.25, 1.65],
      [1.7, 5.7, -0.2, 1.7],
      [-0.7, 7.35, -0.35, 1.55],
      [0.85, 7.15, 0.45, 1.5],
      [0.1, 4.85, 1.15, 1.45],
    ];
    canopyCenters.forEach(([cx, cy, cz, radius], index) => {
      const mat = new THREE.MeshStandardMaterial({
        color: foliageColors[index % foliageColors.length],
        roughness: 0.88,
        metalness: 0.01,
      });
      const puff = new THREE.Mesh(
        new THREE.IcosahedronGeometry(radius, 1),
        mat,
      );
      puff.position.set(
        cx + (random() - 0.5) * 0.3,
        cy + (random() - 0.5) * 0.3,
        cz + (random() - 0.5) * 0.3,
      );
      puff.scale.set(1.04, 0.9, 1);
      puff.rotation.set(random() * 0.4, random() * Math.PI, random() * 0.4);
      makeShadowed(puff);
      group.add(puff);
    });
  }

  return group;
}

function buildTrees() {
  const group = new THREE.Group();
  group.name = 'backyard-trees';
  const specs = [
    { kind: 'oak', x: -17, z: -12, scale: 1.12, seed: 11 },
    { kind: 'cypress', x: -14.2, z: -11.0, scale: 0.95, seed: 12 },
    { kind: 'oak', x: 11.2, z: -12.4, scale: 1.18, seed: 13 },
    { kind: 'cypress', x: 15.8, z: -13.2, scale: 1.05, seed: 14 },
    { kind: 'oak', x: 21.5, z: -13.6, scale: 1.24, seed: 15 },
  ];
  specs.forEach((spec, index) => {
    const tree = buildTree(spec);
    tree.name = `tree-${spec.kind}-${index + 1}`;
    group.add(tree);
  });
  return group;
}

function buildHedgesAndFlowerbeds({ maps, bumps, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'hedges-and-flowerbeds';
  const random = seededRandom(0xbead5);

  const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x445c3a, roughness: 0.95 });
  const hedgeMatDark = new THREE.MeshStandardMaterial({ color: 0x38502f, roughness: 0.96 });

  const hedgeSpecs = [
    [-1.6, -6.4, 3.4, 1.5, 1.1],
    [3.3, -6.55, 3.8, 1.45, 1.1],
    [8.2, -6.5, 3.6, 1.5, 1.15],
    [13.0, -6.55, 3.4, 1.4, 1.1],
    [-7.2, 3.1, 0.9, 0.85, 3.0],
    [20.4, -6.5, 3.6, 1.4, 1.1],
    [-6.05, -5.2, 0.85, 0.8, 2.6],
    [24.2, -6.45, 3.0, 1.35, 1.1],
  ];
  hedgeSpecs.forEach(([x, z, w, h, d], index) => {
    const hedge = addBox(
      group,
      w,
      h,
      d,
      index % 2 === 0 ? hedgeMat : hedgeMatDark,
      x,
      GROUND_Y - 0.04 + h / 2,
      z,
      `boxwood-hedge-${index + 1}`,
    );
    hedge.geometry.dispose();
    hedge.geometry = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
    // Slightly soften corners via vertex jitter for an organic clipped look.
    const pos = hedge.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      pos.setXYZ(
        i,
        pos.getX(i) * (0.96 + random() * 0.08),
        pos.getY(i) * (0.96 + random() * 0.08),
        pos.getZ(i) * (0.96 + random() * 0.08),
      );
    }
    pos.needsUpdate = true;
    hedge.geometry.computeVertexNormals();
  });

  // Brick flowerbed borders with muted lavender, marigold, and ivory blossoms.
  const brickMat = new THREE.MeshStandardMaterial({ color: 0x7c4638, roughness: 0.92 });
  const soilMap = cloneWithRepeat(maps.pottingSoil || null, 2, 1, ownedTextures);
  const soilMat = new THREE.MeshStandardMaterial({
    color: soilMap ? 0x6b5c4f : 0x3d2c20,
    map: soilMap,
    roughness: 0.96,
  });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x47633a, roughness: 0.9 });
  const blossomMats = [
    new THREE.MeshStandardMaterial({ color: 0x8f7ba6, roughness: 0.72 }),
    new THREE.MeshStandardMaterial({ color: 0xc9983f, roughness: 0.72 }),
    new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.72 }),
  ];

  const bedSpecs = [
    { x: 1.2, z: -5.25, w: 5.6, d: 0.95 },
    { x: 10.4, z: -5.3, w: 5.2, d: 0.95 },
  ];
  bedSpecs.forEach((bed, bedIndex) => {
    const bedGroup = new THREE.Group();
    bedGroup.name = `brick-flowerbed-${bedIndex + 1}`;
    bedGroup.position.set(bed.x, GROUND_Y, bed.z);
    // Brick border rails (seated on the lawn plane).
    addBox(bedGroup, bed.w, 0.38, 0.18, brickMat, 0, 0.19, bed.d / 2);
    addBox(bedGroup, bed.w, 0.38, 0.18, brickMat, 0, 0.19, -bed.d / 2);
    addBox(bedGroup, 0.18, 0.38, bed.d, brickMat, -bed.w / 2, 0.19, 0);
    addBox(bedGroup, 0.18, 0.38, bed.d, brickMat, bed.w / 2, 0.19, 0);
    // Soil bed
    const soil = addBox(bedGroup, bed.w - 0.25, 0.14, bed.d - 0.25, soilMat, 0, 0.1, 0);
    soil.receiveShadow = true;
    // Blossom clusters
    const flowerCount = Math.max(3, Math.floor(bed.w / 0.6));
    for (let i = 0; i < flowerCount; i += 1) {
      const fx = -bed.w / 2 + 0.45 + (i / Math.max(1, flowerCount - 1)) * (bed.w - 0.9);
      const fz = (random() - 0.5) * (bed.d - 0.45);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 5), stemMat);
      stem.position.set(fx, 0.36, fz);
      bedGroup.add(stem);
      const blossom = new THREE.Mesh(
        new THREE.SphereGeometry(0.13 + random() * 0.04, 8, 6),
        blossomMats[(i + bedIndex) % blossomMats.length],
      );
      blossom.position.set(fx, 0.61 + random() * 0.08, fz);
      blossom.scale.y = 0.8;
      makeShadowed(blossom);
      bedGroup.add(blossom);
    }
    group.add(bedGroup);
  });

  return group;
}

// ---------------------------------------------------------------------------
// Garden props + drifting pollen + sky
// ---------------------------------------------------------------------------

function buildGardenProps({ maps, bumps, ownedTextures }) {
  const group = new THREE.Group();
  group.name = 'garden-props';

  // Galvanized metal watering can
  const can = new THREE.Group();
  can.name = 'watering-can';
  const galvanizedMat = new THREE.MeshStandardMaterial({
    color: 0x9aa3a6,
    roughness: 0.36,
    metalness: 0.72,
  });
  const canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.85, 12), galvanizedMat);
  canBody.position.y = 0.46;
  makeShadowed(canBody);
  can.add(canBody);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.05, 8), galvanizedMat);
  spout.position.set(0.56, 0.62, 0);
  spout.rotation.z = -0.85;
  makeShadowed(spout);
  can.add(spout);
  const spoutRose = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.18, 10), galvanizedMat);
  spoutRose.position.set(1.0, 0.91, 0);
  spoutRose.rotation.z = -0.85;
  can.add(spoutRose);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.055, 7, 14, Math.PI), galvanizedMat);
  handle.position.set(-0.36, 0.62, 0);
  handle.rotation.z = Math.PI / 2;
  can.add(handle);
  can.position.set(7.35, GROUND_Y - 0.035, -4.3);
  can.rotation.y = -0.6;
  group.add(can);

  // Stacked terracotta flowerpots near the shed
  const terracottaMat = new THREE.MeshStandardMaterial({
    color: 0x9b5b3c,
    roughness: 0.82,
    metalness: 0.02,
  });
  const pots = new THREE.Group();
  pots.name = 'terracotta-pot-stack';
  const potGeo = new THREE.CylinderGeometry(0.34, 0.24, 0.46, 10);
  for (let i = 0; i < 3; i += 1) {
    const pot = new THREE.Mesh(potGeo, terracottaMat);
    pot.position.set((i - 1) * 0.56, -0.18, (i % 2) * 0.12);
    pot.rotation.y = i * 0.4;
    makeShadowed(pot);
    pots.add(pot);
  }
  const topPot = new THREE.Mesh(potGeo, terracottaMat);
  topPot.position.set(-0.56, 0.25, 0.06);
  makeShadowed(topPot);
  pots.add(topPot);
  pots.position.set(16.4, -0.19, -6.9);
  group.add(pots);

  // Mossy garden stepping stones scattered near the path
  const stoneMap = cloneWithRepeat(maps.gardenStone || null, 2, 2, ownedTextures);
  const mossStoneMat = new THREE.MeshStandardMaterial({
    color: stoneMap ? 0xcfc9b8 : 0x999382,
    map: stoneMap,
    roughness: 0.94,
    metalness: 0.01,
  });
  const stoneGeo = new THREE.CylinderGeometry(0.5, 0.56, 0.13, 9);
  const mossStones = [
    [-5.2, -3.4, 0.8],
    [-4.4, -1.4, 0.35],
    [-3.9, 4.5, -0.4],
    [3.9, -4.2, 0.3],
    [4.7, -2.9, -0.5],
  ];
  mossStones.forEach(([x, z, rot], index) => {
    const stone = new THREE.Mesh(stoneGeo, mossStoneMat);
    stone.name = `mossy-garden-stone-${index + 1}`;
    stone.position.set(x, -0.52, z);
    stone.rotation.y = rot;
    stone.scale.set(1, 1, 0.72);
    stone.receiveShadow = true;
    group.add(stone);
  });

  return group;
}

function buildPollenSystem() {
  const count = 96;
  const random = seededRandom(0x9011e4);
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const x = -8 + random() * 26;
    const y = 0.6 + random() * 9.5;
    const z = -8 + random() * 16;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    phases[i] = random() * Math.PI * 2;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: 0xfff2c4,
    size: 0.14,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  material.name = 'sunlit-pollen-material';
  const points = new THREE.Points(geometry, material);
  points.name = 'sunlit-pollen-motes';
  points.frustumCulled = false;
  points.userData = {
    kind: 'pollen',
    basePositions,
    phases,
    driftSpeed: 0.35,
    update(timeSeconds = 0) {
      const attr = points.geometry && points.geometry.attributes ? points.geometry.attributes.position : null;
      if (!attr || !points.userData.basePositions) return;
      const base = points.userData.basePositions;
      const psi = points.userData.phases;
      const t = Number(timeSeconds) || 0;
      for (let i = 0; i < attr.count; i += 1) {
        const phase = psi[i] || 0;
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const bz = base[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(t * 0.35 + phase) * 0.9,
          by + Math.sin(t * 0.55 + phase * 1.7) * 0.38,
          bz + Math.cos(t * 0.3 + phase * 0.6) * 0.7,
        );
      }
      attr.needsUpdate = true;
    },
  };
  return points;
}

function buildCloud(scale, seed) {
  const group = new THREE.Group();
  group.name = 'backyard-cloud';
  const material = new THREE.MeshStandardMaterial({
    color: 0xf2ede2,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.86,
  });
  const random = seededRandom(seed);
  const puffGeo = new THREE.SphereGeometry(1, 10, 8);
  const puffs = [
    [0, 0, 0, 1.25],
    [1.15, -0.12, 0.08, 0.95],
    [-1.18, -0.15, 0, 0.88],
    [0.5, 0.5, -0.1, 0.85],
    [-0.5, 0.4, 0.1, 0.78],
  ];
  for (const [x, y, z, r] of puffs) {
    const puff = new THREE.Mesh(puffGeo, material);
    puff.position.set(x + (random() - 0.5) * 0.1, y, z);
    puff.scale.set(r, r * 0.7, r);
    group.add(puff);
  }
  group.scale.setScalar(scale);
  group.userData = { kind: 'cloud', driftSpeed: 0.16 + random() * 0.18 };
  return group;
}

function buildSunOrb() {
  const group = new THREE.Group();
  group.name = 'sky-sun';
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(1.65, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xffe4b0, fog: false }),
  );
  group.add(orb);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfff0cf,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    fog: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(2.35, 18, 12), haloMat);
  group.add(halo);
  group.position.set(15.5, 21.5, -16);
  group.userData = { kind: 'sun' };
  return group;
}

// ---------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------

/**
 * Build the elaborate 3D suburban backyard diorama.
 *
 * @param {object} [options]
 * @param {object} [options.textures] Asset loader result (or raw texture map).
 * @param {THREE.Scene|object} [options.scene] Optional scene to attach the root group to.
 * @returns {{group: THREE.Group, horizonMesh: THREE.Mesh, windowMaterials: THREE.Material[], clouds: THREE.Group[], pollenSystem: THREE.Points, sunOrb: THREE.Group, dispose: Function}}
 */
export function createBackyardEnvironment({ textures = null, scene = null } = {}) {
  const { maps, bumps } = resolveTextures(textures);
  const group = new THREE.Group();
  group.name = 'backyard-environment';
  const windowMaterials = [];
  const clonedTextures = new Set();

  const horizonMesh = buildHorizonCyclorama({ maps });
  group.add(horizonMesh);

  group.add(buildLawn({ maps, bumps, ownedTextures: clonedTextures }));
  group.add(buildColonialHouse({ maps, bumps, windowMaterials, ownedTextures: clonedTextures }));
  group.add(buildCedarFence({ maps, bumps, ownedTextures: clonedTextures }));
  group.add(buildTrees());
  group.add(buildHedgesAndFlowerbeds({ maps, bumps, ownedTextures: clonedTextures }));
  group.add(buildGardenShed({ maps, bumps, windowMaterials, ownedTextures: clonedTextures }));
  group.add(buildGardenProps({ maps, bumps, ownedTextures: clonedTextures }));

  const pollenSystem = buildPollenSystem();
  group.add(pollenSystem);

  const clouds = [];
  for (let i = 0; i < 6; i += 1) {
    const cloud = buildCloud(1.1 + (i % 3) * 0.35, 0xc10d + i * 37);
    cloud.position.set(-19 + i * 7.5, 18.5 + (i % 2) * 2.6, -19 - (i % 2) * 2);
    group.add(cloud);
    clouds.push(cloud);
  }

  const sunOrb = buildSunOrb();
  group.add(sunOrb);

  let attachedToScene = false;
  if (scene && typeof scene.add === 'function') {
    scene.add(group);
    attachedToScene = true;
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (attachedToScene && scene && typeof scene.remove === 'function') {
      scene.remove(group);
    } else if (group.parent && typeof group.parent.remove === 'function') {
      group.parent.remove(group);
    }
    const geometries = new Set();
    const materials = new Set();
    group.traverse((node) => {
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
      if (geometry && typeof geometry.dispose === 'function') {
        try {
          geometry.dispose();
        } catch {
          /* ignore */
        }
      }
    }
    for (const texture of clonedTextures) {
      if (texture && typeof texture.dispose === 'function') {
        try {
          texture.dispose();
        } catch {
          /* ignore */
        }
      }
    }
    for (const material of materials) {
      if (material && typeof material.dispose === 'function') {
        try {
          material.dispose();
        } catch {
          /* ignore */
        }
      }
    }
  }

  return {
    group,
    horizonMesh,
    windowMaterials,
    clouds,
    pollenSystem,
    sunOrb,
    dispose,
  };
}
