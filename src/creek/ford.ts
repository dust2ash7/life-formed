import * as THREE from "three";
import { HEX, mix, srgb, vary } from "./color";
import { fordLayout, sampleHeight, X0, X1, Z0, Z1 } from "./field";
import { noise2 } from "./noise";
import { triCount, writeColor } from "./pen";

/**
 * VP Creek Trail extended look lock v0.1, M3 / T7 / E5, Amendment v0.1.1.
 * Stone tops in the draft datum: 0.58 / 0.58 / 0.50 / 0.48.
 * Wet band owned by Effects per VP Amendment v0.1.2: no band is baked here.
 */
export const FORD_TOPS = [0.58, 0.58, 0.5, 0.48] as const;
/** Seat each stone bottom this far into the bed. */
const SEAT = 0.03;
/** Height-profile fraction at which the top plateau starts (not the footprint fraction). */
const PLATEAU_START = 0.6;
/** Terrain_Ravine grid (terrain.ts buildTerrain), used to read the drawn triangles. */
const SEG_X = 132;
const SEG_Z = 156;

/**
 * Height of the drawn Terrain_Ravine triangles at (x, z), same grid and diagonal split as
 * PlaneGeometry after rotateX(-PI/2). Seating against the drawn surface keeps bottoms 3 cm
 * into the visible bed both on d84398e and with Terrain PR #2's sill.
 */
function drawnHeight(x: number, z: number): number {
  const dx = (X1 - X0) / SEG_X;
  const dz = (Z1 - Z0) / SEG_Z;
  const fx = Math.min(SEG_X - 1e-9, Math.max(0, (x - X0) / dx));
  const fz = Math.min(SEG_Z - 1e-9, Math.max(0, (z - Z0) / dz));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const xa = X0 + ix * dx;
  const xb = xa + dx;
  const za = Z0 + iz * dz;
  const zb = za + dz;
  const ha = sampleHeight(xa, za);
  const hd = sampleHeight(xb, za);
  const hb = sampleHeight(xa, zb);
  const hc = sampleHeight(xb, zb);
  if (u + v <= 1) return ha + (hd - ha) * u + (hb - ha) * v;
  return hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}

function stoneGeo(seed: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = noise2(x * 2 + seed, z * 2 + seed);
    // Flat-topped profile: rises from the base, then holds a top plateau (measured ~81% of the footprint).
    const t = Math.max(0, Math.min(1, (y + 1) / 2));
    const tp = t < PLATEAU_START ? t / PLATEAU_START : 1;
    const ts = tp * tp * (3 - 2 * tp);
    pos.setXYZ(i, x * (0.48 + n * 0.03), ts * height, z * (0.34 + n * 0.02));
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  return geo;
}

/** Lowest drawn bed under the stone footprint (rotated by yaw), so the seated bottom leaves no air gap. */
function bedUnder(x: number, z: number, yaw: number): number {
  let mn = drawnHeight(x, z);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let lx = -0.5; lx <= 0.5; lx += 0.025) {
    for (let lz = -0.36; lz <= 0.36; lz += 0.025) {
      if ((lx / 0.5) ** 2 + (lz / 0.36) ** 2 > 1) continue;
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      mn = Math.min(mn, drawnHeight(wx, wz));
    }
  }
  return mn;
}

export function buildFord() {
  // All four stones, including Ford_Stone_2 and _3, are dry base material (VP PR #1 review C3,
  // Amendment v0.1.2). Effects' wet-band mask selects stones by the Ford_Stones group.
  const dry = new THREE.MeshStandardMaterial({
    name: "Mat_Ford_Dry",
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
  });
  const group = new THREE.Group();
  group.name = "Ford_Stones";
  let tris = 0;
  const stones = fordLayout();
  stones.forEach((s, i) => {
    const yaw = i * 0.4;
    const top = FORD_TOPS[i] ?? s.top;
    const bed = bedUnder(s.x, s.z, yaw);
    const bottom = bed - SEAT;
    const height = top - bottom;
    const geo = stoneGeo(3 + i * 1.7, height);
    const pos = geo.getAttribute("position");
    const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let v = 0; v < pos.count; v++) {
      const y = pos.getY(v);
      // M1: base HEX.rock on every stone, top lift toward trailLite 0.10 on the plateau only.
      const tint = vary(srgb(HEX.rock), noise2(pos.getX(v) + i, pos.getZ(v)), 0.04);
      const lifted = y > height * 0.9 ? mix(tint, srgb(HEX.trailLite), 0.1) : tint;
      writeColor(col, v, lifted);
    }
    geo.setAttribute("color", col);
    const mesh = new THREE.Mesh(geo, dry);
    mesh.name = s.name;
    mesh.position.set(s.x, bottom, s.z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      tris: triCount(geo),
      pivot: "bottom center, seated 0.03 m into bed",
      wetBandTarget: true, // Effects EW-4 mask hook (VP Amendment v0.1.2)
      top,
      bottom,
      bed,
    };
    tris += triCount(geo);
    group.add(mesh);
  });
  const first = stones[0]!;
  group.userData = {
    pivot: "first stone, ground contact",
    role: "stepping-stone ford",
    anchor: [first.x, first.ground, first.z],
  };
  return { group, tris, stones };
}
