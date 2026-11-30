/*
 * flies.js — the fireflies: how they wander, how they flash and how they fall into step.
 *
 * Depth: every fly has z, 0 (far) .. 1 (near). Far flies (z < 0.4) hover over the far forest and are
 * drawn behind the big trees, mid flies (z < 0.8) drift over the meadow behind the plants, near flies
 * are drawn in front of everything. Nearer flies are bigger, brighter and faster.
 *
 * Flashing: each fly is a little clock (phase 0..1 over its own period) and flashes when it wraps.
 * Three kinds: a single flash (60 %), a double flash (26 %), and a slow "glower" that swells for about
 * 3 s (14 %). While its light is on, a fly dips and then climbs, so its trail draws a J, which is what
 * real fireflies do.
 *
 * Falling into step: every flash sends out a ring (a "pulse") that spreads at SYNC_SPEED. When it
 * reaches a nearby fly that is not resting after its own flash, that fly's clock jumps forward a
 * little (by eps x phase, the Mirollo–Strogatz rule). A fly close to flashing is pushed over the
 * edge and flashes too, sending its own ring onward, so flashes roll across the glade as waves and
 * neighbours slowly lock together. Different periods and a little jitter keep breaking them apart
 * again, so the pattern never settles. A click sends one strong ring across the whole screen that
 * makes every ready fly flash as it passes.
 *
 * Defines: flies, pulses, pointer, HN, setFlyCount(n), fire(), fliesStep(dt), fliesDraw()
 * Uses:    view, HORIZON, rand, rr, vnoise3, windAt, pickColor (world.js); time, S; syncBoost,
 *          wakeGlows (ambient.js); bpush, the batches and K_* kinds (gl.js)
 */
"use strict";

const flies = [], pulses = [];
const pointer = { x: 0, y: 0, on: false };
const HN = 24, HDT = 1 / 30;              // trail history: 24 samples, one every 1/30 s
const SYNC_RANGE = 0.2, SYNC_SPEED = 0.55; // how far a flash is seen (world units) and how fast it spreads

// Fireflies keep low, over the grass: most of each band is near its bottom
function flyBand(z) {
  if (z < 0.4) return [HORIZON - 0.012, HORIZON + 0.13];
  if (z < 0.8) return [0.05, 0.48];
  return [0.035, 0.62];
}

function makeFly() {
  const r = rand();
  const z = r < 0.3 ? rr(0.05, 0.4) : r < 0.76 ? rr(0.4, 0.8) : rr(0.8, 1);
  const k = rand(), kind = k < 0.6 ? 0 : k < 0.86 ? 1 : 2;
  const T0 = kind === 0 ? rr(3.2, 5.5) : kind === 1 ? rr(4.2, 6.6) : rr(6.5, 10.5);
  const [y0, y1] = flyBand(z);
  const x = rr(0.01, view.A - 0.01), y = y0 + (y1 - y0) * Math.pow(rand(), 1.5);
  const f = {
    x, y, z, vx: 0, vy: 0, kind, T0, T: T0, phi: rand(), flashT: -99, I: 0.05,
    amp: rr(0.75, 1.15), cr: rand(), sp: rr(0.7, 1.3), ox: rr(0, 500), oy: rr(0, 500), br: rr(0.5, 1.1), y0, y1,
    hist: new Float32Array(HN * 3), hi: 0, hacc: 0, lx: 0, ly: 0, lureT: -1,
  };
  for (let i = 0; i < HN; i++) { f.hist[i * 3] = x; f.hist[i * 3 + 1] = y; }
  return f;
}

function setFlyCount(n) {
  while (flies.length < n) flies.push(makeFly());
  if (flies.length > n) flies.length = n;
}

function fire(f, i) {
  f.flashT = time;
  f.phi = 0;
  f.T = f.T0 * rr(0.93, 1.07);
  if (f.kind !== 2 && S.sync > 0 && pulses.length < 400) {
    pulses.push({ x: f.x, y: f.y, z: f.z, t0: time, v: SYNC_SPEED, range: SYNC_RANGE, w: 1, src: i, all: false });
  }
}

// a pulse reaches fly i. w: 1 a neighbour's flash, 2 a great wave, 3 a click
function kick(f, i, w, eps) {
  if (f.phi < 0.28) return;                // still resting after its last flash
  if (w >= 3) { fire(f, i); return; }
  if (f.kind === 2 && w < 2) return;       // slow glowers keep their own time
  f.phi += (w >= 2 ? 0.45 : eps) * f.phi;
  if (f.phi >= 1) fire(f, i);
}

// light output 0..1 at `t` seconds after the flash began
function flashShape(t) {
  if (t < 0) return 0;
  if (t < 0.09) { const k = t / 0.09; return k * k * (3 - 2 * k); }
  if (t < 0.2) return 1;
  return Math.exp(-(t - 0.2) / 0.17);
}
function glowShape(t) {
  if (t < 0) return 0;
  if (t < 1) return t * t * (3 - 2 * t);
  if (t < 1.6) return 1;
  return Math.exp(-(t - 1.6) / 0.6);
}
function flyLight(f) {
  const t = time - f.flashT;
  const e = f.kind === 0 ? flashShape(t)
    : f.kind === 1 ? Math.max(flashShape(t), 0.85 * flashShape(t - 0.42))
    : glowShape(t);
  // between flashes a soft ember that slowly breathes in and out
  const idle = 0.07 + 0.09 * (0.5 + 0.5 * Math.sin(time * f.br + f.ox));
  return idle + (1 - idle) * e;
}

function fliesStep(dt) {
  const eps = (S.sync / 100) * (0.14 + 0.45 * syncBoost);

  // spreading pulses: a fly is nudged once, when the ring passes over it
  for (let p = pulses.length - 1; p >= 0; p--) {
    const q = pulses[p];
    const r1 = (time - q.t0) * q.v, r0 = Math.max(0, r1 - q.v * dt);
    if (r0 > q.range) { pulses.splice(p, 1); continue; }
    const a2 = r0 * r0, b2 = Math.min(r1, q.range) ** 2;
    for (let i = 0; i < flies.length; i++) {
      if (i === q.src) continue;
      const f = flies[i];
      if (!q.all && Math.abs(f.z - q.z) > 0.3) continue;
      const dx = f.x - q.x, dy = f.y - q.y, d2 = dx * dx + dy * dy;
      if (d2 > a2 && d2 <= b2) kick(f, i, q.w, eps);
    }
    if (q.w >= 2) wakeGlows(q.x, q.y, a2, b2);
  }

  const A = view.A;
  for (let i = 0; i < flies.length; i++) {
    const f = flies[i];
    f.phi += dt / f.T;
    if (f.phi >= 1) fire(f, i);

    // wander along a slowly changing flow, nearer flies faster
    const sp = (0.006 + 0.03 * f.z * f.z) * f.sp;
    const tx = vnoise3(f.x * 1.4 + f.ox, f.y * 1.4, time * 0.07 + f.oy) * 2.2 * sp + windAt(f.x, 0) * 0.01 * f.z;
    const ty = vnoise3(f.x * 1.4 + f.oy, f.y * 1.4 + 37, time * 0.07 + f.ox) * 1.5 * sp;
    let ax = (tx - f.vx) * 1.3, ay = (ty - f.vy) * 1.3;

    // J-stroke: a short dip, then a climb while the light is on
    const tf = time - f.flashT;
    if (f.kind !== 2 && tf < 0.75) ay += (tf < 0.14 ? -2.5 : 2.2) * sp * 2.5;

    // stay in its own band of the glade
    if (f.y < f.y0) ay += (f.y0 - f.y) * 3; else if (f.y > f.y1) ay -= (f.y - f.y1) * 3;
    if (f.x < 0.01) ax += (0.01 - f.x) * 3; else if (f.x > A - 0.01) ax -= (f.x - A + 0.01) * 3;

    // curiosity: drawn toward the pointer (in a browser) or where you clicked, circling, never landing
    let lx = 0, ly = 0, lw = 0;
    if (pointer.on && f.z > 0.35) { lx = pointer.x; ly = pointer.y; lw = 1; }
    else if (time < f.lureT) { lx = f.lx; ly = f.ly; lw = Math.min(1, (f.lureT - time) / 1.5); }
    if (lw > 0) {
      const dx = lx - f.x, dy = ly - f.y, d = Math.hypot(dx, dy) + 1e-5;
      if (d < 0.32) {
        const k = (1 - d / 0.32) * lw * 0.09, pull = d > 0.07 ? 1 : -0.6;
        ax += (dx / d) * k * pull - (dy / d) * k * 0.7;
        ay += (dy / d) * k * pull + (dx / d) * k * 0.7;
      }
    }

    f.vx += ax * dt; f.vy += ay * dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.I = flyLight(f);

    f.hacc += dt;
    while (f.hacc >= HDT) {
      f.hacc -= HDT;
      f.hi = (f.hi + 1) % HN;
      const o = f.hi * 3;
      f.hist[o] = f.x; f.hist[o + 1] = f.y; f.hist[o + 2] = f.I;
    }
  }
}

function fliesDraw() {
  const px = view.px;
  for (const f of flies) {
    const c = pickColor(f.cr);
    const s = 0.45 + 1.6 * f.z * f.z;              // size by depth
    const br = (0.45 + 0.55 * f.z) * f.amp;         // brightness by depth
    const B = f.z < 0.4 ? bFar : f.z < 0.8 ? bMid : bNear;
    const e = Math.max(0.017 * s, 20 * px);
    bpush(B, f.x, f.y, e, e, 0, c[0], c[1], c[2], f.I * br, K_FLY);
    // the light it throws on the grass, trees and mist
    const le = 0.03 + 0.06 * s;
    bpush(bLight, f.x, f.y, le, le, 0, c[0], c[1], c[2], f.I * br * 0.7, K_LIGHT);
    if (!S.trails) continue;
    const te = Math.max(0.0045 * s, 6 * px);
    for (let k = 1; k < HN; k++) {
      const o = ((f.hi - k + HN) % HN) * 3, fade = 1 - k / HN;
      const a = (f.hist[o + 2] - 0.16) * br * 0.42 * fade * fade; // only the flash leaves a trail
      if (a < 0.02) continue;
      bpush(B, f.hist[o], f.hist[o + 1], te, te, 0, c[0], c[1], c[2], a, K_DOT);
    }
  }
}
