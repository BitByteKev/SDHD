import * as THREE from 'three';
import { mulberry32 } from './util.js';

/* ---------------------------------------------------------------------------
 * Photographic junk. Every prop is a real studio photograph, cut out with
 * Higgsfield's background remover and shipped as a small WebP. Each item is a
 * camera-facing quad, so the pile keeps its lighting and detail at any size
 * while the suction, capture and respawn physics stay exactly the same.
 * ------------------------------------------------------------------------- */

const ASSET_BASE = new URL('../assets/junk/', import.meta.url);
const textureLoader = new THREE.TextureLoader();
const textureCache = new Map();

/**
 * Props are stored as square-ish studio shots with the object cut out.
 * `size` is the world width of the visible object; `aspect` keeps the photo
 * from stretching.
 */
export const JUNK_TYPES = [
  { name: 'cardboard', file: 'cardboard.webp', count: 10, size: 1.5, aspect: 1.438 },
  { name: 'box', file: 'box.webp', count: 26, size: 0.78, aspect: 1.116 },
  { name: 'mattress', file: 'mattress.webp', count: 8, size: 1.75, aspect: 1.587 },
  { name: 'sofa', file: 'sofa.webp', count: 5, size: 2.05, aspect: 1.634 },
  { name: 'fridge', file: 'fridge.webp', count: 3, size: 0.95, aspect: 0.56 },
  { name: 'tire', file: 'tire.webp', count: 9, size: 0.9, aspect: 0.737 },
  { name: 'pallet', file: 'pallet.webp', count: 5, size: 1.4, aspect: 1.53 },
  { name: 'drywall', file: 'drywall.webp', count: 3, size: 1.7, aspect: 1.352 },
  { name: 'pipe', file: 'pipe.webp', count: 4, size: 1.7, aspect: 1.428 },
  { name: 'bucket', file: 'bucket.webp', count: 12, size: 0.62, aspect: 0.74 },
  { name: 'bag', file: 'bag.webp', count: 20, size: 0.72, aspect: 0.74 },
  { name: 'tarp', file: 'tarp.webp', count: 7, size: 1.35, aspect: 1.223 },
  { name: 'can', file: 'can.webp', count: 9, size: 0.55, aspect: 0.784 },
  { name: 'plank', file: 'plank.webp', count: 4, size: 2.2, aspect: 1.506 },
];

export const JUNK_TYPE_BY_NAME = Object.fromEntries(JUNK_TYPES.map((t) => [t.name, t]));

/** Shared texture per prop type so the hero and the pricing scene agree. */
export function getJunkTexture(type, onLoad) {
  const cached = textureCache.get(type.name);
  if (cached) {
    if (onLoad) {
      if (cached.image) onLoad(cached);
      else cached.userData.callbacks.push(onLoad);
    }
    return cached;
  }

  const texture = textureLoader.load(
    new URL(type.file, ASSET_BASE).href,
    (loaded) => {
      for (const fn of loaded.userData.callbacks) fn(loaded);
      loaded.userData.callbacks.length = 0;
    },
    undefined,
    () => {
      // A missing cutout should never freeze the pile on screen.
      for (const fn of texture.userData.callbacks) fn(texture);
      texture.userData.callbacks.length = 0;
    },
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.userData = { callbacks: onLoad ? [onLoad] : [] };
  textureCache.set(type.name, texture);
  return texture;
}

/** Shared cut-out material for a prop type (photo-lit, unlit by the scene). */
export function getJunkMaterial(type) {
  if (!type.material) {
    type.material = new THREE.MeshBasicMaterial({
      map: getJunkTexture(type),
      transparent: true,
      alphaTest: 0.28,
      depthWrite: true,
      toneMapped: true,
      // Fog would grey out the photographs; depth is carried by the
      // per-instance tint instead.
      fog: false,
      // Mirrored instances are common here, so the quads render both ways.
      side: THREE.DoubleSide,
    });
  }
  return type.material;
}

/** A single camera-facing prop, used by the pricing scene. */
export function createPropMesh(type, scale = 1) {
  const geometry = new THREE.PlaneGeometry(1, 1 / type.aspect);
  const mesh = new THREE.Mesh(geometry, getJunkMaterial(type));
  mesh.scale.setScalar(type.size * scale);
  mesh.userData.junkType = type;
  return mesh;
}

const ROLL_AXIS = new THREE.Vector3(0, 0, 1);

/**
 * A cloud of junk made of one InstancedMesh per prop type.
 * Items are animated on the CPU: bobbing, suction, capture.
 */
export class JunkField {
  constructor({ countScale = 1, seed = 7, focus = new THREE.Vector3(1.15, -0.05, 0) } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'junk-field';
    this.items = [];
    this.meshes = [];
    this.total = 0;
    this.cleared = 0;
    this.ready = false;
    this.pendingTextures = 0;
    this.focus = focus.clone();
    this.random = mulberry32(seed);
    this.dummy = new THREE.Object3D();
    this.cameraQuat = new THREE.Quaternion();
    this.rollQuat = new THREE.Quaternion();
    this.spinQuat = new THREE.Quaternion();

    const rng = this.random;
    let typeIndex = 0;

    // Heap geometry: a wide, dense base tapering to a ragged crown so the
    // pile reads as a real mound of junk instead of a floating cloud.
    const BASE_Y = -2.3;
    const HEIGHT = 4.35;
    const BASE_RADIUS = 2.12;

    for (const type of JUNK_TYPES) {
      const count = Math.max(1, Math.round(type.count * countScale));
      const material = getJunkMaterial(type);

      const geometry = new THREE.PlaneGeometry(1, 1 / type.aspect);
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      this.meshes.push(mesh);

      this.pendingTextures += 1;
      getJunkTexture(type, () => {
        this.pendingTextures -= 1;
        if (this.pendingTextures <= 0) this.ready = true;
      });

      for (let i = 0; i < count; i += 1) {
        const angle = (typeIndex * 1.7 + i) * 2.39996323;
        // Bias items toward the bottom so the mound has weight and overlap.
        const t = Math.pow((i + rng()) / count, 0.85) * 0.55 + Math.pow(rng(), 1.7) * 0.45;
        const y = BASE_Y + t * HEIGHT;
        const maxRadius = BASE_RADIUS * Math.pow(1 - t, 1.05) + 0.2;
        const radius = maxRadius * Math.pow(rng(), 0.72);

        const x = Math.cos(angle) * radius * 1.02;
        const z = Math.sin(angle) * radius * 0.72 - 0.85;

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
          // Photos are shot from a three-quarter angle, so a little roll keeps
          // the pile from looking like a wall of stickers.
          roll: (rng() - 0.5) * 0.34,
          flip: rng() < 0.45,
          phase: rng() * Math.PI * 2,
          bob: 0.03 + rng() * 0.09,
          scale: (type.size ?? 0.9) * (0.86 + rng() * 0.28),
          spawn: 0,
          spawnTimer: 0,
          spawnDelay: rng() * 0.9,
          state: 'idle',
          timer: 0,
          captureTo: new THREE.Vector3(),
        };

        // Depth tint: items buried in the pile sit in shadow, items at the
        // front hold the studio light. The scene's lime rim light lands on the
        // right of the pile and its purple fill on the left, so the photos
        // pick up the same colour grade instead of looking pasted on.
        const depth = THREE.MathUtils.clamp((z + 2.7) / 3.8, 0, 1);
        // Items near the base of the mound sit in its own shadow, which is
        // what stops the lower props from looking like they float.
        const height = THREE.MathUtils.clamp((y - BASE_Y) / HEIGHT, 0, 1);
        const lum = (0.28 + depth * 0.7) * (0.74 + height * 0.34);
        const side = THREE.MathUtils.clamp(x / 2.1, -1, 1);
        const tint = new THREE.Color(
          lum * (1 + 0.07 * side),
          lum,
          lum * (1 - 0.07 * side),
        );
        tint.offsetHSL(0, 0, (rng() - 0.5) * 0.04);
        mesh.setColorAt(i, tint);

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
      this.writeMatrix(item, this.cameraQuat);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }

  /** Billboard the quad towards the camera, keeping the per-item roll. */
  writeMatrix(item, cameraQuat, hidden = false) {
    const { dummy } = this;
    dummy.position.copy(item.pos);
    this.rollQuat.setFromAxisAngle(ROLL_AXIS, item.roll);
    dummy.quaternion.copy(cameraQuat).multiply(this.rollQuat);
    this.applyScale(item, hidden ? 0.0001 : item.scale * item.spawn);
    dummy.updateMatrix();
    item.mesh.setMatrixAt(item.index, dummy.matrix);
  }

  /** Scale a quad, mirroring some instances so one photo never repeats twice. */
  applyScale(item, s) {
    const sx = item.flip ? -s : s;
    this.dummy.scale.set(sx, s, s);
  }

  update(dt, elapsed, camera) {
    if (camera) this.cameraQuat.copy(camera.quaternion);
    let dirty = false;

    for (const item of this.items) {
      if (item.spawn < 1) {
        if (!this.ready) continue;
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
      } else if (item.state === 'capture') {
        item.timer += dt;
        const t = Math.min(1, item.timer / 0.32);
        item.pos.lerp(item.captureTo, Math.min(1, dt * (10 + t * 16)));
        item.rot.x += dt * 6;
        item.rot.y += dt * 8;
        item.rot.z += dt * 4;
        const s = 1 - t;
        this.dummy.position.copy(item.pos);
        this.spinQuat.setFromEuler(item.rot);
        this.dummy.quaternion.copy(this.spinQuat);
        this.applyScale(item, item.scale * s * s);
        this.dummy.updateMatrix();
        item.mesh.setMatrixAt(item.index, this.dummy.matrix);
        dirty = true;
        if (t >= 1) {
          item.state = 'gone';
          item.spawn = 0;
        }
        continue;
      } else if (item.state === 'gone') {
        this.writeMatrix(item, this.cameraQuat, true);
        dirty = true;
        continue;
      } else if (item.state === 'returning') {
        item.timer += dt;
        const t = Math.min(1, item.timer / 0.7);
        item.pos.lerpVectors(item.captureFrom || item.pos, item.home, Math.min(1, dt * 6));
        item.spawn = Math.min(1, item.spawn + dt * 3);
        if (t >= 1) {
          item.state = 'idle';
          item.pos.copy(item.home);
          item.spawn = 1;
        }
      }

      this.dummy.position.copy(item.pos);
      if (item.spawn < 1) {
        this.dummy.position.y += (1 - item.spawn) * (1 - item.spawn) * 2.6;
      }
      this.rollQuat.setFromAxisAngle(ROLL_AXIS, item.roll);
      this.dummy.quaternion.copy(this.cameraQuat).multiply(this.rollQuat);
      this.applyScale(item, item.scale * item.spawn);
      this.dummy.updateMatrix();
      item.mesh.setMatrixAt(item.index, this.dummy.matrix);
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
