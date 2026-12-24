# Flare

A side-view regional turboprop game. Practice a final approach into Brennan Bay or start cold at Ashford and fly the whole route.

## Run

```sh
npm install
npm run dev        # http://localhost:5173 (Vite picks the next free port if that one is busy)
npm test           # flight model, gear, grading and autoland tests
npm run build      # type-check and production build into dist/
```

Click or press a key once in the page to turn on sound (browsers block audio until then).

## First approach

On the menu, press **L** to cycle lighting and **V** to cycle wind, or click the setting.
Lighting starts at golden hour. Variable wind generates a new forecast each flight.
Try Calm for practice, then Breezy or Gusty. Press **F** to set how often failures occur (off by default). Press **1** for final approach or **2** for the full flight.

On final, lower the gear with **G** and select flaps 2 with **F**. Aim for two white and
two red PAPI lights. More white means high, more red means low. The cyan target vertical
speed follows the current groundspeed on a 3° path. The magenta REF is the full-flap
landing reference speed. As the runway comes up, ease the nose up with **Shift + ←**,
bring the power to idle with **X**, then brake with **Space** after touchdown.

## Failures

With failures on, one of these can happen on a flight. A checklist opens at the top left and
ticks off each item as you do it.

**Gear jam:** you select gear down, the gear stays up and
**GEAR JAMMED** lights. Press **E** to let it fall under gravity. That takes 25 seconds
instead of 6 and the gear then stays down, so lower the gear early or climb to buy time.

**Flap jam:** the flaps can retract but not extend, and **FLAPS JAMMED** lights when you select
more. There is no fix. The magenta REF rises to suit the flaps you have, so land faster and
leave more runway to stop.

**Engine failure:** one engine stops and its propeller drags. Press **I** to try a relight, which
works about half the time, or **R** to feather the propeller and remove the drag. On one engine,
flaps 1 leaves some climb in hand. With full flaps and the gear down there is almost none.

**Engine fire:** press **R** within 60 seconds to shut the engine down and fire the
extinguisher, or the aircraft is lost. A burnt engine cannot be relit.

## Controls

| Key | Action |
| --- | --- |
| ← → / A D | Nose up / down (hold Shift for fine control) |
| ↑ ↓ / W S | Throttle up / down, X for idle; ↓ again at idle on the ground for reverse |
| F / Shift+F | Flaps down / up one stage (0, 1, 2) |
| G | Landing gear |
| E | Alternate gear extension, with the gear lever down |
| Space / B | Wheel brakes |
| I / Shift+I | Engine start or relight / shutdown, both engines |
| R | Secure a failed engine: shut down, feather, fire the extinguisher |
| H | Toggle the best-landing ghost |
| T | Cycle cruise simulation speed (1× / 2× / 4×, Shift+T for 1×) |
| + / − / 0 or mouse wheel | Zoom / reset zoom |
| Esc / P | Pause; Backspace restarts the flight |
| M | Mute |
| / | Controls overlay |
| ` | Physics debug overlay |

After a landing: Enter to fly again, R to watch the replay (Space pause, ← → speed, C camera).

## Tuning

Everything that shapes the flight feel is in `src/config/physicsConfig.ts`: mass and inertia, the
lift curve and stall break, flap stages, pitch stability and damping, engine spool times, oleo gas
springs and dampers, tyre and brake friction, and wind. Game-level settings (title, airports,
camera, grading bands, replay length) are in `src/config/gameConfig.ts`.

Run `npm test` after tuning: the tests check stall speeds, hands-off approach stability, the stall
break, parked attitude, takeoff distance, gear collapse limits and a full automated landing.

## Developer URL options

- `?scenario=approach` or `?scenario=flight` skips the menu
- `&autopilot=1` lets the built-in autopilot fly the approach
- `&skip=90` fast-forwards that many seconds
- `&tod=day|golden|dusk` fixes the time of day

## Layout

```
src/
  config/   physicsConfig.ts, gameConfig.ts
  core/     maths and seeded noise
  sim/      aerodynamics, engine, aircraft rigid body and gear, wind, trim solver, autopilot
  game/     game modes, landing monitor and grading, replay and ghost, GPWS callouts
  input/    keyboard and smoothed cockpit controls
  audio/    procedural Web Audio engine and speech-synthesis callouts
  render/   camera, scenery, airports, aircraft, particles, HUD, screens
tests/      vitest suites
```
