/**
 * Offline Spatial Analysis Pre-Compiler — Pilot #1: Kali Code Flood Exposure SDSS (Q50).
 *
 * Deterministic, zero-dependency Node.js ESM compiler using built-in `node:fs` and `node:zlib`.
 * Reads `public/data/yogya-dem.json` (128x152 GLO-30 decimeter elevation grid) and
 * `public/data/yogya.json.gz` (OSM Yogyakarta buildings & waterways), computes Height Above
 * Nearest Drainage (HAND), Q50 overbank surge depth, structural vulnerability, and SDSS
 * mitigation priority across the Kali Code valley corridor, and writes a compact (< 150 KB)
 * payload to `public/data/analysis/kali-code-flood.json`.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { CITY_CONFIG } from '../../src/config/city-config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

const CORRIDOR_BUFFER_M = 350.0;
const SEMPADAN_CRITICAL_M = 15.0;
const Q50_SURGE_STAGE_M = 3.2;
const VALLEY_ATTENUATION_L_M = 95.0;
const MIN_EXPOSURE_DEPTH_M = 0.05;

const round2 = (n) => Math.round(n * 100) / 100;

/** Bilinear elevation sampler on `yogya-dem.json` decimeter grid (returns ASL meters). */
export function sampleDemBilinearASL(dem, x, z) {
  const [sx0, sz0, sx1, sz1] = dem.slab || CITY_CONFIG.slab;
  const sw = sx1 - sx0;
  const sd = sz1 - sz0;
  const gw = dem.w;
  const gh = dem.h;
  const arr = dem.elevDm;
  const u = Math.max(0, Math.min(gw - 1, ((x - sx0) / sw) * (gw - 1)));
  const v = Math.max(0, Math.min(gh - 1, ((z - sz0) / sd) * (gh - 1)));
  const i0 = Math.floor(u);
  const j0 = Math.floor(v);
  const fx = u - i0;
  const fz = v - j0;
  const i1 = Math.min(gw - 1, i0 + 1);
  const j1 = Math.min(gh - 1, j0 + 1);
  const top = arr[j0 * gw + i0] * (1 - fx) + arr[j0 * gw + i1] * fx;
  const bot = arr[j1 * gw + i0] * (1 - fx) + arr[j1 * gw + i1] * fx;
  return (top * (1 - fz) + bot * fz) * 0.1;
}

/**
 * Extract Kali Code / Boyong river segments within the Yogyakarta slab (+400m boundary margin).
 * Matches by explicit OSM river name (`Code` / `Boyong`) or unnamed central N-S river corridor
 * passing between UGM, Tugu Pal Putih, and Mergangsan while excluding named non-Code rivers.
 */
export function extractKaliCodeSegments(waterways, q, slab) {
  const [sx0, sz0, sx1, sz1] = slab;
  const codeNameRe = /\b(code|boyong)\b/i;
  const otherRiverRe = /\b(winongo|gajah\s*wong|gajahwong|mbuntung|buntung|belik|mataram)\b/i;

  const matchedWays = [];
  const segments = [];
  const zMinClip = sz0 - CORRIDOR_BUFFER_M - 50;
  const zMaxClip = sz1 + CORRIDOR_BUFFER_M + 50;

  for (let wIdx = 0; wIdx < waterways.length; wIdx++) {
    const w = waterways[wIdx];
    const flat = w.p || (w.r && w.r[0]);
    if (!flat || flat.length < 4) continue;

    const name = String(w.n || '').trim();
    const byName = codeNameRe.test(name);
    let byCentralCorridor = false;

    if (!byName && !otherRiverRe.test(name) && w.t === 'river') {
      let centralVertices = 0;
      let zMinW = 1e9;
      let zMaxW = -1e9;
      for (let i = 0; i < flat.length; i += 2) {
        const x = flat[i] * q;
        const z = flat[i + 1] * q;
        if (z >= sz0 && z <= sz1 && x >= 80 && x <= 760) {
          centralVertices++;
          if (z < zMinW) zMinW = z;
          if (z > zMaxW) zMaxW = z;
        }
      }
      byCentralCorridor = centralVertices >= 6 && (zMaxW - zMinW) >= 600;
    }

    if (!byName && !byCentralCorridor) continue;
    matchedWays.push(w);

    for (let i = 0; i + 3 < flat.length; i += 2) {
      const x0 = flat[i] * q;
      const z0 = flat[i + 1] * q;
      const x1 = flat[i + 2] * q;
      const z1 = flat[i + 3] * q;
      if (Math.max(z0, z1) < zMinClip || Math.min(z0, z1) > zMaxClip) continue;
      if (Math.max(x0, x1) < sx0 - CORRIDOR_BUFFER_M || Math.min(x0, x1) > sx1 + CORRIDOR_BUFFER_M) continue;
      segments.push([x0, z0, x1, z1]);
    }
  }

  return { matchedWays, segments };
}

/** Classify building Q50 flood exposure into SDSS risk class (`0..4`) and mitigation action (`0..4`). */
export function classifyFloodVulnerability(depthM, handM, distM, stories, heightM) {
  const isSingleStory = stories <= 1 || heightM <= 4.6;
  const inCriticalSempadan = distM <= SEMPADAN_CRITICAL_M;

  // Class 0 ("Aman"): minor sheet fringe below the 0.30 m actionable inundation threshold
  if (depthM < 0.30 && !inCriticalSempadan) {
    return { c: 0, a: 0 };
  }

  // Class 4 ("Kritis Bantaran"): <= 15 m riparian sempadan, >= 2.35 m extreme surge, or 1-story house on immediate lower bank
  if (
    (inCriticalSempadan && depthM >= 0.30) ||
    depthM >= 2.35 ||
    (isSingleStory && distM <= 28.0 && handM <= 0.85 && depthM >= 1.85)
  ) {
    return { c: 4, a: 4 };
  }

  // Class 3 ("Risiko Tinggi"): deep inundation (>= 1.45 m) or vulnerable 1-story structure in low HAND zone
  if (depthM >= 1.45 || (distM <= 35.0 && depthM >= 1.15) || (isSingleStory && handM <= 1.25 && depthM >= 1.15)) {
    // Single-story houses in deep HAND zones get elevated vertical evacuation priority (action 4)
    const a = isSingleStory && handM <= 1.10 && depthM >= 1.35 ? 4 : 3;
    return { c: 3, a };
  }

  // Class 2 ("Waspada"): moderate overbank inundation (0.75..1.45 m) or 1-story house in low HAND pocket
  if (depthM >= 0.75 || (isSingleStory && handM <= 1.15 && depthM >= 0.55)) {
    return { c: 2, a: 2 };
  }

  // Class 1 ("Genangan Dangkal"): 0.30..0.75 m secondary drainage backwater / terrace ponding
  return { c: 1, a: 1 };
}

export function compileKaliCodeFloodAnalysis() {
  const demPath = path.join(ROOT_DIR, 'public/data/yogya-dem.json');
  const osmPath = path.join(ROOT_DIR, 'public/data/yogya.json.gz');
  const outPath = path.join(ROOT_DIR, 'public/data/analysis/kali-code-flood.json');

  const dem = JSON.parse(fs.readFileSync(demPath, 'utf8'));
  const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(osmPath)).toString('utf8'));
  const meta = raw[0];
  const q = Number.isFinite(meta?.q) ? meta.q : CITY_CONFIG.projection.quantizeM;
  const slab = dem.slab || meta?.slab || CITY_CONFIG.slab;
  const [sx0, sz0, sx1, sz1] = slab;

  const waterways = [];
  const bldRecords = [];
  for (let i = 1; i < raw.length; i++) {
    const r = raw[i];
    if (r.k === 'w') waterways.push(r);
    else if (r.k === 'b') bldRecords.push(r);
  }

  const { matchedWays, segments } = extractKaliCodeSegments(waterways, q, slab);
  if (segments.length === 0) {
    throw new Error('Failed to match any Kali Code waterway segments in yogya.json.gz');
  }

  // Compute tight corridor X/Z envelope around extracted segments (+CORRIDOR_BUFFER_M) for fast culling
  let segMinX = 1e9;
  let segMaxX = -1e9;
  let segMinZ = 1e9;
  let segMaxZ = -1e9;
  for (let i = 0; i < segments.length; i++) {
    const [ax, az, bx, bz] = segments[i];
    if (ax < segMinX) segMinX = ax;
    if (bx < segMinX) segMinX = bx;
    if (ax > segMaxX) segMaxX = ax;
    if (bx > segMaxX) segMaxX = bx;
    if (az < segMinZ) segMinZ = az;
    if (bz < segMinZ) segMinZ = bz;
    if (az > segMaxZ) segMaxZ = az;
    if (bz > segMaxZ) segMaxZ = bz;
  }
  const cullX0 = Math.max(sx0, segMinX - CORRIDOR_BUFFER_M);
  const cullX1 = Math.min(sx1, segMaxX + CORRIDOR_BUFFER_M);
  const cullZ0 = Math.max(sz0, segMinZ - CORRIDOR_BUFFER_M);
  const cullZ1 = Math.min(sz1, segMaxZ + CORRIDOR_BUFFER_M);
  const maxD2 = CORRIDOR_BUFFER_M * CORRIDOR_BUFFER_M;

  const buildings = {};
  let mappedCount = 0;
  let defaultAffectedCount = 0;
  let defaultCriticalCount = 0;
  const classCounts = [0, 0, 0, 0, 0];

  for (let bIdx = 0; bIdx < bldRecords.length; bIdx++) {
    const b = bldRecords[bIdx];
    const outer = b.r && b.r[0];
    if (!outer || outer.length < 6 || !b.id) continue;

    // Vertex centroid matching `src/core/math.js` `centroid()`
    let sumX = 0;
    let sumZ = 0;
    const nPts = outer.length >>> 1;
    for (let k = 0; k < outer.length; k += 2) {
      sumX += outer[k] * q;
      sumZ += outer[k + 1] * q;
    }
    const cx = sumX / nPts;
    const cz = sumZ / nPts;

    if (cx < cullX0 || cx > cullX1 || cz < cullZ0 || cz > cullZ1) continue;

    let minD2 = Infinity;
    let nearX = cx;
    let nearZ = cz;
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      const ax = seg[0];
      const az = seg[1];
      const dx = seg[2] - ax;
      const dz = seg[3] - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / len2)) : 0;
      const px = ax + dx * t;
      const pz = az + dz * t;
      const d2 = (cx - px) * (cx - px) + (cz - pz) * (cz - pz);
      if (d2 < minD2) {
        minD2 = d2;
        nearX = px;
        nearZ = pz;
      }
    }

    if (minD2 > maxD2) continue;
    const distM = Math.sqrt(minD2);

    const bldgElev = sampleDemBilinearASL(dem, cx, cz);
    const streamElev = sampleDemBilinearASL(dem, nearX, nearZ);
    const handM = Math.max(0, bldgElev - streamElev);

    // Deterministic Q50 overbank surge stage (~3.2 m at channel with lateral valley attenuation)
    const surgeStageM = Q50_SURGE_STAGE_M * Math.exp(-distM / VALLEY_ATTENUATION_L_M);
    const rawDepthM = surgeStageM - handM;
    if (rawDepthM <= MIN_EXPOSURE_DEPTH_M) continue;

    const v = round2(rawDepthM);
    if (v <= MIN_EXPOSURE_DEPTH_M) continue;
    const h = round2(handM);

    const heightM = Number.isFinite(b.h) ? b.h : 3.5;
    const stories = Number.isFinite(b.fl) && b.fl > 0 ? b.fl : Math.max(1, Math.round(heightM / 3.5));
    const { c, a } = classifyFloodVulnerability(v, h, distM, stories, heightM);

    buildings[b.id] = { v, h, c, a };
    mappedCount++;
    classCounts[c]++;
    if (v >= 0.3) {
      defaultAffectedCount++;
      if (c === 4) defaultCriticalCount++;
    }
  }

  const payload = {
    meta: {
      id: 'kali-code-flood',
      title: 'Eksposur Genangan Koridor Kali Code (Skenario Q50)',
      unit: 'm',
      defaultThreshold: 0.3,
      maxThreshold: 2.5,
    },
    palette: ['#e2e8f0', '#7dd3fc', '#38bdf8', '#0284c7', '#1e3a8a'],
    labels: ['Aman', 'Genangan Dangkal', 'Waspada', 'Risiko Tinggi', 'Kritis Bantaran'],
    actions: [
      'Monitoring drainase mikro',
      'Normalisasi saluran sekunder & sumur resapan',
      'Pemasangan flood-barrier & peninggian peil lantai',
      'Prioritas talud penguat tebing & pompa mobile',
      'Relokasi sempadan 15m / jalur evakuasi vertikal wajib',
    ],
    buildings,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(outPath, jsonText, 'utf8');
  const byteSize = Buffer.byteLength(jsonText, 'utf8');

  console.log(
    `[compute-kali-code] Matched ${matchedWays.length} OSM waterway(s) (${matchedWays.map((w) => `${w.id}:${w.n || w.t}`).join(', ')}) -> ${segments.length} corridor segments.`
  );
  console.log(
    `[compute-kali-code] Mapped ${mappedCount} exposed buildings (at >=0.3m: ${defaultAffectedCount} affected, ${defaultCriticalCount} critical; classes=${JSON.stringify(classCounts)}).`
  );
  console.log(
    `[compute-kali-code] Wrote ${path.relative(ROOT_DIR, outPath)} (${byteSize.toLocaleString('en-US')} bytes / ${(byteSize / 1024).toFixed(2)} KB).`
  );

  return { outPath, byteSize, matchedWaysCount: matchedWays.length, segmentCount: segments.length, mappedCount, defaultAffectedCount, defaultCriticalCount, classCounts };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  compileKaliCodeFloodAnalysis();
}
