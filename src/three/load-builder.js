import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPhotoTruck, TRUCK_ASPECT } from './truck.js';
import { JUNK_TYPE_BY_NAME, createPropMesh } from './junk.js';
import { clamp, damp, getQuality, makeRenderer, observeSize } from './util.js';

const ROLL_AXIS = new THREE.Vector3(0, 0, 1);

const TIERS = {
  single: { count: 1 },
  half: { count: 9 },
  full: { count: 18 },
};

const TRUCK_HEIGHT = 3.2;
const TRUCK_WIDTH = TRUCK_HEIGHT * TRUCK_ASPECT;

/* The truck is a photograph of a flatbed seen almost edge-on, so the deck is
 * only a thin band of pixels. Cargo is therefore laid out in *photo*
 * coordinates — bx along the bed, by across its width — and each item is
 * pushed along the view ray. Moving along that ray leaves an item's projected
 * position untouched, so the base of every box stays welded to the deck while
 * the load still gets real depth ordering in the scene.
 */
const BED_U = [0.695, 0.955];        // headboard → tailgate, in photo u
const DECK_FAR_V = [0.358, 0.381];   // far edge of the deck surface
const DECK_NEAR_V = [0.457, 0.492];  // near edge (lips over the side skirt)

// What gets loaded: three items per column, column by column from the
// headboard back, so a half load reads as a heap against the headboard.
const CARGO_ORDER = [
  'sofa', 'box', 'bag',
  'cardboard', 'bag', 'can',
  'tire', 'box', 'bag',
  'plank', 'bag', 'box',
  'cardboard', 'bag', 'tire',
  'box', 'tarp', 'can',
];

const COLUMN_BX = [0.2, 0.34, 0.48, 0.62, 0.77, 0.92];
// The deck is almost edge-on, so `by` stays in the near half of the band:
// junk parked on the far edge reads as hovering over the empty bed.
const COLUMN_BY = [0.9, 0.74, 0.92, 0.72, 0.86, 0.78];
const COLUMN_STACK = 3;

/** Photo coordinate on the deck surface → position on the truck quad. */
function bedPoint(bx, by, out) {
  const u = BED_U[0] + (BED_U[1] - BED_U[0]) * bx;
  const far = DECK_FAR_V[0] + (DECK_FAR_V[1] - DECK_FAR_V[0]) * bx;
  const near = DECK_NEAR_V[0] + (DECK_NEAR_V[1] - DECK_NEAR_V[0]) * bx;
  const v = far + (near - far) * by;
  return out.set((u - 0.5) * TRUCK_WIDTH, (1 - v) * TRUCK_HEIGHT, 0);
}

/* How the bed fills: a full row across the deck, then the second row stacked
 * on the first, then the third. Slots are numbered layer-major so a partial
 * tier never shows an item resting on thin air. */
function buildSlots() {
  const slots = [];
  let index = 0;

  COLUMN_BX.forEach((bx, column) => {
    let stack = 0;
    for (let level = 0; level < COLUMN_STACK; level += 1) {
      const type = JUNK_TYPE_BY_NAME[CARGO_ORDER[index % CARGO_ORDER.length]];
      if (!type) return;

      // Deterministic wobble so the pile looks handled, not extruded.
      const jitter = Math.sin((index + 1) * 12.9898) * 0.5 + 0.5;
      // Sized against the bed in the photograph, not against the truck: the
      // deck is foreshortened, so a 0.5-wide box would swallow a third of it.
      const scale = 0.38 + jitter * 0.1;
      const height = (type.size / type.aspect) * scale;
      // Stacks lean back slightly, and each column sits a little further back
      // than the one in front of it, like a heap thrown onto the deck.
      const by = clamp(COLUMN_BY[column] + (1 - level) * 0.05, 0.06, 0.97);

      slots[index] = {
        type,
        scale,
        bx: bx + (jitter - 0.5) * 0.035,
        by,
        stack,
        height,
        // Depth along the view ray: items toward the front of the bed sit
        // closer to the camera, so they draw over the ones behind them.
        depth: 0.05 + by * 0.2,
      };
      stack += height * 0.86;
      index += 1;
    }
  });
  return slots;
}

/** Soft contact shadow so each item bites into the deck below it. */
let shadowTexture = null;
function getShadowTexture() {
  if (shadowTexture) return shadowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 32, 2, 64, 32, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);
  shadowTexture = new THREE.CanvasTexture(canvas);
  return shadowTexture;
}

/**
 * Interactive pricing visual: pick a load size and watch the flatbed fill up.
 * The truck and every piece of cargo are photographs, so the scene reads as a
 * real yard photo instead of a low-poly sketch.
 */
export class LoadBuilder {
  constructor(root, { quality = getQuality() } = {}) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.stage = root.querySelector('.load-stage') || this.canvas;
    this.quality = quality;
    this.tier = 'half';
    this.running = true;
    this.visible = false;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rotation = 0;
    this.targetRotation = 0;
    this.dragging = false;
    this.lastX = 0;
    this.autoRotate = 0;
    this.cameraQuat = new THREE.Quaternion();
    this.truckQuatInv = new THREE.Quaternion();
    this.rollQuat = new THREE.Quaternion();
    this.camLocal = new THREE.Vector3();
    this.upLocal = new THREE.Vector3(0, 1, 0);
    this.base = new THREE.Vector3();
    this.aim = new THREE.Vector3();
    this.truckInv = new THREE.Matrix4();

    this.init();
    window.__loadBuilder = this;
  }

  init() {
    const q = this.quality;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07060b, 0.028);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
    this.camera.position.set(0.8, 2.1, 9.4);
    this.camera.lookAt(0.3, 1.35, 0);

    this.renderer = makeRenderer(this.canvas, { ...q, shadows: false, dpr: Math.min(q.dpr, 1.6), msaa: 0 });
    this.renderer.setClearColor(0x000000, 0);

    this.scene.environment = this.buildEnvironment();

    this.buildLights();
    this.buildGround();

    this.truck = createPhotoTruck({ height: TRUCK_HEIGHT });
    this.truck.position.set(0, 0.05, 0);
    this.scene.add(this.truck);

    this.buildCargo();
    this.bindEvents();

    this.setTier(this.tier, true);
    this.resize();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose?.();
    pmrem.dispose();
    return env;
  }

  buildLights() {
    const key = new THREE.DirectionalLight(0xf2ffe0, 2.7);
    key.position.set(5, 8, 6);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x9dff5c, 1.1);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);

    const fill = new THREE.PointLight(0x7a35ff, 40, 22, 2);
    fill.position.set(-5, 3, 5);
    this.scene.add(fill);

    this.scene.add(new THREE.HemisphereLight(0x7766ff, 0x0a0a10, 0.5));
  }

  buildGround() {
    // A soft pool of stage floor. A hard-edged disc would print a horizon
    // line across the card; this fades into the background instead.
    const floorCanvas = document.createElement('canvas');
    floorCanvas.width = 128;
    floorCanvas.height = 128;
    const fctx = floorCanvas.getContext('2d');
    const floorGrad = fctx.createRadialGradient(64, 64, 6, 64, 64, 64);
    floorGrad.addColorStop(0, 'rgba(26,24,38,1)');
    floorGrad.addColorStop(0.45, 'rgba(20,18,30,0.85)');
    floorGrad.addColorStop(1, 'rgba(12,11,20,0)');
    fctx.fillStyle = floorGrad;
    fctx.fillRect(0, 0, 128, 128);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 26),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(floorCanvas),
        transparent: true,
        depthWrite: false,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.01;
    this.scene.add(floor);

    // Contact shadow under the truck so the cut-out sits on the floor
    // instead of floating in front of it.
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(128, 64, 10, 128, 64, 126);
    grad.addColorStop(0, 'rgba(0,0,0,0.92)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.5)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    const texture = new THREE.CanvasTexture(canvas);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(TRUCK_WIDTH * 1.05, TRUCK_HEIGHT * 0.55),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.95 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.004, 0.1);
    this.scene.add(shadow);

    // Lime floor bounce: the same trick the hero uses to tie the brand colour
    // into the scene without washing out the photograph.
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gctx = glowCanvas.getContext('2d');
    const glowGrad = gctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    glowGrad.addColorStop(0, 'rgba(117,255,51,0.5)');
    glowGrad.addColorStop(0.5, 'rgba(98,0,224,0.18)');
    glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    gctx.fillStyle = glowGrad;
    gctx.fillRect(0, 0, 128, 128);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(TRUCK_WIDTH * 1.6, TRUCK_WIDTH * 0.9),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(glowCanvas),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.4,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(0, 0.002, 0.2);
    this.scene.add(glow);
  }

  buildCargo() {
    this.cargo = [];
    const slots = buildSlots();
    const rng = (() => {
      let s = 12345;
      return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    })();

    const shadowGeo = new THREE.PlaneGeometry(1, 0.34);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
      color: 0x000000,
    });

    slots.forEach((slot, i) => {
      const mesh = createPropMesh(slot.type, slot.scale);
      const width = slot.type.size * slot.scale;

      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.userData.bed = slot;
      mesh.userData.baseScale = width;
      mesh.userData.width = width;
      mesh.userData.roll = (rng() - 0.5) * 0.16;
      mesh.userData.drop = 1.2 + rng() * 1.4;
      mesh.userData.delay = i * 0.045;

      // Shadow lives in the truck group, not on the item, so it stays pinned
      // to the deck while the item is still falling into place.
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.visible = false;
      shadow.renderOrder = 1;
      mesh.userData.shadow = shadow;

      this.truck.add(mesh);
      this.truck.add(shadow);
      this.cargo.push(mesh);
    });
  }

  bindEvents() {
    this.resizeHandlers = [observeSize(this.stage, () => this.resize())];

    const onDown = (event) => {
      this.dragging = true;
      this.lastX = event.clientX;
      this.autoRotate = 0;
      this.root.classList.add('is-dragging');
      if (event.pointerId !== undefined) this.canvas.setPointerCapture?.(event.pointerId);
    };
    const onMove = (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.lastX;
      this.lastX = event.clientX;
      this.targetRotation = clamp(this.targetRotation + dx * 0.0034, -0.26, 0.26);
      this.autoRotate = 0;
    };
    const onUp = () => {
      this.dragging = false;
      this.root.classList.remove('is-dragging');
    };

    this.canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    this.cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    this.onVisibility = () => {
      this.running = !document.hidden;
    };
    document.addEventListener('visibilitychange', this.onVisibility);

    const io = new IntersectionObserver((entries) => {
      this.visible = entries[0].isIntersecting;
    }, { rootMargin: '200px' });
    io.observe(this.root);
    this.intersection = io;
  }

  setTier(tier, immediate = false) {
    if (!TIERS[tier]) return;
    this.tier = tier;
    const { count } = TIERS[tier];
    this.cargoClock = immediate ? 10 : 0;

    this.cargo.forEach((mesh, index) => {
      const shadow = mesh.userData.shadow;
      if (index >= count) {
        if (immediate) {
          mesh.visible = false;
          if (shadow) shadow.visible = false;
        } else {
          mesh.userData.removing = true;
        }
      } else {
        mesh.visible = true;
        if (shadow) shadow.visible = true;
        mesh.userData.removing = false;
        mesh.userData.drop = 1.2 + (index % 7) * 0.18;
        mesh.scale.setScalar(mesh.userData.baseScale);
        mesh.userData.delay = index * 0.045;
        if (immediate) {
          mesh.userData.drop = 0;
          mesh.userData.delay = 0;
          mesh.userData.removing = false;
        }
      }
    });

    for (const button of this.root.querySelectorAll('[data-load]')) {
      const active = button.dataset.load === tier;
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.classList.toggle('is-active', active);
    }
    const label = this.root.querySelector('[data-load-price]');
    if (label) label.textContent = this.root.querySelector(`[data-load="${tier}"]`)?.dataset.price || '';
    const note = this.root.querySelector('[data-load-note]');
    if (note) note.textContent = this.root.querySelector(`[data-load="${tier}"]`)?.dataset.note || '';
  }

  resize() {
    const width = this.canvas.clientWidth || this.stage.clientWidth;
    const height = this.canvas.clientHeight || this.stage.clientHeight;
    if (!width || !height) return;
    const aspect = width / height;
    const portrait = aspect < 1.15;
    this.camera.aspect = aspect;
    this.camera.fov = portrait ? 36 : 29;
    // Narrow stages need the camera further back so the truck never clips.
    const fit = Math.max(1, 1.4 / Math.min(aspect, 1.4));
    const dist = 9.8 * fit;
    this.camera.position.set(dist * 0.09, dist * 0.24, dist * 0.97);
    this.camera.lookAt(0.3, 1.52, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.mobile ? 1.6 : 1.9));
  }

  /* Seat one item on the deck and slide it toward the camera along the view
   * ray. Ray moves are projection-invariant, so the base stays glued to the
   * photograph while `lift` (the drop-in animation) rides up the screen. */
  updateCargoTransform(mesh, lift) {
    const bed = mesh.userData.bed;
    const shadow = mesh.userData.shadow;

    // Base of the stack, exactly on the photographed deck surface.
    bedPoint(bed.bx, bed.by, this.base);
    this.base.y += bed.stack;

    if (shadow) {
      shadow.position.copy(this.base);
      this.aim.copy(this.base).sub(this.camLocal).normalize();
      shadow.position.addScaledVector(this.aim, bed.depth * 0.92);
      shadow.position.y -= mesh.userData.width * 0.05;
      shadow.scale.setScalar(mesh.userData.width * 0.92);
      shadow.quaternion.copy(this.truckQuatInv).multiply(this.cameraQuat);
    }

    this.base.y += bed.height * 0.5;
    this.aim.copy(this.base).sub(this.camLocal).normalize();
    this.base.addScaledVector(this.aim, bed.depth).addScaledVector(this.upLocal, lift);
    mesh.position.copy(this.base);

    this.rollQuat.setFromAxisAngle(ROLL_AXIS, mesh.userData.roll);
    mesh.quaternion.copy(this.truckQuatInv).multiply(this.cameraQuat).multiply(this.rollQuat);
  }

  loop() {
    requestAnimationFrame(this.loop);
    if (!this.running || !this.visible) return;

    const dt = Math.min(0.05, this.clock ? this.clock.getDelta() : 0.016);
    if (!this.clock) this.clock = new THREE.Clock();

    const elapsed = this.clock.elapsedTime;

    if (!this.dragging && !this.reduced) {
      this.autoRotate += dt;
      if (this.autoRotate > 2.4) {
        this.targetRotation = damp(this.targetRotation, Math.sin(elapsed * 0.4) * 0.1, 1.1, dt);
      }
    }
    this.rotation = damp(this.rotation, this.targetRotation, 4, dt);
    this.truck.rotation.y = this.rotation;

    // Cargo stays square to the camera, so the photographs never turn into
    // paper-thin slivers when the truck tilts.
    this.cameraQuat.copy(this.camera.quaternion);
    this.truckQuatInv.copy(this.truck.quaternion).invert();

    // The camera and the screen-up direction, expressed in truck space, so
    // every item can be ray-cast onto the deck band of the photograph.
    this.truck.updateMatrixWorld();
    this.truckInv.copy(this.truck.matrixWorld).invert();
    this.camLocal.setFromMatrixPosition(this.camera.matrixWorld)
      .applyMatrix4(this.truckInv);
    this.upLocal.set(0, 1, 0)
      .applyQuaternion(this.cameraQuat)
      .applyQuaternion(this.truckQuatInv);

    this.cargoClock = (this.cargoClock || 0) + dt;
    for (const mesh of this.cargo) {
      const data = mesh.userData;
      if (!mesh.visible) continue;
      if (data.removing) {
        data.removeT = (data.removeT || 0) + dt;
        const fall = data.removeT * 3.2;
        this.updateCargoTransform(mesh, fall);
        mesh.scale.multiplyScalar(Math.exp(-dt * 7));
        if (data.shadow) data.shadow.visible = false;
        if (data.removeT > 0.5) {
          mesh.visible = false;
          data.removing = false;
          data.removeT = 0;
        }
        continue;
      }
      if (data.delay > this.cargoClock) continue;
      if (data.drop > 0.001) data.drop = Math.max(0, data.drop - dt * 9);
      this.updateCargoTransform(mesh, data.drop);
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.resizeHandlers?.forEach((fn) => fn());
    this.cleanup?.();
    this.intersection?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer.dispose();
  }
}

