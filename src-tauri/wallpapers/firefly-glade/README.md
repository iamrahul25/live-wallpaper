# Firefly Glade

The edge of a forest at night, made for AMOLED screens. Gold, lime, cyan, violet and pink fireflies drift over a meadow,
flash, and fall into step with each other in waves that roll across the glade. Ferns, grass, dandelion clocks and
glowing mushrooms sway at the bottom of the screen, and spores and out-of-focus bokeh float past. A thin moon sits above
the trees.

Nothing in the scene is lit except by the fireflies, the mushrooms and the flower bells, so most of the screen stays
**true black** (`#000`, pixels off). By default about 60 % of the pixels are exactly zero, and about 85 % with the sky
slider at 0. It uses raw WebGL2, with no libraries and no image files.

## How it draws

The scene uses world units: the screen is 1 unit tall with y pointing up, and x runs from 0 to the aspect ratio. Nothing
depends on the resolution, and portrait screens get the same glade with slimmer trees.

```
1. LIGHT FIELD  quarter resolution: every light source adds a wide soft blob of its colour
2. SCENE        half-float HDR, back to front:
     sky (stars, moon, faint glow over the trees) + far forest (mask R) + mist lit by the light field
     shooting stars · far fireflies
     big framing trees (mask G): rim light = light field x (1 - blurred mask), the blur is a mipmap level
     mid fireflies · mushrooms · far spores
     plants (one swaying mesh, lit by the light field)
     near fireflies · flower bells · sparks · near spores · bokeh · click rings
3. FINAL        tone map, a little bloom, anything under ~2/255 becomes exactly 0, 1/255 dither against banding
```

Every surface reads the light field, so a firefly that drifts past a fern, a vine or the edge of a trunk lights it up as
it goes. The static silhouettes are drawn once per screen size with Canvas2D into a mask image. The plants are one
triangle mesh that the vertex shader bends in the breeze. Hair-thin parts, like dandelion filaments, are widened to one
pixel with soft edges so they never flicker. The work is a fraction of a millisecond of CPU per frame, and the default cap
is 30 FPS.

## Fireflies

- **Depth.** Far flies hover along the forest edge, behind the big trees. Mid flies drift over the meadow, behind the
  plants. Near flies are in front of everything. Nearer means bigger, brighter and faster.
- **Kinds.** Single flash (60 %), double flash (26 %), and slow "glowers" that swell for about 3 s (14 %). Between
  flashes they keep a faint ember that slowly breathes in and out.
- **J-stroke.** While its light is on, a fly dips and then climbs, so its trail draws a J, as real fireflies do.
- **Falling into step.** Each fly is a clock that flashes when it wraps. Every flash sends out a ring that spreads at
  0.55 units/s. When it passes a neighbour that isn't resting after its own flash, it pushes that neighbour's clock
  forward (Mirollo–Strogatz). A neighbour pushed over the edge flashes and sends its own ring, so flashes travel as
  waves. Different periods and some jitter break the sync apart again.
- **Great waves** (events on): every 50–95 s, one slow ring crosses the whole glade and coupling is boosted for about
  25 s. The swarm drifts from scattered twinkling into big synchronized pulses and back.

## Clicks and hover

| Input | What happens |
|-------|--------------|
| click anywhere | A soft ring of light spreads from the spot, and every ready firefly flashes as it passes. Mushrooms and flower bells flare. Sparks rise, nearby flies scatter and then come back to circle the spot |
| mouse over the page (browsers, library preview) | Flies drift toward the pointer and circle it |

The host forwards desktop clicks as `window.__lwClick(x, y)` (`"usesClicks": true` in `wallpaper.json`).

On their own, gusts roll through the grass from the left and lift dandelion seeds. With **events** on, shooting stars
also cross the sky.

## Files

Plain classic scripts that share one global scope. `index.html` loads them in this order.

| File | What it does |
|------|--------------|
| `js/config.js` | URL options, saved Customize values, the live settings object `S` |
| `js/world.js` | World units (`view`), seeded random numbers, noise, palettes, the breeze (`windAt`, mirrored in the plant shader) |
| `js/scenery.js` | Layout, the Canvas2D mask (far forest, framing trees), the plant mesh, where mushrooms, bells and dandelions are |
| `js/flies.js` | Firefly wandering, flashing, sync pulses, trails |
| `js/ambient.js` | Gusts, bokeh, spores and seeds, mushrooms and bells, shooting stars, great waves, clicks |
| `js/gl.js` | Shaders, sprite batches, render targets, sizing, `render()` |
| `js/loop.js` | Clock, `step(dt)`, `drawAll()`, frame loop with FPS cap, pause |
| `js/host.js` | Hooks for the app, Lively and browsers |
| `js/main.js` | Boot. Must stay last. |

## Customization

| Name | Control | Values | Effect (`S` key) |
|------|---------|--------|------------------|
| `fireflies` | slider | 0 – 250 | number of fireflies (`S.fireflies`) |
| `palette` | dropdown | 0 Magical mix, 1 Classic gold, 2 Moonlit cyan, 3 Twilight violet, 4 Ember | firefly, bokeh, mushroom and bell colours (`S.palette`) |
| `sync` | slider | 0 – 100 | how strongly flashes pull neighbours into step. 0 = every fly on its own (`S.sync`) |
| `trails` | checkbox | true / false | light trails behind flashing fireflies (`S.trails`) |
| `bokeh` | checkbox | true / false | out-of-focus lights close to the camera (`S.bokeh`) |
| `mist` | checkbox | true / false | meadow mist, visible only where light hits it (`S.mist`) |
| `moon` | checkbox | true / false | the crescent moon and its faint light on the canopy (`S.moon`) |
| `sky` | slider | 0 – 100 | stars and the glow above the trees. 0 = pure black sky (`S.sky`) |
| `wind` | slider | 0 – 100 | the breeze through the plants (`S.wind`) |
| `events` | checkbox | true / false | shooting stars and great sync waves (`S.events`) |
| `clicks` | checkbox | true / false | react to desktop clicks (`S.clicks`) |
| `fps` | slider | 15 – 60 | frame-rate cap (`S.fps`). On battery it is at most 30 |

Values arrive the same way as for koi-pond: `window.__lwProps` before load, then `livelyPropertyListener(name, value)`.

## Testing

```
python -m http.server 5178 --directory src-tauri/wallpapers
http://localhost:5178/firefly-glade/index.html?still&t=43     one settled, deterministic frame (the thumbnail)
http://localhost:5178/firefly-glade/index.html?debug          window.__lwStep(n, dt) for manual stepping
window.__lwInteract(x, y)                                      click at world (x, y), e.g. (view.A / 2, 0.25)
window.__lwStats()                                             fps, canvas size, HDR on/off, sprite counts
```

`thumb.jpg` is the `?still&t=43` frame at 1280x720, scaled to 640x360 and brightened 1.3x.
