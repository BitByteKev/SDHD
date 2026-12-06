import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { grainTexture, mulberry32 } from './util.js';

/* ---------------------------------------------------------------------------
 * Procedural junk. Every prop is built from primitives at runtime, so the
 * page ships no models and still has a rich, recognisable pile.
 * ------------------------------------------------------------------------- */

function put(geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = geometry.clone();
  const matrix = new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
  matrix.setPosition(x, y, z);
  g.applyMatrix4(matrix);
  return g;
}

/** Merge geometries without worrying about indexed/non-indexed mismatches. */
function mergeAll(geometries) {
  const parts = geometries.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const attributes = parts.map((g) => g.getAttribute(name));
    if (attributes.some((a) => !a)) continue;
    const total = attributes.reduce((sum, a) => sum + a.array.length, 0);
    const array = new Float32Array(total);
    let offset = 0;
    for (const attribute of attributes) {
      array.set(attribute.array, offset);
      offset += attribute.array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(array, attributes[0].itemSize));
  }
  return merged;
}

const roundedBox = (w, h, d, radius = 0.02, segments = 2) =>
  new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, Math.min(w, h, d) / 2.05));

function sofaGeometry() {
  return mergeAll([
    put(roundedBox(1.85, 0.34, 0.86, 0.06), 0, 0.17, 0),
    put(roundedBox(1.85, 0.62, 0.22, 0.06), 0, 0.5, -0.32),
    put(roundedBox(0.22, 0.52, 0.86, 0.06), -0.82, 0.42, 0),
    put(roundedBox(0.22, 0.52, 0.86, 0.06), 0.82, 0.42, 0),
    put(roundedBox(0.78, 0.16, 0.62, 0.06), -0.42, 0.42, 0.06),
    put(roundedBox(0.78, 0.16, 0.62, 0.06), 0.42, 0.42, 0.06),
  ]);
}

function fridgeGeometry() {
  return mergeAll([
    put(roundedBox(0.86, 1.8, 0.76, 0.05), 0, 0, 0),
    put(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 8), 0.44, 0.22, 0.39),
    put(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 8), 0.44, -0.55, 0.39),
    put(new THREE.BoxGeometry(0.7, 0.012, 0.02), 0, 0.02, 0.385),
    put(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), -0.32, -0.94, 0.28),
    put(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8), 0.32, -0.94, 0.28),
  ]);
}

function palletGeometry() {
  const parts = [];
  for (let i = 0; i < 3; i += 1) {
    parts.push(put(roundedBox(1.2, 0.09, 0.11, 0.015), 0, -0.1, -0.44 + i * 0.44));
  }
  for (let i = 0; i < 5; i += 1) {
    parts.push(put(roundedBox(0.16, 0.05, 1.0, 0.012), -0.5 + i * 0.25, 0, 0));
  }
  for (let i = 0; i < 3; i += 1) {
    parts.push(put(roundedBox(1.2, 0.07, 0.11, 0.015), 0, 0.1, -0.44 + i * 0.44));
  }
  return mergeAll(parts);
}

function bucketGeometry() {
  return mergeAll([
    put(new THREE.CylinderGeometry(0.27, 0.21, 0.42, 18, 1, true), 0, 0, 0),
    put(new THREE.CircleGeometry(0.21, 18), 0, -0.21, 0, Math.PI / 2),
  ]);
}

const CARD = [0xb87d40, 0xa66a33, 0xc08a4e, 0x8f5c2c];
const WOOD = [0x8a6234, 0x7a5329, 0x9c7440];
const BONE = [0xc9c2ad, 0xb9b19c, 0xd6cfba];

export const JUNK_TYPES = [
  {
    name: 'cardboard',
    count: 26,
    geometry: mergeAll([
      put(roundedBox(1.5, 0.09, 1.05, 0.012), 0, 0, 0),
      put(roundedBox(0.78, 0.07, 1.0, 0.012), 0.56, 0.16, 0, 0, 0, 0.55),
    ]),
    colors: CARD,
    roughness: 0.92,
    metalness: 0,
    grain: true,
    scale: [0.5, 0.78],
    spin: 0.05,
  },
  {
    name: 'box',
    count: 24,
    geometry: roundedBox(0.74, 0.74, 0.74, 0.03),
    colors: CARD,
    roughness: 0.9,
    metalness: 0,
    grain: true,
    scale: [0.45, 0.8],
    spin: 0.08,
  },
  {
    name: 'mattress',
    count: 8,
    geometry: roundedBox(1.85, 0.32, 1.25, 0.13, 3),
    colors: BONE,
    roughness: 0.88,
    metalness: 0,
    grain: true,
    scale: [0.55, 0.72],
    spin: 0.03,
  },
  {
    name: 'sofa',
    count: 5,
    geometry: sofaGeometry(),
    colors: [0x4c6a8c, 0x6f5b4c, 0x3d554a, 0x5a3f78, 0x7a4f42],
    roughness: 0.95,
    metalness: 0,
    scale: [0.62, 0.8],
    spin: 0.02,
  },
  {
    name: 'fridge',
    count: 4,
    geometry: fridgeGeometry(),
    colors: [0xd9dee4, 0xc3c9cf, 0xe6e9ec],
    roughness: 0.35,
    metalness: 0.55,
    scale: [0.62, 0.78],
    spin: 0.015,
  },
  {
    name: 'tire',
    count: 9,
    geometry: mergeAll([
      put(new THREE.TorusGeometry(0.43, 0.16, 10, 26)),
      put(new THREE.CylinderGeometry(0.23, 0.23, 0.22, 16), 0, 0, 0, Math.PI / 2),
    ]),
    colors: [0x1b1b1f, 0x222226, 0x141417],
    roughness: 0.98,
    metalness: 0,
    scale: [0.6, 0.85],
    spin: 0.06,
  },
  {
    name: 'pallet',
    count: 6,
    geometry: palletGeometry(),
    colors: WOOD,
    roughness: 0.9,
    metalness: 0,
    grain: true,
    scale: [0.6, 0.85],
    spin: 0.03,
  },
  {
    name: 'drywall',
    count: 10,
    geometry: roundedBox(1.95, 0.07, 1.3, 0.012),
    colors: BONE,
    roughness: 0.94,
    metalness: 0,
    grain: true,
    scale: [0.5, 0.72],
    spin: 0.05,
  },
  {
    name: 'pipe',
    count: 10,
    geometry: mergeAll([
      put(new THREE.CylinderGeometry(0.055, 0.055, 1.7, 10)),
      put(new THREE.CylinderGeometry(0.062, 0.062, 0.1, 10), 0, 0.62, 0),
    ]),
    colors: [0x6d757e, 0x7f8891, 0x5b636b],
    roughness: 0.5,
    metalness: 0.6,
    scale: [0.62, 0.9],
    spin: 0.09,
  },
  {
    name: 'bucket',
    count: 12,
    geometry: bucketGeometry(),
    colors: [0xe0611f, 0x2f6fd8, 0x2fa82a, 0xf0c31f, 0x9a2fd8],
    roughness: 0.55,
    metalness: 0.05,
    scale: [0.65, 0.95],
    spin: 0.1,
  },

  {
    name: 'bag',
    count: 16,
    geometry: mergeAll([
      put(new THREE.SphereGeometry(0.34, 12, 10), 0, 0, 0, 0, 0, 0),
      put(new THREE.CylinderGeometry(0.05, 0.1, 0.14, 8), 0, 0.36, 0),
    ]),
    colors: [0x14231b, 0x1b1f26, 0x22352a, 0x121419],
    roughness: 0.38,
    metalness: 0.05,
    scale: [0.62, 1.0],
    spin: 0.04,
  },
  {
    name: 'tarp',
    count: 8,
    geometry: roundedBox(1.62, 0.05, 1.2, 0.02),
    colors: [0x0d7f96, 0x2268b4, 0x2a8b57, 0x137a8c],
    roughness: 0.62,
    metalness: 0.05,
    scale: [0.6, 0.85],
    spin: 0.03,
  },
  {
    name: 'can',
    count: 14,
    geometry: mergeAll([
      put(new THREE.CylinderGeometry(0.21, 0.21, 0.48, 16), 0, 0, 0),
      put(new THREE.TorusGeometry(0.21, 0.025, 6, 18), 0, 0.24, 0, Math.PI / 2),
    ]),
    colors: [0xb9c0c7, 0x8d949c, 0xc94f3d, 0xd8c7a4],
    roughness: 0.45,
    metalness: 0.55,
    scale: [0.6, 0.85],
    spin: 0.08,
  },
  {
    name: 'plank',
    count: 9,
    geometry: roundedBox(2.5, 0.09, 0.2, 0.015),
    colors: WOOD,
    roughness: 0.92,
    metalness: 0,
    grain: true,
    scale: [0.6, 0.85],
    spin: 0.05,
  },
];

/**
 * A cloud of junk made of one InstancedMesh per prop type.
 * Items are animated on the CPU: bobbing, suction, capture.
 */
export class JunkField {
  constructor({ countScale = 1, shadows = true, seed = 7, focus = new THREE.Vector3(1.15, -0.05, 0) } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'junk-field';
    this.items = [];
    this.meshes = [];
    this.total = 0;
    this.cleared = 0;
    this.focus = focus.clone();
    this.random = mulberry32(seed);
    this.dummy = new THREE.Object3D();
    this.grain = grainTexture();
    this.grain.repeat.set(2, 2);

    const rng = this.random;
    let typeIndex = 0;

    // Heap geometry: a wide, dense base tapering to a ragged crown so the
    // pile reads as a real mound of junk instead of a floating cloud.
    const BASE_Y = -2.3;
    const HEIGHT = 4.35;
    const BASE_RADIUS = 2.42;

    for (const type of JUNK_TYPES) {
      const count = Math.max(1, Math.round(type.count * countScale));
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: type.grain ? this.grain : null,
        bumpMap: type.grain ? this.grain : null,
        bumpScale: 0.02,
        roughness: type.roughness,
        metalness: type.metalness,
        envMapIntensity: 0.14,
      });

      const mesh = new THREE.InstancedMesh(type.geometry, material, count);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      this.meshes.push(mesh);

      for (let i = 0; i < count; i += 1) {
        const angle = (typeIndex * 1.7 + i) * 2.39996323;
        // Bias items toward the bottom so the mound has weight and overlap.
        const t = Math.pow((i + rng()) / count, 0.85) * 0.55 + Math.pow(rng(), 1.7) * 0.45;
        const y = BASE_Y + t * HEIGHT;
        const maxRadius = BASE_RADIUS * Math.pow(1 - t, 0.92) + 0.22;
        const radius = maxRadius * Math.pow(rng(), 0.42);

        const x = Math.cos(angle) * radius * 1.02;
        const z = Math.sin(angle) * radius * 0.78 - 0.85;

        const base = new THREE.Vector3(x + this.focus.x * 0.35, y, z);
        const item = {
          type,
          mesh,
          index: i,
          base,
          pos: base.clone(),
          home: base.clone(),
          offset: new THREE.Vector3(),
          vel: new THREE.Vector3(),
          rot: new THREE.Euler(
            rng() * Math.PI * 2,
            rng() * Math.PI * 2,
            rng() * Math.PI * 2,
          ),
          spin: new THREE.Vector3(
            (rng() - 0.5) * type.spin,
            (rng() - 0.5) * type.spin,
            (rng() - 0.5) * type.spin,
          ),
          phase: rng() * Math.PI * 2,
          bob: 0.03 + rng() * 0.09,
          scale: type.scale[0] + rng() * (type.scale[1] - type.scale[0]),
          spawn: 0,
          spawnTimer: 0,
          spawnDelay: rng() * 0.9,
          state: 'idle',
          timer: 0,
          captureTo: new THREE.Vector3(),
        };

        const color = new THREE.Color(type.colors[Math.floor(rng() * type.colors.length)]);
        color.offsetHSL((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.07);
        mesh.setColorAt(i, color);

        this.items.push(item);
      }

      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      typeIndex += 1;
    }

    this.total = this.items.length;
    this.syncAll();
  }

  /** Copy the current item transforms into the instanced buffers. */
  syncAll() {
    for (const item of this.items) {
      const { dummy } = this;
      dummy.position.copy(item.pos);
      dummy.rotation.copy(item.rot);
      const s = item.scale * item.spawn;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      item.mesh.setMatrixAt(item.index, dummy.matrix);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, elapsed) {
    const { dummy } = this;
    let dirty = false;

    for (const item of this.items) {
      if (item.spawn < 1) {
        // Debris rains into place in a ragged cascade instead of popping in
        // all at once, which sells the "pile" on first paint.
        item.spawnTimer += dt;
        if (item.spawnTimer < item.spawnDelay) continue;
        item.spawn = Math.min(1, item.spawn + dt * 2.7);
        dirty = true;
      }

      if (item.state === 'idle') {
        // Displacement from a sweep springs back to the resting cloud.
        item.offset.multiplyScalar(Math.exp(-dt * 1.6));
        item.pos.x = item.home.x + item.offset.x + Math.sin(elapsed * 0.42 + item.phase) * 0.055;
        item.pos.y = item.home.y + item.offset.y + Math.sin(elapsed * 0.6 + item.phase * 1.4) * item.bob;
        item.pos.z = item.home.z + item.offset.z + Math.cos(elapsed * 0.35 + item.phase) * 0.055;
        item.rot.x += item.spin.x * dt;
        item.rot.y += item.spin.y * dt;
        item.rot.z += item.spin.z * dt;
      } else if (item.state === 'capture') {
        item.timer += dt;
        const t = Math.min(1, item.timer / 0.32);
        item.pos.lerp(item.captureTo, Math.min(1, dt * (10 + t * 16)));
        item.rot.x += dt * 6;
        item.rot.y += dt * 8;
        item.rot.z += dt * 4;
        const s = 1 - t;
        dummy.position.copy(item.pos);
        dummy.rotation.copy(item.rot);
        dummy.scale.setScalar(item.scale * s * s);
        dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, dummy.matrix);
        dirty = true;
        if (t >= 1) {
          item.state = 'gone';
          item.spawn = 0;
        }
        continue;
      } else if (item.state === 'gone') {
        dummy.position.copy(item.pos);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, dummy.matrix);
        dirty = true;
        continue;
      } else if (item.state === 'returning') {
        item.timer += dt;
        const t = Math.min(1, item.timer / 0.7);
        const ease = 1 - Math.pow(1 - t, 3);
        item.pos.lerpVectors(item.captureFrom || item.pos, item.home, Math.min(1, dt * 6));
        item.spawn = Math.min(1, item.spawn + dt * 3);
        if (t >= 1) {
          item.state = 'idle';
          item.pos.copy(item.home);
          item.spawn = 1;
        }
      }

      dummy.position.copy(item.pos);
      if (item.spawn < 1) dummy.position.y += (1 - item.spawn) * (1 - item.spawn) * 2.6;
      dummy.rotation.copy(item.rot);
      dummy.scale.setScalar(item.scale * item.spawn);
      dummy.updateMatrix();
      item.mesh.setMatrixAt(item.index, dummy.matrix);
      dirty = true;
    }

    if (dirty) {
      for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Pull junk towards a point in space. Returns the number of items captured.
   */
  attract(point, radius, dt, onCapture) {
    let captured = 0;
    const pull = radius * 1.9;
    const dir = new THREE.Vector3();
    const swirl = new THREE.Vector3();

    for (const item of this.items) {
      if (item.state !== 'idle' || item.spawn < 0.35) continue;

      const px = item.home.x + item.offset.x;
      const py = item.home.y + item.offset.y;
      const pz = item.home.z + item.offset.z;
      dir.set(point.x - px, point.y - py, point.z - pz);
      const distance = dir.length();

      if (distance < pull) {
        const strength = 1 - distance / pull;
        dir.multiplyScalar(1 / (distance || 1));
        swirl.set(-dir.z * 0.85, 0.55, dir.x * 0.85);
        item.offset.addScaledVector(dir, strength * strength * 22 * dt);
        item.offset.addScaledVector(swirl, strength * 2.6 * dt);

        if (distance < radius * 0.4) {
          this.beginCapture(item, point);
          captured += 1;
          if (onCapture) onCapture(item);
        }
      }
    }

    return captured;
  }

  beginCapture(item, point) {
    if (item.state !== 'idle') return false;
    item.state = 'capture';
    item.timer = 0;
    item.captureTo.copy(point);
    item.offset.set(0, 0, 0);
    this.cleared += 1;
    return true;
  }

  reset() {
    for (const item of this.items) {
      item.state = 'idle';
      item.vel.set(0, 0, 0);
      item.offset.set(0, 0, 0);
      item.pos.copy(item.home);
      item.spawn = 0;
      item.spawnTimer = 0;
      item.spawnDelay = Math.random() * 0.7;
      item.timer = 0;
    }
    this.cleared = 0;
  }

  get ratio() {
    return this.total ? this.cleared / this.total : 0;
  }
}
