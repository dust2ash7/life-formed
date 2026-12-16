import * as THREE from "three";
import { HEX, mix, srgb, vary, type RGB } from "./color";
import { noise2 } from "./noise";
import { Pen, segmentGeo, stretch, triCount, writeColor } from "./pen";

export type Proto = { name: string; mesh: THREE.Mesh; tris: number };

function rockMaterials() {
  const dry = new THREE.MeshStandardMaterial({
    name: "Mat_Rock_Dry",
    roughness: 0.93,
    metalness: 0,
    vertexColors: true,
  });
  const wet = new THREE.MeshStandardMaterial({
    name: "Mat_Rock_Wet",
    roughness: 0.6,
    metalness: 0,
    vertexColors: true,
    color: new THREE.Color("#d0dad5"),
  });
  return { dry, wet };
}

const ROCKS = {
  Rock_Slab: { s: [1.45, 0.34, 1.05], n: 0.2, detail: 2, seed: 1.3, shear: 0 },
  Rock_Boulder: { s: [0.92, 0.78, 1.02], n: 0.26, detail: 2, seed: 4.7, shear: 0 },
  Rock_Wedge: { s: [0.78, 0.9, 0.52], n: 0.18, detail: 2, seed: 8.2, shear: 0.5 },
  Rock_River: { s: [0.32, 0.22, 0.28], n: 0.1, detail: 1, seed: 2.4, shear: 0 },
  // VP M4: less egg-shaped. shear 0.08 -> 0.25, height 1.55 -> 1.2.
  Rock_Sentinel: { s: [0.46, 1.2, 0.4], n: 0.16, detail: 2, seed: 6.5, shear: 0.25 },
  Rock_Split: { s: [1.15, 0.62, 0.78], n: 0.34, detail: 2, seed: 9.1, shear: 0.15 },
} as const;

export type RockKind = keyof typeof ROCKS;

/** VP M4: detail 3 for near-camera rocks (set per instance in world.ts). */
export const NEAR_DETAIL = 3;

function makeRock(kind: RockKind, detail: number = ROCKS[kind].detail): THREE.BufferGeometry {
  const spec = ROCKS[kind];
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    let r = 1;
    r += (noise2(nx * 2 + spec.seed, ny * 2 + spec.seed) - 0.5) * spec.n;
    r += (noise2(nx * 5 + spec.seed, nz * 5) - 0.5) * spec.n * 0.45;
    let px = nx * r * spec.s[0];
    let py = ny * r * spec.s[1];
    const pz = nz * r * spec.s[2];
    px += py * spec.shear;
    pos.setXYZ(i, px, py, pz);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  geo.translate(-cx, -bb.min.y, -cz);
  const painted = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const p2 = geo.getAttribute("position");
  const h = bb.max.y - bb.min.y;
  for (let i = 0; i < p2.count; i++) {
    const y = p2.getY(i);
    const moss = y < h * 0.18 ? (1 - y / (h * 0.18)) * 0.65 : 0;
    const base = vary(srgb(HEX.rock), noise2(p2.getX(i), p2.getZ(i) + spec.seed), 0.06);
    const c = mix(base, srgb(HEX.mossTouch), moss);
    const shade = mix(c, srgb(HEX.rockDark), y > h * 0.72 ? 0.15 : 0);
    writeColor(painted, i, shade);
  }
  geo.setAttribute("color", painted);
  geo.computeVertexNormals();
  return geo;
}

/** Detail-3 copy of a rock proto, sharing the proto material. Pivot stays ground contact, bottom center. */
export function nearRockProto(kind: RockKind, base: THREE.Mesh): Proto {
  const geo = makeRock(kind, NEAR_DETAIL);
  const mesh = new THREE.Mesh(geo, base.material);
  mesh.name = kind;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const tris = triCount(geo);
  mesh.userData = { tris, pivot: "ground contact, bottom center" };
  return { name: kind, mesh, tris };
}

export function buildRockProtos(mats: { dry: THREE.MeshStandardMaterial; wet: THREE.MeshStandardMaterial }) {
  const protos: Proto[] = [];
  (Object.keys(ROCKS) as RockKind[]).forEach((kind) => {
    const geo = makeRock(kind);
    const mesh = new THREE.Mesh(geo, mats.dry);
    mesh.name = kind;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const tris = triCount(geo);
    mesh.userData = { tris, pivot: "ground contact, bottom center" };
    protos.push({ name: kind, mesh, tris });
  });
  return protos;
}

function blade(pen: Pen, ang: number, height: number, lean: number, color: RGB) {
  const w = 0.018 + (height % 0.05);
  const x0 = Math.cos(ang) * 0.02;
  const z0 = Math.sin(ang) * 0.02;
  const x1 = Math.cos(ang) * lean;
  const z1 = Math.sin(ang) * lean;
  const y1 = height;
  const nx = -Math.sin(ang);
  const nz = Math.cos(ang);
  const a = pen.add(x0 - nx * w, 0, z0 - nz * w, nx, 0.2, nz, 0, 0, color);
  const b = pen.add(x0 + nx * w, 0, z0 + nz * w, nx, 0.2, nz, 1, 0, color);
  const c = pen.add(x1, y1, z1, nx, 0.4, nz, 0.5, 1, vary(color, ang, 0.08));
  pen.idx.push(a, b, c);
}

export function grassProto(): Proto {
  const pen = new Pen(false);
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + 0.3;
    const h = 0.22 + (i % 4) * 0.045;
    blade(pen, ang, h, 0.08 + (i % 3) * 0.03, i % 2 ? srgb(HEX.grass) : srgb(HEX.grassDeep));
  }
  const geo = pen.toGeometry();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Foliage",
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Plant_Grass";
  mesh.userData = { tris: triCount(geo), pivot: "ground contact" };
  return { name: "Plant_Grass", mesh, tris: triCount(geo) };
}

export function reedProto(): Proto {
  const pen = new Pen(false);
  const foliage = srgb(HEX.grassDeep);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const h = 0.55 + (i % 3) * 0.12;
    const a = [Math.cos(ang) * 0.04, 0, Math.sin(ang) * 0.04];
    const b = [Math.cos(ang) * 0.1, h, Math.sin(ang) * 0.1];
    const [s0, s1] = stretch(a, b, 0, 0);
    const g = segmentGeo(s0, s1, 0.012, 0.005, 5, true);
    pen.addGeo(g, i === 0 ? srgb(HEX.wetEdge) : foliage, undefined, 0.04);
    if (i % 2 === 0) {
      const head = new THREE.SphereGeometry(0.02, 6, 5);
      head.scale(0.7, 1.8, 0.7);
      head.translate(b[0]!, b[1]! + 0.03, b[2]!);
      pen.addGeo(head, srgb(HEX.soil), undefined, 0.03);
    }
  }
  const geo = pen.toGeometry();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Reed",
    roughness: 0.96,
    metalness: 0,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Plant_Reed";
  mesh.userData = { tris: triCount(geo), pivot: "ground contact" };
  return { name: "Plant_Reed", mesh, tris: triCount(geo) };
}

export function fernProto(): Proto {
  const pen = new Pen(false);
  const col = srgb(HEX.grass);
  for (let f = 0; f < 5; f++) {
    const yaw = (f / 5) * Math.PI * 2 + 0.2;
    const len = 0.28 + (f % 2) * 0.06;
    const steps = 4;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const y0 = t0 * 0.16;
      const y1 = t1 * 0.12 + 0.02;
      const r0 = Math.sin(t0 * Math.PI) * 0.07 + 0.01;
      const r1 = Math.sin(t1 * Math.PI) * 0.07;
      const x0 = Math.cos(yaw) * len * t0;
      const z0 = Math.sin(yaw) * len * t0;
      const x1 = Math.cos(yaw) * len * t1;
      const z1 = Math.sin(yaw) * len * t1;
      const px = -Math.sin(yaw);
      const pz = Math.cos(yaw);
      const c = vary(col, f * 0.2 + s, 0.06);
      const a = pen.add(x0 + px * r0, y0, z0 + pz * r0, 0, 1, 0, 0, t0, c);
      const b = pen.add(x0 - px * r0, y0, z0 - pz * r0, 0, 1, 0, 1, t0, c);
      const d = pen.add(x1 + px * r1, y1, z1 + pz * r1, 0, 1, 0, 0, t1, c);
      const e = pen.add(x1 - px * r1, y1, z1 - pz * r1, 0, 1, 0, 1, t1, c);
      pen.idx.push(a, d, b, b, d, e);
    }
  }
  const geo = pen.toGeometry();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Fern",
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Plant_Fern";
  mesh.userData = { tris: triCount(geo), pivot: "ground contact" };
  return { name: "Plant_Fern", mesh, tris: triCount(geo) };
}

export function shrubProto(): Proto {
  const pen = new Pen(false);
  const lobes: [number, number, number, number, RGB][] = [
    [0, 0.22, 0, 0.28, srgb(HEX.grassDeep)],
    [0.18, 0.18, 0.06, 0.2, srgb(HEX.grass)],
    [-0.16, 0.16, -0.05, 0.18, srgb(HEX.moss)],
    [0.02, 0.32, -0.02, 0.16, srgb(HEX.grass)],
  ];
  for (const [x, y, z, r, c] of lobes) {
    const g = new THREE.SphereGeometry(r, 10, 8);
    g.scale(1.15, 0.82, 1.05);
    g.translate(x, y, z);
    pen.addGeo(g, c, undefined, 0.05);
  }
  const trunk = segmentGeo([0, 0, 0], [0, 0.16, 0], 0.03, 0.02, 6, false);
  pen.addGeo(trunk, srgb(HEX.woodDark), undefined, 0.03);
  const geo = pen.toGeometry();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Shrub",
    roughness: 0.98,
    metalness: 0,
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Plant_Shrub";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { tris: triCount(geo), pivot: "ground contact" };
  return { name: "Plant_Shrub", mesh, tris: triCount(geo) };
}

export function buildPropKit() {
  const mats = rockMaterials();
  const rocks = buildRockProtos(mats);
  const plants = [grassProto(), reedProto(), fernProto(), shrubProto()];
  return { mats, rocks, plants };
}
