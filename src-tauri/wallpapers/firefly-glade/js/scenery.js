/*
 * scenery.js — everything that stands still or only sways: the far forest, the two big trees that
 * frame the glade, the plants in front (grass, ferns, dandelions, flower bells) and where the glowing
 * mushrooms grow. All of it is pure black; gl.js lights it only with the light the fireflies give off.
 *
 *   buildMasks()   draws the static silhouettes with Canvas2D into one mask image:
 *                    red   = the far forest along the horizon
 *                    green = the two big framing trees (trunks, branches, leaves, hanging vines)
 *                  gl.js reads blurred copies of it (mipmaps) to find the edges it rim-lights.
 *   buildPlants()  builds the swaying plants as one triangle mesh. Each vertex stores a point on the
 *                  plant's spine, the normal, the half width, which side it is on, the plant's root x
 *                  and how much it bends (0 at the root, 1 at the tip). The vertex shader bends it in the
 *                  wind and widens hair-thin parts to one pixel with soft edges, so nothing flickers.
 *
 * Both use their own seeded random numbers, so a resize redraws exactly the same glade.
 *
 * Defines: TREES, MOON, maskCanvas, maskPxH, plantData, plantIdx, stalks, dandelions, shrooms,
 *          layout(), buildMasks(), buildPlants()
 * Uses:    view, HORIZON, SEED, mulberry32, vnoise3, clamp
 */
"use strict";

let TREES = [];
const MOON = { x: 1, y: 0.79, r: 0.024 };
let maskCanvas = null, maskPxH = 1080;
let plantData = null, plantIdx = null;
let stalks = [], dandelions = [], shrooms = [];

// Where the big things go. Narrow (portrait) screens get slimmer trees closer to the edges.
function layout() {
  const A = view.A, k = clamp(A / 1.78, 0.55, 1.25);
  TREES = [
    { x: 0.105 * k, w: 0.085 * k, side: 1, scale: k, bend: 0.7, reach: 0.40 * A, seed: 3 },
    { x: A - 0.045 * k, w: 0.07 * k, side: -1, scale: k * 0.9, bend: 2.3, reach: 0.72 * A, seed: 8 },
  ];
  MOON.x = A * 0.6;
  MOON.y = 0.79;
  MOON.r = 0.022 * clamp(k + 0.2, 0.8, 1.2);
}

// ---------------------------------------------------------------------------------------------------
// Static silhouettes (Canvas2D, world units: the transform maps y up and 1 unit to the canvas height)

function buildMasks() {
  const sc = Math.min(1, Math.sqrt(2.2e6 / (view.W * view.H)));
  const W = Math.max(2, Math.round(view.W * sc)), H = Math.max(2, Math.round(view.H * sc));
  const cv = maskCanvas || (maskCanvas = document.createElement("canvas"));
  cv.width = W; cv.height = H;
  maskPxH = H;
  const g = cv.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  // "lighter" adds, so red and green shapes land in separate channels, and the soft edges of two
  // touching shapes add up to a solid seam instead of a faint line
  g.globalCompositeOperation = "lighter";
  g.setTransform(H, 0, 0, -H, 0, H);
  g.lineCap = "round";
  g.lineJoin = "round";

  const R = mulberry32(SEED * 7919 + 17);
  g.fillStyle = g.strokeStyle = "#f00";
  drawForest(g, R);
  g.fillStyle = g.strokeStyle = "#0f0";
  for (const t of TREES) drawBigTree(g, mulberry32(SEED * 31 + t.seed), t);
  return cv;
}

function drawForest(g, R) {
  const A = view.A, y = HORIZON, U = (a, b) => a + (b - a) * R();
  g.fillRect(-0.1, y - 0.03, A + 0.2, 0.032); // the forest floor at the far edge of the meadow
  let x = -0.08;
  while (x < A + 0.08) {
    const roll = vnoise3(x * 1.6, 11.3, 0.5) * 0.5 + 0.5; // rolling ground: taller groves and dips
    const h = (0.05 + 0.12 * roll) * U(0.65, 1.15);
    if (R() < 0.6) conifer(g, R, x, y, h * 1.2);
    else broadleaf(g, R, x, y, h);
    x += U(0.008, 0.026);
  }
  // undergrowth along the foot of the forest, so no sky shows between the trunks
  g.beginPath();
  for (let bx = -0.05; bx < A + 0.05; bx += U(0.006, 0.014)) {
    const r = U(0.008, 0.022), by = y - 0.004 + r * 0.3;
    g.moveTo(bx + r, by);
    g.arc(bx, by, r, 0, TAU);
  }
  g.fill();
}

function conifer(g, R, x, y, h) {
  const U = (a, b) => a + (b - a) * R();
  const w = h * U(0.26, 0.36), tiers = 6 + ((R() * 5) | 0);
  const left = [], right = [];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, t2 = (i + 0.75) / tiers, half = w * 0.5 * Math.pow(1 - t, 0.95);
    const yt = y + h * (0.06 + 0.94 * t) - h * 0.025, yi = y + h * (0.06 + 0.94 * t2);
    left.push([x - half * U(0.8, 1.1), yt], [x - half * 0.3, yi]);
    right.push([x + half * U(0.8, 1.1), yt], [x + half * 0.3, yi]);
  }
  g.beginPath();
  g.moveTo(x - w * 0.06, y - 0.02);
  for (const p of left) g.lineTo(p[0], p[1]);
  g.lineTo(x + U(-0.001, 0.001), y + h);
  for (let i = right.length - 1; i >= 0; i--) g.lineTo(right[i][0], right[i][1]);
  g.lineTo(x + w * 0.06, y - 0.02);
  g.closePath();
  g.fill();
}

function broadleaf(g, R, x, y, h) {
  const U = (a, b) => a + (b - a) * R();
  g.fillRect(x - 0.0018, y - 0.02, 0.0036, h * 0.55 + 0.02);
  g.beginPath();
  for (let i = 0, n = 6 + ((R() * 6) | 0); i < n; i++) {
    const a = R() * Math.PI, d = R() * h * 0.28, r = h * U(0.12, 0.22);
    const cx = x + Math.cos(a) * d * 1.2, cy = y + h * 0.57 + Math.sin(a) * d * 0.9;
    g.moveTo(cx + r, cy);
    g.arc(cx, cy, r, 0, TAU);
  }
  g.fill();
}

// A pointed leaf from (x, y) along angle rot, added to the current path
function leaf(g, x, y, l, w, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), nx = -s * w, ny = c * w;
  g.moveTo(x, y);
  g.quadraticCurveTo(x + c * l + nx * 1.6, y + s * l + ny * 1.6, x + c * l * 2, y + s * l * 2);
  g.quadraticCurveTo(x + c * l - nx * 1.6, y + s * l - ny * 1.6, x, y);
}

function leafCluster(g, R, x, y, k) {
  const U = (a, b) => a + (b - a) * R();
  const n = Math.round((12 + R() * 12) * k), rc = 0.024 * k;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = R() * TAU, d = Math.sqrt(R()) * rc;
    const lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d * 0.8 - rc * 0.3;
    leaf(g, lx, ly, U(0.0035, 0.0065), U(0.0012, 0.002), -Math.PI / 2 + (R() - 0.5) * 2.4);
  }
  g.moveTo(x + rc * 0.4, y - rc * 0.2);
  g.arc(x, y - rc * 0.2, rc * 0.4, 0, TAU);
  g.fill();
}

function vine(g, R, x, y) {
  const U = (a, b) => a + (b - a) * R();
  const len = U(0.05, 0.24), n = Math.ceil(len / 0.008), lean = U(-0.25, 0.25);
  const pts = [];
  let px = x, py = y;
  g.lineWidth = 0.0009;
  g.beginPath();
  g.moveTo(px, py);
  for (let i = 1; i <= n; i++) {
    px += Math.sin(lean + Math.sin(i * 0.45) * 0.2) * 0.008 * 0.3;
    py -= 0.008;
    g.lineTo(px, py);
    pts.push([px, py]);
  }
  g.stroke();
  g.beginPath();
  pts.forEach((p, i) => leaf(g, p[0], p[1], U(0.0022, 0.0038), U(0.0009, 0.0014), -Math.PI / 2 + (i % 2 ? 1 : -1) * U(0.5, 1.1)));
  g.fill();
}

// A curving, tapering limb that forks a few times and ends in leaves
function branch(g, R, t, x, y, ang, len, wid, depth, dir) {
  const U = (a, b) => a + (b - a) * R();
  const steps = 5, lo = dir > 0 ? -0.45 : Math.PI - 1.5, hi = dir > 0 ? 1.5 : Math.PI + 0.45;
  let a = ang;
  for (let i = 0; i < steps; i++) {
    a = clamp(a + (R() - 0.5) * 0.4, lo, hi);
    const nx = x + Math.cos(a) * len / steps, ny = y + Math.sin(a) * len / steps;
    g.lineWidth = Math.max(0.0009, wid * (1 - 0.45 * (i + 1) / steps));
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(nx, ny);
    g.stroke();
    x = nx; y = ny;
    if (depth <= 2 && R() < 0.45) leafCluster(g, R, x, y, 0.7);
    if (depth >= 1 && depth <= 3 && R() < 0.09) vine(g, R, x, y);
    if (dir > 0 ? x > t.reach : x < t.reach) { leafCluster(g, R, x, y, 0.9); return; }
  }
  if (depth <= 0) { leafCluster(g, R, x, y, 1); return; }
  const kids = R() < 0.4 ? 3 : 2;
  for (let k = 0; k < kids; k++) {
    const na = a + (k - (kids - 1) / 2) * U(0.45, 0.8) + (R() - 0.5) * 0.3;
    branch(g, R, t, x, y, na, len * U(0.6, 0.78), wid * 0.62, depth - 1, dir);
  }
}

function drawBigTree(g, R, t) {
  const U = (a, b) => a + (b - a) * R();
  const N = 30, L = [], Rt = [];
  t.spine = [];
  // trunk: leans a little into the glade, flares into roots at the bottom, runs off the top
  for (let i = 0; i <= N; i++) {
    const y = -0.03 + 1.13 * i / N;
    const cx = t.x + t.side * t.scale * (0.03 * Math.sin(y * 2.2 + t.bend) + 0.035 * y);
    const flare = 1 + 1.5 * Math.pow(Math.max(0, 1 - y / 0.1), 2);
    const hw = t.w * 0.5 * (1 - 0.35 * y) * flare * (1 + 0.07 * vnoise3(y * 16, t.seed, 1));
    L.push([cx - hw, y]);
    Rt.push([cx + hw, y]);
    t.spine.push([cx, y, hw]);
  }
  g.beginPath();
  g.moveTo(L[0][0], L[0][1]);
  for (const p of L) g.lineTo(p[0], p[1]);
  for (let i = Rt.length - 1; i >= 0; i--) g.lineTo(Rt[i][0], Rt[i][1]);
  g.closePath();
  g.fill();
  // roots creeping along the ground
  for (let k = 0; k < 4; k++) {
    const s = k % 2 ? 1 : -1, x0 = t.spine[1][0] + s * t.spine[1][2] * 0.6;
    let x = x0, y = U(0.0, 0.02), w = t.w * U(0.18, 0.3);
    for (let i = 0; i < 6; i++) {
      const nx = x + s * U(0.012, 0.02) * t.scale, ny = y - U(0.001, 0.005);
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny; w *= 0.72;
    }
  }
  // limbs: most reach into the glade, a few go outward off screen
  const nb = 9 + ((R() * 3) | 0);
  for (let k = 0; k < nb; k++) {
    const y = 0.55 + 0.55 * (k + R() * 0.8) / nb;
    const sp = t.spine[Math.min(N, Math.round((y + 0.03) / 1.13 * N))];
    const dir = R() < 0.75 ? t.side : -t.side;
    const up = U(0.2, 0.8);
    const ang = dir > 0 ? up : Math.PI - up;
    const len = (0.1 + 0.1 * R()) * t.scale * (dir === t.side ? 1 : 0.6);
    branch(g, R, t, sp[0] + dir * sp[2] * 0.5, y, ang, len, sp[2] * 0.85, 4, dir);
  }
}

// ---------------------------------------------------------------------------------------------------
// Swaying plants: one mesh, 11 floats per vertex
//   spine x, spine y, normal x, normal y | half width, side (-1 / +1), root x, bend (0..1) |
//   stiffness (how far the tip travels), wind phase, type (0 grass, 1 fern, 2 dandelion fluff)

function buildPlants() {
  const R = mulberry32(SEED * 131 + 7), U = (a, b) => a + (b - a) * R();
  const A = view.A, V = [], I = [];
  stalks = []; dandelions = []; shrooms = [];

  const strip = (pts, wid, hs, root, stiff, ph, type) => {
    const base = V.length / 11, n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      tx /= l; ty /= l;
      for (const side of [-1, 1]) V.push(pts[i][0], pts[i][1], -ty, tx, wid[i], side, root, hs[i], stiff, ph, type);
    }
    for (let i = 0; i < n - 1; i++) {
      const k = base + i * 2;
      I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  };
  // a curve that starts at (x, y) heading `ang` radians from straight up and turns `curl` radians
  const spine = (x, y, ang, len, curl, n) => {
    const pts = [[x, y]];
    let a = ang;
    for (let i = 1; i < n; i++) {
      a += curl / (n - 1);
      x += Math.sin(a) * len / (n - 1);
      y += Math.cos(a) * len / (n - 1);
      pts.push([x, y]);
    }
    return pts;
  };
  const ramp = (n) => Array.from({ length: n }, (_, i) => i / (n - 1));
  // 0 in the middle of the screen, 1 at the left and right edges: plants grow taller at the sides
  const edge = (x) => clamp(Math.max(1 - x / (0.3 * A), (x - 0.7 * A) / (0.3 * A)), 0, 1);

  // ferns at the foot of each big tree, and one out in the meadow
  const fern = (cx, size) => {
    const fronds = 6 + ((R() * 4) | 0);
    for (let f = 0; f < fronds; f++) {
      const ang = -1.15 + 2.3 * (f + R() * 0.6) / fronds;
      const len = size * U(0.7, 1.1) * (1 - 0.3 * Math.abs(ang));
      const n = 14, root = cx + U(-0.006, 0.006);
      const pts = spine(root, -0.006, ang * 0.75, len, Math.sign(ang) * U(0.9, 1.5), n);
      const stiff = len * U(0.8, 1.2), ph = U(0, TAU);
      strip(pts, pts.map((_, i) => 0.0016 * (1 - i / (n - 1)) + 0.0004), ramp(n), root, stiff, ph, 1);
      const pairs = 16;
      for (let k = 0; k < pairs; k++) {
        const s = 0.1 + 0.88 * k / (pairs - 1), fi = s * (n - 1), i0 = Math.floor(fi), ft = fi - i0;
        const p0 = pts[i0], p1 = pts[Math.min(n - 1, i0 + 1)];
        const px = p0[0] + (p1[0] - p0[0]) * ft, py = p0[1] + (p1[1] - p0[1]) * ft;
        const ta = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
        const pl = len * 0.2 * Math.pow(Math.sin(Math.PI * Math.min(0.98, s * 1.02)), 0.6) * (1.1 - 0.6 * s);
        const pw = pl * 0.2;
        for (const sd of [-1, 1]) {
          const pp = spine(px, py, ta + sd * (1.05 - 0.35 * s), pl, -sd * 0.3, 4);
          strip(pp, [pw * 0.5, pw, pw * 0.55, 0], [s, s + 0.02, s + 0.04, s + 0.06], root, stiff, ph, 1);
        }
      }
    }
  };
  for (const t of TREES) fern(t.x + t.side * (t.w * 0.9 + 0.05 * t.scale), 0.17 * t.scale);
  fern(A * U(0.3, 0.38), 0.11);

  // tufts of grass, denser and taller toward the sides so the middle of the glade stays open
  for (let k = 0, tufts = Math.round(A * 75); k < tufts; k++) {
    let x = 0;
    do x = U(-0.04, A + 0.04); while (R() > 0.3 + 0.7 * edge(x));
    const e = edge(x), hBase = 0.03 + 0.13 * e * e + 0.04 * R();
    const blades = 4 + ((R() * 8) | 0);
    for (let b = 0; b < blades; b++) {
      const lean = (R() - 0.5) * 0.7 + (b / Math.max(1, blades - 1) - 0.5) * 0.8;
      const len = hBase * U(0.55, 1.15), rx = x + U(-0.008, 0.008);
      const pts = spine(rx, -0.012, lean, len, lean * 0.9 + U(-0.25, 0.25), 7);
      const w0 = U(0.0014, 0.0032);
      strip(pts, pts.map((_, i) => w0 * Math.pow(1 - i / 6, 0.85)), ramp(7), rx, len * U(0.7, 1.3), U(0, TAU), 0);
    }
  }

  // flower stalks that bow over at the top and carry a glowing bell (drawn by ambient.js)
  for (let k = 0, n = Math.round(5 + A * 4); k < n; k++) {
    let x = 0;
    do x = U(0.02, A - 0.02); while (R() > 0.25 + 0.75 * edge(x));
    const len = U(0.11, 0.2) * (0.7 + 0.5 * edge(x)), ang = U(-0.25, 0.25), curl = Math.sign(ang || 1) * U(1.6, 2.4);
    const pts = spine(x, -0.01, ang, len, curl, 10), stiff = len * U(0.9, 1.2), ph = U(0, TAU);
    strip(pts, pts.map((_, i) => 0.0011 * (1 - 0.5 * i / 9)), ramp(10), x, stiff, ph, 0);
    // two small leaves on the stem
    for (const s of [0.25, 0.45]) {
      const p = pts[Math.round(s * 9)], sd = s < 0.4 ? -1 : 1;
      strip(spine(p[0], p[1], sd * 0.9, len * 0.16, -sd * 0.5, 4), [0.0008, 0.0022, 0.0016, 0], [s, s, s + 0.02, s + 0.04], x, stiff, ph, 0);
    }
    const tip = pts[9];
    stalks.push({ rx: x, x: tip[0], y: tip[1] - 0.004, stiff, ph, cr: R(), size: U(0.006, 0.009), boost: 0 });
  }

  // dandelion clocks: a stem with a ball of fine seed filaments that catch the light
  for (let k = 0, n = Math.round(2 + A * 1.5); k < n; k++) {
    let x = 0;
    do x = U(0.03, A - 0.03); while (R() > 0.2 + 0.8 * edge(x));
    const len = U(0.13, 0.21), pts = spine(x, -0.01, U(-0.15, 0.15), len, U(-0.25, 0.25), 9);
    const stiff = len * U(0.8, 1.0), ph = U(0, TAU), c = pts[8];
    strip(pts, pts.map((_, i) => 0.0012 * (1 - 0.3 * i / 8)), ramp(9), x, stiff, ph, 0);
    strip([[c[0], c[1] - 0.0018], [c[0], c[1] + 0.0018]], [0.0022, 0.0022], [1, 1], x, stiff, ph, 2);
    const fil = 34, r0 = U(0.012, 0.016);
    for (let i = 0; i < fil; i++) {
      const a = TAU * (i + R() * 0.5) / fil, tilt = 0.55 + 0.45 * Math.abs(Math.sin(i * 2.4 + k));
      const l = r0 * tilt * U(0.9, 1.08), dx = Math.cos(a), dy = Math.sin(a);
      const f = [0.1, 0.85, 1.0, 1.06].map((u) => [c[0] + dx * l * u, c[1] + dy * l * u]);
      strip(f, [0.0003, 0.0003, 0.0011, 0], [1, 1, 1, 1], x, stiff, ph, 2);
    }
    dandelions.push({ rx: x, x: c[0], y: c[1], stiff, ph });
  }

  // glowing mushrooms: clusters at the tree roots and a couple in the grass
  const cluster = (cx, cy, n, size) => {
    for (let i = 0; i < n; i++) {
      const h = size * U(0.45, 1);
      shrooms.push({ x: cx + U(-0.022, 0.022), y: cy + U(-0.006, 0.006), h, w: h * U(0.55, 0.85), lean: U(-0.25, 0.25), cr: R(), ph: U(0, TAU), boost: 0 });
    }
  };
  for (const t of TREES) cluster(t.x + t.side * (t.w * 0.75 + U(0.0, 0.02)), 0.03, 4 + ((R() * 3) | 0), 0.03 * t.scale);
  cluster(A * U(0.2, 0.26), 0.018, 3, 0.022);
  cluster(A * U(0.72, 0.8), 0.016, 3, 0.02);

  plantData = new Float32Array(V);
  plantIdx = new Uint32Array(I);
}
