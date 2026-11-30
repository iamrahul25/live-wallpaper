/*
 * ambient.js — everything else that moves: the breeze and its gusts, bokeh, drifting spores and
 * dandelion seeds, the glowing mushrooms and flower bells, shooting stars, the great sync waves, and
 * what a click does.
 *
 *   bokeh       big soft discs: fireflies so close to the camera they are out of focus
 *   motes       dust and spores. They have no light of their own; the sprite shader colours them
 *               from the light field, so they only sparkle when a firefly passes
 *   shrooms     (placed by scenery.js) breathe slowly and flare when a strong wave passes over them
 *   stalks      flower bells on the bowed stalks, same idea
 *   great wave  every 50–95 s (events on): one slow ring across the whole glade that pushes every
 *               fly toward flashing, and stronger coupling for ~25 s, so big synchronized waves roll
 *   click       a ring of light, a strong wave that makes every ready fly flash as it passes, sparks,
 *               and nearby flies scatter and then come to circle the spot
 *
 * Defines: bokeh, motes, sparks, rings, shooting, syncBoost, ambientInit(), ambientStep(dt),
 *          ambientDraw(), wakeGlows(), interact(x, y), clickAt(u, v)
 * Uses:    view, rand, rr, vnoise3, wind, windAt, pickColor, accentColor (world.js); shrooms, stalks,
 *          dandelions (scenery.js); flies, pulses (flies.js); time, S; bpush and the batches (gl.js)
 */
"use strict";

const bokeh = [], motes = [], sparks = [], rings = [], shooting = [];
let gustT = 4, greatT = 40, starT = 12, syncBoost = 0;
const RING_SPEED = 0.75;

function makeBokeh(b, anyAge) {
  b.x = rr(-0.05, view.A + 0.05); b.y = rr(0.02, 0.98);
  b.r = rr(0.02, 0.048); b.cr = rand(); b.per = rr(12, 22); b.t = anyAge ? rr(0, b.per) : 0;
  b.vx = rr(-0.004, 0.004); b.vy = rr(-0.0015, 0.004); b.amp = rr(0.16, 0.3);
  return b;
}
function makeMote(m, anyY) {
  m.z = rand(); m.x = rr(0, view.A); m.y = anyY ? rr(0, 1) : rr(-0.04, -0.01);
  m.vx = 0; m.vy = 0; m.s = rr(0.8, 1.5); m.ph = rr(0, 300); m.life = -1;
  return m;
}
function ambientInit() {
  bokeh.length = motes.length = 0;
  const k = view.A / 1.78;
  for (let i = 0, n = Math.round(5 * k) + 2; i < n; i++) bokeh.push(makeBokeh({}, true));
  for (let i = 0, n = Math.round(90 * k) + 10; i < n; i++) motes.push(makeMote({}, true));
}

// a strong wave passing (x, y) between radius sqrt(a2) and sqrt(b2) lights up what glows on its own
function wakeGlows(x, y, a2, b2) {
  for (const list of [shrooms, stalks]) for (const s of list) {
    const dx = s.x - x, dy = s.y - y, d2 = dx * dx + dy * dy;
    if (d2 > a2 && d2 <= b2) s.boost = 1;
  }
}

function greatWave() {
  pulses.push({ x: rr(0.25, 0.75) * view.A, y: rr(0.12, 0.4), z: 0.5, t0: time, v: 0.4, range: 2.6, w: 2, src: -1, all: true });
  syncBoost = 1;
}

function spawnShootingStar() {
  const dir = rand() < 0.5 ? -1 : 1, ang = rr(0.22, 0.55), sp = rr(0.7, 1.1);
  shooting.push({ x: rr(0.15, 0.85) * view.A, y: rr(0.74, 0.97), vx: Math.cos(ang) * sp * dir, vy: -Math.sin(ang) * sp, t: 0, dur: rr(0.55, 1.0), len: rr(0.07, 0.15) });
}

// a click at world (x, y)
function interact(x, y) {
  rings.push({ x, y, t0: time });
  if (rings.length > 6) rings.shift();
  pulses.push({ x, y, z: 0.5, t0: time, v: RING_SPEED, range: 3.5, w: 3, src: -1, all: true });
  for (const f of flies) {
    const dx = f.x - x, dy = f.y - y, d = Math.hypot(dx, dy) + 1e-5;
    if (d < 0.14) { const k = (1 - d / 0.14) * 0.1; f.vx += (dx / d) * k; f.vy += (dy / d) * k; }
    if (d < 0.5) { f.lx = x; f.ly = y; f.lureT = time + rr(3.5, 6.5); }
  }
  for (let i = 0; i < 9; i++) sparks.push({ x, y, vx: rr(-0.05, 0.05), vy: rr(0.01, 0.07), t: 0, dur: rr(1.6, 3.2), cr: rand() });
  if (sparks.length > 60) sparks.splice(0, sparks.length - 60);
}
// a click in screen fractions (0..1, y down), as the app forwards desktop clicks
function clickAt(u, v) {
  if (S.clicks) interact(u * view.A, 1 - v);
}

function ambientStep(dt) {
  const A = view.A;

  // breeze, plus gusts that roll across the glade from the left
  wind.amp = 0.03 + 0.75 * S.wind / 100;
  if ((gustT -= dt) <= 0) {
    gustT = rr(9, 22);
    wind.gustX = -0.8; wind.gustV = rr(0.22, 0.45); wind.gustPeak = wind.amp * rr(0.6, 1.4);
  }
  if (wind.gustX < A + 0.8) {
    wind.gustX += wind.gustV * dt;
    wind.gustAmp = wind.gustPeak * Math.sin(Math.PI * clamp((wind.gustX + 0.8) / (A + 1.6), 0, 1));
  } else wind.gustAmp = 0;

  if (S.events) {
    if ((greatT -= dt) <= 0) { greatT = rr(50, 95); greatWave(); }
    if ((starT -= dt) <= 0) { starT = rr(12, 32); if (S.sky > 4) spawnShootingStar(); }
  }
  syncBoost = Math.max(0, syncBoost - dt / 24);

  for (const b of bokeh) {
    if ((b.t += dt) >= b.per) makeBokeh(b, false);
    b.x += b.vx * dt; b.y += b.vy * dt;
  }

  const relax = Math.min(1, dt * 1.5);
  for (const m of motes) {
    const sp = 0.003 + 0.007 * m.z;
    const tx = vnoise3(m.x * 2 + m.ph, m.y * 2, time * 0.05) * sp * 2 + windAt(m.x, 0) * 0.012 * (0.4 + m.z);
    const ty = sp * 0.5 + vnoise3(m.x * 2, m.y * 2 + m.ph, time * 0.05 + 9) * sp * 1.5;
    m.vx += (tx - m.vx) * relax; m.vy += (ty - m.vy) * relax;
    m.x += m.vx * dt; m.y += m.vy * dt;
    if (m.life >= 0 && (m.life -= dt) < 0) makeMote(m, false);
    else if (m.y > 1.03 || m.x < -0.05 || m.x > A + 0.05) makeMote(m, false);
  }
  // dandelion seeds lift off as a gust goes through (a random mote becomes the seed)
  if (wind.gustAmp > 0.1 && motes.length) for (const d of dandelions) {
    if (Math.abs(wind.gustX - d.rx) < 0.08 && rand() < dt * 1.5 * wind.gustAmp / 0.3) {
      const m = makeMote(motes[(rand() * motes.length) | 0], false);
      const dx = windAt(d.rx, d.ph) * d.stiff * 0.5;
      m.x = d.x + dx; m.y = d.y; m.z = 0.8; m.s = 1.7; m.vx = wind.gustV * 0.15; m.vy = 0.012; m.life = rr(8, 14);
    }
  }

  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    if ((s.t += dt) > s.dur) { sparks.splice(i, 1); continue; }
    s.vx *= 1 - dt * 0.8; s.vy *= 1 - dt * 0.5;
    s.x += s.vx * dt; s.y += s.vy * dt;
  }
  for (let i = rings.length - 1; i >= 0; i--) if ((time - rings[i].t0) * RING_SPEED > 0.9) rings.splice(i, 1);
  for (let i = shooting.length - 1; i >= 0; i--) {
    const s = shooting[i];
    if ((s.t += dt) > s.dur) { shooting.splice(i, 1); continue; }
    s.x += s.vx * dt; s.y += s.vy * dt;
  }
  for (const s of shrooms) s.boost = Math.max(0, s.boost - dt / 2.5);
  for (const s of stalks) s.boost = Math.max(0, s.boost - dt / 2.5);
}

function ambientDraw() {
  const px = view.px;

  if (S.bokeh) for (const b of bokeh) {
    const e = Math.sin(Math.PI * b.t / b.per), c = pickColor(b.cr);
    bpush(bTop, b.x, b.y, b.r, b.r, 0, c[0], c[1], c[2], e * e * b.amp, K_BOKEH);
  }

  for (const m of motes) {
    const size = (1.0 + 1.6 * m.z) * m.s * px * 2.2, al = 0.9 * (0.55 + 0.7 * m.z);
    bpush(m.z < 0.55 ? bMid : bNear, m.x, m.y, size, size, 0, al, al * 0.97, al * 0.9, 1, K_MOTE);
  }

  for (const s of shrooms) {
    const c = accentColor(s.cr), br = 0.55 + 0.2 * Math.sin(time * 0.5 + s.ph) + 0.9 * s.boost;
    const sx = s.w / 0.62, sy = s.h / 1.38;
    bpush(bMid, s.x, s.y + 0.8 * sy, sx, sy, s.lean, c[0], c[1], c[2], br, K_SHROOM);
    const le = 0.04 + 1.2 * s.h;
    bpush(bLight, s.x, s.y + s.h * 0.6, le, le, 0, c[0], c[1], c[2], br * 0.13, K_LIGHT);
  }

  for (const b of stalks) {
    const c = accentColor(b.cr), dx = windAt(b.rx, b.ph) * b.stiff * 0.5;
    const x = b.x + dx, y = b.y - Math.abs(dx) * 0.25;
    const br = 0.32 + 0.2 * Math.sin(time * 0.8 + b.ph * 3) + 0.9 * b.boost;
    const e = Math.max(b.size, 8 * px);
    bpush(bNear, x, y, e, e, 0, c[0], c[1], c[2], br, K_DOT);
    bpush(bLight, x, y, 0.06, 0.06, 0, c[0], c[1], c[2], br * 0.26, K_LIGHT);
  }

  for (const s of sparks) {
    const c = pickColor(s.cr), k = 1 - s.t / s.dur, fl = 0.75 + 0.25 * Math.sin(time * 23 + s.cr * 50);
    const e = Math.max(0.008, 12 * px);
    bpush(bNear, s.x, s.y, e, e, 0, c[0], c[1], c[2], k * k * fl, K_FLY);
    bpush(bLight, s.x, s.y, 0.07, 0.07, 0, c[0], c[1], c[2], k * k * 0.4, K_LIGHT);
  }

  for (const r of rings) {
    const R = (time - r.t0) * RING_SPEED, k = clamp(1 - R / 0.9, 0, 1), e = R + 0.03;
    bpush(bTop, r.x, r.y, e, e, 0, 1.0, 0.9, 0.62, 0.28 * k * k, K_RING);
    bpush(bLight, r.x, r.y, e, e, 0, 1.0, 0.9, 0.62, 0.4 * k * k, K_RING);
  }

  for (const s of shooting) {
    const k = Math.sin(Math.PI * s.t / s.dur), sp = Math.hypot(s.vx, s.vy);
    const L = s.len * Math.min(1, s.t / 0.2 + 0.1), ux = s.vx / sp, uy = s.vy / sp;
    bpush(bSky, s.x - ux * L * 0.45, s.y - uy * L * 0.45, L * 0.55, Math.max(0.0035, 3 * px), Math.atan2(s.vy, s.vx),
      0.85, 0.9, 1.0, k * 1.2 * S.sky / 60, K_STREAK);
  }
}
