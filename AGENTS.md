# AGENTS.md: KartaScope Architectural & Engineering Constitution

**KartaScope** is a real-time WebGL2 / Three.js r180 3D Urban Digital Twin & Living-City Simulation for **Yogyakarta, Indonesia**, built procedurally in ES modules (no Blender or `.glb` pipeline) on top of OpenStreetMap and DEMNAS/Copernicus elevation geometry.

**North Star:** Do not build a city-shaped pile of primitive meshes. Build a coherent 3D urban environment whose volumes, floors, voids, connections, rooftops, parcels, terrain, hydrology, and vegetation understand each other spatially, structurally, and visually.

---

## 1. Mandatory KartaScope Architectural Rules

1. **No Monoliths:** Max **~400–500 lines** per new file. **1 landmark or district = 1 isolated module** (split large complexes into focused submodules).
2. **Mandatory Code-Splitting:** All future Yogyakarta districts and hero landmarks MUST load via dynamic `import()` through `src/world/districts/registry.js` — never statically imported into `src/main.js`.
3. **Strict Asset Budget:** Textures MUST be **WebP** or packed **Texture Atlases** (zero raw individual PNGs). Audio must be compressed WebM/Opus or lazy-loaded MP3.
4. **Coordinate Truth:** Never hardcode lat/lon offsets or local projection constants; always import projection, origin, and slab constants from `src/config/city-config.js`.

---

## 2. Repository Map, Commands & Mechanical Gates

Automated code checks enforce mechanical invariants; never rely on memory alone:

- `npm test`: Native Node behavioral & mutation-proof suite (`tests/*.test.mjs`) covering geometry topology, `EdgeFrame`, `safeInset`/`safeRoofBox`, `ParcelOccupancyLedger`, `tree-clearance`, `geo-audit`, `spatial-contract`, determinism, `ResourceRegistry` disposal, terrain/hydrology, and engine-safety self-tests.
- `npm run audit:perf`: Strict engine, lifecycle, shader-budget, hot-loop, and determinism audit (`scripts/audit-invariants.mjs --strict`, exits `1` on violations).
- `npm run build` (`prebuild` auto-runs `compile:world` & `compile:parcels` if `public/data/yogya.json.gz` is present and stale), `npm run dev` / `npm run preview` (`http://127.0.0.1:8098/`).
- `npm run check`: Runs `npm test && npm run audit:perf && npm run build`.

### Inspect & Reuse Base Systems First (Zero Parallel Subsystems)

- **City Configuration & District Registry**: `src/config/city-config.js`, `src/world/districts/registry.js`.
- **Shared Tectonic Kernel & Validators (`src/world/arch/`)**: `tectonic-kernel.js`, `component-builders.js`, `parcel-ledger.js`, `material-roles.js`, `geo-audit.js`, `spatial-contract.js`.
- **Reusable Grammar & Site Helpers (`src/world/lib/`)**: `toolkit.js` (`LMK` batcher, `LK`, `ORN`), `tectonic-grammar.js`, `ground-grammar.js`, `text-3d.js`.
- **Procedural Buildings & Parcels (`src/world/buildings/`)**: `osm-buildings.js`, `facade-modules.js`, `arch-primitives.js`, `commercial-kits.js`, `parcel-composer.js`, `place-emitter.js`, `place-streamer.js`, `building-mat.js`, `site-surface-mat.js`.
- **Core, Rendering & Simulation**: `src/data/osm-loader.js`, `src/world/{ground.js, terrain-engine.js, roads.js}`, `src/core/{math.js, resource-registry.js, bench-harness.js}`, `src/loop/{frame-loop.js, shadows-wind-aq.js}`, `src/post/pipeline.js`, `src/world-b/`, `src/world/streetscape/`.

### Hard KartaScope Engineering Contracts

- **Coordinate System**: `1 Three.js unit = 1 meter`. Origin `(0, 0)` is **Tugu Pal Putih, Yogyakarta** (`lat: -7.7829, lon: 110.3670`, `~113 m` ASL). Projection in `src/config/city-config.js`: `toXZ(lon, lat) = [(lon - LON0) * KX, -(lat - LAT0) * KZ]` (`+X = East`, `+Y = Up`, `+Z = South`). Always orient facade/parcel geometry via right-handed `createEdgeFrame` / `fromParcelEdge` / `fromLandmarkFrame` (never mix handedness or raw lat/lon).
- **OSM Immutability & Scope**: Never alter raw OSM source data to force visual beauty. Anchor bespoke refinements to OSM IDs / named anchors and scope changes strictly to the requested corridor or zone while preserving terrain, road, sidewalk, setback, and sightline continuity to neighbors.
- **Verified Tectonic Constants**: Embed grounded plinths/columns to `PLINTH_EMBED_Y = -0.15 m`; recess glazing `>= 0.45 m` behind spandrels/pilasters to clear `w1PO` depth-bias; enforce `dominantWallAngle` + `safeRoofBox(margin >= 1.8 m)` (ban PCA `obbOf()` rooftops); close parapets (`emitCappedHollowParapetToGB`) and hip soffits (`emitClosedHipRoofToGB`); lock brand signs via `fitBrandSign` (`2.0:1`) and `computeBrandNightGain` anti-blowout; register bespoke aprons via `registerParcelExclusion` (`ctx.CUSTOM_STERILE_RECTS`); route Stage-1 trees to `ctx.state.EXTRA_TREES` (never stale `TREEDATA`).
- **Zero Tree-into-Building Trunk & Canopy Penetration**: Enforce `src/world/vegetation/tree-clearance.js` across both Stage-0 (`TREEDATA` / yard / open-land) and Stage-1 (`ctx.flushStage1Trees`) pipelines plus `inBld` on ground shrubs (`window.__EXTRA_SHRUBS`). Ground trees (`yBase <= 1.0 m`) must satisfy `signedDistToBuilding >= MIN_TRUNK_WALL_CLEARANCE_M (1.30 m)` and `effectiveCrownRadius(sp, scGpu) + WALL_CLEARANCE_M (0.42 m) <= signedDistToBuilding`.
- **Determinism**: Zero `Math.random()` inside `src/world/` or `scripts/`. Seed procedural variation stably via `ctx.mulberry` or `ctx.hj(x, z)` from feature/OSM IDs.

---

## 3. Reference-Driven Research & Epistemic Rigor

For any landmark, mall, campus, heritage complex, or Yogyakarta corridor, research before modeling:

- Cross-check OSM footprints, `building:part` relations, levels, roads, rivers (Kali Code, Kali Winongo, Kali Gajahwong), parks, entrances, and access tags.
- Gather multi-angle visual evidence when tools allow: top-down/aerial, oblique aerial, street entrance, main facade, rooftop/terrace, and inner courtyard.
- Classify non-obvious decisions explicitly as `VERIFIED` (OSM/official/visual proof), `INFERRED` (derived across evidence), `PROPOSED` (design fill), or `UNKNOWN`.
- **Regional Yogyakarta Identity**: Extract corridor-specific architecture (Sumbu Filosofis Tugu–Malioboro–Kraton, Javanese *pendopo* / *limasan* / *joglo* roofs, Indis heritage in Kotabaru, Kali Code terraced kampung, UGM Bulaksumur academic campus, Yogyakarta shophouses/ruko).

---

## 4. Irreducible Architectural Judgment

Automated geometry tests prove **topological legality**, never **architectural truth**. Apply these design standards to every architectural edit:

- **Shared Spatial Frame & Complex Composition**: Register towers, podia, courtyards, terraces, bridges, facades, and landscapes of a complex to one shared spatial frame.
- **Atriums, Courtyards & Inner Parks**: Never collapse a multi-level complex or campus into one extruded shell; never cap an open-air courtyard; model both occupiable top and underside thickness of elevated decks.
- **Fifth Facade (Rooftops)**: Match roof typology (terracotta *limasan*/*joglo*, screened HVAC yards, landscaped roof decks).
- **Coherent Assembly & Tectonic Load Paths**: Derive every component from its host surface and structural logic.
- **Anti-Primitive Standard**: Primitives (`BoxGeometry`, `CylinderGeometry`) are construction building blocks, not final silhouettes.

---

## 5. Performance, Lifecycle & Rendering Discipline

- Separate static build work, simulation ticks, and render work. Never rebuild static geometry, allocate `THREE.Vector3/Matrix4/Color`, set `.needsUpdate = true`, or traverse the entire scene inside hot per-frame loops.
- Batch static geometry (`LMK`, merged cell buffers, `InstancedMesh`, shared `patch()` keys via uniforms).
- Own every dynamic geometry, material, private texture, render target, worker, and DOM listener inside `ctx.resources.createScope(name)` (`src/core/resource-registry.js`). Mark global textures with `markShared(tex)` so child scopes never dispose them.
- Measure performance before and after under identical camera, zoom, time-of-day, weather, and viewport via `?prof&bench=auto` and `?prof&bench=soak_all` (`src/core/bench-harness.js`).

---

## 6. Closed-Loop 3-Layer Refine & Verification Protocol

1. **Layer 1: Exact Pre-Merge Math Gate (`< 1s`)**: Run `npm run check`. Audit complex assemblies via `createGeoAuditSession` / `runGeoAudit` and `validateComplexContract`.
2. **Layer 2: X-Ray GPU Inspection Modes (`window.__setArchDebugMode(mode, opts)` or `?archDebug=...`)**: `clay` (`g`), `wire` (`w`), `xray`, `normals`, `section`, `audit`, `mat`, `lit`.
3. **Layer 3: Surgical Multi-Angle Sweep (`window.__inspectTarget(cx, cz, radius, view, opts)`)**: Inspect `plan`, `obliqueNE`/`obliqueSW`, grazing views, and `courtyardUp`.

### Honest Status Reporting

Separate verified facts from assumptions and always report exact verification status (`Written, not rendered` / `Compiled, not visually inspected` / `Visually inspected from listed views` / `Benchmarked under stated conditions`).
