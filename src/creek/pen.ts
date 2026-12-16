import * as THREE from "three";
import { vary, type RGB } from "./color.ts";
import { noise2 } from "./noise.ts";

const UP = new THREE.Vector3(0, 1, 0);
const tmpC = new THREE.Color();

export function triCount(g: THREE.BufferGeometry): number {
  const idx = g.getIndex();
  if (idx) return idx.count / 3;
  const pos = g.getAttribute("position");
  return pos ? pos.count / 3 : 0;
}

export function writeColor(attr: THREE.BufferAttribute, i: number, c: RGB) {
  tmpC.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  attr.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
}

export function segmentGeo(
  a: number[],
  b: number[],
  r0: number,
  r1: number,
  radial = 8,
  open = true,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
  const len = Math.max(0.02, dir.length());
  const geo = new THREE.CylinderGeometry(r1, r0, len, radial, 2, open);
  geo.translate(0, len / 2, 0);
  const q = new THREE.Quaternion();
  const n = dir.clone().normalize();
  if (n.y < -0.999) q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
  else q.setFromUnitVectors(UP, n);
  geo.applyQuaternion(q);
  geo.translate(a[0]!, a[1]!, a[2]!);
  return geo;
}

export function stretch(a: number[], b: number[], k0 = 0.05, k1 = 0.08): [number[], number[]] {
  const d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  return [
    [a[0]! - d[0]! * k0, a[1]! - d[1]! * k0, a[2]! - d[2]! * k0],
    [b[0]! + d[0]! * k1, b[1]! + d[1]! * k1, b[2]! + d[2]! * k1],
  ];
}

export function ensureOutward(geo: THREE.BufferGeometry, origin: THREE.Vector3) {
  const idx = geo.getIndex();
  const pos = geo.getAttribute("position");
  if (!idx || idx.count < 3) return;
  const va = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(0));
  const vb = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(1));
  const vc = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(2));
  const n = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va));
  const mid = new THREE.Vector3().copy(va).add(vb).add(vc).multiplyScalar(1 / 3);
  if (n.dot(mid.sub(origin)) < 0) {
    for (let i = 0; i < idx.count; i += 3) {
      const i1 = idx.getX(i + 1);
      const i2 = idx.getX(i + 2);
      idx.setX(i + 1, i2);
      idx.setX(i + 2, i1);
    }
  }
  geo.computeVertexNormals();
}

export class Pen {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  skinI: number[] = [];
  skinW: number[] = [];
  idx: number[] = [];
  private groups: { start: number; count: number; slot: number }[] = [];

  constructor(private skinned = false) {}

  get count() {
    return this.pos.length / 3;
  }

  add(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    c: RGB,
    ba = 0,
    bb = 0,
    w = 1,
  ) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2]);
    if (this.skinned) {
      this.skinI.push(ba, bb, 0, 0);
      this.skinW.push(w, 1 - w, 0, 0);
    }
    return this.count - 1;
  }

  addGeo(
    geo: THREE.BufferGeometry,
    color: RGB,
    bones?: (x: number, y: number, z: number) => [number, number, number],
    jitter = 0.035,
    slot = 0,
  ) {
    const p = geo.getAttribute("position");
    const nrm = geo.getAttribute("normal");
    const uv = geo.getAttribute("uv");
    const index = geo.getIndex();
    const base = this.count;
    const indexStart = this.idx.length;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const inf = bones ? bones(x, y, z) : [0, 0, 1];
      const tint = vary(color, noise2(x * 3.1 + y, z * 3.1 + 2), jitter);
      this.add(
        x,
        y,
        z,
        nrm ? nrm.getX(i) : 0,
        nrm ? nrm.getY(i) : 1,
        nrm ? nrm.getZ(i) : 0,
        uv ? uv.getX(i) : 0,
        uv ? uv.getY(i) : 0,
        tint,
        inf[0],
        inf[1],
        inf[2],
      );
    }
    if (index) {
      for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    }
    const count = this.idx.length - indexStart;
    if (count > 0) this.groups.push({ start: indexStart, count, slot });
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.Float32BufferAttribute(this.pos, 3);
    g.setAttribute("position", pos);
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    const col = new THREE.BufferAttribute(new Float32Array(this.col.length), 3);
    for (let i = 0; i < this.col.length; i += 3) {
      writeColor(col, i / 3, [this.col[i]!, this.col[i + 1]!, this.col[i + 2]!]);
    }
    g.setAttribute("color", col);
    if (this.skinned) {
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.skinI, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.skinW, 4));
    }
    g.setIndex(this.idx);
    const multi = this.groups.some((grp) => grp.slot !== 0);
    if (multi) {
      for (const grp of this.groups) g.addGroup(grp.start, grp.count, grp.slot);
    }
    g.computeVertexNormals();
    return g;
  }
}

export function blendY(y: number, stops: [number, number][]): [number, number, number] {
  if (y <= stops[0]![0]) return [stops[0]![1], stops[0]![1], 1];
  const last = stops[stops.length - 1]!;
  if (y >= last[0]) return [last[1], last[1], 1];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (y >= a[0] && y <= b[0]) {
      const t = (y - a[0]) / (b[0] - a[0] || 1);
      return [a[1], b[1], 1 - t];
    }
  }
  return [last[1], last[1], 1];
}

export function weightAlong(
  x: number,
  y: number,
  z: number,
  a: number[],
  b: number[],
  boneA: number,
  boneB: number,
): [number, number, number] {
  const abx = b[0]! - a[0]!;
  const aby = b[1]! - a[1]!;
  const abz = b[2]! - a[2]!;
  const len2 = abx * abx + aby * aby + abz * abz || 1;
  const t = Math.min(1, Math.max(0, ((x - a[0]!) * abx + (y - a[1]!) * aby + (z - a[2]!) * abz) / len2));
  const u = Math.min(1, Math.max(0, (t - 0.28) / 0.5));
  const s = u * u * (3 - 2 * u);
  return [boneA, boneB, 1 - s];
}
