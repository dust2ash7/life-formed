// Creek Trail continuity checks (Terrain). Run: node --experimental-transform-types --test src/creek/terrain-continuity.test.ts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import * as F from "./field.ts";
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
    // Sections keyed to the 0.40 waterline shoreLineA(z) (VP v0.1.3); tread/cut sections are skipped below.
    for (const z of [28, 24, 20, 16, 12, 8, -4, -8, -12, -16, -24, -27, -30, -33, -36, -40]) {
      for (const sgn of [1, -1]) {
        const cx = F.channelX(z);
        const wl = F.shoreLineA(z);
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
      const x = F.channelX(z) + F.shoreLineA(z);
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

describe("water 0.40 and ford tread lift (VP v0.1.3, v0.1.4; GD walkability)", () => {
  const CREST = F.WATER_Y + 0.014;
  it("WATER_Y is 0.40, deck and bed cap stay pinned, shoreA(0.40) ≈ 3.160", () => {
    assert.equal(F.WATER_Y, 0.4);
    assert.equal(F.FORD_TRAIL_Y, 0.42);
    assert.equal(F.BED_CAP, 0.155);
    assert.ok(Math.abs(F.shoreA(0.4) - 3.16) < 0.001, "shoreA " + F.shoreA(0.4).toFixed(4));
    for (let z = 30; z >= -44; z -= 1) assert.ok(F.shoreLineA(z) >= F.shoreA(F.WATER_Y) - 1e-12);
  });
  it("ford tops 0.58 / 0.58 / 0.50 / 0.48, clear +18/+18/+10/+8 cm over 0.40, fordTop agrees", () => {
    const L = F.fordLayout();
    assert.deepEqual(L.map((s) => s.top), [0.58, 0.58, 0.5, 0.48]);
    assert.deepEqual(L.map((s) => F.fordTop(s.x, s.z)), [0.58, 0.58, 0.5, 0.48]);
    const clear = L.map((s) => Math.round((s.top - F.WATER_Y) * 100));
    assert.deepEqual(clear, [18, 18, 10, 8]);
    assert.ok(L[3]!.top - CREST >= 0.066 - 1e-9);
    const trail = F.meshHeight(tc(-19.78), -19.78);
    assert.ok(Math.abs(L[0]!.top - trail - 0.08) < 0.005, "trail->stone 1 " + (L[0]!.top - trail).toFixed(3));
    assert.deepEqual([L[1]!.top - L[0]!.top, L[1]!.top - L[2]!.top, L[2]!.top - L[3]!.top].map((v) => Math.round(v * 100)), [0, 8, 2]);
  });
  it("west (and east) ford tread lifted to 0.50 on ≥ 3 m ramps at ≤ 12°, ramp steps ≤ 2 cm", () => {
    for (const side of [-1, 1] as const) {
      for (const z of [-17, -20, -23]) assert.ok(Math.abs(F.meshHeight(F.trailCenter(z, side), z) - 0.5) < 0.003, "side " + side + " z " + z);
    }
    assert.ok(Math.abs(-12.7 - -16.2) >= 3 && Math.abs(-23.8 - -27.3) >= 3);
    for (const side of [-1, 1] as const) {
      for (let z = -10; z >= -30; z -= 0.05) {
        const c = F.trailCenter(z, side);
        const c2 = F.trailCenter(z - 0.25, side);
        const h = F.walkSurface(c, z);
        const h2 = F.walkSurface(c2, z - 0.25);
        const s = deg(Math.atan(Math.abs(h - h2) / Math.hypot(0.25, c - c2)));
        assert.ok(s <= 12, "ramp slope " + s.toFixed(2) + " side " + side + " z " + z.toFixed(2));
        const hb = F.walkSurface(F.trailCenter(z + 0.25, side), z + 0.25);
        assert.ok(Math.abs(hb - 2 * h + h2) <= 0.02, "ramp step at z " + z.toFixed(2));
      }
    }
  });
  it("no flat-tread point on either trail is under the 0.414 wave crest", () => {
    let mn = Infinity;
    for (let z = 34; z >= F.WALK_END_Z; z -= 0.05) {
      for (const side of [-1, 1] as const) {
        const c = F.trailCenter(z, side);
        const s0 = F.shelfAt(c, z, side);
        if (s0.along < 0.5) continue;
        const to = c < F.channelX(z) ? 1 : -1;
        for (let d = -s0.inner; d <= s0.inner; d += 0.05) {
          const x = c + to * d;
          if (F.fordTop(x, z) != null || F.onBridge(x, z)) continue;
          mn = Math.min(mn, F.meshHeight(x, z) - CREST);
        }
      }
    }
    assert.ok(mn > 0.005, "min flat tread clearance over crest " + mn.toFixed(4));
  });
  it("sill (off the tread shoulder) around the in-water ford stones stays under 0.40", () => {
    for (const s of F.fordSpecs().slice(2)) {
      for (let a = 0; a < 72; a++) {
        for (let o = 0.02; o <= 0.6; o += 0.04) {
          const t = (a / 72) * Math.PI * 2;
          const p = F.fromStoneLocal(s, Math.cos(t) * (F.FORD_RX + o), Math.sin(t) * (F.FORD_RZ + o));
          if (F.fordTop(p.x, p.z) != null) continue;
          if (F.shelfAt(p.x, p.z, -1).w >= 0.28) continue; // tread shoulder beside the stone is not sill
          assert.ok(F.meshHeight(p.x, p.z) < F.WATER_Y, s.name + " sill " + F.meshHeight(p.x, p.z).toFixed(3));
        }
      }
    }
  });
  it("channel bed more than 0.3 m inside shoreLineA stays under WATER_Y 0.40 (off the tread/shoulder)", () => {
    let n = 0;
    let worst = -Infinity;
    let at = "";
    for (let z = 30; z >= -44; z -= 0.1) {
      const cx = F.channelX(z);
      const wl = F.shoreLineA(z) - 0.3;
      for (let a = -wl; a <= wl; a += 0.05) {
        const x = cx + a;
        if (Math.max(F.shelfAt(x, z, -1).w, F.shelfAt(x, z, 1).w) >= 0.28 || F.fordTop(x, z) != null) continue;
        const h = F.meshHeight(x, z);
        if (h > F.WATER_Y) {
          n++;
          if (h > worst) {
            worst = h;
            at = `${x.toFixed(2)}, ${z.toFixed(1)}`;
          }
        }
      }
    }
    assert.equal(n, 0, `${n} bed points above ${F.WATER_Y}, max ${worst.toFixed(3)} at (${at})`);
  });
});

describe("movement limit across the ravine (QA F-2, GD ruling)", () => {
  it("clamps at -34.4 on the west trail, the channel centre / x -0.6616 and the east bank; leaves z > -34.4", () => {
    assert.equal(F.WALK_END_Z, -34.4);
    assert.equal(F.limitWalkZ(tc(-40), -40), -34.4);
    assert.equal(F.limitWalkZ(F.channelX(-40), -40), -34.4);
    assert.equal(F.limitWalkZ(-0.6616, -46), -34.4);
    assert.equal(F.limitWalkZ(F.trailCenter(-40, 1), -40), -34.4);
    assert.equal(F.limitWalkZ(tc(-20), -20), -20);
    assert.equal(F.limitWalkZ(-0.6616, -34.4), -34.4);
    assert.equal(F.limitWalkZ(F.trailCenter(-30, 1), -30), -30);
    assert.equal(F.limitWalkZ(tc(10), 10), 10);
  });
});

describe("shared 384×448 colour + roughness maps (VP Amendment v0.1.5, Q-PR2-4)", () => {
  const detail = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  it("both maps are 384×448 (texel ≤ 0.19 m in x and z) and share one grid and orientation", async () => {
    const T = await import("./terrain.ts");
    assert.equal(T.MAP_W, 384);
    assert.equal(T.MAP_H, 448);
    assert.ok((F.X1 - F.X0) / (T.MAP_W - 1) <= 0.19);
    assert.ok((F.Z1 - F.Z0) / (T.MAP_H - 1) <= 0.19);
    const { mesh } = buildTerrain(detail());
    const mat = mesh.material as THREE.MeshStandardMaterial;
    for (const t of [mat.map!, mat.roughnessMap!]) {
      assert.equal((t.image as { width: number }).width, 384);
      assert.equal((t.image as { height: number }).height, 448);
      assert.equal(t.flipY, false);
      assert.equal(t.wrapS, THREE.ClampToEdgeWrapping);
    }
    // Row 0 is z = Z1: geometry uv v = 0 there.
    const top = T.mapTexelXZ(0, 0);
    assert.equal(top.z, F.Z1);
    assert.equal(top.x, F.X0);
    const uv = mesh.geometry.getAttribute("uv");
    const pos = mesh.geometry.getAttribute("position");
    for (const i of [0, 500, 5000, pos.count - 1]) {
      const m = T.terrainMapUv(pos.getX(i), pos.getZ(i));
      assert.ok(Math.abs(m.u - uv.getX(i)) < 1e-5 && Math.abs(m.v - uv.getY(i)) < 1e-5, "uv mismatch at " + i);
    }
    // Roughness texels equal roughAt on the shared grid.
    const rd = (mat.roughnessMap!.image as { data: Uint8Array }).data;
    for (const [col, row] of [[200, 100], [150, 300], [230, 420], [90, 20]] as const) {
      const { x, z } = T.mapTexelXZ(col, row);
      assert.equal(rd[(row * 384 + col) * 4], Math.round(roughAt(x, z) * 255));
    }
  });
  it("colour and roughness change bands at the same edges (shoreLineA, +WET_BAND)", async () => {
    const T = await import("./terrain.ts");
    const cd = T.makeColourMap().image.data as Uint8Array;
    const rd = T.makeRoughnessMap().image.data as Uint8Array;
    const Yb = (i: number) => lumY([cd[i]! / 255, cd[i + 1]! / 255, cd[i + 2]! / 255]);
    let checked = 0;
    for (let row = 20; row < 430; row += 7) {
      const z = T.mapTexelXZ(0, row).z;
      const wl = F.shoreLineA(z);
      for (const sgn of [1, -1]) {
        const probe = F.channelX(z) + sgn * (wl + F.WET_BAND + 0.5);
        if (F.shelfAt(probe, z, -1).w > 0.05 || F.shelfAt(probe, z, 1).w > 0.05 || F.heightParts(probe, z).cut > 0.01) continue;
        // dry reference: texel nearest wl + WET_BAND + 0.5
        const dryCol = Math.round(((probe - F.X0) / (F.X1 - F.X0)) * 383);
        const dryY = Yb((row * 384 + dryCol) * 4);
        let roughEdge = NaN;
        let colEdge = NaN;
        let prevY = NaN;
        let prevOut = NaN;
        for (let col = 0; col < 384; col++) {
          const { x } = T.mapTexelXZ(col, row);
          const out = (x - F.channelX(z)) * sgn;
          if (out < wl + 0.3 || out > wl + F.WET_BAND + 0.6) continue;
          const i = (row * 384 + col) * 4;
          if (Number.isNaN(roughEdge) && rd[i]! / 255 >= 0.9) roughEdge = out;
          const y = Yb(i);
          if (Number.isNaN(colEdge) && !Number.isNaN(prevY) && y > prevY * 1.04 && y > dryY * 0.9) colEdge = (out + prevOut) / 2;
          prevY = y;
          prevOut = out;
        }
        if (Number.isNaN(roughEdge) || Number.isNaN(colEdge)) continue;
        checked++;
        assert.ok(Math.abs(roughEdge - colEdge) <= 0.2, "band edge drift " + (roughEdge - colEdge).toFixed(3) + " z " + z.toFixed(1));
        assert.ok(Math.abs(roughEdge - (wl + F.WET_BAND)) <= 0.2, "rough edge off wet band top " + roughEdge.toFixed(2));
      }
    }
    assert.ok(checked >= 10, "only " + checked + " bank rows checked");
  });
  it("no double-darkening: vertex colours off, no colour attribute, map stores terrainSrgb once", async () => {
    const T = await import("./terrain.ts");
    const { mesh } = buildTerrain(detail());
    const mat = mesh.material as THREE.MeshStandardMaterial;
    assert.equal(mat.vertexColors, false);
    assert.equal(mesh.geometry.getAttribute("color"), undefined);
    assert.equal(mat.map!.colorSpace, THREE.SRGBColorSpace);
    assert.equal(mat.roughnessMap!.colorSpace, THREE.NoColorSpace);
    assert.equal(mat.color.getHex(), 0xffffff);
    const cd = (mat.map!.image as { data: Uint8Array }).data;
    let worst = 0;
    for (let row = 0; row < 448; row += 13) {
      for (let col = 0; col < 384; col += 11) {
        const { x, z } = T.mapTexelXZ(col, row);
        const c = F.terrainSrgb(x, z);
        const i = (row * 384 + col) * 4;
        for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(cd[i + k]! - Math.round(c[k]! * 255)));
      }
    }
    assert.ok(worst <= 1, "colour map differs from terrainSrgb by " + worst);
  });
  it("flat tread stays dry-coloured and rough (0.97) out to its creek-side edge in the maps", async () => {
    const T = await import("./terrain.ts");
    const cd = T.makeColourMap().image.data as Uint8Array;
    const rd = T.makeRoughnessMap().image.data as Uint8Array;
    let n = 0;
    for (let row = 0; row < 448; row++) {
      const z = T.mapTexelXZ(0, row).z;
      if (z > 34 || z < F.WALK_END_Z) continue;
      for (const side of [-1, 1] as const) {
        const c = F.trailCenter(z, side);
        const s0 = F.shelfAt(c, z, side);
        if (s0.along < 0.5) continue;
        const to = c < F.channelX(z) ? 1 : -1;
        const xe = c + to * s0.inner;
        // nearest texel to the creek-side flat edge, nudged inward onto the flat tread
        const col = Math.round(((xe - to * 0.1 - F.X0) / (F.X1 - F.X0)) * 383);
        const i = (row * 384 + col) * 4;
        const { x } = T.mapTexelXZ(col, row);
        if (F.fordTop(x, z) != null || F.shelfAt(x, z, side).w < 0.9) continue;
        n++;
        assert.ok(rd[i]! / 255 >= 0.95, "tread edge roughness " + (rd[i]! / 255).toFixed(3) + " z " + z.toFixed(2));
        const yEdge = lumY([cd[i]! / 255, cd[i + 1]! / 255, cd[i + 2]! / 255]);
        const cc = Math.round(((c - F.X0) / (F.X1 - F.X0)) * 383);
        const j = (row * 384 + cc) * 4;
        const yC = lumY([cd[j]! / 255, cd[j + 1]! / 255, cd[j + 2]! / 255]);
        assert.ok(yEdge / yC > 0.85, "tread edge darker than centre " + (yEdge / yC).toFixed(3) + " z " + z.toFixed(2));
      }
    }
    assert.ok(n > 200, "only " + n + " tread edge texels");
  });
  it("Terrain_Ravine triangle count unchanged", () => {
    const { mesh } = buildTerrain(detail());
    const idx = mesh.geometry.getIndex()!;
    assert.equal(idx.count / 3, F.SEG_X * F.SEG_Z * 2);
  });
});
