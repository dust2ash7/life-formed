import * as THREE from "three";
import { HEX, srgb, type RGB } from "./color";
import { Pen, blendY, ensureOutward, segmentGeo, stretch, triCount, weightAlong } from "./pen";

export type KeeperId = "ash" | "reed";

type V3 = [number, number, number];

export type KeeperSheet = {
  id: KeeperId;
  name: string;
  height: number;
  heads: number;
  shoulder: number;
  hip: number;
  knee: number;
  hem: number;
  silhouette: string;
};

type Spec = {
  id: KeeperId;
  name: string;
  prefix: string;
  height: number;
  heads: number;
  hips: V3;
  spine: V3;
  chest: V3;
  neck: V3;
  head: V3;
  headR: V3;
  shoulder: V3;
  elbow: V3;
  wrist: V3;
  hip: V3;
  knee: V3;
  ankle: V3;
  hem: number;
  jacketRx: number[];
  jacketRz: number[];
  jacketY: number[];
  armR: [number, number, number, number];
  legR: [number, number, number, number];
  coat: boolean;
  scarf: boolean;
  bun: boolean;
  satchel: boolean;
  hairFall: boolean;
  colors: {
    skin: string;
    hair: string;
    cloth: string;
    pants: string;
    boot: string;
    extra: string;
  };
  silhouette: string;
};

const ASH: Spec = {
  id: "ash",
  name: "Ash",
  prefix: "Ash",
  height: 1.66,
  heads: 7.2,
  hips: [0, 0.9, 0],
  spine: [0, 1.05, 0.006],
  chest: [0, 1.22, 0.016],
  neck: [0, 1.38, 0.012],
  head: [0, 1.52, 0.02],
  headR: [0.104, 0.12, 0.1],
  shoulder: [0.168, 1.34, 0.02],
  elbow: [0.22, 1.07, 0.06],
  wrist: [0.228, 0.84, 0.095],
  hip: [0.086, 0.9, 0.01],
  knee: [0.08, 0.46, 0.02],
  ankle: [0.074, 0.08, 0.012],
  hem: 0.88,
  jacketY: [1.3, 1.18, 1.04, 0.88],
  jacketRx: [0.19, 0.168, 0.148, 0.178],
  jacketRz: [0.096, 0.11, 0.102, 0.12],
  armR: [0.055, 0.042, 0.04, 0.03],
  legR: [0.078, 0.055, 0.05, 0.038],
  coat: false,
  scarf: true,
  bun: true,
  satchel: false,
  hairFall: false,
  colors: { skin: HEX.skin, hair: HEX.hair, cloth: HEX.jacket, pants: HEX.pants, boot: HEX.boot, extra: HEX.scarf },
  silhouette: "Hip-length field jacket, low bun, scarf. Wider and shorter.",
};

const REED: Spec = {
  id: "reed",
  name: "Reed",
  prefix: "Reed",
  height: 1.78,
  heads: 7.7,
  hips: [0, 0.98, 0],
  spine: [0, 1.14, 0.006],
  chest: [0, 1.32, 0.014],
  neck: [0, 1.48, 0.01],
  head: [0, 1.62, 0.018],
  headR: [0.1, 0.116, 0.098],
  shoulder: [0.15, 1.45, 0.02],
  elbow: [0.19, 1.16, 0.055],
  wrist: [0.198, 0.9, 0.09],
  hip: [0.078, 0.98, 0.01],
  knee: [0.072, 0.5, 0.02],
  ankle: [0.068, 0.08, 0.01],
  hem: 0.34,
  jacketY: [1.4, 1.28, 1.08, 0.82, 0.56, 0.34],
  jacketRx: [0.176, 0.156, 0.146, 0.16, 0.172, 0.188],
  jacketRz: [0.098, 0.108, 0.1, 0.118, 0.132, 0.146],
  armR: [0.05, 0.038, 0.036, 0.028],
  legR: [0.07, 0.05, 0.046, 0.036],
  coat: true,
  scarf: false,
  bun: false,
  satchel: true,
  hairFall: true,
  colors: { skin: HEX.skin, hair: HEX.hair, cloth: HEX.coat, pants: HEX.under, boot: HEX.boot, extra: HEX.satchel },
  silhouette: "Long narrow coat to the calf, satchel, shoulder-length hair. Taller column.",
};

export const SHEETS: KeeperSheet[] = [ASH, REED].map((s) => ({
  id: s.id,
  name: s.name,
  height: s.height,
  heads: s.heads,
  shoulder: s.shoulder[1],
  hip: s.hips[1],
  knee: s.knee[1],
  hem: s.hem,
  silhouette: s.silhouette,
}));

const B = {
  hips: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  uArmL: 5,
  lArmL: 6,
  handL: 7,
  uArmR: 8,
  lArmR: 9,
  handR: 10,
  uLegL: 11,
  lLegL: 12,
  footL: 13,
  uLegR: 14,
  lLegR: 15,
  footR: 16,
};

function mirror(v: V3): V3 {
  return [-v[0], v[1], v[2]];
}

function loft(rings: { y: number; rx: number; rz: number }[]): THREE.BufferGeometry {
  const sides = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r]!;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(Math.cos(a) * ring.rx, ring.y, Math.sin(a) * ring.rz);
      uv.push(i / sides, r / Math.max(1, rings.length - 1));
    }
  }
  const row = sides + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const a = r * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  ensureOutward(g, new THREE.Vector3(0, rings[0]!.y, 0));
  return g;
}

function bone(name: string) {
  const b = new THREE.Bone();
  b.name = name;
  return b;
}

export type KeeperHandle = {
  id: KeeperId;
  name: string;
  group: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  idle: THREE.AnimationClip;
  walk: THREE.AnimationClip;
  ready: THREE.AnimationClip;
  tris: number;
  sheet: KeeperSheet;
};

export function buildKeeper(id: KeeperId): KeeperHandle {
  const spec = id === "ash" ? ASH : REED;
  const p = spec.prefix + "_";
  const hips = bone(p + "Hips");
  const spine = bone(p + "Spine");
  const chest = bone(p + "Chest");
  const neck = bone(p + "Neck");
  const head = bone(p + "Head");
  const uArmL = bone(p + "UpperArm_L");
  const lArmL = bone(p + "LowerArm_L");
  const handL = bone(p + "Hand_L");
  const uArmR = bone(p + "UpperArm_R");
  const lArmR = bone(p + "LowerArm_R");
  const handR = bone(p + "Hand_R");
  const uLegL = bone(p + "UpperLeg_L");
  const lLegL = bone(p + "LowerLeg_L");
  const footL = bone(p + "Foot_L");
  const uLegR = bone(p + "UpperLeg_R");
  const lLegR = bone(p + "LowerLeg_R");
  const footR = bone(p + "Foot_R");
  const bones = [hips, spine, chest, neck, head, uArmL, lArmL, handL, uArmR, lArmR, handR, uLegL, lLegL, footL, uLegR, lLegR, footR];

  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  hips.position.set(spec.hips[0], spec.hips[1], spec.hips[2]);
  spine.position.set(...sub(spec.spine, spec.hips));
  chest.position.set(...sub(spec.chest, spec.spine));
  neck.position.set(...sub(spec.neck, spec.chest));
  head.position.set(...sub(spec.head, spec.neck));
  hips.add(spine);
  spine.add(chest);
  chest.add(neck);
  neck.add(head);

  const sL = spec.shoulder;
  const sR = mirror(spec.shoulder);
  const eL = spec.elbow;
  const eR = mirror(spec.elbow);
  const wL = spec.wrist;
  const wR = mirror(spec.wrist);
  uArmL.position.set(...sub(sL, spec.chest));
  lArmL.position.set(...sub(eL, sL));
  handL.position.set(...sub(wL, eL));
  uArmR.position.set(...sub(sR, spec.chest));
  lArmR.position.set(...sub(eR, sR));
  handR.position.set(...sub(wR, eR));
  chest.add(uArmL, uArmR);
  uArmL.add(lArmL);
  lArmL.add(handL);
  uArmR.add(lArmR);
  lArmR.add(handR);

  const hipL = spec.hip;
  const hipR = mirror(spec.hip);
  const kneeL = spec.knee;
  const kneeR = mirror(spec.knee);
  const ankL = spec.ankle;
  const ankR = mirror(spec.ankle);
  uLegL.position.set(...sub(hipL, spec.hips));
  lLegL.position.set(...sub(kneeL, hipL));
  footL.position.set(...sub(ankL, kneeL));
  uLegR.position.set(...sub(hipR, spec.hips));
  lLegR.position.set(...sub(kneeR, hipR));
  footR.position.set(...sub(ankR, kneeR));
  hips.add(uLegL, uLegR);
  uLegL.add(lLegL);
  lLegL.add(footL);
  uLegR.add(lLegR);
  lLegR.add(footR);

  const pen = new Pen(true);
  const skin = srgb(spec.colors.skin);
  const hair = srgb(spec.colors.hair);
  const cloth = srgb(spec.colors.cloth);
  const pants = srgb(spec.colors.pants);
  const boot = srgb(spec.colors.boot);

  const clothStops: [number, number][] = spec.coat
    ? [
        [spec.hem, B.hips],
        [spec.hips[1], B.hips],
        [spec.spine[1], B.spine],
        [spec.chest[1], B.chest],
      ]
    : [
        [spec.hem, B.hips],
        [spec.spine[1], B.spine],
        [spec.chest[1], B.chest],
      ];

  const jacket = loft(
    spec.jacketY.map((y, i) => ({ y, rx: spec.jacketRx[i]!, rz: spec.jacketRz[i]! })),
  );
  pen.addGeo(jacket, cloth, (x, y, z) => blendY(y, clothStops), 0.03, 1);

  const neckGeo = segmentGeo(spec.neck, [spec.head[0], spec.head[1] - spec.headR[1] * 0.35, spec.head[2]], 0.05, 0.046, 8, false);
  pen.addGeo(neckGeo, skin, () => [B.neck, B.head, 0.65], 0.02, 0);

  const headGeo = new THREE.SphereGeometry(1, 16, 14);
  headGeo.scale(spec.headR[0], spec.headR[1], spec.headR[2]);
  headGeo.translate(spec.head[0], spec.head[1], spec.head[2]);
  pen.addGeo(headGeo, skin, () => [B.head, B.head, 1], 0.02, 0);

  const put = (geo: THREE.BufferGeometry, color: RGB, inf: [number, number, number], slot = 0) => {
    pen.addGeo(geo, color, () => inf, 0.02, slot);
  };

  const eye = (sign: number) => {
    const g = new THREE.SphereGeometry(0.018, 8, 6);
    g.scale(1, 0.92, 0.55);
    g.translate(spec.head[0] + sign * 0.038, spec.head[1] + 0.02, spec.head[2] + spec.headR[2] * 0.86);
    put(g, srgb(HEX.eye), [B.head, B.head, 1]);
    const brow = new THREE.SphereGeometry(0.022, 6, 4);
    brow.scale(1.35, 0.28, 0.4);
    brow.translate(spec.head[0] + sign * 0.038, spec.head[1] + 0.05, spec.head[2] + spec.headR[2] * 0.7);
    put(brow, hair, [B.head, B.head, 1], 2);
  };
  eye(-1);
  eye(1);
  const nose = new THREE.SphereGeometry(0.014, 6, 5);
  nose.scale(0.85, 0.7, 0.9);
  nose.translate(spec.head[0], spec.head[1] - 0.008, spec.head[2] + spec.headR[2] * 0.9);
  put(nose, srgb(HEX.skinWarm), [B.head, B.head, 1]);
  const mouth = new THREE.SphereGeometry(0.012, 6, 4);
  mouth.scale(2.1, 0.32, 0.4);
  mouth.translate(spec.head[0], spec.head[1] - 0.048, spec.head[2] + spec.headR[2] * 0.86);
  put(mouth, srgb(HEX.eye), [B.head, B.head, 1]);
  const ear = (sign: number) => {
    const g = new THREE.SphereGeometry(0.028, 6, 5);
    g.scale(0.45, 1, 0.4);
    g.translate(spec.head[0] + sign * spec.headR[0] * 1.02, spec.head[1] - 0.005, spec.head[2]);
    put(g, skin, [B.head, B.head, 1]);
  };
  ear(-1);
  ear(1);

  const cap = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.36);
  cap.scale(spec.headR[0] * 1.04, spec.headR[1] * 0.72, spec.headR[2] * 1.02);
  cap.translate(spec.head[0], spec.head[1] + spec.headR[1] * 0.42, spec.head[2] - 0.016);
  put(cap, hair, [B.head, B.head, 1], 2);

  if (spec.bun) {
    const bun = new THREE.SphereGeometry(0.055, 10, 8);
    bun.translate(spec.head[0] + 0.01, spec.head[1] + 0.01, spec.head[2] - 0.11);
    put(bun, hair, [B.head, B.head, 1], 2);
  }
  if (spec.hairFall) {
    for (const sign of [-1, 1] as const) {
      const pts: V3[] = [
        [spec.head[0] + sign * 0.07, spec.head[1] + 0.02, spec.head[2] - 0.02],
        [spec.head[0] + sign * 0.1, spec.head[1] - 0.1, spec.head[2] + 0.01],
        [spec.head[0] + sign * 0.06, spec.shoulder[1] + 0.04, spec.head[2] + 0.03],
      ];
      const rs = [0.046, 0.038, 0.028];
      pts.forEach((pt, i) => {
        const g = new THREE.SphereGeometry(rs[i]!, 8, 6);
        g.translate(pt[0], pt[1], pt[2]);
        put(g, hair, [B.head, B.head, 1], 2);
      });
    }
  }

  const limb = (a: V3, b: V3, r0: number, r1: number, boneA: number, boneB: number, color: RGB, slot: number) => {
    const [s0, s1] = stretch(a, b, 0.04, 0.06);
    const g = segmentGeo(s0, s1, r0, r1, 10, true);
    pen.addGeo(g, color, (x, y, z) => weightAlong(x, y, z, a, b, boneA, boneB), 0.03, slot);
  };

  limb(sL, eL, spec.armR[0], spec.armR[1], B.uArmL, B.lArmL, cloth, 1);
  limb(eL, wL, spec.armR[2], spec.armR[3], B.lArmL, B.handL, cloth, 1);
  limb(sR, eR, spec.armR[0], spec.armR[1], B.uArmR, B.lArmR, cloth, 1);
  limb(eR, wR, spec.armR[2], spec.armR[3], B.lArmR, B.handR, cloth, 1);
  limb(hipL, kneeL, spec.legR[0], spec.legR[1], B.uLegL, B.lLegL, pants, 1);
  limb(kneeL, ankL, spec.legR[2], spec.legR[3], B.lLegL, B.footL, pants, 1);
  limb(hipR, kneeR, spec.legR[0], spec.legR[1], B.uLegR, B.lLegR, pants, 1);
  limb(kneeR, ankR, spec.legR[2], spec.legR[3], B.lLegR, B.footR, pants, 1);

  const addHand = (wrist: V3, sign: number, boneId: number) => {
    const palm = new THREE.SphereGeometry(0.038, 8, 6);
    palm.scale(0.95, 1.2, 0.55);
    palm.translate(wrist[0] + sign * 0.008, wrist[1] - 0.05, wrist[2] + 0.018);
    put(palm, skin, [boneId, boneId, 1]);
    const fingers = [-1, 0, 1];
    for (const f of fingers) {
      const digit = new THREE.SphereGeometry(0.011, 5, 4);
      digit.scale(0.75, 1.55, 0.65);
      digit.translate(wrist[0] + sign * f * 0.015, wrist[1] - 0.098, wrist[2] + 0.028);
      put(digit, skin, [boneId, boneId, 1], 0);
    }
    const thumb = segmentGeo(
      [wrist[0] + sign * 0.03, wrist[1] - 0.04, wrist[2] + 0.02],
      [wrist[0] + sign * 0.055, wrist[1] - 0.07, wrist[2] + 0.045],
      0.012,
      0.009,
      5,
      false,
    );
    put(thumb, skin, [boneId, boneId, 1]);
  };
  addHand(wL, -1, B.handL);
  addHand(wR, 1, B.handR);

  const addBoot = (ank: V3, boneId: number) => {
    const foot = new THREE.SphereGeometry(0.048, 8, 6);
    foot.scale(0.92, 0.62, 2.15);
    foot.translate(ank[0], 0.038, ank[2] + 0.055);
    put(foot, boot, [boneId, boneId, 1], 3);
    const cuff = segmentGeo([ank[0], 0.07, ank[2]], [ank[0], ank[1] + 0.02, ank[2]], 0.046, 0.04, 8, false);
    put(cuff, boot, [boneId, boneId, 1], 3);
  };
  addBoot(ankL, B.footL);
  addBoot(ankR, B.footR);

  if (spec.scarf) {
    const wrap = new THREE.TorusGeometry(0.072, 0.016, 6, 14);
    wrap.rotateX(Math.PI / 2);
    wrap.translate(0, spec.neck[1] - 0.01, 0.02);
    put(wrap, srgb(spec.colors.extra), [B.chest, B.neck, 0.4], 3);
    const tail = new THREE.BoxGeometry(0.07, 0.26, 0.018);
    tail.translate(0.03, spec.chest[1] - 0.08, 0.12);
    put(tail, srgb(spec.colors.extra), [B.chest, B.chest, 1], 3);
    const tail2 = new THREE.BoxGeometry(0.055, 0.2, 0.016);
    tail2.translate(-0.03, spec.chest[1] - 0.05, 0.11);
    put(tail2, srgb(spec.colors.extra), [B.chest, B.chest, 1], 3);
  }

  if (spec.satchel) {
    const bag = new THREE.BoxGeometry(0.16, 0.13, 0.06, 2, 2, 1);
    bag.translate(-0.18, spec.hips[1] - 0.08, 0.07);
    put(bag, srgb(HEX.satchel), [B.hips, B.hips, 1], 3);
    const strap = segmentGeo(
      [sL[0], sL[1], sL[2] + 0.02],
      [-0.16, spec.hips[1] + 0.02, 0.08],
      0.012,
      0.012,
      5,
      false,
    );
    put(strap, srgb(HEX.strap), [B.chest, B.hips, 0.5], 3);
  }

  const geo = pen.toGeometry();
  const matName = spec.prefix === "Ash" ? "Mat_Ash" : "Mat_Reed";
  const mats = ["Skin", "Cloth", "Hair", "Leather"].map((part, i) => {
    const rough = [0.74, 0.91, 0.95, 0.8][i]!;
    return new THREE.MeshStandardMaterial({
      name: `${matName}_${part}`,
      roughness: rough,
      metalness: 0,
      vertexColors: true,
    });
  });
  const mesh = new THREE.SkinnedMesh(geo, mats);
  mesh.name = `Keeper_${spec.name}_Body`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.add(hips);
  mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton);
  mesh.userData = { tris: triCount(geo), pivot: "feet, between the boots" };

  const bindPos = new Map<string, THREE.Vector3>();
  for (const b of bones) bindPos.set(b.name, b.position.clone());

  const reset = () => {
    for (const b of bones) {
      b.quaternion.identity();
      b.position.copy(bindPos.get(b.name)!);
    }
  };

  const euler = new THREE.Euler();
  const setRot = (b: THREE.Bone, x = 0, y = 0, z = 0) => {
    euler.set(x, y, z);
    b.quaternion.setFromEuler(euler);
  };

  const pose = (mode: "idle" | "walk" | "ready", t: number) => {
    reset();
    if (mode === "ready") return;
    if (mode === "idle") {
      const ph = (t / 3.4) * Math.PI * 2;
      setRot(spine, Math.sin(ph) * 0.012, 0, 0);
      return;
    }
    const ph = (t / 1.2) * Math.PI * 2;
    const s = Math.sin(ph);
    const stride = 0.36;
    const bend = 0.7;
    hips.position.y = bindPos.get(hips.name)!.y + Math.sin(ph * 2) * 0.004;
    setRot(hips, 0, s * 0.04, 0);
    setRot(spine, 0, -s * 0.035, 0);
    setRot(uLegL, s * stride, 0, 0);
    setRot(uLegR, -s * stride, 0, 0);
    const kL = Math.max(0, -s) * bend;
    const kR = Math.max(0, s) * bend;
    setRot(lLegL, kL, 0, 0);
    setRot(lLegR, kR, 0, 0);
    setRot(footL, -(s * stride + kL) - kL * 0.22, 0, 0);
    setRot(footR, -(-s * stride + kR) - kR * 0.22, 0, 0);
    setRot(uArmL, -s * 0.28, 0, 0);
    setRot(uArmR, s * 0.28, 0, 0);
    setRot(lArmL, -0.22, 0, 0);
    setRot(lArmR, -0.22, 0, 0);
  };

  const bake = (name: string, duration: number, frames: number, mode: "idle" | "walk" | "ready") => {
    const times: number[] = [];
    const q = new Map<string, number[]>();
    for (const b of bones) q.set(b.name, []);
    const hp: number[] = [];
    for (let i = 0; i <= frames; i++) {
      const t = (i / frames) * duration;
      pose(mode, t);
      times.push(t);
      for (const b of bones) {
        q.get(b.name)!.push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      }
      hp.push(hips.position.x, hips.position.y, hips.position.z);
    }
    reset();
    const tracks: THREE.KeyframeTrack[] = bones.map(
      (b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times.slice(), q.get(b.name)!),
    );
    tracks.push(new THREE.VectorKeyframeTrack(`${hips.name}.position`, times.slice(), hp));
    return new THREE.AnimationClip(name, duration, tracks);
  };

  const idle = bake("Idle", 3.4, 16, "idle");
  const walk = bake("Walk", 1.2, 18, "walk");
  const ready = bake("WalkReady", 0.4, 1, "ready");
  reset();

  const group = new THREE.Group();
  group.name = `Keeper_${spec.name}`;
  group.add(mesh);
  group.userData = { pivot: "ground contact at the feet", height: spec.height, role: "keeper" };

  return {
    id,
    name: spec.name,
    group,
    mesh,
    bones,
    idle,
    walk,
    ready,
    tris: triCount(geo),
    sheet: SHEETS.find((s) => s.id === id)!,
  };
}
