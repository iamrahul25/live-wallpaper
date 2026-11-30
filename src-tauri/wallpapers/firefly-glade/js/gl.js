/*
 * gl.js — WebGL2: shaders, sprite batches, the plant mesh, render targets, sizing and render().
 *
 * Each frame:
 *
 *   1. LIGHT FIELD  (quarter resolution, additive)   every firefly, mushroom, flower bell, spark and
 *      click ring draws a wide soft blob of its colour. The result is "how much light reaches this
 *      spot", and every surface below is lit by reading it. Nothing in the scene has light of its own
 *      except these, so everything else stays true black.
 *   2. SCENE  (full resolution, half-float HDR), back to front:
 *        background  sky: stars, the crescent moon, a faint glow above the trees.
 *                    Far forest (mask red): black, its edges rim-lit by the light field and by the
 *                    sky glow behind it. Mist in the meadow, visible only where the light field is.
 *        bSky        shooting stars (hidden behind the far forest)
 *        bFar        far fireflies and their trails
 *        trees       the two big trees (mask green): black, rim light on their edges (1 - blurred mask,
 *                    where the blur is a mipmap level), a little fill from the light field
 *        bMid        mid fireflies, mushrooms, far dust motes
 *        plants      the swaying mesh: black, lit by the light field, thin parts lit all over
 *        bNear bTop  near fireflies, flower bells, sparks, near motes; bokeh and click rings
 *   3. FINAL  tone map, a little bloom from the light field, then the AMOLED step: anything that would
 *      come out at 0–1 of 255 becomes exactly 0, and the rest gets 1/255 dithering against banding.
 *
 * Sprites: every batch is one instanced draw of a quad. Per instance (10 floats):
 *   x, y, half width, half height (world) | r, g, b, intensity | angle, kind (K_*)
 *
 * Defines: gl, lost, floatOK, lightScale, K_*, the batches (bLight, bSky, bFar, bMid, bNear, bTop),
 *          bpush(), glInit(), glResize(), resize(), render()
 * Uses:    canvas, view, HORIZON, MOON, TREES, wind, S, time; maskCanvas, maskPxH, plantData,
 *          plantIdx, layout, buildMasks, buildPlants (scenery.js); flies, motes, bokeh; drawAll (loop.js)
 */
"use strict";

let gl = null, lost = false, floatOK = false, lightScale = 1;
let PR = null, quadBuf = null, fsVao = null;
let texMask = null, texNoise = null, texBlack = null;
let fboLight = null, fboScene = null;
let plantVao = null, plantBuf = null, plantIbo = null, plantCount = 0;
let bLight, bSky, bFar, bMid, bNear, bTop, BATCHES = [];

const K_FLY = 0, K_DOT = 1, K_BOKEH = 2, K_LIGHT = 3, K_SHROOM = 4, K_MOTE = 5, K_RING = 6, K_STREAK = 7;

const VS_FULL = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS_BG = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
uniform sampler2D uMask, uLight, uNoise;
uniform vec4 uV;     // aspect, world units per pixel, horizon y, time (wrapped)
uniform vec4 uSky;   // stars, sky glow, mist, light scale
uniform vec4 uMoon;  // x, y, radius, on
uniform vec4 uMist;  // two noise scroll offsets
uniform float uFarLod;
const vec3 GLOW = vec3(0.018, 0.036, 0.07);

vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
// one star per lucky grid cell, a gaussian a pixel or so wide that twinkles
vec3 stars(vec2 p, float cell, float dens, float bright) {
  vec2 g = p / cell, id = floor(g), f = fract(g);
  vec4 h = hash42(id + cell * 1000.0);
  if (h.x > dens) return vec3(0.0);
  vec2 c = 0.2 + 0.6 * h.yz;
  float d = length((f - c) * cell) / uV.y;
  float mag = h.w * h.w * h.w * h.w;
  float sig = 0.45 + 0.85 * mag;
  float tw = 0.6 + 0.4 * sin(uV.w * (0.7 + 2.3 * h.y) + h.z * 60.0);
  vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.88, 0.72), h.z);
  return tint * (0.1 + 1.3 * mag) * tw * exp(-d * d / (2.0 * sig * sig)) * bright;
}

void main() {
  float A = uV.x, px = uV.y;
  vec2 p = vec2(vUV.x * A, vUV.y);
  float above = p.y - uV.z;
  vec3 col = vec3(0.0);

  col += (stars(p, 0.016, 0.3, 1.0) + stars(p + 7.31, 0.0085, 0.1, 0.5)) * uSky.x * smoothstep(0.02, 0.3, above);
  col += GLOW * exp(-max(above, 0.0) / 0.13) * smoothstep(0.0, 0.06, above) * uSky.y;

  if (uMoon.w > 0.0) {
    vec2 d = p - uMoon.xy;
    float r = uMoon.z, l1 = length(d);
    float disc = smoothstep(r + px, r - px, l1);
    float cut = smoothstep(r * 1.02 + px, r * 1.02 - px, length(d - r * vec2(0.4, 0.22)));
    float maria = texture(uNoise, d / r * 0.3 + 0.5).r;
    col *= 1.0 - disc;
    col += vec3(1.0, 0.95, 0.84) * (0.72 + 0.4 * maria) * disc * (1.0 - cut);
    col += vec3(0.5, 0.6, 0.8) * disc * cut * 0.02;   // earthshine on the dark side
    col += vec3(0.55, 0.65, 0.9) * (exp(-max(l1 - r, 0.0) / (r * 1.3)) * 0.05 + exp(-max(l1 - r, 0.0) / (r * 6.0)) * 0.018);
  }

  vec3 L = texture(uLight, vUV).rgb * uSky.w;
  float far = texture(uMask, vUV).r;
  if (far > 0.0) {
    // fireflies light every edge; the sky glow behind only catches the tops, as a thin backlit line
    // (the straight bottom edge of the forest floor is never lit, or it would show as a hard line)
    float rim = smoothstep(0.0, 0.55, 1.0 - textureLod(uMask, vUV, uFarLod).r) * smoothstep(-0.028, -0.012, above);
    float top = 1.0 - textureLod(uMask, vUV + vec2(0.0, 2.5 * px), 0.5).r;
    vec3 tc = L * (0.015 + 0.42 * rim) * vec3(0.8, 0.9, 0.75) + GLOW * top * 1.4 * uSky.y * smoothstep(0.02, 0.07, above);
    col = mix(col, tc, far);
  }

  if (uSky.z > 0.0) {
    float n = texture(uNoise, p * vec2(0.9, 2.6) + uMist.xy).r * 0.62 + texture(uNoise, p * vec2(2.1, 5.0) + uMist.zw).r * 0.38;
    float dens = exp(-max(p.y - 0.05, 0.0) / 0.16) * smoothstep(0.32, 0.78, n);
    col += L * dens * uSky.z;
  }
  col += L * 0.012;   // a little light scattered by the night air
  o = vec4(col, 1.0);
}`;

const FS_TREES = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
uniform sampler2D uMask, uLight;
uniform vec4 uT;     // rim blur level, light scale, sky glow, aspect
uniform vec4 uMoon;
void main() {
  float m = texture(uMask, vUV).g;
  if (m < 0.003) discard;
  float rim = smoothstep(0.0, 0.6, 1.0 - textureLod(uMask, vUV, uT.x).g);
  vec3 L = texture(uLight, vUV).rgb * uT.y;
  vec2 p = vec2(vUV.x * uT.w, vUV.y);
  // the moon silvers the edges of the canopy nearest to it, very faintly
  float moon = exp(-length(p - uMoon.xy) / 0.55) * uMoon.w;
  vec3 col = L * (0.05 + 0.85 * rim) * vec3(0.85, 0.92, 0.78) + vec3(0.45, 0.55, 0.85) * rim * rim * (moon * 0.11 + 0.012 * uT.z);
  o = vec4(col * m, m);
}`;

const VS_SPRITE = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aA;   // x, y, half width, half height
layout(location = 2) in vec4 aB;   // r, g, b, intensity
layout(location = 3) in vec2 aC;   // angle, kind
uniform float uA, uLS;
uniform sampler2D uLight;
out vec2 vUV;
out vec4 vCol;
out vec2 vSize;
flat out int vKind;
void main() {
  float c = cos(aC.x), s = sin(aC.x);
  vec2 o = aPos * aA.zw;
  vec2 p = aA.xy + vec2(o.x * c - o.y * s, o.x * s + o.y * c);
  vUV = aPos;
  vSize = aA.zw;
  vKind = int(aC.y + 0.5);
  vCol = aB;
  if (vKind == 5) vCol.rgb = texture(uLight, vec2(aA.x / uA, aA.y)).rgb * uLS * aB.rgb * aB.a;
  gl_Position = vec4(p.x / uA * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_SPRITE = `#version 300 es
precision highp float;
in vec2 vUV;
in vec4 vCol;
in vec2 vSize;
flat in int vKind;
out vec4 o;
uniform sampler2D uMask;
uniform vec2 uRes;
uniform float uOcc, uOut, uLP;
void main() {
  vec2 q = vUV;
  float r2 = dot(q, q);
  vec3 c;
  if (vKind == 0) {            // firefly: white-hot core inside a coloured glow inside a wide halo
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 140.0), glow = exp(-r2 * 18.0), halo = exp(-r2 * 5.0) * (1.0 - r2);
    c = (vCol.rgb * (halo * 0.35 + glow * 0.8) + mix(vCol.rgb, vec3(1.0), 0.55) * core * 2.6) * vCol.a;
  } else if (vKind == 1) {     // soft orb: trails, flower bells
    if (r2 > 1.0) discard;
    c = vCol.rgb * (exp(-r2 * 5.0) * (1.0 - r2) * 0.6 + exp(-r2 * 40.0) * 0.8) * vCol.a;
  } else if (vKind == 2) {     // bokeh: an out-of-focus firefly, a soft glow with a hint of a disc edge
    float r = sqrt(r2);
    float body = smoothstep(1.0, 0.2, r);
    float ring = smoothstep(0.6, 0.85, r) * smoothstep(1.0, 0.86, r);
    c = vCol.rgb * (body * body * 0.9 + ring * 0.12) * vCol.a;
  } else if (vKind == 3) {     // light-field blob
    if (r2 > 1.0) discard;
    c = vCol.rgb * exp(-r2 * 3.5) * (1.0 - r2) * vCol.a;
  } else if (vKind == 4) {     // glowing mushroom: domed cap, gills brightest, a dimmer stem, a halo
    float sw = 0.11 - 0.04 * q.y;
    float stem = max(abs(q.x + 0.04 * (q.y + 0.8) * (q.y + 0.8)) - sw, abs(q.y + 0.33) - 0.47);
    vec2 cq = (q - vec2(0.0, 0.12)) / vec2(0.62, 0.46);
    float cap = max((length(cq) - 1.0) * 0.46, 0.08 - q.y);
    float d = min(stem, cap), fw = fwidth(d) + 1e-4;
    float fill = 1.0 - smoothstep(-fw, fw, d);
    float capIn = 1.0 - smoothstep(-fw, fw, cap);
    float body = capIn * (0.5 + 0.75 * smoothstep(0.42, 0.08, q.y)) + max(fill - capIn, 0.0) * 0.32;
    float halo = exp(-max(d, 0.0) * 12.0) * 0.28 * smoothstep(1.0, 0.7, max(abs(q.x), abs(q.y)));
    c = vCol.rgb * (body + halo) * vCol.a;
  } else if (vKind == 5) {     // dust mote: coloured by the light field in the vertex shader
    if (r2 > 1.0) discard;
    c = vCol.rgb * exp(-r2 * 4.0) * (1.0 - r2);
  } else if (vKind == 6) {     // click ring (wider in the light field)
    float th = uLP > 0.5 ? 0.025 : 0.006;
    float d = abs(sqrt(r2) * vSize.x - (vSize.x - 0.03));
    c = vCol.rgb * exp(-d * d / (2.0 * th * th)) * vCol.a;
  } else {                     // shooting star: a tail that brightens toward the head
    float along = clamp(q.x * 0.5 + 0.5, 0.0, 1.0);
    vec2 hd = vec2((q.x - 0.9) * vSize.x, q.y * vSize.y);
    float head = exp(-dot(hd, hd) / 0.000012);
    c = vCol.rgb * (along * along * along * exp(-q.y * q.y * 5.0) * 0.9 + head * 1.6) * smoothstep(1.0, 0.92, q.x) * vCol.a;
  }
  if (uOcc > 0.0) c *= 1.0 - uOcc * texture(uMask, gl_FragCoord.xy / uRes).r;
  o = vec4(c * uOut, 0.0);
}`;

const VS_PLANT = `#version 300 es
layout(location = 0) in vec4 aP;   // spine x, y, normal x, y
layout(location = 1) in vec4 aQ;   // half width, side, root x, bend
layout(location = 2) in vec3 aR;   // stiffness, wind phase, type
uniform float uA, uPx;
uniform vec3 uPh;                  // time * (0.8, 1.9, 3.7), wrapped to 0..2pi on the CPU
uniform vec3 uWind;                // breeze amplitude, gust x, gust amplitude
out float vD;
out float vW;
flat out int vType;
// keep in step with windAt() in world.js
float windAt(float x, float ph) {
  float w = 0.55 * sin(uPh.x + x * 1.9 + ph) + 0.30 * sin(uPh.y + x * 4.3 + 1.7 + ph * 1.3) + 0.15 * sin(uPh.z + x * 9.1 + 0.4 + ph * 2.1);
  float g = (x - uWind.y) / 0.35;
  return w * uWind.x + uWind.z * exp(-g * g);
}
void main() {
  float h = aQ.w;
  float dx = windAt(aQ.z, aR.y) * aR.x * h * h * 0.5;
  vec2 c = aP.xy + vec2(dx, -abs(dx) * 0.25 * h);
  // hair-thin parts are drawn at least a pixel wide (and fainter), plus a pixel of soft edge
  float E = max(aQ.x, 0.5 * uPx) + 0.75 * uPx;
  vec2 p = c + aP.zw * aQ.y * E;
  vD = aQ.y * E / uPx;
  vW = aQ.x / uPx;
  vType = int(aR.z + 0.5);
  gl_Position = vec4(p.x / uA * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS_PLANT = `#version 300 es
precision highp float;
in float vD;
in float vW;
flat in int vType;
out vec4 o;
uniform sampler2D uLight;
uniform vec2 uRes;
uniform float uLS;
void main() {
  float cov = clamp(vW + 0.5 - abs(vD), 0.0, 1.0);
  if (cov <= 0.0) discard;
  vec3 L = texture(uLight, gl_FragCoord.xy / uRes).rgb * uLS;
  vec3 alb = vType == 0 ? vec3(0.55, 0.72, 0.36) : vType == 1 ? vec3(0.45, 0.72, 0.46) : vec3(1.2, 1.18, 1.1);
  // wide leaves catch the light along their edges, thin blades all over
  float e = abs(vD) / max(vW, 0.5);
  float edge = mix(1.0, 0.35 + 0.65 * smoothstep(0.2, 1.0, e), smoothstep(1.5, 4.0, vW));
  o = vec4(L * alb * edge * cov, cov);
}`;

const FS_FINAL = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 o;
uniform sampler2D uScene, uLight;
uniform float uLS, uBloom, uTone;
void main() {
  vec3 c = texture(uScene, vUV).rgb + texture(uLight, vUV).rgb * uLS * uBloom;
  c = uTone > 0.5 ? 1.0 - exp(-c * 1.1) : min(c, 1.0);
  float lum = max(c.r, max(c.g, c.b));
  c *= smoothstep(0.006, 0.016, lum);     // AMOLED: almost black (under ~2/255) becomes exactly black
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  c += (n - 0.5) / 255.0 * step(0.016, lum);
  o = vec4(max(c, 0.0), 1.0);
}`;

// ---------------------------------------------------------------------------------------------------

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

function makeBatch(max) {
  const b = { max, n: 0, data: new Float32Array(max * 10), buf: gl.createBuffer(), vao: gl.createVertexArray() };
  gl.bindVertexArray(b.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
  gl.bufferData(gl.ARRAY_BUFFER, b.data.byteLength, gl.DYNAMIC_DRAW);
  for (const [loc, size, off] of [[1, 4, 0], [2, 4, 16], [3, 2, 32]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, off);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  return b;
}

function bpush(b, x, y, sx, sy, ang, r, g, bl, i, k) {
  if (b.n >= b.max || i <= 0.002) return;
  const o = b.n++ * 10, d = b.data;
  d[o] = x; d[o + 1] = y; d[o + 2] = sx; d[o + 3] = sy;
  d[o + 4] = r; d[o + 5] = g; d[o + 6] = bl; d[o + 7] = i;
  d[o + 8] = ang; d[o + 9] = k;
}

function drawBatch(b) {
  if (!b.n) return;
  gl.bindVertexArray(b.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.n * 10);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n);
}

function makeTarget(w, h, wantFloat) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  let float = wantFloat;
  for (;;) {
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (!float || gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) break;
    float = false;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h, float };
}
function freeTarget(t) {
  if (!t) return;
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fb);
}

// tileable value-noise fbm, for the mist and the moon's face
function noiseTexture(N) {
  const R = mulberry32(SEED + 99), oct = [[8, 0.5], [16, 0.25], [32, 0.15], [64, 0.1]];
  const grids = oct.map(([p]) => Float32Array.from({ length: p * p }, R));
  const out = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    oct.forEach(([p, a], k) => {
      const fx = x / N * p, fy = y / N * p, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const g = grids[k], x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
      const a00 = g[y0 * p + x0], a10 = g[y0 * p + x1], a01 = g[y1 * p + x0], a11 = g[y1 * p + x1];
      v += a * (a00 + (a10 - a00) * tx + (a01 - a00) * ty + (a00 - a10 - a01 + a11) * tx * ty);
    });
    out[y * N + x] = Math.round(clamp(v, 0, 1) * 255);
  }
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}

function glInit() {
  gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "low-power" });
  if (!gl) throw new Error("WebGL2 is not available");
  floatOK = !!gl.getExtension("EXT_color_buffer_float");
  PR = {
    bg: program(VS_FULL, FS_BG),
    trees: program(VS_FULL, FS_TREES),
    sprite: program(VS_SPRITE, FS_SPRITE),
    plant: program(VS_PLANT, FS_PLANT),
    final: program(VS_FULL, FS_FINAL),
  };
  // texture units: 0 mask, 1 light field, 2 noise, 3 scene
  for (const k in PR) {
    const { p, u } = PR[k];
    gl.useProgram(p);
    [["uMask", 0], ["uLight", 1], ["uNoise", 2], ["uScene", 3]].forEach(([n, v]) => u[n] && gl.uniform1i(u[n], v));
  }
  quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  fsVao = gl.createVertexArray();
  gl.bindVertexArray(fsVao);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  bLight = makeBatch(4000); bSky = makeBatch(32); bFar = makeBatch(7000);
  bMid = makeBatch(9000); bNear = makeBatch(9000); bTop = makeBatch(256);
  BATCHES = [bLight, bSky, bFar, bMid, bNear, bTop];
  texBlack = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texBlack);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  texNoise = noiseTexture(256);
  texMask = gl.createTexture();
  plantVao = gl.createVertexArray(); plantBuf = gl.createBuffer(); plantIbo = gl.createBuffer();
  fboLight = fboScene = null;
}

// render targets, mask and plant mesh for the current size (scenery.js has rebuilt them)
function glResize() {
  freeTarget(fboLight); freeTarget(fboScene);
  fboLight = makeTarget(Math.max(1, Math.ceil(view.W / 4)), Math.max(1, Math.ceil(view.H / 4)), floatOK);
  fboScene = makeTarget(view.W, view.H, floatOK);
  lightScale = fboLight.float ? 1 : 4;

  gl.bindTexture(gl.TEXTURE_2D, texMask);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  maskCanvas.width = maskCanvas.height = 1; // the GPU has it now; free the 2D canvas memory

  gl.bindVertexArray(plantVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, plantBuf);
  gl.bufferData(gl.ARRAY_BUFFER, plantData, gl.STATIC_DRAW);
  for (const [loc, size, off] of [[0, 4, 0], [1, 4, 16], [2, 3, 32]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 44, off);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, plantIbo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, plantIdx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  plantCount = plantIdx.length;
}

// Canvas size: device pixels, at most 2x and about 3.7 megapixels (4K screens render a bit softer).
function resize() {
  const cw = Math.max(1, innerWidth), ch = Math.max(1, innerHeight);
  let sc = Math.min(window.devicePixelRatio || 1, 2);
  if (cw * ch * sc * sc > 3.7e6) sc = Math.sqrt(3.7e6 / (cw * ch));
  const W = Math.max(2, Math.round(cw * sc)), H = Math.max(2, Math.round(ch * sc));
  const k = W / H / view.A;
  view.W = W; view.H = H; view.A = W / H; view.px = 1 / H; view.cssW = cw; view.cssH = ch;
  canvas.width = W; canvas.height = H;
  if (Math.abs(k - 1) > 1e-6) for (const list of [flies, motes, bokeh]) for (const o of list) o.x *= k;
  layout();
  buildMasks();
  buildPlants();
  if (gl && !gl.isContextLost()) glResize();
}

const fract = (x) => x - Math.floor(x);
const bindTex = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };

function useSprites(occ, out, lightPass) {
  const { p, u } = PR.sprite;
  gl.useProgram(p);
  gl.uniform1f(u.uA, view.A);
  gl.uniform1f(u.uLS, lightScale);
  gl.uniform2f(u.uRes, view.W, view.H);
  gl.uniform1f(u.uOcc, occ);
  gl.uniform1f(u.uOut, out);
  gl.uniform1f(u.uLP, lightPass ? 1 : 0);
}

function render() {
  if (!gl || lost || !fboScene) return;
  drawAll();
  const W = view.W, H = view.H, A = view.A, px = view.px, sky = S.sky / 100, moon = S.moon ? 1 : 0;

  // 1. light field
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboLight.fb);
  gl.viewport(0, 0, fboLight.w, fboLight.h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  bindTex(0, texMask); bindTex(1, texBlack); bindTex(2, texNoise); bindTex(3, null);
  useSprites(0, 1 / lightScale, true);
  drawBatch(bLight);

  // 2. scene
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboScene.fb);
  gl.viewport(0, 0, W, H);
  bindTex(1, fboLight.tex);
  gl.disable(gl.BLEND);
  let u = PR.bg.u;
  gl.useProgram(PR.bg.p);
  gl.uniform4f(u.uV, A, px, HORIZON, time % 3600);
  gl.uniform4f(u.uSky, sky * 1.5, sky * 2.0, S.mist ? 0.6 : 0, lightScale);
  gl.uniform4f(u.uMoon, MOON.x, MOON.y, MOON.r, moon);
  gl.uniform4f(u.uMist, fract(time * 0.011), fract(time * 0.0023), fract(-time * 0.019), fract(time * 0.004));
  gl.uniform1f(u.uFarLod, Math.max(0, Math.log2(0.0035 * maskPxH)));
  gl.bindVertexArray(fsVao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  useSprites(1, 1, false);
  drawBatch(bSky);
  useSprites(0, 1, false);
  drawBatch(bFar);

  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  u = PR.trees.u;
  gl.useProgram(PR.trees.p);
  gl.uniform4f(u.uT, Math.max(0, Math.log2(0.008 * maskPxH)), lightScale, sky, A);
  gl.uniform4f(u.uMoon, MOON.x, MOON.y, MOON.r, moon);
  gl.bindVertexArray(fsVao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.blendFunc(gl.ONE, gl.ONE);
  useSprites(0, 1, false);
  drawBatch(bMid);

  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  u = PR.plant.u;
  gl.useProgram(PR.plant.p);
  gl.uniform1f(u.uA, A);
  gl.uniform1f(u.uPx, px);
  gl.uniform3f(u.uPh, (time * 0.8) % TAU, (time * 1.9) % TAU, (time * 3.7) % TAU);
  gl.uniform3f(u.uWind, wind.amp, wind.gustX, wind.gustAmp);
  gl.uniform2f(u.uRes, W, H);
  gl.uniform1f(u.uLS, lightScale);
  gl.bindVertexArray(plantVao);
  gl.drawElements(gl.TRIANGLES, plantCount, gl.UNSIGNED_INT, 0);

  gl.blendFunc(gl.ONE, gl.ONE);
  useSprites(0, 1, false);
  drawBatch(bNear);
  drawBatch(bTop);

  // 3. tone map to the screen
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.BLEND);
  bindTex(3, fboScene.tex);
  u = PR.final.u;
  gl.useProgram(PR.final.p);
  gl.uniform1f(u.uLS, lightScale);
  gl.uniform1f(u.uBloom, 0.03);
  gl.uniform1f(u.uTone, fboScene.float ? 1 : 0);
  gl.bindVertexArray(fsVao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  bindTex(3, null);
  gl.bindVertexArray(null);
}
