/**
 * JakSim Regional Sound Asset Library, Zone-Based Residency & Anti-Repetition Dual-Deck Engine.
 *
 * Guarantees:
 *   1. Honest Provenance & Rich 11-Field Metadata (`SAMPLE_METADATA`):
 *      - Every asset explicitly declares category, sourceType, recordingLocation, authenticity,
 *        environment, distance, channels, duration, loopSuitability, license, attribution, variants.
 *      - Non-Indonesian physical proxies are NEVER mislabeled as Jakarta recordings.
 *   2. Zone- & Stratum-Driven Lazy Loading + Decoded Memory Residency:
 *      - Stops unconditional preload-all of ~55 MB decoded PCM at boot.
 *      - `ensureForContext()` loads only clips relevant to active GIS zones, strata, weather,
 *        and nearby transport; shared buffers are reused across all voices/decks; LRU eviction
 *        reclaims unused non-playing buffers if decoded PCM exceeds budget.
 *   3. Zero Audible Loop Seams & Zero Rhythmic Repetition:
 *      - Dual-deck equal-power cos/sin crossfades over Fisher-Yates shuffled (buffer, zone) slices.
 *   4. AudioContext-Clock Scheduling & Zero Idle CPU:
 *      - Driven strictly by `bank.tick(ac.currentTime)` (no drifting setTimeout loops); silent
 *        decks sleep after 0.75 s and wake cleanly on demand.
 */

import {
  MIN_EXP,
  clamp,
  safeSetTarget,
  safeSetValue,
  scheduleAHR,
  createShuffleBag,
} from './event-director.js';

export const SAMPLE_METADATA = {
  // === RAIL & STATIONS ===
  train_krl_roll_a: {
    category: 'rail_rolling', sourceType: 'field_recording',
    recordingLocation: 'Rudolstadt, Germany', authenticity: 'global-physical-proxy',
    environment: 'ground_ballast_track', distance: 'trackside_15m', channels: 2, duration: 18.05,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_12092_14178',
    variants: ['train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c', 'train_rail_indo'], tier: 'rail',
  },
  train_krl_roll_b: {
    category: 'rail_rolling', sourceType: 'field_recording',
    recordingLocation: 'Basel SBB, Switzerland', authenticity: 'global-physical-proxy',
    environment: 'ground_steel_track', distance: 'trackside_15m', channels: 2, duration: 20.04,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_1782_46960',
    variants: ['train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c', 'train_rail_indo'], tier: 'rail',
  },
  train_krl_roll_c: {
    category: 'rail_rolling', sourceType: 'field_recording',
    recordingLocation: 'Moscow Grazhdanskaya, Russia', authenticity: 'global-physical-proxy',
    environment: 'commuter_rail_corridor', distance: 'trackside_12m', channels: 2, duration: 22.05,
    loopSuitability: 'sliced_xfade', license: 'CC BY-NC-SA / Radio Aporee', attribution: 'aporee_44779_50891',
    variants: ['train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c', 'train_rail_indo'], tier: 'rail',
  },
  train_rail_indo: {
    category: 'rail_rolling', sourceType: 'field_recording',
    recordingLocation: 'Steel rail bridge (Radio Aporee)', authenticity: 'global-physical-proxy',
    environment: 'steel_bridge_track', distance: 'trackside_20m', channels: 2, duration: 9.04,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_31411_36098',
    variants: ['train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c', 'train_rail_indo'], tier: 'rail',
  },
  train_elev_pass: {
    category: 'rail_elevated', sourceType: 'field_recording',
    recordingLocation: 'Elbe Bridge, Germany', authenticity: 'global-physical-proxy',
    environment: 'elevated_bridge_viaduct', distance: 'exterior_25m', channels: 2, duration: 6.64,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_13607_15874',
    variants: ['train_elev_pass', 'train_mrt_roll'], tier: 'rail',
  },
  train_mrt_roll: {
    category: 'rail_metro', sourceType: 'field_recording',
    recordingLocation: 'Vancouver, Canada (SkyTrain viaduct)', authenticity: 'global-physical-proxy',
    environment: 'concrete_elevated_viaduct', distance: 'exterior_18m', channels: 2, duration: 6.84,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_53303_60901',
    variants: ['train_mrt_roll', 'train_elev_pass'], tier: 'rail',
  },
  train_diesel_kai: {
    category: 'rail_diesel', sourceType: 'field_recording',
    recordingLocation: 'Jyvaskyla, Finland (Dr16 diesel loco)', authenticity: 'global-physical-proxy',
    environment: 'station_diesel_track', distance: 'exterior_15m', channels: 2, duration: 9.25,
    loopSuitability: 'sliced_xfade', license: 'CC BY 4.0', attribution: 'Wikimedia Commons ArcticRail Dr16',
    variants: ['train_diesel_kai'], tier: 'rail',
  },
  train_station_amb: {
    category: 'rail_station', sourceType: 'field_recording',
    recordingLocation: 'Zhongli Station, Taiwan', authenticity: 'asian-regional-proxy',
    environment: 'commuter_station_platform', distance: 'ambient_platform', channels: 2, duration: 22.05,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_19606_22770',
    variants: ['train_station_amb'], tier: 'rail',
  },
  station_pa_indo: {
    category: 'rail_pa', sourceType: 'field_recording',
    recordingLocation: 'Indonesia (KAI Argo Muria Station PA)', authenticity: 'indonesia-verified',
    environment: 'indonesian_station_concourse', distance: 'platform_pa', channels: 2, duration: 16.00,
    loopSuitability: 'one_shot', license: 'CC BY-SA 4.0', attribution: 'Germartin1 / Wikimedia Commons',
    variants: ['station_pa_indo'], tier: 'rail',
  },
  rail_joint_0: {
    category: 'rail_joint', sourceType: 'sliced_transient',
    recordingLocation: 'Trackside rail recordings (Radio Aporee)', authenticity: 'global-physical-proxy',
    environment: 'steel_rail_joint', distance: 'close_trackside', channels: 2, duration: 0.55,
    loopSuitability: 'one_shot', license: 'CC / Radio Aporee', attribution: 'Radio Aporee trackside slices',
    variants: ['rail_joint_0', 'rail_joint_1', 'rail_joint_2'], tier: 'rail',
  },
  rail_joint_1: {
    category: 'rail_joint', sourceType: 'sliced_transient',
    recordingLocation: 'Trackside rail recordings (Radio Aporee)', authenticity: 'global-physical-proxy',
    environment: 'steel_rail_joint', distance: 'close_trackside', channels: 2, duration: 0.55,
    loopSuitability: 'one_shot', license: 'CC / Radio Aporee', attribution: 'Radio Aporee trackside slices',
    variants: ['rail_joint_0', 'rail_joint_1', 'rail_joint_2'], tier: 'rail',
  },
  rail_joint_2: {
    category: 'rail_joint', sourceType: 'sliced_transient',
    recordingLocation: 'Trackside rail recordings (Radio Aporee)', authenticity: 'global-physical-proxy',
    environment: 'steel_rail_joint', distance: 'close_trackside', channels: 2, duration: 0.55,
    loopSuitability: 'one_shot', license: 'CC / Radio Aporee', attribution: 'Radio Aporee trackside slices',
    variants: ['rail_joint_0', 'rail_joint_1', 'rail_joint_2'], tier: 'rail',
  },

  // === WEATHER ===
  rain_light: {
    category: 'weather_rain', sourceType: 'field_recording',
    recordingLocation: 'Bourne Woods, United Kingdom', authenticity: 'global-physical-proxy',
    environment: 'light_steady_rain', distance: 'ambient_near', channels: 2, duration: 24.03,
    loopSuitability: 'seamless_bed', license: 'CC BY-SA 4.0', attribution: 'Wikimedia Commons Bourne woods rain',
    variants: ['rain_light', 'rain_storm'], tier: 'weather',
  },
  rain_storm: {
    category: 'weather_rain', sourceType: 'field_recording',
    recordingLocation: 'Seminyak, Bali, Indonesia', authenticity: 'indonesia-verified',
    environment: 'tropical_monsoon_downpour', distance: 'ambient_exterior', channels: 2, duration: 26.04,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_68718_79710',
    variants: ['rain_storm', 'rain_light'], tier: 'weather',
  },
  thunder_0: {
    category: 'weather_thunder', sourceType: 'field_recording',
    recordingLocation: 'Outdoor thunderstorm (Wikimedia)', authenticity: 'global-physical-proxy',
    environment: 'storm_sky', distance: 'near_crack', channels: 2, duration: 7.03,
    loopSuitability: 'one_shot', license: 'CC BY 4.0', attribution: 'Richard Humphries / Wikimedia Commons',
    variants: ['thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], tier: 'weather',
  },
  thunder_1: {
    category: 'weather_thunder', sourceType: 'field_recording',
    recordingLocation: 'Groningen, Netherlands', authenticity: 'global-physical-proxy',
    environment: 'storm_sky', distance: 'mid_roll', channels: 2, duration: 7.55,
    loopSuitability: 'one_shot', license: 'CC BY-SA 4.0', attribution: 'Wikimedia Commons Groningen 01',
    variants: ['thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], tier: 'weather',
  },
  thunder_2: {
    category: 'weather_thunder', sourceType: 'field_recording',
    recordingLocation: 'Groningen, Netherlands', authenticity: 'global-physical-proxy',
    environment: 'storm_sky', distance: 'mid_roll', channels: 2, duration: 8.05,
    loopSuitability: 'one_shot', license: 'CC BY-SA 4.0', attribution: 'Wikimedia Commons Groningen 02',
    variants: ['thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], tier: 'weather',
  },
  thunder_3: {
    category: 'weather_thunder', sourceType: 'field_recording',
    recordingLocation: 'Groningen, Netherlands', authenticity: 'global-physical-proxy',
    environment: 'storm_sky', distance: 'distant_rumble', channels: 2, duration: 8.05,
    loopSuitability: 'one_shot', license: 'CC BY-SA 4.0', attribution: 'Wikimedia Commons Groningen 05',
    variants: ['thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], tier: 'weather',
  },
  thunder_4: {
    category: 'weather_thunder', sourceType: 'field_recording',
    recordingLocation: 'Outdoor thunderstorm (Wikimedia)', authenticity: 'global-physical-proxy',
    environment: 'storm_sky', distance: 'booming_rumble', channels: 2, duration: 9.04,
    loopSuitability: 'one_shot', license: 'CC BY-SA 4.0', attribution: 'Wikimedia Commons Booming Thunder',
    variants: ['thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], tier: 'weather',
  },

  // === AVIATION ===
  jet_flyby_a: {
    category: 'aviation_jet', sourceType: 'field_recording',
    recordingLocation: 'Outdoor flight path (Wikimedia)', authenticity: 'global-physical-proxy',
    environment: 'open_sky', distance: 'overhead_300m', channels: 2, duration: 16.04,
    loopSuitability: 'sliced_xfade', license: 'CC BY 4.0', attribution: 'InspectorJ / Wikimedia Commons',
    variants: ['jet_flyby_a', 'jet_flyby_b'], tier: 'aviation',
  },
  jet_flyby_b: {
    category: 'aviation_jet', sourceType: 'field_recording',
    recordingLocation: 'Berlin TXL, Germany', authenticity: 'global-physical-proxy',
    environment: 'urban_approach_sky', distance: 'overhead_260m', channels: 2, duration: 18.05,
    loopSuitability: 'sliced_xfade', license: 'CC BY-SA 3.0', attribution: 'Wikimedia Commons Berlin TXL',
    variants: ['jet_flyby_a', 'jet_flyby_b'], tier: 'aviation',
  },
  heli_heavy: {
    category: 'aviation_heli', sourceType: 'field_recording',
    recordingLocation: 'Greenwich, London, UK', authenticity: 'global-physical-proxy',
    environment: 'urban_sky', distance: 'overhead_180m', channels: 2, duration: 22.05,
    loopSuitability: 'sliced_xfade', license: 'CC0', attribution: 'Wikimedia Commons Chinook Greenwich',
    variants: ['heli_heavy', 'heli_light'], tier: 'aviation',
  },
  heli_light: {
    category: 'aviation_heli', sourceType: 'field_recording',
    recordingLocation: 'Outdoor flypast (Radio Aporee)', authenticity: 'global-physical-proxy',
    environment: 'urban_sky', distance: 'overhead_140m', channels: 2, duration: 20.04,
    loopSuitability: 'sliced_xfade', license: 'CC / Radio Aporee', attribution: 'aporee_36195_51892',
    variants: ['heli_light', 'heli_heavy'], tier: 'aviation',
  },

  // === REGIONAL JAKARTA & INDONESIAN SOUNDSCAPES ===
  reg_park_birds: {
    category: 'region_park', sourceType: 'field_recording',
    recordingLocation: "Da'an Forest Park, Taipei, Taiwan", authenticity: 'asian-regional-proxy',
    environment: 'subtropical_urban_park', distance: 'ambient_canopy', channels: 2, duration: 24.03,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_45088_51223',
    variants: ['reg_park_birds'], tier: 'core',
  },
  reg_market: {
    category: 'region_market', sourceType: 'field_recording',
    recordingLocation: 'Jl. Malioboro, Yogyakarta, Indonesia', authenticity: 'indonesia-verified',
    environment: 'indonesian_market_street', distance: 'street_crowd', channels: 2, duration: 26.04,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'Eric Desjeux / aporee_71968_84053',
    variants: ['reg_market', 'reg_street_indo'], tier: 'zone',
  },
  reg_street_indo: {
    category: 'region_market', sourceType: 'field_recording',
    recordingLocation: 'Jl. Raya Gelam, Sidoarjo, East Java, Indonesia', authenticity: 'indonesia-verified',
    environment: 'indonesian_roadside_rail_vendors', distance: 'street_side', channels: 2, duration: 22.00,
    loopSuitability: 'seamless_bed', license: 'CC BY 3.0', attribution: 'Xavier Vochelle / aporee_53865_61583',
    variants: ['reg_street_indo', 'reg_market'], tier: 'zone',
  },
  reg_night_cafe: {
    category: 'region_nightlife', sourceType: 'field_recording',
    recordingLocation: 'Asian outdoor courtyard dining (Radio Aporee)', authenticity: 'asian-regional-proxy',
    environment: 'evening_dining_terrace', distance: 'courtyard_10m', channels: 2, duration: 24.03,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_43836_49893',
    variants: ['reg_night_cafe', 'reg_night_cafe_indo'], tier: 'zone',
  },
  reg_night_cafe_indo: {
    category: 'region_nightlife', sourceType: 'field_recording',
    recordingLocation: 'Tetebatu, Lombok, Indonesia', authenticity: 'indonesia-verified',
    environment: 'indonesian_evening_cafe', distance: 'terrace_8m', channels: 2, duration: 24.00,
    loopSuitability: 'seamless_bed', license: 'CC BY 3.0', attribution: 'Eric Desjeux / aporee_71806_83864',
    variants: ['reg_night_cafe_indo', 'reg_night_cafe'], tier: 'zone',
  },
  reg_city_traffic: {
    category: 'region_traffic', sourceType: 'field_recording',
    recordingLocation: 'Asian urban arterial & scooters (Radio Aporee)', authenticity: 'asian-regional-proxy',
    environment: 'arterial_roadside', distance: 'curbside_12m', channels: 2, duration: 24.03,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_22888_26583',
    variants: ['reg_city_traffic'], tier: 'core',
  },
  reg_highway: {
    category: 'region_highway', sourceType: 'field_recording',
    recordingLocation: 'Ayalon Expressway Bridge', authenticity: 'global-physical-proxy',
    environment: 'elevated_expressway', distance: 'overpass_20m', channels: 2, duration: 22.05,
    loopSuitability: 'seamless_bed', license: 'CC / Radio Aporee', attribution: 'aporee_30841_35468',
    variants: ['reg_highway'], tier: 'zone',
  },
};

const ALL_KEYS = Object.keys(SAMPLE_METADATA);

const CURVE_LEN = 64;
const FADE_IN_CURVE = new Float32Array(CURVE_LEN);
const FADE_OUT_CURVE = new Float32Array(CURVE_LEN);
for (let i = 0; i < CURVE_LEN; i++) {
  const u = i / (CURVE_LEN - 1);
  FADE_IN_CURVE[i] = Math.sin(u * Math.PI * 0.5);
  FADE_OUT_CURVE[i] = Math.cos(u * Math.PI * 0.5);
}

function applyCurve(param, curve, t0, dur) {
  if (!param) return;
  const start = Math.max(0, t0);
  const d = Math.max(0.03, dur);
  try {
    param.cancelScheduledValues(start);
    param.setValueCurveAtTime(curve, start, d);
  } catch (_) {
    try {
      param.cancelScheduledValues(start);
      param.setValueAtTime(curve[0], start);
      param.linearRampToValueAtTime(curve[curve.length - 1], start + d);
    } catch (__) {}
  }
}

function getAudioBaseUrl() {
  const base = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL)
    ? import.meta.env.BASE_URL
    : '/';
  return (base.endsWith('/') ? base : `${base}/`) + 'audio/';
}

function estimateBufferBytes(buf) {
  if (!buf) return 0;
  return buf.length * buf.numberOfChannels * 4;
}

export function createSampleBank(ac, opts = {}) {
  const buffers = new Map();       // key -> AudioBuffer
  const lastUsed = new Map();      // key -> timestamp (s) for LRU residency
  const failed = new Set();        // key -> permanently failed fetch/decode
  const inFlight = new Set();      // key -> currently fetching/decoding
  const pendingQueue = [];         // prioritized lazy-load queue
  const decks = new Set();
  const baseUrl = getAudioBaseUrl();
  const memoryBudgetBytes = Math.round((opts.memoryBudgetMB ?? 48) * 1024 * 1024);
  const maxConcurrency = opts.concurrency ?? 3;

  let disposed = false;
  let activeWorkers = 0;
  let decodedBytes = 0;
  let evictedCount = 0;

  function touchKey(key) {
    lastUsed.set(key, ac ? ac.currentTime : performance.now() * 0.001);
  }

  function isKeyActivelyUsed(key) {
    for (const dk of decks) {
      if (dk.isPlaying() && dk.usesKey(key)) return true;
    }
    return false;
  }

  function enforceMemoryBudget() {
    if (decodedBytes <= memoryBudgetBytes) return;
    const candidates = [];
    for (const [k, buf] of buffers) {
      const meta = SAMPLE_METADATA[k];
      if (meta?.tier === 'core' || isKeyActivelyUsed(k)) continue;
      candidates.push({ k, bytes: estimateBufferBytes(buf), t: lastUsed.get(k) || 0 });
    }
    candidates.sort((a, b) => a.t - b.t);
    for (let i = 0; i < candidates.length && decodedBytes > memoryBudgetBytes * 0.85; i++) {
      const c = candidates[i];
      buffers.delete(c.k);
      lastUsed.delete(c.k);
      decodedBytes = Math.max(0, decodedBytes - c.bytes);
      evictedCount++;
    }
  }

  async function loadOne(key) {
    if (disposed || buffers.has(key) || failed.has(key) || inFlight.has(key)) return;
    if (!SAMPLE_METADATA[key]) return;
    inFlight.add(key);
    try {
      const resp = await fetch(`${baseUrl}${key}.mp3`, { cache: 'force-cache' });
      if (!resp.ok) {
        failed.add(key);
        return;
      }
      const arr = await resp.arrayBuffer();
      if (disposed) return;
      const decoded = await ac.decodeAudioData(arr);
      if (disposed) return;
      buffers.set(key, decoded);
      touchKey(key);
      decodedBytes += estimateBufferBytes(decoded);
      enforceMemoryBudget();
    } catch (_) {
      failed.add(key);
    } finally {
      inFlight.delete(key);
    }
  }

  function pumpQueue() {
    while (activeWorkers < maxConcurrency && pendingQueue.length > 0 && !disposed) {
      const key = pendingQueue.shift();
      if (!key || buffers.has(key) || failed.has(key) || inFlight.has(key)) continue;
      activeWorkers++;
      loadOne(key).finally(() => {
        activeWorkers--;
        if (!disposed) pumpQueue();
      });
    }
  }

  /** Schedule one or more keys for lazy zone-resident fetch & decode (deduplicated). */
  function requestKeys(keys, highPriority = false) {
    if (disposed || !keys) return;
    const arr = Array.isArray(keys) ? keys : [keys];
    for (let i = 0; i < arr.length; i++) {
      const k = arr[i];
      if (!SAMPLE_METADATA[k] || buffers.has(k) || failed.has(k) || inFlight.has(k)) continue;
      if (pendingQueue.includes(k)) continue;
      if (highPriority) pendingQueue.unshift(k);
      else pendingQueue.push(k);
    }
    pumpQueue();
  }

  /**
   * Zone- & Stratum-Driven Asset Residency Manager.
   * Loads only the samples relevant to the listener's current geography, zoom stratum,
   * active weather, and nearby transport instead of unconditionally decoding all 30 files at boot.
   */
  function ensureForContext(ctxHints = {}) {
    if (disposed) return;
    // Always keep lightweight urban core ready
    requestKeys(['reg_city_traffic', 'reg_park_birds'], true);

    if (ctxHints.highway > 0.14 || ctxHints.tolDens > 0.12) {
      requestKeys(['reg_highway']);
    }
    if (ctxHints.market > 0.14 || ctxHints.crowd > 0.25) {
      requestKeys(['reg_market', 'reg_street_indo']);
    }
    if (ctxHints.nightlife > 0.14) {
      requestKeys(['reg_night_cafe_indo', 'reg_night_cafe']);
    }
    if (ctxHints.rain > 0.04 || ctxHints.wxMode >= 2) {
      requestKeys(['rain_light'], true);
    }
    if (ctxHints.storm > 0.06 || ctxHints.wxMode >= 3) {
      requestKeys(['rain_storm', 'thunder_0', 'thunder_1', 'thunder_2', 'thunder_3', 'thunder_4'], true);
    }
    if (ctxHints.nearRail || ctxHints.rail > 0.12 || ctxHints.station > 0.12) {
      requestKeys([
        'train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c',
        'train_rail_indo', 'train_elev_pass', 'train_mrt_roll',
        'rail_joint_0', 'rail_joint_1', 'rail_joint_2',
      ], true);
      if (ctxHints.hasKai || ctxHints.station > 0.15) {
        requestKeys(['train_diesel_kai', 'train_station_amb', 'station_pa_indo']);
      }
    }
    if (ctxHints.nearJet || ctxHints.skyK > 0.22) {
      requestKeys(['jet_flyby_a', 'jet_flyby_b']);
    }
    if (ctxHints.nearHeli || ctxHints.heliGate > 0.25) {
      requestKeys(['heli_light', 'heli_heavy']);
    }
  }

  /** Optional diagnostic full-catalog warm-up (not called automatically at boot). */
  function preloadAll() {
    requestKeys(ALL_KEYS, false);
  }

  function getBuffer(key) {
    const b = buffers.get(key) || null;
    if (b) touchKey(key);
    else if (SAMPLE_METADATA[key] && !failed.has(key)) requestKeys([key]);
    return b;
  }

  function getReadyKeys(keys) {
    const out = [];
    for (let i = 0; i < keys.length; i++) {
      if (buffers.has(keys[i])) out.push(keys[i]);
    }
    return out;
  }

  function hasAny(keys) {
    for (let i = 0; i < keys.length; i++) {
      if (buffers.has(keys[i])) return true;
    }
    return false;
  }

  /**
   * Anti-Repetition Dual-Deck Equal-Power Crossfade Looper.
   * Alternates Deck A and Deck B over Fisher-Yates shuffled (buffer, interior-zone) slices so
   * continuous field recordings never expose a loop seam or repetitive rhythm.
   */
  function createSeamlessSampleDeck(initialKeys, targetNode, deckOpts = {}) {
    const label       = deckOpts.label || (Array.isArray(initialKeys) ? initialKeys[0] : String(initialKeys));
    const xfadeSec    = clamp(deckOpts.xfadeSec ?? 2.1, 0.45, 3.5);
    const minSliceSec = clamp(deckOpts.minSliceSec ?? 5.8, xfadeSec + 1.2, 16.0);
    const maxSliceSec = clamp(deckOpts.maxSliceSec ?? 9.4, minSliceSec + 0.5, 22.0);
    const rateDrift   = clamp(deckOpts.rateDrift ?? 0.035, 0, 0.12);
    const zonesPerBuf = clamp(deckOpts.zonesPerBuf ?? 5, 2, 8);
    const maxExtRate  = clamp(deckOpts.maxRate ?? 1.45, 0.5, 2.2);

    const outG = ac.createGain();
    outG.gain.value = 0;
    outG.connect(targetNode);

    const makeDeck = () => {
      const envG = ac.createGain();
      envG.gain.value = 0;
      envG.connect(outG);
      return { envG, src: null, stopAt: 0, sliceRateMul: 1.0, activeKey: null };
    };
    const slotDecks = [makeDeck(), makeDeck()];

    let keys = Array.isArray(initialKeys) ? initialKeys.slice() : [initialKeys];
    let keySig = keys.join('|');
    let bagKeyCount = -1;
    let sliceBag = null;

    let activeIdx = -1;
    let nextHopAt = 0;
    let targetGain = 0;
    let silentSince = -1;
    let extRate = 1.0;
    let playing = false;
    let forceCrossfade = false;

    const rebuildBagIfNeeded = (readyKeys) => {
      if (sliceBag && bagKeyCount === readyKeys.length) return;
      bagKeyCount = readyKeys.length;
      const items = [];
      for (let ki = 0; ki < readyKeys.length; ki++) {
        const key = readyKeys[ki];
        const buf = buffers.get(key);
        if (!buf || buf.duration < 2.5) continue;
        const zCount = buf.duration >= 15 ? zonesPerBuf : buf.duration >= 9 ? 3 : 2;
        for (let zi = 0; zi < zCount; zi++) {
          items.push({ key, zone: zi, zCount });
        }
      }
      sliceBag = items.length ? createShuffleBag(items) : null;
    };

    const stopDeckSource = (dk) => {
      if (!dk.src) return;
      const s = dk.src;
      dk.src = null;
      dk.stopAt = 0;
      dk.activeKey = null;
      try { s.onended = null; s.stop(); } catch (_) {}
      try { s.disconnect(); } catch (_) {}
    };

    const sleepAll = (now) => {
      playing = false;
      activeIdx = -1;
      nextHopAt = 0;
      for (let i = 0; i < 2; i++) {
        stopDeckSource(slotDecks[i]);
        safeSetValue(slotDecks[i].envG.gain, 0, now);
      }
    };

    const launchSlice = (tStart, isWake) => {
      const readyKeys = getReadyKeys(keys);
      if (!readyKeys.length) return false;
      rebuildBagIfNeeded(readyKeys);
      if (!sliceBag) return false;

      const pick = sliceBag.next();
      const buf = pick ? buffers.get(pick.key) : null;
      if (!buf || buf.duration < 2.2) return false;
      touchKey(pick.key);

      const nextIdx = activeIdx === 0 ? 1 : 0;
      const oldIdx = activeIdx;
      const nextDk = slotDecks[nextIdx];
      const oldDk = oldIdx >= 0 ? slotDecks[oldIdx] : null;

      stopDeckSource(nextDk);

      const drift = rateDrift > 0 ? (1 + (Math.random() * 2 - 1) * rateDrift) : 1.0;
      nextDk.sliceRateMul = drift;
      const startRate = clamp(extRate * drift, 0.55, maxExtRate);

      const effectiveXf = Math.min(xfadeSec, buf.duration * 0.28);
      const rawSlice = minSliceSec + Math.random() * (maxSliceSec - minSliceSec);
      const maxPlayableWall = Math.max(effectiveXf + 1.0, (buf.duration - 0.35) / Math.max(1.0, maxExtRate * 0.88));
      const sliceWall = Math.min(rawSlice, maxPlayableWall);

      const usableSpan = Math.max(0.2, buf.duration - 0.35 - Math.min(buf.duration * 0.52, sliceWall * startRate));
      const zoneW = usableSpan / pick.zCount;
      const zoneStart = pick.zone * zoneW + Math.random() * zoneW * 0.72;
      const offset = clamp(0.12 + zoneStart, 0.08, Math.max(0.10, buf.duration - 1.6));

      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0.08;
      src.loopEnd = Math.max(0.5, buf.duration - 0.12);
      src.playbackRate.value = startRate;
      src.connect(nextDk.envG);

      const fadeDur = isWake ? Math.min(0.45, effectiveXf) : effectiveXf;
      applyCurve(nextDk.envG.gain, FADE_IN_CURVE, tStart, fadeDur);
      try {
        src.start(tStart, offset);
      } catch (_) {
        try { src.disconnect(); } catch (__) {}
        return false;
      }
      nextDk.src = src;
      nextDk.stopAt = 0;
      nextDk.activeKey = pick.key;

      if (oldDk && oldDk.src) {
        const oldFade = Math.min(effectiveXf, fadeDur + 0.15);
        applyCurve(oldDk.envG.gain, FADE_OUT_CURVE, tStart, oldFade);
        const stopT = tStart + oldFade + 0.06;
        oldDk.stopAt = stopT;
        const dyingSrc = oldDk.src;
        try { dyingSrc.stop(stopT); } catch (_) {}
        dyingSrc.onended = () => {
          try { dyingSrc.disconnect(); } catch (_) {}
          if (oldDk.src === dyingSrc) { oldDk.src = null; oldDk.activeKey = null; }
        };
      }

      activeIdx = nextIdx;
      playing = true;
      forceCrossfade = false;
      nextHopAt = tStart + Math.max(fadeDur + 0.9, sliceWall - effectiveXf * 0.5);
      return true;
    };

    const deckApi = {
      label,
      outG,
      usesKey(k) {
        return keys.includes(k);
      },
      getActiveKey() {
        return activeIdx >= 0 ? slotDecks[activeIdx]?.activeKey : null;
      },
      getTargetGain() {
        return targetGain;
      },
      setGain(g, now, tc = 0.08) {
        const v = Math.max(0, Number.isFinite(g) ? g : 0);
        targetGain = v;
        if (v < 0.0018) {
          if (silentSince < 0) silentSince = now;
        } else {
          silentSince = -1;
          // Demand-load keys the first moment a deck actually wants audible gain
          if (!hasAny(keys)) requestKeys(keys, true);
        }
        safeSetTarget(outG.gain, v, now, tc);
      },
      setRate(r, now, tc = 0.07) {
        extRate = clamp(Number.isFinite(r) ? r : 1.0, 0.55, maxExtRate);
        for (let i = 0; i < 2; i++) {
          const dk = slotDecks[i];
          if (dk.src) {
            safeSetTarget(dk.src.playbackRate, clamp(extRate * dk.sliceRateMul, 0.55, maxExtRate), now, tc);
          }
        }
      },
      setKeys(newKeys, now) {
        const arr = Array.isArray(newKeys) ? newKeys : [newKeys];
        const sig = arr.join('|');
        if (sig === keySig) return;
        keys = arr.slice();
        keySig = sig;
        bagKeyCount = -1;
        sliceBag = null;
        if (targetGain >= 0.0018 && !hasAny(keys)) requestKeys(keys, true);
        if (playing) {
          forceCrossfade = true;
          nextHopAt = Math.min(nextHopAt, now + 0.04);
        }
      },
      isPlaying() {
        return playing && activeIdx >= 0 && !!slotDecks[activeIdx]?.src;
      },
      isReady() {
        return hasAny(keys);
      },
      tick(now) {
        if (disposed) return;
        for (let i = 0; i < 2; i++) {
          const dk = slotDecks[i];
          if (dk.src && dk.stopAt > 0 && now > dk.stopAt + 0.25) {
            stopDeckSource(dk);
          }
        }
        if (targetGain < 0.0018) {
          if (playing && silentSince >= 0 && now - silentSince > 0.75) {
            sleepAll(now);
          }
          return;
        }
        if (!hasAny(keys)) {
          requestKeys(keys, false);
          return;
        }
        if (!playing || activeIdx < 0 || !slotDecks[activeIdx].src) {
          launchSlice(now + 0.015, true);
          return;
        }
        const readyKeys = getReadyKeys(keys);
        if (readyKeys.length > bagKeyCount) {
          rebuildBagIfNeeded(readyKeys);
        }
        if (forceCrossfade || now >= nextHopAt - 0.26) {
          const tHop = forceCrossfade ? now + 0.025 : Math.max(now + 0.02, nextHopAt);
          launchSlice(tHop, false);
        }
      },
      dispose() {
        decks.delete(deckApi);
        sleepAll(ac.currentTime);
        try { outG.disconnect(); } catch (_) {}
      },
    };

    decks.add(deckApi);
    return deckApi;
  }

  /** Play a real field-recording one-shot through an existing destination with guaranteed cleanup. */
  function playSampleOneShot(key, destination, now, shotOpts = {}) {
    const buf = buffers.get(key);
    if (!buf) {
      if (SAMPLE_METADATA[key] && !failed.has(key)) requestKeys([key], true);
      return false;
    }
    touchKey(key);
    const t0 = Math.max(now + 0.008, shotOpts.startAt ?? (now + 0.01));
    const gain = Math.max(MIN_EXP * 2, shotOpts.gain ?? 0.8);
    const rate = clamp((shotOpts.rate ?? 1.0) * (1 + (Math.random() * 2 - 1) * (shotOpts.rateJitter ?? 0.05)), 0.55, 1.55);
    const offset = clamp(shotOpts.offset ?? 0, 0, Math.max(0, buf.duration - 0.4));
    const playDur = Math.min((buf.duration - offset) / rate, shotOpts.maxDur ?? 10.0);
    if (playDur < 0.15) return false;

    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;

    const g = ac.createGain();
    g.gain.value = MIN_EXP;
    const atk = clamp(shotOpts.attack ?? 0.014, 0.004, 0.45);
    const rel = clamp(shotOpts.release ?? 0.55, 0.08, Math.max(0.12, playDur * 0.45));
    const hold = Math.max(0.05, playDur - atk - rel);
    scheduleAHR(g.gain, t0, gain, atk, hold, rel);

    const nodes = [src, g];
    let chain = src;
    if (shotOpts.hpFreq && shotOpts.hpFreq > 20) {
      const hp = ac.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = shotOpts.hpFreq;
      hp.Q.value = 0.7;
      chain.connect(hp);
      chain = hp;
      nodes.push(hp);
    }
    if (shotOpts.lpFreq && shotOpts.lpFreq < 18000) {
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = shotOpts.lpFreq;
      lp.Q.value = shotOpts.lpQ ?? 0.72;
      chain.connect(lp);
      chain = lp;
      nodes.push(lp);
    }
    chain.connect(g).connect(destination);

    src.onended = () => {
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (_) {}
      }
      if (shotOpts.onEnded) {
        try { shotOpts.onEnded(); } catch (_) {}
      }
    };
    try {
      src.start(t0, offset, playDur * rate + 0.08);
    } catch (_) {
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (__) {}
      }
      return false;
    }
    return true;
  }

  function tick(now) {
    if (disposed) return;
    for (const dk of decks) {
      dk.tick(now);
    }
  }

  function getStats() {
    let activeDecks = 0;
    const activeDeckList = [];
    for (const dk of decks) {
      if (dk.isPlaying()) {
        activeDecks++;
        activeDeckList.push({
          label: dk.label,
          key: dk.getActiveKey(),
          gain: +dk.getTargetGain().toFixed(3),
        });
      }
    }
    return {
      loaded: buffers.size,
      total: ALL_KEYS.length,
      inFlight: inFlight.size,
      queued: pendingQueue.length,
      failed: failed.size,
      failedKeys: Array.from(failed),
      decodedMB: +(decodedBytes / (1024 * 1024)).toFixed(2),
      budgetMB: +(memoryBudgetBytes / (1024 * 1024)).toFixed(1),
      evicted: evictedCount,
      decks: decks.size,
      activeDecks,
      activeDeckList,
    };
  }

  function dispose() {
    disposed = true;
    pendingQueue.length = 0;
    for (const dk of Array.from(decks)) {
      dk.dispose();
    }
    decks.clear();
    buffers.clear();
    lastUsed.clear();
    decodedBytes = 0;
  }

  return {
    requestKeys,
    ensureForContext,
    preloadAll,
    getBuffer,
    getReadyKeys,
    hasAny,
    createSeamlessSampleDeck,
    playSampleOneShot,
    tick,
    getStats,
    getMetadata: (k) => SAMPLE_METADATA[k] || null,
    dispose,
  };
}
