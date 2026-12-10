# Flare

A side-view regional airliner landing game. Step 1: the core flying and landing prototype.

## Run

```sh
npm install
npm run dev        # http://localhost:5173 (Vite picks the next free port if that one is busy)
npm test           # flight model, gear, grading and autoland tests
npm run build      # type-check and production build into dist/
```

Click or press a key once in the page to turn on sound (browsers block audio until then).

## Controls

| Key | Action |
| --- | --- |
| ← → / A D | Nose up / down (hold Shift for fine control) |
| ↑ ↓ / W S | Throttle up / down, X for idle; ↓ again at idle on the ground for reverse |
| F / Shift+F | Flaps down / up one stage (0, 1, 2) |
| G | Landing gear |
| Space / B | Wheel brakes |
| I / Shift+I | Engine start or relight / shutdown |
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
