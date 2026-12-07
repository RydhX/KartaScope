# JakSim Empirical Performance Baseline (Mac mini M4)

Measured on: Apple M4 (10 CPU cores, 10 GPU cores, 16 GB unified memory, ANGLE Metal Renderer), Antigravity native WebView (`1280x800`, `dpr: 1`, `GPU.tier: 1`, `profile: mac-m3-m4`).

## 1. Cold & Warm Boot Telemetry

| Metric | Cold Boot (`?prof&bench=auto`) | Warm Boot (`?prof&bench=boot_only`) | Notes |
| :--- | :--- | :--- | :--- |
| Total Boot (`bootProfile.totalMs`) | **169,059 ms** | **102,851 ms** | Main thread blocked end-to-end |
| `frameLoop` init (`compileMs` + `warmupTickMs`) | **100,209 ms** (`23,491` + `74,134`) | **60,900 ms** (`7,007` + `48,272`) | 728 WebGL programs compiled on Metal |
| `landmarks2` | 9,405 ms | 8,253 ms | Synchronous landmark builders |
| `roads` | 9,210 ms | 3,611 ms | Road + flyover elevation solver |
| `vegAndBakes` | 9,113 ms | 8,057 ms | `treePlace` (5,076 ms), `props+lamps` (1,370 ms), `windField` (323 ms) |
| `osmBuildings` | 8,930 ms | 4,661 ms | Extrusion + earcut + chunk merge |
| `osmData` | 8,899 ms | 376 ms | 3.21 MB gzip -> 15.92 MB JSON -> 120,997 objects |
| `streetFurniture` | 8,882 ms | 8,958 ms | Props + instancing |
| `renderer` | 2,845 ms | 1,020 ms | CPU `uWallPBR` / `uTilePBR` / `uWaterNormTex` bakes |
| `trainsPedsLife` | 2,187 ms | 1,484 ms | Rail + ped initialization |
| `surfaceMaps` | 2,066 ms | 125 ms | Warm uses OPFS cache |
| `traffic` | 1,444 ms | 1,083 ms | 10,112-13,460 JS vehicle objects |
| Long Tasks (`> 50 ms`) | 149 during boot (max **74,545 ms**) | 102 during boot (max **48,283 ms**) | Severe main-thread freezes |

## 2. Resource & Memory Inventory (Start)

- **WebGL Programs**: `728` at boot, growing to `896-901` in Realism and `942` in World B.
- **Geometries / Textures**: `4,117` geometries / `70` textures at start (`5,706` / `164` after full sweep + World B).
- **Render Targets**: `17` RTs, **108.2 MB** at `1280x800` DPR 1 (`188.9 MB` at `1061x954` DPR 1.17).
- **JS Heap**: **3,428.6 MB** used (`4,395.3 MB` at Tier 2; **4,994.4 MB** in World B).
- **Entities**: `10,112` vehicles (`13,460` at T2), `11,559` peds (`12,460` at T2), `45,115` road edges, `95,354` OSM buildings, `48` tree groups.

## 3. Runtime Scenario Benchmarks (90-120 Frames Each)

| Scenario | Med Frame (ms) | FPS | P95 (ms) | Max (ms) | GPU ms (Shadow / Post) | Top CPU Bottlenecks (med / p95 / max ms) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `default_monas` | 112.8 | **8.9** | 280.4 | 1,262.4 | 188.4 (3.0 / 188.2) | `composer` (20.3 / 117.6 / 270.7), `traffic` (19.1 / 32.2 / 130.9) |
| `overview` | 127.2 | **7.9** | 278.7 | 2,291.1 | 135.5 (0.1 / 116.0) | `composer` (39.8 / 94.4 / 381.0), `traffic` (37.8 / 103.6 / 227.2) |
| `street_hi` | 118.0 | **8.5** | 170.8 | 913.4 | 150.9 (3.5 / 139.7) | `traffic` (21.6 / 38.7 / 133.7), `composer` (13.2 / 20.1 / 38.0), `train+peds` (3.9 / 34.3) |
| `pan_zoom_sweep` | 150.4 | **6.6** | 996.7 | **3,966.5** | 123.7 (3.4 / 123.5) | `composer` (37.3 / 405.9 / 1836.8), `mods/lod` (4.9 / 13 / 977.4), `treeLOD` (5 / 19 / 600.4), `traffic` (20.4 / 49.4 / 341.1) |
| `time_scrub` | 499.3 | **2.0** | 645.6 | 1,267.0 | 124.8 (11.9 / 111.0) | `shadowfit` (208.3 / 324.2 / 333.0), `composer` (183.1 / 308.6 / 897.2), `traffic` (35.5 / 65.6) |
| `night_21` | 126.3 | **7.9** | 157.0 | 215.6 | 183.8 (1.8 / 168.7) | `traffic` (20.5 / 28.1), `composer` (14.3 / 16.1) |
| `rain` | 118.8 | **8.4** | 162.6 | 862.8 | 169.7 (2.3 / 164.2) | `traffic` (21.1 / 28.1), `composer` (14.3 / 16.3 / 759.1) |
| `storm` | 122.7 | **8.1** | 155.0 | 172.7 | 185.7 (0.4 / 184.2) | `traffic` (21.1 / 28.7), `composer` (15.0 / 17.8) |
| `perspective` | 185.8 | **5.4** | 323.3 | 1,096.6 | 165.2 (3.7 / 191.3) | `composer` (51.9 / 115.7 / 382.6), `traffic` (40.9 / 76.3 / 248.3) |
| `world_b` | 192.5 | **5.2** | 254.4 | 306.8 | 99.2 (0.0 / 114.7) | Toggle freeze: **15,181.6 ms** gap, **+1,595.8 MB** heap delta |

## 4. Invariant Audit (`npm run audit:perf`) Baseline

- 5 violations: unrevoked `createObjectURL` in `osm-loader.js`, missing `try/finally` in `renderCityShadow`, `renderDynShadow`, and `CloudOverlayPass`, and mid-frame `material.needsUpdate = true` in `frame-loop.js`.
- 29 unique `mkArchSign` shader keys + 182 `mkOfficialLogoMat()` calls contributing to the 728-942 compiled WebGL program explosion.
