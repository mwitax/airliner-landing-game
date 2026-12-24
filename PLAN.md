# Plan

An original side-view regional-airliner landing game. Working title "Flare" is a placeholder
(change `title` in `src/config/gameConfig.ts`). The game must stay fully original: no names, art,
sounds or code from any existing game.

Build in stages and get each one feeling right before starting the next. Commit messages end with
the task numbers below, e.g. `(2.1-2.3)`.

## Step 1: Core flying and landing prototype (done, commit 29b5ea0)

- [x] 1.1 Fixed-timestep flight physics: AoA, lift and drag curves, stall with buffet and nose drop,
  ground effect, wind shear and gusts, oleo gear (gas spring, tyre, rebound damping), braking,
  spoilers, tailstrike, gear collapse. All constants in `src/config/physicsConfig.ts`.
- [x] 1.2 Cockpit controls (pitch, throttle, flaps 0/1/2, gear, brakes, engine start/relight) and
  procedural Web Audio: engine by RPM, wind, stall horn and shaker, touchdown sounds, speech GPWS
  callouts (500 … 10, RETARD, SINK RATE, TOO LOW GEAR/FLAPS).
- [x] 1.3 High-DPI Canvas 2D world with depth perspective, three times of day, parallax clouds,
  runways with full markings, PAPI and approach lights, windsock, animated control surfaces, tyre
  smoke; glass-cockpit HUD (speed and altitude tapes, ADI with flight-path marker and AoA, VSI,
  engine/flaps/gear, vertical profile).
- [x] 1.4 Landing grade (BUTTER / FIRM / HARD / named failure, score out of 100), instant replay
  of the last 15 s plus rollout with a trackside camera, best-landing ghost saved to localStorage.
- [x] 1.5 Hands-on playtest and tuning (on branch `stage1-playtest-polish`).
  - Pitch feel tuned: higher `stickRiseRate`/`elevatorRate`/`cmq`, moderate `cmElevator` (`0.48`), faster `autoTrimRate`, and `Shift` fine-control scaling on stick rise rate.
  - GPWS and audio tuned: separated `20` and `RETARD` callouts (`< 15 ft` without clobbering), softened turbine whine, tuned voice rate/pitch (`1.15`/`0.85`).
  - Reverse thrust & idle creep: snappier reverser transition (`0.85s`) with prop-wash spray particles; added `groundIdleThrustFraction` (`0.015`) so ground idle slowly decelerates to a stop on the runway instead of creeping at 16 kt forever.
  - HUD/UX polish: visible `TRIM` indicator, runway remaining (`FT REM`), dimmed PAPI when not on approach, VSD Top-of-Descent marker, `1×/2×/4×` cruise speed-up (`T`), smooth cloud shading, clickable pause/results/replay-scrub overlays, and cold-start light/N1 fixes.

## Step 2: Failures and checklists

- [ ] 2.1 Failure framework: seeded, telegraphed failures (warning light, then symptom), not
  instant random punishment. Difficulty setting for failure rate.
  - Done: seeded roll per flight, menu setting (off, occasional, every flight), warning and prompt. Used by the gear, flap and engine failures, one per flight.
- [x] 2.2 Engine failure and fire: single-engine (asymmetric thrust shown as yaw/drag), fire
  warning, extinguisher, relight attempts.
  - Yaw cannot show in a side view, so the dead engine's drag stands in for it until it is feathered.
- [ ] 2.3 Gear faults: gear that will not extend, alternate (gravity) extension, partial gear.
  - Done: jam and alternate extension. Partial gear remains.
- [x] 2.4 Flap faults: jammed flaps, flapless landing with a higher Vref.
- [ ] 2.5 Electronic checklist panel: items per failure, the player works through them.
- [ ] 2.6 Decisions and combinations: divert or continue, failures combined with crosswind,
  gusts or night.

## Step 3: Career, rival airlines, newspaper

- [ ] 3.1 Route map with several airports (different runway lengths, elevations, approaches).
- [ ] 3.2 Fleet of aircraft types (turboprop, regional jet, seaplane) as config entries.
- [ ] 3.3 Money, passengers, satisfaction, fuel and upgrades.
- [ ] 3.4 AI rival airlines that bid for routes and react to your safety record.
- [ ] 3.5 Newspaper front page after each flight, driven by the flight result and the world.
- [ ] 3.6 Ironman career (permadeath) and relaxed sandbox modes.

## Step 4: Replayability and reach

- [ ] 4.1 Daily challenge: same seed (weather, failure, airport) for everyone.
- [ ] 4.2 Leaderboards (small backend).
- [ ] 4.3 Procedurally generated airports (short strips, valleys, carrier deck, frozen lake).
- [ ] 4.4 Gamepad and touch controls; mobile layout.
- [ ] 4.5 Optional real-world weather (METAR) for a chosen airport.

## Known limits of the prototype

- In 2D the aircraft cannot turn, so a go-around past the runway ends with a "press Backspace"
  prompt. Step 3 needs a solution (a turn animation, or a loop back to final).
- Keyboard and mouse overlay clicks only (no gamepad/touch yet).

## Working on it

- `npm run dev`, `npm test`, `npm run build`. Port 5173 is often taken on this machine; Vite picks
  the next free one.
- Dev URL options: `?scenario=approach|flight&autopilot=1&skip=90&tod=day|golden|dusk`. In dev
  builds `window.__game` exposes the game for inspection.
- Visual checks were done by driving headless Chrome over the DevTools protocol and taking
  screenshots (script not kept in the repo).
- Layout: `src/sim` (physics, no DOM), `src/game` (modes, grading, replay, callouts),
  `src/render` (camera, scenery, aircraft, HUD, screens), `src/audio`, `src/input`,
  `src/config`.
