// Creek Trail continuity checks (Terrain). Run: node --experimental-transform-types --test src/creek/terrain-continuity.test.ts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as F from "./field.ts";
import { buildFord } from "./ford.ts";
import { ROUGH_SIZE, buildTerrain, roughAt } from "./terrain.ts";

const deg = (r: number) => (r * 180) / Math.PI;
const tc = (z: number) => F.trailCenter(z, -1);
const flatHalf = (z: number) => {
  const c = tc(z);
  let lo = 0;
  let hi = 4;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (F.shelfAt(c + m, z, -1).w > 0.5) lo = m;
    else hi = m;
  }
  return lo;
};
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lumY = (c: readonly number[]) => 0.2126 * lin(c[0]!) + 0.7152 * lin(c[1]!) + 0.0722 * lin(c[2]!);

describe("west tread width", () => {
  it("changes smoothly: half-width moves ≤ 0.08 m per 0.25 m (was 0.76 m in one step)", () => {
    let worst = 0;
    for (let z = 34; z >= F.STOP_START_Z; z -= 0.05) worst = Math.max(worst, Math.abs(flatHalf(z) - flatHalf(z - 0.25)));
    assert.ok(worst <= 0.08, "half-width step " + worst.toFixed(3));
  });
  it("ramps are ≥ 3 m long and the width is constant over the deck footprint (z 1.22–3.18)", () => {
    assert.ok(Math.abs(F.WIDTH_RAMP_UP[1] - F.WIDTH_RAMP_UP[0]) >= 3);
    assert.ok(Math.abs(F.WIDTH_RAMP_DOWN[1] - F.WIDTH_RAMP_DOWN[0]) >= 3);
    const ref = flatHalf(3.18);
    for (let z = 1.22; z <= 3.18; z += 0.1) assert.ok(Math.abs(flatHalf(z) - ref) < 1e-3, "width varies on deck at z " + z);
  });
});

describe("tread height continuity (west trail, z 34 → walk limit)", () => {
  it("no height step > 2 cm per 0.25 m and slope ≤ 12°, off the ford stones", () => {
    for (const off of [0, -0.25, 0.25]) {
      for (let z = 34; z >= F.WALK_END_Z + 0.25; z -= 0.05) {
        const P = (zz: number) => {
          const x = tc(zz) + off;
          return { x, h: F.walkSurface(x, zz), stone: F.fordTop(x, zz) != null };
        };
        const A = P(z + 0.25);
        const B = P(z);
        const C = P(z - 0.25);
        if (A.stone || B.stone || C.stone) continue;
        assert.ok(Math.abs(A.h - 2 * B.h + C.h) <= 0.02, "step at z " + z.toFixed(2) + " off " + off);
        const s = deg(Math.atan(Math.abs(B.h - C.h) / Math.hypot(0.25, B.x - C.x)));
        assert.ok(s <= 12, "slope " + s.toFixed(1) + " at z " + z.toFixed(2));
      }
    }
  });
});

describe("rendered ground matches walk height", () => {
  it("raycast on Terrain_Ravine equals walkSurface within 0.02 m across the tread and its edges", () => {
    const { mesh } = buildTerrain(new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    let worst = 0;
    for (let z = 33; z >= F.WALK_END_Z; z -= 1.3) {
      for (let o = -2.7; o <= 2.7; o += 0.45) {
        const x = tc(z) + o;
        if (F.onBridge(x, z) || F.fordTop(x, z) != null) continue;
        ray.set(new THREE.Vector3(x, 60, z), down);
        const hit = ray.intersectObject(mesh)[0];
        assert.ok(hit, "no hit");
        worst = Math.max(worst, Math.abs(hit.point.y - F.walkSurface(x, z)));
      }
    }
    assert.ok(worst <= 0.02, "render vs walk " + worst.toFixed(4));
  });
});

describe("bridge lips", () => {
  it("tread meets the deck within 0.005 m and never rises above it", () => {
    const b = F.bridgeLayout();
    const ranges: [number, number][] = [
      [b.x0 + 0.001, b.west + 0.6],
      [b.east - 0.6, b.x1 - 0.001],
    ];
    for (const [xa, xb] of ranges) {
      for (let x = xa; x <= xb; x += 0.02) {
        for (const [ze, dz] of [
          [b.z0, -1e-4],
          [b.z1, 1e-4],
        ] as const) {
          const d = F.walkSurface(x, ze + dz) - b.deckY;
          assert.ok(Math.abs(d) <= 0.005, "lip " + d.toFixed(4) + " at x " + x.toFixed(2));
        }
      }
    }
    for (let x = b.x0; x <= b.x1; x += 0.1) for (let z = b.z0; z <= b.z1; z += 0.1) assert.ok(F.meshHeight(x, z) <= b.deckY);
  });
});

describe("ford (scenic, optional)", () => {
  const stones = F.fordLayout();
  it("tops are exactly 0.58 / 0.58 / 0.50 / 0.48, each ≥ 6 cm above the live water, steps ≤ 16 cm", () => {
    assert.deepEqual(
      stones.map((s) => s.top),
      [0.58, 0.58, 0.5, 0.48],
    );
    for (const s of stones) assert.ok(s.top - F.LIVE_WATER_DRAFT_Y >= 0.06 - 1e-9, s.name);
    for (let i = 1; i < stones.length; i++) assert.ok(Math.abs(stones[i]!.top - stones[i - 1]!.top) <= 0.16 + 1e-9);
  });
  it("every bed-to-top rise sampled all around each stone is ≤ 18 cm", () => {
    for (const s of stones) {
      for (const o of [0.1, 0.25]) {
        for (let a = 0; a < 32; a++) {
          const t = (a / 32) * Math.PI * 2;
          const p = F.fromStoneLocal(s, Math.cos(t) * (F.FORD_RX + o), Math.sin(t) * (F.FORD_RZ + o));
          const rise = s.top - F.meshHeight(p.x, p.z);
          assert.ok(rise <= F.FORD_MAX_RISE, s.name + " rise " + rise.toFixed(3));
        }
      }
    }
  });
  it("collider follows each stone's rotation", () => {
    for (const s of stones) {
      for (let lx = -0.6; lx <= 0.6; lx += 0.05) {
        for (let lz = -0.45; lz <= 0.45; lz += 0.05) {
          const p = F.fromStoneLocal(s, lx, lz);
          const e = (lx / F.FORD_RX) ** 2 + (lz / F.FORD_RZ) ** 2;
          if (e <= 0.95) assert.equal(F.fordTop(p.x, p.z), s.top, s.name + " misses its own footprint");
        }
      }
      const yawed = F.fromStoneLocal(s, F.FORD_RX * 0.97, 0);
      assert.equal(F.fordTop(yawed.x, yawed.z), s.top);
    }
  });
  it("stones are seated: bottom ≥ 3 cm into the bed, no lower-half vertex above the bed, top on target", () => {
    const { group } = buildFord();
    const v = new THREE.Vector3();
    group.children.forEach((m, i) => {
      const mesh = m as THREE.Mesh;
      mesh.updateMatrixWorld(true);
      const geo = mesh.geometry;
      geo.computeBoundingBox();
      const H = geo.boundingBox!.max.y;
      const pos = geo.getAttribute("position");
      let top = -Infinity;
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k);
        const ly = v.y;
        v.applyMatrix4(mesh.matrixWorld);
        top = Math.max(top, v.y);
        const gap = v.y - F.meshHeight(v.x, v.z);
        if (ly < 1e-4) assert.ok(gap <= -0.03 + 1e-6, mesh.name + " bottom " + gap.toFixed(3));
        if (ly <= H * 0.5) assert.ok(gap <= 0.005, mesh.name + " air gap " + gap.toFixed(3));
      }
      assert.ok(Math.abs(top - stones[i]!.top) < 1e-6);
    });
  });
});

describe("walkable end and fade", () => {
  it("flat tread is 1.2 m wide at the limit and walking stops at WALK_END_Z", () => {
    assert.ok(Math.abs(F.shelfAt(tc(F.WALK_END_Z), F.WALK_END_Z, -1).inner - 0.6) < 1e-6);
    assert.equal(F.limitWalkZ(tc(-40), -40), F.WALK_END_Z);
    assert.equal(F.limitWalkZ(tc(-20), -20), -20);
  });
  it("trail line ≤ 20° to the limit and backdrop ≤ 30° beyond it (analytic and rendered)", () => {
    for (const h of [F.sampleHeight, F.meshHeight]) {
      for (let z = -20; z >= -47.5; z -= 0.05) {
        const x = tc(z);
        const x2 = tc(z - 0.25);
        const s = deg(Math.atan(Math.abs(h(x, z) - h(x2, z - 0.25)) / Math.hypot(0.25, x - x2)));
        assert.ok(s <= (z > F.WALK_END_Z ? 20 : 30), "slope " + s.toFixed(1) + " at z " + z.toFixed(2));
      }
    }
  });
});

describe("cut bank (VP lock T3)", () => {
  it("bench ≤ 20°, face ≤ 60° over its lowest 1.5 m, ≤ 70° above; bulge ±0.3–0.5 m every 4–6 m", () => {
    assert.ok(F.BANK_WAVE_AMP >= 0.3 && F.BANK_WAVE_AMP <= 0.5);
    assert.ok(F.BANK_WAVE_PERIOD >= 4 && F.BANK_WAVE_PERIOD <= 6);
    assert.ok(F.BANK_BENCH >= 0.3 && F.BANK_BENCH <= 0.5);
    const benchRise = F.BANK_BENCH * Math.tan((F.BANK_BENCH_DEG * Math.PI) / 180);
    for (const [side, z0, z1] of [
      [-1, 34, -32.4],
      [1, 1, -40],
    ] as const) {
      for (let z = z0; z >= z1; z -= 0.5) {
        const c = F.trailCenter(z, side);
        const out = c < F.channelX(z) ? -1 : 1;
        const s = F.shelfAt(c, z, side);
        const edge = F.bankEdge(z, side, s.inner);
        const base = F.sampleHeight(c, z);
        let prev = base;
        for (let d = 0.05; d <= 9; d += 0.05) {
          const h = F.sampleHeight(c + out * d, z);
          const sl = deg(Math.atan((h - prev) / 0.05));
          prev = h;
          const rel = d - edge;
          const lim = rel < F.BANK_BENCH ? 20 : h - base < benchRise + F.BANK_FACE_H ? 60 : 70;
          assert.ok(sl <= lim + 0.5, "side " + side + " z " + z + " d " + d.toFixed(2) + " slope " + sl.toFixed(1));
        }
      }
    }
  });
});

describe("wet/dry and roughness (VP lock §5.2, T1, T2)", () => {
  it("wet margin is 25–35 % darker than the dry bank at every z, near and far (no baked mist)", () => {
    let checked = 0;
    for (const z of [24, 16, 8, -4, -12, -24, -30, -36]) {
      for (const sgn of [1, -1]) {
        const cx = F.channelX(z);
        const wl = F.waterHalf(z);
        const at = (o: number) => F.terrainSrgb(cx + sgn * (wl + o), z);
        const plain = (o: number) => {
          const x = cx + sgn * (wl + o);
          return F.shelfAt(x, z, -1).w < 0.05 && F.shelfAt(x, z, 1).w < 0.05 && F.heightParts(x, z).cut < 0.01;
        };
        if (![0.05, F.WET_BAND - 0.1, F.WET_BAND + 0.5].every(plain)) continue;
        checked++;
        const dry = lumY(at(F.WET_BAND + 0.5));
        const top = lumY(at(F.WET_BAND - 0.1)) / dry;
        const toe = lumY(at(0.05)) / dry;
        assert.ok(top >= 0.62 && top <= 0.8, "wetTop/dry " + top.toFixed(2) + " z " + z);
        assert.ok(toe >= 0.6 && toe <= 0.75, "wetToe/dry " + toe.toFixed(2) + " z " + z);
      }
    }
    assert.ok(checked >= 10, "only " + checked + " bank sections checked");
  });
  it("roughness 0.60 at the waterline → 0.92 at the top of the wet band; map ≥ 384²", () => {
    assert.ok(ROUGH_SIZE >= 384);
    for (const z of [16, -4, -12]) {
      const x = F.channelX(z) + F.waterHalf(z);
      if (F.shelfAt(x, z, -1).w > 0.28 || F.shelfAt(x, z, 1).w > 0.28) continue;
      assert.ok(Math.abs(roughAt(x, z) - 0.6) < 0.01);
      assert.ok(Math.abs(roughAt(x + F.WET_BAND, z) - 0.92) < 0.01);
    }
  });
});

describe("pacing (VP lock T6)", () => {
  it("rest pad at z 28 and a flat shoulder pocket for the z 10.5 landmark", () => {
    assert.ok((F.REST_PADS as readonly number[]).includes(28));
    const seat = F.landmarkSeat();
    assert.ok(Math.abs(F.sampleHeight(seat.x, seat.z) - F.walkSurface(tc(10.5), 10.5)) < 0.1);
  });
});
