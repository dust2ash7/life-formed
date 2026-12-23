export type RGB = [number, number, number];

/** Soft Mastery. Dawn amber is documented and never written into albedo. */
export const HEX = {
  ink: "#17201a",
  paper: "#f3eee4",
  moss: "#3f5344",
  clay: "#c4845c",
  mist: "#c9d0c2",
  trail: "#d4c6a8",
  trailLite: "#e3d7c4",
  soil: "#867565",
  gravel: "#ddd8ce",
  gravelDark: "#c4beb4",
  wet: "#546860",
  wetEdge: "#73867c",
  /** VP look lock v0.1 §0: wet/dry bank profile and wet material multiplier. */
  dryBank: "#a89f90",
  wetTop: "#938b7e",
  wetToe: "#80867c",
  wetMultiplier: "#d0dad5",
  grass: "#6a7658",
  grassDeep: "#556348",
  water: "#8aa398",
  waterDeep: "#749488",
  wood: "#8a7562",
  woodDark: "#6e5c4c",
  rock: "#b7aa98",
  rockDark: "#8f867c",
  mossTouch: "#6d7c64",
  skin: "#e4c4b0",
  skinWarm: "#e7c0a6",
  hair: "#3c302c",
  jacket: "#7d8b96",
  scarf: "#9a624c",
  pants: "#5c656e",
  boot: "#5a4e46",
  coat: "#6f8a72",
  satchel: "#7b5a42",
  strap: "#8d6a48",
  under: "#7e8b90",
  eye: "#2c3330",
  shirt: "#cfc8bc",
  fog: "#d7ddd4",
  skyTop: "#c5cfc8",
  reservedAmber: "#D4A574",
} as const;

const cache = new Map<string, RGB>();

export function srgb(hex: string): RGB {
  let v = cache.get(hex);
  if (!v) {
    const n = Number.parseInt(hex.replace("#", ""), 16);
    v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    cache.set(hex, v);
  }
  return v;
}

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function vary(c: RGB, n: number, amt = 0.05): RGB {
  const f = 1 + (n - 0.5) * 2 * amt;
  return [c[0] * f, c[1] * f, c[2] * f];
}
