import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_CONFIG, toXZ } from '../../config/city-config.js';
import { PLINTH_EMBED_Y } from '../arch/tectonic-kernel.js';
import { registerParcelExclusion } from '../arch/parcel-ledger.js';

/**
 * KartaScope Yogyakarta Landmark — Tugu Pal Putih (De Witte Paal, 1889).
 *
 * Anchored at world origin (0, 0) derived from `CITY_CONFIG.origin`
 * (`lat: -7.7829, lon: 110.3670`) and loaded lazily via `src/world/districts/registry.js`.
 *
 * Architecture (total height ~15.2 m above plaza grade, lean ~1.4k tris / 4 draw calls):
 *   1. Circular roundabout plaza apron with embedded andesite curb & Sumbu Filosofis markers.
 *   2. Stepped square plinth & pedestal die with 4 cardinal gold-framed prasasti plaques.
 *   3. Tiered octagonal/cylindrical column shaft with decorative horizontal collar moldings.
 *   4. Tapered ribbed conical spire & gilded golong-gilig orb finial.
 *
 * Zero `Math.random()`, zero new `patch()` shader keys, full `ResourceRegistry` ownership.
 */

export const TUGU_LANDMARK_ID = 'tugu-pal-putih';
export const TUGU_OSM_ISLAND_ID = 'w557935922';
export const TUGU_OSM_ROUNDABOUT_ID = 'w357658481';
// Area-weighted centroid offset of OSM Tugu Pal Putih island (w557935922) relative to CITY_CONFIG.origin (0, 0)
export const TUGU_OFFSET_X = 7.98;
export const TUGU_OFFSET_Z = 0.85;
export const TUGU_SUPPRESS_RADIUS_M = 12.0;
export const TUGU_PLAZA_RADIUS_M = 7.1;
export const TUGU_TOTAL_HEIGHT_M = 15.25;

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

/**
 * Resolve Tugu Pal Putih's world XZ anchor from the loaded OSM island (`w557935922`)
 * or roundabout (`w357658481`), falling back to `(origin + TUGU_OFFSET_X/Z)` when
 * `yogya.json.gz` is absent (e.g. synthetic mode) without altering `CITY_CONFIG.origin`.
 */
export function resolveTuguAnchor(ctx) {
  const qd = ctx?.Qd ?? CITY_CONFIG.projection.quantizeM;
  const areas = ctx?.REC?.a;
  if (Array.isArray(areas)) {
    const island = areas.find(r => r && (r.id === TUGU_OSM_ISLAND_ID || /tugu pal putih/i.test(r.n || '')));
    const c = island?.r?.[0] ? computeFlatRingCentroid(island.r[0], qd) : null;
    if (c) return { x: c[0], z: c[1], source: 'osm-island' };
  }
  const roads = ctx?.REC?.r;
  if (Array.isArray(roads)) {
    const rb = roads.find(r => r && r.id === TUGU_OSM_ROUNDABOUT_ID);
    const c = rb?.p ? computeFlatRingCentroid(rb.p, qd) : null;
    if (c) return { x: c[0], z: c[1], source: 'osm-roundabout' };
  }
  const [rawX, rawZ] = toXZ(CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  return {
    x: (rawX || 0) + TUGU_OFFSET_X,
    z: (rawZ || 0) + TUGU_OFFSET_Z,
    source: 'fallback-offset',
  };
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

function sampleGroundHeight(ctx, x, z) {
  const fn = ctx?.getGroundY || ctx?.terrainH || ctx?.terrain?.getGroundY;
  if (typeof fn === 'function') {
    const y = fn(x, z);
    if (Number.isFinite(y)) return y;
  }
  return 0;
}

/**
 * Suppress any raw OSM building records whose footprint centroid sits inside
 * the Tugu Pal Putih monument zone so no generic box clips the monument.
 */
export function suppressOverlappingOsmBuildings(ctx, cx, cz, radius = TUGU_SUPPRESS_RADIUS_M) {
  const recs = ctx?.REC?.b;
  if (!Array.isArray(recs) || !recs.length) return 0;
  const qd = ctx.Qd ?? CITY_CONFIG.projection.quantizeM;
  const r2 = radius * radius;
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
    const dx = bx - cx;
    const dz = bz - cz;
    if (dx * dx + dz * dz <= r2) {
      r._skipOverlap = true;
      suppressed++;
    }
  }
  return suppressed;
}

function buildMonumentGeometries(sanitize) {
  const white = [];
  const gold = [];
  const andesite = [];
  const plaza = [];

  const cyl = (rTop, rBot, h, seg, y0, rotY = 0) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (rotY) g.rotateY(rotY);
    g.translate(0, y0 + h * 0.5, 0);
    return g;
  };
  const box = (w, h, d, y0, x = 0, z = 0, rotY = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y0 + h * 0.5, z);
    return g;
  };

  // 1) Circular roundabout plaza apron (embedded to PLINTH_EMBED_Y = -0.15 m)
  const skirtH = 0.29; // -0.15 m -> +0.14 m
  andesite.push(cyl(TUGU_PLAZA_RADIUS_M, TUGU_PLAZA_RADIUS_M + 0.14, skirtH, 28, PLINTH_EMBED_Y));
  plaza.push(cyl(TUGU_PLAZA_RADIUS_M - 0.34, TUGU_PLAZA_RADIUS_M - 0.30, 0.06, 28, 0.14));
  andesite.push(cyl(5.25, 5.32, 0.04, 24, 0.20));

  // 4 cardinal Sumbu Filosofis axis pavers & low stone bollards around perimeter
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    andesite.push(box(1.1, 0.05, 1.55, 0.19, ca * 5.65, sa * 5.65, -a + Math.PI / 2));
    // Pair of low heritage bollards flanking each cardinal approach
    for (const side of [-0.95, 0.95]) {
      const bx = ca * 6.45 - sa * side;
      const bz = sa * 6.45 + ca * side;
      andesite.push(cyl(0.14, 0.17, 0.62, 8, 0.14).translate(bx, 0, bz));
      gold.push(cyl(0.10, 0.14, 0.10, 8, 0.76).translate(bx, 0, bz));
    }
  }

  // 2) Stepped square plinth & pedestal die (0.20 m -> 3.45 m)
  const yPlaza = 0.24;
  andesite.push(box(5.35, 0.36, 5.35, yPlaza - 0.04)); // lower dark andesite step
  white.push(box(4.40, 0.42, 4.40, yPlaza + 0.32));    // second stepped white base
  white.push(box(3.70, 0.22, 3.70, yPlaza + 0.74));    // pedestal base plinth molding
  white.push(box(3.08, 1.88, 3.08, yPlaza + 0.96));    // main square pedestal die

  // 4 cardinal recessed prasasti plaques & golden frame trims
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rFace = 1.56;
    const rotY = -a + Math.PI / 2;
    gold.push(box(1.24, 1.18, 0.08, yPlaza + 1.32, ca * rFace, sa * rFace, rotY));
    andesite.push(box(1.06, 0.98, 0.10, yPlaza + 1.42, ca * (rFace + 0.01), sa * (rFace + 0.01), rotY));
  }

  // Pedestal crown cornice & stepped transition collar (3.08 m -> 3.68 m)
  white.push(box(3.52, 0.20, 3.52, yPlaza + 2.84));
  gold.push(box(3.64, 0.10, 3.64, yPlaza + 3.04));
  white.push(box(3.26, 0.24, 3.26, yPlaza + 3.14));
  white.push(cyl(1.36, 1.56, 0.28, 8, yPlaza + 3.38, Math.PI / 8));

  // 3) Tiered octagonal / cylindrical column shaft (3.90 m -> 11.20 m)
  const yShaft0 = yPlaza + 3.66;
  // Base molded collar ring
  gold.push(cyl(1.24, 1.30, 0.16, 12, yShaft0));
  white.push(cyl(1.16, 1.24, 0.26, 8, yShaft0 + 0.16, Math.PI / 8));

  // Lower tapered octagonal shaft (4.32 m -> 7.62 m)
  white.push(cyl(0.92, 1.10, 3.30, 8, yShaft0 + 0.42, Math.PI / 8));

  // Mid-shaft decorative collar moldings
  white.push(cyl(1.04, 1.00, 0.18, 12, yShaft0 + 3.72));
  gold.push(cyl(1.06, 1.06, 0.14, 12, yShaft0 + 3.90));
  white.push(cyl(0.94, 1.02, 0.18, 12, yShaft0 + 4.04));

  // Upper tiered 12-sided shaft (8.12 m -> 10.68 m)
  white.push(cyl(0.72, 0.86, 2.56, 12, yShaft0 + 4.22));

  // Upper capital / crown cornice (10.68 m -> 11.50 m)
  gold.push(cyl(0.84, 0.74, 0.16, 12, yShaft0 + 6.78));
  white.push(cyl(1.02, 0.84, 0.30, 8, yShaft0 + 6.94, Math.PI / 8));
  gold.push(cyl(1.06, 1.06, 0.12, 8, yShaft0 + 7.24, Math.PI / 8));
  white.push(cyl(0.78, 0.96, 0.24, 12, yShaft0 + 7.36));

  // 4) Tapered ribbed spire & gilded golong-gilig finial (11.50 m -> 15.25 m)
  const ySpire0 = yShaft0 + 7.60;
  const spireProfile = [
    new THREE.Vector2(0.74, 0.00),
    new THREE.Vector2(0.76, 0.16),
    new THREE.Vector2(0.62, 0.32),
    new THREE.Vector2(0.65, 0.46),
    new THREE.Vector2(0.54, 0.95),
    new THREE.Vector2(0.57, 1.06),
    new THREE.Vector2(0.42, 1.65),
    new THREE.Vector2(0.45, 1.75),
    new THREE.Vector2(0.28, 2.32),
    new THREE.Vector2(0.31, 2.40),
    new THREE.Vector2(0.16, 2.86),
    new THREE.Vector2(0.10, 3.04),
  ];
  const spireGeo = new THREE.LatheGeometry(spireProfile, 12);
  spireGeo.translate(0, ySpire0, 0);
  white.push(spireGeo);

  // Gilded collar ring + golong-gilig orb + slender tip
  gold.push(cyl(0.18, 0.22, 0.14, 12, ySpire0 + 2.94));
  const orb = new THREE.SphereGeometry(0.24, 12, 8);
  orb.translate(0, ySpire0 + 3.24, 0);
  gold.push(orb);
  gold.push(cyl(0.025, 0.09, 0.58, 8, ySpire0 + 3.44));

  return {
    white: mergeBucket(white, sanitize),
    gold: mergeBucket(gold, sanitize),
    andesite: mergeBucket(andesite, sanitize),
    plaza: mergeBucket(plaza, sanitize),
  };
}

export function createTuguPalPutih(ctx) {
  const anchor = resolveTuguAnchor(ctx);
  const cx = anchor.x;
  const cz = anchor.z;
  const groundY = sampleGroundHeight(ctx, cx, cz);
  const suppressedCount = suppressOverlappingOsmBuildings(ctx, cx, cz, TUGU_SUPPRESS_RADIUS_M);

  // Reserve plaza footprint so street-furniture & parcel kits never spawn props inside the monument
  registerParcelExclusion(ctx, cx, cz, TUGU_PLAZA_RADIUS_M + 1.8, TUGU_PLAZA_RADIUS_M + 1.8, 0, TUGU_LANDMARK_ID);

  const scope = ctx?.resources?.createScope?.(`landmark:${TUGU_LANDMARK_ID}`) || null;

  const mats = {
    white: new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.56, metalness: 0.03 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd8b24c, roughness: 0.30, metalness: 0.68 }),
    andesite: new THREE.MeshStandardMaterial({ color: 0x4b4945, roughness: 0.80, metalness: 0.04 }),
    plaza: new THREE.MeshStandardMaterial({ color: 0xd2cbc0, roughness: 0.68, metalness: 0.03 }),
  };

  const geos = buildMonumentGeometries(ctx?.sanitizeGeometry);

  const fid = typeof ctx?.addFeat === 'function'
    ? ctx.addFeat(
        'm',
        {
          id: TUGU_LANDMARK_ID,
          n: CITY_CONFIG.origin.name,
          t: 'monument',
          h: TUGU_TOTAL_HEIGHT_M,
          hs: 3,
        },
        [cx, cz],
        groundY + TUGU_TOTAL_HEIGHT_M,
      )
    : -1;
  if (fid >= 0 && ctx?.FT?.[fid]) {
    ctx.FT[fid].note = 'Tugu Pal Putih Yogyakarta (1889) — Sumbu Filosofis Utara.';
  }

  const group = new THREE.Group();
  group.name = `landmark:${TUGU_LANDMARK_ID}`;
  group.position.set(cx, groundY, cz);
  group.matrixAutoUpdate = false;
  group.updateMatrix();

  const meshes = [];
  let totalTriangles = 0;
  for (const key of ['plaza', 'andesite', 'white', 'gold']) {
    const geo = geos[key];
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
    mesh.name = `${TUGU_LANDMARK_ID}:${key}`;
    mesh.castShadow = key !== 'plaza';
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
    id: TUGU_LANDMARK_ID,
    group,
    meshes,
    position: [cx, groundY, cz],
    anchorSource: anchor.source,
    groundY,
    heightM: TUGU_TOTAL_HEIGHT_M,
    triangleCount: totalTriangles,
    suppressedOsmBuildings: suppressedCount,
    dispose,
  };
  _activeHandle = handle;
  return handle;
}

export async function init(ctx) {
  if (_activeHandle) _activeHandle.dispose();
  return createTuguPalPutih(ctx);
}

export function dispose() {
  if (_activeHandle) _activeHandle.dispose();
}

export default init;
