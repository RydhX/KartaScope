# Phase 2 Empirical Results (Mac mini M4)

Changes implemented:
1. **Hybrid Static GPU-Resident Trees (`src/world/vegetation/trees-wind-bakes.js`)**:
   - Replaced per-frame dynamic `updateTreeLOD()` matrix/color array slicing and `StaticDrawUsage` buffer re-uploads with `TREE_FAR_CITY` (city-wide LOD2 grouped by species only, <= 32 draw calls total) and `1200 m` `TREE_TILES` (`nearMeshes` grouped by species x variant + per-tile `farMeshes` for mixed perspective, with tight AABB bounding spheres and `frustumCulled = true`).
2. **Shadow Cache Hygiene & Exception-Safe Guards (`src/loop/shadows-wind-aq.js`, `src/post/pipeline.js`)**:
   - Removed `_treeRestore` matrix-copy loop, 180-frame `scene.traverse()`, 600-frame forced static shadow rebuild, and static-tree `instanceMatrix.version` hashing.
   - `renderCityShadow()` now flips boolean `.visible` on `TREE_FAR_CITY` (<= 32 draw calls, zero CPU copies, zero GPU uploads).
   - Wrapped `renderCityShadow()`, `renderDynShadow()`, and `CloudOverlayPass.render()` state mutations in `try/finally`.
3. **Event-Driven World Mode & Zero Mid-Frame Recompile (`src/loop/frame-loop.js`, `src/main.js`)**:
   - Replaced per-frame `REAL_BLDG`/`VMESH`/`TGROUPS`/`REAL_JETS` visibility sweeps with `applyWorldModeVisibility(inCel, force)` (fixing the bug where `tick()` overwrote `updateTreeLOD()` every frame).
   - Removed `window.__roofDetail.forEach` per-frame loop and eliminated mid-frame `m.needsUpdate = true` shader recompiles on `ELEVST` roofs.
   - Added `topMeshes` and `topProgramKeys` diagnostics to `getResourceInventory()`.

## Empirical Comparison vs Baseline & Phase 1 (`1280x800`, Tier 1 Apple M4)

| Metric | Baseline (Phase 0) | Phase 1 + 1B | Phase 2 | Delta vs Baseline |
| :--- | :--- | :--- | :--- | :--- |
| Cold Boot TTFI (`totalMs`) | 169,059 ms | 51,403 ms | **26,923 ms** | **6.28x faster** |
| `frameLoop` init (`compileMs` + `warmupTickMs`) | 100,209 ms (`23,491` + `74,134`) | 30,519 ms (`1,240` + `28,726`) | **13,788 ms** (`695` + `12,790`) | **7.27x faster** |
| `treeLOD` max spike | 480.2 ms (Ph1) | 480.2 ms | **0.1 ms** | **Eliminated** |
| `mods/lod` max spike | 3,050.8 ms (Ph1) | 3,050.8 ms | **7.0 ms** | **435x lower** |
| `default_monas` median | 112.8 ms (8.9 FPS) | 155.7 ms (6.4 FPS) | **87.1 ms (11.5 FPS)** | **1.30x faster** |
| `overview` median | 127.2 ms (7.9 FPS) | 79.6 ms (12.6 FPS) | **54.8 ms (18.2 FPS)** | **2.32x faster** |
| `street_hi` median | 118.0 ms (8.5 FPS) | 42.9 ms (23.3 FPS) | **47.9 ms (20.9 FPS)** | **2.46x faster** |
| `pan_zoom_sweep` median | 150.4 ms (6.6 FPS) | 66.0 ms (15.2 FPS) | **62.3 ms (16.1 FPS)** | **2.41x faster** |
| `perspective` median | 185.8 ms (5.4 FPS) | 88.6 ms (11.3 FPS) | **55.3 ms (18.1 FPS)** | **3.36x faster** |
| `world_b` toggle gap / steady | 192.5 ms steady | 13,844.6 ms / 65.8 ms | **1,926.9 ms / 39.1 ms (25.6 FPS)** | **4.92x faster steady** |

## Diagnostics Exposed for Phase 3
- **201 / 323 WebGL programs** are `physical,STANDARD` variants (118 sRGB + 83 linear) without shared cache keys.
- **16.19M triangles at Monas** (`130.5 ms` GPU): top offenders are `veh_f_1` (~933K tris, ~1,394 tris/vehicle), `ped3_t_1` (533K tris, 1,380 tris/pedestrian), `uni_p_f_1` + `uni_p_t_1` (616K tris), `monasMarble` (399K tris), `halte_t_1` (389K tris), `street_t_1` (253K tris), `krl_t_1` (213K tris), and un-culled `bldgMod` `archC_t_1` instances (739K tris).
- `postGpuMs` accounts for **61 to 158 ms** of GPU time across scenarios.
