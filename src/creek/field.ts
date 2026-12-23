import { HEX, mix, srgb, vary, type RGB } from "./color";
import { noise2 } from "./noise";

/** Meters. Origin is the ravine floor near the bridge. +Y up, creek runs along Z. */
export const X0 = -36;
export const X1 = 36;
export const Z0 = -48;
export const Z1 = 36;
export const BRIDGE_Z = 2.2;
export const FORD_Z = -20;
export const WATER_Y = 0.2;

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function channelX(z: number): number {
  return 6.5 * Math.sin(z * 0.045 + 0.22) + 2.15 * Math.sin(z * 0.0155 + 2.1);
}

function lateral(z: number, side: 1 | -1): number {
  const tuck = 1 - smoothstep(1, 18, Math.abs(z - BRIDGE_Z));
  let mag = 7.8 - tuck * 2.15;
  if (side < 0) {
    const nearFord = 1 - smoothstep(1.6, 7.5, Math.abs(z - FORD_Z));
    mag -= nearFord * 2.35;
  }
  return side * mag;
}

export function trailCenter(z: number, side: 1 | -1): number {
  return channelX(z) + lateral(z, side);
}

export function trailDeck(z: number): number {
  const d = z - BRIDGE_Z;
  const climb = d >= 0 ? 1.36 + smoothstep(0, 26, d) * 0.62 : 1.36 + smoothstep(0, 22, -d) * 0.28;
  const ford = 1 - smoothstep(3.5, 14, Math.abs(z - FORD_Z));
  return climb * (1 - ford) + (WATER_Y + 0.22) * ford;
}

export function shelfAt(x: number, z: number, side: 1 | -1): { w: number; h: number } {
  const across = Math.abs(x - trailCenter(z, side));
  const wide = side < 0 && (z > 10 || z < 2);
  const radial = 1 - smoothstep(wide ? 2.2 : 1.5, wide ? 3.2 : 2.35, across);
  const along = side < 0 ? smoothstep(-40, -32, z) : smoothstep(14, 1, z);
  return { w: radial * along, h: trailDeck(z) };
}

function baseBank(a: number): number {
  if (a < 2.15) return Math.min(WATER_Y - 0.045, 0.05 + a * 0.03);
  if (a < 4.05) {
    const t = (a - 2.15) / 1.9;
    return 0.14 + t * t * 0.92;
  }
  return 0.98 + (a - 4.05) * 0.56;
}

export function sampleHeight(x: number, z: number): number {
  const a = Math.abs(x - channelX(z));
  let h = baseBank(a);
  if (a < 2.2) h += (noise2(x * 2.1, z * 2.1) - 0.5) * 0.05;
  const rim = smoothstep(9, 18, a);
  h += rim * (2.2 + 1.8 * noise2(x * 0.05 + 3, z * 0.046));
  const far = smoothstep(2, -42, z);
  h += far * (4.4 + 2.5 * Math.sin(x * 0.085 + 0.4)) * smoothstep(3.2, 10, a);
  h += (noise2(x * 0.16, z * 0.16) - 0.5) * 0.35 * smoothstep(4.5, 8, a);

  for (const side of [-1, 1] as const) {
    const s = shelfAt(x, z, side);
    if (s.w > 0) {
      const cut = Math.min(h, s.h);
      h = h * (1 - s.w) + cut * s.w;
    }
  }

  const shelf = Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w);
  if (shelf < 0.55 && a > 2.2) {
    h += (noise2(x * 0.9, z * 0.9) - 0.5) * 0.14 * (1 - shelf);
  }
  return Math.max(0.02, h);
}

export type BridgeLayout = {
  z: number;
  west: number;
  east: number;
  deckY: number;
  halfZ: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  pivotX: number;
  pivotY: number;
  pivotZ: number;
};

export function bridgeLayout(): BridgeLayout {
  const z = BRIDGE_Z;
  const west = trailCenter(z, -1);
  const east = trailCenter(z, 1);
  const deckY = trailDeck(z) + 0.025;
  const halfZ = 0.98;
  return {
    z,
    west,
    east,
    deckY,
    halfZ,
    x0: Math.min(west, east) - 0.2,
    x1: Math.max(west, east) + 0.2,
    z0: z - halfZ,
    z1: z + halfZ,
    pivotX: west,
    pivotY: sampleHeight(west, z),
    pivotZ: z,
  };
}

export function onBridge(x: number, z: number): boolean {
  const b = bridgeLayout();
  return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
}

export type FordStone = {
  name: string;
  x: number;
  z: number;
  ground: number;
  top: number;
  half: number;
  wet: boolean;
};

export function fordLayout(): FordStone[] {
  const z = FORD_Z;
  const x0 = trailCenter(z, -1) + 0.7;
  return [0, 1, 2, 3].map((i) => {
    const x = x0 + i * 1.12;
    const sz = z + (i % 2 === 0 ? 0.22 : -0.28);
    const ground = Math.max(sampleHeight(x, sz), WATER_Y - 0.02);
    return {
      name: `Ford_Stone_${i}`,
      x,
      z: sz,
      ground,
      top: ground + 0.16,
      half: 0.5,
      wet: i >= 2,
    };
  });
}

export function fordTop(x: number, z: number): number | null {
  for (const s of fordLayout()) {
    if (Math.abs(x - s.x) <= s.half && Math.abs(z - s.z) <= s.half * 0.72) return s.top;
  }
  return null;
}

export function walkSurface(x: number, z: number): number {
  if (onBridge(x, z)) return bridgeLayout().deckY;
  const step = fordTop(x, z);
  if (step != null) return step;
  return sampleHeight(x, z);
}

export function terrainSrgb(x: number, z: number): RGB {
  const a = Math.abs(x - channelX(z));
  const shelf = Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w);
  const n = noise2(x * 0.35, z * 0.35);
  const n2 = noise2(x * 1.3 + 4, z * 1.1);
  const gravel = vary(mix(srgb(HEX.gravel), srgb(HEX.gravelDark), n * 0.65), n2, 0.03);
  const wet = vary(mix(srgb(HEX.wet), srgb(HEX.wetEdge), smoothstep(2.2, 3.5, a)), n, 0.03);
  const grass = vary(mix(srgb(HEX.grassDeep), srgb(HEX.grass), n), n2, 0.05);
  let c: RGB;
  if (shelf > 0.78) c = vary(mix(srgb(HEX.trail), srgb(HEX.trailLite), n), n2, 0.03);
  else if (shelf > 0.28) c = vary(srgb(HEX.soil), n, 0.05);
  else if (a < 4.15) {
    const toWet = smoothstep(1.7, 2.35, a);
    const toGrass = smoothstep(3.35, 4.15, a);
    c = mix(mix(gravel, wet, toWet), grass, toGrass);
  } else c = grass;

  const pad = restPad(x, z);
  if (pad > 0 && shelf > 0.62) {
    const across = Math.abs(x - trailCenter(z, -1));
    c = mix(c, srgb(HEX.trailLite), pad * (1 - smoothstep(0.05, 0.95, across)) * 0.32);
    c = mix(c, srgb(HEX.mossTouch), pad * smoothstep(0.75, 1.55, across) * 0.18);
  }

  const far = smoothstep(6, 36, -z);
  const high = smoothstep(6.5, 13, sampleHeight(x, z));
  c = mix(c, srgb(HEX.mist), Math.min(0.7, far * 0.62 + high * 0.3));
  return c;
}

/** Quiet rests on the west trail. Albedo only, not markers. */
function restPad(x: number, z: number): number {
  let w = 0;
  for (const bz of [19.2, -6.8, -26.2]) {
    const along = 1 - smoothstep(0.35, 2.5, Math.abs(z - bz));
    const across = 1 - smoothstep(0.15, 1.65, Math.abs(x - trailCenter(z, -1)));
    w = Math.max(w, along * across);
  }
  return w;
}

export function platePose(): { eye: [number, number, number]; look: [number, number, number] } {
  const z = 20.5;
  const x = trailCenter(z, -1) + 0.65;
  const y = sampleHeight(x, z) + 2.85;
  return {
    eye: [x, y, z],
    look: [channelX(-4) * 0.25, 1.15, -4],
  };
}

export function bendPose(): { eye: [number, number, number]; look: [number, number, number] } {
  const z = -12.4;
  const x = trailCenter(z, -1) + 0.15;
  const y = sampleHeight(x, z) + 1.85;
  const stones = fordLayout();
  const mid = stones[2] ?? stones[1]!;
  return {
    eye: [x, y, z],
    look: [mid.x, mid.top + 0.15, FORD_Z - 0.6],
  };
}

export function walkStart(): { x: number; z: number; yaw: number } {
  const z = 17.5;
  return { x: trailCenter(z, -1), z, yaw: 0 };
}

/**
 * Lateral distance (m) from the channel centre to where the base bank profile meets water level waterY
 * (inverse of baseBank's 2.15-4.05 m segment; noise, shelves and the ford sill ignored). About 2.64 m at
 * WATER_Y 0.20 and 3.16 m at 0.40. Effects water spec v0.1.3: buildWater widens Water_Creek to shoreA(WATER_Y) + 0.10.
 */
export function shoreA(waterY: number): number {
  return 2.15 + 1.9 * Math.sqrt((waterY - 0.14) / 0.92);
}
