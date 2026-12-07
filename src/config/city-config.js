/**
 * KartaScope Single Source of Truth — Yogyakarta City Configuration & Projection.
 *
 * All coordinate projections, bounding slabs, camera presets, regional labels,
 * and synthetic terrain fallbacks derive from this module.
 * Zero Math.random() calls allowed.
 */

const ORIGIN_LAT = -7.7829;
const ORIGIN_LON = 110.3670;
const ORIGIN_ASL = 113.0;
const KZ = 110574;
const KX = 111319.490793 * Math.cos((ORIGIN_LAT * Math.PI) / 180);
const QUANTIZE_M = 0.5;

const BBOX = Object.freeze({
  south: -7.8200,
  north: -7.7600,
  west: 110.3450,
  east: 110.3950,
});

const SLAB = Object.freeze([
  Math.round((BBOX.west - ORIGIN_LON) * KX),
  Math.round(-(BBOX.north - ORIGIN_LAT) * KZ),
  Math.round((BBOX.east - ORIGIN_LON) * KX),
  Math.round(-(BBOX.south - ORIGIN_LAT) * KZ),
]);

export const CITY_CONFIG = Object.freeze({
  id: 'yogyakarta',
  name: 'KartaScope',
  cityName: 'Yogyakarta',
  subtitle: 'Yogyakarta ⁕ 3D Urban Digital Twin',
  origin: Object.freeze({
    name: 'Tugu Pal Putih, Yogyakarta',
    lat: ORIGIN_LAT,
    lon: ORIGIN_LON,
    baseElevationM: ORIGIN_ASL,
  }),
  projection: Object.freeze({
    LAT0: ORIGIN_LAT,
    LON0: ORIGIN_LON,
    KX,
    KZ,
    quantizeM: QUANTIZE_M,
  }),
  bbox: BBOX,
  slab: SLAB,
  data: Object.freeze({
    mode: 'live',
    osmUrl: '/data/yogya.json.gz',
    demUrl: '/data/yogya-dem.json',
    compiledManifestUrl: '/compiled/manifest.json',
    parcelsMetaUrl: '/compiled/parcels-meta.json',
  }),
  terrain: Object.freeze({
    minASL: 80.0,
    maxASL: 152.0,
    originASL: ORIGIN_ASL,
    defaultSyntheticScale: 0.16,
    flatBoxes: Object.freeze([]),
  }),
  cameraPresets: Object.freeze([
    Object.freeze({ id: 'tugu', short: 'Tugu', label: 'Tugu Pal Putih', lon: 110.3670, lat: -7.7829, zoom: 1.5, yaw: Math.PI / 4, proj: 0 }),
    Object.freeze({ id: 'malioboro', short: 'Malioboro', label: 'Malioboro', lon: 110.3658, lat: -7.7926, zoom: 1.8, yaw: Math.PI / 4, proj: 0 }),
    Object.freeze({ id: 'kraton', short: 'Kraton', label: 'Titik Nol / Kraton', lon: 110.3649, lat: -7.8053, zoom: 1.5, yaw: Math.PI / 4, proj: 0 }),
    Object.freeze({ id: 'kali-code', short: 'Kali Code', label: 'Kali Code Valley', lon: 110.3698, lat: -7.7865, zoom: 1.8, yaw: Math.PI / 4, proj: 0 }),
    Object.freeze({ id: 'ugm', short: 'UGM', label: 'UGM / Bulaksumur', lon: 110.3775, lat: -7.7714, zoom: 1.4, yaw: Math.PI / 4, proj: 0 }),
  ]),
  macroAreas: Object.freeze([
    ['tugu', 'Tugu Pal Putih', 110.3670, -7.7829, 5],
    ['malioboro', 'Malioboro', 110.3658, -7.7926, 5],
    ['kraton', 'Kraton · Titik Nol', 110.3649, -7.8053, 5],
    ['kalicode', 'Kali Code', 110.3698, -7.7865, 4],
    ['ugm', 'UGM · Bulaksumur', 110.3775, -7.7714, 4],
    ['kotabaru', 'Kotabaru', 110.3755, -7.7860, 3],
    ['stasiun-tugu', 'Stasiun Tugu', 110.3635, -7.7892, 4],
  ]),
  areaLabels: Object.freeze([
    ['Tugu Pal Putih', 'Sumbu Filosofis Utara', 110.3670, -7.7829, 28, 'tugu', 3],
    ['Stasiun Tugu', 'Pasar Kembang · Gowongan', 110.3635, -7.7892, 22, 'stasiun-tugu', 2],
    ['Malioboro', 'Koridor Sosrowijayan · Beringharjo', 110.3658, -7.7926, 24, 'malioboro', 3],
    ['Titik Nol KM', 'Benteng Vredeburg · Gedung Agung', 110.3655, -7.8012, 22, 'kraton', 2],
    ['Alun-Alun Utara · Kraton', 'Kraton Ngayogyakarta', 110.3649, -7.8053, 24, 'kraton', 3],
    ['Kali Code Valley', 'Bantaran Gondolayu · Terban', 110.3698, -7.7865, 18, 'kalicode', 2],
    ['Kotabaru', 'Kawasan Cagar Budaya Indis', 110.3755, -7.7860, 22, 'kotabaru', 2],
    ['UGM · Bulaksumur', 'Balairung · Lembah UGM', 110.3775, -7.7714, 28, 'ugm', 3],
  ]),
  acousticZones: Object.freeze([
    { id: 'zone_tugu_pal_putih', name: 'Tugu Pal Putih', lon: 110.3670, lat: -7.7829, r: 240, cat: 'public_plaza', subCat: 'urban_arterial', density: 0.90, evidence: 'phase1-config', confidence: 0.95 },
    { id: 'zone_stasiun_tugu', name: 'Stasiun Tugu Yogyakarta', lon: 110.3635, lat: -7.7892, r: 260, cat: 'station_platform', subCat: 'commercial_street', density: 0.96, evidence: 'phase1-config', confidence: 0.95 },
    { id: 'zone_malioboro', name: 'Koridor Malioboro', lon: 110.3658, lat: -7.7926, r: 320, cat: 'commercial_street', subCat: 'nightlife_district', density: 0.98, evidence: 'phase1-config', confidence: 0.95 },
    { id: 'zone_beringharjo', name: 'Pasar Beringharjo', lon: 110.3656, lat: -7.7988, r: 220, cat: 'traditional_market', subCat: 'commercial_street', density: 1.00, evidence: 'phase1-config', confidence: 0.95 },
    { id: 'zone_kraton_titik_nol', name: 'Titik Nol & Kraton', lon: 110.3649, lat: -7.8053, r: 340, cat: 'public_plaza', subCat: 'urban_park', density: 0.86, evidence: 'phase1-config', confidence: 0.95 },
    { id: 'zone_kali_code', name: 'Lembah Kali Code', lon: 110.3698, lat: -7.7865, r: 220, cat: 'residential_neighbourhood', subCat: 'urban_park', density: 0.82, evidence: 'phase1-config', confidence: 0.92 },
    { id: 'zone_ugm_bulaksumur', name: 'UGM Bulaksumur', lon: 110.3775, lat: -7.7714, r: 360, cat: 'urban_park', subCat: 'public_plaza', density: 0.84, evidence: 'phase1-config', confidence: 0.94 },
  ]),
});

export function toXZ(lon, lat) {
  return [(lon - ORIGIN_LON) * KX, -(lat - ORIGIN_LAT) * KZ];
}

export function toLL(x, z) {
  return [x / KX + ORIGIN_LON, -z / KZ + ORIGIN_LAT];
}

export function isSyntheticDataMode() {
  if (typeof location !== 'undefined') {
    if (/[?&](?:data=live|compiled=1)\b/.test(location.search)) return false;
    if (/[?&]data=synthetic\b/.test(location.search)) return true;
  }
  return CITY_CONFIG.data.mode === 'synthetic';
}

/**
 * Deterministic analytical Yogyakarta DEM fallback (ASL meters).
 * Models the gentle Merapi-to-South-Coast apron slope through Tugu Pal Putih (~113m ASL)
 * with subtle central Kali Code and western Kali Winongo valley depressions.
 */
export function sampleSyntheticYogyaASL(x, z, slab = SLAB) {
  const zMin = slab?.[1] ?? SLAB[1];
  const zMax = slab?.[3] ?? SLAB[3];
  const zClamped = Math.max(zMin, Math.min(zMax, z));

  const base = ORIGIN_ASL - (zClamped / 1000) * 8.2 + (0.00035 * zClamped * zClamped) / 1000;
  const xCode = 320 + 95 * Math.sin(zClamped * 0.0012);
  const codeValley = -6.5 * Math.exp(-(((x - xCode) / 180) ** 2));
  const xWin = -1250 + 80 * Math.cos(zClamped * 0.0010);
  const winongoValley = -3.0 * Math.exp(-(((x - xWin) / 210) ** 2));

  return Math.max(78.0, Math.min(155.0, base + codeValley + winongoValley));
}
