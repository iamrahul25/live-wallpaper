/*
 * world.js — world units, seeded random numbers, noise, colour palettes and the breeze.
 *
 * World units: the screen is 1 unit tall, y points UP (0 = bottom edge, 1 = top edge) and x runs from
 * 0 to view.A (the aspect ratio). Everything in the scene is placed and sized in these units, so the
 * scene looks the same at any resolution; view.px is the size of one canvas pixel in world units.
 *
 * Defines: SEED, mulberry32, rand, rr, view, HORIZON, TAU, hash3, vnoise3,
 *          PALETTES, ACCENTS, pickColor, accentColor, wind, windAt
 * Uses:    params, S (config.js); time (loop.js, only when windAt runs)
 */
"use strict";

const SEED = (Math.round(+params.get("seed")) || 11) >>> 0;
const TAU = Math.PI * 2;

function mulberry32(a) {
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// the simulation's random numbers (the scenery uses its own generators so a resize redraws it identically)
const rand = mulberry32(SEED);
const rr = (a, b) => a + (b - a) * rand();

const view = { W: 1920, H: 1080, A: 16 / 9, px: 1 / 1080, cssW: 1920, cssH: 1080 };
const HORIZON = 0.34; // where the far forest meets the meadow

// integer lattice hash -> 0..1
function hash3(i, j, k) {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(k | 0, 0x2545f491) ^ Math.imul(SEED, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// smooth value noise, about -1..1
function vnoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = hash3(xi, yi, zi), b = hash3(xi + 1, yi, zi), c = hash3(xi, yi + 1, zi), d = hash3(xi + 1, yi + 1, zi);
  const e = hash3(xi, yi, zi + 1), f = hash3(xi + 1, yi, zi + 1), g = hash3(xi, yi + 1, zi + 1), h = hash3(xi + 1, yi + 1, zi + 1);
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u, x3 = e + (f - e) * u, x4 = g + (h - g) * u;
  const y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
  return (y1 + (y2 - y1) * w) * 2 - 1;
}

// Firefly colours per palette: [r, g, b, weight]. Weights decide how common each colour is.
const PALETTES = [
  [ // 0 magical mix: mostly gold and lime, with some cyan, violet and pink
    [1.0, 0.80, 0.30, 30], [0.75, 1.0, 0.30, 22], [1.0, 0.60, 0.22, 6],
    [0.28, 0.92, 1.0, 16], [0.62, 0.44, 1.0, 14], [1.0, 0.40, 0.76, 12],
  ],
  [[1.0, 0.84, 0.34, 40], [0.78, 1.0, 0.32, 40], [1.0, 0.66, 0.24, 20]],   // 1 classic gold
  [[0.32, 0.92, 1.0, 45], [0.42, 0.66, 1.0, 30], [0.66, 1.0, 0.90, 25]],   // 2 moonlit cyan
  [[0.68, 0.44, 1.0, 40], [1.0, 0.44, 0.80, 30], [0.44, 0.52, 1.0, 30]],   // 3 twilight violet
  [[1.0, 0.52, 0.18, 45], [1.0, 0.74, 0.30, 35], [1.0, 0.34, 0.22, 20]],   // 4 ember
];
// Colours of the things that glow on their own (mushrooms, flower bells), per palette
const ACCENTS = [
  [[0.20, 0.95, 0.85], [0.55, 0.42, 1.0], [0.30, 0.66, 1.0]],
  [[0.50, 1.0, 0.36], [0.26, 0.90, 0.70]],
  [[0.26, 0.82, 1.0], [0.40, 0.52, 1.0]],
  [[0.74, 0.40, 1.0], [1.0, 0.44, 0.80]],
  [[1.0, 0.44, 0.18], [1.0, 0.70, 0.30]],
];
// r: a fixed 0..1 number per object, so a palette change recolours everything at once
function pickColor(r) {
  const P = PALETTES[S.palette] || PALETTES[0];
  let tot = 0;
  for (const c of P) tot += c[3];
  let x = r * tot;
  for (const c of P) if ((x -= c[3]) <= 0) return c;
  return P[P.length - 1];
}
function accentColor(r) {
  const P = ACCENTS[S.palette] || ACCENTS[0];
  return P[Math.min(P.length - 1, Math.floor(r * P.length))];
}

// The breeze. gl.js evaluates the same function in the plant vertex shader (windAt there), so
// anything placed on a plant (a flower bell, a dandelion head) can follow it from here.
const wind = { amp: 0.3, gustX: -9, gustV: 0.3, gustPeak: 0, gustAmp: 0 };
function windAt(x, ph) {
  const w = 0.55 * Math.sin(time * 0.8 + x * 1.9 + ph)
    + 0.30 * Math.sin(time * 1.9 + x * 4.3 + 1.7 + ph * 1.3)
    + 0.15 * Math.sin(time * 3.7 + x * 9.1 + 0.4 + ph * 2.1);
  const g = (x - wind.gustX) / 0.35;
  return w * wind.amp + wind.gustAmp * Math.exp(-g * g);
}
