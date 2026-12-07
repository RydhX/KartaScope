import { clamp, smoothstep, lerp, safeSetTarget } from './event-director.js';

/**
 * JakSim Acoustic Propagation, Cached Spatial Occlusion & Multi-Environment Space Engine.
 *
 * Implements physically grounded urban acoustic propagation within real-time Web Audio budgets:
 *   1. Per-Emitter Distance Attenuation Models:
 *      - `point_spherical`: horns, voices, crossings, individual cars/motos
 *      - `line_corridor`: slower cylindrical rolloff for train consists & dense highway streams
 *      - `elevated_aviation`: atmospheric spherical + wide sky coverage for jets/helicopters
 *      - `micro_intimate`: steep local rolloff for fountains, HVAC, shopfronts, footsteps
 *   2. ISO-9613 Inspired Air Absorption:
 *      - Distance + atmospheric humidity (rain/wetK) frequency-dependent low-pass attenuation.
 *   3. Cached Spatial Acoustic Occlusion (`createOcclusionSolver`):
 *      - 5-tap Fresnel-clearance diffraction march across `WF.H` building heightfield +
 *        elevated viaduct/flyover shielding + underpass/tunnel enclosure damping.
 *      - Spatial-cell LRU cache (`8 m` quantized keys, invalidated when listener moves > 10 m)
 *        avoiding redundant raymarches while preserving smooth diffraction transitions.
 *   4. Multi-Environment Early Reflections & 3-IR Convolution Reverb Bank (`createAcousticSpace`):
 *      - Distinct space profiles blended continuously by active GIS zone weights:
 *        openPark, wideArterial, shophouseAlley, urbanCanyon, stationHall,
 *        underpassTunnel, courtyard.
 *      - Modulated by surface material acoustics (wet asphalt brightness, grass absorption,
 *        kampung metal roofs, concrete canyon reflections).
 */

/** Per-emitter distance attenuation model. */
export function computeAttenuation(dist3D, model = 'point_spherical', refDist = 55, maxDist = 420) {
  const d = Math.max(0, dist3D);
  if (d >= maxDist) return 0;
  const edgeFade = 1 - smoothstep(maxDist * 0.74, maxDist, d);
  let atten;
  if (model === 'line_corridor') {
    // Cylindrical spreading (~3 dB per doubling) for long trains & dense corridors
    atten = 1 / Math.sqrt(1 + Math.pow(d / Math.max(12, refDist), 1.85));
  } else if (model === 'elevated_aviation') {
    atten = 1 / (1 + Math.pow(d / Math.max(60, refDist), 1.25));
  } else if (model === 'micro_intimate') {
    // Steep near-field rolloff so micro props never bleed across blocks
    atten = 1 / (1 + Math.pow(d / Math.max(8, refDist), 2.15));
  } else {
    // Standard point spherical spreading
    atten = 1 / (1 + Math.pow(d / Math.max(10, refDist), 1.48));
  }
  return clamp(atten * edgeFade, 0, 1);
}

/** Frequency-dependent atmospheric air absorption cutoff (Hz). */
export function computeAirAbsorptionHz(dist3D, humidityK = 0.45, baseMaxHz = 18500) {
  // Higher humidity / rain softens ultra-high shimmer over distance; dry crisp air keeps slightly more presence
  const kDist = 0.0022 + clamp(humidityK, 0, 1) * 0.0018;
  const fc = baseMaxHz * Math.exp(-Math.max(0, dist3D) * kDist);
  return clamp(fc, 520, baseMaxHz);
}

/**
 * Cached 5-tap Fresnel urban diffraction occlusion solver combining building heightfield (`WF.H`),
 * elevated viaduct/flyover shielding, and GIS underpass enclosure.
 */
export function createOcclusionSolver(ctx, gis = null) {
  const cache = new Map();
  let lastListenerCellX = 1e9;
  let lastListenerCellZ = 1e9;
  let lastListenerEarBin = -1;
  let cacheHits = 0;
  let cacheMisses = 0;

  // Pre-collect elevated deck bounding spans from ctx.FLY_DECKS / ctx.RAILPL for fast viaduct shielding
  const viaductBoxes = [];
  if (ctx.RAILPL) {
    for (let i = 0; i < ctx.RAILPL.length; i++) {
      const rl = ctx.RAILPL[i];
      if (!rl || !(rl.isMrt || rl.isLrt || (rl.y || 0) >= 4.5) || !rl.pl?.p?.length) continue;
      const p = rl.pl.p;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < p.length; k++) {
        if (p[k][0] < x0) x0 = p[k][0]; if (p[k][0] > x1) x1 = p[k][0];
        if (p[k][1] < z0) z0 = p[k][1]; if (p[k][1] > z1) z1 = p[k][1];
      }
      viaductBoxes.push({ x0: x0 - 12, x1: x1 + 12, z0: z0 - 12, z1: z1 + 12, deckY: rl.y || 9.5 });
    }
  }

  function invalidateIfListenerMoved(camFrame) {
    const lx = Math.floor(camFrame.camX / 10);
    const lz = Math.floor(camFrame.camZ / 10);
    const le = Math.floor(Math.log2(Math.max(10, camFrame.earY)) * 3);
    if (lx !== lastListenerCellX || lz !== lastListenerCellZ || le !== lastListenerEarBin || camFrame.teleported) {
      cache.clear();
      lastListenerCellX = lx;
      lastListenerCellZ = lz;
      lastListenerEarBin = le;
    }
  }

  function sampleOcclusion(wx, wy, wz, camFrame, profile = 'standard') {
    if (wy > 95 || profile === 'elevated_open') return 0;
    invalidateIfListenerMoved(camFrame);

    const sx = Math.floor(wx / 8);
    const sy = Math.floor(wy / 6);
    const sz = Math.floor(wz / 8);
    const key = `${sx},${sy},${sz},${profile}`;
    const cached = cache.get(key);
    if (cached !== undefined) {
      cacheHits++;
      return cached;
    }
    cacheMisses++;

    const WF = ctx.WF;
    let occ = 0;
    const earY = camFrame.earY;
    const srcH = Math.max(wy, 1.8);
    const horizDist = Math.hypot(camFrame.camX - wx, camFrame.camZ - wz);

    // 1) 5-tap Fresnel-clearance diffraction march across building heightfield
    if (WF && WF.H && WF.gw && WF.gh && horizDist > 12) {
      const { SX0, SZ0, SW, SD } = ctx;
      const gw = WF.gw, gh = WF.gh, H = WF.H;
      const taps = [0.16, 0.34, 0.50, 0.66, 0.84];
      for (let k = 0; k < taps.length; k++) {
        const f = taps[k];
        const px = wx + (camFrame.camX - wx) * f;
        const pz = wz + (camFrame.camZ - wz) * f;
        const ix = clamp(Math.floor(((px - SX0) / SW) * gw), 0, gw - 1);
        const iz = clamp(Math.floor(((pz - SZ0) / SD) * gh), 0, gh - 1);
        const bh = H[iz * gw + ix];
        // Line-of-sight altitude between source and virtual ear (clamped down for realistic urban shadow)
        const losY = lerp(srcH, Math.min(earY, 160), f);
        // First Fresnel zone clearance allowance (~4m in urban midband)
        const margin = bh - (losY - 3.5);
        if (margin > 0) {
          const pen = clamp(margin / 36, 0, 1) * (f > 0.25 && f < 0.75 ? 1.0 : 0.78);
          if (pen > occ) occ = pen;
        }
      }
    }

    // 2) Underpass / tunnel structural shielding from GIS
    if (gis && wy < 4.5) {
      const underK = gis.sampleUnderpassAt(wx, wz);
      if (underK > 0.35) {
        const shield = (underK - 0.35) * 0.85 * (profile === 'tunnel_enclosed' ? 1.2 : 0.75);
        occ = Math.max(occ, clamp(shield, 0, 0.82));
      }
    }

    // 3) Elevated viaduct shielding when a ground source sits directly below a raised rail deck
    if (wy < 3.5 && viaductBoxes.length && earY > 14) {
      for (let i = 0; i < viaductBoxes.length; i++) {
        const b = viaductBoxes[i];
        if (wx >= b.x0 && wx <= b.x1 && wz >= b.z0 && wz <= b.z1) {
          occ = Math.max(occ, 0.32);
          break;
        }
      }
    }

    // Scale gently by zoom depth (high satellite overview looks straight down with less lateral blockage)
    const zoomScale = smoothstep(0.24, 0.68, camFrame.zNorm);
    const profileMul =
      profile === 'open_green' ? 0.55 :
      profile === 'dense_lowrise' ? 1.12 :
      profile === 'highrise_canyon' ? 1.18 :
      profile === 'canopy_semi_enclosed' ? 0.78 :
      profile === 'tunnel_enclosed' ? 1.25 : 1.0;

    const finalOcc = clamp(occ * zoomScale * profileMul, 0, 0.92);
    if (cache.size > 512) cache.clear();
    cache.set(key, finalOcc);
    return finalOcc;
  }

  return {
    sampleOcclusion,
    clearCache: () => cache.clear(),
    getStats: () => ({ size: cache.size, hits: cacheHits, misses: cacheMisses }),
  };
}

/** Deterministic PRNG for clean, artifact-free stereo impulse responses. */
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Synthesize specialized stereo impulse response buffer for an urban acoustic environment. */
function synthesizeIR(ac, { duration, decayExp, density, lpDecay, earlyTaps, seed, preDelay = 0.012 }) {
  const sr = ac.sampleRate;
  const len = Math.max(1024, Math.floor(sr * duration));
  const buf = ac.createBuffer(2, len, sr);
  const rand = mulberry32(seed);
  const preN = Math.floor(preDelay * sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = preN; i < len; i++) {
      const t = (i - preN) / Math.max(1, len - preN);
      const env = Math.pow(1 - t, decayExp) * Math.min(1, (i - preN) / (sr * 0.025));
      const white = (rand() * 2 - 1) * (rand() < density ? 1 : 0.35);
      // Frequency-dependent air & surface damping over time
      const alpha = clamp(0.42 - t * lpDecay, 0.05, 0.45);
      lp += (white - lp) * alpha;
      data[i] = lp * env * 0.52;
    }
    // Inject discrete architectural early reflections
    for (let k = 0; k < earlyTaps.length; k++) {
      const [ms, ampL, ampR] = earlyTaps[k];
      const idx = Math.floor((ms * 0.001) * sr);
      if (idx > 0 && idx < len - 3) {
        const a = ch === 0 ? ampL : ampR;
        data[idx] += a * 0.65;
        data[idx + 1] += a * 0.35;
      }
    }
  }
  return buf;
}

/**
 * Multi-Environment Early Reflections & 3-IR Convolution Reverb Space Engine.
 * Smoothly morphs between Open Park, Wide Arterial, Dense Shophouse/Alley, Urban Canyon,
 * Station Hall, Underpass/Tunnel, and Enclosed Courtyard via GIS zone weights & surface acoustics.
 */
export function createAcousticSpace(ac, destination) {
  const inputBus = ac.createGain();
  inputBus.gain.value = 1.0;

  // --- A) Parametric 4-Tap Stereo Early Reflection Network ---
  const erFilter = ac.createBiquadFilter();
  erFilter.type = 'lowpass';
  erFilter.frequency.value = 3800;

  const erHiPass = ac.createBiquadFilter();
  erHiPass.type = 'highpass';
  erHiPass.frequency.value = 160;

  const erD1 = ac.createDelay(0.12);
  const erD2 = ac.createDelay(0.12);
  const erD3 = ac.createDelay(0.12);
  const erD4 = ac.createDelay(0.12);
  erD1.delayTime.value = 0.011;
  erD2.delayTime.value = 0.019;
  erD3.delayTime.value = 0.029;
  erD4.delayTime.value = 0.043;

  const erG1 = ac.createGain(); erG1.gain.value = 0.32;
  const erG2 = ac.createGain(); erG2.gain.value = 0.25;
  const erG3 = ac.createGain(); erG3.gain.value = 0.19;
  const erG4 = ac.createGain(); erG4.gain.value = 0.13;

  const erP1 = ac.createStereoPanner(); erP1.pan.value = -0.68;
  const erP2 = ac.createStereoPanner(); erP2.pan.value = 0.64;
  const erP3 = ac.createStereoPanner(); erP3.pan.value = -0.42;
  const erP4 = ac.createStereoPanner(); erP4.pan.value = 0.45;

  const erOut = ac.createGain();
  erOut.gain.value = 0.24;

  inputBus.connect(erHiPass).connect(erFilter);
  const taps = [
    [erD1, erG1, erP1],
    [erD2, erG2, erP2],
    [erD3, erG3, erP3],
    [erD4, erG4, erP4],
  ];
  for (let i = 0; i < taps.length; i++) {
    erFilter.connect(taps[i][0]).connect(taps[i][1]).connect(taps[i][2]).connect(erOut);
  }
  erOut.connect(destination);

  // --- B) 3-IR Convolution Reverb Bank (Open Air / Urban Canyon / Station-Underpass Enclosed) ---
  const openConv = ac.createConvolver();
  openConv.buffer = synthesizeIR(ac, {
    duration: 0.68, decayExp: 3.1, density: 0.65, lpDecay: 0.22, preDelay: 0.016, seed: 101,
    earlyTaps: [[19, 0.24, 0.16], [33, 0.14, 0.20], [52, 0.09, 0.11]],
  });

  const canyonConv = ac.createConvolver();
  canyonConv.buffer = synthesizeIR(ac, {
    duration: 1.65, decayExp: 2.35, density: 0.85, lpDecay: 0.30, preDelay: 0.014, seed: 202,
    earlyTaps: [[16, 0.42, 0.22], [29, 0.24, 0.40], [46, 0.30, 0.18], [67, 0.16, 0.25], [91, 0.12, 0.10]],
  });

  const enclosedConv = ac.createConvolver();
  enclosedConv.buffer = synthesizeIR(ac, {
    duration: 2.05, decayExp: 1.95, density: 0.96, lpDecay: 0.28, preDelay: 0.008, seed: 303,
    earlyTaps: [[8, 0.52, 0.45], [14, 0.38, 0.48], [22, 0.34, 0.28], [34, 0.26, 0.32], [49, 0.20, 0.22]],
  });

  const openGain = ac.createGain(); openGain.gain.value = 0.08;
  const canyonGain = ac.createGain(); canyonGain.gain.value = 0.14;
  const enclosedGain = ac.createGain(); enclosedGain.gain.value = 0.04;

  const wetMasterLPF = ac.createBiquadFilter();
  wetMasterLPF.type = 'lowpass';
  wetMasterLPF.frequency.value = 4600;

  const wetMasterGain = ac.createGain();
  wetMasterGain.gain.value = 0.28;

  inputBus.connect(openConv).connect(openGain).connect(wetMasterLPF);
  inputBus.connect(canyonConv).connect(canyonGain).connect(wetMasterLPF);
  inputBus.connect(enclosedConv).connect(enclosedGain).connect(wetMasterLPF);
  wetMasterLPF.connect(wetMasterGain).connect(destination);

  // Underpass / tunnel resonant low-mid accent filter (only wakes inside underpasses/stations)
  const tunnelRes = ac.createBiquadFilter();
  tunnelRes.type = 'peaking';
  tunnelRes.frequency.value = 265;
  tunnelRes.Q.value = 1.8;
  tunnelRes.gain.value = 0.0;
  wetMasterLPF.disconnect();
  wetMasterLPF.connect(tunnelRes).connect(wetMasterGain);

  let lastTelemetry = {
    dominantSpace: 'wide_arterial',
    openSend: 0.08,
    canyonSend: 0.14,
    enclosedSend: 0.04,
    erGain: 0.24,
    wetLPF: 4600,
    wetGain: 0.28,
  };

  function updateSpace(reverbMix, surfaceMix, wetK, earY, isNight, now) {
    if (!reverbMix) return;
    const openK = clamp((reverbMix.openPark || 0) * 1.05 + (reverbMix.wideArterial || 0) * 0.42, 0, 1);
    const canyonK = clamp((reverbMix.urbanCanyon || 0) * 1.15 + (reverbMix.wideArterial || 0) * 0.35 + (reverbMix.shophouseAlley || 0) * 0.42, 0, 1);
    const enclosedK = clamp((reverbMix.stationHall || 0) * 1.15 + (reverbMix.underpassTunnel || 0) * 1.35 + (reverbMix.courtyard || 0) * 0.65, 0, 1);

    // Altitude attenuation: high satellite overview gets broader subtle air tail, less tight slapback
    const altLow = 1 - smoothstep(140, 1200, earY || 60);

    // Surface material brightness: wet asphalt & concrete reflect crisp highs; grass/foliage absorbs highs
    const surfBright = surfaceMix
      ? clamp(
          (surfaceMix.wetAsphalt || 0) * 1.25 +
          (surfaceMix.concrete || 0) * 0.85 +
          (surfaceMix.metalRoof || 0) * 1.10 +
          (surfaceMix.paving || 0) * 0.78 -
          (surfaceMix.grass || 0) * 0.65,
          0.15,
          1.25
        )
      : 0.65;

    // Modulate ER tap spacing: tight rapid flutter in shophouse alleys/courtyards/underpasses, wide slaps in arterials/canyons
    const tightK = clamp((reverbMix.shophouseAlley || 0) + (reverbMix.underpassTunnel || 0) * 1.2 + (reverbMix.courtyard || 0) * 0.9, 0, 1);
    const t1 = lerp(0.017, 0.007, tightK);
    const t2 = lerp(0.029, 0.013, tightK);
    const t3 = lerp(0.044, 0.021, tightK);
    const t4 = lerp(0.062, 0.032, tightK);
    safeSetTarget(erD1.delayTime, t1, now, 0.35);
    safeSetTarget(erD2.delayTime, t2, now, 0.35);
    safeSetTarget(erD3.delayTime, t3, now, 0.35);
    safeSetTarget(erD4.delayTime, t4, now, 0.35);

    const erHz = clamp(lerp(2400, 6200, surfBright) * (1 - (reverbMix.underpassTunnel || 0) * 0.32), 1400, 6800);
    const erLevel = clamp((0.10 + (canyonK * 0.22 + enclosedK * 0.28 + tightK * 0.14) * altLow) * (0.82 + surfBright * 0.28), 0.05, 0.44);
    safeSetTarget(erFilter.frequency, erHz, now, 0.30);
    safeSetTarget(erOut.gain, erLevel, now, 0.28);

    // 3-IR convolution blend
    const openSend = clamp(0.06 + openK * 0.24, 0.04, 0.34);
    const canyonSend = clamp(0.05 + canyonK * 0.36 * (0.65 + 0.35 * altLow), 0.03, 0.44);
    const enclosedSend = clamp(0.02 + enclosedK * 0.48 * altLow, 0.01, 0.56);
    safeSetTarget(openGain.gain, openSend, now, 0.35);
    safeSetTarget(canyonGain.gain, canyonSend, now, 0.35);
    safeSetTarget(enclosedGain.gain, enclosedSend, now, 0.35);

    const wetLPF = clamp(lerp(2600, 6400, surfBright) * (1 - wetK * 0.14) * (isNight ? 0.92 : 1.0), 1800, 6800);
    const wetGain = clamp(0.20 + canyonK * 0.12 + enclosedK * 0.18 + (isNight ? 0.06 : 0), 0.16, 0.52);
    const tunnelBoostDb = clamp((reverbMix.underpassTunnel || 0) * 5.5 + (reverbMix.stationHall || 0) * 2.2, 0, 6.5);
    safeSetTarget(wetMasterLPF.frequency, wetLPF, now, 0.30);
    safeSetTarget(wetMasterGain.gain, wetGain, now, 0.30);
    safeSetTarget(tunnelRes.gain, tunnelBoostDb, now, 0.30);

    // Identify dominant space label for ?audiodebug
    let dom = 'wide_arterial';
    let best = -1;
    for (const k in reverbMix) {
      if (reverbMix[k] > best) { best = reverbMix[k]; dom = k; }
    }
    lastTelemetry = {
      dominantSpace: dom,
      openSend: +openSend.toFixed(2),
      canyonSend: +canyonSend.toFixed(2),
      enclosedSend: +enclosedSend.toFixed(2),
      erGain: +erLevel.toFixed(2),
      wetLPF: Math.round(wetLPF),
      wetGain: +wetGain.toFixed(2),
      surfBright: +surfBright.toFixed(2),
    };
  }

  function dispose() {
    try { inputBus.disconnect(); erOut.disconnect(); wetMasterGain.disconnect(); } catch (_) {}
  }

  return {
    inputBus,
    updateSpace,
    getTelemetry: () => lastTelemetry,
    dispose,
  };
}
