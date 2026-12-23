import * as THREE from "three";
import { buildBridge } from "./bridge";
import { buildFord } from "./ford";
import { HEX } from "./color";
import {
  bridgeLayout,
  channelX,
  FORD_Z,
  platePose,
  sampleHeight,
  shelfAt,
  trailCenter,
  walkStart,
  X0,
  X1,
  Z0,
  Z1,
} from "./field";
import { GHOST_SPOTS, buildGhosts } from "./ghosts";
import { buildKeeper, type KeeperHandle } from "./keeper";
import { LIGHTS, paintSky } from "./light";
import { noise2 } from "./noise";
import { buildPropKit, nearRockProto, type Proto, type RockKind } from "./props";
import { animateWater, buildTerrain, makeDetailTexture } from "./terrain";
import { triCount } from "./pen";

export type AssetStat = {
  name: string;
  tris: number;
  copies: number;
  pivot: string;
  set: "Terrain" | "Meshes" | "Characters" | "Markers";
};

export type WorldHandle = {
  scene: THREE.Scene;
  terrainGroup: THREE.Group;
  bridge: THREE.Group;
  ford: THREE.Group;
  props: THREE.Group;
  ghosts: THREE.Group;
  ash: KeeperHandle;
  reed: KeeperHandle;
  studio: THREE.Group;
  studioProps: THREE.Group;
  studioMats: THREE.Group;
  floor: THREE.Mesh;
  sky: THREE.Mesh;
  stats: AssetStat[];
  detail: THREE.DataTexture;
  animateWater: (time: number, still: boolean) => void;
  animateGhosts: (time: number, still: boolean) => void;
  homes: {
    ash: { x: number; y: number; z: number; rot: number };
    reed: { x: number; y: number; z: number; rot: number };
  };
};

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function place(proto: THREE.Mesh, x: number, y: number, z: number, yaw = 0, scale = 1, mat?: THREE.Material) {
  const mesh = new THREE.Mesh(proto.geometry, mat ?? proto.material);
  mesh.name = `${proto.name}_${Math.round(x * 10)}_${Math.round(z * 10)}`;
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  mesh.scale.setScalar(scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { tris: proto.userData.tris, pivot: proto.userData.pivot };
  return mesh;
}

function sink(proto: THREE.Mesh, x: number, z: number, bury = 0.12) {
  if (!proto.geometry.boundingBox) proto.geometry.computeBoundingBox();
  const h = proto.geometry.boundingBox?.max.y ?? 0.4;
  return sampleHeight(x, z) - h * bury;
}

export function createWorld(): WorldHandle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HEX.fog);
  scene.fog = new THREE.FogExp2(new THREE.Color(HEX.fog), 0.019);

  const detail = makeDetailTexture();
  const terrain = buildTerrain(detail);
  const bridge = buildBridge();
  const ford = buildFord();
  const kit = buildPropKit();
  const ash = buildKeeper("ash");
  const reed = buildKeeper("reed");

  const props = new THREE.Group();
  props.name = "Props";

  const rockByName = Object.fromEntries(kit.rocks.map((r) => [r.name, r.mesh])) as Record<string, THREE.Mesh>;
  const heroes: { kind: string; x: number; z: number; yaw: number; wet?: boolean; scale?: number; extraSink?: number }[] = [
    { kind: "Rock_Slab", x: trailCenter(16, -1) - 2.15, z: 16.2, yaw: 0.4 },
    { kind: "Rock_Boulder", x: channelX(7.5) + 4.4, z: 7.4, yaw: 1.1 },
    { kind: "Rock_Wedge", x: channelX(4.2) + 2.5, z: 4.1, yaw: 0.6, wet: true },
    { kind: "Rock_Sentinel", x: trailCenter(-1, -1) - 3.4, z: -1.2, yaw: 0.2 },
    { kind: "Rock_Split", x: trailCenter(-8, 1) + 1.6, z: -8.4, yaw: 2.1 },
    { kind: "Rock_Slab", x: trailCenter(6.5, -1) - 1.7, z: 6.2, yaw: -0.5, scale: 0.75 },
    // VP PR #1 review C1: moved 1.80 m west (x -7.551 -> -9.351), z, scale and yaw unchanged.
    { kind: "Rock_Boulder", x: channelX(-16) - 8.3, z: -16, yaw: 0.8, scale: 1.15 },
    // VP M5a + Terrain review: off the flat tread onto the west shoulder bench at z -9.5 (inner edge 2.38 m
    // off the trail centre), still out of the Bend frame. extraSink closes the 3 cm rim gap on the bench slope.
    { kind: "Rock_Slab", x: trailCenter(-9.5, -1) - 3.25, z: -9.5, yaw: 1.92, scale: 0.72, extraSink: 0.035 },
    { kind: "Rock_Wedge", x: channelX(-14) - 2.7, z: -14.2, yaw: -0.5, wet: true, scale: 0.82 },
    // VP M5b + Terrain review: the old spot (trail - 3.3, z -19.6) is on Terrain PR #2's cut-bank face.
    // Moved onto the west bench at trail - 2.75 m, z -19.0, long axis along the trail.
    { kind: "Rock_Sentinel", x: trailCenter(-19, -1) - 2.75, z: -19.0, yaw: 1.72, scale: 0.85 },
    // VP M5c + Terrain review: landmark slab moved into Terrain's shoulder pocket at (-3.97, 10.5), off the tread.
    { kind: "Rock_Slab", x: -3.97, z: 10.5, yaw: 1.56, scale: 0.8 },
    // VP M5d + GD ruling: closure boulder at the movement limit, walker-side face on draft z -34.4,
    // turned across the tread and scaled 1.05 so it spans the tread and both shoulders.
    { kind: "Rock_Boulder", x: trailCenter(-34.4, -1), z: -35.411, yaw: Math.PI / 2, scale: 1.05 },
    { kind: "Rock_River", x: channelX(FORD_Z) + 0.35, z: FORD_Z - 0.8, yaw: 1.2, wet: true, scale: 1.05 },
    { kind: "Rock_River", x: channelX(FORD_Z) - 0.7, z: FORD_Z + 1.1, yaw: 0.4, wet: true, scale: 0.8 },
    { kind: "Rock_River", x: trailCenter(19.2, -1) - 1.65, z: 19.35, yaw: 0.4, scale: 1.15 },
    { kind: "Rock_River", x: trailCenter(19.2, -1) - 2.05, z: 18.7, yaw: 1.2, scale: 0.82 },
    { kind: "Rock_Wedge", x: trailCenter(-6.8, -1) - 1.55, z: -6.55, yaw: 0.35, scale: 0.55 },
    { kind: "Rock_River", x: trailCenter(-6.8, -1) - 1.95, z: -7.15, yaw: 0.9, scale: 1 },
    { kind: "Rock_River", x: trailCenter(-26.2, -1) - 1.5, z: -25.9, yaw: 0.25, scale: 1.1 },
    { kind: "Rock_River", x: trailCenter(-26.2, -1) - 1.9, z: -26.55, yaw: 1.05, scale: 0.78 },
    // VP Amendment v0.1.8 (QA F-2): low channel cobbles by the inner banks, tops <= 0.45 m above WATER_Y 0.40,
    // centre ribbon open. Dry base; none is wet-flagged (Effects feather budget 11 of 12 used).
    { kind: "Rock_River", x: -6.3, z: -34.25, yaw: 0.7, scale: 1.6 },
    { kind: "Rock_River", x: -5.8, z: -34.95, yaw: 0.3, scale: 1.45 },
    { kind: "Rock_River", x: -5.95, z: -34.6, yaw: 2.2, scale: 1.3 },
    { kind: "Rock_River", x: -2.0, z: -34.1, yaw: 1.4, scale: 1.5 },
    { kind: "Rock_River", x: -2.35, z: -34.75, yaw: 1.1, scale: 1.4 },
    { kind: "Rock_River", x: -1.9, z: -35.2, yaw: 0.2, scale: 1.35 },
    // VP Amendment v0.1.8 (QA F-2): east-bank low rocks stepping up the slope across the bypass line.
    { kind: "Rock_Split", x: 0.1, z: -34.3, yaw: 0.5, scale: 0.7 },
    { kind: "Rock_Boulder", x: 2.4, z: -34.75, yaw: 1.9, scale: 0.65 },
    { kind: "Rock_Split", x: 4.1, z: -34.2, yaw: 2.6, scale: 0.6 },
  ];
  const rng = rand(11);
  for (let i = 0; i < 3; i++) {
    const z = 11 + i * 1.4;
    heroes.push({
      kind: "Rock_River",
      x: channelX(z) + (i - 1) * 0.55,
      z,
      yaw: rng() * 6,
      wet: true,
      scale: 0.85 + rng() * 0.4,
    });
  }
  // VP M4: raise detail 2 -> 3 on Rock_Boulder, Rock_Slab and Rock_Sentinel within 6 m of a camera station.
  const STATION_EYES: [number, number][] = [
    [0.187, 20.5], // S1 Plate
    [4.454, 34], // S0 wide
    [-0.491, 13.293], // S2 approach
    [2.024, -6], // S2b bridge hero
    [6.627, 15], // S3 ravine
    [-7.553, -12.4], // S4 Bend
    [-1.83, 0.953], // S5 seam
    [-10.672, -23.741], // S6 fade
    [-11.533, -30], // S6b look-back
    [3.102, 10.6], // C1 wet bank
    [-7.939, -17.38], // C2 ford
    [3.166, 6.2], // C3 wet rock
  ];
  const NEAR_KINDS = new Set(["Rock_Boulder", "Rock_Slab", "Rock_Sentinel"]);
  const nearProtos = new Map<string, THREE.Mesh>();
  const nearStation = (x: number, z: number) =>
    STATION_EYES.some(([ex, ez]) => Math.hypot(ex - x, ez - z) <= 6);
  for (const h of heroes) {
    let src = rockByName[h.kind]!;
    if (NEAR_KINDS.has(h.kind) && nearStation(h.x, h.z)) {
      if (!nearProtos.has(h.kind)) nearProtos.set(h.kind, nearRockProto(h.kind as RockKind, src).mesh);
      src = nearProtos.get(h.kind)!;
    }
    // VP PR #1 review C3: the 7 wet:true rocks use the dry base material; wet:true stays as the Effects mask hook.
    const mesh = place(src, h.x, 0, h.z, h.yaw, h.scale ?? 1, kit.mats.dry);
    mesh.position.y = sink(src, h.x, h.z, 0.12 * Math.max(1, h.scale ?? 1)) - (h.extraSink ?? 0);
    mesh.userData.detail = src === rockByName[h.kind] ? 2 : 3;
    if (h.wet) mesh.userData.wet = true; // Effects wet-band mask hook (VP Amendment v0.1.2)
    props.add(mesh);
  }

  const grass = kit.plants.find((p) => p.name === "Plant_Grass")!;
  const reedP = kit.plants.find((p) => p.name === "Plant_Reed")!;
  const fern = kit.plants.find((p) => p.name === "Plant_Fern")!;
  const shrub = kit.plants.find((p) => p.name === "Plant_Shrub")!;

  const grassCount = 70;
  const grassMesh = new THREE.InstancedMesh(grass.mesh.geometry, grass.mesh.material, grassCount);
  grassMesh.name = "Plant_Grass_Field";
  grassMesh.userData = { tris: grass.tris, copies: grassCount, pivot: "ground contact" };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let gi = 0;
  const gRand = rand(29);
  for (let n = 0; n < 400 && gi < grassCount; n++) {
    const z = Z1 - 6 - gRand() * (Z1 - Z0 - 10);
    const x = X0 + 4 + gRand() * (X1 - X0 - 8);
    const shelf = Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w);
    const a = Math.abs(x - channelX(z));
    if (shelf > 0.45 || a < 2.3) continue;
    q.setFromAxisAngle(up, gRand() * Math.PI * 2);
    const sc = 0.75 + gRand() * 0.7;
    s.set(sc, 0.85 + gRand() * 0.5, sc);
    p.set(x, sampleHeight(x, z), z);
    grassMesh.setMatrixAt(gi, m4.compose(p, q, s));
    gi++;
  }
  grassMesh.count = gi;
  grassMesh.instanceMatrix.needsUpdate = true;
  props.add(grassMesh);

  let reeds = 0;
  for (let z = 26; z > -28; z -= 3.1) {
    if (Math.abs(z - bridgeLayout().z) < 2.4 || Math.abs(z - FORD_Z) < 2.2) continue;
    for (const side of [-1, 1] as const) {
      const x = channelX(z) + side * (2.45 + noise2(z, side) * 0.35);
      if (Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w) > 0.35) continue;
      const mesh = place(reedP.mesh, x, sampleHeight(x, z), z, noise2(z, 4) * 3, 0.85 + noise2(z, 6) * 0.35);
      mesh.castShadow = false;
      props.add(mesh);
      reeds++;
    }
  }

  const fernSpots: [number, number][] = [
    [trailCenter(14, -1) - 1.5, 14],
    [trailCenter(10, -1) - 1.35, 10.2],
    [channelX(0.5) + 3.3, 0.4],
    [trailCenter(-6, 1) + 1.4, -6],
    [trailCenter(-11, -1) - 1.25, -11],
    [trailCenter(FORD_Z, -1) - 1.35, FORD_Z + 1.6],
    [trailCenter(-28, -1) - 1.2, -28],
    [trailCenter(-6.8, -1) - 1.15, -6.9],
    // VP M5c + Terrain review: landmark fern beside the pocket slab, off the tread.
    [-3.4, 11.8],
  ];
  for (const [x, z] of fernSpots) {
    props.add(place(fern.mesh, x, sampleHeight(x, z), z, x * 0.2, 1));
  }

  const shrubSpots: [number, number, number][] = [
    [trailCenter(22, -1) - 2.4, 22, 1.05],
    [channelX(11) + 5.2, 11, 0.9],
    [channelX(-18) - 7, -18, 1.25],
    [trailCenter(-18, -1) - 1.55, -18.2, 0.82],
    [trailCenter(-30, -1) - 1.4, -30, 0.9],
    // VP M5c + Terrain review: low shrub beside the pocket landmark, off the tread.
    [-3.3, 12.0, 0.7],
    // VP M5d + GD ruling: closure shrubs moved with the closure to flat west-shoulder ground
    // just upstream of the limit (the creek-side shoulder is not flat).
    [trailCenter(-33.8, -1) - 1.3, -33.8, 1.2],
    [trailCenter(-33.4, -1) - 1.4, -33.4, 1.2],
    // VP Amendment v0.1.8 (QA F-2): east-bank shrubs stepping asymmetrically up the slope.
    [0.9, -34.85, 0.8],
    [3.2, -34.05, 0.95],
    [4.8, -34.7, 0.75],
  ];
  for (const [x, z, sc] of shrubSpots) {
    const mesh = place(shrub.mesh, x, sampleHeight(x, z) - 0.02, z, z * 0.15, sc);
    props.add(mesh);
  }

  // VP Amendment v0.1.8 (QA F-2): light channel / east-bank screen across draft z -34.4, Option A.
  // Channel: reed clumps by both inner banks and low cobbles, staggered in z; centre water ribbon left open.
  const screenReeds: [number, number, number][] = [
    [-6.95, -34.05, 1.0],
    [-6.6, -34.35, 0.85],
    [-7.05, -34.6, 0.95],
    [-6.7, -35.0, 0.9],
    [-6.35, -35.2, 0.8],
    [-1.3, -34.2, 0.95],
    [-1.6, -34.5, 0.85],
    [-1.2, -34.8, 1.0],
    [-1.55, -35.15, 0.9],
  ];
  for (const [x, z, sc] of screenReeds) {
    const mesh = place(reedP.mesh, x, sampleHeight(x, z) - 0.02, z, noise2(z, x) * 3, sc);
    mesh.castShadow = false;
    props.add(mesh);
    reeds++;
  }

  const az = 8.2;
  const ax = trailCenter(az, -1) + 0.95;
  ash.group.position.set(ax, sampleHeight(ax, az), az);
  ash.group.rotation.y = Math.PI;
  const rz = -2.2;
  const rx = trailCenter(rz, 1) - 0.4;
  reed.group.position.set(rx, sampleHeight(rx, rz), rz);
  reed.group.rotation.y = 0;

  const ghosts = buildGhosts();

  const skyGeo = new THREE.SphereGeometry(190, 20, 12);
  const skyPos = skyGeo.getAttribute("position");
  skyGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(skyPos.count * 3), 3));
  const sky = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ name: "Mat_Sky", vertexColors: true, side: THREE.BackSide, fog: false }),
  );
  sky.name = "Sky";
  sky.frustumCulled = false;
  const noon = LIGHTS[1]!;
  paintSky(sky, noon.skyTop, noon.skyHorizon);

  const studio = new THREE.Group();
  studio.name = "Studio";
  studio.position.set(0, -40, 0);
  studio.visible = false;
  const studioProps = new THREE.Group();
  studioProps.name = "Studio_Props";
  const studioMats = new THREE.Group();
  studioMats.name = "Studio_Materials";
  studio.add(studioProps, studioMats);
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 48),
    new THREE.MeshStandardMaterial({ name: "Mat_StudioFloor", color: new THREE.Color(HEX.paper), roughness: 1, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = "Studio_Floor";
  studio.add(floor);

  const layoutProto = (items: Proto[], z: number) => {
    items.forEach((item, i) => {
      const slot = new THREE.Group();
      slot.position.set((i - (items.length - 1) / 2) * 1.8, 0, z);
      item.mesh.position.set(0, 0, 0);
      slot.add(item.mesh);
      studioProps.add(slot);
    });
  };
  layoutProto(kit.rocks, 0.4);
  layoutProto(
    kit.plants.filter((p) => p.name !== "Plant_Grass"),
    -1.6,
  );
  const grassSlot = new THREE.Group();
  grassSlot.position.set(0, 0, -2.7);
  grassSlot.add(grass.mesh);
  studioProps.add(grassSlot);

  const swatches: [string, string, number][] = [
    ["Swatch_Trail", HEX.trail, 0.94],
    ["Swatch_Soil", HEX.soil, 0.92],
    ["Swatch_Gravel", HEX.gravel, 0.9],
    ["Swatch_Wet", HEX.wet, 0.66],
    ["Swatch_Moss", HEX.moss, 1],
    ["Swatch_Wood", HEX.wood, 0.84],
    ["Swatch_Water", HEX.water, 0.72],
    ["Swatch_Skin", HEX.skin, 0.74],
    ["Swatch_Jacket", HEX.jacket, 0.91],
    ["Swatch_Coat", HEX.coat, 0.91],
    ["Swatch_Hair", HEX.hair, 0.95],
  ];
  swatches.forEach((s, i) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 24, 16),
      new THREE.MeshStandardMaterial({ name: `Mat_${s[0]}`, color: new THREE.Color(s[1]), roughness: s[2], metalness: 0 }),
    );
    mesh.name = s[0];
    mesh.position.set((i - (swatches.length - 1) / 2) * 0.72, 0.28, 0);
    mesh.castShadow = true;
    studioMats.add(mesh);
  });

  scene.add(sky, terrain.group, bridge.group, ford.group, props, ghosts.group, ash.group, reed.group, studio);

  const stats: AssetStat[] = [
    { name: "Terrain_Ravine", tris: triCount(terrain.mesh.geometry), copies: 1, pivot: "world origin, meters", set: "Terrain" },
    { name: "Water_Creek", tris: triCount(terrain.water.geometry), copies: 1, pivot: "creek surface", set: "Terrain" },
    { name: "Bridge_Plank", tris: bridge.tris, copies: 1, pivot: "west abutment ground", set: "Meshes" },
    { name: "Ford_Stone", tris: Math.round(ford.tris / ford.stones.length), copies: ford.stones.length, pivot: "bottom center", set: "Meshes" },
    ...kit.rocks.map((r) => ({
      name: r.name,
      tris: r.tris,
      copies: heroes.filter((h) => h.kind === r.name).length,
      pivot: "bottom center",
      set: "Meshes" as const,
    })),
    { name: "Plant_Grass", tris: grass.tris, copies: gi, pivot: "ground contact", set: "Meshes" },
    { name: "Plant_Reed", tris: reedP.tris, copies: reeds, pivot: "ground contact", set: "Meshes" },
    { name: "Plant_Fern", tris: fern.tris, copies: fernSpots.length, pivot: "ground contact", set: "Meshes" },
    { name: "Plant_Shrub", tris: shrub.tris, copies: shrubSpots.length, pivot: "ground contact", set: "Meshes" },
    { name: "Keeper_Ash", tris: ash.tris, copies: 1, pivot: "feet", set: "Characters" },
    { name: "Keeper_Reed", tris: reed.tris, copies: 1, pivot: "feet", set: "Characters" },
    { name: "Ghost_Marker", tris: Math.round(ghosts.tris / GHOST_SPOTS.length), copies: GHOST_SPOTS.length, pivot: "trail shoulder", set: "Markers" },
  ];

  return {
    scene,
    terrainGroup: terrain.group,
    bridge: bridge.group,
    ford: ford.group,
    props,
    ghosts: ghosts.group,
    ash,
    reed,
    studio,
    studioProps,
    studioMats,
    floor,
    sky,
    stats,
    detail,
    animateWater: (time, still) => animateWater(terrain.water, time, still),
    animateGhosts: (time, still) => ghosts.animate(time, still),
    homes: {
      ash: { x: ax, y: sampleHeight(ax, az), z: az, rot: Math.PI },
      reed: { x: rx, y: sampleHeight(rx, rz), z: rz, rot: 0 },
    },
  };
}

export { platePose, walkStart };
