import * as THREE from "three";
import { HEX, mix, srgb, vary } from "./color";
import { fordLayout, sampleHeight } from "./field";
import { noise2 } from "./noise";
import { triCount, writeColor } from "./pen";

/**
 * VP Creek Trail extended look lock v0.1, M3 / T7 / E5.
 * Stone tops in the draft datum (live water surface -0.435 maps to draft 0.40).
 */
export const FORD_TOPS = [0.58, 0.58, 0.5, 0.48] as const; // Amendment v0.1.1: stone 3 top 0.46 -> 0.48
/** Live water surface in the draft datum: WATER_Y 0.2 + 0.2 (VP live-water captures use waterDy 0.2). */
export const LIVE_WATER_DRAFT = 0.4;
/** Seat each stone bottom this far into the bed. */
const SEAT = 0.03;
/** Top plateau starts at this fraction of the unit height profile. */
const PLATEAU = 0.6;

function stoneGeo(seed: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = noise2(x * 2 + seed, z * 2 + seed);
    // Flat-topped profile: rises from the base, then holds a top plateau (>= 60% of the footprint).
    const t = Math.max(0, Math.min(1, (y + 1) / 2));
    const tp = t < PLATEAU ? t / PLATEAU : 1;
    const ts = tp * tp * (3 - 2 * tp);
    pos.setXYZ(i, x * (0.48 + n * 0.03), ts * height, z * (0.34 + n * 0.02));
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  return geo;
}

/** Lowest bed height under the stone footprint (rotated by yaw), so the seated bottom leaves no air gap. */
function bedUnder(x: number, z: number, yaw: number): number {
  let mn = Math.min(sampleHeight(x, z), Infinity);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let lx = -0.5; lx <= 0.5; lx += 0.025) {
    for (let lz = -0.36; lz <= 0.36; lz += 0.025) {
      if ((lx / 0.5) ** 2 + (lz / 0.36) ** 2 > 1) continue;
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      mn = Math.min(mn, sampleHeight(wx, wz));
    }
  }
  return mn;
}

const wetLinear = new THREE.Color("#d0dad5").toArray() as number[];

function smoothstep01(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export type FordStonePlacement = {
  name: string;
  top: number;
  bottom: number;
  bed: number;
  topAboveLiveWater: number;
};

export function buildFord() {
  const dry = new THREE.MeshStandardMaterial({
    name: "Mat_Ford_Dry",
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
  });
  // Wet multiplier #d0dad5 (VP lock: HEX.wetMultiplier once Textures adds it in color.ts), roughness 0.60.
  const wet = new THREE.MeshStandardMaterial({
    name: "Mat_Ford_Wet",
    roughness: 0.6,
    metalness: 0,
    vertexColors: true,
    color: new THREE.Color("#d0dad5"),
  });
  const group = new THREE.Group();
  group.name = "Ford_Stones";
  let tris = 0;
  const stones = fordLayout();
  const placements: FordStonePlacement[] = [];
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
      // M1/M2: dry and wet stones both use base HEX.rock.
      const base = srgb(HEX.rock);
      const tint = vary(base, noise2(pos.getX(v) + i, pos.getZ(v)), 0.04);
      // M1: top lift toward trailLite <= 0.10, on the plateau only.
      const lifted = y > height * 0.9 ? mix(tint, srgb(HEX.trailLite), 0.1) : tint;
      if (s.wet) {
        // M3 wet band by vertex height: the wet material multiplies every vertex by #d0dad5,
        // so pre-divide the dry part (above the band) to cancel that multiply.
        // Band: full wet up to live water + 3 cm, feathered to dry at live water + 5 cm.
        const worldY = bottom + y;
        const dryW = smoothstep01(LIVE_WATER_DRAFT + 0.03, LIVE_WATER_DRAFT + 0.05, worldY);
        writeColor(col, v, lifted);
        for (let k = 0; k < 3; k++) {
          const stored = col.getComponent(v, k);
          const comp = wetLinear[k]!;
          col.setComponent(v, k, stored * (dryW / comp + (1 - dryW)));
        }
      } else {
        writeColor(col, v, lifted);
      }
    }
    geo.setAttribute("color", col);
    const mesh = new THREE.Mesh(geo, s.wet ? wet : dry);
    mesh.name = s.name;
    mesh.position.set(s.x, bottom, s.z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      tris: triCount(geo),
      pivot: "bottom center, seated 0.03 m into bed",
      top,
      bottom,
      bed,
    };
    placements.push({ name: s.name, top, bottom, bed, topAboveLiveWater: top - LIVE_WATER_DRAFT });
    tris += triCount(geo);
    group.add(mesh);
  });
  const first = stones[0]!;
  group.userData = {
    pivot: "first stone, ground contact",
    role: "stepping-stone ford",
    anchor: [first.x, first.ground, first.z],
    placements,
  };
  return { group, tris, stones, placements };
}
