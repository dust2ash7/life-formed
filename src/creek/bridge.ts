import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HEX, mix, srgb, vary, type RGB } from "./color";
import { bridgeLayout, sampleHeight } from "./field";
import { noise2 } from "./noise";
import { segmentGeo, triCount, writeColor } from "./pen";

function paint(geo: THREE.BufferGeometry, c: RGB, jitter = 0.06) {
  const pos = geo.getAttribute("position");
  const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const top = y > 0.02 ? 1.14 : 0.9;
    const tint = vary(c, noise2(pos.getX(i) * 2, pos.getZ(i) * 2 + i * 0.01), jitter);
    writeColor(col, i, [tint[0] * top, tint[1] * top, tint[2] * top]);
  }
  geo.setAttribute("color", col);
}

function plankGeo(width: number, thick: number, length: number) {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, thick);
  shape.lineTo(-hw, thick);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.006,
    bevelSegments: 1,
    steps: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -length / 2);
  return geo;
}

function shift(geo: THREE.BufferGeometry, x: number, y: number, z: number) {
  geo.translate(x, y, z);
  return geo;
}

export function buildBridge() {
  const lay = bridgeLayout();
  const wood = new THREE.MeshStandardMaterial({
    name: "Mat_Wood",
    roughness: 0.84,
    metalness: 0,
    vertexColors: true,
  });
  const geos: THREE.BufferGeometry[] = [];
  const span = lay.east - lay.west + 0.7;
  const n = Math.max(12, Math.round(span / 0.21));
  const step = span / n;
  for (let i = 0; i < n; i++) {
    const x = lay.west - 0.35 + step * (i + 0.5);
    const yaw = (noise2(i, 3) - 0.5) * 0.04;
    const lift = (noise2(i, 8) - 0.5) * 0.01;
    const tint = mix(srgb(HEX.wood), srgb(HEX.woodDark), noise2(i * 0.7, 1));
    const g = plankGeo(0.168, 0.048, lay.halfZ * 2 - 0.04);
    g.rotateY(yaw);
    shift(g, x, lay.deckY - 0.048 + lift, lay.z);
    paint(g, tint, 0.05);
    geos.push(g);
  }
  const planks = mergeGeometries(geos, false)!;
  planks.translate(-lay.pivotX, -lay.pivotY, -lay.pivotZ);
  const plankMesh = new THREE.Mesh(planks, wood);
  plankMesh.name = "Bridge_Planks";
  plankMesh.castShadow = true;
  plankMesh.receiveShadow = true;

  const group = new THREE.Group();
  group.name = "Bridge_Plank";
  group.add(plankMesh);

  const addBox = (name: string, size: [number, number, number], at: number[], color: RGB) => {
    const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
    g.translate(at[0]!, at[1]! + size[1] / 2, at[2]!);
    paint(g, color, 0.04);
    g.translate(-lay.pivotX, -lay.pivotY, -lay.pivotZ);
    const m = new THREE.Mesh(g, wood);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const addRail = (name: string, a: number[], b: number[], r: number) => {
    const g = segmentGeo(a, b, r, r, 7, false);
    paint(g, srgb(HEX.woodDark), 0.04);
    g.translate(-lay.pivotX, -lay.pivotY, -lay.pivotZ);
    const m = new THREE.Mesh(g, wood);
    m.name = name;
    m.castShadow = true;
    group.add(m);
  };

  for (const side of [-1, 1]) {
    const z = lay.z + side * (lay.halfZ - 0.08);
    addBox(side < 0 ? "Bridge_Stringer_S" : "Bridge_Stringer_N", [lay.east - lay.west + 0.5, 0.08, 0.07], [lay.west - 0.25, lay.deckY - 0.13, z], srgb(HEX.woodDark));
  }

  const railRow = (row: number[][], prefix: string, yLift: number, r: number) => {
    const sorted = [...row].sort((a, b) => a[0]! - b[0]!);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i]!;
      const b = sorted[i + 1]!;
      addRail(`${prefix}_${i}`, [a[0]!, a[1]! + yLift, a[2]!], [b[0]!, b[1]! + yLift, b[2]!], r);
    }
  };

  const south: number[][] = [];
  const north: number[][] = [];
  [lay.z - (lay.halfZ - 0.12), lay.z + (lay.halfZ - 0.12)].forEach((z, zi) => {
    [lay.west, (lay.west + lay.east) / 2, lay.east].forEach((x, xi) => {
      const ground = sampleHeight(x, z);
      const top = lay.deckY + 0.92;
      const h = top - (ground - 0.28);
      const tag = `${zi}${xi}`;
      addBox(`Bridge_Post_${tag}`, [0.1, h, 0.1], [x, ground - 0.28, z], srgb(HEX.wood));
      addBox(`Bridge_Cap_${tag}`, [0.14, 0.045, 0.14], [x, top, z], srgb(HEX.woodDark));
      (zi === 0 ? south : north).push([x, top, z]);
    });
  });
  railRow(south, "Bridge_Rail_S", 0, 0.028);
  railRow(north, "Bridge_Rail_N", 0, 0.028);
  railRow(south, "Bridge_Rail_S_Mid", -0.46, 0.022);
  railRow(north, "Bridge_Rail_N_Mid", -0.46, 0.022);

  group.position.set(lay.pivotX, lay.pivotY, lay.pivotZ);
  group.userData = { pivot: "west abutment, ground contact", deckY: lay.deckY };

  let tris = 0;
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      const t = triCount(m.geometry);
      m.userData = { ...m.userData, tris: t };
      tris += t;
    }
  });
  return { group, layout: lay, tris };
}
