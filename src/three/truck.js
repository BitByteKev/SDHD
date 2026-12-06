import * as THREE from 'three';

/* ---------------------------------------------------------------------------
 * The SD Hauling & Demo pickup: a cut-out of the real 2007 F-250 in profile,
 * silver body with the lime + purple livery, phone number and QR code.
 *
 * The photograph is used whole in both scenes. A tighter crop slices the body
 * off mid-panel and reads as a broken image rather than a frame, and the side
 * view is what lets the bed wall hide the base of every piece of cargo.
 * ------------------------------------------------------------------------- */

export const TRUCK_ASPECT = 1500 / 471;
export const LOAD_TRUCK_ASPECT = TRUCK_ASPECT;

const SHOTS = {
  hero: { url: new URL('../assets/work-truck.webp', import.meta.url).href, aspect: TRUCK_ASPECT },
  load: { url: new URL('../assets/work-truck.webp', import.meta.url).href, aspect: LOAD_TRUCK_ASPECT },
};

/**
 * A camera-facing truck photograph whose origin sits at the wheels.
 * Exposes the handful of fields the hero choreography expects (wheels,
 * headlights) so it can drop straight in where the mesh truck used to be.
 */
export function createPhotoTruck({ height = 3.4, tint = 0xffffff, variant = 'hero' } = {}) {
  const shot = SHOTS[variant] || SHOTS.hero;
  const group = new THREE.Group();
  group.name = `sdhd-truck-${variant}`;

  const material = new THREE.MeshBasicMaterial({
    color: tint,
    transparent: true,
    alphaTest: 0.04,
    depthWrite: true,
    toneMapped: true,
  });

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(height * shot.aspect, height),
    material,
  );
  plane.position.y = height / 2;
  group.add(plane);

  const loader = new THREE.TextureLoader();
  loader.load(shot.url, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    material.map = texture;
    material.needsUpdate = true;
    group.userData.loaded = true;
  });

  group.userData = {
    ...group.userData,
    wheels: [],
    headlights: { emissiveIntensity: 0 },
    plane,
    height,
    aspect: shot.aspect,
  };

  return group;
}

export { createPhotoTruck as createTruck };
