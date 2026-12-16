import * as THREE from "three";
import { HEX, mix, srgb, vary } from "./color";
import { fordLayout } from "./field";
import { noise2 } from "./noise";
import { triCount, writeColor } from "./pen";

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
    mesh.position.set(s.x, s.ground, s.z);
    mesh.rotation.y = i * 0.4;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { tris: triCount(geo), pivot: "bottom center, ground contact" };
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
