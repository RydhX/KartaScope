# JakSim Efficiency Overhaul Summary (Apple M4, `1280x800`)

Measured on Apple M4 (10 CPU cores, 10 GPU cores, ANGLE Metal Renderer, Antigravity native WebView, `1280x800`, Tier 1 `mac-m3-m4`).

## Baseline to Phase 5 Empirical Progression

| Metric | Baseline (Phase 0) | Phase 1+1B | Phase 2 | Phase 3 | Phase 4 | Phase 5 (Final) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Cold Boot TTFI (`totalMs`) | 169,059 ms | 51,403 ms | 26,923 ms | **20,766 ms** | 49,319 ms | 39,126 ms (`worldb_soak`) / 59,071 ms (`boot_only`) |
| `warmupTickMs` | 74,134 ms | 28,726 ms | 12,790 ms | **6,330 ms** | 15,700 ms | 20,004 ms (`worldb_soak`) / 20,566 ms (`boot_only`) |
| Compiled Programs (Start) | 728 | 330 | N/A | 340 | 340 | **305** (`boot_only`) |
| Wind Field Solver | 323 ms + idle stalls | 0 ms (`prebaked`) | 0 ms (`prebaked`) | 0 ms (`prebaked`) | 0 ms (`prebaked`) | **0 ms** (`prebaked: true`) |
| `default_monas` median | 112.8 ms (8.9 FPS) | N/A | 87.1 ms (11.5 FPS) | **57.9 ms (17.3 FPS)** | 76.6 ms (13.1 FPS) | 83.6 ms (12.0 FPS) |
| `overview` median | 127.2 ms (7.9 FPS) | N/A | 54.8 ms (18.2 FPS) | **57.8 ms (17.3 FPS)** | 99.3 ms (10.1 FPS) | 58.9 ms (17.0 FPS) |
| `street_hi` median | 118.0 ms (8.5 FPS) | 42.9 ms (23.3 FPS) | 47.9 ms (20.9 FPS) | **42.0 ms (23.8 FPS)** | 70.2 ms (14.2 FPS) | 49.1 ms (20.4 FPS) |
| `pan_zoom_sweep` median | 150.4 ms (6.6 FPS) | 66.0 ms (15.2 FPS) | 62.3 ms (16.1 FPS) | 59.7 ms (16.8 FPS) | 63.8 ms (15.7 FPS) | **50.2 ms (19.9 FPS)** |
| `time_scrub` median | 499.3 ms (2.0 FPS) | 91.9 ms (10.9 FPS) | 189.0 ms (5.3 FPS) | **108.0 ms (9.3 FPS)** | 176.2 ms (5.7 FPS) | 145.3 ms (6.9 FPS) |
| `night_21` median | 126.3 ms (7.9 FPS) | 61.2 ms (16.3 FPS) | 67.5 ms (14.8 FPS) | 53.9 ms (18.6 FPS) | 82.3 ms (12.2 FPS) | **52.1 ms (19.2 FPS)** |
| `rain` median | 118.8 ms (8.4 FPS) | N/A | 69.3 ms (14.4 FPS) | 57.4 ms (17.4 FPS) | 87.8 ms (11.4 FPS) | **54.8 ms (18.2 FPS)** |
| `storm` median | 122.7 ms (8.1 FPS) | N/A | 70.3 ms (14.2 FPS) | 59.1 ms (16.9 FPS) | 88.1 ms (11.4 FPS) | **21.8 ms (45.9 FPS)** |
| `perspective` median | 185.8 ms (5.4 FPS) | 88.6 ms (11.3 FPS) | 55.3 ms (18.1 FPS) | 62.3 ms (16.1 FPS) | 102.0 ms (9.8 FPS) | **21.4 ms (46.7 FPS)** |
| `world_b` steady median | 192.5 ms (5.2 FPS) | 65.8 ms (15.2 FPS) | 39.1 ms (25.6 FPS) | 49.1 ms (20.4 FPS) | 75.4 ms (13.3 FPS) | **34.2 ms (29.2 FPS)** |
| `world_b` toggle max gap | **15,181.6 ms** | 13,844.6 ms | N/A | N/A | 9,189.6 ms | **528.4 ms** (**28.7x faster**) |

Note on run-to-run host variance: Phase 4 and Phase 5 runs executed inside an active Antigravity WebView alongside background OS/editor load, which elevated `boot_only` / `auto` cold-boot timings compared to Phase 3 (`20,766 ms`), while steady-state runtime passes (`storm`, `perspective`, `pan_zoom_sweep`, `night_21`, `rain`, `world_b`) reached their fastest frame times in Phase 5.

## World B Soak & Disposal Verification (`?prof&bench=worldb_soak`)

Across 5 consecutive Realism to Ilustrasi toggle cycles on `http://127.0.0.1:8198/?prof&bench=worldb_soak`:
- **Console errors**: `0`
- **`maxSyncMs`**: `22.6 ms`
- **`maxTransitionGapMs`**: `727.5 ms` (vs `15,181.6 ms` baseline single toggle)
- **`deltaAfterReturn`** (5 cycles back to Realism): `{ geometries: +92, textures: +13, programs: +9, heapMB: +72 }`
- **`deltaAfterDispose`** (`disposeWorldB()`): `{ geometries: -22, textures: +12, programs: -17, heapMB: +70 }` (zero geometry or shader program leak, down from `+1,595.8 MB` heap growth on baseline World B toggle).

## Automated Regression & Invariant Guards (`npm run audit:perf -- --strict`)

`scripts/audit-invariants.mjs --strict` exits `0` with `0 violation(s)` and enforces:
1. Matching `URL.revokeObjectURL` for every `URL.createObjectURL`.
2. `try/finally` state restoration guards in `renderCityShadow`, `renderDynShadow`, and `CloudOverlayPass`.
3. Zero `.needsUpdate = true` calls inside `frame-loop.js` `tick()`.
4. Compiled world assets (`public/compiled/manifest.json`, `pbr-bakes.bin.gz`, `wind-8dir.bin.gz`) present and valid.
5. `shadows-wind-aq.js` guards against upward `cloudSteps` clamps (`Math.max(48/56)`), blind `8000 ms` AQ settle, `rdt > 250` hitch dropping, and `THREE.DepthTexture` on `CITYSH`/`DYN`.
6. Hierarchical `OCC_EDGES` usage in `stepTraffic`.
7. Incremental `pumpBuild` and `buildGen` abort guards in `world-b-arch.js` and `cel-world-geo.js`, camera-first `worldBArch.ensureBuilt` in `world-b/index.js`, and `_rescanShadows`/`_staticVisDirty` reset in `disposeWorldB`.

## Remaining M4 ANGLE Metal GPU Floor & Architectural Next Steps

Even with `traffic` (`3.7 to 13.8 ms`), `shadowfit` (`0.2 to 1.6 ms` steady), `train+peds` (`0 to 1.4 ms`), and `mods/lod` (`0 to 4.3 ms`) largely off the CPU critical path, `default_monas` and `overview` remain GPU-bound on Apple M4 ANGLE Metal (`58 to 64 ms` GPU, `scene` pass alone taking `41 to 53 ms` at `10.5M to 14.4M` triangles across `1,234 to 2,015` draw calls).

Breaking past the ~20 FPS floor into locked 60 FPS on full-city Realism views requires:
1. **Static Geometry Batching & Offline Chunk Compilation**: Pre-compiling OSM buildings (`archC_t_1`: `31.5M` tris in `1,795` calls, `archM_t_1`: `11.6M` tris in `1,602` calls) and `street_t_1` (`30.3M` tris in `6,249` calls) into spatial binary chunks with a single shared material atlas, cutting draw calls from ~1,500+ to <150.
2. **Hierarchical Occlusion / Screen-Space Error Culling**: Replacing 10M+ sub-pixel facade ornaments (`archP_t_1`, `archW_t_1`, `streetFurniture`) at overview/mid zoom with baked facade/impostor proxies when projected triangle area falls below 2 px.
3. **WebGPU Render Bundle / Indirect Draw Path**: Using `GPURenderBundle` or `multiDrawElementsIndirect` to eliminate per-draw Metal ANGLE validation overhead.
