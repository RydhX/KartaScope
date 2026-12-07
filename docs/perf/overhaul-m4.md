# JakSim Engine Overhaul: Architecture & Verified M4 Benchmarks (`perf/efficiency-overhaul`)

## Commit Chain (Phases 0 through 6)

| Phase | Commit | Scope |
| :--- | :--- | :--- |
| Phase 0 + 1 | `0f94dbd` | Fault-safe `tick()` with 10-fault/1s circuit breaker, wall-clock World B eviction, live reveal gate, split GPU timers, truthful RT inventory, `ResourceRegistry`, offline spatial compiler v2 (`jkst` / `jkbk` / `tile-decode.worker.js` / `compiled-loader.js`). |
| Phase 2 | `aa23096` | Prebaked `surf-height.bin.gz` & `core-bakes.bin.gz` fast paths, removed synchronous main-thread `solveDir()` / `requestIdleCallback` wind solver, packed `Float32Array` tree buffers, integer spatial hashes (`_k2`) + `O(N)` `compactTrees`, camera-first `TileStreamManager` (`REAL_BLDG` upload + `attachCpuDropOnUpload`). |
| Phase 3 | `8181719` | Collapsed 6,249 street-furniture `InstancedMesh` draws into 3 HLOD-banded static merged 840m tile meshes (`aStrAnchor`) + 3 unified hardware `InstancedMesh` pools; merged `archSolidPBR_shared` landmarks into 640m cells (`archSolidMerged`) with vertex-baked color & `aArchM`; shared `uRkEnable` program hook removing `_rkNoPiston` clones; fixed `_finalKey` suffix splitting; lean `pedGeo` (604 -> ~148 tris/ped); unified 5 dynamic landmark shader factories. |
| Phase 4 | `fddcace` | `EDGE_TILES` (512m) & incremental `VEH` / `SPBU_VEH` occupancy tracking eliminating all full-`VEH` scans in `stepTraffic`; `PED_TILES` (256m) grid eliminating 11,200-ped scans in `stepPeds`; zero-traverse `renderCityShadow` via dedicated layer 6 + `shadowRegistry`; continuous `time_scrub` shadow amortization (~10.5 Hz sun cascade / ~4.5 Hz city shadow + instant pause settle); staggered fixed-step simulation scheduler removing `frame % 6` pile-ups. |
| Phase 5 | `3d8cd80` | Zero-copy `SceneRenderPass` bypass when `CFG.msaa === 0` & GTAO off (with feedback-loop-safe `composer.swapBuffers` guard); `VolumetricPass` collapsed from 8 HalfFloat RTs to 3 HalfFloat + 2 RGBA8 RTs (`rt2`, `hF0`, `hF1` removed, static spatial IGN fan, midday blur skip, idle 4x4 auto-shrink); `CloudOverlayPass` zero-blit bypass at street level; `BokehPass.fastMode` pre-filter bypass under AQ pressure; independent Dual CPU/GPU AQ governor (`AQ.cpuLvl` + `AQ.lvl`). |
| Phase 6 | `22915ca` + final | Automated regression harness (`soak_all`, `resize_storm`, `cpuMs`/`cpuLvl`/`loopFaults`), plus 3 live runtime bugfixes: CPU-dropped raycast crash (`null[35865]`), airborne `RISE_V` reveal glitch, and Stage 0 Monas Hero Core immediate reveal. |

## Runtime Bugfixes Verified in Phase 6

1. **Building Pick Crash (`Cannot read properties of null (reading '35865')`)**:
   - **Root Cause**: Three.js r180 `checkGeometryIntersection` checks `if (normal)` / `if (uv)` and indexes `normal.array[a * 3]`, which crashed on `PICK[]` geometries whose `normal`/`uv` backing arrays were set to `null` after GPU upload by `GB.build()` and `attachCpuDropOnUpload()`.
   - **Fix**: Masked any CPU-dropped `normal`/`uv`/`uv1` attributes around `ray.intersectObject()` (restored in `finally`), guarded `position`/`aMeta`/`index` backing arrays in `src/ui/camera-picking-hud.js`, and precomputed `boundingBox` + `boundingSphere` prior to GPU drop in `src/world/tile-stream-manager.js`.
2. **Aircraft Vertical Jump Glitch on Initial Load**:
   - **Root Cause**: `patch()` in `src/engine/renderer.js` injected the building-reveal `RISE_V` vertex wave (`_rw.y *= mix(0.015, 1.0, _rk)`) into `jet`, `heli`, `heliR`, and `bird2` materials, crushing airplanes from `y = 320m` down to `4.8m` and rocketing them back up while unpatched contrails stayed at `320m`. `_sim.airAcc` could also skip `stepAirAndWater()` on Frame 1.
   - **Fix**: Added `_noRise` exemption in `src/engine/renderer.js` and forced `_sim.airInit` initialization on Frame 1 in `src/loop/frame-loop.js`.
3. **Delayed Monas Appearance on Initial Camera View**:
   - **Root Cause**: `initMonasHIPlazas` (Tugu Monas 132m, Cawan, Gold Flame, Silang Monas, 4 Reflecting Pools, Istiqlal Minaret/Dome Mastaka, Bundaran HI Plaza) sat at Stage 1 Task #20 behind 19 other districts, with `LMK.flush()` at Task #21.
   - **Fix**: Split `initMonasHeroCore(ctx)` into Stage 0 `coreLandmarks` + immediate `ctx.LMK.flush()`, prioritized central Monas Ring / Thamrin / Kebon Sirih (`lmkFlushCentral`) at the front of Stage 1, trimmed outer-region synchronous traffic boot spawn in `src/sim/traffic.js`, and tightened reveal gate / wave timings in `src/loop/frame-loop.js`.

## Verified Production Measurements (Apple M4, `http://127.0.0.1:8109/`, 1020x922, DPR 1.04)

- **Build & Static Audit**: `npm run audit:perf -- --strict` -> `0 violation(s), 1 note(s)` (15 invariant groups); `npm run build` -> clean `dist/` in `2.46s`.
- **Console & Loop Integrity**: `0` console errors, `0` `#err` banners, `loopFaults: 0` across all 10 `auto` scenarios and `soak_all`.
- **Prebaked City Assets**: `surf`: `prebaked` (`0 ms`), `wf`: `prebaked` (`0 ms`), `aoBake / greenBlur / smogBake / luBake / windField`: `5-6 ms` each, `treePlace`: `401-424 ms`, `tileStream`: `304/304` (`lastPumpMs: 0.7-0.8 ms`).
- **Resource Totals at Monas (`inventory0`)**: `calls: 624`, `geometries: 956` (down from `5,140` pre-overhaul), `textures: 60`, `programs: 264` (down from `429`), `rtCount: 24` (`127.85 MB`, zero `vol.rt2`/`hF0`/`hF1`).

### Automated Benchmark Scenarios (`?prof&bench=auto`)

Note: captured while a second live JakSim dev instance on `:8098` shared the same Apple M4 ANGLE Metal GPU process, so raw GPU pass durations reflect dual-instance GPU contention; CPU timings, draw calls, program/geometry counts, and spike bounds reflect actual engine work.

| Scenario | medMs | p95Ms | maxMs | over100 | cpuMs | calls | traffic med | train+peds med | aqLvl / cpuLvl | loopFaults |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: | ---: |
| `default_monas` | 58.8 | 75.7 | 260.0 | 1 | 24.55 | 626 | 3.0 ms | 0.5 ms | 3 / 2 | 0 |
| `overview` | 69.2 | 86.7 | 149.7 | 2 | 28.20 | 1730 | 9.0 ms | 0.2 ms | 3 / 2 | 0 |
| `street_hi` | 43.4 | 84.9 | 150.1 | 1 | 29.48 | 810 | 1.1 ms | 0.3 ms | 3 / 2 | 0 |
| `pan_zoom_sweep` | 46.9 | 95.5 | 160.9 | 5 | 21.11 | 138 | 1.0 ms | 0.3 ms | 3 / 2 | 0 |
| `time_scrub` | 61.8 | 128.0 | 366.3 | 7 | 31.79 | 582 | 3.2 ms | 0.5 ms | 3 / 2 | 0 |
| `night_21` | 54.2 | 68.5 | 79.9 | 0 | 17.81 | 582 | 2.6 ms | 0.4 ms | 3 / 2 | 0 |
| `rain` | 54.2 | 69.1 | 75.2 | 0 | 18.02 | 576 | 2.3 ms | 0.4 ms | 3 / 2 | 0 |
| `storm` | 56.6 | 66.8 | 69.9 | 0 | 18.32 | 576 | 2.2 ms | 0.3 ms | 3 / 2 | 0 |
| `perspective` | 49.1 | 64.1 | 463.2 | 1 | 56.20 | 1151 | 1.8 ms | 0.5 ms | 3 / 2 | 0 |
| `world_b` steady | 34.4 | 45.7 | 60.2 | 0 | 17.16 | 399 | 1.7 ms | 0.3 ms | 3 / 2 | 0 |

- `world_b` toggle sync: `39.9 ms` (down from >1,400 ms pre-overhaul); `transitionMaxGapMs: 331.7 ms`.

### Soak & Lifecycle Checks (`?prof&bench=soak_all`)

- **`resize_storm` (16 resizes)**: `deltaTextures: 0`, `deltaGeometries: 0`, `deltaRtMB: 0`, `loopFaults: 0`.
- **`world_b_soak` (5 cycles)**: `maxSyncMs: 31.4 ms`, `maxTransitionGapMs: 376.6 ms`, `deltaAfterDispose`: `textures: 0`, `heapMB: -738.5 MB`, `geometries: +81`, `programs: +12` (background `placeCell` / Stage 1 geometries & shaders streamed during soak; zero World B texture or RT leak).

### Live Visual & Picking Parity

- Verified on live `http://127.0.0.1:8109/`: Tugu Monas 132m, Silang Monas, 4 reflecting pools with active fountain jets, Lapangan Merdeka canopy, Stasiun Gambir, and cruising aircraft + aligned contrail render immediately upon reveal (~6s cold load).
- Verified active picking ("Mode pilih") on Monumen Nasional (`132 m · 35 building:part OSM`) and Mahkamah Agung (`4 lantai`) plus 4 canvas clicks with `0` console errors and `errVisible: false`.

## Remaining Opportunities Spotted During Profiling

1. `streetFurniture` Stage 1 hydration currently runs ~16.2s wall-clock (yielding ~250 times via `tick0()` against active frames) and peaks JS heap by `+1.64 GB` while unrolling static street units across ~100 cells before off-frustum cells get GPU-uploaded. Re-instancing high-count micro units (`bollard`, `pole`, `bench`, `bin`, `fence`) or freeing intermediate `I[u]` / `staticBands` cell arrays immediately can reclaim >1 GB of peak JS heap and drop Stage 1 hydration time by >5x.
2. `roads` (`2.5-4.1s`) and `osmBuildings` (`1.3-1.6s`) remain the largest Stage 0 CPU steps; moving road mesh extrusion into the offline compiler (`compile-world.mjs`) is the next structural lever for sub-2s cold boot.
