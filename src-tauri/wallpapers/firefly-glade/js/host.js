/*
 * host.js — everything the outside world can call: the Live Wallpaper app, Lively, a browser.
 *
 *   window.__lwSettings({ fps, fireflies, palette, ..., paused })   any subset of S, plus paused
 *   window.livelyPropertyListener(name, value)   one Customize-panel / Lively property (LivelyProperties.json)
 *   window.livelyWallpaperPlaybackChanged(json)  Lively pause/resume
 *   window.__lwClick(x, y)                       a desktop click, 0..1 of the screen (y down)
 *   window.__lwInteract(x, y)                    a click in world units (y up; tests)
 *   window.__lwStep(n, dt)                       manual stepping, only with ?debug
 *
 * Defines: fail(), applySetting(), the window hooks above, resize/visibility/context-loss/battery/pointer listeners
 * Uses:    S, setPaused, setFlyCount, clickAt, interact, pointer, resize, render, glInit, PALETTES
 */
"use strict";

function fail(e) {
  console.error("Firefly Glade:", e);
  document.body.style.background = "radial-gradient(ellipse at 50% 75%, #0c1a0c, #000 55%)";
  canvas.style.display = "none";
}

const BOOL_SETTINGS = ["trails", "bokeh", "mist", "moon", "events", "clicks"];

function applySetting(name, v) {
  if (name === "fps") S.fps = clamp(num(v, 30), 10, 144);
  else if (name === "fireflies") { S.fireflies = clamp(Math.round(num(v, 130)), 0, 250); setFlyCount(S.fireflies); }
  else if (name === "palette") S.palette = clamp(Math.round(num(v, 0)), 0, PALETTES.length - 1);
  else if (name === "sync" || name === "sky" || name === "wind") S[name] = clamp(num(v, S[name]), 0, 100);
  else if (BOOL_SETTINGS.includes(name)) S[name] = truthy(v);
  else return;
  if (STILL) render();
}

canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lost = true; });
canvas.addEventListener("webglcontextrestored", () => {
  lost = false;
  try { glInit(); resize(); setPaused(!running); if (STILL) render(); } catch (e) { fail(e); }
});
document.addEventListener("visibilitychange", () => { last = 0; });
// redrawing the trees takes a moment, so wait until the window stops changing size
let resizeTimer = 0;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { try { resize(); if (STILL) render(); } catch (e) { fail(e); } }, 120);
});
if (navigator.getBattery) navigator.getBattery().then((b) => { const u = () => { onBattery = !b.charging; }; b.addEventListener("chargingchange", u); u(); }).catch(() => {});

// clicks forwarded by the app from the bare desktop (x, y: 0..1 of the screen)
window.__lwClick = clickAt;
window.__lwInteract = (x, y) => { interact(x, y); if (STILL) render(); };
// clicks and hover that reach the page directly (library preview, a plain browser)
addEventListener("pointerdown", (e) => { if (e.button === 0) clickAt(e.clientX / innerWidth, e.clientY / innerHeight); });
addEventListener("pointermove", (e) => {
  pointer.x = e.clientX / innerWidth * view.A;
  pointer.y = 1 - e.clientY / innerHeight;
  pointer.on = true;
});
addEventListener("pointerout", (e) => { if (!e.relatedTarget) pointer.on = false; });
addEventListener("pointerup", (e) => { if (e.pointerType === "touch") pointer.on = false; });
addEventListener("blur", () => { pointer.on = false; });
if (params.has("debug")) window.__lwStep = (n, dt) => { for (let i = 0; i < n; i++) step(dt || 1 / 30); render(); };

window.__lwSettings = (o) => {
  if (!o) return;
  for (const k of Object.keys(S)) if (k in o) applySetting(k, o[k]);
  if (o.paused != null) setPaused(!!o.paused);
};
// One Customize-panel property: called live when the user changes a control, and once per saved
// value after the page loads. Lively calls it the same way. Names: LivelyProperties.json.
window.livelyPropertyListener = (name, val) => applySetting(name, val);
window.livelyWallpaperPlaybackChanged = (data) => {
  try { const o = typeof data === "string" ? JSON.parse(data) : data; setPaused(!!o.IsPaused); } catch (e) { /* ignore */ }
};
