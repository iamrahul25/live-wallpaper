/*
 * main.js — boot. Loaded last, once every other file has defined its part.
 *
 * Builds the GL scene and the glade for this screen size, then either renders one settled still
 * frame (?still&t=seconds) or pre-runs three seconds so the fireflies are already mid-flash, and
 * starts the frame loop.
 */
"use strict";

try {
  glInit();
  resize();
  ambientInit();
  setFlyCount(S.fireflies);
  if (STILL) {
    const t0 = time || 30;
    time = 0;
    for (let i = 0, n = Math.round(t0 * 30); i < n; i++) step(1 / 30);
    render();
  } else {
    for (let i = 0; i < 90; i++) step(1 / 30);
    raf = requestAnimationFrame(frame);
  }
} catch (e) {
  fail(e);
}
