import * as THREE from 'three';
import { JUNK_TYPE_BY_NAME, createPropMesh } from './junk.js';

/* ---------------------------------------------------------------------------
 * Cargo in a photographed pickup bed.
 *
 * The truck is shot in clean profile, so the bed is one line: the top of the
 * bed side, running from the cab to the tailgate. Cargo is placed BEHIND that
 * photograph: each item drops far enough that the bed wall covers its base,
 * then rises until its top clears the rail. That is how a loaded pickup
 * actually looks from the side — the wall hides everything below the rail —
 * and it costs nothing, because the truck cut-out already writes depth.
 *
 * Ray moves toward and away from the camera are projection-invariant, so every
 * item stays welded to its spot on the bed while the camera moves.
 * ------------------------------------------------------------------------- */

const ROLL_AXIS = new THREE.Vector3(0, 0, 1);

export const BED_U = [0.589, 0.982];    // cab end → tailgate, in photo u
export const BED_V = [0.300, 0.320];    // top of the bed rail at those ends

/* The load, in the order it gets thrown in, from the cab wall back.
 *   [prop, bx, poke, back]
 *   bx    0 = cab wall, 1 = tailgate
 *   poke  how far the top of the item clears the rail
 *   back  how far behind the truck photograph the item sits
 * A full load is 18 pieces in a ragged heap; `poke` is capped at 88% of the
 * item's own height so a base can never float in the gap above the rail.
 */
const CARGO = [
  ['sofa', 0.14, 0.94, 0.26],
  ['bag', 0.30, 0.58, 0.34],
  ['tire', 0.24, 0.74, 0.18],
  ['fridge', 0.40, 0.92, 0.20],
  ['box', 0.34, 0.48, 0.30],
  ['tarp', 0.50, 0.74, 0.16],
  ['bag', 0.45, 0.54, 0.32],
  ['pallet', 0.60, 0.62, 0.14],
  ['box', 0.55, 0.44, 0.28],
  ['drywall', 0.68, 0.66, 0.17],
  ['bag', 0.63, 0.52, 0.31],
  ['can', 0.75, 0.60, 0.15],
  ['box', 0.70, 0.44, 0.29],
  ['tire', 0.83, 0.70, 0.16],
  ['bag', 0.78, 0.50, 0.30],
  ['bucket', 0.865, 0.58, 0.18],
  ['bag', 0.825, 0.46, 0.28],
  ['box', 0.845, 0.40, 0.20],
];

/* The authored numbers above are tuned against the pricing truck, which is 3.2
 * units tall. Everything else is scaled from that, so both scenes show the same
 * load at the same proportions whatever size their truck is drawn at. */
const REFERENCE_HEIGHT = 3.2;

/** A bed's photo frame: the truck's local height, aspect and width. */
export function createBedFrame(height, aspect) {
  return { height, aspect, width: height * aspect };
}

/** Bed coordinate (bx along the rail) → position on the photo. */
export function bedPoint(frame, bx, out) {
  const u = BED_U[0] + (BED_U[1] - BED_U[0]) * bx;
  const v = BED_V[0] + (BED_V[1] - BED_V[0]) * bx;
  return out.set((u - 0.5) * frame.width, (1 - v) * frame.height, 0);
}

/** Turn the authored list into local-space slots in fill order. */
export function buildSlots(frame) {
  const unit = frame.height / REFERENCE_HEIGHT;

  return CARGO.map(([name, bx, poke, back], index) => {
    const type = JUNK_TYPE_BY_NAME[name];
    if (!type) return null;

    // Deterministic wobble so the pile looks handled, not extruded.
    const jitter = Math.sin((index + 1) * 12.9898) * 0.5 + 0.5;
    // Real objects are big: a sofa runs half the length of the bed.
    const scale = (0.82 + jitter * 0.14) * unit;
    const height = (type.size / type.aspect) * scale;

    return {
      type,
      scale,
      height,
      bx,
      back: back * unit,
      // Never show more than the top 88% of an item: the base stays behind
      // the bed side, so nothing can float above the rail.
      poke: Math.min(poke * unit, height * 0.88),
      roll: (jitter - 0.5) * 0.18,
    };
  }).filter(Boolean);
}

const _base = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _rightAxis = new THREE.Vector3();
const _upAxis = new THREE.Vector3();
const _roll = new THREE.Quaternion();

/**
 * Seat one item in the bed.
 *
 * The item's top is placed `poke` above the photographed rail and its base
 * hangs below it, behind the bed side, where the truck covers it. Then the
 * whole quad slides back along the view ray so it sits behind the photograph.
 * `ctx` carries the per-frame camera/truck space vectors:
 *   { cameraQuat, truckQuatInv, camLocal, upLocal }
 * and `lift` raises the item for the drop-in animation.
 *
 * `guardZ` (truck-local z of a tarp laid over the load) pushes the item back
 * until its whole camera-facing quad sits behind that plane. A tilted truck
 * turns the card's side edges toward the camera, so without the guard a sharp
 * corner can cut through the drape.
 */
export function placeInBed(mesh, slot, frame, ctx, lift = 0, guardZ = null) {
  bedPoint(frame, slot.bx, _base);
  _base.y += slot.poke - slot.height * 0.5;

  _aim.copy(_base).sub(ctx.camLocal).normalize();

  _roll.setFromAxisAngle(ROLL_AXIS, slot.roll);
  mesh.quaternion.copy(ctx.truckQuatInv).multiply(ctx.cameraQuat).multiply(_roll);

  // `aim` points away from the camera, so a positive push hides the piece
  // behind the photograph. Lift is added after, in camera-up space.
  _base.addScaledVector(_aim, slot.back).addScaledVector(ctx.upLocal, lift);

  if (guardZ !== null) {
    // How far the card's near corner reaches toward the camera, in truck space.
    _rightAxis.set(1, 0, 0).applyQuaternion(mesh.quaternion);
    _upAxis.set(0, 1, 0).applyQuaternion(mesh.quaternion);
    const near = Math.abs(_rightAxis.z) * mesh.scale.x * 0.5
      + Math.abs(_upAxis.z) * mesh.scale.y * 0.5;
    const over = _base.z + near - (guardZ - 0.008);
    if (over > 0) _base.addScaledVector(_aim, over / Math.max(0.25, -_aim.z));
  }

  mesh.position.copy(_base);
}

/**
 * A load that can be poured into a truck: the meshes, the per-frame placement,
 * and a staggered drop-in animation. Used by the hero so the cleared junk ends
 * up in the bed of the truck that hauls it away.
 */
export class BedLoad {
  constructor(truck, { count = 18, stagger = 0.065, drop = 1.15, dropSpeed = 4.6 } = {}) {
    this.truck = truck;
    this.frame = createBedFrame(truck.userData.height, truck.userData.aspect);
    this.stagger = stagger;
    this.drop = drop;
    this.dropSpeed = dropSpeed;
    this.clock = 0;
    this.done = true;

    this.ctx = {
      cameraQuat: new THREE.Quaternion(),
      truckQuatInv: new THREE.Quaternion(),
      camLocal: new THREE.Vector3(),
      upLocal: new THREE.Vector3(0, 1, 0),
    };
    this.truckInv = new THREE.Matrix4();

    this.meshes = buildSlots(this.frame).slice(0, count).map((slot, index) => {
      const mesh = createPropMesh(slot.type, slot.scale);
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.scale.setScalar(slot.type.size * slot.scale);
      mesh.userData.bed = slot;
      mesh.userData.index = index;
      mesh.userData.baseScale = slot.type.size * slot.scale;
      mesh.userData.lift = 0;
      truck.add(mesh);
      return mesh;
    });
  }

  /** Reset to an empty bed. */
  reset() {
    this.clock = 0;
    this.done = true;
    for (const mesh of this.meshes) {
      mesh.visible = false;
      mesh.userData.lift = 0;
    }
  }

  /** Start pouring the load in, one piece after another. */
  start() {
    this.reset();
    this.done = false;
  }

  /** Advance the drop-in animation. Call once per frame while the truck is out. */
  pour(dt) {
    if (this.done) return;
    this.clock += dt;

    // Only finished once every piece has been released *and* landed.
    let settled = this.clock >= (this.meshes.length - 1) * this.stagger;

    this.meshes.forEach((mesh, index) => {
      const data = mesh.userData;
      if (this.clock < index * this.stagger) return;
      if (!mesh.visible) {
        mesh.visible = true;
        data.lift = this.drop;
      }
      data.lift = Math.max(0, data.lift - dt * this.dropSpeed);
      if (data.lift > 0) settled = false;
    });

    if (settled) this.done = true;
  }

  /** Place every visible piece in the bed for this frame. */
  update(camera) {
    if (!this.truck.visible) return;

    this.truck.updateMatrixWorld();
    this.truckInv.copy(this.truck.matrixWorld).invert();
    this.ctx.camLocal
      .setFromMatrixPosition(camera.matrixWorld)
      .applyMatrix4(this.truckInv);
    this.ctx.cameraQuat.copy(camera.quaternion);
    this.ctx.truckQuatInv.copy(this.truck.quaternion).invert();
    this.ctx.upLocal
      .set(0, 1, 0)
      .applyQuaternion(this.ctx.cameraQuat)
      .applyQuaternion(this.ctx.truckQuatInv);

    for (const mesh of this.meshes) {
      if (!mesh.visible) continue;
      placeInBed(mesh, mesh.userData.bed, this.frame, this.ctx, mesh.userData.lift);
    }
  }
}
