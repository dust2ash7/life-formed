import * as THREE from "three";
import { srgb } from "./color";

/** Review lighting. None of these colors are ground albedo, and none are dawn amber. */
export type LightId = "morning" | "midday" | "afternoon";

export type LightSetup = {
  id: LightId;
  label: string;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  sun: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fill: string;
  fillIntensity: number;
  fillPos: [number, number, number];
  fog: string;
  fogDensity: number;
  skyTop: string;
  skyHorizon: string;
  note: string;
};

export const LIGHTS: LightSetup[] = [
  {
    id: "morning",
    label: "Morning",
    hemiSky: "#e6eee8",
    hemiGround: "#7a7368",
    hemi: 0.84,
    sun: "#f3eadc",
    sunIntensity: 0.8,
    sunPos: [8, 18, 22],
    fill: "#d7e0d8",
    fillIntensity: 0.58,
    fillPos: [-14, 10, -8],
    fog: "#dde4dc",
    fogDensity: 0.021,
    skyTop: "#c9d4cc",
    skyHorizon: "#dde4dc",
    note: "A low sun from downstream, with open fill so the bed and the bridge stay readable.",
  },
  {
    id: "midday",
    label: "Midday",
    hemiSky: "#e7eee6",
    hemiGround: "#6a6258",
    hemi: 0.9,
    sun: "#f4efe6",
    sunIntensity: 1.02,
    sunPos: [16, 28, 14],
    fill: "#d7ddd4",
    fillIntensity: 0.46,
    fillPos: [-14, 8, -6],
    fog: "#d7ddd4",
    fogDensity: 0.019,
    skyTop: "#c5cfc8",
    skyHorizon: "#d7ddd4",
    note: "The plate lock. Soft overhead light, light mist, no hard shadow in the channel.",
  },
  {
    id: "afternoon",
    label: "Afternoon",
    hemiSky: "#efe8dc",
    hemiGround: "#6e675e",
    hemi: 0.82,
    sun: "#f0e2cc",
    sunIntensity: 0.86,
    sunPos: [-20, 16, 8],
    fill: "#d8ddd4",
    fillIntensity: 0.56,
    fillPos: [14, 9, -10],
    fog: "#e0ddd4",
    fogDensity: 0.02,
    skyTop: "#d2cfc4",
    skyHorizon: "#e0ddd4",
    note: "A lower sun from the west bank. Warmer, still low contrast, trail still pale.",
  },
];

export function lightById(id: LightId): LightSetup {
  return LIGHTS.find((l) => l.id === id) ?? LIGHTS[1]!;
}

export function paintSky(sky: THREE.Mesh, topHex: string, horizonHex: string) {
  const pos = sky.geometry.getAttribute("position");
  const col = sky.geometry.getAttribute("color") as THREE.BufferAttribute;
  const top = srgb(topHex);
  const hor = srgb(horizonHex);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 190;
    const t = Math.min(1, Math.max(0, y * 0.5 + 0.5));
    const m = t > 0.42 ? Math.min(1, (t - 0.42) / 0.58) : 0;
    const e = m * m * (3 - 2 * m);
    tmp.setRGB(hor[0] + (top[0] - hor[0]) * e, hor[1] + (top[1] - hor[1]) * e, hor[2] + (top[2] - hor[2]) * e, THREE.SRGBColorSpace);
    col.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  col.needsUpdate = true;
}

export function applyLight(
  setup: LightSetup,
  lights: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight; fill: THREE.DirectionalLight },
  scene: THREE.Scene,
  sky: THREE.Mesh,
  background: THREE.Color,
) {
  lights.hemi.color.set(setup.hemiSky);
  lights.hemi.groundColor.set(setup.hemiGround);
  lights.hemi.intensity = setup.hemi;
  lights.sun.color.set(setup.sun);
  lights.sun.intensity = setup.sunIntensity;
  lights.sun.position.set(setup.sunPos[0], setup.sunPos[1], setup.sunPos[2]);
  lights.fill.color.set(setup.fill);
  lights.fill.intensity = setup.fillIntensity;
  lights.fill.position.set(setup.fillPos[0], setup.fillPos[1], setup.fillPos[2]);
  const fog = scene.fog as THREE.FogExp2 | null;
  if (fog) {
    fog.color.set(setup.fog);
    fog.density = setup.fogDensity;
  }
  background.set(setup.fog);
  paintSky(sky, setup.skyTop, setup.skyHorizon);
}
