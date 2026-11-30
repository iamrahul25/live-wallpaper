/*
 * config.js — URL options, saved Customize values and the live settings object `S`.
 *
 * Defines: canvas, params, clamp, num, truthy, SAVED, S, STILL
 * Uses:    the <canvas id="c"> in index.html, and window.__lwProps when the app injected it
 *
 * S (live settings; Customize names in brackets, see LivelyProperties.json):
 *   fps        frame-rate cap                                        [fps 15..60]
 *   fireflies  number of fireflies, 0..250                           [fireflies]
 *   palette    0 magical mix, 1 classic gold, 2 moonlit cyan,
 *              3 twilight violet, 4 ember                            [palette]
 *   sync       how strongly flashes pull neighbours into step, 0..100 [sync]
 *   sky        stars and the faint glow above the trees, 0..100      [sky]   (0 = pure black sky)
 *   wind       breeze through the grass and ferns, 0..100            [wind]
 *   trails     short light trails behind flashing fireflies          [trails]
 *   bokeh      big out-of-focus lights drifting close to the camera  [bokeh]
 *   mist       low mist in the meadow, seen only where light hits it [mist]
 *   moon       thin crescent moon                                    [moon]
 *   events     shooting stars and the occasional great sync wave     [events]
 *   clicks     react to clicks on the desktop                        [clicks]
 *
 * URL options win over saved values (handy for testing):
 *   ?fps=30 ?fireflies=130 ?palette=0 ?sync=55 ?sky=45 ?wind=35 ?trails=0 ?bokeh=0 ?mist=0 ?moon=0
 *   ?events=0 ?clicks=0 ?seed=n ?t=seconds ?still
 */
"use strict";

const canvas = document.getElementById("c");
const params = new URLSearchParams(location.search);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SAVED = (typeof window.__lwProps === "object" && window.__lwProps) || {};

function opt(url, saved, def) {
  if (params.has(url)) return params.get(url);
  if (saved in SAVED) return SAVED[saved];
  return def;
}
const truthy = (v) => v === true || v === 1 || v === "1" || v === "true";
const num = (v, def) => (v === null || v === "" || !Number.isFinite(+v) ? def : +v);

const S = {
  fps: clamp(num(opt("fps", "fps", 30), 30), 10, 144),
  fireflies: clamp(Math.round(num(opt("fireflies", "fireflies", 130), 130)), 0, 250),
  palette: clamp(Math.round(num(opt("palette", "palette", 0), 0)), 0, 4),
  sync: clamp(num(opt("sync", "sync", 55), 55), 0, 100),
  sky: clamp(num(opt("sky", "sky", 45), 45), 0, 100),
  wind: clamp(num(opt("wind", "wind", 35), 35), 0, 100),
  trails: truthy(opt("trails", "trails", true)),
  bokeh: truthy(opt("bokeh", "bokeh", true)),
  mist: truthy(opt("mist", "mist", true)),
  moon: truthy(opt("moon", "moon", true)),
  events: truthy(opt("events", "events", true)),
  clicks: truthy(opt("clicks", "clicks", true)),
};
const STILL = params.has("still");
