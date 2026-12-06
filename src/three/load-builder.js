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

// Bed outline measured off the truck photograph: local x runs from the
// headboard to the tailgate, local y is the deck height at that point.
const BED_FRONT_X = 1.06;
const BED_REAR_X = 2.82;

function bedY(x) {
  const t = clamp((x - BED_FRONT_X) / (BED_REAR_X - BED_FRONT_X), 0, 1);
  return 1.58 - t * 0.08;
}

// What gets loaded, in order. The first slot is what "single item" shows.
const CARGO_ORDER = [
  'mattress', 'box', 'bag', 'cardboard', 'tire', 'can',
  'plank', 'box', 'bag', 'tarp', 'cardboard', 'tire',
  'box', 'bag', 'can', 'plank', 'box', 'bag',
];

/* How the bed fills: rear-most rows first, like a crew working from the
 * tailgate forward, then the second and third layer stacked on top. */
function buildSlots() {
  const slots = [];
  const layers = [
    { yOff: 0.0, z: 0.06, xs: [2.2, 2.56, 1.86, 2.7, 1.5, 1.2] },
    { yOff: 0.22, z: 0.12, xs: [2.62, 2.28, 1.94, 1.6, 1.28] },
    { yOff: 0.4, z: 0.18, xs: [2.48, 2.12, 1.76, 1.4] },
  ];
  for (const layer of layers) {
    for (const x of layer.xs) {
      slots.push({ x, yOff: layer.yOff, z: layer.z });
      if (slots.length >= CARGO_ORDER.length) break;
    }
    if (slots.length >= CARGO_ORDER.length) break;
  }
  return slots;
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

    slots.forEach((slot, i) => {
      const name = CARGO_ORDER[i % CARGO_ORDER.length];
      const type = JUNK_TYPE_BY_NAME[name];
      if (!type) return;

      const scale = 0.48 + rng() * 0.1;
      const mesh = createPropMesh(type, scale);
      const height = (type.size / type.aspect) * scale;

      mesh.position.set(
        slot.x + (rng() - 0.5) * 0.08,
        bedY(slot.x) + slot.yOff + height / 2,
        slot.z,
      );
      mesh.rotation.z = (rng() - 0.5) * 0.14;
      mesh.visible = false;
      mesh.userData.target = mesh.position.clone();
      mesh.userData.roll = mesh.rotation.z;
      mesh.userData.drop = 1.2 + rng() * 1.4;
      mesh.userData.delay = i * 0.045;
      this.truck.add(mesh);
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
      if (index >= count) {
        if (immediate) {
          mesh.visible = false;
        } else {
          mesh.userData.removing = true;
        }
      } else {
        mesh.visible = true;
        mesh.userData.removing = false;
        mesh.userData.drop = 1.2 + (index % 7) * 0.18;
        mesh.userData.delay = index * 0.045;
        if (immediate) {
          mesh.position.copy(mesh.userData.target);
          mesh.userData.drop = 0;
          mesh.userData.delay = 0;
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

    this.cargoClock = (this.cargoClock || 0) + dt;
    for (const mesh of this.cargo) {
      const data = mesh.userData;
      if (!mesh.visible) continue;
      if (data.removing) {
        mesh.position.y -= dt * 4;
        mesh.scale.multiplyScalar(Math.exp(-dt * 8));
        if (mesh.position.y < 0.2) {
          mesh.visible = false;
          mesh.userData.removing = false;
        }
        continue;
      }
      if (data.delay > this.cargoClock) continue;
      if (data.drop > 0.001) {
        data.drop = Math.max(0, data.drop - dt * 9);
        mesh.position.y = data.target.y + data.drop;
        mesh.position.x = data.target.x;
        mesh.position.z = data.target.z;
      } else {
        mesh.position.copy(data.target);
      }
      this.rollQuat.setFromAxisAngle(ROLL_AXIS, data.roll);
      mesh.quaternion.copy(this.truckQuatInv).multiply(this.cameraQuat).multiply(this.rollQuat);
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

