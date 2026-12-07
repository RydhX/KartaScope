# Phase 1 + 1B Empirical Results (Mac mini M4)

Changes implemented:
1. **Offline World Compiler (`scripts/compile-world.mjs` -> `public/compiled/`)**:
   - `pbr-bakes.bin.gz` (1,352 KB): pre-baked `uWallPBR` (512x512), `uTilePBR` (256x256), and `uWaterNormTex` (256x256).
   - `wind-8dir.bin.gz` (3,201 KB): pre-solved 8-sector Gauss-Seidel Wind PDE (`353x571x8`), uploaded once to a WebGL2 `DataArrayTexture` (`uWindArr`) and blended on GPU in O(1) (`WF.blend` updates 3 scalar uniforms, zero CPU sweeps, zero `requestIdleCallback` stalls).
2. **Minimum Viable World -> Progressive Stage 1 Hydration (`src/main.js`, `src/loop/frame-loop.js`)**:
   - Deferred 20 non-core landmark modules, `monasHIPlazas`, `streetFurniture`, `transitDecor`, `trainsPedsLife`, and `audio` into 1-per-rAF post-reveal hydration.
   - Removed 1,500 ms blind stability wait and 220 ms sleep gate.
   - Fixed `osm-loader.js` Blob URL leak and `surf-loader.js` worker transfer list + 15s timeout.
3. **Shader Program Consolidation (Phase 1B)**:
   - Consolidated `mkOfficialLogoMat` (`offLogo_shared`), `mkArchSign` (`archSign_shared`), `mkCanvasPBR` (`canvasPBR_shared`), and SPBU night LED shaders (`nightEmi_shared`).

## Empirical Comparison vs Baseline (`docs/perf/baseline-m4.md`)

| Metric | Baseline (Phase 0) | Phase 1 + 1B | Delta |
| :--- | :--- | :--- | :--- |
| Cold Boot TTFI (`totalMs`) | 169,059 ms | **51,403 ms** | **3.29x faster** |
| `frameLoop` init (`compileMs` + `warmupTickMs`) | 100,209 ms (`23,491` + `74,134`) | **30,519 ms** (`1,240` + `28,726`) | **3.28x faster** |
| `renderer` CPU bakes | 2,845 ms | **53 ms** | **53.7x faster** |
| `windField` CPU PDE | 323 ms + idle stalls | **0 ms** (`prebaked: true`) | **Eliminated** |
| Compiled WebGL Programs | 728 (boot) -> 942 (World B) | **330** (boot) -> **442** (World B) | **2.1x-2.2x fewer** |
| Geometries | 4,117 -> 5,706 | **1,753 -> 2,959** | **~2x fewer** |
| `street_hi` median | 118.0 ms (8.5 FPS) | **42.9 ms (23.3 FPS)** | **2.75x faster** |
| `pan_zoom_sweep` median | 150.4 ms (6.6 FPS) | **66.0 ms (15.2 FPS)** | **2.28x faster** |
| `time_scrub` median | 499.3 ms (2.0 FPS) | **91.9 ms (10.9 FPS)** | **5.43x faster** |
| `night_21` median | 126.3 ms (7.9 FPS) | **61.2 ms (16.3 FPS)** | **2.06x faster** |
| `perspective` median | 185.8 ms (5.4 FPS) | **88.6 ms (11.3 FPS)** | **2.10x faster** |
| `world_b` steady median | 192.5 ms (5.2 FPS) | **65.8 ms (15.2 FPS)** | **2.93x faster** |

## Remaining Bottlenecks Feeding Phases 2-5
- `default_monas` draws **1,331 calls / 16.14M triangles**, `postGpuMs` is **106-170 ms**, `mods/lod` max spike is **3,050.8 ms**, `treeLOD` max spike is **480.2 ms**, `traffic` CPU is **16-29 ms med / 65 ms P95**, and `world_b` toggle gap is **13,844.6 ms**.
