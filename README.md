# Open Skies

Fly the VF-16 Kestrel in three single-player combat missions or choose any of six aircraft for
free flight along a procedural coastline. The game runs in a WebGL 2 browser. Three.js, menu art
and fonts are local. Aircraft, flight scenery and sounds are generated in code.

## Android

The [Android project](android/README.md) packages the game for offline use in landscape mode.
It supports Android 8.0 or later with WebGL 2 and a current Android System WebView. Hold
**Track** with one thumb and use **Gun**, **Missile** or **Flare** with the other.

## First sortie

Select **Coastal Watch** and launch. Hold **T** to steer toward the selected fighter. When its
bracket turns green, press **K** once. Watch for the explosion before spending another missile.
Use **Tab** to change targets. The edge arrow points toward the selected contact.

- **Coastal Watch** starts with a tail chase. Two wingmen approach from the flank after the first kill.
- **Red Horizon** puts two strike jets on course for Saddle Ridge. The clock estimates when the
  nearest one will reach the airfield. Destroy them before the deadline, then clear the escort.
- **Nightfall** ends with an ace over Vesper. The ace can decoy a missile and survive another hit.
  Save missiles for the second wave or close in with the cannon.

Each flight starts with four missiles and five flare salvos. A missile needs a steady lock
between 180 m and 4.5 km. Inside 1.45 km, aim at the white lead circle and use short cannon
bursts to avoid overheating. Hold fire too long and the barrel must cool before it fires again.
Drop flares inside 1.9 km of an incoming missile, or bank hard to try to outturn it. Pursuit
assist uses the same flight controls as manual flight. You still manage speed, weapons and terrain clearance.

Kills earn 1,000 points each or 1,800 for the ace. A cannon finish adds 350 points.
Completing a mission adds a time bonus and five points per percent of remaining hull.
The browser saves your best successful score per mission when local storage is available.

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
| `T` (hold) / `Tab` | Pursuit assist / change target |
| `J` (hold) / `K` / `L` | Cannon / missile / flares |
| `H` | Pause and show controls |
| `S` / `W` or `↓` / `↑` | Pull up / push down |
| `A` / `D` or `←` / `→` | Roll |
| `Q` / `E` | Rudder (steers on the ground) |
| `Shift` / `X` | Throttle up / down (past 90% lights the afterburner) |
| `Space` or `B` | Wheel brakes on the ground, airbrake in flight |
| `G` | Landing gear |
| `F` | Flaps: up, take-off, landing |
| `C` | Next view: chase, cockpit, fly-by |
| Mouse drag / wheel | Look around / zoom |
| `R` | Ring course on or off in free flight |
| `N` | Next time of day in free flight |
| `M`, `Esc` | Mute, pause |
| `Enter` | Start the flight again |

On a gamepad the left stick flies and the triggers set throttle. Hold the left bumper for pursuit
and the right bumper for the cannon. Use D-pad up to switch targets, right for missiles and left
for flares. Touch screens have a stick, throttle slider and action buttons.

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

## Testing

Run `npm test` with Node.js 22.15+ or 24+. The tests use vendored Three.js and require no
dependency installation. They cover weapons, countermeasures, engine response, mission failure
and simulated flights through all three missions at 20, 60 and 120 simulation updates per second.

## Assets

Menu art was generated for this project. The Anton and Barlow fonts are distributed under
the SIL Open Font License. See the license files in `assets/`.

## Layout

```
index.html          page, menu and overlays
css/style.css       interface styling
js/main.js          boot, game states, frame loop
js/operations.js    mission selection and briefing
js/combat.js        enemy aircraft, weapons, scoring and pursuit assist
js/combatHud.js     combat instruments and targeting
js/battlefield.js   combat effects and pooled meshes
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
