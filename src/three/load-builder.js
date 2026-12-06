import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPhotoTruck, LOAD_TRUCK_ASPECT } from './truck.js';
import { createPropMesh } from './junk.js';
import { BED_U, buildSlots, createBedFrame, placeInBed } from './bed-load.js';
import { clamp, damp, getQuality, makeRenderer, observeSize } from './util.js';

const TIERS = {
  single: { count: 1 },
  half: { count: 9 },
  full: { count: 18 },
};

const TRUCK_HEIGHT = 3.2;
const TRUCK_WIDTH = TRUCK_HEIGHT * LOAD_TRUCK_ASPECT;
const BED = createBedFrame(TRUCK_HEIGHT, LOAD_TRUCK_ASPECT);

/* A full load gets tarped: a photographed tarp drops onto the heap and ties the
 * load down. It hangs just above the bed rail, slightly wider than the bed, and
 * sits in front of the cargo but still behind the truck photo, so the bed wall
 * clips it the same way it clips the junk. */
const TARP_URL = new URL('../assets/tarp-cover-black.webp', import.meta.url).href;
const BED_LENGTH = (BED_U[1] - BED_U[0]) * TRUCK_WIDTH;

/* Wide enough to swallow the whole heap, and just wide enough: the tail end
 * stops on the tailgate post, so the photograph — not the background — cuts
 * the last fold. Any overhang there would float in mid-air past the back of
 * the truck. The extra width all goes to the cab end, where the cab's
 * silhouette does the cutting. */
const TARP_WIDTH = BED_LENGTH * 1.126;
const TARP_HEIGHT = BED_LENGTH * 0.345;
/* The drape is drawn 16% taller than the height it is seated at, so its hem
 * finishes below the bed rail and the truck's own bed wall trims it, even
 * where the rail climbs toward the tailgate. */
const TARP_DRAWN_HEIGHT = TARP_HEIGHT * 1.16;
const TARP_CENTER = 0.414;                // in bed units: −0.15 → 0.98
const TARP_DROP = 0.9;                    // drop height, kept below the cab roof so
                                          // the tarp is laid into the bed rather than
                                          // floating over the truck

/**
 * Interactive pricing visual: pick a load size and watch the pickup fill up.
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
    this.camLocal = new THREE.Vector3();
    this.upLocal = new THREE.Vector3(0, 1, 0);
    this.truckInv = new THREE.Matrix4();
    // Shared frame vectors, handed straight to the bed-load geometry.
    this.bedCtx = {
      cameraQuat: this.cameraQuat,
      truckQuatInv: this.truckQuatInv,
      camLocal: this.camLocal,
      upLocal: this.upLocal,
    };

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

    this.truck = createPhotoTruck({ height: TRUCK_HEIGHT, variant: 'load' });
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
    const slots = buildSlots(BED);
    const rng = (() => {
      let s = 12345;
      return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    })();

    slots.forEach((slot, i) => {
      const mesh = createPropMesh(slot.type, slot.scale);
      const width = slot.type.size * slot.scale;

      // Drawn after the truck, behind it: the photograph's depth buffer does
      // the clipping, so each item disappears into the bed at the rail line.
      mesh.renderOrder = 2;
      mesh.visible = false;
      mesh.userData.bed = slot;
      mesh.userData.baseScale = width;
      mesh.userData.drop = 1.1 + rng() * 0.7;
      mesh.userData.delay = i * 0.05;

      this.truck.add(mesh);
      this.cargo.push(mesh);
    });

    this.buildTarp();
  }

  /* The tarp that ties a full load down. One photographed tarp, dropped in
   * once the last piece has landed. */
  buildTarp() {
    this.tarpMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      alphaTest: 0.28,
      depthWrite: true,
      toneMapped: true,
      fog: false,
      side: THREE.DoubleSide,
    });

    new THREE.TextureLoader().load(TARP_URL, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      this.tarpMaterial.map = texture;
      this.tarpMaterial.needsUpdate = true;
    });

    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.tarpMaterial);
    mesh.scale.set(TARP_WIDTH, TARP_DRAWN_HEIGHT, 1);
    // Over the cargo (which sits further back) but still behind the truck.
    mesh.renderOrder = 3;
    mesh.visible = false;
    this.tarp = mesh;
    this.tarpSlot = {
      bx: TARP_CENTER,
      poke: TARP_HEIGHT,     // top of the drape sits at this height over the rail
      height: TARP_DRAWN_HEIGHT,
      // Near the photo plane, but clearly in front of the nearest item (0.14):
      // the tarp lies flat in the truck's plane while cargo stays camera-facing,
      // so a small gap is what keeps item corners from cutting through it.
      back: 0.03,
      roll: 0,
    };
    this.tarpState = 'off';
    this.tarpT = 0;
    this.tarpLift = 0;
    // Truck-local z of the drape while it is up; cargo is pushed behind it.
    this.tarpZ = null;
    this.truck.add(mesh);
  }

  /** Drop, hold and peel the tarp. Full loads only. */
  updateTarp(dt) {
    if (this.tarpState === 'off') {
      this.tarp.visible = false;
      this.tarpZ = null;
      return;
    }

    if (this.tarpState === 'waiting') {
      // Only once every piece has landed: the tarp covers a finished stack.
      const settled = (this.cargo.length - 1) * 0.05 + 0.6;
      if (this.cargoClock < settled) {
        this.tarp.visible = false;
        return;
      }
      this.tarpState = 'falling';
      this.tarpT = 0;
    }

    this.tarp.visible = true;

    if (this.tarpState === 'falling') {
      this.tarpT = Math.min(1, this.tarpT + dt / 0.5);
      const t = this.tarpT;
      const fall = 1 - t;
      this.tarpLift = TARP_DROP * fall * fall;
      // It comes down bunched and spreads out over the load as it lands, which
      // reads as a tarp being thrown on rather than a card sliding down.
      const spread = 0.8 + 0.2 * t;
      this.tarp.scale.set(TARP_WIDTH * spread, TARP_DRAWN_HEIGHT, 1);
      this.tarpMaterial.opacity = Math.min(1, t / 0.18);
      if (t >= 1) {
        this.tarpLift = 0;
        this.tarpT = 0;
        this.tarpState = 'settling';
      }
    } else if (this.tarpState === 'settling') {
      // The weight of the drape: a short squash as it beds onto the stack,
      // then it relaxes. Keeps the landing from looking pasted on.
      this.tarpT = Math.min(1, this.tarpT + dt / 0.34);
      const t = this.tarpT;
      const squash = Math.sin(t * Math.PI) * (1 - t);
      this.tarp.scale.set(TARP_WIDTH, TARP_DRAWN_HEIGHT * (1 - 0.055 * squash), 1);
      this.tarpLift = 0;
      if (t >= 1) {
        this.tarp.scale.set(TARP_WIDTH, TARP_DRAWN_HEIGHT, 1);
        this.tarpState = 'on';
      }
    } else if (this.tarpState === 'lifting') {
      this.tarpT = Math.min(1, this.tarpT + dt / 0.35);
      const t = this.tarpT;
      this.tarpLift = 1.6 * t * t;
      this.tarpMaterial.opacity = 1 - t;
      this.tarp.scale.set(TARP_WIDTH, TARP_DRAWN_HEIGHT, 1);
      if (t >= 1) {
        this.tarp.visible = false;
        this.tarpState = 'off';
        this.tarpMaterial.opacity = 1;
        this.tarpLift = 0;
      }
    } else {
      this.tarpLift = 0;
      this.tarpMaterial.opacity = 1;
    }

    placeInBed(this.tarp, this.tarpSlot, BED, this.bedCtx, this.tarpLift);
    // The tarp lies in the truck's own photo plane, not the camera's. When the
    // truck tilts, the bed's ends sit at different depths; a billboarded card
    // keeps one depth and ends up behind the load at the near end of the bed.
    this.tarp.quaternion.identity();
    // Every piece of cargo is told to stay behind this plane while the drape
    // is up, so no corner can cut through it at the extremes of the tilt.
    this.tarpZ = this.tarp.visible ? this.tarp.position.z : null;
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
      const data = mesh.userData;
      if (index >= count) {
        if (immediate) {
          mesh.visible = false;
        } else if (mesh.visible) {
          data.removeT = 0;
          data.removing = true;
        }
      } else {
        const wasVisible = mesh.visible;
        mesh.visible = true;
        data.removing = false;
        data.removeT = 0;
        mesh.scale.setScalar(data.baseScale);
        if (immediate) {
          data.drop = 0;
          data.delay = 0;
        } else if (!wasVisible) {
          // Fresh pieces get tossed in from above the rail, one after another.
          data.drop = 1.05 + (index % 6) * 0.16;
          data.delay = index * 0.05;
        }
      }
    });

    // A full load gets tarped; any other load peels the tarp off.
    this.tarp.scale.set(TARP_WIDTH, TARP_DRAWN_HEIGHT, 1);
    if (tier === 'full') {
      // Reduced motion: no drop, the tarp is simply already tied down.
      this.tarpState = this.reduced ? 'on' : 'waiting';
      this.tarpT = 0;
      this.tarpLift = 0;
      this.tarpMaterial.opacity = 1;
    } else if (this.tarpState !== 'off') {
      if (this.reduced) {
        this.tarp.visible = false;
        this.tarpState = 'off';
        this.tarpMaterial.opacity = 1;
        this.tarpLift = 0;
      } else {
        this.tarpState = 'lifting';
        this.tarpT = 0;
      }
    }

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
    this.camera.fov = portrait ? 32 : 30;

    // Fit the photograph itself: the truck is trimmed to the vehicle, so it
    // has no padding to absorb a misfit and must be framed explicitly.
    const halfFov = (this.camera.fov * Math.PI) / 360;
    const distV = TRUCK_HEIGHT / 2 / Math.tan(halfFov);
    const distH = TRUCK_WIDTH / 2 / (Math.tan(halfFov) * aspect);
    const dist = Math.max(distV, distH) * 1.06;
    this.camera.position.set(0, 1.55 + dist * 0.075, dist);
    this.camera.lookAt(0, 1.5, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.mobile ? 1.6 : 1.9));
  }

  /* Drop one item into the bed. The item's top is placed `poke` above the
   * photographed rail and the base hangs below it, behind the bed side, where
   * the truck photograph covers it. Then slide it back along the view ray: a
   * ray move is projection-invariant, so the piece stays welded to its spot on
   * the bed while `lift` (the drop-in animation) rides up the screen. */
  updateCargoTransform(mesh, lift) {
    placeInBed(mesh, mesh.userData.bed, BED, this.bedCtx, lift, this.tarpZ ?? null);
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
    // every item can be ray-cast onto the rail line of the photograph.
    this.truck.updateMatrixWorld();
    this.truckInv.copy(this.truck.matrixWorld).invert();
    this.camLocal.setFromMatrixPosition(this.camera.matrixWorld)
      .applyMatrix4(this.truckInv);
    this.upLocal.set(0, 1, 0)
      .applyQuaternion(this.cameraQuat)
      .applyQuaternion(this.truckQuatInv);

    this.cargoClock = (this.cargoClock || 0) + dt;
    this.updateTarp(dt);

    for (const mesh of this.cargo) {
      const data = mesh.userData;
      if (!mesh.visible) continue;
      if (data.removing) {
        // Unload by pulling the piece down into the bed: it sinks by its own
        // poke (so its top passes the rail) while shrinking into the bed side.
        // Shrinking matters — a tall item that only sank would drop out of the
        // silhouette and reappear under the truck.
        data.removeT = (data.removeT || 0) + dt;
        const t = Math.min(1, data.removeT / 0.42);
        const ease = t * t;
        this.updateCargoTransform(mesh, -(data.bed.poke + 0.05) * ease);
        mesh.scale.setScalar(Math.max(0.02, data.baseScale * (1 - ease)));
        if (t >= 1) {
          mesh.visible = false;
          mesh.scale.setScalar(data.baseScale);
          data.removing = false;
          data.removeT = 0;
        }
        continue;
      }
      if (data.delay > this.cargoClock) continue;
      if (data.drop > 0.001) data.drop = Math.max(0, data.drop - dt * 7);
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

