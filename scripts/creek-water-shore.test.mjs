// Creek water shore width checks (Game Fixer). Effects water spec v0.1.3, QA E-W19 / E-W20 (geometry part).
// Run: node --experimental-transform-types --test scripts/creek-water-shore.test.mjs   (also runs inside npm test)
import { spawnSync } from "node:child_process";
import { register } from "node:module";

// npm test runs scripts/*.test.mjs without --experimental-transform-types, which pen.ts (a parameter
// property) needs. Re-run this file once with that flag, and pass its result through.
if (!process.execArgv.includes("--experimental-transform-types")) {
  const run = spawnSync(
    process.execPath,
    ["--experimental-transform-types", "--test", "--test-reporter=tap", import.meta.filename],
    { stdio: "inherit" },
  );
  process.exit(run.status ?? 1);
}
import { describe, it } from "node:test";
import assert from "node:assert/strict";

// src/creek/*.ts on main import each other without file extensions; let Node resolve "./x" to "./x.ts".
const loader = [
  'import { existsSync } from "node:fs";',
  'import { fileURLToPath } from "node:url";',
  "export async function resolve(spec, ctx, next) {",
  '  if ((spec.startsWith("./") || spec.startsWith("../")) && !/\\.[a-z]+$/i.test(spec)) {',
  "    const base = new URL(spec, ctx.parentURL);",
  '    for (const ext of [".ts", "/index.ts"]) {',
  "      const u = new URL(base.href + ext);",
  "      if (existsSync(fileURLToPath(u))) return next(base.href + ext, ctx);",
  "    }",
  "  }",
  "  return next(spec, ctx);",
  "}",
].join("\n");
register("data:text/javascript," + encodeURIComponent(loader));

const THREE = await import("three");
const F = await import("../src/creek/field.ts");
const T = await import("../src/creek/terrain.ts");

const EPS = 1e-4; // positions are stored as float32

/** Water_Creek rows: z, left and right half-width from the channel centre, and the drawn y. */
function waterRows() {
  const { water } = T.buildTerrain(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const p = water.geometry.getAttribute("position");
  assert.equal(p.count % 2, 0, "2 vertices per row");
  const rows = [];
  for (let i = 0; i < p.count; i += 2) {
    const z = p.getZ(i);
    const cx = F.channelX(z);
    rows.push({ z, left: cx - p.getX(i), right: p.getX(i + 1) - cx, y: p.getY(i) });
  }
  return rows;
}

/** The ribbon half-width before the widening (same formula on main and on Terrain PR #2's waterHalf). */
function oldHalf(z) {
  const pool = 1 - Math.min(1, Math.abs(z - F.FORD_Z) / 6);
  return 2.05 + Math.sin(z * 0.17) * 0.18 + pool * pool * 1.25;
}

describe("shoreA (field.ts)", () => {
  it("inverts baseBank: shoreA(W) is where the bank profile meets W, for W from 0.15 to 1.0", () => {
    for (let w = 0.15; w <= 1.0; w += 0.01) {
      const a = F.shoreA(w);
      // baseBank on 2.15..4.05: 0.14 + ((a - 2.15) / 1.9)^2 * 0.92
      const t = (a - 2.15) / 1.9;
      assert.ok(Math.abs(0.14 + t * t * 0.92 - w) < 1e-9, "shoreA(" + w.toFixed(2) + ") = " + a);
    }
  });
  it("is about 2.64 m at 0.20 and 3.16 m at 0.40", () => {
    assert.ok(Math.abs(F.shoreA(0.2) - 2.635) < 0.001);
    assert.ok(Math.abs(F.shoreA(0.4) - 3.16) < 0.001);
  });
});

describe("buildWater reaches the shoreline (Effects v0.1.3)", () => {
  const rows = waterRows();
  const need = F.shoreA(F.WATER_Y) + 0.1;

  it("every row, both banks: half-width >= shoreA(WATER_Y) + 0.10", () => {
    assert.equal(rows.length, 114);
    for (const r of rows) {
      assert.ok(r.left >= need - EPS, "left half " + r.left.toFixed(3) + " < " + need.toFixed(3) + " at z " + r.z.toFixed(2));
      assert.ok(r.right >= need - EPS, "right half " + r.right.toFixed(3) + " < " + need.toFixed(3) + " at z " + r.z.toFixed(2));
    }
  });

  it("never narrower than the old ribbon (pool rows near the ford keep their width)", () => {
    for (const r of rows) {
      const old = oldHalf(r.z);
      assert.ok(r.left >= old - EPS && r.right >= old - EPS, "narrower than old ribbon at z " + r.z.toFixed(2));
      assert.ok(Math.abs(Math.max(r.left, r.right) - Math.max(old, need)) < EPS, "wider than max(old, shore) at z " + r.z.toFixed(2));
    }
  });

  it("water is still drawn at WATER_Y", () => {
    for (const r of rows) assert.ok(Math.abs(r.y - F.WATER_Y) < EPS);
  });

  it("E-W20 geometry: at stations z 15 (S3), 2.2 (bridge), -3 (seam) and -30 (GD S5), the edge is within 0.15 m of shoreA(WATER_Y)", () => {
    for (const zs of [15, 2.2, -3, -30]) {
      const r = rows.reduce((a, b) => (Math.abs(b.z - zs) < Math.abs(a.z - zs) ? b : a));
      for (const h of [r.left, r.right]) {
        const d = h - F.shoreA(F.WATER_Y);
        assert.ok(Math.abs(d) <= 0.15 + EPS, "edge " + d.toFixed(3) + " m from shoreline at z " + r.z.toFixed(2));
      }
    }
  });
});
