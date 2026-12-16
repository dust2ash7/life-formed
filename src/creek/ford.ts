import * as THREE from "three";
import { HEX, mix, srgb, vary } from "./color.ts";
import { FORD_SEAT, fordLayout, fromStoneLocal, meshHeight, type FordStone } from "./field.ts";
import { noise2 } from "./noise.ts";
import { triCount, writeColor } from "./pen.ts";

function stoneGeo(seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = noise2(x * 2 + seed, z * 2 + seed);
    pos.setXYZ(i, x * (0.48 + n * 0.03), y * 0.08 + 0.08, z * (0.34 + n * 0.02));
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  return geo;
}

/**
 * Seat a stone: its top lands on the layout top, its lowest point sits FORD_SEAT into the bed and no
 * lower-half vertex stands above the drawn bed (no air gap). Returns base y and height scale.
 */
export function seatStone(geo: THREE.BufferGeometry, s: FordStone): { y: number; sy: number } {
  geo.computeBoundingBox();
  const H = geo.boundingBox!.max.y;
  const pos = geo.getAttribute("position");
  const low: { y: number; bed: number }[] = [];
  let bottomBed = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const ly = pos.getY(i);
    if (ly > H * 0.5) continue;
    const w = fromStoneLocal(s, pos.getX(i), pos.getZ(i));
    const bed = meshHeight(w.x, w.z);
    low.push({ y: ly, bed });
    if (ly < 1e-4) bottomBed = Math.min(bottomBed, bed);
  }
  let y = bottomBed - FORD_SEAT;
  for (let k = 0; k < 6; k++) {
    const sy = (s.top - y) / H;
    let next = bottomBed - FORD_SEAT;
    for (const v of low) next = Math.min(next, v.bed - v.y * sy);
    y = next;
  }
  return { y, sy: (s.top - y) / H };
}

export function buildFord() {
  const dry = new THREE.MeshStandardMaterial({
    name: "Mat_Ford_Dry",
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
  });
  const wet = new THREE.MeshStandardMaterial({
    name: "Mat_Ford_Wet",
    roughness: 0.66,
    metalness: 0,
    vertexColors: true,
    color: new THREE.Color("#b4c3bb"),
  });
  const group = new THREE.Group();
  group.name = "Ford_Stones";
  let tris = 0;
  const stones = fordLayout();
  stones.forEach((s, i) => {
    const geo = stoneGeo(3 + i * 1.7);
    const pos = geo.getAttribute("position");
    const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    for (let v = 0; v < pos.count; v++) {
      const y = pos.getY(v);
      const base = s.wet ? mix(srgb(HEX.rock), srgb(HEX.wetEdge), 0.45) : srgb(HEX.gravel);
      const tint = vary(base, noise2(pos.getX(v) + i, pos.getZ(v)), 0.04);
      const top = y > 0.08 ? mix(tint, srgb(HEX.trailLite), 0.18) : tint;
      writeColor(col, v, top);
    }
    geo.setAttribute("color", col);
    const mesh = new THREE.Mesh(geo, s.wet ? wet : dry);
    mesh.name = s.name;
    const seat = seatStone(geo, s);
    mesh.position.set(s.x, seat.y, s.z);
    mesh.scale.y = seat.sy;
    mesh.rotation.y = s.yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { tris: triCount(geo), pivot: "bottom center, seated 3 cm into the bed", top: s.top };
    tris += triCount(geo);
    group.add(mesh);
  });
  const first = stones[0]!;
  group.userData = {
    pivot: "first stone, ground contact",
    role: "stepping-stone ford",
    anchor: [first.x, first.ground - FORD_SEAT, first.z],
  };
  return { group, tris, stones };
}
