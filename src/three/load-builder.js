import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createTruck } from './truck.js';
import { JUNK_TYPES } from './junk.js';
import { clamp, damp, getQuality, makeRenderer, observeSize } from './util.js';

const TIERS = {
  single: { count: 1, scale: 0.9 },
  half: { count: 11, scale: 0.5 },
  full: { count: 24, scale: 0.5 },
};

/**
 * Interactive pricing visual: pick a load size and watch the flatbed fill up.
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
    this.rotation = -0.5;
    this.targetRotation = -0.5;
    this.dragging = false;
    this.lastX = 0;
    this.autoRotate = 0;

    this.init();
    window.__loadBuilder = this;
  }

  init() {
    const q = this.quality;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07060b, 0.035);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
    this.camera.position.set(3.9, 4.3, 8.1);
    this.camera.lookAt(-0.15, 0.95, 0);

    this.renderer = makeRenderer(this.canvas, { ...q, shadows: false, dpr: Math.min(q.dpr, 1.6), msaa: 0 });
    this.renderer.setClearColor(0x000000, 0);

    this.scene.environment = this.buildEnvironment();

    this.buildLights();
    this.buildGround();

    this.truck = createTruck({ shadows: false });
    this.truck.rotation.y = this.rotation;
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
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(9, 64),
      new THREE.MeshStandardMaterial({
        color: 0x08070d, roughness: 0.72, metalness: 0.06, envMapIntensity: 0.15,
      }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.01;
    this.scene.add(disc);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.4)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    const texture = new THREE.CanvasTexture(canvas);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(8.4, 3.6),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.9 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.005;
    this.scene.add(shadow);
  }

  buildCargo() {
    this.cargo = [];
    const rng = (() => {
      let s = 12345;
      return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return s / 4294967296;
      };
    })();

    const usable = JUNK_TYPES.filter((t) => ['bag', 'box', 'cardboard', 'tire', 'can', 'plank', 'tarp'].includes(t.name));

    // Pack slots front-to-back so "half load" actually looks half full:
    // layer 0 fills the bed against the headboard first, then back and up.
    const slots = [];
    for (let layer = 0; layer < 3; layer += 1) {
      for (let col = 0; col < 3; col += 1) {
        for (let row = 0; row < 3; row += 1) {
          slots.push({
            // Loaded from the tailgate forward, like a real crew would.
            x: -1.86 + col * 1.02 + (rng() - 0.5) * 0.1,
            y: 1.18 + layer * 0.32 + (rng() - 0.5) * 0.05,
            z: -0.6 + row * 0.6 + (rng() - 0.5) * 0.1,
          });
        }
      }
    }

    for (let i = 0; i < 26; i += 1) {
      const type = usable[Math.floor(rng() * usable.length)];
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: type.roughness,
        metalness: type.metalness,
        envMapIntensity: 0.5,
      });
      const color = new THREE.Color(type.colors[Math.floor(rng() * type.colors.length)]);
      material.color.copy(color);

      const mesh = new THREE.Mesh(type.geometry, material);
      const slot = slots[i % slots.length];
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      const s = 0.58 + rng() * 0.24;
      mesh.scale.setScalar(s);
      mesh.visible = false;
      mesh.userData.target = mesh.position.clone();
      mesh.userData.spin = new THREE.Vector3((rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4);
      mesh.userData.drop = 1.2 + rng() * 1.4;
      mesh.userData.delay = i * 0.035;
      this.truck.add(mesh);
      this.cargo.push(mesh);
    }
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
      this.targetRotation += dx * 0.006;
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
    this.camera.fov = portrait ? 34 : 29;
    // Narrow stages need the camera further back so the truck never clips.
    const fit = Math.max(1, 1.34 / Math.min(aspect, 1.34));
    const dist = 10.2 * fit;
    this.camera.position.set(dist * 0.34, dist * 0.39, dist * 0.86);
    this.camera.lookAt(0.45, 1.0, 0);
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
      if (this.autoRotate > 1.2) this.targetRotation += dt * 0.12;
    }
    this.rotation = damp(this.rotation, this.targetRotation, 4, dt);
    this.truck.rotation.y = this.rotation;

    // Cargo drop-in animation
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
        mesh.rotation.x += data.spin.x * dt;
        mesh.rotation.y += data.spin.y * dt;
        mesh.rotation.z += data.spin.z * dt;
      }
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
