/**
 * KartaScope Lazy-Loaded District & Landmark Registry.
 *
 * Architectural Rule (AGENTS.md):
 *   All Yogyakarta districts and hero landmarks MUST register here and load
 *   via dynamic `import()` so initial boot stays fast and code-split.
 */

export const DISTRICT_MANIFEST = Object.freeze([
  // Phase 2+ examples (enable & provide dynamic loader when implemented):
  // { id: 'tugu-pal-putih', stage: 0, enabled: false, loader: () => import('./tugu-pal-putih.js') },
  // { id: 'malioboro', stage: 1, enabled: false, loader: () => import('./malioboro.js') },
  // { id: 'kraton-titik-nol', stage: 1, enabled: false, loader: () => import('./kraton-titik-nol.js') },
  // { id: 'kali-code', stage: 1, enabled: false, loader: () => import('./kali-code.js') },
  // { id: 'ugm-bulaksumur', stage: 1, enabled: false, loader: () => import('./ugm-bulaksumur.js') },
]);

const _loadedDistricts = new Set();

export async function loadDistrict(id, ctx) {
  const entry = DISTRICT_MANIFEST.find(d => d.id === id);
  if (!entry || !entry.enabled || typeof entry.loader !== 'function') return null;
  if (_loadedDistricts.has(id)) return null;
  const mod = await entry.loader();
  _loadedDistricts.add(id);
  if (typeof mod?.init === 'function') return await mod.init(ctx);
  if (typeof mod?.default === 'function') return await mod.default(ctx);
  return mod;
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

export function getDistrictLandmarkCurations() {
  return {};
}
