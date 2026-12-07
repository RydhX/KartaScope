/**
 * JakSim Living Spatial Soundscape v5 — True 3D Quad-Surround Ambience, Monotonic Zoom Strata,
 * & Context-Aware Jakarta Bed Layers.
 *
 * Key upgrades over v4:
 *   1. Strictly monotonic zoom curves via `groundPresence` / `corridorK` / `microK` (zero mid-zoom dip!).
 *   2. Prime-duration fallback buffers with equal-power cosine/sine crossfade (zero audible loop seams!).
 *   3. New Jakarta dynamic city beds:
 *      - Green-Wave Traffic Launch Swell (`launchK`) when traffic lights release queued vehicles.
 *      - Scooter Swarm Layer (`scooterSwarmK`) when dense motorbikes weave/lane-split in macet.
 *      - Flowing River/Canal Current (`riverK` for Ciliwung / BKB / Kali Grogol) distinct from calm ponds.
 *   4. Fisher-Yates anti-repetition shuffle bags + Event Director rate limiting on all micro-events
 *      (4 Jakarta bird species, CFD bike bells + freehub ratchets, night PKL bakso clink + wok spatula).
 *   5. Smooth hero-event background ducking (`heroDuck`, 2.5..4.0 dB) so focal trains/horns/flybys stay clean.
 */

import noiseWorkletUrl from './noise.worklet.js?url&no-inline';
import {
  clamp,
  lerp,
  safeSetTarget,
  safeSetValue,
  safeExpRamp,
  scheduleAHR,
  applyEqualPowerLoopCrossfade,
  createShuffleBag,
} from './event-director.js';

/**
 * Fallback 4-channel & 2-channel decorrelated buffers when AudioWorklet is unavailable.
 * Uses coprime durations + equal-power cosine/sine crossfade so loops have zero seam and zero phase-lock!
 */
function createFallbackNoiseBuffers(ac) {
  const sr = ac.sampleRate;
  const mkBuf = (seed0, chCount, brownMix, durSec) => {
    const len = Math.floor(sr * durSec);
    const buf = ac.createBuffer(chCount, len, sr);
    let s = seed0 >>> 0;
    const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
    const fadeLen = Math.floor(sr * 0.45);
    for (let ch = 0; ch < chCount; ch++) {
      const a = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
      for (let i = 0; i < len; i++) {
        const w = rnd() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
        br = (br + 0.022 * w) * 0.985;
        a[i] = pink * (1 - brownMix) + br * 3.1 * brownMix;
      }
      applyEqualPowerLoopCrossfade(a, fadeLen);
    }
    return buf;
  };

  const dropLen = Math.floor(sr * 6.1);
  const drops = ac.createBuffer(2, dropLen, sr);
  let sd = 0x2f6e2b1;
  const rnd = () => { sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; return (sd >>> 0) / 4294967296; };
  for (let ch = 0; ch < 2; ch++) {
    const d = drops.getChannelData(ch);
    for (let i = 0; i < dropLen; i++) {
      if (rnd() < 0.0028) {
        const amp = 0.25 + rnd() * 0.65;
        const f = 1100 + rnd() * 3400;
        const decay = Math.floor(sr * (0.003 + rnd() * 0.005));
        for (let k = 0; k < decay && i + k < dropLen; k++) {
          d[i + k] += Math.sin(6.28318 * f * k / sr) * Math.exp(-k / (decay * 0.28)) * amp * 0.45;
        }
      }
    }
    applyEqualPowerLoopCrossfade(d, Math.floor(sr * 0.35));
  }

  return {
    wind4: mkBuf(0x12345679, 4, 0.35, 7.3),
    traf4: mkBuf(0x51a7c3f1, 4, 0.30, 6.7),
    air2:  mkBuf(0x2f6e2b1d, 2, 0.24, 5.9),
    drops,
  };
}

export async function createAmbienceLayers(ac, buses, director, sampleBank) {
  const { reverbSend, earlySend, catGains } = buses;
  const trafficBus = catGains.traffic;
  const weatherBus = catGains.weather;
  const ecologyBus = catGains.ecology;

  let windSplit4 = null;
  let trafSplit4 = null;
  let windNoise = null;
  let trafNoise = null;
  let airNoise = null;
  let dropOut = null;
  let heliSplit = null;
  let vvvfSplit = null;
  let vehSplit = null;
  let workletNode = null;
  const fallbacks = [];

  if (ac.audioWorklet) {
    try {
      await ac.audioWorklet.addModule(noiseWorkletUrl);
      workletNode = new AudioWorkletNode(ac, 'jaksim-noise-dsp', {
        numberOfInputs: 0,
        numberOfOutputs: 7,
        outputChannelCount: [4, 4, 2, 2, 2, 2, 4],
      });
      windSplit4 = ac.createChannelSplitter(4);
      trafSplit4 = ac.createChannelSplitter(4);
      windNoise  = ac.createGain();
      trafNoise  = ac.createGain();
      airNoise   = ac.createGain();
      dropOut    = ac.createGain();
      heliSplit  = ac.createChannelSplitter(2);
      vvvfSplit  = ac.createChannelSplitter(2);
      vehSplit   = ac.createChannelSplitter(4);

      workletNode.connect(windSplit4, 0);
      workletNode.connect(trafSplit4, 1);
      workletNode.connect(airNoise,   2);
      workletNode.connect(dropOut,    3);
      workletNode.connect(heliSplit,  4);
      workletNode.connect(vvvfSplit,  5);
      workletNode.connect(vehSplit,   6);

      const wM = ac.createChannelMerger(2);
      windSplit4.connect(wM, 0, 0); windSplit4.connect(wM, 1, 1); wM.connect(windNoise);
      const tM = ac.createChannelMerger(2);
      trafSplit4.connect(tM, 0, 0); trafSplit4.connect(tM, 1, 1); tM.connect(trafNoise);
    } catch (_) {
      workletNode = null;
    }
  }

  if (!workletNode) {
    const fb = createFallbackNoiseBuffers(ac);
    const loop = (buf) => {
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start();
      fallbacks.push(src);
      return src;
    };
    const wSrc = loop(fb.wind4);
    const tSrc = loop(fb.traf4);
    const aSrc = loop(fb.air2);
    const dSrc = loop(fb.drops);
    windSplit4 = ac.createChannelSplitter(4); wSrc.connect(windSplit4);
    trafSplit4 = ac.createChannelSplitter(4); tSrc.connect(trafSplit4);
    windNoise = ac.createGain(); const wM = ac.createChannelMerger(2);
    windSplit4.connect(wM, 0, 0); windSplit4.connect(wM, 1, 1); wM.connect(windNoise);
    trafNoise = ac.createGain(); const tM = ac.createChannelMerger(2);
    trafSplit4.connect(tM, 0, 0); trafSplit4.connect(tM, 1, 1); tM.connect(trafNoise);
    airNoise = ac.createGain(); aSrc.connect(airNoise);
    dropOut  = ac.createGain(); dSrc.connect(dropOut);
  }

  // Short noise burst buffer for wok sizzle / bicycle freehub ticks
  const sizzleBuf = (() => {
    const sr = ac.sampleRate;
    const len = Math.floor(sr * 0.65);
    const buf = ac.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let sd = 0x71b39e5d;
    for (let i = 0; i < len; i++) {
      sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5;
      d[i] = ((sd >>> 0) / 4294967296) * 2 - 1;
    }
    return buf;
  })();

  const mkFilter = (type, freq, Q = 0.7, gainDb = 0) => {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    if (gainDb !== 0 && f.gain) f.gain.value = gainDb;
    return f;
  };
  const mkGain = (v = 0) => {
    const g = ac.createGain();
    g.gain.value = v;
    return g;
  };

  // ==================== TRUE 3D SURROUND HRTF PANNERS (FL, FR, RL, RR + OVERHEAD SKY) ====================
  let useHrtf = true;
  const surroundPanners = [];
  const mkSurroundPanner = (x, y, z) => {
    const p = ac.createPanner();
    p.panningModel = useHrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'linear';
    p.refDistance = 1;
    p.maxDistance = 10000;
    p.rolloffFactor = 0;
    p.channelCount = 1;
    p.channelCountMode = 'explicit';
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else if (p.setPosition) p.setPosition(x, y, z);
    surroundPanners.push(p);
    return p;
  };

  const QUAD_COORDS = [
    [-7.6, -1.0, -7.6], // Front-Left
    [ 7.6, -1.0, -7.6], // Front-Right
    [-7.6, -1.4,  6.8], // Rear-Left
    [ 7.6, -1.4,  6.8], // Rear-Right
  ];
  const skyPanner = mkSurroundPanner(0.0, 9.6, -2.4);

  // ==================== LAYER A: HIGH-ALTITUDE JAKARTA BASIN HUM (Macro -> Skyline Panorama) ====================
  const basinHP = mkFilter('highpass', 38, 0.7);
  const basinLP = mkFilter('lowpass', 210, 0.65);
  const basinGain = mkGain(0);
  trafNoise.connect(basinHP).connect(basinLP).connect(basinGain).connect(trafficBus);

  // ==================== LAYER B1: 4-QUADRANT 3D SURROUND ASPHALT TRAFFIC ROLL (FL/FR/RL/RR) ====================
  const trafQuads = QUAD_COORDS.map(([qx, qy, qz], qi) => {
    const hp = mkFilter('highpass', 105, 0.65);
    const bodyPeak = mkFilter('peaking', 520, 0.9, 3.2);
    const lp = mkFilter('lowpass', 1450, 0.70);
    const g = mkGain(0);
    const pan = mkSurroundPanner(qx, qy, qz);
    const revS = mkGain(0.14);
    trafSplit4.connect(hp, qi);
    hp.connect(bodyPeak).connect(lp).connect(g).connect(pan);
    pan.connect(trafficBus);
    pan.connect(revS).connect(reverbSend);
    if (earlySend) pan.connect(earlySend);
    return { hp, bodyPeak, lp, g, pan, revS };
  });

  // ==================== LAYER B2a: ORGANIC MACET LOW-END IDLING THRUM ====================
  const idleHP = mkFilter('highpass', 48, 0.7);
  const idleBP = mkFilter('bandpass', 102, 1.35);
  const idleLP = mkFilter('lowpass', 185, 0.9);
  const idleGain = mkGain(0);
  const idlePan = mkSurroundPanner(0, -1.6, -6.5);
  const idleRev = mkGain(0.24);
  trafSplit4.connect(idleHP, 0);
  idleHP.connect(idleBP).connect(idleLP).connect(idleGain).connect(idlePan);
  idlePan.connect(trafficBus);
  idlePan.connect(idleRev).connect(reverbSend);

  // ==================== LAYER B2b: GREEN-WAVE TRAFFIC LAUNCH SWELL (STOP -> GO SURGE) ====================
  const launchBP = mkFilter('bandpass', 540, 1.05);
  const launchLP = mkFilter('lowpass', 2400, 0.75);
  const launchGain = mkGain(0);
  const launchPan = mkSurroundPanner(0, -1.2, -6.8);
  trafSplit4.connect(launchBP, 1);
  launchBP.connect(launchLP).connect(launchGain).connect(launchPan);
  launchPan.connect(trafficBus);
  if (earlySend) launchPan.connect(earlySend);

  // ==================== LAYER B2c: JAKARTA SCOOTER SWARM LAYER (LANE-SPLITTING MOTOS IN MACET) ====================
  const scooterBP = mkFilter('bandpass', 880, 1.85);
  const scooterPeak = mkFilter('peaking', 1320, 2.2, 4.0);
  const scooterGain = mkGain(0);
  const scooterPan = mkSurroundPanner(0, -1.1, -6.0);
  trafSplit4.connect(scooterBP, 3);
  scooterBP.connect(scooterPeak).connect(scooterGain).connect(scooterPan);
  scooterPan.connect(trafficBus);
  if (earlySend) scooterPan.connect(earlySend);

  // ==================== LAYER B3: TOL DALAM KOTA HIGH-SPEED HIGHWAY WHOOSH (3D HRTF) ====================
  const tolBP = mkFilter('bandpass', 640, 0.72);
  const tolLP = mkFilter('lowpass', 2600, 0.65);
  const tolGain = mkGain(0);
  const tolPan = mkSurroundPanner(0, -0.8, -8.5);
  trafSplit4.connect(tolBP, 2);
  tolBP.connect(tolLP).connect(tolGain).connect(tolPan).connect(trafficBus);

  // Wet Asphalt Tire Spray Sizzle
  const wetBP = mkFilter('bandpass', 2750, 0.85);
  const wetGain = mkGain(0);
  const wetPan = mkSurroundPanner(0, -1.2, -7.2);
  trafSplit4.connect(wetBP, 3);
  wetBP.connect(wetGain).connect(wetPan).connect(trafficBus);

  // ==================== LAYER B4: CBD SKYSCRAPER ROOFTOP HVAC / CHILLER HUM ====================
  const hvacO1 = ac.createOscillator();
  const hvacO2 = ac.createOscillator();
  const hvacLP = mkFilter('lowpass', 185, 1.1);
  const hvacGain = mkGain(0);
  hvacO1.type = 'sine';     hvacO1.frequency.value = 99.5;
  hvacO2.type = 'triangle'; hvacO2.frequency.value = 149.2;
  hvacO1.connect(hvacLP);
  hvacO2.connect(hvacLP);
  hvacLP.connect(hvacGain).connect(ecologyBus);
  hvacO1.start();
  hvacO2.start();

  // ==================== LAYER C: 3D OVERHEAD WIND + CANYON VENTURI + 4-QUAD LEAVES + ZOOM APERTURE ====================
  const windHP = mkFilter('highpass', 110, 0.6);
  const windBP = mkFilter('bandpass', 410, 1.15);
  const windGain = mkGain(0);
  const windPan = mkSurroundPanner(0, 8.8, -3.5);
  windSplit4.connect(windHP, 0);
  windHP.connect(windBP).connect(windGain).connect(windPan).connect(weatherBus);

  const canyonBP = mkFilter('bandpass', 620, 4.2);
  const canyonGain = mkGain(0);
  const canyonRev = mkGain(0.32);
  windSplit4.connect(canyonBP, 1);
  canyonBP.connect(canyonGain);
  canyonGain.connect(weatherBus);
  canyonGain.connect(canyonRev).connect(reverbSend);

  const leafQuads = QUAD_COORDS.map(([qx, qy, qz], qi) => {
    const hp = mkFilter('highpass', 1480, 0.7);
    const lp = mkFilter('lowpass', 5200, 0.8);
    const g = mkGain(0);
    const pan = mkSurroundPanner(qx, qy + 1.8, qz);
    windSplit4.connect(hp, qi);
    hp.connect(lp).connect(g).connect(pan).connect(ecologyBus);
    return g;
  });

  const zoomDiveBP = mkFilter('bandpass', 680, 1.35);
  const zoomDiveGain = mkGain(0);
  const zoomAscBP = mkFilter('bandpass', 360, 1.25);
  const zoomAscGain = mkGain(0);
  windSplit4.connect(zoomDiveBP, 2);
  zoomDiveBP.connect(zoomDiveGain).connect(skyPanner);
  windSplit4.connect(zoomAscBP, 3);
  zoomAscBP.connect(zoomAscGain).connect(skyPanner);
  skyPanner.connect(weatherBus);

  // ==================== LAYER D: 4-QUADRANT 3D SURROUND RAIN SHEETS + BADAI SQUALL + BAROMETRIC RUMBLE + DROPS ====================
  const rainQuads = QUAD_COORDS.map(([qx, qy, qz], qi) => {
    const hp = mkFilter('highpass', 240, 0.6);
    const lp = mkFilter('lowpass', 3200, 0.65);
    const g = mkGain(0);
    const pan = mkSurroundPanner(qx, qy + 3.2, qz);
    const rev = mkGain(0.24);
    windSplit4.connect(hp, qi);
    hp.connect(lp).connect(g).connect(pan);
    pan.connect(weatherBus);
    pan.connect(rev).connect(reverbSend);
    return { hp, lp, g };
  });

  // Layer D2: Badai-only whipping monsoon squall gusts (sweeps with wind azimuth across skyscrapers & trees!)
  const squallHP = mkFilter('highpass', 260, 0.7);
  const squallBP = mkFilter('bandpass', 780, 1.15);
  const squallGain = mkGain(0);
  const squallRev = mkGain(0.36);
  windSplit4.connect(squallHP, 3);
  squallHP.connect(squallBP).connect(squallGain);
  squallGain.connect(windPan);
  squallGain.connect(squallRev).connect(reverbSend);

  // Layer D3: Badai-only deep storm-anvil barometric undertone (40..105 Hz ominous pressure bed between bolts)
  const stormSubHP = mkFilter('highpass', 34, 0.7);
  const stormSubLP = mkFilter('lowpass', 102, 0.85);
  const stormSubGain = mkGain(0);
  windSplit4.connect(stormSubHP, 0);
  stormSubHP.connect(stormSubLP).connect(stormSubGain).connect(weatherBus);

  const dropLP = mkFilter('lowpass', 8800, 0.7);
  const dropPan = ac.createStereoPanner();
  const dropGain = mkGain(0);
  dropOut.connect(dropLP).connect(dropPan).connect(dropGain).connect(weatherBus);

  // ==================== LAYER E: AMBIENT WATER DISABLED (RAIN-ONLY WATER POLICY) ====================
  // Jakarta's urban canals/ponds stay quiet so dry-weather soundscapes never have distracting rushing water.

  // ==================== LAYER F: LIVE IN-VIEW CROWD / HALTE / PKL / CFD MURMUR ====================
  const crowdBP = mkFilter('bandpass', 560, 1.75);
  const crowdPan = mkSurroundPanner(0, -1.2, -6.5);
  const crowdGain = mkGain(0);
  const crowdRev = mkGain(0.28);
  trafSplit4.connect(crowdBP, 1);
  crowdBP.connect(crowdGain).connect(crowdPan);
  crowdPan.connect(ecologyBus);
  crowdPan.connect(crowdRev).connect(reverbSend);

  // ==================== LAYER G: REAL REGIONAL JAKARTA FIELD RECORDINGS (NON-REPETITIVE DUAL-DECKS!) ====================
  // 1) Real Hujan (steady light rain) & Real Badai (Indonesian tropical monsoon storm deluge)
  const rainRealLP = mkFilter('lowpass', 4800, 0.65);
  const rainRealRev = mkGain(0.18);
  rainRealLP.connect(weatherBus);
  rainRealLP.connect(rainRealRev).connect(reverbSend);
  const rainLightDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['rain_light'], rainRealLP, {
        label: 'rain_light', xfadeSec: 2.4, minSliceSec: 6.5, maxSliceSec: 10.5, rateDrift: 0.025, zonesPerBuf: 5,
      })
    : null;
  const rainStormDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['rain_storm'], rainRealLP, {
        label: 'rain_storm', xfadeSec: 2.4, minSliceSec: 6.5, maxSliceSec: 10.5, rateDrift: 0.025, zonesPerBuf: 5,
      })
    : null;

  // 2) Parks & Green Spaces (Monas, GBK, Hutan Kota, Taman Suropati): subtropical park birdsong & breeze
  const regParkLP = mkFilter('lowpass', 6200, 0.70);
  const regParkRev = mkGain(0.24);
  regParkLP.connect(ecologyBus);
  regParkLP.connect(regParkRev).connect(reverbSend);
  const regParkDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['reg_park_birds'], regParkLP, {
        label: 'park_birds', xfadeSec: 2.3, minSliceSec: 6.2, maxSliceSec: 10.0, rateDrift: 0.03, zonesPerBuf: 5,
      })
    : null;

  // 3) Markets & Indonesian Street Life (Tanah Abang, Pasar Baru, Roxy, Dukuh Atas): verified Indonesian Malioboro + Sidoarjo street variants
  const regMarketLP = mkFilter('lowpass', 5200, 0.70);
  const regMarketRev = mkGain(0.26);
  regMarketLP.connect(ecologyBus);
  regMarketLP.connect(regMarketRev).connect(reverbSend);
  if (earlySend) regMarketLP.connect(earlySend);
  const regMarketDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['reg_market', 'reg_street_indo'], regMarketLP, {
        label: 'market_indo', xfadeSec: 2.4, minSliceSec: 6.5, maxSliceSec: 10.2, rateDrift: 0.025, zonesPerBuf: 5,
      })
    : null;

  // 4) Nightlife & Evening Culinary (Blok M / M Bloc, Senopati, Sabang, Cikini): verified Indonesian evening cafe + Asian outdoor courtyard
  const regNightLP = mkFilter('lowpass', 4800, 0.72);
  const regNightRev = mkGain(0.28);
  regNightLP.connect(ecologyBus);
  regNightLP.connect(regNightRev).connect(reverbSend);
  if (earlySend) regNightLP.connect(earlySend);
  const regNightDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['reg_night_cafe_indo', 'reg_night_cafe'], regNightLP, {
        label: 'nightlife_indo', xfadeSec: 2.3, minSliceSec: 6.2, maxSliceSec: 9.8, rateDrift: 0.025, zonesPerBuf: 5,
      })
    : null;

  // 5) CBD & Arterial Traffic Corridors (Sudirman, Thamrin, SCBD, Bundaran HI): dense Asian scooter + urban street flow
  const regTrafficLP = mkFilter('lowpass', 4200, 0.70);
  const regTrafficRev = mkGain(0.20);
  regTrafficLP.connect(trafficBus);
  regTrafficLP.connect(regTrafficRev).connect(reverbSend);
  if (earlySend) regTrafficLP.connect(earlySend);
  const regTrafficDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['reg_city_traffic'], regTrafficLP, {
        label: 'arterial_traffic', xfadeSec: 2.3, minSliceSec: 6.0, maxSliceSec: 9.6, rateDrift: 0.03, zonesPerBuf: 5,
      })
    : null;

  // 6) Tol Dalam Kota Expressway: continuous highway traffic steered into 3D HRTF tolPan
  const regHighwayLP = mkFilter('lowpass', 3600, 0.70);
  regHighwayLP.connect(tolPan);
  const regHighwayDeck = sampleBank
    ? sampleBank.createSeamlessSampleDeck(['reg_highway'], regHighwayLP, {
        label: 'highway_flow', xfadeSec: 2.2, minSliceSec: 5.8, maxSliceSec: 9.2, rateDrift: 0.03, zonesPerBuf: 5,
      })
    : null;

  const movePanner = (p, x, y, z, now, tc = 0.08) => {
    const mag = Math.hypot(x, y, z) || 1;
    const R = 10.0;
    const lx = (x / mag) * R, ly = (y / mag) * R, lz = (z / mag) * R;
    if (p.positionX) {
      safeSetTarget(p.positionX, lx, now, tc);
      safeSetTarget(p.positionY, ly, now, tc);
      safeSetTarget(p.positionZ, lz, now, tc);
    } else if (p.setPosition) {
      p.setPosition(lx, ly, lz);
    }
  };

  // ==================== ANTI-REPETITION SHUFFLE BAGS & STOCHASTIC MICRO-EVENTS ====================
  const birdBag = createShuffleBag(['kutilang', 'gereja', 'tekukur', 'cabai']);
  const cfdBag  = createShuffleBag(['bell_double', 'bell_single', 'bell_bright', 'freehub_coast']);
  const pklBag  = createShuffleBag(['bakso_tok', 'bakso_fast', 'nasgor_wok']);

  let nextBirdAt  = 0;
  let nextBellAt  = 0;
  let nextBaksoAt = 0;
  let birdArmed = false, bellArmed = false, baksoArmed = false;

  function rearmTimers(now) {
    birdArmed = bellArmed = baksoArmed = false;
    nextBirdAt  = now + 2.0 + Math.random() * 2.4;
    nextBellAt  = now + 2.4 + Math.random() * 2.8;
    nextBaksoAt = now + 4.8 + Math.random() * 5.0;
  }

  /** 4-species Jakarta urban bird synthesizer (Kutilang, Gereja, Tekukur, Cabai Jawa). */
  function triggerBirdChirp(now, panBias, greenK, presence, isDawn) {
    if (director && !director.tryAcquire('bird', now, 2.2, 'normal')) return;
    const { item: species, pitchMul, durMul } = birdBag.nextVariant(0.06, 0.10);

    const pan = ac.createStereoPanner();
    pan.pan.value = clamp(panBias + (Math.random() * 2 - 1) * 0.44, -0.88, 0.88);
    const revG = mkGain(0.30);
    const g = mkGain(0);
    pan.connect(ecologyBus);
    pan.connect(revG).connect(reverbSend);
    g.connect(pan);

    const osc = ac.createOscillator();
    osc.type = species === 'tekukur' ? 'sine' : species === 'cabai' ? 'triangle' : 'sine';
    const baseVol = clamp(greenK * 1.35, 0.25, 1.0) * presence;
    let t = now + 0.015;

    if (species === 'tekukur') {
      // Spotted Dove (Burung Tekukur): soft warm low-mid 'ku-ku-kuu' coo
      const f0 = 690 * pitchMul;
      const seq = [[0.09, 1.0, 0.96], [0.08, 1.08, 1.0], [0.22, 1.04, 0.86]];
      for (const [d, m0, m1] of seq) {
        const dur = d * durMul;
        safeSetValue(osc.frequency, f0 * m0, t);
        safeExpRamp(osc.frequency, f0 * m1, t + dur);
        scheduleAHR(g.gain, t, 0.022 * baseVol, dur * 0.28, dur * 0.18, dur * 0.54);
        t += dur + 0.055;
      }
    } else if (species === 'gereja') {
      // Tree Sparrow (Burung Gereja): crisp rapid high-pitched staccato chirps
      const f0 = 3750 * pitchMul;
      const notes = isDawn ? 4 : 3;
      for (let n = 0; n < notes; n++) {
        const dur = (0.036 + Math.random() * 0.022) * durMul;
        const fn = f0 * (0.94 + Math.random() * 0.14);
        safeSetValue(osc.frequency, fn * 1.15, t);
        safeExpRamp(osc.frequency, fn * 0.84, t + dur);
        scheduleAHR(g.gain, t, 0.024 * baseVol, 0.006, 0.005, dur);
        t += dur + 0.038 + Math.random() * 0.030;
      }
    } else if (species === 'cabai') {
      // Scarlet-headed Flowerpecker: tiny sharp high metallic double-zip
      const f0 = 4750 * pitchMul;
      for (let n = 0; n < 2; n++) {
        const dur = 0.042 * durMul;
        safeSetValue(osc.frequency, f0 * (n === 0 ? 0.96 : 1.08), t);
        safeExpRamp(osc.frequency, f0 * (n === 0 ? 1.18 : 0.90), t + dur);
        scheduleAHR(g.gain, t, 0.016 * baseVol, 0.005, 0.004, dur);
        t += dur + 0.055;
      }
    } else {
      // Kutilang (Sooty-headed Bulbul): melodic Jakarta park morning trill
      const f0 = 2680 * pitchMul;
      const notes = isDawn ? 4 : 3;
      for (let n = 0; n < notes; n++) {
        const dur = (0.058 + Math.random() * 0.038) * durMul;
        const fn = f0 * (0.92 + (n % 2 === 0 ? 0.12 : -0.06));
        safeSetValue(osc.frequency, fn, t);
        safeExpRamp(osc.frequency, fn * (n % 2 === 0 ? 1.26 : 0.78), t + dur);
        scheduleAHR(g.gain, t, 0.026 * baseVol, dur * 0.22, 0.006, dur * 0.72);
        t += dur + 0.042 + Math.random() * 0.035;
      }
    }

    osc.connect(g);
    osc.onended = () => { try { osc.disconnect(); g.disconnect(); pan.disconnect(); revG.disconnect(); } catch (_) {} };
    osc.start(now + 0.01);
    osc.stop(t + 0.06);
  }

  /** Multi-variant Car Free Day bicycle sound (3 bell styles + coasting freehub pawl ratchet). */
  function triggerCfdBikeEvent(now, presence) {
    if (director && !director.tryAcquire('cfd_bike', now, 2.4, 'normal')) return;
    const { item: kind, pitchMul } = cfdBag.nextVariant(0.06, 0.08);
    const pan = ac.createStereoPanner();
    pan.pan.value = (Math.random() * 2 - 1) * 0.80;
    const revG = mkGain(0.26);
    pan.connect(ecologyBus);
    pan.connect(revG).connect(reverbSend);

    if (kind === 'freehub_coast') {
      // Crisp mechanical bicycle freehub pawl ticks (8..11 rapid clicks)
      const ticks = 8 + Math.floor(Math.random() * 4);
      let left = ticks;
      const cleanup = () => { if (--left <= 0) { try { pan.disconnect(); revG.disconnect(); } catch (_) {} } };
      for (let k = 0; k < ticks; k++) {
        const t0 = now + 0.015 + k * 0.026;
        const src = ac.createBufferSource();
        src.buffer = sizzleBuf;
        const bp = mkFilter('bandpass', (4200 + k * 70) * pitchMul, 4.5);
        const g = mkGain(0);
        const envT = scheduleAHR(g.gain, t0, 0.030 * presence * (1 - k / (ticks * 1.4)), 0.002, 0, 0.016);
        src.connect(bp).connect(g).connect(pan);
        src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} cleanup(); };
        src.start(t0, Math.random() * 0.3, Math.max(0.022, envT - t0 + 0.01));
      }
      return;
    }

    const base = (kind === 'bell_bright' ? 3120 : 2580) * pitchMul;
    const rings = kind === 'bell_single' ? 1 : 2;
    let remaining = rings * 2;
    const cleanup = () => { if (--remaining <= 0) { try { pan.disconnect(); revG.disconnect(); } catch (_) {} } };
    for (let ring = 0; ring < rings; ring++) {
      const t0 = now + 0.015 + ring * 0.105;
      for (const [ratio, amp] of [[1.0, 0.034], [2.41, 0.014]]) {
        const osc = ac.createOscillator();
        const g = mkGain(0);
        osc.type = 'sine';
        osc.frequency.value = base * ratio;
        scheduleAHR(g.gain, t0, amp * presence, 0.004, 0, 0.33);
        osc.connect(g).connect(pan);
        osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} cleanup(); };
        osc.start(t0);
        osc.stop(t0 + 0.36);
      }
    }
  }

  /** Multi-variant Night PKL / Jakarta street vendor sound (Bakso ceramic clink or Nasi Goreng wok clack+sizzle). */
  function triggerPklEvent(now, presence) {
    if (director && !director.tryAcquire('pkl', now, 6.5, 'normal')) return;
    const { item: kind, pitchMul } = pklBag.nextVariant(0.05, 0.08);
    const pan = ac.createStereoPanner();
    pan.pan.value = (Math.random() * 2 - 1) * 0.78;
    const revG = mkGain(0.28);
    pan.connect(ecologyBus);
    pan.connect(revG).connect(reverbSend);

    if (kind === 'nasgor_wok') {
      // Metallic spatula-on-wok clack + brief oil sizzle burst
      const t0 = now + 0.02;
      let left = 3;
      const cleanup = () => { if (--left <= 0) { try { pan.disconnect(); revG.disconnect(); } catch (_) {} } };
      for (let k = 0; k < 2; k++) {
        const tc = t0 + k * 0.11;
        const osc = ac.createOscillator();
        const g = mkGain(0);
        osc.type = 'triangle';
        osc.frequency.value = (1950 + k * 340) * pitchMul;
        scheduleAHR(g.gain, tc, 0.020 * presence, 0.003, 0, 0.09);
        osc.connect(g).connect(pan);
        osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} cleanup(); };
        osc.start(tc); osc.stop(tc + 0.12);
      }
      const sSrc = ac.createBufferSource();
      sSrc.buffer = sizzleBuf;
      const hp = mkFilter('highpass', 3600, 0.8);
      const sg = mkGain(0);
      scheduleAHR(sg.gain, t0 + 0.08, 0.022 * presence, 0.035, 0.12, 0.26);
      sSrc.connect(hp).connect(sg).connect(pan);
      sSrc.onended = () => { try { sSrc.disconnect(); hp.disconnect(); sg.disconnect(); } catch (_) {} cleanup(); };
      sSrc.start(t0 + 0.08, 0, 0.45);
      return;
    }

    const f0 = 2960 * pitchMul;
    const hits = kind === 'bakso_fast' ? 2 : (3 + (Math.random() < 0.45 ? 1 : 0));
    let remaining = hits * 2;
    const cleanup = () => { if (--remaining <= 0) { try { pan.disconnect(); revG.disconnect(); } catch (_) {} } };
    for (let k = 0; k < hits; k++) {
      const t0 = now + 0.02 + k * (kind === 'bakso_fast' ? 0.11 : (0.145 + (k === 1 ? 0.03 : 0)));
      for (const [ratio, amp, dec] of [[1.0, 0.022, 0.14], [2.72, 0.010, 0.08]]) {
        const osc = ac.createOscillator();
        const g = mkGain(0);
        osc.type = 'sine';
        osc.frequency.value = f0 * ratio;
        scheduleAHR(g.gain, t0, amp * presence, 0.003, 0, dec);
        osc.connect(g).connect(pan);
        osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} cleanup(); };
        osc.start(t0);
        osc.stop(t0 + dec + 0.03);
      }
    }
  }

  function update(s, now) {
    const tc = 0.075;
    const {
      zNorm, macroK, skyK, corridorK, microK, groundPresence, airLPF,
      celK,
      pagiK, siangK, soreK, malamK, diniHariK,
      trafQuad, tolDens, tolSpd, tolDirX, tolDirZ, trafficSpeed,
      macetK, flowK, launchK, dieselDens, scooterSwarmK,
      cfdK, cfdBikeCount, jumatK, pklK,
      windMag, windDirX, windDirZ, gustK, canyonH,
      greenK, greenQuad,
      wetK, rainLocal, rainBroad, rainQuad, rainPanVal, stormK, wxMode, simTime,
      diveVel, ascendVel, ptrWhoosh, crowdInView, hubActivity, nightlifeK, parkSportK,
      regionParkK, regionMarketK, regionNightlifeK, regionCbdK, regionIndK, regionResK,
      regionUnderpassK, regionHighwayK, trafficDensity, surfaceMix,
      heroDuck,
    } = s;

    const gp = groundPresence != null ? groundPresence : clamp((corridorK || 0) * 0.76 + (microK || 0) * 0.44, 0, 1.20);
    const corr = corridorK || 0;
    const celSoft = 1 - celK * 0.30;
    const resQuiet = 1 - clamp((regionResK || 0) * 0.24, 0, 0.24);
    const parkDamp = (1 - greenK * 0.56) * resQuiet;
    const cfdDamp = 1 - cfdK * 0.78;
    const todEnergy = clamp(
      0.84 * pagiK + 0.92 * siangK + 1.12 * soreK + 0.72 * malamK + 0.16 * diniHariK,
      0.14, 1.18
    );

    // Smooth background ducking when a hero sound (train horn, close train, jet flyby, thunder) commands focus
    const hd = clamp(heroDuck || (director ? director.heroDuck : 0), 0, 1);
    const basinDuck = 1 - hd * 0.36;
    const bedDuck   = 1 - hd * 0.28;

    if (workletNode) {
      safeSetTarget(workletNode.parameters.get('wetMix'), wetK, now, 0.12);
    }

    // ---------- A) HIGH-ALTITUDE JAKARTA BASIN HUM (Macro Panorama -> Ducks cleanly when diving into streets!) ----------
    const basinLvl = (0.235 * macroK + 0.068 * skyK * (1 - corr * 0.80)) * todEnergy * celSoft * basinDuck;
    safeSetTarget(basinGain.gain, basinLvl, now, tc);
    safeSetTarget(basinLP.frequency, lerp(165, 310, zNorm), now, tc);

    // ---------- B1) 4-QUADRANT 3D SURROUND ASPHALT TRAFFIC ROLL (MONOTONIC ZOOM!) ----------
    const trafRealLive = !!(regTrafficDeck && regTrafficDeck.isPlaying());
    const trafSynBlend = trafRealLive ? 0.56 : 1.0;
    const flowWeight = lerp(0.28, 1.12, clamp(flowK, 0, 1));
    const quadBase = (0.018 * macroK + 0.048 * skyK * (1 - corr * 0.65) + 0.138 * gp)
                   * flowWeight * cfdDamp * (1 - diniHariK * 0.70) * celSoft * bedDuck * trafSynBlend;
    const qCutBase = clamp(airLPF * (0.46 + 0.32 * flowK) * (0.82 + 0.18 * pagiK), 380, 7200);
    const revAmtTraf = lerp(0.08, 0.34, clamp(canyonH / 48, 0, 1) * corr + diniHariK * 0.32);

    const tq = trafQuad || [0, 0, 0, 0];
    const gq = greenQuad || [0, 0, 0, 0];
    for (let qi = 0; qi < 4; qi++) {
      const q = trafQuads[qi];
      const localDamp = 1 - gq[qi] * 0.52;
      const amt = clamp(tq[qi] * 0.92, 0, 1.35) * localDamp;
      safeSetTarget(q.g.gain, quadBase * amt, now, tc);
      safeSetTarget(q.lp.frequency, qCutBase, now, tc);
      safeSetTarget(q.bodyPeak.frequency, lerp(420, 680, clamp(trafficSpeed / 14, 0, 1)), now, 0.10);
      safeSetTarget(q.revS.gain, revAmtTraf, now, tc);
    }

    // ---------- B2a) ORGANIC MACET LOW-END IDLING THRUM (MONOTONIC!) ----------
    const trafSum = tq[0] + tq[1] + tq[2] + tq[3] + 0.001;
    const idleX = ((tq[1] + tq[3]) - (tq[0] + tq[2])) / trafSum;
    const idleZ = ((tq[2] + tq[3]) - (tq[0] + tq[1])) / trafSum - 0.35;
    const dieselBoost = 1 + clamp(dieselDens * 0.85, 0, 0.9) + soreK * 0.20;
    const idleLvl = macetK * dieselBoost * (0.08 * skyK * (1 - corr * 0.5) + 0.92 * gp)
                  * cfdDamp * parkDamp * 0.155 * celSoft * bedDuck;
    safeSetTarget(idleGain.gain, idleLvl, now, 0.11);
    safeSetTarget(idleBP.frequency, lerp(88, 128, clamp(macetK, 0, 1)), now, 0.14);
    movePanner(idlePan, idleX * 6.5, -1.6, idleZ * 6.5, now, 0.12);

    // ---------- B2b) GREEN-WAVE TRAFFIC LAUNCH SWELL ----------
    const lK = clamp(launchK || 0, 0, 1);
    const launchLvl = lK * (0.10 * skyK * (1 - corr * 0.5) + 0.92 * gp) * cfdDamp * parkDamp * 0.145 * celSoft * bedDuck;
    safeSetTarget(launchGain.gain, launchLvl, now, 0.08);
    safeSetTarget(launchBP.frequency, lerp(380, 940, clamp(lK * 0.65 + (trafficSpeed / 14) * 0.35, 0, 1)), now, 0.09);
    movePanner(launchPan, idleX * 6.2, -1.2, idleZ * 6.2, now, 0.10);

    // ---------- B2c) JAKARTA SCOOTER SWARM LAYER (LANE-SPLITTING MOTOS IN MACET) ----------
    const scK = clamp(scooterSwarmK || 0, 0, 1);
    const scooterLvl = scK * gp * (0.50 + 0.50 * microK) * cfdDamp * parkDamp * 0.088 * celSoft * bedDuck;
    safeSetTarget(scooterGain.gain, scooterLvl, now, 0.10);
    safeSetTarget(scooterBP.frequency, lerp(720, 1260, clamp(scK * 0.55 + (trafficSpeed / 10) * 0.45, 0, 1)), now, 0.10);
    movePanner(scooterPan, idleX * 5.8, -1.1, idleZ * 5.8, now, 0.10);

    // ---------- B3) TOL DALAM KOTA HIGH-SPEED HIGHWAY WHOOSH (REAL FIELD RECORDING + 3D HRTF!) ----------
    const effTolDens = Math.max(tolDens || 0, (regionHighwayK || 0) * 0.48 * todEnergy);
    const tolFlow = clamp((tolSpd || 11) / 13, 0.18, 1.25);
    const tolRealLive = !!(regHighwayDeck && regHighwayDeck.isPlaying());
    const tolLvl = clamp(effTolDens, 0, 1.25) * tolFlow
                 * (0.030 * macroK + 0.072 * skyK * (1 - corr * 0.55) + 0.168 * gp) * celSoft * bedDuck * (tolRealLive ? 0.34 : 1.0);
    safeSetTarget(tolGain.gain, tolLvl, now, tc);
    movePanner(tolPan, (tolDirX || 0) * 8.0, -0.8, (tolDirZ || -0.8) * 8.0, now, tc);
    safeSetTarget(tolBP.frequency, lerp(440, 1080, clamp((tolSpd || 11) / 20, 0, 1)), now, tc);
    safeSetTarget(tolLP.frequency, clamp(airLPF * 0.76, 620, 5800), now, tc);
    if (regHighwayDeck) {
      const hwyLvl = clamp(effTolDens, 0, 1.25) * tolFlow * (0.05 * skyK * (1 - corr * 0.5) + 0.24 * gp) * celSoft * bedDuck;
      regHighwayDeck.setGain(regHighwayDeck.isReady() ? hwyLvl : 0, now, tc);
      regHighwayDeck.setRate(clamp(0.84 + ((tolSpd || 11) / 22) * 0.28, 0.80, 1.18), now, 0.12);
      safeSetTarget(regHighwayLP.frequency, clamp(airLPF * 0.72, 580, 5200), now, tc);
    }

    // Wet Asphalt Tire Spray Sizzle (modulated by GIS surfaceMix.wetAsphalt!)
    const surfWetMul = surfaceMix ? clamp(0.65 + (surfaceMix.wetAsphalt || 0) * 1.45 - (surfaceMix.grass || 0) * 0.45, 0.35, 1.45) : 1.0;
    const wetLvl = wetK * surfWetMul * clamp(trafSum * 0.32, 0, 1.15) * clamp(flowK * 1.1, 0.05, 1.0)
                 * (0.14 * skyK * (1 - corr * 0.5) + 0.92 * gp)
                 * clamp(trafficSpeed / 10, 0.12, 1.15) * 0.145 * celSoft;
    safeSetTarget(wetGain.gain, wetLvl, now, tc);
    movePanner(wetPan, idleX * 6.5, -1.2, idleZ * 6.5, now, tc);

    // ---------- B4) CBD ROOFTOP HVAC + INDUSTRIAL MACHINERY + UNDERPASS VENTILATION HUM ----------
    const cbdTowerK = clamp((canyonH - 20) / 48, 0, 1);
    const indBoost = clamp((regionIndK || 0) * (0.75 * pagiK + 1.0 * siangK + 0.85 * soreK + 0.35 * malamK) * 0.85, 0, 0.85);
    const underHum = clamp((regionUnderpassK || 0) * 0.72, 0, 0.72);
    const hvacTod = clamp(0.45 * siangK + 0.25 * soreK + 0.32 * malamK + 0.58 * diniHariK + 0.15 * pagiK, 0.15, 0.7);
    const hvacLvl = Math.max(cbdTowerK * hvacTod, indBoost * 0.72, underHum * 0.65)
                  * (0.38 * skyK + 0.58 * corr * (1 - microK * 0.25)) * 0.024 * (1 - rainLocal * 0.55);
    safeSetTarget(hvacGain.gain, hvacLvl, now, 0.20);

    // ---------- C) 3D OVERHEAD ALTITUDE WIND + CANYON VENTURI + 4-QUAD LEAVES + ZOOM APERTURE ----------
    const stK = clamp(stormK || 0, 0, 1);
    const wNorm = clamp(windMag / 8.5, 0.38, 2.4);
    const todWind = 1 + pagiK * 0.14 + siangK * 0.10 - diniHariK * 0.16;
    const windLvl = (0.245 * macroK + 0.068 * skyK + 0.022 * corr) * wNorm * todWind * (0.68 + 0.55 * gustK + 1.05 * stK);
    safeSetTarget(windGain.gain, windLvl, now, tc);
    safeSetTarget(windBP.frequency, lerp(270, 860, clamp(gustK * 0.50 + macroK * 0.45 + stK * 0.55, 0, 1)), now, tc);
    movePanner(windPan, (windDirX || 0) * 6.5, 8.2, (windDirZ || -0.4) * 6.5, now, 0.14);

    const canyonK = clamp((canyonH - 16) / 50, 0, 1);
    const canyonLvl = canyonK * (0.38 * skyK + 0.74 * corr) * clamp(gustK * 0.75 + stK * 1.45 + (wNorm - 0.5) * 0.45, 0, 2.0) * 0.058;
    safeSetTarget(canyonGain.gain, canyonLvl, now, tc);
    safeSetTarget(canyonBP.frequency, 440 + gustK * 360 + stK * 240 + canyonK * 150, now, tc);

    const leafBase = (0.16 * skyK * (1 - corr * 0.5) + 0.95 * gp) * wNorm * (0.55 + 0.65 * gustK + 0.75 * stK) * 0.072;
    for (let qi = 0; qi < 4; qi++) {
      safeSetTarget(leafQuads[qi].gain, gq[qi] * leafBase, now, tc);
    }

    const diveAmt = clamp(diveVel * 0.92 + ptrWhoosh * 0.70, 0, 1.15);
    const ascAmt  = clamp(ascendVel * 0.95, 0, 1.15);
    safeSetTarget(zoomDiveGain.gain, diveAmt * 0.065, now, 0.040);
    safeSetTarget(zoomDiveBP.frequency, lerp(360, 1180, clamp(zNorm * 0.65 + diveAmt * 0.45, 0, 1)), now, 0.045);
    safeSetTarget(zoomAscGain.gain, ascAmt * 0.060, now, 0.045);
    safeSetTarget(zoomAscBP.frequency, lerp(760, 240, clamp((1 - zNorm) * 0.65 + ascAmt * 0.40, 0, 1)), now, 0.050);

    // ---------- D) DISTINCT HUJAN (REAL LIGHT SHOWER) vs BADAI (REAL TROPICAL MONSOON DELUGE + SQUALLS!) ----------
    const rq = rainQuad || [0, 0, 0, 0];
    const tS = simTime || now;
    const rainRealLive = !!((rainLightDeck && rainLightDeck.isPlaying()) || (rainStormDeck && rainStormDeck.isPlaying()));
    const rainSynBlend = rainRealLive ? 0.62 : 1.0;
    // Hujan: warm higher HP (250 Hz) & silky LP (1020..6200 Hz); Badai: heavy low body (HP 115 Hz) & fierce wide LP (1520..11200 Hz)!
    const rainHPFreq = lerp(250, 115, stK);
    const rainLPFreq = clamp(lerp(lerp(1020, 1520, stK), lerp(6200, 11200, stK), zNorm), 800, 11600);
    const rainZoom = (0.205 * macroK + 0.255 * skyK * (1 - corr * 0.58) + 0.375 * gp);
    const rainStr = rainZoom * (1.0 + stK * 0.88) * rainSynBlend;
    const broadFloor = wxMode === 3 ? 0.68 : wxMode === 2 ? 0.62 : 0.26;

    for (let qi = 0; qi < 4; qi++) {
      // Irrational-ratio per-quadrant shower breathing (zero robotic static feel!)
      const breathe = (0.86 + 0.14 * Math.sin(tS * (0.27 + qi * 0.053) + qi * 1.6) * Math.cos(tS * (0.17 + qi * 0.031) + qi * 0.8))
                    * (1.0 + stK * 0.16 * Math.sin(tS * (0.61 + qi * 0.09) + qi * 2.1));
      const qRain = Math.max(rq[qi], rainLocal * 0.68, rainBroad * broadFloor);
      safeSetTarget(rainQuads[qi].hp.frequency, rainHPFreq, now, 0.12);
      safeSetTarget(rainQuads[qi].lp.frequency, rainLPFreq, now, 0.10);
      safeSetTarget(rainQuads[qi].g.gain, qRain * rainStr * breathe, now, 0.10);
    }

    // D1b: Real recorded Hujan (gentle rain) <-> Badai (Indonesian heavy storm downpour) decks!
    const rainEffDrive = Math.max(rainLocal, rainBroad * broadFloor);
    safeSetTarget(rainRealLP.frequency, clamp(lerp(lerp(1150, 1680, stK), lerp(7400, 11600, stK), zNorm), 900, 12000), now, 0.10);
    if (rainLightDeck) {
      const lightLvl = rainEffDrive * (1 - stK * 0.82) * (0.12 * macroK + 0.20 * skyK * (1 - corr * 0.5) + 0.34 * gp) * celSoft;
      rainLightDeck.setGain(rainLightDeck.isReady() ? lightLvl : 0, now, 0.12);
    }
    if (rainStormDeck) {
      const stormLvl = rainEffDrive * stK * (0.20 * macroK + 0.28 * skyK * (1 - corr * 0.45) + 0.52 * gp) * (0.86 + 0.24 * gustK) * celSoft;
      rainStormDeck.setGain(rainStormDeck.isReady() ? stormLvl : 0, now, 0.11);
    }

    // D2: Badai wind-whipped monsoon squall gusts (ONLY active in storms -> unmistakable contrast vs calm Hujan!)
    const squallWave = 0.65 + 0.35 * Math.sin(tS * 0.41 + 0.7) * Math.cos(tS * 0.23);
    const squallLvl = stK * Math.max(rainBroad, rainLocal, 0.35) * (0.48 + 0.78 * gustK) * squallWave
                    * (0.18 * macroK + 0.24 * skyK + 0.22 * gp) * 0.78;
    safeSetTarget(squallGain.gain, squallLvl, now, 0.11);
    safeSetTarget(squallBP.frequency, clamp(lerp(480, 1480, clamp(gustK * 0.55 + zNorm * 0.45, 0, 1)), 420, 1650), now, 0.10);

    // D3: Badai ominous storm-anvil barometric low-end undertone (40..105 Hz)
    const subBreath = 0.80 + 0.20 * Math.sin(tS * 0.31);
    const stormSubLvl = stK * (0.24 * macroK + 0.16 * skyK + 0.10 * corr) * subBreath * 0.46;
    safeSetTarget(stormSubGain.gain, stormSubLvl, now, 0.18);

    // D4: Surface-Driven Dual-Surface Stochastic Rain Patter ('atap seng' kampung metal roofs vs grass absorption vs wet asphalt)
    const underShelter = clamp(1 - (regionUnderpassK || 0) * 0.62, 0.35, 1.0);
    const dropDrive = Math.max(rainLocal, stK * rainBroad * 0.55) * underShelter;
    const dropAmt = dropDrive * (0.14 * skyK * (1 - corr * 0.5) + 0.72 * corr + 0.68 * microK);
    safeSetTarget(dropGain.gain, dropAmt * (0.30 + stK * 0.24), now, 0.09);
    safeSetTarget(dropPan.pan, clamp(rainPanVal * 0.72, -0.78, 0.78), now, 0.10);
    if (workletNode) {
      const osmMetal = surfaceMix ? clamp((surfaceMix.metalRoof || 0) * 2.2, 0, 1) : 0;
      const osmGrass = surfaceMix ? clamp((surfaceMix.grass || 0) * 1.4, 0, 1) : greenK;
      const sengMix = clamp(osmMetal * 0.75 + (1 - canyonK * 0.70) * (1 - osmGrass * 0.72) * 0.45, 0.12, 0.94);
      const surfBrightRain = surfaceMix ? clamp(0.75 + (surfaceMix.metalRoof || 0) * 0.8 + (surfaceMix.concrete || 0) * 0.25 - (surfaceMix.grass || 0) * 0.45, 0.35, 1.0) : 0.75;
      safeSetTarget(workletNode.parameters.get('dropRate'), dropAmt * (300 + stK * 580), now, 0.09);
      safeSetTarget(workletNode.parameters.get('dropBright'), clamp(lerp(0.38, 0.96, microK + stK * 0.20) * surfBrightRain, 0.2, 1.0), now, 0.09);
      safeSetTarget(workletNode.parameters.get('sengMix'), sengMix, now, 0.15);
    }

    // ---------- F) LIVE IN-VIEW CROWD + REGIONAL JAKARTA MAP SOUNDSCAPE DECKS (INTERACTIVE WITH PAN & ZOOM!) ----------
    const hubTod = 0.62 * pagiK + 0.84 * siangK + 1.0 * soreK + 0.88 * malamK + 0.04 * diniHariK;
    const sportVitality = (parkSportK || 0) * (0.85 * pagiK + 0.92 * soreK + 0.35 * siangK + 0.25 * malamK) * 0.62;
    const nightCourtyard = (nightlifeK || 0) * (0.35 * soreK + 1.0 * malamK + 0.25 * diniHariK) * 0.82;
    const liveCrowd = Math.max(crowdInView || 0, cfdK * 0.85, jumatK * 0.78, pklK * hubActivity * 0.80, hubActivity * hubTod * 0.55, sportVitality, nightCourtyard);
    const regionalCrowdLive = !!((regMarketDeck && regMarketDeck.isPlaying()) || (regNightDeck && regNightDeck.isPlaying()));
    const crowdLvl = liveCrowd * (0.10 * skyK * (1 - corr * 0.5) + 0.88 * gp) * (1 - rainLocal * 0.75) * 0.072 * bedDuck * (regionalCrowdLive ? 0.35 : 1.0);
    safeSetTarget(crowdGain.gain, crowdLvl, now, 0.14);
    movePanner(crowdPan, idleX * 4.0, -1.2, idleZ * 4.0 - 2.0, now, 0.18);

    // Regional Zoom Gate: strictly silent at macro satellite overview, blooms richly from corridor -> micro!
    const regZoom = clamp(0.05 * skyK * (1 - corr * 0.6) + 0.62 * corr + 0.56 * microK, 0, 1.15) * (1 - macroK) * celSoft;
    const dryFade = clamp(1 - rainLocal * 0.88, 0, 1);

    // G1: Parks & Green Spaces (Monas, GBK, Hutan Kota, Lapangan Banteng) -> Real subtropical park birdsong & breeze
    if (regParkDeck) {
      const parkK = clamp(regionParkK ?? Math.max(greenK, (parkSportK || 0) * 0.9), 0, 1.1);
      const parkTod = clamp(1.05 * pagiK + 0.58 * siangK + 0.78 * soreK + 0.06 * malamK, 0, 1.1);
      const parkLvl = parkK * parkTod * dryFade * regZoom * 0.195 * bedDuck;
      regParkDeck.setGain(regParkDeck.isReady() ? parkLvl : 0, now, 0.15);
      safeSetTarget(regParkLP.frequency, clamp(airLPF * 0.92, 900, 7800), now, 0.12);
    }

    // G2: Markets & Transit Hubs (Pasar Tanah Abang, Roxy, Dukuh Atas, Gambir, CFD) -> Real Indonesian Malioboro crowd/market
    if (regMarketDeck) {
      const mktK = clamp(Math.max(regionMarketK || 0, cfdK * 0.78, jumatK * 0.72, (crowdInView || 0) * 0.65), 0, 1.15);
      const mktTod = clamp(0.82 * pagiK + 1.0 * siangK + 1.05 * soreK + 0.42 * malamK + 0.04 * diniHariK, 0.04, 1.1);
      const mktLvl = mktK * mktTod * dryFade * regZoom * 0.185 * bedDuck;
      regMarketDeck.setGain(regMarketDeck.isReady() ? mktLvl : 0, now, 0.15);
      safeSetTarget(regMarketLP.frequency, clamp(airLPF * 0.80, 720, 6200), now, 0.12);
    }

    // G3: Nightlife & Evening Culinary (Blok M / M Bloc / Melawai, Senopati, Jl. Sabang / Sarinah) -> Real evening outdoor dining chatter
    if (regNightDeck) {
      const nlK = clamp(regionNightlifeK ?? (nightlifeK || 0), 0, 1.15);
      const nlTod = clamp(0.18 * siangK + 0.62 * soreK + 1.10 * malamK + 0.32 * diniHariK, 0, 1.15);
      const nlLvl = nlK * nlTod * clamp(1 - rainLocal * 0.72, 0.12, 1) * regZoom * 0.190 * bedDuck;
      regNightDeck.setGain(regNightDeck.isReady() ? nlLvl : 0, now, 0.15);
      safeSetTarget(regNightLP.frequency, clamp(airLPF * 0.78, 720, 5800), now, 0.12);
    }

    // G4: CBD & Arterial Corridors (Sudirman, Thamrin, SCBD, Bundaran HI, Central Park) -> Real Asian urban traffic & scooters
    if (regTrafficDeck) {
      const cbdTrafDrive = clamp(Math.max((trafficDensity || 0) * 0.92, (regionCbdK || 0) * (0.42 + 0.58 * (trafficDensity || 0)), (scooterSwarmK || 0) * 0.85), 0, 1.2);
      const trafRealLvl = cbdTrafDrive * todEnergy * cfdDamp * parkDamp * (0.04 * skyK * (1 - corr * 0.5) + 0.165 * gp) * (1 - macroK) * celSoft * bedDuck;
      regTrafficDeck.setGain(regTrafficDeck.isReady() ? trafRealLvl : 0, now, 0.12);
      regTrafficDeck.setRate(clamp(0.88 + clamp(trafficSpeed / 16, 0, 1) * 0.20, 0.84, 1.12), now, 0.14);
      safeSetTarget(regTrafficLP.frequency, clamp(airLPF * 0.66, 520, 4800), now, 0.12);
    }

    // ---------- STOCHASTIC MICRO-EVENTS (ANTI-BURST + SHUFFLE BAGS + EVENT DIRECTOR) ----------
    const dryOk = rainLocal < 0.30;
    const greenL = (gq[0] + gq[2]) * 0.5, greenR = (gq[1] + gq[3]) * 0.5;
    const greenPan = clamp((greenR - greenL) / Math.max(0.15, greenR + greenL), -0.82, 0.82);

    const birdEligible = (pagiK > 0.35 || (soreK > 0.35 && s.hour < 17.6)) && dryOk && greenK > 0.26 && corr > 0.28;
    if (!birdEligible) {
      birdArmed = false;
    } else if (!birdArmed) {
      birdArmed = true;
      nextBirdAt = Math.max(nextBirdAt, now + 1.6 + Math.random() * 2.2);
    } else if (now >= nextBirdAt) {
      triggerBirdChirp(now, greenPan, greenK, clamp(gp, 0.3, 1.15), pagiK > 0.5);
      nextBirdAt = now + lerp(5.6, 2.4, clamp(greenK, 0, 1)) + Math.random() * 4.2;
    }

    const bikeBonus = clamp((cfdBikeCount || 0) / 6, 0, 1);
    const bellEligible = (cfdK > 0.35 || bikeBonus > 0.25) && dryOk && corr > 0.28;
    if (!bellEligible) {
      bellArmed = false;
    } else if (!bellArmed) {
      bellArmed = true;
      nextBellAt = Math.max(nextBellAt, now + 1.8 + Math.random() * 2.5);
    } else if (now >= nextBellAt) {
      triggerCfdBikeEvent(now, clamp(gp * (0.72 + bikeBonus * 0.45), 0.3, 1.2));
      nextBellAt = now + lerp(5.8, 3.0, bikeBonus) + Math.random() * 4.6;
    }

    const baksoEligible = malamK > 0.45 && (hubActivity > 0.30 || (crowdInView || 0) > 0.32) && dryOk && microK > 0.25 && greenK < 0.50;
    if (!baksoEligible) {
      baksoArmed = false;
    } else if (!baksoArmed) {
      baksoArmed = true;
      nextBaksoAt = Math.max(nextBaksoAt, now + 3.2 + Math.random() * 4.5);
    } else if (now >= nextBaksoAt) {
      triggerPklEvent(now, clamp(microK * Math.max(hubActivity, crowdInView || 0), 0.25, 1.0));
      nextBaksoAt = now + 11.0 + Math.random() * 13.0;
    }
  }

  function setHrtf(enabled) {
    useHrtf = !!enabled;
    const mode = useHrtf ? 'HRTF' : 'equalpower';
    for (let i = 0; i < surroundPanners.length; i++) surroundPanners[i].panningModel = mode;
  }

  function dispose() {
    try { workletNode?.disconnect(); } catch (_) {}
    for (const s of fallbacks) { try { s.stop(); } catch (_) {} }
    try { hvacO1.stop(); hvacO2.stop(); } catch (_) {}
    rainLightDeck?.dispose();
    rainStormDeck?.dispose();
    regParkDeck?.dispose();
    regMarketDeck?.dispose();
    regNightDeck?.dispose();
    regTrafficDeck?.dispose();
    regHighwayDeck?.dispose();
  }

  return {
    windNoise,
    trafNoise,
    airNoise,
    heliSplit,
    vvvfSplit,
    vehSplit,
    workletNode,
    update,
    rearmTimers,
    setHrtf,
    dispose,
    isWorklet: !!workletNode,
  };
}
