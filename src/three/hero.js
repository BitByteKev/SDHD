import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { JunkField } from './junk.js';
import { BedLoad } from './bed-load.js';
import { createPhotoTruck } from './truck.js';
import {
  clamp, damp, gradientTexture, isCoarsePointer, makeRenderer, observeSize, ringTexture,
} from './util.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uGrain: { value: 0.055 },
    uVignette: { value: 0.95 },
    uAberration: { value: 0.0 },
    uSaturation: { value: 1.02 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uAberration;
    uniform float uSaturation;
    uniform vec2 uRes;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c) * 2.0;
      vec2 off = c * (0.0012 + uAberration) * r2;

      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;

      float vig = smoothstep(1.45, 0.18, r2);
      col *= mix(1.0, vig, uVignette);

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      float grain = hash(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5;
      col += grain * uGrain;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/* ------------------------------------------------------------------------- */

class Sparks {
  constructor(scene, max = 700) {
    this.max = max;
    this.cursor = 0;
    this.particles = Array.from({ length: max }, () => ({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      color: new THREE.Color(),
      life: 0,
      maxLife: 1,
      alive: false,
    }));

    const geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.085,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  burst(position, color = 0xb6ff4d, count = 10) {
    for (let i = 0; i < count; i += 1) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.max;
      p.alive = true;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.7;
      p.pos.copy(position);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 0.9 + Math.random() * 3.4;
      p.vel.set(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed * 0.9 + 0.8,
        Math.sin(phi) * Math.sin(theta) * speed,
      );
      p.color.set(color);
      p.color.offsetHSL((Math.random() - 0.5) * 0.08, 0, (Math.random() - 0.5) * 0.2);
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i += 1) {
      const p = this.particles[i];
      const i3 = i * 3;
      if (!p.alive) {
        this.colors[i3] = this.colors[i3 + 1] = this.colors[i3 + 2] = 0;
        this.positions[i3 + 1] = -999;
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.alive = false;
        this.colors[i3] = this.colors[i3 + 1] = this.colors[i3 + 2] = 0;
        this.positions[i3 + 1] = -999;
        continue;
      }
      p.vel.y -= 5.2 * dt;
      p.vel.multiplyScalar(Math.exp(-1.8 * dt));
      p.pos.addScaledVector(p.vel, dt);
      const fade = 1 - p.life / p.maxLife;
      this.positions[i3] = p.pos.x;
      this.positions[i3 + 1] = p.pos.y;
      this.positions[i3 + 2] = p.pos.z;
      this.colors[i3] = p.color.r * fade;
      this.colors[i3 + 1] = p.color.g * fade;
      this.colors[i3 + 2] = p.color.b * fade;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------------- */

export class HeroExperience {
  constructor(root, { quality, reducedMotion = false, onProgress, onCleared } = {}) {
    this.root = root;
    this.canvas = root.querySelector('.hero-canvas');
    this.hud = {
      value: root.querySelector('[data-hud-value]'),
      bar: root.querySelector('[data-hud-bar]'),
      label: root.querySelector('[data-hud-label]'),
      hint: root.querySelector('[data-hud-hint]'),
      button: root.querySelector('[data-hud-button]'),
      progress: root.querySelector('[data-hud-progress]'),
    };
    this.quality = quality;
    this.reducedMotion = reducedMotion;
    this.onProgress = onProgress || (() => {});
    this.onCleared = onCleared || (() => {});

    this.center = new THREE.Vector3(0, 0, 0);
    this.pointerWorld = new THREE.Vector3();
    this.pointerTarget = new THREE.Vector3();
    this.ndc = new THREE.Vector2(0, 0);
    this.plane = new THREE.Plane();
    this.raycaster = new THREE.Raycaster();

    this.pointerActive = false;
    this.pointerDown = false;
    this.pointerInside = false;
    this.lastPointerMove = -10;
    this.pointerSpeed = 0;
    this.pointerEnergy = 0;
    this.idleTime = 0;
    this.demo = null;
    this.demoLocked = false;
    this.finishing = false;
    this.finished = false;
    this.pendingCaptures = [];
    this.finishClock = 0;
    this.clearedClock = 0;
    this.scrollProgress = 0;
    this.lastPercent = -1;
    this.running = true;
    this.visible = true;
    this.lastFrame = performance.now();
    this.resizeHandlers = [];

    this.init();
  }

  init() {
    const { quality } = this;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x06050b, 0.05);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
    this.camera.position.set(0, 1.1, 10.2);

    this.renderer = makeRenderer(this.canvas, quality);
    this.scene.environment = this.buildEnvironment();

    this.buildBackground();
    this.buildLights();
    this.buildFloor();
    this.buildDust();

    this.junk = new JunkField({
      countScale: quality.countScale,
      shadows: quality.shadows,
      focus: new THREE.Vector3(0, 0, 0),
    });
    this.scene.add(this.junk.group);

    this.sparks = new Sparks(this.scene, quality.mobile ? 420 : 780);
    this.buildPointer();
    this.buildTruck();

    this.buildComposer();

    this.root.classList.add('hero--3d');
    this.bindEvents();
    this.resize();
    this.updateHud(true);

    this.clock = new THREE.Clock();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);

    // Expose a tiny debug handle so visual regression checks can drive it.
    window.__heroExperience = this;
  }

  buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    room.dispose?.();
    pmrem.dispose();
    return env;
  }

  buildBackground() {
    const geometry = new THREE.SphereGeometry(60, 32, 24);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uA: { value: new THREE.Color(0x0a0714) },
        uB: { value: new THREE.Color(0x030309) },
        uPurple: { value: new THREE.Color(0x6428e8) },
        uLime: { value: new THREE.Color(0x64d92b) },
        uGlow: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uA;
        uniform vec3 uB;
        uniform vec3 uPurple;
        uniform vec3 uLime;
        uniform float uGlow;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uB, uA, pow(h, 1.35));
          float p = pow(max(0.0, dot(vDir, normalize(vec3(-0.65, 0.5, 0.45)))), 5.0);
          float l = pow(max(0.0, dot(vDir, normalize(vec3(0.75, -0.25, 0.5)))), 7.0);
          col += uPurple * p * 0.3 * uGlow;
          col += uLime * l * 0.05 * uGlow;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.background = new THREE.Mesh(geometry, material);
    this.background.frustumCulled = false;
    this.scene.add(this.background);
  }

  buildLights() {
    const key = new THREE.DirectionalLight(0xfff4dd, 3.1);
    key.position.set(6.5, 9.5, 4.5);
    if (this.quality.shadows) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.left = -8;
      key.shadow.camera.right = 8;
      key.shadow.camera.top = 8;
      key.shadow.camera.bottom = -8;
      key.shadow.camera.near = 1;
      key.shadow.camera.far = 24;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.03;
      key.shadow.radius = 4;
      key.shadow.blurSamples = 8;
    }
    this.scene.add(key);
    this.keyLight = key;

    const fill = new THREE.PointLight(0x8c3bff, 26, 22, 2);
    fill.position.set(-6, 1.4, 3);
    this.scene.add(fill);
    this.fillLight = fill;

    // Two hard rim lights carve purple and lime edges out of the dark.
    const rimPurple = new THREE.DirectionalLight(0x8b4dff, 2.6);
    rimPurple.position.set(-4, 3.5, -6);
    this.scene.add(rimPurple);

    const rimLime = new THREE.DirectionalLight(0xa8ff5a, 2.1);
    rimLime.position.set(5.5, 2.5, -4.5);
    this.scene.add(rimLime);

    const hemi = new THREE.HemisphereLight(0x7f66ff, 0x08080f, 0.07);
    this.scene.add(hemi);

    const bounce = new THREE.DirectionalLight(0xffa45c, 0.3);
    bounce.position.set(-5, -1.5, 5);
    this.scene.add(bounce);

    // Warm hotspot raking across the face of the pile so the silhouette has
    // depth instead of reading as one flat mass.
    const hotspot = new THREE.PointLight(0xffe6bd, 11, 9, 2);
    hotspot.position.set(this.center.x - 1.4, 2.6, 3.6);
    this.scene.add(hotspot);
    this.hotspot = hotspot;
  }

  buildFloor() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({
        color: 0x0d0c15,
        roughness: 0.95,
        metalness: 0.02,
        envMapIntensity: 0.12,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.55;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floor = floor;

    const glowMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0x86e64a) },
        uIntensity: { value: 0.5 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, d);
          a = pow(a, 2.4);
          gl_FragColor = vec4(uColor * a * uIntensity, a * uIntensity);
        }
      `,
    });

    const pool = new THREE.Mesh(new THREE.CircleGeometry(7, 64), glowMaterial);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -2.54;
    this.scene.add(pool);
    this.floorGlow = pool;

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: gradientTexture([
        [0, 'rgba(255,255,255,0.55)'],
        [0.28, 'rgba(170,90,255,0.34)'],
        [0.62, 'rgba(70,20,140,0.12)'],
        [1, 'rgba(0,0,0,0)'],
      ]),
      color: 0x9d5bff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    halo.scale.set(13, 10, 1);
    halo.position.set(2.2, 0.5, -6.5);
    this.scene.add(halo);
    this.halo = halo;
  }

  buildDust() {
    const count = this.quality.mobile ? 500 : 1200;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [new THREE.Color(0xb6ff4d), new THREE.Color(0xa06bff), new THREE.Color(0xfff1d6)];
    for (let i = 0; i < count; i += 1) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * 22;
      positions[i3 + 1] = -2.2 + Math.random() * 8;
      positions[i3 + 2] = (Math.random() - 0.5) * 16 - 2;
      const color = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.25 + Math.random() * 0.6;
      colors[i3] = color.r * brightness;
      colors[i3 + 1] = color.g * brightness;
      colors[i3 + 2] = color.b * brightness;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.038,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.dust = new THREE.Points(geometry, material);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  buildPointer() {
    this.glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: gradientTexture([
        [0, 'rgba(214,255,164,0.95)'],
        [0.25, 'rgba(158,255,79,0.5)'],
        [1, 'rgba(120,255,60,0)'],
      ]),
      color: 0xe4ffc2,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.glowSprite.scale.setScalar(2.6);
    this.scene.add(this.glowSprite);

    this.ringSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: ringTexture(),
      color: 0xd8ffa6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this.ringSprite.scale.setScalar(1.2);
    this.scene.add(this.ringSprite);

    this.pointerLight = new THREE.PointLight(0xd8ffb0, 0, 7, 2);
    this.scene.add(this.pointerLight);

    this.shockwave = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 96),
      new THREE.MeshBasicMaterial({
        color: 0xc4ff7a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.shockwave.visible = false;
    this.scene.add(this.shockwave);
  }

  buildTruck() {
    this.truck = createPhotoTruck({ height: 3.6 });
    this.truck.visible = false;
    this.truck.rotation.y = 0;
    this.scene.add(this.truck);

    // The junk that was swept off the yard ends up in the bed of the truck
    // that hauls it away, poured in once the truck has parked.
    this.cargo = new BedLoad(this.truck, { count: 18 });
    this.cargoStarted = false;

    this.truckStart = new THREE.Vector3();
    this.truckTarget = new THREE.Vector3();
    this.truckProgress = 0;

    this.truckKey = new THREE.PointLight(0xdfe9ff, 0, 9, 2);
    this.truckKey.position.set(-0.6, 3.4, 2.8);
    this.truck.add(this.truckKey);

    // Soft contact shadow that travels with the truck.
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256; shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(128, 64, 8, 128, 64, 120);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    this.truckShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 2.8),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85 }),
    );
    this.truckShadow.rotation.x = -Math.PI / 2;
    this.truckShadow.position.set(0, -2.545, 0);
    this.truckShadow.visible = false;
    this.scene.add(this.truckShadow);

    this.truckRimA = new THREE.PointLight(0xb6ff4d, 0, 8, 2);
    this.truckRimA.position.set(-2.9, 1.9, 2.0);
    this.truck.add(this.truckRimA);

    this.truckRimB = new THREE.PointLight(0x8b4dff, 0, 8, 2);
    this.truckRimB.position.set(2.9, 1.8, -1.8);
    this.truck.add(this.truckRimB);

    // Warm pool of light on the tarmac ahead of the headlights. Cheap, but it
    // is what makes the parked truck feel like it actually lit the yard.
    this.headlightPool = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 5),
      new THREE.MeshBasicMaterial({
        map: gradientTexture([
          [0, 'rgba(255,244,214,0.85)'],
          [0.35, 'rgba(255,226,160,0.32)'],
          [1, 'rgba(255,210,120,0)'],
        ]),
        color: 0xfff0c8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.headlightPool.rotation.x = -Math.PI / 2;
    this.headlightPool.position.set(-5.6, 0.02, 0);
    this.truck.add(this.headlightPool);

    // Headlights that switch on once the truck is parked.
    this.truckBeams = [];
    for (const side of [-0.66, 0.66]) {
      const beam = new THREE.SpotLight(0xfff2cc, 0, 11, 0.4, 0.9, 1.8);
      beam.position.set(-3.1, 1.15, side);
      const target = new THREE.Object3D();
      target.position.set(-11, -1.6, side * 2.6);
      this.truck.add(target);
      beam.target = target;
      this.truck.add(beam);
      this.truckBeams.push(beam);
    }
  }

  buildComposer() {
    try {
      const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: this.quality.msaa,
      });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      if (!this.quality.mobile) {
        this.dof = new BokehPass(this.scene, this.camera, {
          focus: 10.1,
          aperture: 0.0019,
          maxblur: 0.0036,
        });
        this.composer.addPass(this.dof);
      }
      this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.6, 2.0);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      this.composer.addPass(this.grade);
    } catch (err) {
      console.warn('[hero] post-processing unavailable, rendering directly', err);
      this.composer = null;
    }
  }

  bindEvents() {
    const hero = this.root;

    this.onPointerMove = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const prevX = this.ndc.x;
      const prevY = this.ndc.y;
      this.ndc.set(x * 2 - 1, -(y * 2 - 1));
      this.pointerInside = x >= -0.02 && x <= 1.02 && y >= -0.02 && y <= 1.02;
      const speed = Math.hypot(this.ndc.x - prevX, this.ndc.y - prevY);
      this.pointerSpeed = Math.min(0.14, speed);
      this.lastPointerMove = this.elapsed || 0;
      this.pointerActive = this.pointerInside;
      this.idleTime = 0;
      this.cancelDemo();
    };

    this.onPointerDown = (event) => {
      if (event.target.closest && event.target.closest('a, button, input, textarea, select, label')) return;
      this.pointerDown = true;
      this.pointerActive = true;
      this.idleTime = 0;
      this.cancelDemo();
    };

    this.onPointerUp = () => {
      this.pointerDown = false;
    };

    this.onPointerLeave = () => {
      this.pointerInside = false;
      this.pointerActive = false;
    };

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('pointerup', this.onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this.onPointerUp, { passive: true });
    hero.addEventListener('pointerleave', this.onPointerLeave, { passive: true });

    this.onScroll = () => {
      const rect = hero.getBoundingClientRect();
      const total = Math.max(1, rect.height);
      this.scrollProgress = clamp(-rect.top / total, 0, 1);
      if (this.scrollProgress > 0.52 && !this.finished) this.beginFinish();
    };
    window.addEventListener('scroll', this.onScroll, { passive: true });

    this.onVisibility = () => {
      this.running = !document.hidden;
    };
    document.addEventListener('visibilitychange', this.onVisibility);

    const io = new IntersectionObserver((entries) => {
      this.visible = entries[0].isIntersecting;
    }, { threshold: 0 });
    io.observe(hero);
    this.intersection = io;

    if (this.hud.button) {
      this.hud.button.addEventListener('click', () => {
        if (this.finished) this.reset();
        else this.beginFinish(true);
      });
    }

    this.resizeHandlers.push(observeSize(hero, () => this.resize()));
  }

  resize() {
    // The canvas is the real viewport now: the whole hero on desktop, a card of
    // its own on a phone, so measure it instead of the section.
    const width = this.canvas.clientWidth || this.root.clientWidth;
    const height = this.canvas.clientHeight || this.root.clientHeight;
    if (!width || !height) return;

    const aspect = width / height;
    // Same breakpoint as the stylesheet: below it the stage becomes a card and
    // the scene is framed as a small diorama rather than a full-bleed backdrop.
    const stacked = window.matchMedia('(max-width: 820px)').matches;
    const mobile = stacked || aspect < 0.85 || this.quality.mobile;

    this.camera.aspect = aspect;
    this.camera.fov = mobile ? 58 : 42;
    // The card frames the pile as a diorama, so the camera sits much closer
    // than it does when the whole hero is the viewport.
    this.camera.position.z = stacked ? 6.2 : mobile ? 13.4 : 10.2;
    this.camera.updateProjectionMatrix();

    const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.z;
    const halfWidth = halfHeight * aspect;
    this.center.set(stacked ? 0 : mobile ? 0 : halfWidth * 0.34, stacked ? -0.35 : mobile ? 0.35 : -0.15, 0);
    if (this.hotspot) this.hotspot.position.x = this.center.x - 1.5;
    const pileScale = mobile ? 1 : clamp(aspect / 1.68, 0.86, 1.16);
    this.junk.group.scale.setScalar(pileScale);
    // On desktop the heap sits on the yard; on a phone it used to be dropped
    // below the floor so it would hide behind the copy. In the card it stands
    // on the same ground as the truck again.
    this.junk.group.position.set(this.center.x, stacked ? -0.25 : mobile ? -2.1 : 0.34, 0);

    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setSize(width, height);
      this.grade.uniforms.uRes.value.set(width, height);
    }

    this.mobile = mobile;
    this.stacked = stacked;

    if (this.truck) {
      // The real truck is photographed in a long 3.2:1 profile — much wider
      // than the old 2:1 shot — so its size has to be measured against the
      // room actually left beside the copy, not guessed with a fixed scale.
      const truckHeight = 3.6;
      const unitWidth = truckHeight * (this.truck.userData.aspect || 3.184);
      const pxPerWorld = width / (2 * halfWidth);
      const planeScale = this.camera.position.z / Math.max(1, this.camera.position.z - 0.62);
      const px = pxPerWorld * planeScale;
      const gap = 26;
      const lookX = this.center.x * 0.25
        * ((this.camera.position.z - 0.6) / this.camera.position.z);

      let scale;
      let targetX;
      if (stacked) {
        // Inside the card the truck is the subject: it parks across the front
        // of the pile, sized to the card width.
        scale = clamp((width * 0.86) / (px * unitWidth), 0.34, 0.92);
        targetX = lookX;
      } else if (mobile) {
        // No room beside the copy on a phone: the truck parks centred behind
        // the trust row and reads as scene, not as a floating sticker.
        scale = clamp((width * 0.92) / (px * unitWidth), 0.3, 0.44);
        targetX = lookX;
      } else {
        const copy = this.root.querySelector('.hero-copy');
        const copyRight = copy
          ? copy.getBoundingClientRect().right - this.root.getBoundingClientRect().left
          : 0;
        const room = Math.max(width * 0.3, width - copyRight - gap * 2);
        scale = clamp(room / (px * unitWidth), 0.3, 0.56);
        // Right-align the truck in the space beside the copy.
        targetX = lookX
          + (width - gap - (unitWidth * scale * px) / 2 - width / 2) / px;
      }

      this.truck.scale.setScalar(scale);
      const truckY = -2.55;
      this.truckTarget.set(targetX, truckY, 0.6);
      this.truckStart.set(targetX + (mobile ? 7 : 8), truckY, 1.2);
      // Keep the contact shadow the width of the truck at any scale.
      const shadowScale = (unitWidth * scale) / 7.2;
      this.truckShadow.scale.set(shadowScale, shadowScale, 1);
      if (!this.finished && !this.finishing) {
        this.truck.position.copy(this.truckStart);
      }
    }
  }

  updatePointerWorld() {
    const cam = this.camera;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    this.plane.setFromNormalAndCoplanarPoint(dir, this.center);
    this.raycaster.setFromCamera(this.ndc, cam);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.pointerTarget);
    if (hit) this.pointerWorld.copy(hit);
    else this.pointerWorld.copy(this.center);
  }

  updateHud(force = false) {
    const ratio = clamp(this.junk.ratio, 0, 1);
    const percent = Math.round(ratio * 100);
    if (!force && percent === this.lastPercent) return;
    this.lastPercent = percent;

    if (this.hud.value) this.hud.value.textContent = `${percent}%`;
    if (this.hud.bar) this.hud.bar.style.transform = `scaleX(${ratio})`;
    if (this.hud.progress) this.hud.progress.setAttribute('aria-valuenow', String(percent));

    if (this.hud.label) {
      this.hud.label.textContent = this.finished ? 'SPACE RESTORED' : 'MESS LEVEL';
    }
    if (this.hud.hint && !this.finished) {
      this.hud.hint.textContent = ratio > 0.02
        ? 'Nice. Keep sweeping.'
        : (isCoarsePointer() ? 'Drag across the pile' : 'Move your cursor through the pile');
    }
    this.onProgress(ratio);
  }

  updatePointerVisual(dt, elapsed) {
    const active = (this.pointerActive || this.pointerDown || this.demo) && !this.finished;
    const targetOpacity = active ? 0.32 : 0;
    const material = this.glowSprite.material;
    material.opacity = damp(material.opacity, targetOpacity, 8, dt);
    this.ringSprite.material.opacity = damp(this.ringSprite.material.opacity, active ? 0.28 : 0, 8, dt);

    this.glowSprite.position.copy(this.pointerWorld);
    this.ringSprite.position.copy(this.pointerWorld);
    const pulse = 0.9 + Math.sin(elapsed * 4.4) * 0.08;
    const size = (1.1 + this.pointerSpeed * 5) * pulse;
    this.glowSprite.scale.setScalar(size);
    this.ringSprite.scale.setScalar((0.62 + Math.sin(elapsed * 3.1) * 0.05) * (1 + this.pointerSpeed * 2));
    this.ringSprite.material.rotation += dt * 0.35;

    this.pointerLight.position.copy(this.pointerWorld);
    this.pointerLight.position.z += 0.6;
    this.pointerLight.intensity = damp(this.pointerLight.intensity, active ? 12 : 0, 9, dt);
    this.pointerEnergy = Math.max(0, this.pointerEnergy - dt * 2.4);
  }

  startDemo() {
    if (this.demo || this.finished) return;
    // A short teaser pass: enough motion to teach the interaction, not so much
    // that a visitor loses the chance to try it themselves.
    this.demo = { time: 0, duration: 2.6, startAngle: Math.random() * Math.PI * 2 };
  }

  cancelDemo() {
    if (this.demo) this.demo = null;
  }

  runDemo(dt) {
    const demo = this.demo;
    demo.time += dt;
    const t = clamp(demo.time / demo.duration, 0, 1);
    const angle = demo.startAngle + t * Math.PI * 2.1;
    const radius = 0.55 + Math.sin(t * Math.PI) * 0.85;
    this.pointerWorld.set(
      this.center.x + Math.cos(angle) * radius * 1.15,
      this.center.y + Math.sin(angle * 1.5) * radius * 0.55,
      this.center.z + Math.sin(angle) * radius * 0.6,
    );
    this.ndc.set(
      Math.cos(angle) * 0.55,
      Math.sin(angle * 1.5) * 0.45,
    );
    this.pointerActive = true;

    this.sweep(this.pointerWorld, this.mobile ? 0.78 : 0.86, dt);

    if (t >= 1) {
      this.demo = null;
      this.pointerActive = false;
      this.idleTime = 0;
    }
  }

  sweep(point, radius, dt) {
    const captured = this.junk.attract(point, radius, dt, (item) => {
      this.sparks.burst(item.pos, 0xb6ff4d, this.quality.mobile ? 6 : 9);
      this.pointerEnergy = Math.min(1.5, this.pointerEnergy + 0.4);
    });

    if (captured) {
      this.updateHud();
      this.audioTick(captured);
      if (this.junk.ratio > 0.6 && !this.finishing && !this.demo) this.beginFinish();
    }
    return captured;
  }

  audioTick() {
    // Reserved for optional sound design. Kept intentionally silent.
  }

  beginFinish(manual = false) {
    if (this.finishing || this.finished) return;
    this.finishing = true;
    this.demo = null;

    const items = this.junk.items.filter((item) => item.state === 'idle');
    let delay = 0;
    this.pendingCaptures = items.map((item) => {
      const entry = { item, delay };
      delay += (manual ? 14 : 11) + Math.random() * 26;
      return entry;
    });

    this.finishClock = 0;
    this.updateHud();
  }

  triggerCleared() {
    if (this.finished) return;
    this.finished = true;
    this.finishing = false;
    this.pendingCaptures = [];
    this.clearedClock = 0;

    this.root.classList.add('is-cleared');
    this.truckProgress = 0;
    this.truck.visible = true;
    this.truckShadow.visible = true;
    this.truck.position.copy(this.truckStart);
    this.truck.rotation.y = 0;
    this.cargo.reset();
    this.shockwave.visible = true;
    this.shockwave.position.copy(this.center);
    this.shockwave.scale.setScalar(0.4);
    this.shockwave.material.opacity = 0.9;

    if (this.bloom) this.bloom.strength = 0.3;

    if (this.hud.label) this.hud.label.textContent = 'SPACE RESTORED';
    if (this.hud.hint) this.hud.hint.textContent = 'That feeling? We do it for real.';
    if (this.hud.button) this.hud.button.textContent = 'Load it up again';

    if (this.quality.mobile) {
      for (let i = 0; i < 3; i += 1) this.sparks.burst(this.center, 0xd6ff9e, 14);
    }

    this.onCleared();
    this.updateHud(true);
  }

  reset() {
    this.finished = false;
    this.finishing = false;
    this.pendingCaptures = [];
    this.cargoStarted = false;
    this.junk.reset();
    this.root.classList.remove('is-cleared');
    this.shockwave.visible = false;
    if (this.truck) {
      this.truck.visible = false;
      this.truckShadow.visible = false;
      this.cargo.reset();
      this.truck.position.copy(this.truckStart);
      this.truckBeams.forEach((beam) => { beam.intensity = 0; });
      if (this.headlightPool) this.headlightPool.material.opacity = 0;
      this.truckKey.intensity = 0;
    }
    this.clearedClock = 0;
    this.finishClock = 0;
    this.lastPercent = -1;
    this.idleTime = 0;
    this.demoLocked = false;
    if (this.bloom) this.bloom.strength = 0.26;
    if (this.hud.button) this.hud.button.textContent = 'Clear it all';
    if (this.hud.hint) this.hud.hint.textContent = 'Move your cursor through the pile';
    this.updateHud(true);
  }

  updateFinish(dt) {
    if (!this.pendingCaptures.length) {
      this.finishing = false;
      if (!this.finished) this.triggerCleared();
      return;
    }
    this.finishClock += dt * 1000;
    while (this.pendingCaptures.length && this.pendingCaptures[0].delay <= this.finishClock) {
      const { item } = this.pendingCaptures.shift();
      this.junk.beginCapture(item, this.center);
      this.sparks.burst(item.pos, 0xc4ff7a, 5);
    }
    this.updateHud();
  }

  updateChoreography(dt, elapsed) {
    const scroll = this.scrollProgress;
    const parallaxX = this.ndc.x * (this.mobile ? 0.12 : 0.3);
    const parallaxY = this.ndc.y * (this.mobile ? 0.08 : 0.16);

    // The card is a close-up diorama, so the camera keeps a much shorter leash
    // to it than the full-bleed desktop and phone backdrops do.
    const restZ = this.stacked ? 6.2 : this.mobile ? 13.4 : 10.2;
    const targetX = parallaxX;
    const targetY = (this.stacked ? 0.85 : 1.05) + parallaxY
      + scroll * (this.stacked ? 0.12 : 0.35) + (this.finished ? 0.15 : 0);
    const settle = this.finished ? 1 : 0;
    const targetZ = restZ + scroll * (this.stacked ? 0.3 : 1.6) - (this.stacked ? 0.9 : 0.4) * settle;

    this.camera.position.x = damp(this.camera.position.x, targetX, 3, dt);
    this.camera.position.y = damp(this.camera.position.y, targetY, 3, dt);
    this.camera.position.z = damp(this.camera.position.z, targetZ, 2.4, dt);
    // On the card, tilt down as the truck arrives so it settles in the middle
    // of the frame instead of leaving the top half empty.
    const tilt = this.stacked ? 0.55 * settle : 0;
    this.camera.lookAt(this.center.x * 0.25, this.center.y - 0.1 - tilt, 0);

    this.background.position.copy(this.camera.position);
    this.background.rotation.y += dt * 0.005;

    this.dust.rotation.y += dt * 0.012;
    this.dust.position.y = Math.sin(elapsed * 0.2) * 0.12;

    if (this.dust.material) {
      this.dust.material.opacity = this.finished ? 0.95 : 0.7;
    }

    const glow = this.floorGlow.material.uniforms.uIntensity;
    glow.value = damp(glow.value, this.finished ? 0.3 : 0.16, 2, dt);

    if (this.finished) {
      this.clearedClock += dt;
      const ringT = Math.min(1, this.clearedClock / 1.4);
      this.shockwave.scale.setScalar(0.4 + ringT * 16);
      this.shockwave.material.opacity = (1 - ringT) * 0.75;
      if (ringT >= 1) this.shockwave.visible = false;

      const bloom = this.bloom;
      if (bloom) bloom.strength = damp(bloom.strength, 0.26, 1.5, dt);

      this.updateTruck(dt, elapsed);
    }
  }

  updateTruck(dt, elapsed) {
    if (!this.truck || !this.finished) return;

    this.truckProgress = Math.min(1, this.truckProgress + dt / 2.1);
    const t = this.truckProgress;
    const ease = 1 - Math.pow(1 - t, 3);
    this.truck.position.x = this.truckStart.x + (this.truckTarget.x - this.truckStart.x) * ease;
    this.truck.position.z = this.truckStart.z + (this.truckTarget.z - this.truckStart.z) * ease;
    this.truck.position.y = this.truckTarget.y + Math.sin(t * Math.PI) * 0.04;

    const headlights = this.truck.userData.headlights;
    headlights.emissiveIntensity = 1.4 + Math.max(0, t - 0.7) * 2.2;
    this.truckBeams.forEach((beam) => {
      beam.intensity = Math.max(0, (t - 0.72) / 0.28) * 2.5;
    });
    if (this.headlightPool) {
      this.headlightPool.material.opacity = Math.max(0, (t - 0.68) / 0.32) * 0.5;
    }
    this.truckKey.intensity = t * 1.6;
    this.truckRimA.intensity = t * 2.4 * (0.8 + Math.sin(elapsed * 2.2) * 0.08);
    this.truckRimB.intensity = t * 1.7;
    this.truckShadow.position.x = this.truck.position.x + 0.1 * this.truck.scale.x;
    this.truckShadow.position.z = this.truck.position.z;
    this.truckShadow.material.opacity = 0.15 + t * 0.5;

    // Once the truck is parked, the load drops into the bed piece by piece.
    if (t > 0.85) {
      if (this.cargo.done && !this.cargoStarted) {
        this.cargo.start();
        this.cargoStarted = true;
      }
      this.cargo.pour(dt);
    }
    this.cargo.update(this.camera);

    if (t < 0.85 && Math.random() < dt * 24) {
      this.sparks.burst(
        new THREE.Vector3(this.truck.position.x - 1.6, -2.4, this.truck.position.z + (Math.random() - 0.5)),
        0x9a9a86,
        3,
      );
    }
  }

  loop() {
    requestAnimationFrame(this.loop);
    if (!this.running) return;

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;
    this.elapsed = elapsed;

    if (this.visible) {
      this.updatePointerWorld();
      this.updatePointerVisual(dt, elapsed);

      this.idleTime += dt;
      const canDemo = !this.demoLocked && !this.finished && !this.finishing
        && this.visible && this.idleTime > (this.mobile ? 7.5 : 6.2);
      if (canDemo) {
        this.demoLocked = true;
        this.startDemo();
      }

      if (this.demo) this.runDemo(dt);
      else if ((this.pointerActive || this.pointerDown) && !this.finished && !this.finishing) {
        const radius = (this.mobile ? 1.1 : 1.2) + Math.min(0.9, this.pointerSpeed * 7);
        this.sweep(this.pointerWorld, radius, dt);
      }

      if (this.finishing) this.updateFinish(dt);

      this.junk.update(dt, elapsed, this.camera);
      this.sparks.update(dt);
      this.updateChoreography(dt, elapsed);

      if (this.composer) {
        this.grade.uniforms.uTime.value = elapsed;
        this.grade.uniforms.uAberration.value = damp(
          this.grade.uniforms.uAberration.value,
          this.finished ? 0.006 : 0.0006,
          2,
          dt,
        );
        this.composer.render(dt);
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }

  dispose() {
    cancelAnimationFrame(this.loop);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('scroll', this.onScroll);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.intersection?.disconnect();
    this.resizeHandlers.forEach((fn) => fn());
    this.renderer.dispose();
  }
}
