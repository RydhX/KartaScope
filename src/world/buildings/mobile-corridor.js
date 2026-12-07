import { CITY_CONFIG, toXZ } from '../../config/city-config.js';

/**
 * Mobile / iOS Safari Constrained Showcase Corridor Filter (Phase 1 OOM Bridge).
 *
 * Derives all spatial anchors strictly from `CITY_CONFIG` (`toXZ`) and the OSM
 * Kali Code (`Sungai Code`) waterway polyline (with deterministic analytical
 * Kali Code valley fallback when `recW` is omitted).
 *
 * Preserves:
 * - 1,400 m core showcase envelope around the Tugu Pal Putih / Kali Code / Malioboro / UGM axis
 * - Full UGM Bulaksumur & Balairung campus
 * - Sumbu Filosofis Tugu -> Malioboro -> Titik Nol / Kraton spine
 * - 100% of the Kali Code riparian SDSS flood-analysis corridor
 */

function distToSegmentSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + dx * t - px;
  const cz = az + dz * t - pz;
  return cx * cx + cz * cz;
}

function getPresetXZ(id, fallbackLon, fallbackLat) {
  const p = CITY_CONFIG.cameraPresets.find(x => x.id === id);
  return p ? toXZ(p.lon, p.lat) : toXZ(fallbackLon, fallbackLat);
}

export function buildKaliCodePolylines(recW = null, qd = CITY_CONFIG.projection.quantizeM) {
  const polylines = [];
  if (Array.isArray(recW)) {
    for (let i = 0; i < recW.length; i++) {
      const w = recW[i];
      if (!w || !Array.isArray(w.p) || w.p.length < 4) continue;
      if (!/code/i.test(w.n || '')) continue;
      const pts = [];
      for (let k = 0; k + 1 < w.p.length; k += 2) {
        pts.push([w.p[k] * qd, w.p[k + 1] * qd]);
      }
      if (pts.length >= 2) polylines.push(pts);
    }
  }
  if (!polylines.length) {
    // Deterministic analytical Kali Code centerline fallback matching city-config.js
    const z0 = CITY_CONFIG.slab[1];
    const z1 = CITY_CONFIG.slab[3];
    const pts = [];
    for (let z = z0; z <= z1; z += 160) {
      pts.push([320 + 95 * Math.sin(z * 0.0012), z]);
    }
    polylines.push(pts);
  }
  return polylines;
}

export function createMobileCorridorFilter(opts = {}) {
  const capM = Number(opts.radiusM) > 0 ? Number(opts.radiusM) : 1400;
  const scale = capM / 1400;
  const qd = Number(opts.qd) > 0 ? Number(opts.qd) : CITY_CONFIG.projection.quantizeM;

  const tugu = toXZ(CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  const malioboro = getPresetXZ('malioboro', CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  const kraton = getPresetXZ('kraton', CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  const kaliCode = getPresetXZ('kali-code', CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);
  const ugm = getPresetXZ('ugm', CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat);

  // Core Tugu-to-Kali-Code-to-UGM showcase envelope (1,400 m reach along the Tugu/Kali Code/UGM axis,
  // focused strictly on the showcase corridors so ~82%+ of outer suburban buildings are culled cleanly)
  const axisMidX = (tugu[0] + ugm[0]) * 0.5;
  const axisMidZ = (tugu[1] + ugm[1]) * 0.5;
  const axisReach = capM;

  const tuguPocketR = 540 * scale;
  const ugmPocketR = 520 * scale;
  const ugmSpineR = 340 * scale;
  const malioboroSpineR = 350 * scale;
  const kratonSpineR = 270 * scale;
  const codeRiparianR = 315 * scale;
  const codeRiparianR2 = codeRiparianR * codeRiparianR;
  const codePolys = buildKaliCodePolylines(opts.recW, qd);

  // Precompute Z-binned segment index (256 m bins) for O(1) Kali Code proximity test across 125k buildings
  const BIN_M = 256;
  const segBins = new Map();
  for (let p = 0; p < codePolys.length; p++) {
    const pts = codePolys[p];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const seg = [a[0], a[1], b[0], b[1]];
      const b0 = Math.floor((Math.min(a[1], b[1]) - codeRiparianR) / BIN_M);
      const b1 = Math.floor((Math.max(a[1], b[1]) + codeRiparianR) / BIN_M);
      for (let bk = b0; bk <= b1; bk++) {
        let arr = segBins.get(bk);
        if (!arr) {
          arr = [];
          segBins.set(bk, arr);
        }
        arr.push(seg);
      }
    }
  }

  function isNearKaliCode(x, z, extraPadM = 0) {
    const r2 = extraPadM > 0 ? (codeRiparianR + extraPadM) ** 2 : codeRiparianR2;
    const bk = Math.floor(z / BIN_M);
    for (let db = -1; db <= 1; db++) {
      const arr = segBins.get(bk + db);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (distToSegmentSq(x, z, s[0], s[1], s[2], s[3]) <= r2) return true;
      }
    }
    return false;
  }

  return function isInMobileShowcaseCorridor(x, z, extraPadM = 0) {
    const pad = extraPadM > 0 ? extraPadM : 0;

    // 1. Tugu Pal Putih & Stasiun Tugu / Kali Code core pocket + Tugu->UGM 1,400 m showcase axis
    const dxAxis = x - axisMidX;
    const dzAxis = z - axisMidZ;
    if (dxAxis * dxAxis + dzAxis * dzAxis <= (axisReach + pad) ** 2) {
      const dxT = x - tugu[0];
      const dzT = z - tugu[1];
      if (dxT * dxT + dzT * dzT <= (tuguPocketR + pad) ** 2) return true;

      const dxU = x - ugm[0];
      const dzU = z - ugm[1];
      if (dxU * dxU + dzU * dzU <= (ugmPocketR + pad) ** 2) return true;

      if (distToSegmentSq(x, z, tugu[0], tugu[1], ugm[0], ugm[1]) <= (ugmSpineR + pad) ** 2) return true;
      if (distToSegmentSq(x, z, tugu[0], tugu[1], kaliCode[0], kaliCode[1]) <= (380 * scale + pad) ** 2) return true;
    }

    // 2. Sumbu Filosofis Tugu -> Malioboro -> Titik Nol / Kraton showcase spine
    if (distToSegmentSq(x, z, tugu[0], tugu[1], malioboro[0], malioboro[1]) <= (malioboroSpineR + pad) ** 2) return true;
    if (distToSegmentSq(x, z, malioboro[0], malioboro[1], kraton[0], kraton[1]) <= (kratonSpineR + pad) ** 2) return true;

    // 3. Full Kali Code SDSS riparian flood-lens corridor (100% FID & uLensLUT parity)
    return isNearKaliCode(x, z, pad);
  };
}
