import * as THREE from 'three';

/* ---------------------------------------------------------------------------
 * The SD Hauling & Demo flatbed, as a real photographic cut-out: white body,
 * lime + purple livery, empty bed. Generated for the site so the truck matches
 * the junk props instead of sitting next to them as low-poly geometry.
 * ------------------------------------------------------------------------- */

export const TRUCK_ASPECT = 880 / 436;
const TRUCK_URL = new URL('../assets/work-truck.webp', import.meta.url).href;

/**
 * A camera-facing truck photograph whose origin sits at the wheels.
 * Exposes the handful of fields the hero choreography expects (wheels,
 * headlights) so it can drop straight in where the mesh truck used to be.
 */
export function createPhotoTruck({ height = 3.4, tint = 0xffffff } = {}) {
  const group = new THREE.Group();
  group.name = 'sdhd-truck';

  const material = new THREE.MeshBasicMaterial({
    color: tint,
    transparent: true,
    alphaTest: 0.04,
    depthWrite: true,
    toneMapped: true,
  });

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(height * TRUCK_ASPECT, height),
    material,
  );
  plane.position.y = height / 2;
  group.add(plane);

  const loader = new THREE.TextureLoader();
  loader.load(TRUCK_URL, (texture) => {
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
  };

  return group;
}

export { createPhotoTruck as createTruck };
