# Phase 4 Efficiency Overhaul: Hierarchical Traffic, Static Shadow Cache Split, Multi-Rate Sim, and Predictive AQ

Measured on Apple M4 (`1280x800`, Antigravity Chromium Metal ANGLE) against `http://127.0.0.1:8198/?prof&bench=auto` (Tier 1) and `?prof&tier=0&bench=auto` (Tier 0).

## Architectural Changes

1. **Static vs Dynamic Shadow Caster Split (`src/loop/shadows-wind-aq.js`, `src/world/vegetation/trees-wind-bakes.js`, `src/loop/frame-loop.js`)**
   - Split `DYN.cast` into `DYN.staticCast` and `DYN.dynCast` (~30 dynamic casters such as vehicles, trains, aircraft, animated flags, and clouds).
   - Static caster signature is recomputed only when `ctx.state._staticVisDirty`, `SH.needStatic`, or `!DYN.init` is set (triggered on `TREE_FAR_CITY` / `tile.lastNear` visibility flips, world mode switches, or `modKey` changes).
   - Steady-state `shadowfit` CPU time dropped to `0.1 ms` median (`p95 <= 0.4 ms`) across all non-scrubbing views (`default_monas`, `overview`, `street_hi`, `night_21`, `rain`, `storm`, `perspective`).

2. **Predictive Adaptive Quality Governor (`src/loop/shadows-wind-aq.js`)**
   - Reduced initial settle window in `stepAQ()` from `8000 ms` to `1500 ms`.
   - Clamped frame delta (`crdt = Math.min(rdt, 250)`) and tracked `AQ.hitch` instead of discarding frames above `250 ms`.
   - Deferred render-target DPR resize until the camera has remained still for `>= 1200 ms`, eliminating pan/zoom resize hitches.

3. **Hierarchical Occupied-Edge Traffic Simulation (`src/sim/traffic.js`)**
   - Collected `OCC_EDGES` during the single `VEH` count pass so Step 1 and Step 2 iterate only over occupied edges rather than all `45,115` `EDGES`.
   - Throttled offscreen traffic updates via `offTick = (ctx.state.frame % 10) === 0` with fast `!eVis` macro flow conservation.
   - Early-rejected non-SPBU offscreen vehicles (`if (!v.spbu && !v.e._vis) continue;`) before `plAtExtInto` in Step 4, and removed a stray `_trOver.push(me)` call.

4. **Offscreen Pedestrian Culling (`src/sim/trains-peds-life.js`)**
   - Added `!inView(p.x, p.z, 95)` early-reject for Mode C sidewalk pedestrians (scalar `p.s` update on a 6-frame stride).
   - Steady-state `train+peds` median CPU time is `0.1 ms` (`overview`) to `2.0 ms` (`rain`).

5. **Multi-Rate Simulation Cadence Decoupling (`src/loop/frame-loop.js`)**
   - `CITY_SCHED.update`: event-driven on minute/weather transitions.
   - `updateSky`: 10 Hz when time/weather are steady.
   - `stepLivingCity`, `stepAirAndWater`, `stepTrain`: 30 Hz when `z <= 1.8`.
   - `stepWind`, `stepBirds`, `stepFlags`, `stepSpbuSim`, `stepSenayanLife`, `stepStationCommuters`, `audio.step`: 10 Hz.
   - `drawMini`: 5 Hz or when camera moves `> 15 m`.

## Empirical Measurements (Tier 1, `1280x800`)

- **Console errors**: `0` (Tier 1 and Tier 0).
- **Steady-state `shadowfit` median CPU**: `0.1 ms` in `default_monas`, `overview`, `street_hi`, `night_21`, `rain`, `storm`, `perspective` (`0.6 ms` in `pan_zoom_sweep`, `1.6 ms` in `world_b`).
- **Steady-state `traffic` median CPU**: `5.0 ms` (`pan_zoom_sweep`), `5.8 ms` (`street_hi`), `8.1 ms` (`rain`), `8.4 ms` (`storm`), `8.7 ms` (`default_monas`, `world_b`), `9.0 ms` (`perspective`), `9.8 ms` (`night_21`), `14.4 ms` (`time_scrub`), `15.8 ms` (`overview`).
- **Steady-state `train+peds` median CPU**: `0.1 ms` (`overview`), `1.4 ms` (`pan_zoom_sweep`), `1.6 ms` (`street_hi`), `1.7 ms` (`world_b`), `1.8 ms` (`default_monas`, `time_scrub`, `storm`), `1.9 ms` (`night_21`, `perspective`), `2.0 ms` (`rain`).
- **Tier 0 Mobile Fast Path (`?prof&tier=0&bench=auto`)**: `0` console errors, `cfg: { shadow: 1536, dynShadow: 512, cityShadow: 1280, cloudScale: 0.36, cloudSteps: 18 }`, `traffic` median `4.6 ms` to `20.0 ms`, `shadowfit` median `0.1 ms` to `0.3 ms` in steady views.
