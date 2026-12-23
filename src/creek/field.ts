import { HEX, mix, srgb, vary, type RGB } from "./color.ts";
import { noise2 } from "./noise.ts";

/** Meters. Origin is the ravine floor near the bridge. +Y up, creek runs along Z. */
export const X0 = -36;
export const X1 = 36;
export const Z0 = -48;
export const Z1 = 36;
export const BRIDGE_Z = 2.2;
export const FORD_Z = -20;
/** Water surface (draft). VP look-lock Amendment v0.1.3: 0.20 -> 0.40, proposed by Effects Director. */
export const WATER_Y = 0.4;
/** Terrain grid (Terrain_Ravine PlaneGeometry segments). Shared so walk height reads the drawn triangles. */
export const SEG_X = 132;
export const SEG_Z = 156;
/** West trail soft stop: tread narrows from here to WALK_END_Z (2 m, draft −Z is downstream). */
export const STOP_START_Z = -32.4;
/** Movement limit on the west bank. Meshes' closing dressing sits here. */
export const WALK_END_Z = -34.4;
/** West-bank shelf fades out over WALK_END_Z → FADE_END_Z (past the limit, ≤ 30° on the old trail line). */
export const FADE_END_Z = -46;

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

/** Ford tread height (was WATER_Y + 0.22 at WATER_Y 0.20). Pinned so raising the water does not lift the trail. */
export const FORD_TRAIL_Y = 0.42;

export function trailDeck(z: number): number {
  const d = z - BRIDGE_Z;
  const climb = d >= 0 ? 1.36 + smoothstep(0, 26, d) * 0.62 : 1.36 + smoothstep(0, 22, -d) * 0.28;
  const ford = 1 - smoothstep(3.5, 14, Math.abs(z - FORD_Z));
  return climb * (1 - ford) + FORD_TRAIL_Y * ford;
}

/**
 * 0 = narrow west tread, 1 = wide. Was a hard boolean switch at z 10 and z 2.
 * Now two 4 m smoothstep ramps, both outside the deck footprint (z 1.22–3.18): 8 → 12 and 1 → −3.
 */
export const WIDTH_RAMP_UP: readonly [number, number] = [8, 12];
export const WIDTH_RAMP_DOWN: readonly [number, number] = [1, -3];
export function westWide(z: number): number {
  return Math.max(smoothstep(WIDTH_RAMP_UP[0], WIDTH_RAMP_UP[1], z), smoothstep(WIDTH_RAMP_DOWN[0], WIDTH_RAMP_DOWN[1], z));
}

/** 0 before the soft stop, 1 at the movement limit. */
export function stopNarrow(z: number): number {
  return smoothstep(STOP_START_Z, WALK_END_Z, z);
}

/** Tread height: trailDeck, lifted to meet the deck within PAD_LIP around the bridge (both trails). */
export function treadHeight(z: number): number {
  const t = trailDeck(z);
  const lift = 1 - smoothstep(0.98 + 0.7, 0.98 + 1.7, Math.abs(z - BRIDGE_Z));
  if (lift <= 0) return t;
  return t + (trailDeck(BRIDGE_Z) + 0.025 - PAD_LIP - t) * lift;
}

export type Shelf = { w: number; h: number; inner: number; outer: number; along: number };

export function shelfAt(x: number, z: number, side: 1 | -1): Shelf {
  const across = Math.abs(x - trailCenter(z, side));
  let inner = 1.5;
  let outer = 2.35;
  let along: number;
  const h = treadHeight(z);
  if (side < 0) {
    const wide = westWide(z);
    inner += 0.7 * wide;
    outer += 0.85 * wide;
    const n = stopNarrow(z);
    // Flat tread narrows to 1.2 m wide at the limit.
    inner += (0.6 - inner) * n;
    outer += (1.2 - outer) * n;
    along = smoothstep(FADE_END_Z, WALK_END_Z, z);
  } else {
    // East tread fades in from z 14; it is fully cut over the deck pad so the east lip meets the deck.
    along = Math.max(smoothstep(14, 1, z), 1 - smoothstep(BRIDGE_Z + 0.98 + 0.7, BRIDGE_Z + 0.98 + 1.7, z));
  }
  const radial = 1 - smoothstep(inner, outer, across);
  return { w: radial * along, h, inner, outer, along };
}

/** Cut-bank profile (VP lock T3): toe bench, ≤ 60° face over its lowest 1.5 m, ≤ 70° above. */
export const BANK_BENCH = 0.4;
export const BANK_BENCH_DEG = 15;
export const BANK_FACE_DEG = 55;
export const BANK_FACE_H = 1.5;
export const BANK_UPPER_DEG = 65;
/** Lateral bulge/notch of the bank line (±0.4 m, one every 5 m along z). */
export const BANK_WAVE_AMP = 0.4;
export const BANK_WAVE_PERIOD = 5;
const TAN = (d: number) => Math.tan((d * Math.PI) / 180);

export function bankProfile(d: number): number {
  if (d <= 0) return 0;
  const bench = Math.min(d, BANK_BENCH) * TAN(BANK_BENCH_DEG);
  if (d <= BANK_BENCH) return bench;
  const faceW = BANK_FACE_H / TAN(BANK_FACE_DEG);
  const e = d - BANK_BENCH;
  if (e <= faceW) return bench + e * TAN(BANK_FACE_DEG);
  return bench + BANK_FACE_H + (e - faceW) * TAN(BANK_UPPER_DEG);
}

/** Where the bench starts, measured from the trail centre on the bank (outer) side. Never inside the flat tread. */
export function bankEdge(z: number, side: 1 | -1, inner: number): number {
  const phase = side < 0 ? 0.0 : 1.7;
  const wave = Math.sin(((z + phase) * Math.PI * 2) / BANK_WAVE_PERIOD);
  const pocket = side < 0 ? LANDMARK_POCKET * (1 - smoothstep(0.4, 1.8, Math.abs(z - LANDMARK_Z))) : 0;
  return inner + BANK_WAVE_AMP + BANK_WAVE_AMP * wave + pocket;
}

/** Far ridge behind the bridge (VP T5): a wider, smoother rise so the 0.55 m grid does not saw the skyline. */
function farRise(x: number, z: number, a: number): number {
  const far = smoothstep(2, -42, z);
  return far * (4.4 + 2.5 * Math.sin(x * 0.085 + 0.4)) * smoothstep(3.2, 15, a);
}

/**
 * Pacing landmark (VP lock T6) at draft z 10.5: the bank steps back 0.5 m to leave a flat shoulder pocket on the
 * outer west side. Meshes dress it (M5c: slab + fern + low shrub, under 0.6 m). Terrain adds no height here.
 */
export const LANDMARK_Z = 10.5;
export const LANDMARK_POCKET = 0.5;
let seatCache: { x: number; z: number } | null = null;
export function landmarkSeat(): { x: number; z: number } {
  if (!seatCache) {
    const c = trailCenter(LANDMARK_Z, -1);
    const s = shelfAt(c, LANDMARK_Z, -1);
    const out = c < channelX(LANDMARK_Z) ? -1 : 1;
    seatCache = { x: c + out * (s.outer + 0.35), z: LANDMARK_Z };
  }
  return seatCache;
}

/** Bed cap (was WATER_Y - 0.045 at WATER_Y 0.20). Pinned so the bed does not follow the water up. */
export const BED_CAP = 0.155;

function baseBank(a: number): number {
  if (a < 2.15) return Math.min(BED_CAP, 0.05 + a * 0.03);
  if (a < 4.05) {
    const t = (a - 2.15) / 1.9;
    return 0.14 + t * t * 0.92;
  }
  return 0.98 + (a - 4.05) * 0.56;
}

/**
 * Lateral distance (m) from the channel centre to where the base bank profile meets water level waterY
 * (inverse of baseBank's 2.15-4.05 m segment; noise, shelves and the ford sill ignored). About 2.64 m at
 * WATER_Y 0.20 and 3.16 m at 0.40. Effects water spec v0.1.3: buildWater widens Water_Creek to shoreA(WATER_Y) + 0.10.
 */
export function shoreA(waterY: number): number {
  return 2.15 + 1.9 * Math.sqrt((waterY - 0.14) / 0.92);
}

/** Waterline for the wet/dry profile: the drawn ribbon edge, or the bank meet at WATER_Y where that is further out. */
export function shoreLineA(z: number): number {
  return Math.max(waterHalf(z), shoreA(WATER_Y));
}

export type HeightParts = { h: number; cut: number };

/** Terrain height plus how deep the trail cut goes at this point (used to colour the cut face as soil). */
export function heightParts(x: number, z: number): HeightParts {
  const a = Math.abs(x - channelX(z));
  let h = baseBank(a);
  if (a < 2.2) h += (noise2(x * 2.1, z * 2.1) - 0.5) * 0.05;
  const rim = smoothstep(9, 18, a);
  h += rim * (2.2 + 1.8 * noise2(x * 0.05 + 3, z * 0.046));
  h += farRise(x, z, a);
  h += (noise2(x * 0.16, z * 0.16) - 0.5) * 0.35 * smoothstep(4.5, 8, a);
  const shelf = Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w);
  if (shelf < 0.55 && a > 2.2) {
    h += (noise2(x * 0.9, z * 0.9) - 0.5) * 0.14 * (1 - shelf);
  }

  let cut = 0;
  const cx = channelX(z);
  for (const side of [-1, 1] as const) {
    const s = shelfAt(x, z, side);
    if (s.along <= 0) continue;
    const c = trailCenter(z, side);
    const out = c < cx ? -1 : 1;
    const d = (x - c) * out;
    let next: number;
    if (d <= 0) {
      // Creek side of the tread: as before, lower ground stays.
      next = h * (1 - s.w) + Math.min(h, s.h) * s.w;
    } else {
      // Bank side: cut down to the tread, bench and face profile.
      const cap = s.h + bankProfile(d - bankEdge(z, side, s.inner));
      next = h * (1 - s.along) + Math.min(h, cap) * s.along;
    }
    cut = Math.max(cut, h - next);
    h = next;
  }

  h = bridgePad(x, z, h);
  h = treadDryLift(x, z, h);
  h = fordApron(x, z, h);
  return { h: Math.max(0.02, h), cut };
}

export function sampleHeight(x: number, z: number): number {
  return heightParts(x, z).h;
}


/**
 * Tread lift (VP Amendment v0.1.4, GD walkability ruling).
 * 1. West ford tread 0.42 -> 0.50 (FORD_TREAD_Y) on a plateau z -16.2..-23.8 with 3.5 m smoothstep ramps, carried
 *    across the flat tread and faded over its creek-side shoulder.
 * 2. Creek-side tread edge and shoulder: the ground is raised to at least SHOULDER_DRY_Y out to SHOULDER_LIP past
 *    the flat-tread edge, so the drawn triangles (0.545 m grid, which cut across the steep shoulder) stay above the
 *    0.414 wave crest on every tread point. Past the lip the lift falls off smoothly to the old ground.
 * The lift fades out toward the ford stones that stand in the water (Ford_Stone_2, Ford_Stone_3) so their sill stays
 * under 0.40. Applied only where the old ground is low (ford, z 0..-5, anywhere else the shoulder is wet).
 * Never lowers ground.
 */
export const WAVE_CREST = WATER_Y + 0.014;
export const FORD_TREAD_Y = 0.5;
export const SHOULDER_DRY_Y = 0.47;
export const SHOULDER_LIP = 0.6;
export const SHOULDER_RUN = 1.2;
/** Lift fades out between these distances (m) outside the footprint of the in-water ford stones. */
const SILL_KEEP_IN = 0.1;
const SILL_KEEP_OUT = 1.2;

function fordPlateau(z: number): number {
  return smoothstep(-12.7, -16.2, z) * (1 - smoothstep(-23.8, -27.3, z));
}

let rawDepth = 0;
function sampleRaw(x: number, z: number): number {
  rawDepth++;
  const h = heightParts(x, z).h;
  rawDepth--;
  return h;
}

/** 0 on and beside the in-water ford stones, 1 away from them. */
function sillKeep(x: number, z: number): number {
  if (Math.abs(z - FORD_Z) > 4) return 1;
  let k = 1;
  const sts = fordSpecs();
  for (const st of sts.slice(2)) {
    // The sill around the in-water stones is kept low on every side.
    k = Math.min(k, smoothstep(SILL_KEEP_IN, SILL_KEEP_OUT, stoneEdgeDist(st, x, z)));
  }
  return k;
}

function treadDryLift(x: number, z: number, h: number): number {
  if (rawDepth > 0) return h;
  if (z > 6 || z < -30) return h;
  const west = trailCenter(z, -1);
  const east = trailCenter(z, 1);
  // Nearest trail decides the side; the east ford tread gets the same 0.50 plateau (crest touches it too).
  const side: 1 | -1 = Math.abs(x - west) <= Math.abs(x - east) ? -1 : 1;
  const c = side < 0 ? west : east;
  const toCreek = c < channelX(z) ? 1 : -1;
  const d = (x - c) * toCreek;
  if (d < -4.5) return h;
  const s = shelfAt(c, z, side);
  if (s.along < 0.5) return h;
  if (side > 0) {
    const ford = fordPlateau(z);
    if (ford <= 0) return h;
    const u = d - s.inner;
    const lat = u <= 0.3 ? 1 : 1 - smoothstep(0.3, 0.3 + SHOULDER_RUN, u);
    // Fade out on the outer (bank) side past the flat tread so the east bank keeps its profile.
    const outFade = d >= -s.inner ? 1 : 1 - smoothstep(s.inner, s.outer, -d);
    if (lat <= 0 || outFade <= 0) return h;
    return Math.max(h, h + Math.max(0, FORD_TREAD_Y - sampleRaw(c, z)) * ford * lat * outFade * bedKeep(x, z));
  }
  const u = d - s.inner;
  const lat = u <= SHOULDER_LIP ? 1 : 1 - smoothstep(SHOULDER_LIP, SHOULDER_LIP + SHOULDER_RUN, u);
  if (lat <= 0) return h;
  const keep = sillKeep(x, z);
  if (keep <= 0) return h;
  let target = h;
  const ford = fordPlateau(z);
  if (ford > 0) target += Math.max(0, FORD_TREAD_Y - sampleRaw(c, z)) * ford * lat;
  if (u > -0.3 && target < SHOULDER_DRY_Y) target += (SHOULDER_DRY_Y - target) * lat;
  return Math.max(h, h + (target - h) * keep * bedKeep(x, z));
}

/** Channel-bed guard (Gate 1): the lift fades to nothing BED_KEEP_IN..BED_KEEP_OUT m inside shoreLineA. */
const BED_KEEP_IN = 0;
const BED_KEEP_OUT = 0.3;
function bedKeep(x: number, z: number): number {
  const inside = shoreLineA(z) - Math.abs(x - channelX(z));
  return 1 - smoothstep(BED_KEEP_IN, BED_KEEP_OUT, inside);
}

/** Bridge approach pads: tread ground meets the deck within PAD_LIP (was a 2.5–5.8 cm lip). */
export const PAD_LIP = 0.003;

type DeckRect = { x0: number; x1: number; z0: number; z1: number; deckY: number };
let deckRectCache: DeckRect | null = null;
function deckRect(): DeckRect {
  if (!deckRectCache) {
    const west = trailCenter(BRIDGE_Z, -1);
    const east = trailCenter(BRIDGE_Z, 1);
    deckRectCache = {
      x0: Math.min(west, east) - 0.2,
      x1: Math.max(west, east) + 0.2,
      z0: BRIDGE_Z - 0.98,
      z1: BRIDGE_Z + 0.98,
      deckY: trailDeck(BRIDGE_Z) + 0.025,
    };
  }
  return deckRectCache;
}

function bridgePad(x: number, z: number, h: number): number {
  const r = deckRect();
  const ox = Math.max(r.x0 - x, x - r.x1, 0);
  const oz = Math.max(r.z0 - z, z - r.z1, 0);
  let w = (1 - smoothstep(0.7, 1.7, ox)) * (1 - smoothstep(0.7, 1.7, oz));
  if (w <= 0) return h;
  // Pads sit on the tread only, so the bank faces beside the abutments keep their profile.
  w *= smoothstep(0.55, 0.95, Math.max(shelfAt(x, z, -1).w, shelfAt(x, z, 1).w));
  const target = r.deckY - PAD_LIP;
  // Only fills low ground at the tread edge up to the pad (never cuts the bank); the creek bed under the deck stays.
  if (h >= target) return h;
  const k = 1 - smoothstep(0.12, 0.25, target - h);
  return h + (target - h) * w * k;
}

/**
 * Ford stones: scenic spot beside the trail (GD v0.2 ruling 6). Tops from VP lock v0.1 §9.1 with amendment v0.1.1 (fourth stone 0.48), draft datum:
 * every top ≥ 6 cm above the live water surface (live −0.435 = draft 0.40), top-to-top steps ≤ 16 cm.
 * XZ and yaw do not depend on the ground.
 */
export const FORD_TOPS = [0.58, 0.58, 0.5, 0.48] as const;
/** Live water surface expressed in the draft datum (GD v0.2: live_y = draft_y − 0.835). */
export const LIVE_WATER_DRAFT_Y = -0.435 + 0.835;
/** Stone bottoms sit this far into the bed (VP T7 / Q4). */
export const FORD_SEAT = 0.03;
/** Max rise from the bed beside a stone to its top (GD threshold 18 cm). */
export const FORD_MAX_RISE = 0.18;
/** Collision footprint semi-axes in the stone's local frame (visible top is 0.48–0.51 × 0.34–0.36). */
export const FORD_RX = 0.48;
export const FORD_RZ = 0.34;

export type FordSpec = { name: string; x: number; z: number; yaw: number; top: number; wet: boolean };
let fordSpecCache: FordSpec[] | null = null;
export function fordSpecs(): FordSpec[] {
  if (!fordSpecCache) {
    const x0 = trailCenter(FORD_Z, -1) + 0.7;
    fordSpecCache = FORD_TOPS.map((top, i) => ({
      name: "Ford_Stone_" + i,
      x: x0 + i * 1.12,
      z: FORD_Z + (i % 2 === 0 ? 0.22 : -0.28),
      yaw: i * 0.4,
      top,
      wet: i >= 2,
    }));
  }
  return fordSpecCache;
}

/** World offset → stone-local XZ (inverse of three.js rotation.y). */
export function toStoneLocal(s: FordSpec, x: number, z: number): { lx: number; lz: number } {
  const dx = x - s.x;
  const dz = z - s.z;
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  return { lx: dx * c - dz * n, lz: dx * n + dz * c };
}

/** Stone-local XZ → world. */
export function fromStoneLocal(s: FordSpec, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(s.yaw);
  const n = Math.sin(s.yaw);
  return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
}

/** Approximate distance (m) outside the stone's footprint ellipse; negative inside. */
export function stoneEdgeDist(s: FordSpec, x: number, z: number): number {
  const { lx, lz } = toStoneLocal(s, x, z);
  const e = Math.hypot(lx / FORD_RX, lz / FORD_RZ);
  return (e - 1) * Math.hypot(lx, lz) / Math.max(e, 1e-6);
}

export const APRON_FULL = 0.6;
export const APRON_TAPER = 0.7;
/** Gravel apron: lifts the bed around each stone to at least top − 0.17 so every bed-to-top rise is ≤ 18 cm. */
function fordApron(x: number, z: number, h0: number): number {
  if (Math.abs(z - FORD_Z) > 3.5) return h0;
  let h = h0;
  for (const s of fordSpecs()) {
    const d = stoneEdgeDist(s, x, z);
    if (d > APRON_FULL + APRON_TAPER) continue;
    const floor = s.top - (FORD_MAX_RISE - 0.01);
    if (floor <= h) continue;
    const w = 1 - smoothstep(APRON_FULL, APRON_FULL + APRON_TAPER, d);
    h += (floor - h) * w;
  }
  if (h <= h0) return h;
  // Never bury a neighbouring stone: right beside a stone the apron stays 1 cm under its top.
  let cap = Infinity;
  for (const s of fordSpecs()) {
    const d = stoneEdgeDist(s, x, z);
    cap = Math.min(cap, s.top - 0.01 + smoothstep(0.2, 0.5, d) * 10);
  }
  return Math.max(h0, Math.min(h, cap));
}

/** Height of the drawn Terrain_Ravine triangles (same grid and diagonal split as PlaneGeometry). */
export function meshHeight(x: number, z: number): number {
  const dx = (X1 - X0) / SEG_X;
  const dz = (Z1 - Z0) / SEG_Z;
  const fx = Math.min(SEG_X - 1e-9, Math.max(0, (x - X0) / dx));
  const fz = Math.min(SEG_Z - 1e-9, Math.max(0, (z - Z0) / dz));
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const u = fx - ix;
  const v = fz - iz;
  const xa = X0 + ix * dx;
  const xb = xa + dx;
  const za = Z0 + iz * dz;
  const zb = za + dz;
  // PlaneGeometry after rotateX(−π/2): row 0 lies at Z0. Quad a=(ix,iz) b=(ix,iz+1) c=(ix+1,iz+1) d=(ix+1,iz),
  // split into triangles a-b-d and b-c-d.
  const ha = sampleHeight(xa, za);
  const hd = sampleHeight(xb, za);
  const hb = sampleHeight(xa, zb);
  const hc = sampleHeight(xb, zb);
  if (u + v <= 1) return ha + (hd - ha) * u + (hb - ha) * v;
  return hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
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

export type FordStone = FordSpec & {
  /** Bed under the stone (rendered mesh), lowest point under its footprint. */
  ground: number;
  half: number;
};

export function fordLayout(): FordStone[] {
  return fordSpecs().map((s) => {
    let ground = Infinity;
    for (let a = 0; a < 16; a++) {
      const t = (a / 16) * Math.PI * 2;
      for (const f of [0, 0.5, 1]) {
        const p = fromStoneLocal(s, Math.cos(t) * FORD_RX * f, Math.sin(t) * FORD_RZ * f);
        ground = Math.min(ground, meshHeight(p.x, p.z));
      }
    }
    return { ...s, ground, half: FORD_RX };
  });
}

/** Top of the stone under (x, z), using each stone's rotated footprint. */
export function fordTop(x: number, z: number): number | null {
  for (const s of fordSpecs()) {
    const { lx, lz } = toStoneLocal(s, x, z);
    if ((lx / FORD_RX) ** 2 + (lz / FORD_RZ) ** 2 <= 1) return s.top;
  }
  return null;
}

/**
 * Movement limit: the walk ends at WALK_END_Z across the whole ravine (west trail, creek bed and east bank),
 * so the creek bed and the east side cannot bypass the closure (QA F-2, GD ruling Dec 23). Walking back
 * (z > WALK_END_Z) is unaffected. Soft stop in front of it.
 */
export function limitWalkZ(_x: number, z: number): number {
  if (z < WALK_END_Z) return WALK_END_Z;
  return z;
}

/** Height the walker stands on. Off the deck and stones this is the drawn terrain, so feet match the mesh. */
export function walkSurface(x: number, z: number): number {
  if (onBridge(x, z)) return bridgeLayout().deckY;
  const step = fordTop(x, z);
  if (step != null) return step;
  return meshHeight(x, z);
}

/** Visible water half-width (Water_Creek ribbon), the waterline for the wet/dry profile. */
export function waterHalf(z: number): number {
  const pool = 1 - Math.min(1, Math.abs(z - FORD_Z) / 6);
  return 2.05 + Math.sin(z * 0.17) * 0.18 + pool * pool * 1.25;
}

/** Wet/dry profile out from the waterline (VP lock §5.2): wet margin, then dry bank, then grass. */
export const WET_BAND = 0.8;
export const DRY_BAND = 1.0;

/** Tread colour stops at the movement limit so nothing past the closure reads as trail. */
function treadShelf(x: number, z: number): number {
  const west = shelfAt(x, z, -1).w * (1 - smoothstep(WALK_END_Z, WALK_END_Z - 1.2, z));
  return Math.max(west, shelfAt(x, z, 1).w);
}

export function terrainSrgb(x: number, z: number): RGB {
  const a = Math.abs(x - channelX(z));
  const shelf = treadShelf(x, z);
  const n = noise2(x * 0.35, z * 0.35);
  const n2 = noise2(x * 1.3 + 4, z * 1.1);
  const wl = shoreLineA(z);
  const grass = vary(mix(srgb(HEX.grassDeep), srgb(HEX.grass), n), n2, 0.05);
  // Under the ribbon: bed colour only. Out of the water: wetToe → wetTop, dryBank, then grass.
  const bed = vary(srgb(HEX.wet), n, 0.03);
  const wetT = smoothstep(0, WET_BAND, a - wl);
  const wetC = vary(mix(srgb(HEX.wetToe), srgb(HEX.wetTop), wetT), n2, 0.015);
  const dry = vary(srgb(HEX.dryBank), n2, 0.02);
  let bank = mix(bed, wetC, smoothstep(-0.12, 0, a - wl));
  bank = mix(bank, dry, smoothstep(WET_BAND - 0.06, WET_BAND + 0.06, a - wl));
  bank = mix(bank, grass, smoothstep(WET_BAND + DRY_BAND - 0.15, WET_BAND + DRY_BAND + 0.25, a - wl));

  let c: RGB;
  if (shelf > 0.78) c = vary(mix(srgb(HEX.trail), srgb(HEX.trailLite), n), n2, 0.03);
  else if (shelf > 0.28) c = vary(srgb(HEX.soil), n, 0.05);
  else c = bank;
  // Cut face and bench beside the tread read as soil.
  const cut = heightParts(x, z).cut;
  if (shelf <= 0.78 && cut > 0.02) c = mix(c, vary(srgb(HEX.soil), n, 0.05), smoothstep(0.02, 0.12, cut));

  const pad = restPad(x, z);
  if (pad > 0 && shelf > 0.62) {
    const across = Math.abs(x - trailCenter(z, -1));
    c = mix(c, srgb(HEX.trailLite), pad * (1 - smoothstep(0.05, 0.95, across)) * 0.32);
    c = mix(c, srgb(HEX.mossTouch), pad * smoothstep(0.75, 1.55, across) * 0.18);
  }
  // No baked mist (VP lock T1): FogExp2 carries the depth.
  return c;
}

/** Rest pads along the west trail (draft z). 28.0 added per VP lock T6. */
export const REST_PADS = [28.0, 19.2, -6.8, -26.2] as const;

/** Quiet rests on the west trail. Albedo only, not markers. */
function restPad(x: number, z: number): number {
  let w = 0;
  for (const bz of REST_PADS) {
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
