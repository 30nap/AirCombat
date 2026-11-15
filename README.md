# Open Skies

An open-world flight simulator that runs in the browser. Six aircraft, six airfields, four towns and an
endless procedurally generated coastline to fly over. No build step and no downloads at runtime:
three.js is vendored and every model, texture and sound is generated in code.

## Run it

Any static file server works. From the repository root:

```sh
python3 -m http.server 8080
# or: npx serve .
```

Then open <http://localhost:8080>. Opening `index.html` straight from disk does not work, because
browsers refuse to load ES modules from `file://`.

It can be hosted as-is on GitHub Pages or any static host.

## Aircraft

| Aircraft | Kind | Notes |
| --- | --- | --- |
| VF-16 Kestrel | Light fighter | Fly-by-wire, afterburner, turns best near 350 kt |
| SK-27 Zmey | Heavy twin-engine fighter | Fastest, heavier on the controls |
| A-9 Boar | Ground-attack jet | Straight wing, slow and steady |
| Stallion Mk IV | Piston warbird | Tail-dragger, no computers |
| Skylark 172 | Light aircraft | Fixed gear, the easy one to land |
| Meridian 320 | Airliner | 64 tonnes, needs the whole runway |

## Controls

| Key | Action |
| --- | --- |
| `S` / `W` or `↓` / `↑` | Pull up / push down |
| `A` / `D` or `←` / `→` | Roll |
| `Q` / `E` | Rudder (steers on the ground) |
| `Shift` / `X` | Throttle up / down (past 90% lights the afterburner) |
| `Space` or `B` | Wheel brakes on the ground, airbrake in flight |
| `G` | Landing gear |
| `F` | Flaps: up, take-off, landing |
| `C` | Next view: chase, cockpit, fly-by |
| Mouse drag / wheel | Look around / zoom |
| `R` | Ring course on or off |
| `N` | Next time of day |
| `M`, `Esc` | Mute, pause |
| `Enter` | Start the flight again |

A gamepad works (left stick flies, triggers set the throttle), and phones get an on-screen stick,
throttle slider and buttons.

## What is in it

- **Flight model** (`js/physics.js`): lift, drag and thrust from angle of attack and dynamic pressure,
  stalls, G limits, afterburner, flaps, gear, wheel brakes, and landings that are scored by sink rate.
- **World** (`js/world/`): quadtree level-of-detail terrain from simplex noise, a splat shader for fields,
  forest, rock, snow, beaches and painted runways, instanced trees, an ocean with sky reflection and sun
  glitter, billboard cumulus clouds, aerial-perspective fog, and five times of day from morning to a
  moonlit night with lit towns and runway lights.
- **Aircraft** (`js/aircraft/`): models lofted from cross-sections and airfoil wings, with generated
  liveries, animated gear, tailplanes, propellers, afterburner plumes and navigation lights.
- **Things to do**: free flight, a timed ring course from the home airfield, touch-and-goes at any of
  the six runways, and other traffic in the sky to go and look at.

Graphics has three settings in the menu (Fast, Balanced, Detailed). `?q=low|medium|high` on the URL
overrides it.

## Layout

```
index.html          page, menu and overlays
css/style.css       interface styling
js/main.js          boot, game states, frame loop
js/physics.js       flight dynamics
js/camera.js        chase / cockpit / fly-by camera
js/hud.js           canvas HUD
js/input.js         keyboard, mouse, gamepad, touch
js/audio.js         synthesised engine and cue sounds
js/effects.js       particles and vapour trails
js/traffic.js       other aircraft and the ring course
js/world/           terrain, water, sky, clouds, airports, towns
js/aircraft/        aircraft data and procedural models
vendor/three/       three.js r187 (MIT)
```
