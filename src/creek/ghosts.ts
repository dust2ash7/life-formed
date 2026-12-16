import * as THREE from "three";
import { HEX } from "./color";
import { FORD_Z, sampleHeight, trailCenter } from "./field";
import { triCount } from "./pen";

/** Dawn amber is only used here. These marks are not ground albedo. */
export const GHOST_SPOTS = [
  { name: "Ghost_Approach", z: 16.2 },
  { name: "Ghost_Bridge", z: 5.2 },
  { name: "Ghost_Onward", z: -11 },
  { name: "Ghost_Ford", z: FORD_Z + 2.2 },
] as const;

export function buildGhosts() {
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Ghost_Amber",
    color: HEX.reservedAmber,
    roughness: 0.72,
    metalness: 0,
    emissive: new THREE.Color(HEX.reservedAmber),
    emissiveIntensity: 0.16,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const group = new THREE.Group();
  group.name = "Ghosts";
  const bases: { group: THREE.Group; y: number }[] = [];
  let tris = 0;
  for (const spot of GHOST_SPOTS) {
    const x = trailCenter(spot.z, -1) - 0.85;
    const y = sampleHeight(x, spot.z);
    const marker = new THREE.Group();
    marker.name = spot.name;
    marker.position.set(x, y, spot.z);
    marker.userData = { pivot: "ground contact, outer trail shoulder", role: "interact ghost" };

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.022, 6, 18), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    ring.name = `${spot.name}_Ring`;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.032, 0.7, 7), mat);
    stem.position.y = 0.38;
    stem.name = `${spot.name}_Stem`;
    const mote = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), mat);
    mote.position.y = 0.76;
    mote.name = `${spot.name}_Mote`;
    for (const part of [ring, stem, mote]) {
      part.castShadow = false;
      part.receiveShadow = false;
      tris += triCount(part.geometry);
    }
    marker.add(ring, stem, mote);
    group.add(marker);
    bases.push({ group: marker, y });
  }

  return {
    group,
    tris,
    animate(time: number, still: boolean) {
      const wave = still ? 0 : Math.sin(time * 0.65);
      mat.opacity = 0.74 + wave * 0.05;
      mat.emissiveIntensity = 0.14 + (still ? 0 : wave * 0.03);
      for (const b of bases) {
        b.group.position.y = b.y + (still ? 0 : Math.sin(time * 0.65 + b.y) * 0.012);
      }
    },
  };
}
