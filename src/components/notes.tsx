import { useEffect, useRef } from "react";
import { SHEETS } from "@/creek/keeper";
import { X0, X1, Z0, Z1, FORD_Z, bridgeLayout, channelX, fordLayout, platePose, terrainSrgb, trailCenter } from "@/creek/field";
import type { AssetStat } from "@/creek/world";
import { LIGHTS } from "@/creek/light";

export type DraftApi = {
  exportTerrain: () => Promise<void>;
  exportBridge: () => Promise<void>;
  exportProps: () => Promise<void>;
  exportKeeper: (id: "ash" | "reed") => Promise<void>;
  exportGhosts: () => Promise<void>;
  exportFord: () => Promise<void>;
  exportDressing: () => Promise<void>;
  downloadHeightmap: () => void;
};

const MATERIALS: { name: string; rough: string; metal: string; albedo: string }[] = [
  { name: "Terrain", rough: "0.70–0.97", metal: "0", albedo: "Vertex color. Pale trail, soil cut, light gravel, green-gray wet margin, grass. Three quiet rests lighten the tread." },
  { name: "Water", rough: "0.72", metal: "0", albedo: "Creek green-gray. Deeper along the middle and in the ford pool. Lighter at the lip. Opacity 0.88. No reflection." },
  { name: "Rock dry", rough: "0.93", metal: "0", albedo: "Gray-tan stone, moss at the contact." },
  { name: "Rock wet", rough: "0.64", metal: "0", albedo: "Same stone, cool damp tint. Not black, not glossy." },
  { name: "Ford dry", rough: "0.94", metal: "0", albedo: "Gravel stepping stones. Lighter on the tread." },
  { name: "Ford wet", rough: "0.66", metal: "0", albedo: "Last two stones. Cool green-gray, still matte." },
  { name: "Wood", rough: "0.84", metal: "0", albedo: "Weathered gray-brown. Lighter where the plank top catches light." },
  { name: "Foliage", rough: "1.00", metal: "0", albedo: "Moss and grass. Double-sided blades." },
  { name: "Skin", rough: "0.74", metal: "0", albedo: "Warm matte. Softer than cloth, still not plastic." },
  { name: "Cloth", rough: "0.91", metal: "0", albedo: "Jacket, coat, sleeves, trousers. Matte." },
  { name: "Hair", rough: "0.95", metal: "0", albedo: "Ink-brown. Cap, bun or fall." },
  { name: "Leather", rough: "0.80", metal: "0", albedo: "Boots, scarf, satchel. Matte, a touch softer than cloth." },
  { name: "Ghost", rough: "0.72", metal: "0", albedo: "Dawn amber #D4A574 only. Soft mark on the trail shoulder. Never on ground albedo." },
];

function PlanCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.createImageData(w, h);
    for (let j = 0; j < h; j++) {
      const z = Z1 - (j / (h - 1)) * (Z1 - Z0);
      for (let i = 0; i < w; i++) {
        const x = X0 + (i / (w - 1)) * (X1 - X0);
        const c = terrainSrgb(x, z);
        const o = (j * w + i) * 4;
        img.data[o] = Math.round(c[0] * 255);
        img.data[o + 1] = Math.round(c[1] * 255);
        img.data[o + 2] = Math.round(c[2] * 255);
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const to = (x: number, z: number) => ({
      px: ((x - X0) / (X1 - X0)) * w,
      py: ((Z1 - z) / (Z1 - Z0)) * h,
    });
    ctx.strokeStyle = "#17201a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let z = Z1; z >= Z0; z -= 1.2) {
      const p = to(channelX(z), z);
      if (z === Z1) ctx.moveTo(p.px, p.py);
      else ctx.lineTo(p.px, p.py);
    }
    ctx.stroke();
    ctx.strokeStyle = "#c4845c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let z = 28; z >= -36; z -= 1) {
      const p = to(trailCenter(z, -1), z);
      if (z === 28) ctx.moveTo(p.px, p.py);
      else ctx.lineTo(p.px, p.py);
    }
    ctx.stroke();
    ctx.fillStyle = "#D4A574";
    for (const z of [16.2, 5.2, -11, FORD_Z + 2.2]) {
      const p = to(trailCenter(z, -1) - 0.85, z);
      ctx.beginPath();
      ctx.arc(p.px, p.py, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#8f867c";
    for (const s of fordLayout()) {
      const p = to(s.x, s.z);
      ctx.fillRect(p.px - 2.2, p.py - 1.5, 4.4, 3);
    }
    const lay = bridgeLayout();
    const a = to(lay.west, lay.z);
    const b = to(lay.east, lay.z);
    ctx.strokeStyle = "#6e5c4c";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.stroke();
    const eye = platePose().eye;
    const cam = to(eye[0], eye[2]);
    ctx.fillStyle = "#17201a";
    ctx.beginPath();
    ctx.arc(cam.px, cam.py, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }, []);
  return <canvas ref={ref} width={280} height={360} className="h-auto w-full rounded-xl" />;
}

function Proportion() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {SHEETS.map((s) => {
        const units = [s.height, s.shoulder, s.hip, s.knee, s.hem];
        const labels = ["Height", "Shoulder", "Hip", "Knee", "Hem"];
        return (
          <figure key={s.id} className="rounded-xl bg-mist/40 p-3">
            <figcaption className="font-display text-lg text-ink">
              {s.name}
              <span className="mt-1 block font-sans text-sm text-moss">
                {s.height.toFixed(2)} m · {s.heads.toFixed(1)} heads
              </span>
            </figcaption>
            <svg viewBox="0 0 160 120" className="mt-2 h-28 w-full" role="img" aria-label={`${s.name} proportions`}>
              {units.map((v, i) => {
                const y = 8 + i * 22;
                const width = (v / s.height) * 120;
                return (
                  <g key={labels[i]}>
                    <rect x="0" y={y} width={width} height="12" rx="2" className={i === 4 ? "fill-clay" : i === 0 ? "fill-moss" : "fill-ink"} opacity={i === 0 ? 1 : 0.75} />
                    <text x="0" y={y - 1} className="fill-ink" fontSize="7">
                      {labels[i]} {v.toFixed(2)} m
                    </text>
                  </g>
                );
              })}
            </svg>
            <p className="text-sm text-moss">{s.silhouette}</p>
          </figure>
        );
      })}
    </div>
  );
}

export function Notes({
  stats,
  api,
  picked,
}: {
  stats: AssetStat[];
  api: DraftApi | null;
  picked: string | null;
}) {
  const total = stats.reduce((sum, s) => sum + s.tris * Math.max(1, s.copies), 0);
  return (
    <div className="flex flex-col gap-6 p-4 pb-10 text-ink">
      <header>
        <p className="font-display text-2xl leading-tight">Field notes</p>
        <p className="mt-1 text-sm text-moss">Handoff draft. One meter per unit. Not finished paint.</p>
        {picked ? <p className="mt-2 text-sm">Selected · {picked}</p> : null}
      </header>

      <section>
        <h2 className="font-display text-lg">Plan</h2>
        <p className="mb-2 text-sm text-moss">Color is the terrain albedo. Ink is the creek. Clay is the west trail, continued through the ford. Brown is the plank bridge. Small gray blocks are the stepping stones. Amber dots are the four ghosts. The ink dot is the plate camera.</p>
        <PlanCanvas />
      </section>

      <section>
        <h2 className="font-display text-lg">Package</h2>
        <p className="mb-3 text-sm text-moss">
          Grouped for handoff. About {total.toLocaleString()} placed triangles. Terrain is the full heightfield and the creek. Meshes are the bridge, the ford, rocks, and plants. Characters are the two keepers. Markers are the only dawn-amber meshes. Light is three review setups, not a mesh.
        </p>
        {(["Terrain", "Meshes", "Characters", "Markers"] as const).map((set) => {
          const rows = stats.filter((s) => s.set === set);
          if (!rows.length) return null;
          return (
            <div key={set} className="mb-4">
              <h3 className="font-display text-base">{set}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-mist text-moss">
                      <th className="py-2 pr-3 font-medium">Node</th>
                      <th className="py-2 pr-3 font-medium">Tris</th>
                      <th className="py-2 pr-3 font-medium">Copies</th>
                      <th className="py-2 font-medium">Pivot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s.name} className="border-b border-mist/70">
                        <td className="py-2 pr-3">{s.name}</td>
                        <td className="py-2 pr-3 tabular-nums">{s.tris.toLocaleString()}</td>
                        <td className="py-2 pr-3 tabular-nums">{s.copies}</td>
                        <td className="py-2">{s.pivot}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </section>

      <section>
        <h2 className="font-display text-lg">Keepers</h2>
        <p className="mb-3 text-sm text-moss">
          Ash is the field jacket. Reed is the long coat. Both are skinned, with Idle, Walk, and WalkReady clips. Skin, cloth, hair, and leather are separate matte materials. Heads are about one seventh of the height. Hands are a palm, three fingers, and a thumb.
        </p>
        <Proportion />
      </section>

      <section>
        <h2 className="font-display text-lg">Materials</h2>
        <ul className="mt-2 flex flex-col gap-2">
          {MATERIALS.map((m) => (
            <li key={m.name} className="rounded-xl bg-mist/40 px-3 py-2 text-sm">
              <span className="font-medium">{m.name}</span>
              <span className="text-moss"> · rough {m.rough} · metal {m.metal}</span>
              <span className="mt-1 block text-moss">{m.albedo}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm">
          <span className="mr-2 inline-block size-3 rounded-sm bg-reserved align-middle" />
          Dawn amber is only the four trail ghosts. It is not on the ground, the water, the bridge, the ford, or either keeper.
        </p>
      </section>

      <section>
        <h2 className="font-display text-lg">GLB</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {(
            [
              ["Terrain", () => api?.exportTerrain()],
              ["Bridge", () => api?.exportBridge()],
              ["Props", () => api?.exportProps()],
              ["Ash", () => api?.exportKeeper("ash")],
              ["Reed", () => api?.exportKeeper("reed")],
              ["Ghosts", () => api?.exportGhosts()],
              ["Ford", () => api?.exportFord()],
              ["Dressing", () => api?.exportDressing()],
              ["Heightmap", () => api?.downloadHeightmap()],
            ] as const
          ).map(([label, run]) => (
            <button
              key={label}
              type="button"
              disabled={!api}
              onClick={() => void run()}
              className="h-11 rounded-xl bg-moss px-3 text-sm text-paper disabled:opacity-50"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="font-display text-lg">Wiring</h2>
        <ul className="mt-2 list-disc space-y-2 pl-4 text-sm text-moss">
          <li>One unit is one meter. +Y is up. The origin sits on the ravine floor near the plank bridge. Named nodes, ground-contact pivots, matte materials.</li>
          <li>Terrain collider is the heightfield. Walk height is the bridge deck, then a ford stone top, then the drawn terrain triangles (meshHeight), so feet match the mesh. The west walk stops at draft z −34.4. The mesh does not overhang.</li>
          <li>Bridge pivot is the west abutment, on the ground. The deck is about two meters along the creek. Collide the span at deck height, not the rails.</li>
          <li>Ford is four stones named Ford_Stone_0 through _3, a scenic step-on spot beside the trail, not a crossing. Tops 0.58 / 0.58 / 0.50 / 0.48 (draft). Pivot is the bottom center. Meshes seat each bottom 3 cm into the bed. Each collider follows its stone&apos;s rotation. Collide the treads only.</li>
          <li>Rocks and plants pivot on the ground. They are dressing. Large dry stones can block. Grass, reeds, and ferns should not.</li>
          <li>Keepers pivot on the feet. Ash bones are prefixed Ash_. Reed bones are prefixed Reed_. Idle is 3.4 s. Walk is 1.2 s at 0.95 m/s. Slots are skin, cloth, hair, leather.</li>
          <li>Water is a visual ribbon at about 0.2 m. Do not collide it. Fog is a soft exponential mist, not a black wash.</li>
          <li>Ghosts sit on the outer trail shoulder. Click names them. They are not colliders, and dawn amber stays off every other albedo. Four marks are enough. Do not add more.</li>
          <li>Light is not exported. Morning, midday, and afternoon are hemisphere, sun, fill, and fog only. Do not bake them into albedo. Midday is the plate lock.</li>
          <li>Props is the loose kit on a grid. Dressing is the placed rocks and plants, in meters, with ground contact. Grass in the field is instanced and stays in the scene, not in that file.</li>
        </ul>
      </section>

      <section>
        <h2 className="font-display text-lg">Light</h2>
        <p className="mt-1 text-sm text-moss">The chip on the view cycles these. All three keep the trail and the bridge readable. None of them use dawn amber.</p>
        <ul className="mt-2 flex flex-col gap-2">
          {LIGHTS.map((l) => (
            <li key={l.id} className="rounded-xl bg-mist/40 px-3 py-2 text-sm">
              <span className="font-medium">{l.label}</span>
              <span className="mt-1 block text-moss">{l.note}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="font-display text-lg">Check before wiring</h2>
        <ul className="mt-2 list-disc space-y-2 pl-4 text-sm text-moss">
          <li>Walk the west trail from the approach, across the bridge, through the ford, and into the fade. The path stays obvious. A turns left. D turns right.</li>
          <li>Plate reads as a creek bed in a ravine at a glance. One vanishing point. The creek leads. The plank bridge is the mid-distance hero.</li>
          <li>Bend is the same trail continuing. Stepping stones, a wider pool, then the path fades. Not a second zone.</li>
          <li>Ash and Reed read as two people. Walk deforms. Idle holds. Faces stay simple.</li>
          <li>Wet banks stay green-gray and darker than dry gravel the full length. Water is a lighter ribbon. The last ford stones are damp, not black.</li>
          <li>Morning, midday, and afternoon keep the bed and the bridge open. No crushed shadow, no neon.</li>
          <li>The four amber marks stay quiet. They are not ground color.</li>
        </ul>
      </section>

      <section>
        <h2 className="font-display text-lg">Before this is final</h2>
        <ul className="mt-2 list-disc space-y-2 pl-4 text-sm text-moss">
          <li>Faces are a simple mouth, eyes, and a small nose. Not a painted portrait. No finger bones, no face bones.</li>
          <li>Skin, cloth, hair, and leather are split. A polish pass can still paint pores and weave.</li>
          <li>Knees and elbows blend across the joint. A deep bend can still crease.</li>
          <li>The heightfield cannot overhang. Cut banks are slopes.</li>
          <li>Banks stay sparser than a finished plate so the trail stays obvious.</li>
          <li>Water is a matte ribbon. The middle and the ford pool sit a little deeper. The lip stays lighter. It is not a reflected surface.</li>
          <li>Three rests on the west trail are a lighter tread and a moss shoulder, plus a small stone pair. They are pacing, not signs.</li>
          <li>The walk stride matches the pace. The sole can still drift a little on the lip of the bridge.</li>
          <li>Wet stone stays green-gray and matte. A near-black or glossy wet swatch would break the lock.</li>
          <li>Past the bridge the trail stays walkable through a stepping-stone ford, then fades. That bend is one length, not the next full zone.</li>
          <li>Review the whole plate against Soft Mastery before calling any of this final.</li>
        </ul>
      </section>
    </div>
  );
}
