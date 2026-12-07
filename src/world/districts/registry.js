/**
 * KartaScope Lazy-Loaded District & Landmark Registry.
 *
 * Architectural Rule (AGENTS.md):
 *   All Yogyakarta districts and hero landmarks MUST register here and load
 *   via dynamic `import()` so initial boot stays fast and code-split.
 */

export const DISTRICT_MANIFEST = Object.freeze([
  Object.freeze({
    id: 'tugu-pal-putih',
    stage: 0,
    enabled: true,
    loader: () => import('../landmarks/tugu-pal-putih.js'),
    buildingExclusions: Object.freeze([
      Object.freeze({ x: 7.98, z: 0.85, r: 12 }),
    ]),
  }),
  // Future Yogyakarta districts (enable & provide dynamic loader when implemented):
  // { id: 'malioboro', stage: 1, enabled: false, loader: () => import('./malioboro.js') },
  // { id: 'kraton-titik-nol', stage: 1, enabled: false, loader: () => import('./kraton-titik-nol.js') },
  // { id: 'kali-code', stage: 1, enabled: false, loader: () => import('./kali-code.js') },
  // { id: 'ugm-bulaksumur', stage: 1, enabled: false, loader: () => import('./ugm-bulaksumur.js') },
]);

const _loadedDistricts = new Map();

export async function loadDistrict(id, ctx) {
  const entry = DISTRICT_MANIFEST.find(d => d.id === id);
  if (!entry || !entry.enabled || typeof entry.loader !== 'function') return null;
  if (_loadedDistricts.has(id)) return _loadedDistricts.get(id).handle ?? null;
  const mod = await entry.loader();
  let handle = mod;
  if (typeof mod?.init === 'function') handle = await mod.init(ctx);
  else if (typeof mod?.default === 'function') handle = await mod.default(ctx);
  _loadedDistricts.set(id, { mod, handle });
  return handle;
}

export function disposeDistrict(id) {
  const rec = _loadedDistricts.get(id);
  if (!rec) return false;
  _loadedDistricts.delete(id);
  if (typeof rec.handle?.dispose === 'function') rec.handle.dispose();
  else if (typeof rec.mod?.dispose === 'function') rec.mod.dispose();
  return true;
}

export function disposeAllDistricts() {
  for (const id of Array.from(_loadedDistricts.keys())) {
    disposeDistrict(id);
  }
}

export async function loadStage0Districts(ctx) {
  const results = [];
  for (const d of DISTRICT_MANIFEST) {
    if (d.enabled && d.stage === 0) {
      results.push(await loadDistrict(d.id, ctx));
    }
  }
  return results;
}

export async function loadStage1Districts(ctx) {
  const results = [];
  for (const d of DISTRICT_MANIFEST) {
    if (d.enabled && d.stage === 1) {
      results.push(await loadDistrict(d.id, ctx));
    }
  }
  return results;
}

export function getDistrictBuildingExclusions() {
  const out = [];
  for (const d of DISTRICT_MANIFEST) {
    if (!d.enabled || !Array.isArray(d.buildingExclusions)) continue;
    for (const ex of d.buildingExclusions) {
      out.push({ id: d.id, x: ex.x, z: ex.z, r: ex.r });
    }
  }
  return out;
}

export function getDistrictLandmarkCurations() {
  return {};
}
