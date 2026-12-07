import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_CONFIG, toXZ } from '../../config/city-config.js';
import { PLINTH_EMBED_Y } from '../arch/tectonic-kernel.js';
import { registerParcelExclusion } from '../arch/parcel-ledger.js';

/**
 * KartaScope Yogyakarta Landmark — Universitas Gadjah Mada (UGM Bulaksumur).
 *
 * Anchored via `toXZ(lon, lat)` from `src/config/city-config.js` (with live OSM
 * centroid resolution when `public/data/yogya.json.gz` is loaded) and lazy-loaded
 * via `src/world/districts/registry.js`.
 *
 * Composition along the Sumbu Bulaksumur / Jalan Pancasila ceremonial axis (~16.3° E of N):
 *   1. Balairung UGM — tiered Javanese joglo-limasan pavilion, 9-bay front colonnade,
 *      recessed hall glazing, stepped andesite/cream podium apron, and gilded mustaka crown.
 *   2. Lapangan Pancasila Axis Plaza — foreground circular ceremonial medallion & axial markers
 *      directly framing the UGM camera preset view.
 *   3. Bundaran UGM & Gerbang Bulaksumur — southern gateway roundabout island, tiered obelisk
 *      monument, and flanking Bulaksumur gateway pylons.
 *
 * Zero `Math.random()`, zero new `patch()` shader keys, full `ResourceRegistry` ownership.
 */

export const UGM_LANDMARK_ID = 'ugm-campus';
export const BALAIRUNG_OSM_ID = 'w119054315';
export const PANCASILA_PLAZA_OSM_ID = 'w1461824647';
export const BUNDARAN_OSM_ISLAND_ID = 'w1446791155';
export const BUNDARAN_OSM_ROAD_ID = 'w1460805468';

// Verified WGS84 fallback anchors matched to public/data/yogya.json.gz centroids
export const BALAIRUNG_LON = 110.377892;
export const BALAIRUNG_LAT = -7.770136;
export const PANCASILA_PLAZA_LON = 110.377662;
export const PANCASILA_PLAZA_LAT = -7.770940;
export const BUNDARAN_LON = 110.376070;
export const BUNDARAN_LAT = -7.775999;

export const UGM_AXIS_ROT_Y = -0.285; // ~16.3° E of N (Jalan Pancasila ceremonial axis)
export const BALAIRUNG_SUPPRESS_RADIUS_M = 54.0;
export const PANCASILA_PLAZA_SUPPRESS_RADIUS_M = 18.0;
export const BUNDARAN_SUPPRESS_RADIUS_M = 20.0;
export const UGM_BALAIRUNG_HEIGHT_M = 21.6;

let _activeHandle = null;

function computeFlatRingCentroid(flat, qd) {
  if (!Array.isArray(flat) || flat.length < 6) return null;
  let n = flat.length / 2;
  if (n > 2 && flat[0] === flat[(n - 1) * 2] && flat[1] === flat[(n - 1) * 2 + 1]) n--;
  let a2 = 0;
  let cx = 0;
  let cz = 0;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const xA = flat[i * 2] * qd;
    const zA = flat[i * 2 + 1] * qd;
    const xB = flat[j * 2] * qd;
    const zB = flat[j * 2 + 1] * qd;
    sx += xA;
    sz += zA;
    const cr = xA * zB - xB * zA;
    a2 += cr;
    cx += (xA + xB) * cr;
    cz += (zA + zB) * cr;
  }
  if (Math.abs(a2) > 1e-6) {
    return [(cx / (3 * a2)) || 0, (cz / (3 * a2)) || 0];
  }
  return [(sx / n) || 0, (sz / n) || 0];
}

function findOsmCenter(list, predicate, qd) {
  if (!Array.isArray(list)) return null;
  const hit = list.find(r => r && predicate(r));
  if (!hit) return null;
  const flat = Array.isArray(hit.r?.[0]) ? hit.r[0] : (Array.isArray(hit.p) ? hit.p : null);
  return flat ? computeFlatRingCentroid(flat, qd) : null;
}

/**
 * Resolve world XZ anchors for Balairung, Lapangan Pancasila Plaza, and Bundaran UGM
 * from loaded OSM records, falling back deterministically to `toXZ(lon, lat)`.
 */
export function resolveUgmAnchors(ctx) {
  const qd = ctx?.Qd ?? CITY_CONFIG.projection.quantizeM;

  const bOsm = findOsmCenter(ctx?.REC?.b, r => r.id === BALAIRUNG_OSM_ID || /grha sabha pramana|balairung ugm/i.test(r.n || ''), qd);
  const [bFx, bFz] = toXZ(BALAIRUNG_LON, BALAIRUNG_LAT);
  const balairung = bOsm
    ? { x: bOsm[0], z: bOsm[1], source: 'osm-building' }
    : { x: bFx, z: bFz, source: 'fallback-config' };

  const pOsm = findOsmCenter(ctx?.REC?.a, r => r.id === PANCASILA_PLAZA_OSM_ID, qd);
  const [pFx, pFz] = toXZ(PANCASILA_PLAZA_LON, PANCASILA_PLAZA_LAT);
  const pancasilaPlaza = pOsm
    ? { x: pOsm[0], z: pOsm[1], source: 'osm-plaza' }
    : { x: pFx, z: pFz, source: 'fallback-config' };

  const rOsm = findOsmCenter(ctx?.REC?.a, r => r.id === BUNDARAN_OSM_ISLAND_ID, qd)
    || findOsmCenter(ctx?.REC?.r, r => r.id === BUNDARAN_OSM_ROAD_ID || /bundaran ugm/i.test(r.n || ''), qd);
  const [rFx, rFz] = toXZ(BUNDARAN_LON, BUNDARAN_LAT);
  const bundaran = rOsm
    ? { x: rOsm[0], z: rOsm[1], source: 'osm-roundabout' }
    : { x: rFx, z: rFz, source: 'fallback-config' };

  return { balairung, pancasilaPlaza, bundaran };
}

function sampleGroundHeight(ctx, x, z) {
  const fn = ctx?.getGroundY || ctx?.terrainH || ctx?.terrain?.getGroundY;
  if (typeof fn === 'function') {
    const y = fn(x, z);
    if (Number.isFinite(y)) return y;
  }
  return 0;
}

/**
 * Suppress raw OSM building extrusions whose centroids fall inside any UGM landmark zone.
 */
export function suppressOverlappingOsmBuildings(ctx, zones) {
  const recs = ctx?.REC?.b;
  if (!Array.isArray(recs) || !recs.length || !Array.isArray(zones) || !zones.length) return 0;
  const qd = ctx.Qd ?? CITY_CONFIG.projection.quantizeM;
  let suppressed = 0;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (!r || r._skipOverlap) continue;
    let bx = null;
    let bz = null;
    if (Array.isArray(r._c) && r._c.length >= 2) {
      bx = r._c[0];
      bz = r._c[1];
    } else if (r.r && r.r[0] && r.r[0].length >= 6) {
      const flat = r.r[0];
      let sx = 0;
      let sz = 0;
      const n = flat.length / 2;
      for (let k = 0; k < flat.length; k += 2) {
        sx += flat[k] * qd;
        sz += flat[k + 1] * qd;
      }
      bx = sx / n;
      bz = sz / n;
    }
    if (bx === null || bz === null) continue;
    for (let zIdx = 0; zIdx < zones.length; zIdx++) {
      const z = zones[zIdx];
      const dx = bx - z.x;
      const dz = bz - z.z;
      if (dx * dx + dz * dz <= z.r * z.r) {
        r._skipOverlap = true;
        suppressed++;
        break;
      }
    }
  }
  return suppressed;
}

function normalizeGeo(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function mergeBucket(parts, sanitize) {
  if (!parts.length) return null;
  const norm = parts.map(normalizeGeo);
  const merged = mergeGeometries(norm, false);
  for (let i = 0; i < parts.length; i++) {
    if (norm[i] !== parts[i]) norm[i].dispose();
    parts[i].dispose();
  }
  if (!merged) return null;
  if (typeof sanitize === 'function') sanitize(merged);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function makeFrameBuilder(ox, oy, oz, rotY) {
  const place = (g, lx, ly, lz, localRotY = 0) => {
    if (localRotY) g.rotateY(localRotY);
    g.translate(lx, ly, lz);
    if (rotY) g.rotateY(rotY);
    g.translate(ox, oy, oz);
    return g;
  };
  return {
    box(w, h, d, y0, lx = 0, lz = 0, localRotY = 0) {
      return place(new THREE.BoxGeometry(w, h, d), lx, y0 + h * 0.5, lz, localRotY);
    },
    cyl(rTop, rBot, h, seg, y0, lx = 0, lz = 0, localRotY = 0) {
      return place(new THREE.CylinderGeometry(rTop, rBot, h, seg), lx, y0 + h * 0.5, lz, localRotY);
    },
    /** Rectangular Javanese limasan/joglo hip roof via 4-sided truncated pyramid. */
    hipRoof(wBot, dBot, wTop, dTop, h, y0, lx = 0, lz = 0) {
      const k = Math.SQRT1_2;
      const g = new THREE.CylinderGeometry(k, k, h, 4);
      g.rotateY(Math.PI / 4);
      const pos = g.attributes.position;
      const sxTop = wTop / wBot;
      const szTop = dTop / dBot;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const isTop = y > 0;
        pos.setX(i, pos.getX(i) * wBot * (isTop ? sxTop : 1));
        pos.setZ(i, pos.getZ(i) * dBot * (isTop ? szTop : 1));
      }
      pos.needsUpdate = true;
      g.computeVertexNormals();
      return place(g, lx, y0 + h * 0.5, lz, 0);
    },
  };
}

function buildBalairungParts(buckets, ox, oy, oz, rotY) {
  const { andesite, cream, terracotta, glazing, gold } = buckets;
  const f = makeFrameBuilder(ox, oy, oz, rotY);

  // 1) Stepped plaza apron & foundation skirt embedded to PLINTH_EMBED_Y (-0.15 m)
  andesite.push(f.box(76, 0.50, 54, PLINTH_EMBED_Y));
  cream.push(f.box(68, 0.70, 46, 0.35));
  // Front ceremonial stairs stepping down toward Lapangan Pancasila (+Z)
  andesite.push(f.box(28, 0.24, 5.4, 0.35, 0, 24.4));
  cream.push(f.box(24, 0.24, 3.4, 0.59, 0, 23.4));
  cream.push(f.box(20, 0.22, 1.8, 0.83, 0, 22.6));

  // 2) Central Balairung hall core & symmetrical gallery wings
  const yDeck = 1.05;
  cream.push(f.box(34, 9.75, 26, yDeck, 0, -2.0));
  glazing.push(f.box(32.8, 6.2, 24.8, yDeck + 1.4, 0, -2.0)); // recessed >0.55 m behind frame
  // Horizontal floor spandrel & upper cornice bands
  cream.push(f.box(35.2, 0.65, 27.2, yDeck + 4.4, 0, -2.0));
  cream.push(f.box(36.0, 0.75, 28.0, yDeck + 9.1, 0, -2.0));
  gold.push(f.box(36.3, 0.16, 28.3, yDeck + 9.85, 0, -2.0));

  for (const side of [-1, 1]) {
    const wx = side * 25.0;
    cream.push(f.box(18, 7.15, 19, yDeck, wx, -3.0));
    glazing.push(f.box(16.8, 4.4, 17.8, yDeck + 1.2, wx, -3.0));
    cream.push(f.box(18.8, 0.55, 19.8, yDeck + 3.5, wx, -3.0));
    cream.push(f.box(19.2, 0.60, 20.2, yDeck + 6.7, wx, -3.0));
    terracotta.push(f.hipRoof(21.4, 22.4, 8.2, 6.2, 3.6, yDeck + 7.25, wx, -3.0));
    gold.push(f.box(8.4, 0.22, 0.40, yDeck + 10.85, wx, -3.0));
  }

  // 3) Iconic 9-bay front colonnade loggia & porte-cochère portico (+Z facing Lapangan Pancasila)
  for (let i = -4; i <= 4; i++) {
    const cx = i * 6.0;
    andesite.push(f.box(1.10, 0.55, 1.10, yDeck, cx, 14.5));
    cream.push(f.box(0.76, 7.65, 0.76, yDeck + 0.55, cx, 14.5));
    gold.push(f.box(0.96, 0.22, 0.96, yDeck + 8.20, cx, 14.5));
  }
  cream.push(f.box(52.0, 1.15, 3.6, yDeck + 8.42, 0, 14.2));
  gold.push(f.box(52.4, 0.16, 3.8, yDeck + 9.57, 0, 14.2));

  // Projecting central ceremonial portico (4 columns + pediment + UGM crest)
  for (const px of [-7.5, -2.5, 2.5, 7.5]) {
    andesite.push(f.box(1.22, 0.60, 1.22, yDeck, px, 19.4));
    cream.push(f.box(0.84, 7.90, 0.84, yDeck + 0.60, px, 19.4));
    gold.push(f.box(1.06, 0.24, 1.06, yDeck + 8.50, px, 19.4));
  }
  cream.push(f.box(18.4, 1.35, 6.4, yDeck + 8.74, 0, 17.6));
  terracotta.push(f.hipRoof(20.6, 8.2, 9.6, 2.2, 2.35, yDeck + 10.09, 0, 17.6));
  gold.push(f.cyl(0.95, 0.95, 0.24, 8, yDeck + 9.28, 0, 20.85, Math.PI / 8));

  // 4) Tiered Javanese Joglo / Tajug central pavilion roof & gilded mustaka crown
  const yRoof0 = yDeck + 9.75; // 10.80 m
  terracotta.push(f.hipRoof(41.0, 32.0, 23.0, 16.5, 3.9, yRoof0, 0, -2.0));
  // Clerestory lantern neck
  cream.push(f.box(21.6, 1.75, 15.2, yRoof0 + 3.85, 0, -2.0));
  glazing.push(f.box(20.4, 1.05, 14.0, yRoof0 + 4.15, 0, -2.0));
  // Upper steep joglo roof & mustaka finial (top at 21.6 m)
  terracotta.push(f.hipRoof(24.4, 17.6, 4.6, 3.0, 3.85, yRoof0 + 5.55, 0, -2.0));
  gold.push(f.box(4.8, 0.34, 0.52, yRoof0 + 9.40, 0, -2.0));
  gold.push(f.cyl(0.14, 0.42, 1.06, 8, yRoof0 + 9.74, 0, -2.0));
}

function buildPancasilaPlazaParts(buckets, ox, oy, oz, rotY) {
  const { andesite, cream, gold } = buckets;
  const f = makeFrameBuilder(ox, oy, oz, rotY);

  // Circular Lapangan Pancasila ceremonial medallion embedded to PLINTH_EMBED_Y
  andesite.push(f.cyl(11.2, 11.4, 0.33, 24, PLINTH_EMBED_Y));
  cream.push(f.cyl(9.6, 9.8, 0.14, 24, 0.18));
  andesite.push(f.cyl(4.2, 4.4, 0.24, 16, 0.32));
  // Central Pancasila compass pedestal & gilded star stele
  cream.push(f.cyl(1.35, 1.65, 1.85, 8, 0.56, 0, 0, Math.PI / 8));
  gold.push(f.cyl(0.28, 0.72, 1.15, 8, 2.41, 0, 0, Math.PI / 8));

  // Axial ceremonial runner pavers & flanking Bulaksumur stone gate markers
  for (const dz of [-15.5, 15.5]) {
    andesite.push(f.box(4.2, 0.24, 7.6, PLINTH_EMBED_Y, 0, dz));
  }
  for (const sx of [-12.6, 12.6]) {
    andesite.push(f.box(1.9, 0.55, 1.9, PLINTH_EMBED_Y, sx, 0));
    cream.push(f.box(1.25, 2.55, 1.25, 0.40, sx, 0));
    gold.push(f.box(1.42, 0.22, 1.42, 2.95, sx, 0));
  }
}

function buildBundaranParts(buckets, ox, oy, oz, rotY) {
  const { andesite, cream, terracotta, gold } = buckets;
  const f = makeFrameBuilder(ox, oy, oz, rotY);

  // 1) Circular Bundaran UGM roundabout island embedded to PLINTH_EMBED_Y
  andesite.push(f.cyl(9.8, 10.0, 0.39, 24, PLINTH_EMBED_Y));
  cream.push(f.cyl(8.4, 8.6, 0.32, 24, 0.24));
  andesite.push(f.cyl(5.2, 5.4, 0.30, 16, 0.56));

  // 2) Central Bundaran UGM monument plinth, tapered obelisk & UGM star finial
  cream.push(f.cyl(2.6, 2.9, 0.85, 8, 0.86, 0, 0, Math.PI / 8));
  gold.push(f.cyl(2.7, 2.7, 0.16, 8, 1.71, 0, 0, Math.PI / 8));
  cream.push(f.cyl(0.88, 1.48, 7.20, 8, 1.87, 0, 0, Math.PI / 8));
  gold.push(f.cyl(1.06, 0.94, 0.28, 8, 9.07, 0, 0, Math.PI / 8));
  gold.push(f.cyl(0.10, 0.58, 1.85, 8, 9.35, 0, 0, Math.PI / 8));

  // 3) Flanking Gerbang Bulaksumur gateway pylons framing the northern Boulevard approach
  for (const sx of [-11.5, 11.5]) {
    andesite.push(f.box(2.4, 0.65, 2.4, PLINTH_EMBED_Y, sx, -11.2));
    cream.push(f.box(1.75, 4.45, 1.75, 0.50, sx, -11.2));
    gold.push(f.box(1.95, 0.20, 1.95, 4.95, sx, -11.2));
    terracotta.push(f.hipRoof(2.7, 2.7, 0.6, 0.6, 1.05, 5.15, sx, -11.2));
    gold.push(f.cyl(0.08, 0.22, 0.45, 8, 6.20, sx, -11.2));
  }
}

export function createUgmCampus(ctx) {
  const anchors = resolveUgmAnchors(ctx);
  const { balairung, pancasilaPlaza, bundaran } = anchors;

  const balairungY = sampleGroundHeight(ctx, balairung.x, balairung.z);
  const pancasilaY = sampleGroundHeight(ctx, pancasilaPlaza.x, pancasilaPlaza.z);
  const bundaranY = sampleGroundHeight(ctx, bundaran.x, bundaran.z);

  const exclusionZones = [
    { x: balairung.x, z: balairung.z, r: BALAIRUNG_SUPPRESS_RADIUS_M },
    { x: pancasilaPlaza.x, z: pancasilaPlaza.z, r: PANCASILA_PLAZA_SUPPRESS_RADIUS_M },
    { x: bundaran.x, z: bundaran.z, r: BUNDARAN_SUPPRESS_RADIUS_M },
  ];
  const suppressedCount = suppressOverlappingOsmBuildings(ctx, exclusionZones);

  // Reserve footprints in ParcelOccupancyLedger so street-furniture/parcel kits never clip
  registerParcelExclusion(ctx, balairung.x, balairung.z, 40, 29, UGM_AXIS_ROT_Y, `${UGM_LANDMARK_ID}:balairung`);
  registerParcelExclusion(ctx, pancasilaPlaza.x, pancasilaPlaza.z, 15, 19, UGM_AXIS_ROT_Y, `${UGM_LANDMARK_ID}:pancasila`);
  registerParcelExclusion(ctx, bundaran.x, bundaran.z, 14, 15, UGM_AXIS_ROT_Y, `${UGM_LANDMARK_ID}:bundaran`);

  const scope = ctx?.resources?.createScope?.(`landmark:${UGM_LANDMARK_ID}`) || null;

  const mats = {
    andesite: new THREE.MeshStandardMaterial({ color: 0x4e4c48, roughness: 0.82, metalness: 0.04 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xefeae0, roughness: 0.58, metalness: 0.03 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0x8e4733, roughness: 0.68, metalness: 0.05 }),
    glazing: new THREE.MeshStandardMaterial({ color: 0x263542, roughness: 0.22, metalness: 0.35 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd6b04a, roughness: 0.32, metalness: 0.66 }),
  };

  // Build all 3 assemblies in Balairung-relative coordinates so vertex values stay small & exact
  const buckets = { andesite: [], cream: [], terracotta: [], glazing: [], gold: [] };
  buildBalairungParts(buckets, 0, 0, 0, UGM_AXIS_ROT_Y);
  buildPancasilaPlazaParts(
    buckets,
    pancasilaPlaza.x - balairung.x,
    pancasilaY - balairungY,
    pancasilaPlaza.z - balairung.z,
    UGM_AXIS_ROT_Y,
  );
  buildBundaranParts(
    buckets,
    bundaran.x - balairung.x,
    bundaranY - balairungY,
    bundaran.z - balairung.z,
    UGM_AXIS_ROT_Y,
  );

  const fid = typeof ctx?.addFeat === 'function'
    ? ctx.addFeat(
        'b',
        {
          id: UGM_LANDMARK_ID,
          n: 'Universitas Gadjah Mada · Balairung & Bulaksumur',
          t: 'university',
          typ: 'institusi',
          h: UGM_BALAIRUNG_HEIGHT_M,
          hs: 3,
        },
        [balairung.x, balairung.z],
        balairungY + UGM_BALAIRUNG_HEIGHT_M,
      )
    : -1;
  if (fid >= 0 && ctx?.FT?.[fid]) {
    ctx.FT[fid].note = 'Balairung UGM, Lapangan Pancasila & Bundaran Bulaksumur.';
  }

  const group = new THREE.Group();
  group.name = `landmark:${UGM_LANDMARK_ID}`;
  group.position.set(balairung.x, balairungY, balairung.z);
  group.matrixAutoUpdate = false;
  group.updateMatrix();

  const meshes = [];
  let totalTriangles = 0;
  for (const key of ['andesite', 'cream', 'terracotta', 'glazing', 'gold']) {
    const geo = mergeBucket(buckets[key], ctx?.sanitizeGeometry);
    const mat = mats[key];
    if (!geo) {
      mat.dispose();
      continue;
    }
    if (fid >= 0 && typeof ctx?.setMeta === 'function') {
      ctx.setMeta(geo, fid);
    }
    scope?.trackGeometry(geo);
    scope?.trackMaterial(mat);
    totalTriangles += Math.round(geo.attributes.position.count / 3);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${UGM_LANDMARK_ID}:${key}`;
    mesh.castShadow = key !== 'andesite';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.layers.enable(6);
    group.add(mesh);
    meshes.push(mesh);
    if (Array.isArray(ctx?.PICK)) ctx.PICK.push(mesh);
  }

  if (ctx?.scene && typeof ctx.scene.add === 'function') {
    ctx.scene.add(group);
  }
  if (ctx?.state) {
    ctx.state._staticVisDirty = true;
    ctx.state._rescanShadows = true;
  }
  ctx?.shadowRegistry?.markDirty?.();

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (group.parent) group.parent.remove(group);
    if (Array.isArray(ctx?.PICK)) {
      for (const m of meshes) {
        const idx = ctx.PICK.indexOf(m);
        if (idx >= 0) ctx.PICK.splice(idx, 1);
      }
    }
    if (scope && !scope.disposed) {
      scope.dispose();
    } else {
      for (const m of meshes) {
        m.geometry?.dispose?.();
        m.material?.dispose?.();
      }
    }
    if (ctx?.state) {
      ctx.state._staticVisDirty = true;
      ctx.state._rescanShadows = true;
    }
    ctx?.shadowRegistry?.markDirty?.();
    if (_activeHandle?.group === group) _activeHandle = null;
  };

  scope?.trackCleanup(() => {
    if (!disposed) dispose();
  });

  const handle = {
    id: UGM_LANDMARK_ID,
    group,
    meshes,
    position: [balairung.x, balairungY, balairung.z],
    anchors: {
      balairung: { ...balairung, groundY: balairungY },
      pancasilaPlaza: { ...pancasilaPlaza, groundY: pancasilaY },
      bundaran: { ...bundaran, groundY: bundaranY },
    },
    groundY: balairungY,
    heightM: UGM_BALAIRUNG_HEIGHT_M,
    triangleCount: totalTriangles,
    suppressedOsmBuildings: suppressedCount,
    dispose,
  };
  _activeHandle = handle;
  return handle;
}

export async function init(ctx) {
  if (_activeHandle) _activeHandle.dispose();
  return createUgmCampus(ctx);
}

export function dispose() {
  if (_activeHandle) _activeHandle.dispose();
}

export default init;
