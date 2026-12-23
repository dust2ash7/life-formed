import * as THREE from "three";
import { HEX, mix, srgb, vary, type RGB } from "./color.ts";
import {
  DRY_BAND,
  SEG_X,
  SEG_Z,
  WATER_Y,
  WET_BAND,
  X0,
  X1,
  Z0,
  Z1,
  FORD_Z,
  channelX,
  sampleHeight,
  shelfAt,
  smoothstep,
  terrainSrgb,
  shoreA,
  shoreLineA,
  waterHalf,
} from "./field.ts";
import { noise2 } from "./noise.ts";
import { triCount } from "./pen.ts";

export function makeDetailTexture(): THREE.DataTexture {
  const s = 128;
  const data = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / s;
      const v = y / s;
      const n =
        noise2(Math.cos(u * Math.PI * 2) * 1.3 + 2, Math.sin(v * Math.PI * 2) * 1.3 + 5) * 0.65 +
        noise2(u * 5, v * 5) * 0.35;
      const value = 0.9 + (n - 0.5) * 0.12;
      const byte = Math.max(0, Math.min(255, Math.round(value * 255)));
      const i = (y * s + x) * 4;
      data[i] = byte;
      data[i + 1] = byte;
      data[i + 2] = byte;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, s, s);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  tex.name = "Tex_Detail_Soft";
  return tex;
}

/**
 * Shared terrain map grid (VP Amendment v0.1.5): 384 wide × 448 long, texel 72/383 = 0.188 m in x and
 * 84/447 = 0.188 m in z (≤ 0.19 m). Colour and roughness use this one grid, the PlaneGeometry uv and the
 * band edges in field.ts (shoreLineA, WET_BAND, DRY_BAND), so wet colour and wet shine cannot drift apart.
 */
export const MAP_W = 384;
export const MAP_H = 448;
/** Kept for earlier callers: the map width. */
export const ROUGH_SIZE = MAP_W;

/** World position of texel (col, row). Row 0 = z Z1 (north edge), matching PlaneGeometry uv v = 0 at z Z1. */
export function mapTexelXZ(col: number, row: number): { x: number; z: number } {
  return { x: X0 + (col / (MAP_W - 1)) * (X1 - X0), z: Z1 - (row / (MAP_H - 1)) * (Z1 - Z0) };
}

/** uv of a world position on the terrain maps (same as PlaneGeometry's uv). */
export function terrainMapUv(x: number, z: number): { u: number; v: number } {
  return { u: (x - X0) / (X1 - X0), v: (Z1 - z) / (Z1 - Z0) };
}

/** VP lock §5.2: wet 0.60 at the waterline → 0.92 at the top of the wet band; dry bank 0.92; grass 0.95; tread 0.97. */
export function roughAt(x: number, z: number): number {
  const a = Math.abs(x - channelX(z));
  const shelf = Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w);
  const out = a - shoreLineA(z);
  const wet = 0.6;
  const dry = 0.92;
  const grass = 0.95;
  let r = wet + (dry - wet) * smoothstep(0, WET_BAND, out);
  r += (grass - dry) * smoothstep(WET_BAND + DRY_BAND - 0.15, WET_BAND + DRY_BAND + 0.25, out);
  if (shelf > 0.28) {
    const on = smoothstep(0.28, 0.78, shelf);
    r = r * (1 - on) + 0.97 * on;
  }
  return r;
}

function mapTexture(name: string): { tex: THREE.DataTexture; data: Uint8Array } {
  const data = new Uint8Array(MAP_W * MAP_H * 4);
  const tex = new THREE.DataTexture(data, MAP_W, MAP_H);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  tex.name = name;
  return { tex, data };
}

export function makeRoughnessMap(): THREE.DataTexture {
  const { tex, data } = mapTexture("Tex_Roughness_Terrain");
  tex.colorSpace = THREE.NoColorSpace;
  for (let row = 0; row < MAP_H; row++) {
    for (let col = 0; col < MAP_W; col++) {
      const { x, z } = mapTexelXZ(col, row);
      const byte = Math.round(roughAt(x, z) * 255);
      const i = (row * MAP_W + col) * 4;
      data[i] = byte;
      data[i + 1] = byte;
      data[i + 2] = byte;
      data[i + 3] = 255;
    }
  }
  return tex;
}

/**
 * Per-pixel terrain albedo (VP Amendment v0.1.5): terrainSrgb baked at 384×448, stored as sRGB bytes and
 * decoded by the GPU (SRGBColorSpace), the same sRGB -> linear conversion pen.ts writeColor applied to the
 * vertex colours it replaces. Multiplied once, with vertex colours off.
 */
export function makeColourMap(): THREE.DataTexture {
  const { tex, data } = mapTexture("Tex_Colour_Terrain");
  tex.colorSpace = THREE.SRGBColorSpace;
  for (let row = 0; row < MAP_H; row++) {
    for (let col = 0; col < MAP_W; col++) {
      const { x, z } = mapTexelXZ(col, row);
      const c = terrainSrgb(x, z);
      const i = (row * MAP_W + col) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, Math.round(c[k]! * 255)));
      data[i + 3] = 255;
    }
  }
  return tex;
}

/**
 * Keeps Tex_Detail_Soft (0.9 ± 0.06, repeat 22×26) multiplying the colour map: map = colour × detail.
 */
function applyDetail(mat: THREE.MeshStandardMaterial, detail: THREE.DataTexture) {
  detail.repeat.set(22, 26);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.lfDetail = { value: detail };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nuniform sampler2D lfDetail;")
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
  diffuseColor *= texture2D(map, vMapUv);
#endif
  diffuseColor *= texture2D(lfDetail, vMapUv * vec2(22.0, 26.0));`,
      );
  };
  mat.customProgramCacheKey = () => "lf-terrain-colour-detail";
}

export function buildTerrain(detail: THREE.DataTexture) {
  const geo = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, SEG_X, SEG_Z);
  geo.rotateX(-Math.PI / 2);
  geo.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, sampleHeight(x, z));
  }
  geo.computeVertexNormals();
  // Albedo is per pixel in Tex_Colour_Terrain (VP v0.1.5), not per vertex. No colour attribute is written,
  // and vertex colours stay off so the albedo is applied once.

  const rough = makeRoughnessMap();
  const colour = makeColourMap();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Terrain",
    roughness: 1,
    metalness: 0,
    vertexColors: false,
    map: colour,
    roughnessMap: rough,
  });
  applyDetail(mat, detail);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Terrain_Ravine";
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.userData = { pivot: "world origin, 1 unit = 1 meter", tris: triCount(geo) };

  const water = buildWater();
  const group = new THREE.Group();
  group.name = "Terrain_Set";
  group.add(mesh, water);
  return { group, mesh, water, tris: triCount(geo) + triCount(water.geometry) };
}

function buildWater() {
  const zStart = 30;
  const zEnd = -44;
  const step = 0.65;
  const rows: { l: number[]; r: number[]; c: RGB; lip: RGB }[] = [];
  for (let z = zStart; z >= zEnd; z -= step) {
    const cx = channelX(z);
    const pool = 1 - Math.min(1, Math.abs(z - FORD_Z) / 6);
    const half = waterHalf(z);
    const along = noise2(z * 0.11, 2.2);
    const deepAmt = Math.min(0.82, 0.16 + along * 0.34 + pool * pool * 0.4);
    const body = mix(srgb(HEX.water), srgb(HEX.waterDeep), deepAmt);
    const lip = mix(body, srgb(HEX.water), 0.42);
    rows.push({
      l: [cx - Math.max(half, shoreA(WATER_Y) + 0.1), WATER_Y, z],
      r: [cx + Math.max(half, shoreA(WATER_Y) + 0.1), WATER_Y, z],
      c: body,
      lip,
    });
  }
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const tmp = new THREE.Color();
  rows.forEach((row, i) => {
    for (const p of [row.l, row.r]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      const deep = p === row.l ? row.lip : row.c;
      const tint = vary(deep, noise2(p[0]!, p[2]!), 0.02);
      tmp.setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace);
      col.push(tmp.r, tmp.g, tmp.b);
      uv.push(p === row.l ? 0 : 1, i / rows.length);
    }
    if (i < rows.length - 1) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const base = geo.getAttribute("position").array.slice();
  const mat = new THREE.MeshStandardMaterial({
    name: "Mat_Water",
    roughness: 0.72,
    metalness: 0,
    vertexColors: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Water_Creek";
  mesh.renderOrder = 2;
  mesh.userData = {
    base,
    colors: new Float32Array(col),
    tris: triCount(geo),
    pivot: "creek surface",
  };
  return mesh;
}

export function animateWater(mesh: THREE.Mesh, time: number, still: boolean) {
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  const col = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
  const base = mesh.userData.base as Float32Array;
  const baseC = mesh.userData.colors as Float32Array;
  for (let i = 0; i < pos.count; i++) {
    const z = base[i * 3 + 2]!;
    const x = base[i * 3]!;
    const wave = still ? 0 : Math.sin(z * 0.35 + time * 0.45) * 0.01 + Math.sin(x * 0.55 + time * 0.22) * 0.004;
    pos.setY(i, base[i * 3 + 1]! + wave);
    const breathe = still ? 1 : 1 + Math.sin(z * 0.18 + time * 0.35) * 0.035;
    col.setXYZ(i, baseC[i * 3]! * breathe, baseC[i * 3 + 1]! * breathe, baseC[i * 3 + 2]! * breathe);
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
}
