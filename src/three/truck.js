import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/* ---------------------------------------------------------------------------
 * A low-poly but recognisable version of the SD Hauling & Demo flatbed Ford:
 * white body, purple + lime livery, black flatbed, chrome bumper.
 * ------------------------------------------------------------------------- */

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const radius = Math.min(0.06, Math.min(w, h, d) * 0.22);
  const geo = radius > 0.004
    ? new RoundedBoxGeometry(w, h, d, 2, radius)
    : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function liveryTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#fbfcfd';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Bold purple block + lime stripe reads as the brand even at a distance.
  ctx.fillStyle = '#6200E0';
  ctx.beginPath();
  ctx.moveTo(0, 160);
  ctx.lineTo(0, 74);
  ctx.bezierCurveTo(260, 44, 560, 32, 1024, 58);
  ctx.lineTo(1024, 160);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#75FF33';
  ctx.beginPath();
  ctx.moveTo(0, 160);
  ctx.lineTo(0, 132);
  ctx.bezierCurveTo(300, 100, 600, 92, 1024, 124);
  ctx.lineTo(1024, 160);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.transform(1, 0, -0.12, 1, 26, 0);
  ctx.fillStyle = '#6200E0';
  ctx.font = 'italic 900 62px Rubik, Arial, sans-serif';
  ctx.fillText('SD HAULING', 12, 58);
  ctx.fillStyle = '#141414';
  ctx.font = 'italic 900 40px Rubik, Arial, sans-serif';
  ctx.fillText('& DEMO', 70, 104);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 40px Arial, sans-serif';
  ctx.fillText('619 841 4193', 616, 150);

  ctx.fillStyle = '#75FF33';
  ctx.beginPath();
  ctx.roundRect(846, 12, 152, 50, 8);
  ctx.fill();
  ctx.fillStyle = '#141414';
  ctx.font = 'italic 900 36px Arial, sans-serif';
  ctx.fillText('SDHD', 884, 50);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function createTruck({ shadows = true, livery = true } = {}) {
  const group = new THREE.Group();
  group.name = 'sdhd-truck';

  const body = new THREE.MeshStandardMaterial({
    color: 0xa9b2bd, metalness: 0.18, roughness: 0.55, envMapIntensity: 0.35,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x121316, metalness: 0.55, roughness: 0.5, envMapIntensity: 0.7,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x0a1118, metalness: 0.95, roughness: 0.08, envMapIntensity: 1.4,
  });
  const rubber = new THREE.MeshStandardMaterial({
    color: 0x0b0b0d, roughness: 0.96, metalness: 0.05,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xc3cad2, metalness: 0.9, roughness: 0.3, envMapIntensity: 0.7,
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xfff2c8, emissiveIntensity: 2.6, roughness: 0.2,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x8c0f14, emissive: 0xff2a33, emissiveIntensity: 3.2, roughness: 0.35,
  });

  // Chassis + flatbed
  group.add(box(4.9, 0.3, 1.86, trim, 0, 0.62, 0));
  group.add(box(3.25, 0.14, 2.02, trim, -0.62, 0.86, 0));
  group.add(box(3.25, 0.06, 1.7, new THREE.MeshStandardMaterial({
    color: 0x2a2c30, roughness: 0.9, metalness: 0.2,
  }), -0.62, 0.95, 0));

  // Bed rails + tailgate
  group.add(box(3.25, 0.44, 0.09, body, -0.62, 1.15, 0.97));
  group.add(box(3.25, 0.44, 0.09, body, -0.62, 1.15, -0.97));

  // Stake pockets give the flatbed its working-truck silhouette.
  for (let i = 0; i < 5; i += 1) {
    const x = -0.62 - 1.4 + i * 0.7;
    for (const side of [1, -1]) {
      group.add(box(0.09, 0.62, 0.12, trim, x, 1.2, 1.02 * side));
    }
  }
  group.add(box(0.09, 0.52, 2.02, body, -2.2, 1.14, 0));
  group.add(box(0.12, 1.0, 2.02, body, 0.92, 1.4, 0)); // headboard

  // Cab
  group.add(box(2.1, 1.12, 1.95, body, 1.55, 1.42, 0));
  group.add(box(1.45, 0.62, 1.9, body, 2.72, 1.12, 0)); // hood
  const roof = box(1.9, 0.16, 1.86, body, 1.45, 2.02, 0);
  group.add(roof);

  // Windows
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.5), glass);
  windshield.position.set(2.395, 1.7, 0);
  windshield.rotation.y = Math.PI / 2;
  windshield.rotation.x = -0.12;
  group.add(windshield);

  for (const side of [1, -1]) {
    const windowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.44), glass);
    windowMesh.position.set(1.7, 1.72, 0.985 * side);
    windowMesh.rotation.y = side > 0 ? 0 : Math.PI;
    group.add(windowMesh);

    // Door seam + handle keep the cab from reading as one blank box.
    group.add(box(0.015, 0.72, 0.02, trim, 0.95, 1.36, 0.976 * side));
    group.add(box(0.16, 0.05, 0.03, chrome, 1.22, 1.5, 0.99 * side));
  }

  // Grille + bumper + lights
  group.add(box(0.1, 0.5, 1.6, trim, 3.42, 1.1, 0));
  group.add(box(0.16, 0.26, 2.04, chrome, 3.44, 0.72, 0));
  group.add(box(0.16, 0.26, 2.04, chrome, -2.24, 0.7, 0));
  for (const side of [1, -1]) {
    group.add(box(0.06, 0.16, 0.34, lightMat, 3.44, 1.22, 0.66 * side));
    group.add(box(0.06, 0.14, 0.3, tailMat, -2.25, 1.2, 0.68 * side));
  }

  // Mirrors
  for (const side of [1, -1]) {
    group.add(box(0.06, 0.28, 0.16, trim, 2.15, 1.92, 1.04 * side));
    group.add(box(0.05, 0.02, 0.2, trim, 2.15, 1.78, 1.14 * side));
  }

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.4, 20);
  const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.42, 16);
  const wheels = [];
  for (const x of [1.75, -1.45]) {
    for (const side of [1, -1]) {
      const wheel = new THREE.Mesh(wheelGeo, rubber);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.54, 1.0 * side);
      wheel.castShadow = shadows;
      wheel.receiveShadow = shadows;
      group.add(wheel);
      wheels.push(wheel);

      const rim = new THREE.Mesh(rimGeo, chrome);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 0.54, 1.0 * side);
      group.add(rim);
    }
  }

  // Fenders over the rear wheels
  for (const side of [1, -1]) {
    const fender = new THREE.Mesh(
      new THREE.TorusGeometry(0.6, 0.075, 8, 20, Math.PI),
      trim,
    );
    fender.position.set(-1.45, 0.58, 1.0 * side);
    fender.rotation.y = Math.PI / 2;
    group.add(fender);
  }

  if (livery) {
    const map = liveryTexture();
    const liveryMat = new THREE.MeshStandardMaterial({
      map, roughness: 0.5, metalness: 0.05, envMapIntensity: 0.55,
    });

    const sideGeo = new THREE.PlaneGeometry(3.22, 0.42);
    for (const side of [1, -1]) {
      const panel = new THREE.Mesh(sideGeo, liveryMat);
      panel.position.set(-0.62, 1.14, 1.018 * side);
      panel.rotation.y = side > 0 ? 0 : Math.PI;
      group.add(panel);
    }

    const gate = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 0.5), liveryMat);
    gate.position.set(-2.252, 1.18, 0);
    gate.rotation.y = -Math.PI / 2;
    group.add(gate);
  }

  const accent = new THREE.MeshStandardMaterial({
    color: 0x75ff33, emissive: 0x75ff33, emissiveIntensity: 2.8, roughness: 0.4,
  });
  for (const side of [1, -1]) {
    group.add(box(3.2, 0.035, 0.03, accent, -0.62, 0.93, 1.02 * side));
  }

  // Under-body details
  group.add(box(0.6, 0.2, 0.5, trim, 0, 0.4, 0));
  group.add(box(0.12, 0.24, 0.24, chrome, -0.2, 0.42, 0)); // hitch

  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = shadows;
      child.receiveShadow = shadows;
    }
  });

  group.userData.wheels = wheels;
  group.userData.tailLights = tailMat;
  group.userData.headlights = lightMat;

  return group;
}
