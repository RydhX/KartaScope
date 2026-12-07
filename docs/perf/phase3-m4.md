# Phase 3 Empirical Results (Mac mini M4)

Changes implemented:
1. **Shadow Tap & Texture Fetch Reduction (`src/engine/renderer.js`, `src/post/pipeline.js`)**:
   - Reduced `cityVis` to 1-tap `shBilin` (4 texels vs 24) and `dynVisV` to 1-tap `shBilin` (4 texels vs 16).
   - Reduced `getShadowPCSS` from 8 blocker + 10 `shBilin` taps to 4 blocker + 3 `shBilin` taps (far: 2 `shBilin` taps), relying on golden-ratio temporal IGN + TAA accumulation.
   - Added `#define PROP_TIER 1` (`opt.tier === 'prop'`, vehicles, pedestrians, trees, street furniture, haltes, KRL) to skip 4-tap `canyonAO` and 4-tap PCSS blocker search.
   - Added single-fetch `sampleWeatherLUT` fragment caching and gated `floodLight()` on `uNight > 0.01`.
2. **Per-Pass GPU & Triangle Diagnostics (`src/loop/shadows-wind-aq.js`, `src/core/bench-harness.js`)**:
   - Expanded GPU timer ring to 24 queries and instrumented per-pass GPU timings (`scene`, `wlut`, `vol`, `taa`, `cloud`, `bloom`, `bokeh`, `grade`, `shadow`, `gtao`, `sscs`) plus `trisByKey` and suffix-based `topProgramKeys`.
   - Fixed `applyQ` `cloudSteps` clamp bug where low-quality tiers clamped `cloudSteps` upward (`Math.max(48/56, ...)` -> `Math.max(18/22/26, ...)`).
3. **Tree, Pedestrian, Vehicle, & Facade LOD Efficiency (`trees-wind-bakes.js`, `trains-peds-life.js`, `traffic-models.js`, `facade-modules.js`, `frame-loop.js`)**:
   - Raised near-tree LOD threshold from `ppm >= 1.15` to `ppm >= 2.25` and simplified LOD2 far tree trunks/clusters (`TREE_FAR_CITY`).
   - Reduced `pedGeo` tessellation (~1,380 -> ~604 tris/ped) and `traffic-models.js` curved wheel/capsule segments.
   - Tightened `facade-modules.js` `LODC` `minZ` thresholds for sub-pixel facade ornaments at overview and tightened `U.uCullR` (`orthoR * 1.06 + 40`).
4. **Cloud & Cirrus Compute Reduction (`src/post/pipeline.js`, `src/core/capabilities.js`)**:
   - Offloaded Cirrus from full-res `blitMat` into a 0.5x `rtCirrus` cache (10 Hz when still).
   - Throttled `WeatherLUTPass` (125 ms / dirty) and `CloudOverlayPass` `qCloud` (10 Hz when still, 30 Hz when moving, 60 Hz on pointer/lightning), reduced `cloudScale` (`0.68 -> 0.42`), `cloudSteps` (`76 -> 34`), `cloudShadowSteps` (`3 -> 1`), and replaced `fullD(pl, shapeD(pl))` with directional `shapeD(pl)` derivative.

## Empirical Comparison vs Baseline & Phase 2 (`1280x800`, Tier 1 Apple M4)

| Metric | Baseline (Phase 0) | Phase 2 | Phase 3 | Delta vs Baseline |
| :--- | :--- | :--- | :--- | :--- |
| Cold Boot TTFI (`totalMs`) | 169,059 ms | 26,923 ms | **20,766 ms** | **8.14x faster** |
| `warmupTickMs` | 74,134 ms | 12,790 ms | **6,330 ms** | **11.71x faster** |
| `default_monas` median | 112.8 ms (8.9 FPS) | 87.1 ms (11.5 FPS) | **57.9 ms (17.3 FPS)** | **1.95x faster** |
| `overview` median | 127.2 ms (7.9 FPS) | 54.8 ms (18.2 FPS) | **57.8 ms (17.3 FPS)** | **2.20x faster** |
| `street_hi` median | 118.0 ms (8.5 FPS) | 47.9 ms (20.9 FPS) | **42.0 ms (23.8 FPS)** | **2.81x faster** |
| `pan_zoom_sweep` median | 150.4 ms (6.6 FPS) | 62.3 ms (16.1 FPS) | **59.7 ms (16.8 FPS)** | **2.52x faster** |
| `time_scrub` median | 499.3 ms (2.0 FPS) | 189.0 ms (5.3 FPS) | **108.0 ms (9.3 FPS)** | **4.62x faster** |
| `night_21` median | 126.3 ms (7.9 FPS) | 67.5 ms (14.8 FPS) | **53.9 ms (18.6 FPS)** | **2.34x faster** |
| `rain` median | 118.8 ms (8.4 FPS) | 69.3 ms (14.4 FPS) | **57.4 ms (17.4 FPS)** | **2.07x faster** |
| `storm` median | 122.7 ms (8.1 FPS) | 70.3 ms (14.2 FPS) | **59.1 ms (16.9 FPS)** | **2.08x faster** |
| `perspective` median | 185.8 ms (5.4 FPS) | 55.3 ms (18.1 FPS) | **62.3 ms (16.1 FPS)** | **2.98x faster** |
| `world_b` steady median | 192.5 ms (5.2 FPS) | 39.1 ms (25.6 FPS) | **49.1 ms (20.4 FPS)** | **3.92x faster** |

## Remaining Bottlenecks Feeding Phase 4
- `traffic` CPU consumes **18 to 26 ms** per frame across 8,444 vehicles (`45,115` edges), and `train+peds` adds **3.2 to 4.1 ms**.
- `shadowfit` + `dynsh` + `composer` CPU overhead plus reactive 8-second AQ governor delay keep CPU frames above 16.6 ms.
