const P = new Uint8Array(512);

function build(seed: number) {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0;
  for (let i = 255; i > 0; i--) {
    s = (Math.imul(s, 16807) + 1) >>> 0;
    const j = s % (i + 1);
    const t = p[i]!;
    p[i] = p[j]!;
    p[j] = t;
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]!;
}

build(0x5eed);

function fade(t: number) {
  return t * t * (3 - 2 * t);
}

/** Value noise, roughly 0..1. */
export function noise2(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const xf = x - x0;
  const yf = y - y0;
  const X = x0 & 255;
  const Y = y0 & 255;
  const v00 = P[P[X]! + Y]! / 255;
  const v10 = P[P[X + 1]! + Y]! / 255;
  const v01 = P[P[X]! + Y + 1]! / 255;
  const v11 = P[P[X + 1]! + Y + 1]! / 255;
  const u = fade(xf);
  const v = fade(yf);
  return v00 + (v10 - v00) * u + (v01 - v00) * v + (v00 - v10 - v01 + v11) * u * v;
}

export function fbm(x: number, y: number): number {
  let a = 0;
  let f = 1;
  let w = 0.55;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    a += w * noise2(x * f, y * f);
    s += w;
    f *= 2.02;
    w *= 0.5;
  }
  return a / s;
}
