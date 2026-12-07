/**
 * JakSim Living Spatial Soundscape v5 — SimCity-Grade Frustum-Gated 3D HRTF Entity Engine.
 *
 * Key upgrades over v4:
 *   1. Zero Live Graph Rewiring: dedicated fixed-route HRTF pools (trafEventPool, trainEventPool, ecoEventPool, thunderSlots).
 *   2. Voice-Slot Crossfade FSM (FREE -> ACTIVE -> RELEASING -> FREE) eliminates panner teleport clicks on slot swaps.
 *   3. Exact Camera-Ray Elevation Projection (`pr.rayDist`, `pr.dist3D`) & strict zoom-altitude gates:
 *      - Helicopters HARD ZERO at macro zoom (<0.50), subtle overhead-only at micro, 3 distinct BVI rotor profiles + approach slap.
 *      - Commercial jets whisper-quiet at macro, full 5-airline timbres in skyline/corridor, asymmetric approach/overhead/recede.
 *   4. Full Train & Station Lifecycle FSM keyed by `T.id` (never leaked on voice slot):
 *      - Continuous closest-point consist projection (`projectConsistClosest`) + track curvature flange squeal + viaduct rumble.
 *      - APPROACH brake squeal -> ARRIVE air brake & chime -> DWELL rooftop HVAC idle -> DEPART_WARN door beep -> DEPART_HORN -> ACCEL.
 *      - Multi-bogie rhythmic rail-joint cascade, railway level crossing bells (`perlintasan sebidang`), station PA chimes, & Depo Tanah Abang idle.
 *   5. Anti-repetition shuffle bags + Event Director rate limiting on klaksons, thunder (3 distinct buffers), bogie clacks, PA chimes, boats & birds.
 *   6. Live TransJakarta Halte events (stable `v.uid`) + JakLingko NFC turnstile tap beeps (`ctx.state.TJ_TAP_EVENTS`).
 */

import {
  MIN_EXP,
  clamp,
  smoothstep,
  lerp,
  safeSetTarget,
  safeSetValue,
  safeExpRamp,
  safeLinearRamp,
  scheduleAHR,
  createShuffleBag,
} from './event-director.js';
import { computeAttenuation, computeAirAbsorptionHz } from './acoustic-propagation.js';

const VEH_TYPE_CODE = {
  car: 0, taxi: 0, mikro: 0, boxvan: 0,
  moto: 1,
  bajaj: 2,
  bus: 3, truck: 3, container: 3,
};

const JET_PROFILES = [
  { name: 'Garuda 738',    fanF: 980,  fanQ: 2.6, fanRatio: 1.016, roarF: 610, coreF: 240, fanMul: 1.00 },
  { name: 'Batik A320neo', fanF: 1340, fanQ: 3.9, fanRatio: 1.008, roarF: 680, coreF: 225, fanMul: 1.24 },
  { name: 'Citilink A320', fanF: 1120, fanQ: 2.9, fanRatio: 1.014, roarF: 670, coreF: 235, fanMul: 1.04 },
  { name: 'AirAsia LEAP',  fanF: 1250, fanQ: 3.4, fanRatio: 1.011, roarF: 710, coreF: 230, fanMul: 1.15 },
  { name: 'Lion 739ER',    fanF: 910,  fanQ: 2.4, fanRatio: 1.019, roarF: 570, coreF: 265, fanMul: 0.94 },
];

const HELI_PROFILES = [
  { name: 'H145 Polisi',   baseBpf: 14.2, turbF: 1940, gainMul: 0.98 },
  { name: 'VIP Bell 429',  baseBpf: 11.6, turbF: 1710, gainMul: 0.88 },
  { name: 'Heavy 2-Blade', baseBpf: 8.4,  turbF: 1460, gainMul: 1.12 },
];

function computeVehicleRpm(type, spd, acc) {
  const aBoost = clamp(Math.max(0, acc) * 0.15, 0, 0.36);
  if (spd < 0.45) return 0.16 + aBoost * 0.42;
  if (type === 'moto') {
    const base = spd < 4.5 ? (0.24 + (spd / 4.5) * 0.48) : (0.45 + clamp((spd - 4.5) / 11, 0, 0.46));
    return clamp(base + aBoost, 0.18, 1.05);
  }
  if (type === 'bajaj') {
    const gear = spd < 3.5 ? (spd / 3.5) : ((spd - 3.5) / 6.5);
    return clamp(0.22 + gear * 0.62 + aBoost, 0.20, 1.0);
  }
  if (type === 'bus' || type === 'truck' || type === 'container') {
    let gFrac;
    if (spd < 3.4) gFrac = spd / 3.4;
    else if (spd < 6.8) gFrac = 0.28 + ((spd - 3.4) / 3.4) * 0.66;
    else if (spd < 10.6) gFrac = 0.32 + ((spd - 6.8) / 3.8) * 0.64;
    else gFrac = 0.38 + clamp((spd - 10.6) / 8, 0, 0.54);
    return clamp(0.17 + gFrac * 0.66 + aBoost, 0.16, 1.0);
  }
  let gFrac;
  if (spd < 4.2) gFrac = spd / 4.2;
  else if (spd < 8.5) gFrac = 0.28 + ((spd - 4.2) / 4.3) * 0.64;
  else gFrac = 0.34 + clamp((spd - 8.5) / 12, 0, 0.56);
  return clamp(0.16 + gFrac * 0.64 + aBoost, 0.15, 1.0);
}

/**
 * Sticky Voice-Slot Crossfade FSM (FREE -> ACTIVE -> RELEASING -> FREE).
 * Guarantees panner coordinates NEVER teleport while gain > 0: released slots fade to silence
 * for `releaseDur` before becoming FREE and accepting a new entity with an instant silent snap.
 */
function assignStickySlotsFSM(slots, candidates, getKey, keyField, now, releaseDur = 0.16) {
  const usedSlots = new Uint8Array(slots.length);
  const usedCands = new Uint8Array(candidates.length);
  const assigned = new Array(slots.length).fill(null);

  // 1) Advance completed releases to FREE
  for (let si = 0; si < slots.length; si++) {
    const sl = slots[si];
    sl.justAcquired = false;
    if (sl.slotState === 'RELEASING' && now >= sl.releaseUntil) {
      sl.slotState = 'FREE';
      sl[keyField] = null;
    }
  }

  // 2) Keep matching entities pinned to their existing ACTIVE or RELEASING slot (zero cross-slot pop!)
  for (let si = 0; si < slots.length; si++) {
    const sl = slots[si];
    const curK = sl[keyField];
    if (curK === null || curK === undefined) continue;
    for (let ci = 0; ci < candidates.length; ci++) {
      if (usedCands[ci]) continue;
      if (getKey(candidates[ci]) === curK) {
        assigned[si] = candidates[ci];
        sl.slotState = 'ACTIVE';
        usedSlots[si] = 1;
        usedCands[ci] = 1;
        break;
      }
    }
  }

  // 3) Transition unmatched ACTIVE slots into RELEASING (fade out smoothly before reuse)
  for (let si = 0; si < slots.length; si++) {
    const sl = slots[si];
    if (!usedSlots[si] && sl.slotState === 'ACTIVE') {
      sl.slotState = 'RELEASING';
      sl.releaseUntil = now + releaseDur;
    }
  }

  // 4) Assign new candidates ONLY to FREE slots (snap panner silently before gain rises!)
  for (let ci = 0; ci < candidates.length; ci++) {
    if (usedCands[ci]) continue;
    for (let si = 0; si < slots.length; si++) {
      const sl = slots[si];
      if (!usedSlots[si] && sl.slotState === 'FREE') {
        assigned[si] = candidates[ci];
        sl[keyField] = getKey(candidates[ci]);
        sl.slotState = 'ACTIVE';
        sl.justAcquired = true;
        usedSlots[si] = 1;
        usedCands[ci] = 1;
        break;
      }
    }
  }

  return assigned;
}

export function createSpatialEntities(ac, ambience, buses, frustum, director, ctx, sampleBank, gis = null) {
  const { airNoise, windNoise, heliSplit, vvvfSplit, vehSplit, workletNode } = ambience;
  const { reverbSend, earlySend, catGains } = buses;
  const aviBus   = catGains.aviation;
  const trainBus = catGains.trains;
  const trafBus  = catGains.traffic;
  const wxBus    = catGains.weather;
  const ecoBus   = catGains.ecology;

  const allPanners = [];
  let useHrtf = true;

  const mkFilter = (type, freq, Q = 0.7) => {
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    return f;
  };
  const mkGain = (v = 0) => {
    const g = ac.createGain();
    g.gain.value = v;
    return g;
  };
  const mkDirectionalPanner = () => {
    const p = ac.createPanner();
    p.panningModel = useHrtf ? 'HRTF' : 'equalpower';
    p.distanceModel = 'linear';
    p.refDistance = 1;
    p.maxDistance = 10000;
    p.rolloffFactor = 0;
    p.channelCount = 1;
    p.channelCountMode = 'explicit';
    if (p.positionX) { p.positionX.value = 0; p.positionY.value = 0; p.positionZ.value = -10; }
    else if (p.setPosition) p.setPosition(0, 0, -10);
    allPanners.push(p);
    return p;
  };

  const setPannerCoords = (panner, x, y, z, now, tc = 0.055) => {
    if (panner.positionX) {
      if (tc <= 0.002) {
        safeSetValue(panner.positionX, x, now);
        safeSetValue(panner.positionY, y, now);
        safeSetValue(panner.positionZ, z, now);
      } else {
        safeSetTarget(panner.positionX, x, now, tc);
        safeSetTarget(panner.positionY, y, now, tc);
        safeSetTarget(panner.positionZ, z, now, tc);
      }
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }
  };

  // Shared broadband white noise buffer (pneumatic air brakes, rail clack grit, HF lightning crack, water splash)
  const hissBuf = (() => {
    const sr = ac.sampleRate;
    const len = Math.floor(sr * 1.4);
    const buf = ac.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let sd = 0x9c4e71a3;
    for (let i = 0; i < len; i++) {
      sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5;
      d[i] = ((sd >>> 0) / 4294967296) * 2 - 1;
    }
    return buf;
  })();

  // Asymmetric tanh breaker-point waveshaper curve for authentic electromechanical / pneumatic horns
  const hornShaperCurve = (() => {
    const n = 256;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(x * 3.4 + 0.18 * x * x);
    }
    return c;
  })();

  // ==================== DEDICATED FIXED-ROUTE 3D HRTF EVENT POOLS (ZERO LIVE GRAPH REWIRING!) ====================
  const mkEventPool = (count, targetBus) => {
    const slots = Array.from({ length: count }, () => {
      const panner = mkDirectionalPanner();
      const revS = mkGain(0.24);
      panner.connect(targetBus);
      panner.connect(revS).connect(reverbSend);
      if (earlySend) panner.connect(earlySend);
      return { panner, revS, busyUntil: 0 };
    });
    return function lease(pr, revAmt, durSec, now, startOffset = 0) {
      let chosen = null;
      const tReq = now + startOffset + 0.01;
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].busyUntil <= tReq) { chosen = slots[i]; break; }
      }
      if (!chosen) return null;
      chosen.busyUntil = now + startOffset + durSec + 0.08;
      setPannerCoords(chosen.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, 0);
      safeSetValue(chosen.revS.gain, clamp(revAmt, 0.08, 0.78), now);
      return chosen.panner;
    };
  };

  const leaseTrafEvent  = mkEventPool(4, trafBus);
  const leaseTrainEvent = mkEventPool(4, trainBus);
  const leaseEcoEvent   = mkEventPool(3, ecoBus);

  // ==================== ANTI-REPETITION SHUFFLE BAGS ====================
  const motoHornBag    = createShuffleBag(['tin_double', 'tin_short', 'tin_quick_triple']);
  const carHornBag     = createShuffleBag(['denso_keong', 'hella_snail', 'denso_double', 'polite_tap']);
  const heavyHornBag   = createShuffleBag(['tj_dual_air', 'truck_deep_air', 'tj_short_air']);
  const railJointBag   = createShuffleBag([
    'fishplate_crisp', 'wide_gap_heavy', 'wesel_clatter',
    'viaduct_hollow', 'corrugated_chatter', 'car_coupler_clank',
  ]);
  const clackPitchBag  = createShuffleBag([0.88, 0.95, 1.02, 1.09, 0.92, 1.14]);
  const paChimeBag     = createShuffleBag(['krl_warm', 'mrt_penta', 'kai_westminster', 'stn_soft']);
  const thunderCloseBag = createShuffleBag([0, 1]);
  const thunderMidBag   = createShuffleBag([2, 3]);
  const thunderFarBag   = createShuffleBag([4, 5]);
  const realThunderCloseBag = createShuffleBag(['thunder_0', 'thunder_1']);
  const realThunderMidBag   = createShuffleBag(['thunder_2', 'thunder_3', 'thunder_1']);
  const realThunderFarBag   = createShuffleBag(['thunder_4', 'thunder_3', 'thunder_2']);
  const realRailJointBag    = createShuffleBag(['rail_joint_0', 'rail_joint_1', 'rail_joint_2']);

  const KRL_RAIL_KEYS  = ['train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c', 'train_rail_indo'];
  const KRL_ELEV_KEYS  = ['train_elev_pass', 'train_krl_roll_a', 'train_krl_roll_b', 'train_krl_roll_c'];
  const MRT_RAIL_KEYS  = ['train_mrt_roll', 'train_elev_pass'];
  const KAI_MOVE_KEYS  = ['train_rail_indo', 'train_krl_roll_a', 'train_diesel_kai'];
  const KAI_IDLE_KEYS  = ['train_diesel_kai'];
  const JET_SAMPLE_KEYS = ['jet_flyby_a', 'jet_flyby_b'];
  const HELI_HEAVY_KEYS = ['heli_heavy'];
  const HELI_LIGHT_KEYS = ['heli_light', 'heli_heavy'];

  // ==================== 1. 2-VOICE COMMERCIAL AIRLINERS (5 AIRLINE TIMBRES + CAMERA-RAY DOPPLER) ====================
  const jetVoices = Array.from({ length: 2 }, () => {
    const panner = mkDirectionalPanner();
    const airLP = mkFilter('lowpass', 3600, 0.65);
    const outG = mkGain(0);
    const revS = mkGain(0.28);
    outG.connect(airLP).connect(panner);
    panner.connect(aviBus);
    panner.connect(revS).connect(reverbSend);

    const coreHP = mkFilter('highpass', 50, 0.7);
    const coreLP = mkFilter('lowpass', 270, 0.75);
    const coreG  = mkGain(3.2);
    airNoise.connect(coreHP).connect(coreLP).connect(coreG).connect(outG);

    const roarBP = mkFilter('bandpass', 660, 0.65);
    const roarPre = mkGain(2.9);
    airNoise.connect(roarBP).connect(roarPre);

    const lloydDelay = ac.createDelay(0.06);
    lloydDelay.delayTime.value = 0.007;
    const lloydHP = mkFilter('highpass', 290, 0.7);
    const lloydLP = mkFilter('lowpass', 2600, 0.7);
    const lloydInv = mkGain(-0.44);
    roarPre.connect(outG);
    roarPre.connect(lloydDelay).connect(lloydHP).connect(lloydLP).connect(lloydInv).connect(outG);

    const fan1 = ac.createOscillator();
    const fan2 = ac.createOscillator();
    const fanBP = mkFilter('bandpass', 1120, 2.8);
    const fanG = mkGain(0);
    fan1.type = 'triangle'; fan1.frequency.value = 1120;
    fan2.type = 'sine';     fan2.frequency.value = 1138;
    fan1.connect(fanBP); fan2.connect(fanBP);
    fanBP.connect(fanG).connect(outG);
    fan1.start(); fan2.start();

    // Real recorded Boeing / commercial airliner flyby deck (anti-repetition dual-deck crossfade)
    const jetDeck = sampleBank
      ? sampleBank.createSeamlessSampleDeck(JET_SAMPLE_KEYS, outG, {
          xfadeSec: 1.7, minSliceSec: 4.4, maxSliceSec: 7.2, rateDrift: 0.03, zonesPerBuf: 4, maxRate: 1.48,
        })
      : null;

    return {
      jetIdx: null, slotState: 'FREE', releaseUntil: 0, justAcquired: false,
      panner, airLP, outG, revS, coreLP, coreG, roarBP, roarPre, lloydDelay, lloydInv, fan1, fan2, fanBP, fanG, jetDeck,
    };
  });

  // ==================== 2. 2-VOICE MULTI-PROFILE BVI HELICOPTERS (HARD ZERO AT MACRO!) ====================
  const heliVoices = Array.from({ length: 2 }, (_, idx) => {
    const panner = mkDirectionalPanner();
    const airLP = mkFilter('lowpass', 3200, 0.7);
    const outG = mkGain(0);
    const revS = mkGain(0.24);
    outG.connect(airLP).connect(panner);
    panner.connect(aviBus);
    panner.connect(revS).connect(reverbSend);

    const bviGain = mkGain(1.30);
    let fbLfo = null;
    if (heliSplit) {
      heliSplit.connect(bviGain, idx);
      bviGain.connect(outG);
    } else {
      const fbLP = mkFilter('lowpass', 300, 1.4);
      const fbMod = mkGain(0.55);
      fbLfo = ac.createOscillator();
      const fbAmp = mkGain(0.45);
      fbLfo.type = 'sawtooth'; fbLfo.frequency.value = idx === 0 ? 14.2 : 11.6;
      fbLfo.connect(fbAmp).connect(fbMod.gain);
      airNoise.connect(fbLP).connect(fbMod).connect(bviGain).connect(outG);
      fbLfo.start();
    }

    const turbOsc = ac.createOscillator();
    const turbBP = mkFilter('bandpass', 1850, 3.2);
    const turbG = mkGain(0);
    turbOsc.type = 'sawtooth'; turbOsc.frequency.value = idx === 0 ? 1940 : 1710;
    turbOsc.connect(turbBP).connect(turbG).connect(outG);
    turbOsc.start();

    // Real recorded helicopter rotor passby deck (Chinook heavy twin-rotor & light turbine)
    const heliDeck = sampleBank
      ? sampleBank.createSeamlessSampleDeck(HELI_LIGHT_KEYS, outG, {
          xfadeSec: 1.8, minSliceSec: 5.0, maxSliceSec: 8.2, rateDrift: 0.025, zonesPerBuf: 4, maxRate: 1.42,
        })
      : null;

    return {
      heliIdx: null, slotState: 'FREE', releaseUntil: 0, justAcquired: false,
      panner, airLP, outG, revS, bviGain, turbOsc, turbBP, turbG, fbLfo, heliDeck,
    };
  });

  // ==================== 3. 3-VOICE KRL GTO / MRT IGBT / KAI CC206 TRAIN POOL (FULL STATION & RAIL PHYSICS!) ====================
  const trainVoices = Array.from({ length: 3 }, (_, idx) => {
    const panner = mkDirectionalPanner();
    const airLP = mkFilter('lowpass', 4800, 0.7);
    const outG = mkGain(0);
    const revS = mkGain(0.24);
    outG.connect(airLP).connect(panner);
    panner.connect(trainBus);
    panner.connect(revS).connect(reverbSend);
    if (earlySend) panner.connect(earlySend);

    // A) Real Field Recording Steel-Wheels-on-Rail Deck (KRL / MRT / KAI — ZERO mechanical keyboard synth!)
    const railDeckLP = mkFilter('lowpass', 5800, 0.72);
    railDeckLP.connect(outG);
    const railDeck = sampleBank
      ? sampleBank.createSeamlessSampleDeck(KRL_RAIL_KEYS, railDeckLP, {
          xfadeSec: 1.85, minSliceSec: 4.8, maxSliceSec: 7.8, rateDrift: 0.03, zonesPerBuf: 5, maxRate: 1.55,
        })
      : null;

    // A2) Sub-ballast body reinforcement (soft low-end weight under real rail recording, or fallback while decoding)
    const rollHP = mkFilter('highpass', 58, 0.7);
    const rollBP = mkFilter('bandpass', 220, 0.78);
    const rollG = mkGain(0);
    airNoise.connect(rollHP).connect(rollBP).connect(rollG).connect(outG);

    // B) Subtle metallic flange air shimmer
    const railHissBP = mkFilter('bandpass', 1480, 1.0);
    const railHissG = mkGain(0);
    airNoise.connect(railHissBP).connect(railHissG).connect(outG);

    // C) Elevated viaduct box-girder concrete rumble (active on elevated KRL/MRT tracks)
    const viaductLP = mkFilter('lowpass', 135, 0.95);
    const viaductG = mkGain(0);
    airNoise.connect(viaductLP).connect(viaductG).connect(outG);

    // D) Track curve flange squeal (narrow resonant metallic shear on tight curves)
    const squealBP = mkFilter('bandpass', 2950, 14.0);
    const squealG = mkGain(0);
    airNoise.connect(squealBP).connect(squealG).connect(outG);

    // E) Stationary rooftop HVAC / inverter blower idle hum (makes dwelling trains at stations feel ALIVE!)
    const idleOsc = ac.createOscillator();
    idleOsc.type = 'sine';
    idleOsc.frequency.value = 100.0 + idx * 0.7;
    const idleAirBP = mkFilter('bandpass', 360, 1.15);
    const idleOscG = mkGain(0.18);
    const idleAirG = mkGain(0.85);
    const idleG = mkGain(0);
    idleOsc.connect(idleOscG).connect(idleG);
    airNoise.connect(idleAirBP).connect(idleAirG).connect(idleG);
    idleG.connect(outG);
    idleOsc.start();

    // F) Electric VVVF / IGBT Traction Inverter
    const invBP = mkFilter('bandpass', 620, 1.8);
    const invG = mkGain(0);
    let invOsc1 = null, invOsc2 = null;
    if (vvvfSplit && idx < 2) {
      vvvfSplit.connect(invBP, idx);
      invBP.connect(invG).connect(outG);
    } else {
      invOsc1 = ac.createOscillator(); invOsc2 = ac.createOscillator();
      invOsc1.type = 'sine'; invOsc2.type = 'triangle';
      invOsc1.frequency.value = 340; invOsc2.frequency.value = 510;
      invOsc1.connect(invBP); invOsc2.connect(invBP);
      invBP.connect(invG).connect(outG);
      invOsc1.start(); invOsc2.start();
    }

    // G) KAI CC206 Diesel Prime Mover
    const dslOsc = ac.createOscillator();
    const dslSub = ac.createOscillator();
    const dslLP = mkFilter('lowpass', 210, 1.6);
    const dslG = mkGain(0);
    dslOsc.type = 'sawtooth'; dslOsc.frequency.value = 52;
    dslSub.type = 'sine';     dslSub.frequency.value = 34;
    dslOsc.connect(dslLP); dslSub.connect(dslLP);
    dslLP.connect(dslG).connect(outG);
    dslOsc.start(); dslSub.start();

    return {
      trainId: null, slotState: 'FREE', releaseUntil: 0, justAcquired: false,
      panner, airLP, outG, revS, railDeck, railDeckLP,
      rollBP, rollG, railHissBP, railHissG, viaductG, squealBP, squealG,
      idleOsc, idleG, invBP, invG, invOsc1, invOsc2, dslOsc, dslSub, dslG,
    };
  });

  // Persistent per-train FSM state map keyed by T.id (NEVER stored on recycled voice slots!)
  const trainStateMap = new Map();

  // ==================== 3b. DEPO LOKOMOTIF TANAH ABANG PARKED DIESEL IDLE + STATION PLATFORM AMBIENCE ====================
  const depotVoice = (() => {
    const panner = mkDirectionalPanner();
    const lp = mkFilter('lowpass', 180, 1.4);
    const synG = mkGain(0.5);
    const outG = mkGain(0);
    const revS = mkGain(0.24);
    const osc1 = ac.createOscillator();
    const osc2 = ac.createOscillator();
    osc1.type = 'sawtooth'; osc1.frequency.value = 41.5;
    osc2.type = 'sine';     osc2.frequency.value = 28.0;
    osc1.connect(lp); osc2.connect(lp);
    lp.connect(synG).connect(outG);
    outG.connect(panner);
    panner.connect(trainBus);
    panner.connect(revS).connect(reverbSend);
    osc1.start(); osc2.start();
    const depotDeck = sampleBank
      ? sampleBank.createSeamlessSampleDeck(KAI_IDLE_KEYS, outG, {
          xfadeSec: 1.4, minSliceSec: 3.4, maxSliceSec: 5.4, rateDrift: 0.02, zonesPerBuf: 3, maxRate: 1.15,
        })
      : null;
    return { panner, outG, synG, osc1, osc2, depotDeck };
  })();

  const stationAmbVoice = (() => {
    const panner = mkDirectionalPanner();
    const lp = mkFilter('lowpass', 4800, 0.7);
    const outG = mkGain(0);
    const revS = mkGain(0.32);
    lp.connect(outG).connect(panner);
    panner.connect(trainBus);
    panner.connect(revS).connect(reverbSend);
    if (earlySend) panner.connect(earlySend);
    const deck = sampleBank
      ? sampleBank.createSeamlessSampleDeck(['train_station_amb'], lp, {
          xfadeSec: 2.2, minSliceSec: 6.0, maxSliceSec: 9.5, rateDrift: 0.025, zonesPerBuf: 5, maxRate: 1.12,
        })
      : null;
    return { panner, lp, outG, revS, deck };
  })();

  // ==================== 4. 4-VOICE REALISTIC URBAN VEHICLES (WORKLET TYRE + WARM IDLE + OCCLUSION) ====================
  const vehVoices = Array.from({ length: 4 }, (_, idx) => {
    const panner = mkDirectionalPanner();
    const airLP = mkFilter('lowpass', 4200, 0.72);
    const outG = mkGain(0);
    const revS = mkGain(0.16);
    outG.connect(airLP).connect(panner);
    panner.connect(trafBus);
    panner.connect(revS).connect(reverbSend);
    if (earlySend) panner.connect(earlySend);

    const engLP = mkFilter('lowpass', 1100, 0.85);
    const engG = mkGain(0);
    let fbOsc = null;
    if (vehSplit) {
      vehSplit.connect(engLP, idx);
      engLP.connect(engG).connect(outG);
    } else {
      fbOsc = ac.createOscillator();
      fbOsc.type = 'triangle'; fbOsc.frequency.value = 72;
      fbOsc.connect(engLP).connect(engG).connect(outG);
      fbOsc.start();
    }

    return {
      vehRef: null, slotState: 'FREE', releaseUntil: 0, justAcquired: false,
      panner, airLP, outG, revS, engLP, engG, fbOsc, lastBrakeAt: -10,
    };
  });

  // ==================== 5. CONTEXTUAL STATIC MICRO-EMITTER POOL (CONSTRUCTION / HVAC / MICRO-WATER) ====================
  const ctxMicroVoice = (() => {
    const panner = mkDirectionalPanner();
    const bp = mkFilter('bandpass', 680, 1.4);
    const outG = mkGain(0);
    const revS = mkGain(0.18);
    windNoise.connect(bp).connect(outG).connect(panner);
    panner.connect(ecoBus);
    panner.connect(revS).connect(reverbSend);
    return { panner, bp, outG, revS, activeId: null };
  })();
  let nextConstrAt = 0;
  const _staticCandBuf = [];

  /** Daytime construction hammer / steel clank micro-event at real OSM t==='construction' parcels. */
  function triggerConstructionPulse(pr, now, vol, canyonH, isNight) {
    if (director && !director.tryAcquire('construction', now, 1.8, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 180, 0, 1), 0.15, canyonH, isNight);
    const panner = leaseEcoEvent(pr, revAmt, 0.85, now);
    if (!panner) return;
    const hits = 2 + Math.floor(Math.random() * 2);
    for (let h = 0; h < hits; h++) {
      const t0 = now + 0.02 + h * (0.24 + Math.random() * 0.06);
      const osc = ac.createOscillator();
      const bp = mkFilter('bandpass', 620 + Math.random() * 260, 4.5);
      const g = mkGain(0);
      osc.type = 'triangle';
      safeSetValue(osc.frequency, 480 + Math.random() * 140, t0);
      safeExpRamp(osc.frequency, 155, t0 + 0.09);
      scheduleAHR(g.gain, t0, vol * (h === 0 ? 1.0 : 0.78), 0.003, 0.012, 0.11);
      osc.connect(bp).connect(g).connect(panner);
      osc.onended = () => { try { osc.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(t0); osc.stop(t0 + 0.15);
    }
  }

  /** Authentic Indonesian KAI station PA announcement (verified Wikimedia Commons field recording). */
  function triggerIndonesianStationPa(pr, now, vol, canyonH, isNight) {
    if (!sampleBank) return false;
    if (director && !director.tryAcquire('station_pa_real', now, 18.0, 'normal')) return false;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 240, 0, 1), 0.10, canyonH, isNight, 0.45);
    const panner = leaseTrainEvent(pr, revAmt, 7.6, now);
    if (!panner) return false;
    return sampleBank.playSampleOneShot('station_pa_indo', panner, now, {
      gain: clamp(vol * 1.15, 0.02, 0.16),
      offset: Math.random() * 6.5,
      maxDur: 6.8,
      hpFreq: 380,
      lpFreq: 3400,
      attack: 0.25,
      release: 0.65,
      rate: 1.0,
      rateJitter: 0.015,
    });
  }

  // ==================== ONE-SHOT 3D HRTF SYNTHS (ZERO REWIRING, ZERO LEAKS, ANTI-REPEAT) ====================

  /** Multi-variant 4-class Jakarta formant klakson synthesizer. */
  function triggerFormantKlaxon(veh, pr, now, airLPF, occlusion, canyonH, isNight, volScale, delayOffset = 0) {
    if (delayOffset === 0 && director && !director.tryAcquire('honk', now, 0.45, 'normal')) return;
    const typ = veh.type || 'car';
    const isMoto = typ === 'moto' || typ === 'bajaj';
    const isHeavy = typ === 'bus' || typ === 'truck' || typ === 'container';

    const variant = isHeavy
      ? heavyHornBag.nextVariant(0.04, 0.08)
      : isMoto
      ? motoHornBag.nextVariant(0.05, 0.08)
      : carHornBag.nextVariant(0.04, 0.08);
    const style = variant.item;
    const pMul = variant.pitchMul;

    let pulses = 1;
    let d1 = 0.095;
    if (style === 'tin_short') { d1 = 0.048; pulses = 1; }
    else if (style === 'tin_double') { d1 = 0.052; pulses = 2; }
    else if (style === 'tin_quick_triple') { d1 = 0.040; pulses = 3; }
    else if (style === 'polite_tap') { d1 = 0.068; pulses = 1; }
    else if (style === 'denso_double') { d1 = 0.085; pulses = 2; }
    else if (style === 'tj_short_air') { d1 = 0.24; pulses = 1; }
    else if (isHeavy) { d1 = 0.36; pulses = 1; }
    else { d1 = 0.115; pulses = veh.reason === 'ngetem' ? 2 : 1; }
    d1 *= variant.durMul;

    const gap = isMoto ? 0.058 : 0.080;
    const totalDur = pulses * d1 + (pulses - 1) * gap + 0.10;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 260, 0, 1), occlusion, canyonH, isNight);
    const panner = leaseTrafEvent(pr, revAmt, totalDur, now, delayOffset);
    if (!panner) return;

    const t0 = now + 0.015 + delayOffset;
    const airCut = clamp(airLPF * (1 - occlusion * 0.55) * 0.85, 780, 4600);
    const outLP = mkFilter('lowpass', airCut, 0.75);
    const shaper = ac.createWaveShaper();
    shaper.curve = hornShaperCurve;
    shaper.oversample = '2x';
    const envG = mkGain(0);

    const formants = isHeavy
      ? [[560, 4.2, 0.65], [1120, 4.8, 0.48]]
      : isMoto
      ? [[1650, 6.2, 0.62], [2920, 5.4, 0.36]]
      : [[1160, 5.2, 0.52], [2120, 6.0, 0.58], [3380, 4.8, 0.28]];

    const fSum = mkGain(1.0);
    const createdNodes = [outLP, shaper, envG, fSum];

    for (let i = 0; i < formants.length; i++) {
      const [ff, fq, fg] = formants[i];
      const bp = mkFilter('bandpass', ff * pMul, fq);
      const bg = mkGain(fg);
      shaper.connect(bp).connect(bg).connect(fSum);
      createdNodes.push(bp, bg);
    }
    const bodyLP = mkFilter('lowpass', isHeavy ? 420 : isMoto ? 760 : 680, 0.8);
    const bodyG = mkGain(isHeavy ? 0.58 : isMoto ? 0.28 : 0.36);
    shaper.connect(bodyLP).connect(bodyG).connect(fSum);
    createdNodes.push(bodyLP, bodyG);
    fSum.connect(envG).connect(outLP).connect(panner);

    const oscs = [];
    if (isMoto) {
      const f0 = (typ === 'bajaj' ? 412 : 458) * pMul;
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      safeSetValue(o.frequency, f0 * 0.94, t0);
      safeExpRamp(o.frequency, f0, t0 + 0.009);
      const og = mkGain(0.85);
      o.connect(og).connect(shaper);
      oscs.push(o); createdNodes.push(o, og);
    } else if (isHeavy) {
      const pair = style === 'truck_deep_air' ? [184, 232] : [218, 275];
      for (const baseF of pair) {
        const f0 = baseF * pMul;
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        safeSetValue(o.frequency, f0 * 0.92, t0);
        safeExpRamp(o.frequency, f0, t0 + 0.032);
        const og = mkGain(0.55);
        o.connect(og).connect(shaper);
        oscs.push(o); createdNodes.push(o, og);
      }
      const hSrc = ac.createBufferSource(); hSrc.buffer = hissBuf;
      const hHP = mkFilter('highpass', 1900, 0.8);
      const hG = mkGain(0);
      scheduleAHR(hG.gain, t0, 0.16, 0.015, 0.01, 0.07);
      hSrc.connect(hHP).connect(hG).connect(fSum);
      hSrc.start(t0, Math.random() * 0.4, 0.11);
      createdNodes.push(hSrc, hHP, hG);
    } else {
      const pair = style === 'hella_snail' ? [326, 412] : [396, 498];
      for (const baseF of pair) {
        const f0 = baseF * pMul;
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        safeSetValue(o.frequency, f0 * 0.95, t0);
        safeExpRamp(o.frequency, f0, t0 + 0.010);
        const og = mkGain(0.52);
        o.connect(og).connect(shaper);
        oscs.push(o); createdNodes.push(o, og);
      }
    }

    const peak = (isHeavy ? 0.140 : isMoto ? 0.085 : 0.105) * volScale;
    const atk = isHeavy ? 0.028 : 0.007;
    let curT = t0;
    for (let p = 0; p < pulses; p++) {
      const pPeak = peak * (p === 0 ? 1.0 : 0.92);
      const hold = Math.max(0.008, d1 - atk - 0.018);
      safeSetValue(envG.gain, MIN_EXP, curT);
      safeLinearRamp(envG.gain, pPeak, curT + atk);
      safeSetValue(envG.gain, pPeak * 0.90, curT + atk + hold);
      safeExpRamp(envG.gain, MIN_EXP, curT + d1);
      curT += d1 + gap;
    }
    const endT = curT + 0.04;

    let left = oscs.length;
    const cleanup = () => {
      if (--left > 0) return;
      for (let i = 0; i < createdNodes.length; i++) { try { createdNodes[i].disconnect(); } catch (_) {} }
    };
    for (let i = 0; i < oscs.length; i++) {
      oscs[i].onended = cleanup;
      oscs[i].start(t0);
      oscs[i].stop(endT);
    }
  }

  /** Realistic pneumatic bus/halte kneeling air-brake hiss + TransJakarta PSD door chime. */
  function triggerBusAirBrake(pr, now, vol, withDoorChime, canyonH, isNight) {
    if (director && !director.tryAcquire('bus_brake', now, 0.65, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 220, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrafEvent(pr, revAmt, withDoorChime ? 0.96 : 0.56, now);
    if (!panner) return;
    const src = ac.createBufferSource();
    src.buffer = hissBuf;
    const bp = mkFilter('bandpass', 2850, 1.25);
    const g = mkGain(0);
    const t0 = now + 0.012;
    scheduleAHR(g.gain, t0, vol, 0.028, 0.04, 0.38);
    src.connect(bp).connect(g).connect(panner);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t0, Math.random() * 0.4, 0.50);

    if (withDoorChime) {
      for (const [idx, freq] of [[0, 783.99], [1, 1046.5]]) {
        const tc = t0 + 0.25 + idx * 0.14;
        const o = ac.createOscillator();
        const cg = mkGain(0);
        o.type = 'sine'; o.frequency.value = freq;
        scheduleAHR(cg.gain, tc, vol * 0.28, 0.008, 0.02, 0.32);
        o.connect(cg).connect(panner);
        o.onended = () => { try { o.disconnect(); cg.disconnect(); } catch (_) {} };
        o.start(tc); o.stop(tc + 0.38);
      }
    }
  }

  /** Crisp subtle JakLingko / TransJakarta NFC turnstile gate card-tap beep! */
  function triggerTurnstileTap(pr, now, vol, canyonH, isNight) {
    if (director && !director.tryAcquire('tj_tap', now, 0.38, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 140, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrafEvent(pr, revAmt, 0.14, now);
    if (!panner) return;
    const t0 = now + 0.01;
    const o = ac.createOscillator();
    const g = mkGain(0);
    o.type = 'sine';
    o.frequency.value = 2380 + (Math.random() - 0.5) * 90;
    scheduleAHR(g.gain, t0, vol, 0.004, 0.032, 0.036);
    o.connect(g).connect(panner);
    o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (_) {} };
    o.start(t0); o.stop(t0 + 0.09);
    _evCounters.tjTapsFired++;
  }

  /**
   * Variative 4-Axle Double-Bogie & Wesel Rail-Joint Synthesizer ("cretek-cretek... dak-dak!").
   * Cycles 6 distinct Jakarta rail textures via Fisher-Yates shuffle bag (never identical twice in a row),
   * combining crisp steel rail-gap click, metallic iron ring, and wooden/concrete sleeper thump!
   */
  function triggerBogieCascade(pr, now, vol, spd, isElev, isMRT, nearStop, canyonH, isNight) {
    if (director && !director.tryAcquire('bogie_clack', now, 0.10, 'normal')) return;
    const effSpd = Math.max(1.8, spd);
    const axleGap = clamp(2.10 / effSpd, 0.055, 0.28);
    const couplerGap = clamp(4.65 / effSpd, 0.16, 0.56);

    // Choose distinct track texture without back-to-back repetition
    let profile = isMRT ? 'mrt_welded' : (railJointBag.next() || 'fishplate_crisp');
    if (!isMRT && nearStop && Math.random() < 0.42) profile = 'wesel_clatter';
    else if (!isMRT && isElev && profile === 'wide_gap_heavy' && Math.random() < 0.55) profile = 'viaduct_hollow';

    const basePitch = clackPitchBag.next() || 1.0;

    // Build strike schedule: [timeOffset, ampWeight, pitchScale, extraMetalRing]
    const strikes = [];
    const jit = (span) => (Math.random() * 2 - 1) * span;
    if (profile === 'mrt_welded') {
      // Smooth continuous welded rail: soft tight modern double-axle thud
      strikes.push([0, 0.85, 1.0, 0.15]);
      strikes.push([axleGap + jit(0.005), 0.70, 1.05, 0.12]);
    } else if (profile === 'wesel_clatter') {
      // Switch-frog / wesel crossover ("kretek-tek-tek-tek!"): 5 rapid uneven metallic clatters
      let tt = 0;
      const gaps = [axleGap * 0.65, axleGap * 0.48, axleGap * 0.92, axleGap * 0.58];
      const amps = [1.0, 0.86, 0.94, 0.78, 0.68];
      const pms  = [1.0, 1.14, 0.92, 1.19, 1.04];
      for (let s = 0; s < 5; s++) {
        strikes.push([Math.max(0, tt + jit(0.006)), amps[s], pms[s], 1.35]);
        if (s < gaps.length) tt += gaps[s];
      }
    } else if (profile === 'corrugated_chatter') {
      // Rail corrugation micro-chatter before main bogie pair ("trr-krek-tek... krek-tek")
      strikes.push([0, 0.52, 1.24, 0.95]);
      strikes.push([0.042 + jit(0.004), 1.00, 0.98, 1.05]);
      strikes.push([0.042 + axleGap + jit(0.006), 0.84, 1.07, 0.90]);
      if (effSpd > 4.2) {
        const b2 = 0.042 + axleGap + couplerGap;
        strikes.push([b2, 0.88, 0.94, 0.95]);
        strikes.push([b2 + axleGap + jit(0.006), 0.74, 1.04, 0.80]);
      }
    } else {
      // Authentic 4-axle car-coupler gallop ("krek-tek... krek-tek!" = rear bogie Car N + front bogie Car N+1)
      strikes.push([0, 1.00, 0.98, 1.0]);
      strikes.push([axleGap + jit(0.006), 0.86, 1.08, 0.92]);
      if (effSpd > 3.2) {
        const b2 = axleGap + couplerGap + jit(0.012);
        strikes.push([b2, 0.94, 0.93, 1.05]);
        strikes.push([b2 + axleGap + jit(0.006), 0.78, 1.05, 0.85]);
      }
    }

    const lastOff = strikes[strikes.length - 1][0];
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 270, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrainEvent(pr, revAmt, lastOff + 0.18, now);
    if (!panner) return;
    _evCounters.railClacks++;

    const isHollow = isElev || profile === 'viaduct_hollow';
    const thumpMul = profile === 'wide_gap_heavy' ? 1.28 : isHollow ? 1.20 : 1.0;

    for (let s = 0; s < strikes.length; s++) {
      const [off, sAmp, sPitch] = strikes[s];
      const t0 = now + 0.01 + off;
      const pv = basePitch * sPitch * (0.96 + Math.random() * 0.08);
      const hitVol = vol * sAmp * 0.55;

      // Subtle low-mid iron sleeper thump ONLY (zero 2150Hz clicky keyboard bursts — real rail audio comes from railDeck!)
      const osc = ac.createOscillator();
      const bp = mkFilter('bandpass', (isHollow ? 118 : 165) * pv, 1.6);
      const g = mkGain(0);
      osc.type = 'sine';
      safeSetValue(osc.frequency, (isHollow ? 124 : 168) * pv, t0);
      safeExpRamp(osc.frequency, isHollow ? 42 : 52, t0 + 0.072);
      scheduleAHR(g.gain, t0, hitVol * thumpMul, 0.006, 0.008, 0.080);
      osc.connect(bp).connect(g).connect(panner);
      osc.onended = () => { try { osc.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
      osc.start(t0); osc.stop(t0 + 0.11);
    }
  }

  /** Train approach steel brake shoe squeal / hiss before halting at platform. */
  function triggerTrainBrakeSqueal(pr, now, vol, isMRT, canyonH, isNight) {
    if (director && !director.tryAcquire('train_brake_sq', now, 1.4, 'normal')) return;
    const dur = isMRT ? 0.55 : 0.85;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 260, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrainEvent(pr, revAmt, dur + 0.10, now);
    if (!panner) return;
    const t0 = now + 0.015;

    const src = ac.createBufferSource(); src.buffer = hissBuf;
    const bp = mkFilter('bandpass', isMRT ? 2400 : 3150, isMRT ? 3.5 : 8.0);
    const g = mkGain(0);
    scheduleAHR(g.gain, t0, vol * 0.72, 0.08, dur * 0.35, dur * 0.55);
    src.connect(bp).connect(g).connect(panner);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t0, Math.random() * 0.3, dur + 0.06);

    if (!isMRT) {
      const o = ac.createOscillator();
      const obp = mkFilter('bandpass', 2680, 10.0);
      const og = mkGain(0);
      o.type = 'sine';
      safeSetValue(o.frequency, 2740 + Math.random() * 240, t0);
      safeLinearRamp(o.frequency, 2410, t0 + dur);
      scheduleAHR(og.gain, t0, vol * 0.24, 0.12, dur * 0.28, dur * 0.52);
      o.connect(obp).connect(og).connect(panner);
      o.onended = () => { try { o.disconnect(); obp.disconnect(); og.disconnect(); } catch (_) {} };
      o.start(t0); o.stop(t0 + dur + 0.05);
    }
  }

  /** Station arrival: pneumatic brake bleed hiss + distinct KRL / MRT / KAI platform arrival chime. */
  function triggerStationArrival(pr, now, vol, isMRT, isKAI, withChime, canyonH, isNight) {
    if (director && !director.tryAcquire('train_arrive', now, 0.8, 'hero')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 280, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrainEvent(pr, revAmt, withChime ? 1.35 : 0.92, now);
    if (!panner) return;
    _evCounters.arrive++;

    const src = ac.createBufferSource(); src.buffer = hissBuf;
    const bp = mkFilter('bandpass', isMRT ? 3600 : 3000, 1.3);
    const g = mkGain(0);
    const t0 = now + 0.02;
    scheduleAHR(g.gain, t0, vol, 0.045, 0.10, 0.68);
    src.connect(bp).connect(g).connect(panner);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t0, 0, 0.86);

    if (withChime && now - lastStationChimeAt > 8.5) {
      lastStationChimeAt = now;
      const notes = isMRT
        ? [[0.0, 587.33], [0.15, 783.99], [0.30, 1174.66]] // MRT sleek 3-note chime
        : isKAI
        ? [[0.0, 523.25], [0.18, 659.25], [0.36, 783.99]]  // KAI warm major triad chime
        : [[0.0, 659.25], [0.17, 987.77]];                 // KRL classic 2-note chime
      for (const [off, freq] of notes) {
        const tc = t0 + 0.32 + off;
        const o = ac.createOscillator();
        const cg = mkGain(0);
        o.type = 'sine'; o.frequency.value = freq;
        scheduleAHR(cg.gain, tc, vol * 0.36, 0.008, 0.03, 0.44);
        o.connect(cg).connect(panner);
        o.onended = () => { try { o.disconnect(); cg.disconnect(); } catch (_) {} };
        o.start(tc); o.stop(tc + 0.52);
      }
    }
  }

  /** Pre-departure warning: KRL "tut-tut-tut" door beeps + door slide hiss | MRT 2-tone | KAI PPKA whistle! */
  function triggerTrainDoorWarn(pr, now, vol, isMRT, isKAI, canyonH, isNight) {
    if (director && !director.tryAcquire('train_door_warn', now, 0.8, 'hero')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 240, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrainEvent(pr, revAmt, 1.45, now);
    if (!panner) return;
    _evCounters.departWarn++;
    const t0 = now + 0.015;

    if (isKAI) {
      // Station PPKA conductor trilled whistle (sempritan keberangkatan)
      const o = ac.createOscillator();
      const lfo = ac.createOscillator();
      const lfoG = mkGain(130);
      const bp = mkFilter('bandpass', 2850, 3.2);
      const g = mkGain(0);
      o.type = 'sine'; o.frequency.value = 2820;
      lfo.type = 'sine'; lfo.frequency.value = 28;
      lfo.connect(lfoG).connect(o.frequency);
      scheduleAHR(g.gain, t0, vol * 0.34, 0.025, 0.62, 0.16);
      o.connect(bp).connect(g).connect(panner);
      o.onended = () => { try { o.disconnect(); lfo.stop(); lfo.disconnect(); lfoG.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
      lfo.start(t0); o.start(t0); o.stop(t0 + 0.86);
      return;
    }

    if (isMRT) {
      // MRT Ratangga clean rapid "di-dong di-dong" + electric door close
      const seq = [[0, 1046.5], [0.16, 783.99], [0.42, 1046.5], [0.58, 783.99]];
      for (const [off, f] of seq) {
        const tc = t0 + off;
        const o = ac.createOscillator();
        const cg = mkGain(0);
        o.type = 'sine'; o.frequency.value = f;
        scheduleAHR(cg.gain, tc, vol * 0.32, 0.006, 0.05, 0.11);
        o.connect(cg).connect(panner);
        o.onended = () => { try { o.disconnect(); cg.disconnect(); } catch (_) {} };
        o.start(tc); o.stop(tc + 0.19);
      }
    } else {
      // KRL Commuter Line iconic 4-pulse "tut-tut-tut-tut" door closing chime!
      for (let k = 0; k < 4; k++) {
        const tc = t0 + k * 0.21;
        const o = ac.createOscillator();
        const cg = mkGain(0);
        o.type = 'triangle';
        o.frequency.value = 1320;
        scheduleAHR(cg.gain, tc, vol * 0.30, 0.005, 0.075, 0.045);
        o.connect(cg).connect(panner);
        o.onended = () => { try { o.disconnect(); cg.disconnect(); } catch (_) {} };
        o.start(tc); o.stop(tc + 0.15);
      }
    }

    // Pneumatic sliding door close hiss right after warning beeps
    const src = ac.createBufferSource(); src.buffer = hissBuf;
    const bp = mkFilter('bandpass', 2400, 1.6);
    const hg = mkGain(0);
    const td = t0 + 0.82;
    scheduleAHR(hg.gain, td, vol * 0.52, 0.04, 0.12, 0.30);
    src.connect(bp).connect(hg).connect(panner);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); hg.disconnect(); } catch (_) {} };
    src.start(td, Math.random() * 0.3, 0.50);
  }

  /** Departure horn: KRL dual-tone electric horn | KAI Semboyan 35 | MRT sleek transit horn! */
  function triggerTrainDepartHorn(pr, now, vol, isMRT, isKAI, airCutoff, canyonH, isNight) {
    if (director && !director.tryAcquire('train_horn', now, 1.0, 'hero')) return;
    const dur = isKAI ? (isNight ? 1.48 : 1.18) : isMRT ? 0.46 : 0.78;
    const revAmt = clamp(frustum.computeReverbSend(clamp(pr.dist3D / 420, 0, 1), 0, canyonH, isNight) + 0.14, 0.22, 0.76);
    const panner = leaseTrainEvent(pr, revAmt, dur + 0.14, now);
    if (!panner) return;
    _evCounters.departHorn++;
    director?.pulseHeroDuck(clamp(vol * 1.45, 0.22, 0.48));

    const lp = mkFilter('lowpass', clamp(airCutoff * 0.78, 780, 3200), 0.85);
    const shaper = ac.createWaveShaper();
    shaper.curve = hornShaperCurve;
    const g = mkGain(0);
    shaper.connect(lp).connect(g).connect(panner);

    const t0 = now + 0.02;
    const atk = isKAI ? 0.12 : isMRT ? 0.035 : 0.055;
    scheduleAHR(g.gain, t0, vol, atk, Math.max(0.12, dur - atk - 0.22), 0.24);

    // Authentic Jakarta rail horn intervals:
    // - KAI CC206 Semboyan 35: Eb4 + G4 (311.13 + 392.00 Hz)
    // - KRL JR205/TM6000: F#4 + A#4 (369.99 + 466.16 Hz)
    // - MRT Ratangga: A4 + C#5 (440.0 + 554.37 Hz)
    const freqs = isKAI
      ? [[311.13, 0.54], [392.00, 0.46]]
      : isMRT
      ? [[440.00, 0.48], [554.37, 0.44]]
      : [[369.99, 0.52], [466.16, 0.48]];

    const nodes = [lp, shaper, g];
    let left = freqs.length;
    const cleanup = () => { if (--left <= 0) for (const n of nodes) { try { n.disconnect(); } catch (_) {} } };
    for (const [freq, w] of freqs) {
      const o = ac.createOscillator();
      const og = mkGain(w);
      o.type = isMRT ? 'triangle' : 'sawtooth';
      safeSetValue(o.frequency, freq * 0.985, t0);
      safeLinearRamp(o.frequency, freq, t0 + atk);
      o.connect(og).connect(shaper);
      nodes.push(o, og);
      o.onended = cleanup;
      o.start(t0); o.stop(t0 + dur + 0.08);
    }
  }

  /** Authentic Indonesian railway level crossing bell ("teng-teng-teng" at perlintasan sebidang). */
  function triggerCrossingBell(pr, now, vol, canyonH, isNight) {
    if (director && !director.tryAcquire('rail_xing', now, 0.44, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 240, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrainEvent(pr, revAmt, 0.42, now);
    if (!panner) return;
    _evCounters.xingBell++;
    const t0 = now + 0.01;
    const partials = [[935, 0.65, 0.34], [2540, 0.35, 0.18], [4120, 0.14, 0.09]];
    for (const [f, amp, dec] of partials) {
      const o = ac.createOscillator();
      const g = mkGain(0);
      o.type = 'sine';
      o.frequency.value = f * (0.992 + Math.random() * 0.016);
      scheduleAHR(g.gain, t0, vol * amp, 0.003, 0, dec);
      o.connect(g).connect(panner);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (_) {} };
      o.start(t0); o.stop(t0 + dec + 0.04);
    }
  }

  /** Warm distant station PA announcement chime when micro-zoomed near Tanah Abang / Gambir / Dukuh Atas / Blok M. */
  function triggerStationPaChime(pr, now, vol, kind, canyonH, isNight) {
    if (director && !director.tryAcquire('station_pa', now, 20.0, 'normal')) return;
    const style = paChimeBag.next();
    const revAmt = clamp(frustum.computeReverbSend(clamp(pr.dist3D / 220, 0, 1), 0, canyonH, isNight) + 0.22, 0.32, 0.78);
    const panner = leaseTrainEvent(pr, revAmt, 1.55, now);
    if (!panner) return;
    const t0 = now + 0.02;
    const seq = kind === 'kai' || style === 'kai_westminster'
      ? [[0, 659.25], [0.22, 523.25], [0.44, 587.33], [0.66, 392.00]]
      : kind === 'mrt' || style === 'mrt_penta'
      ? [[0, 523.25], [0.16, 659.25], [0.32, 783.99], [0.48, 1046.5]]
      : [[0, 587.33], [0.18, 739.99], [0.36, 880.00]];
    const bp = mkFilter('bandpass', 1450, 0.9); // PA horn speaker coloration
    bp.connect(panner);
    let left = seq.length;
    const cleanup = () => { if (--left <= 0) { try { bp.disconnect(); } catch (_) {} } };
    for (const [off, f] of seq) {
      const tc = t0 + off;
      const o = ac.createOscillator();
      const g = mkGain(0);
      o.type = 'sine'; o.frequency.value = f;
      scheduleAHR(g.gain, tc, vol, 0.010, 0.04, 0.42);
      o.connect(g).connect(bp);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (_) {} cleanup(); };
      o.start(tc); o.stop(tc + 0.50);
    }
  }

  /** Subtle realistic vehicle brake squeak (only on hard braking right in view). */
  function triggerBrakeSqueak(pr, now, volScale, canyonH, isNight) {
    if (director && !director.tryAcquire('brake_sq', now, 1.8, 'normal')) return;
    const dur = 0.24 + Math.random() * 0.16;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 160, 0, 1), 0, canyonH, isNight);
    const panner = leaseTrafEvent(pr, revAmt, dur + 0.08, now);
    if (!panner) return;
    const o = ac.createOscillator();
    const bp = mkFilter('bandpass', 2450, 7.5);
    const g = mkGain(0);
    o.type = 'sine';
    const t0 = now + 0.015;
    const f0 = 2280 + Math.random() * 480;
    safeSetValue(o.frequency, f0, t0);
    safeLinearRamp(o.frequency, f0 * 0.94, t0 + dur);
    scheduleAHR(g.gain, t0, 0.020 * volScale, 0.04, 0.04, dur - 0.08);
    o.connect(bp).connect(g).connect(panner);
    o.onended = () => { try { o.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
    o.start(t0); o.stop(t0 + dur + 0.04);
  }

  /** Wooden Ciliwung / BKB boat water lap & paddle splash in micro zoom. */
  function triggerBoatSplash(pr, now, vol, canyonH, isNight) {
    if (director && !director.tryAcquire('boat_lap', now, 3.2, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 160, 0, 1), 0, canyonH, isNight);
    const panner = leaseEcoEvent(pr, revAmt, 0.45, now);
    if (!panner) return;
    const t0 = now + 0.015;
    const src = ac.createBufferSource(); src.buffer = hissBuf;
    const bp = mkFilter('bandpass', 620 + Math.random() * 240, 1.35);
    const g = mkGain(0);
    scheduleAHR(g.gain, t0, vol, 0.045, 0.05, 0.28);
    src.connect(bp).connect(g).connect(panner);
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
    src.start(t0, Math.random() * 0.5, 0.42);
  }

  /** Distant Elang Bondol (Brahminy Kite) gliding cry or Monas pigeon wing-flutter. */
  function triggerBirdEntityEvent(pr, now, vol, isKite, canyonH, isNight) {
    const cat = isKite ? 'elang_cry' : 'pigeon_wing';
    const gap = isKite ? 22.0 : 9.0;
    if (director && !director.tryAcquire(cat, now, gap, 'normal')) return;
    const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 260, 0, 1), 0, canyonH, isNight);
    const panner = leaseEcoEvent(pr, revAmt, isKite ? 0.95 : 0.45, now);
    if (!panner) return;
    const t0 = now + 0.015;

    if (isKite) {
      // Iconic Elang Bondol descending mewing whistle ("kyeeee-eeh")
      const o = ac.createOscillator();
      const bp = mkFilter('bandpass', 2600, 2.2);
      const g = mkGain(0);
      o.type = 'triangle';
      const fStart = 3150 + (Math.random() - 0.5) * 260;
      safeSetValue(o.frequency, fStart, t0);
      safeExpRamp(o.frequency, fStart * 0.68, t0 + 0.72);
      scheduleAHR(g.gain, t0, vol, 0.06, 0.16, 0.56);
      o.connect(bp).connect(g).connect(panner);
      o.onended = () => { try { o.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
      o.start(t0); o.stop(t0 + 0.84);
    } else {
      // Soft rapid pigeon wing-beats (4 flutter puffs)
      for (let k = 0; k < 4; k++) {
        const tc = t0 + k * 0.072;
        const src = ac.createBufferSource(); src.buffer = hissBuf;
        const bp = mkFilter('bandpass', 480 + k * 45, 1.5);
        const g = mkGain(0);
        scheduleAHR(g.gain, tc, vol * (1 - k * 0.14), 0.012, 0, 0.048);
        src.connect(bp).connect(g).connect(panner);
        src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); } catch (_) {} };
        src.start(tc, Math.random() * 0.4, 0.075);
      }
    }
  }

  // ==================== 6. HIGH-DYNAMIC-RANGE 6-ARCHETYPE CAMERA-TRACKED 3D HRTF THUNDER ENGINE ====================
  // 6 peak-normalized procedural thunder buffers (2 Close Whip-Crack/Boom, 2 Mid Canyon Roll, 2 Distant Deep Anvil):
  // Normalization guarantees calibrated dBFS loudness so close bolts shake the chest and far bolts roll softly!
  const thunderBufs = (() => {
    const sr = ac.sampleRate;
    const specs = [
      // 0: Close violent whip-crack + double skyscraper-canyon rebound
      { dur: 5.8, seed: 0x7a219c3b, peaks: [[0.0, 1.0, 1.45], [0.42, 0.72, 0.95], [1.35, 0.56, 0.62], [2.45, 0.38, 0.55]], lpA: 0.088, lpB: 0.022, lpC: 0.0085, modA: 6.2, modB: 2.7 },
      // 1: Close branched multi-leader rip collapsing into deep roaring cascade
      { dur: 6.4, seed: 0x4f91e2a7, peaks: [[0.0, 0.92, 1.65], [0.18, 1.0, 1.25], [0.88, 0.68, 0.72], [1.95, 0.48, 0.54]], lpA: 0.076, lpB: 0.019, lpC: 0.0075, modA: 5.4, modB: 2.1 },
      // 2: Mid-range sweeping cloud-channel crescendo + canyon reflection tail
      { dur: 7.0, seed: 0x3b8d41f5, peaks: [[0.08, 0.78, 0.92], [0.65, 1.0, 0.68], [1.85, 0.62, 0.52], [3.20, 0.34, 0.45]], lpA: 0.056, lpB: 0.016, lpC: 0.0068, modA: 4.1, modB: 1.8 },
      // 3: Mid-range double-crest Jakarta monsoon clap + deep rolling bass trough
      { dur: 6.6, seed: 0xc4127b89, peaks: [[0.04, 0.95, 1.15], [1.12, 0.88, 0.65], [2.55, 0.46, 0.50]], lpA: 0.050, lpB: 0.015, lpC: 0.0062, modA: 3.6, modB: 1.5 },
      // 4: Distant deep anvil rumble (pure dark rolling baritone across Jakarta basin)
      { dur: 7.6, seed: 0x9e12a74d, peaks: [[0.22, 0.82, 0.58], [1.45, 1.0, 0.48], [3.10, 0.58, 0.42]], lpA: 0.032, lpB: 0.011, lpC: 0.0052, modA: 2.7, modB: 1.2 },
      // 5: Distant multi-cell horizon growl (long undulating sub-rumble)
      { dur: 8.2, seed: 0x1d6a53f9, peaks: [[0.30, 0.72, 0.50], [1.80, 0.95, 0.44], [3.65, 0.64, 0.38]], lpA: 0.026, lpB: 0.0095, lpC: 0.0046, modA: 2.2, modB: 0.95 },
    ];
    return specs.map((sp) => {
      const len = Math.floor(sr * sp.dur);
      const buf = ac.createBuffer(1, len, sr);
      let sd = sp.seed;
      const rnd = () => { sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; return ((sd >>> 0) / 4294967296) * 2 - 1; };
      const d = buf.getChannelData(0);
      let lp1 = 0, lp2 = 0, lp3 = 0, peakAbs = 1e-4;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const n = rnd();
        lp1 += sp.lpA * (n - lp1);
        lp2 += sp.lpB * (lp1 - lp2);
        lp3 += sp.lpC * (lp2 - lp3);
        let env = 0;
        for (let p = 0; p < sp.peaks.length; p++) {
          const [pt, pa, pd] = sp.peaks[p];
          if (t >= pt) {
            const dtP = t - pt;
            env += pa * Math.exp(-dtP * pd) * (1 - Math.exp(-dtP * 38));
          }
        }
        const wave = 0.62 + 0.38 * Math.sin(t * sp.modA + Math.sin(t * sp.modB) * 1.8);
        const tailFade = 1 - smoothstep(sp.dur - 0.65, sp.dur, t);
        const raw = (lp1 * 0.48 + lp2 * 2.10 + lp3 * 4.20) * env * wave * tailFade;
        d[i] = raw;
        const a = Math.abs(raw);
        if (a > peakAbs) peakAbs = a;
      }
      // Peak-normalize to 0.92 with gentle soft-clip saturation so every thunder buffer carries full chest-weight!
      const norm = 0.92 / peakAbs;
      for (let i = 0; i < len; i++) {
        d[i] = Math.tanh(d[i] * norm * 1.18);
      }
      return buf;
    });
  })();

  // 6 dedicated camera-tracked 3D HRTF thunder slots with priority preemption (NEVER drops a close superbolt!)
  const thunderSlots = Array.from({ length: 6 }, () => {
    const panner = mkDirectionalPanner();
    const revS = mkGain(0.55);
    panner.connect(wxBus);
    panner.connect(revS).connect(reverbSend);
    if (earlySend) panner.connect(earlySend);
    return { panner, revS, active: false, fx: 0, fy: 200, fz: 0, endAt: 0, priority: 0, startedAt: 0 };
  });

  function onLightning(fx, fy, fz, intensity, hasBolt, cls, camFrame, meta) {
    const now = ac.currentTime;
    const isSecondary = !!(meta && meta.isSecondary);
    const cat = isSecondary ? 'thunder_sheet' : 'thunder_primary';
    const minGap = isSecondary ? 1.55 : 0.28;
    const prioMode = isSecondary ? 'normal' : 'hero';
    if (director && !director.tryAcquire(cat, now, minGap, prioMode)) return;

    // 1) TRUE 3D Lightning Channel Distance (accounts for ground impact point `(gx, gz)` AND virtual ear altitude `earY`!)
    //    - Close street zoom (`earY = 25m`) near a ground strike: `yRef = 25m` -> true 50..200m instant crack!
    //    - Macro satellite zoom (`earY = 1950m`): `yRef = fy ≈ 430m` -> true 1500..2600m distant majestic rumble!
    const yTop = Math.max(120, fy || 420);
    const yRef = hasBolt ? clamp(camFrame.earY, 18, yTop) : yTop;
    const frac = clamp((yRef - 8) / Math.max(100, yTop - 8), 0, 1);
    const tx = (hasBolt && meta && Number.isFinite(meta.gx)) ? lerp(meta.gx, fx, frac) : fx;
    const tz = (hasBolt && meta && Number.isFinite(meta.gz)) ? lerp(meta.gz, fz, frac) : fz;

    const pr = frustum.projectEntity(tx, yRef, tz, camFrame, 140, 2.5);
    const dyEar = Math.abs(yRef - camFrame.earY);
    const dist3D = Math.hypot(pr.rayDist, dyEar * 0.88);
    if (dist3D > 3800) return;

    // 2) Slot acquisition with priority preemption (close bolts & superbolts preempt old distant sheet slots!)
    const slotPrio = isSecondary ? 0 : (cls === 2 ? 3 : (hasBolt ? 2 : 1));
    let slot = null;
    for (let i = 0; i < thunderSlots.length; i++) {
      if (!thunderSlots[i].active || thunderSlots[i].endAt <= now) { slot = thunderSlots[i]; break; }
    }
    if (!slot && slotPrio >= 2) {
      let bestVictim = null;
      for (let i = 0; i < thunderSlots.length; i++) {
        const cand = thunderSlots[i];
        if (cand.priority < slotPrio && (!bestVictim || cand.startedAt < bestVictim.startedAt)) {
          bestVictim = cand;
        }
      }
      slot = bestVictim;
    }
    if (!slot) return;

    // 3) True Speed-of-Sound Flash-to-Bang Delay (343 m/s)
    const delay = clamp(dist3D / 343, 0.03, 5.2);
    const tArr = now + delay;
    const isClose = dist3D < 440;
    const isMid   = dist3D >= 440 && dist3D < 1150;

    const bufIdx = (hasBolt && isClose)
      ? (thunderCloseBag.next() ?? 0)
      : (isMid && (hasBolt || cls >= 1))
      ? (thunderMidBag.next() ?? 2)
      : (thunderFarBag.next() ?? 4);
    const tBuf = thunderBufs[bufIdx];
    const dur = clamp(tBuf.duration * lerp(0.86, 1.0, clamp(dist3D / 1800, 0, 1)), 3.2, tBuf.duration - 0.04);

    slot.active = true;
    slot.fx = tx; slot.fy = yRef; slot.fz = tz;
    slot.endAt = tArr + dur + 0.30;
    slot.priority = slotPrio;
    slot.startedAt = now;
    _evCounters.thunders++;

    const macroK = camFrame.macroK || 0;
    const gp = camFrame.groundPresence || 0;
    const revAmt = clamp(lerp(0.32, 0.72, clamp(dist3D / 1600, 0, 1)) + macroK * 0.14, 0.28, 0.80);
    setPannerCoords(slot.panner, pr.hrtfX, clamp(pr.hrtfY + lerp(2.2, 0.8, macroK), -2, 9.2), pr.hrtfZ, now, 0);
    safeSetValue(slot.revS.gain, revAmt, now);

    // 4) Calibrated Decibel Physics by Distance, Bolt Class, & Zoom Stratum!
    //    - Close street bolt (<300m): explosive -6..-3 dBFS crack + chest-shaking sub boom
    //    - Mid city bolt (500..900m): dramatic -13..-8 dBFS rip + rolling skyscraper canyon thunder
    //    - Distant / Macro (>1400m): deep rolling -22..-15 dBFS atmospheric basin rumble
    const distAtten = 1 / (1 + Math.pow(dist3D / 560, 1.16));
    const clsBoost = isSecondary
      ? 0.44
      : (cls === 2 ? 1.38 : (hasBolt ? 1.14 : 0.70));
    const intBoost = clamp(0.72 + (intensity || 1) * 0.22, 0.65, 1.32);
    const zoomScale = lerp(0.78, 1.15, clamp(gp * 0.85, 0, 1));
    const vol = clamp(0.78 * distAtten * clsBoost * intBoost * zoomScale, 0.06, 0.96);
    director?.pulseHeroDuck(clamp(vol * 0.78, 0.22, 0.68));

    // Distance + zoom atmospheric air absorption cutoff (far & macro bolts lose all crisp highs!)
    const distCut = lerp(2400, 210, clamp(Math.pow(dist3D / 2400, 0.85), 0, 1));
    const bodyCut = clamp(Math.min(distCut, camFrame.airLPF * 0.90), 150, 2600);

    // LAYER A: Ultra-Close Electrostatic Air-Tear Leader ("zzk-CRACK!" only on very close ground strikes < 560 m)
    if (hasBolt && dist3D < 560 && macroK < 0.45) {
      const tearK = (1 - dist3D / 560) * (1 - macroK);
      const tLead = Math.max(now + 0.015, tArr - 0.028);
      for (let b = 0; b < 2; b++) {
        const tb = tLead + b * 0.018;
        const srcL = ac.createBufferSource(); srcL.buffer = hissBuf;
        const hpL = mkFilter('bandpass', clamp(lerp(1850, 3800, tearK) * (b === 0 ? 1.0 : 0.78), 1100, 4400), 1.4);
        const gL = mkGain(0);
        scheduleAHR(gL.gain, tb, vol * tearK * (b === 0 ? 0.85 : 1.05), 0.002, 0.008, 0.045 + b * 0.035);
        srcL.connect(hpL).connect(gL).connect(slot.panner);
        srcL.onended = () => { try { srcL.disconnect(); hpL.disconnect(); gL.disconnect(); } catch (_) {} };
        srcL.start(tb, Math.random() * 0.4, 0.12);
      }
    }

    // LAYER B: Broadband Supersonic N-Wave Shockwave Crack (dist3D < 1250 m on ground bolts!)
    if (hasBolt && dist3D < 1250 && macroK < 0.65) {
      const closeK = Math.pow(1 - dist3D / 1250, 1.15) * (1 - macroK * 0.75);
      const srcC = ac.createBufferSource(); srcC.buffer = hissBuf;
      const crackFreq = clamp(Math.min(lerp(620, 2950, closeK), camFrame.airLPF * 0.85), 480, 3200);
      const crackBP = mkFilter('bandpass', crackFreq, 0.68);
      const crackG = mkGain(0);
      const cVol = vol * closeK * (cls === 2 ? 1.25 : 1.05);
      safeSetValue(crackG.gain, MIN_EXP, tArr);
      safeLinearRamp(crackG.gain, cVol, tArr + 0.003);
      safeExpRamp(crackG.gain, Math.max(MIN_EXP, cVol * 0.34), tArr + 0.065);
      safeExpRamp(crackG.gain, MIN_EXP, tArr + 0.44);
      srcC.connect(crackBP).connect(crackG).connect(slot.panner);
      srcC.onended = () => { try { srcC.disconnect(); crackBP.disconnect(); crackG.disconnect(); } catch (_) {} };
      srcC.start(tArr, Math.random() * 0.4, 0.50);
    }

    // LAYER C: REAL Field-Recorded Thunder Body (5 authentic recordings via Fisher-Yates anti-repeat bag; falls back to procedural if decoding)
    const realThunderKey = (hasBolt && isClose)
      ? realThunderCloseBag.next()
      : (isMid && (hasBolt || cls >= 1))
      ? realThunderMidBag.next()
      : realThunderFarBag.next();
    const usedRealThunder = sampleBank && realThunderKey && sampleBank.playSampleOneShot(realThunderKey, slot.panner, now, {
      startAt: tArr,
      gain: vol * 1.16,
      rate: clamp(lerp(1.06, 0.78, clamp(dist3D / 2400, 0, 1)), 0.72, 1.12),
      rateJitter: 0.06,
      lpFreq: bodyCut,
      hpFreq: 24,
      attack: (hasBolt && isClose) ? 0.012 : (hasBolt ? 0.055 : 0.18),
      release: 0.85,
      maxDur: 8.8,
    });

    if (!usedRealThunder) {
      const src = ac.createBufferSource(); src.buffer = tBuf;
      src.playbackRate.value = clamp(lerp(1.12, 0.74, clamp(dist3D / 2400, 0, 1)) + (Math.random() - 0.5) * 0.14, 0.66, 1.22);
      const lp = mkFilter('lowpass', bodyCut, 0.72);
      const bodyShelf = mkFilter('lowshelf', 145, 0.7);
      if (bodyShelf.gain) bodyShelf.gain.value = lerp(5.5, 2.5, clamp(dist3D / 2200, 0, 1));
      const g = mkGain(0);
      const atkT = (hasBolt && isClose) ? 0.018 : (hasBolt ? 0.065 : 0.24);
      scheduleAHR(g.gain, tArr, vol * 0.88, atkT, 0.22, Math.max(1.2, dur - atkT - 0.24));
      src.connect(lp).connect(bodyShelf).connect(g).connect(slot.panner);
      src.onended = () => { try { src.disconnect(); lp.disconnect(); bodyShelf.disconnect(); g.disconnect(); } catch (_) {} };
      src.start(tArr, 0, Math.min(tBuf.duration - 0.03, dur));
    }

    // LAYER D: Dual-Harmonic Seismic Sub-Bass Pressure Wave (chest-thumping 26..72 Hz drop!)
    const subDur = lerp(1.65, 2.65, clamp(dist3D / 2000, 0, 1));
    const sub1 = ac.createOscillator();
    const sub2 = ac.createOscillator();
    const subLP = mkFilter('lowpass', 110, 0.8);
    const subG = mkGain(0);
    sub1.type = 'sine';
    sub2.type = 'triangle';
    const fStart = cls === 2 ? 74 : (hasBolt ? 60 : 48);
    const fEnd   = cls === 2 ? 24 : 26;
    safeSetValue(sub1.frequency, fStart, tArr);
    safeExpRamp(sub1.frequency, fEnd, tArr + subDur * 0.85);
    safeSetValue(sub2.frequency, fStart * 1.48, tArr);
    safeExpRamp(sub2.frequency, fEnd * 1.35, tArr + subDur * 0.72);
    const s2G = mkGain(0.32);
    scheduleAHR(subG.gain, tArr, vol * (cls === 2 ? 0.62 : 0.48), hasBolt ? 0.030 : 0.18, 0.14, subDur - 0.18);
    sub1.connect(subLP);
    sub2.connect(s2G).connect(subLP);
    subLP.connect(subG).connect(slot.panner);
    sub1.onended = () => { try { sub1.disconnect(); sub2.disconnect(); s2G.disconnect(); subLP.disconnect(); subG.disconnect(); } catch (_) {} };
    sub1.start(tArr); sub2.start(tArr);
    sub1.stop(tArr + subDur + 0.08); sub2.stop(tArr + subDur + 0.08);
  }

  // ==================== ANTI-BURST EVENT TIMERS & PERSISTENT TRACKERS ====================
  let nextKaiHornAt = 0, kaiArmed = false;
  let lastStationChimeAt = -10;
  let nextStationPaAt = 0;
  let nextHonkAt = 0, honkArmed = false;
  let nextSqueakAt = 0, squeakArmed = false;
  let nextBirdEntAt = 0;
  let lastHalteChimeAt = -10;
  let lastTapSeq = 0;
  const _prevDwellIds = new Set();
  const _curDwellIds = new Set();
  const _evCounters = { arrive: 0, departWarn: 0, departHorn: 0, xingBell: 0, tjTapsFired: 0, railClacks: 0, thunders: 0, stationPaIndo: 0, construction: 0 };
  const _activeEmitters = [];

  function rearmTimers(now) {
    kaiArmed = honkArmed = squeakArmed = false;
    nextKaiHornAt   = now + 4.5 + Math.random() * 4.5;
    nextStationPaAt = now + 8.0 + Math.random() * 8.0;
    nextHonkAt      = now + 2.4 + Math.random() * 3.0;
    nextSqueakAt    = now + 4.0 + Math.random() * 4.5;
    nextBirdEntAt   = now + 6.0 + Math.random() * 6.0;
    nextConstrAt    = now + 4.0 + Math.random() * 4.0;
    const tb = ctx.state?.TJ_TAP_EVENTS;
    if (tb) lastTapSeq = tb.seq || 0;
  }

  let _activeStats = {
    jets: 0, helis: 0, trains: 0, vehs: 0, ctxMicro: 0,
    xingActive: 0, depotActive: 0,
    nearestJetDist: 9999, nearestHeliDist: 9999, nearestTrainDist: 9999,
    heliVis0: 0, heliVis1: 0, heliVis2: 0,
    heliCountTotal: 0,
    events: { ..._evCounters },
  };

  function isNearTrainStop(T, distM) {
    const stops = T.c?.stops;
    if (!stops || !stops.length) return false;
    for (let i = 0; i < stops.length; i++) {
      const ds = (stops[i] - T.h) * T.dir;
      if (ds > -8 && ds < distM) return true;
    }
    return false;
  }

  // ==================== REAL-TIME ~28Hz FRUSTUM-GATED 3D ENTITY ENGINE ====================
  function update(ctxLive, camFrame, scan, state, dt, t, now) {
    const tc = 0.055;
    _activeEmitters.length = 0;
    const { AIR_JETS, AIR_HELIS, TRAINS, RAIL_STATIONS, BIRDS, U } = ctxLive;
    const {
      celK, rightX, rightZ, fwdX, fwdZ,
      skyK, corridorK, microK, groundPresence, airLPF,
      heliZoomGate, jetZoomGate, trainZoomGate,
    } = camFrame;
    const {
      pagiK, siangK, soreK, diniHariK,
      macetK, rushK, cfdK, greenK, canyonH, rainLocal, wetK,
    } = state;

    const inCel = U.uCel.value > 0.65;
    const celMute = inCel ? 0 : (1 - celK * 0.35);
    const isNight = diniHariK > 0.4 || state.nightK > 0.55;
    const dryOk = (rainLocal || 0) < 0.35;
    const humidK = clamp(0.42 + (wetK || 0) * 0.48 + (rainLocal || 0) * 0.25, 0.35, 1.0);

    const recordEmitter = (em) => {
      if (_activeEmitters.length < 18) _activeEmitters.push(em);
    };

    // 0) Keep active 3D thunder panners smoothly camera-tracked during travel delay & tail
    for (let i = 0; i < thunderSlots.length; i++) {
      const ts = thunderSlots[i];
      if (!ts.active) continue;
      if (now >= ts.endAt) { ts.active = false; continue; }
      const prT = frustum.projectEntity(ts.fx, ts.fy, ts.fz, camFrame, 120, 2.5);
      setPannerCoords(ts.panner, prT.hrtfX, clamp(prT.hrtfY + 2.5, -2, 9), prT.hrtfZ, now, 0.08);
    }

    // ----- 1) 2 COMMERCIAL AIRLINERS (CAMERA-RAY DOPPLER + 5 AIRLINE TIMBRES + ZOOM GATE) -----
    const jetCands = [];
    let nearestJetDist = 9999;
    if (!inCel && jetZoomGate > 0.02 && AIR_JETS && AIR_JETS.length) {
      for (let i = 0; i < AIR_JETS.length; i++) {
        const j = AIR_JETS[i];
        const jVis = j ? clamp(j.visFade ?? j.fade ?? 1, 0, 1) : 0;
        if (!j || jVis < 0.03) continue;
        const pr = frustum.projectEntity(j.x, j.y, j.z, camFrame, 42, 1.15, {});
        if (pr.rayDist < nearestJetDist) nearestJetDist = pr.rayDist;
        if (pr.frustumVis > 0.005) {
          jetCands.push({ idx: i, j, jVis, pr, score: pr.frustumVis * pr.focusW * jVis / (1 + pr.dist3D * 0.0015) });
        }
      }
      jetCands.sort((a, b) => b.score - a.score);
    }
    const jetSlots = assignStickySlotsFSM(jetVoices, jetCands.slice(0, 2), c => c.idx, 'jetIdx', now);
    let activeJets = 0;

    for (let vi = 0; vi < jetVoices.length; vi++) {
      const v = jetVoices[vi];
      const item = jetSlots[vi];
      if (!item || item.pr.frustumVis <= 0.005) {
        safeSetTarget(v.outG.gain, 0, now, 0.06);
        v.jetDeck?.setGain(0, now, 0.06);
        continue;
      }
      activeJets++;
      const { j, jVis, pr } = item;
      const prof = JET_PROFILES[(j.liv || 0) % JET_PROFILES.length];
      const spd = j.v || 52;
      const vx = Math.cos(j.ang) * spd, vz = Math.sin(j.ang) * spd;
      const vRight = vx * rightX + vz * rightZ;
      const vDepth = -(vx * fwdX + vz * fwdZ);
      // Exact camera-ray radial velocity -> Doppler flips right as aircraft crosses screen center!
      const vRad = clamp(-(vRight * pr.rayRx + vDepth * pr.rayRz) / Math.max(35, pr.rayDist), -68, 68);
      const doppler = 343 / (343 - vRad * 1.65);

      setPannerCoords(v.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, v.justAcquired ? 0 : tc);
      const prox = computeAttenuation(pr.dist3D, 'elevated_aviation', 360, 2600);
      const gain = pr.frustumVis * pr.focusW * prox * jVis * jetZoomGate * 0.58 * celMute;
      if (gain > 0.26) director?.pulseHeroDuck(clamp(gain * 0.72, 0.18, 0.40));

      // Asymmetric Approach -> Overhead -> Recede spectral evolution
      const approachK = smoothstep(-28, 34, vRad);
      const recedeK = 1 - approachK;

      const lloydDt = clamp(0.0020 + (pr.rayDist / 900) * 0.022, 0.0020, 0.028);
      safeSetTarget(v.lloydDelay.delayTime, lloydDt, now, 0.045);
      safeSetTarget(v.lloydInv.gain, -clamp(0.28 + prox * 0.26, 0.24, 0.54), now, tc);

      const distCut = computeAirAbsorptionHz(pr.dist3D, humidK, 6200);
      const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 950, 0, 1), 0, canyonH, isNight);
      safeSetTarget(v.outG.gain, gain, now, tc);
      safeSetTarget(v.airLP.frequency, clamp(Math.min(distCut, airLPF * 1.15), 420, 6400), now, tc);
      safeSetTarget(v.revS.gain, revAmt, now, 0.14);

      recordEmitter({
        id: `jet:${item.idx}`, type: 'jet', label: prof.name,
        worldPos: [Math.round(j.x), Math.round(j.y), Math.round(j.z)],
        velocity: [+(vx).toFixed(1), 0, +(vz).toFixed(1)],
        dist3D: Math.round(pr.dist3D),
        hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
        doppler: +doppler.toFixed(3), occlusion: 0, reverbSend: +revAmt.toFixed(2),
        gain: +gain.toFixed(3), attenuationModel: 'elevated_aviation', lifecycle: v.slotState,
      });

      const jetRealOn = v.jetDeck && v.jetDeck.isReady();
      if (v.jetDeck) {
        v.jetDeck.setRate(clamp(doppler * (0.94 + ((j.liv || 0) % 3) * 0.045), 0.72, 1.38), now, tc);
        v.jetDeck.setGain(jetRealOn ? (1.25 + recedeK * 0.45) : 0, now, tc);
      }
      const jetSynScale = (v.jetDeck && v.jetDeck.isPlaying()) ? 0.28 : 1.0;

      safeSetTarget(v.coreLP.frequency, clamp((prof.coreF + recedeK * 95) * doppler, 130, 420), now, tc);
      safeSetTarget(v.coreG.gain, (2.6 + recedeK * 1.6) * jetSynScale, now, tc);
      safeSetTarget(v.roarBP.frequency, clamp((prof.roarF + recedeK * 240) * doppler, 360, 1350), now, tc);
      safeSetTarget(v.roarPre.gain, 2.9 * jetSynScale, now, tc);

      const fFan = clamp(prof.fanF * doppler, 640, 2100);
      safeSetTarget(v.fan1.frequency, fFan, now, tc);
      safeSetTarget(v.fan2.frequency, fFan * prof.fanRatio, now, tc);
      safeSetTarget(v.fanBP.frequency, fFan, now, tc);
      safeSetTarget(v.fanBP.Q, prof.fanQ, now, 0.10);
      safeSetTarget(v.fanG.gain, (0.06 + 0.28 * approachK) * prof.fanMul * clamp(prox * 1.35, 0.08, 1.0) * lerp(0.55, 1.0, jetSynScale), now, tc);
    }

    // ----- 2) 2-VOICE MULTI-PROFILE BVI HELICOPTERS (HARD ZERO AT MACRO, SUBTLE OVERHEAD AT MICRO!) -----
    const heliCands = [];
    let nearestHeliDist = 9999;
    const heliVis = [0, 0, 0];
    if (!inCel && heliZoomGate > 0.005 && AIR_HELIS && AIR_HELIS.length) {
      for (let i = 0; i < AIR_HELIS.length; i++) {
        const h = AIR_HELIS[i];
        if (!h) continue;
        const a = t * h.w + h.ph;
        const hx = h.x ?? (h.cx + Math.cos(a) * h.rx);
        const hz = h.z ?? (h.cz + Math.sin(a) * h.rz);
        const hy = h.yCur ?? h.y;
        const pr = frustum.projectEntity(hx, hy, hz, camFrame, 22, 1.05, {});
        if (pr.rayDist < nearestHeliDist) nearestHeliDist = pr.rayDist;
        heliVis[i] = +pr.frustumVis.toFixed(3);
        // Fixed world camera-ray distance cap (680m), NEVER scaled by vh!
        if (pr.frustumVis > 0.005 && pr.rayDist < 680) {
          heliCands.push({ idx: i, h, a, pr, score: pr.frustumVis * pr.focusW / (1 + pr.dist3D * 0.003) });
        }
      }
      heliCands.sort((a, b) => b.score - a.score);
    }
    const heliSlots = assignStickySlotsFSM(heliVoices, heliCands.slice(0, 2), c => c.idx, 'heliIdx', now);
    let activeHelis = 0;

    for (let hi = 0; hi < 2; hi++) {
      const v = heliVoices[hi];
      const item = heliSlots[hi];
      if (!item || item.pr.frustumVis <= 0.005 || heliZoomGate <= 0.005) {
        safeSetTarget(v.outG.gain, 0, now, 0.055);
        safeSetTarget(v.turbG.gain, 0, now, 0.055);
        v.heliDeck?.setGain(0, now, 0.055);
        safeSetTarget(workletNode?.parameters.get(`heliActive${hi}`), 0, now, 0.05);
        continue;
      }
      activeHelis++;
      const { h, a, pr } = item;
      const profIdx = (h.heliType != null ? h.heliType : (h.liv || 0)) % HELI_PROFILES.length;
      const prof = HELI_PROFILES[profIdx];

      const hvx = -Math.sin(a) * h.rx * h.w;
      const hvz = Math.cos(a) * h.rz * h.w;
      const vRight = hvx * rightX + hvz * rightZ;
      const vDepth = -(hvx * fwdX + hvz * fwdZ);
      const vRad = clamp(-(vRight * pr.rayRx + vDepth * pr.rayRz) / Math.max(25, pr.rayDist), -48, 48);
      const doppler = 343 / (343 - vRad * 1.55);
      const approachK = smoothstep(-22, 24, vRad);

      const prox = computeAttenuation(pr.dist3D, 'elevated_aviation', 225, 1150);
      setPannerCoords(v.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, v.justAcquired ? 0 : tc);

      const gain = pr.frustumVis * pr.focusW * prox * heliZoomGate * prof.gainMul * 0.62 * celMute;
      if (gain > 0.30) director?.pulseHeroDuck(clamp(gain * 0.60, 0.16, 0.36));

      const distCut = computeAirAbsorptionHz(pr.dist3D, humidK, 4800);
      const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 650, 0, 1), 0, canyonH, isNight);
      safeSetTarget(v.outG.gain, gain, now, tc);
      safeSetTarget(v.airLP.frequency, clamp(Math.min(distCut, airLPF * 1.05), 420, 4800), now, tc);
      safeSetTarget(v.revS.gain, revAmt, now, 0.14);

      const hxW = h.x ?? (h.cx + Math.cos(a) * h.rx);
      const hzW = h.z ?? (h.cz + Math.sin(a) * h.rz);
      recordEmitter({
        id: `heli:${item.idx}`, type: 'helicopter', label: prof.name,
        worldPos: [Math.round(hxW), Math.round(h.yCur ?? h.y), Math.round(hzW)],
        velocity: [+hvx.toFixed(1), 0, +hvz.toFixed(1)],
        dist3D: Math.round(pr.dist3D),
        hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
        doppler: +doppler.toFixed(3), occlusion: 0, reverbSend: +revAmt.toFixed(2),
        gain: +gain.toFixed(3), attenuationModel: 'elevated_aviation', lifecycle: v.slotState,
      });

      const bpf = clamp(prof.baseBpf * doppler, 6.2, 22);
      safeSetTarget(workletNode?.parameters.get(`heliFreq${hi}`), bpf, now, tc);
      safeSetTarget(workletNode?.parameters.get(`heliActive${hi}`), pr.frustumVis * heliZoomGate, now, 0.055);
      safeSetValue(workletNode?.parameters.get(`heliProfile${hi}`), profIdx, now);
      safeSetTarget(workletNode?.parameters.get(`heliApp${hi}`), approachK, now, 0.08);
      if (v.fbLfo) safeSetTarget(v.fbLfo.frequency, bpf, now, tc);

      if (v.heliDeck) {
        v.heliDeck.setKeys(profIdx === 2 ? HELI_HEAVY_KEYS : HELI_LIGHT_KEYS, now);
        v.heliDeck.setRate(clamp(doppler * (profIdx === 2 ? 0.96 : 1.04), 0.72, 1.35), now, tc);
        v.heliDeck.setGain(v.heliDeck.isReady() ? (1.35 * (0.80 + 0.35 * approachK)) : 0, now, tc);
      }
      const heliSynScale = (v.heliDeck && v.heliDeck.isPlaying()) ? 0.42 : 1.0;
      safeSetTarget(v.bviGain.gain, 1.30 * heliSynScale, now, tc);

      const fTurb = clamp(prof.turbF * doppler, 1050, 2600);
      safeSetTarget(v.turbOsc.frequency, fTurb, now, tc);
      safeSetTarget(v.turbBP.frequency, fTurb, now, tc);
      safeSetTarget(v.turbG.gain, 0.072 * clamp(prox * 1.2, 0.08, 1.0) * pr.frustumVis * (0.65 + 0.45 * approachK) * lerp(0.55, 1.0, heliSynScale), now, tc);
    }

    // ----- 3) 3-VOICE TRAINS (5-SERVICE REALISM: KRL / MRT / LRT JABODEBEK / ARS / KAI DIESEL + LIVE STATION & JPL) -----
    const trCands = [];
    let nearestTrainDist = 9999;

    if (!inCel && trainZoomGate > 0.005 && TRAINS && TRAINS.length) {
      for (let i = 0; i < TRAINS.length; i++) {
        const T = TRAINS[i];
        if (!T || T.idle > 0 || !T.c?.pl) continue;
        const proj = frustum.projectConsistClosest(T, camFrame, T.carPitch || TRAINS.PITCH || 20.5);
        const pr = proj.pr;
        if (pr.rayDist < nearestTrainDist) nearestTrainDist = pr.rayDist;
        if (pr.frustumVis > 0.005 && pr.rayDist < 560) {
          trCands.push({ T, ...proj });
        }
      }
      trCands.sort((a, b) => b.score - a.score);
    }

    const trSlots = assignStickySlotsFSM(trainVoices, trCands.slice(0, 3), c => c.T.id, 'trainId', now);
    let activeTrains = 0;
    let anyKaiEligible = false;

    for (let vi = 0; vi < trainVoices.length; vi++) {
      const v = trainVoices[vi];
      const item = trSlots[vi];
      if (!item || item.pr.frustumVis <= 0.005 || trainZoomGate <= 0.005) {
        safeSetTarget(v.outG.gain, 0, now, 0.06);
        v.railDeck?.setGain(0, now, 0.06);
        if (vi < 2) safeSetTarget(workletNode?.parameters.get(`trainSpd${vi}`), 0, now, 0.06);
        continue;
      }
      activeTrains++;
      const { T, pr, wx, wy, wz, dirX, dirZ, curvature } = item;
      const spd = Math.max(0, T.v || 0);
      const spdN = clamp(spd / 16.5, 0, 1.25);
      const dwell = Math.max(0, T.dwell || 0);
      const doorOpen = clamp(T.doorOpen || 0, 0, 1);
      const isKAI = !!T.isKAI;
      const isMRT = !!T.isMRT;
      const isLRT = !!T.isLRT;
      const isARS = !!T.isARS;
      const svc = T.service || (isLRT ? 'lrt' : isMRT ? 'mrt' : isARS ? 'ars' : isKAI ? 'kai' : 'krl');
      const isElev = !!(T.c.isElev || isLRT || (wy > 4.5));
      const isCwrWelded = isMRT || isLRT;
      const moving = spd > 0.30;

      // Persistent per-train FSM state keyed strictly by T.id (NEVER recycled with slot!)
      let st = trainStateMap.get(T.id);
      if (!st) {
        st = {
          prevDwell: dwell,
          prevV: spd,
          prevDoorOpen: doorOpen,
          departWarnFired: dwell > 0 && dwell <= 2.4,
          departHornFired: dwell > 0 && dwell <= 0.85,
          approachBrakeFired: false,
          paFiredForStop: false,
          clackPhase: Math.random(),
          // Physical rail bar / bogie joint spacing: CWR welded 25m (MRT/LRT) vs 12.5m jointed ballast track (KRL/KAI)
          jointSpan: isCwrWelded ? 25.0 : 12.5,
        };
        trainStateMap.set(T.id, st);
      }

      const trainAcc = (spd - st.prevV) / Math.max(0.015, dt || 0.036);
      const occProfile = isElev ? 'elevated_open' : 'rail_track';
      const occ = frustum.sampleBuildingOcclusion(wx, wy, wz, camFrame, occProfile);
      setPannerCoords(v.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, v.justAcquired ? 0 : tc);

      const vRight = dirX * rightX + dirZ * rightZ;
      const vDepth = -(dirX * fwdX + dirZ * fwdZ);
      const vRad = clamp(-(vRight * pr.rayRx + vDepth * pr.rayRz) / Math.max(18, pr.rayDist) * spd, -28, 28);
      const doppler = 343 / (343 - vRad * 1.28);

      // Cylindrical line-corridor attenuation for multi-car train consist (realistic corridor projection!)
      const prox = computeAttenuation(pr.dist3D, 'line_corridor', 142, 680);
      // MRT underground portal damping (north of Senayan ramp) vs open viaduct
      const portalMuffle = (isMRT && wy < 4.2) ? smoothstep(1.2, 4.2, wy) : 1.0;
      const distCut = computeAirAbsorptionHz(pr.dist3D, humidK, 10800);
      const airCut = clamp(Math.min(distCut, airLPF * 1.15) * (1 - occ * 0.42) * lerp(0.32, 1.0, portalMuffle), 420, 11200);

      const baseVol = clamp(
        pr.frustumVis * pr.focusW * prox * trainZoomGate
        * (moving ? (0.38 + 0.52 * spdN) : 0.24)
        * lerp(0.42, 1.0, portalMuffle) * celMute,
        0, 0.96
      );
      if (moving && baseVol > 0.24) director?.pulseHeroDuck(clamp((baseVol - 0.18) * 0.78, 0.16, 0.46));

      const spaceBoost = (dwell > 0 || (isMRT && wy < 4.2)) ? 0.55 : isElev ? 0.15 : 0;
      const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 360, 0, 1), occ, canyonH, isNight, spaceBoost);
      safeSetTarget(v.outG.gain, baseVol, now, tc);
      safeSetTarget(v.airLP.frequency, airCut, now, tc);
      safeSetTarget(v.revS.gain, revAmt, now, 0.14);

      recordEmitter({
        id: `train:${T.id}`, type: `train_${svc}`, label: `${svc.toUpperCase()} #${T.id}${T.stopInfo ? ' @' + T.stopInfo.name : ''}`,
        worldPos: [Math.round(wx), Math.round(wy), Math.round(wz)],
        velocity: [+(dirX * spd).toFixed(1), 0, +(dirZ * spd).toFixed(1)],
        dist3D: Math.round(pr.dist3D),
        hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
        doppler: +doppler.toFixed(3), occlusion: +occ.toFixed(2), reverbSend: +revAmt.toFixed(2),
        gain: +baseVol.toFixed(3), attenuationModel: 'line_corridor',
        lifecycle: dwell > 0 ? `DWELL(${dwell.toFixed(1)}s)` : trainAcc > 0.35 ? 'ACCEL' : trainAcc < -0.35 ? 'BRAKE' : 'CRUISE',
      });

      // 5-service trackside rolling selection & spectral shaping
      const smoothScale = isLRT ? 0.78 : isMRT ? 0.82 : isARS ? 0.88 : 1.0;
      if (v.railDeck) {
        const wantKeys = (isMRT || isLRT)
          ? MRT_RAIL_KEYS
          : isKAI
          ? (moving ? KAI_MOVE_KEYS : KAI_IDLE_KEYS)
          : (isElev ? KRL_ELEV_KEYS : KRL_RAIL_KEYS);
        v.railDeck.setKeys(wantKeys, now);
        const railRate = moving
          ? clamp((0.72 + spdN * 0.54 + (isLRT ? 0.06 : 0)) * doppler, 0.62, 1.48)
          : 0.94;
        v.railDeck.setRate(railRate, now, tc);
        const realRailGain = moving
          ? ((1.15 + 1.45 * spdN) * smoothScale)
          : (isKAI ? 0.54 : 0);
        v.railDeck.setGain(v.railDeck.isReady() ? realRailGain : 0, now, tc);
        const deckLpBase = isLRT ? 6200 : isElev ? 6800 : 8200;
        safeSetTarget(v.railDeckLP.frequency, clamp(deckLpBase * (0.68 + 0.42 * spdN), 1800, 10200), now, tc);
      }

      const realRailLive = !!(v.railDeck && v.railDeck.isPlaying());
      const synRollScale = realRailLive ? 0.30 : 0.90;
      const synHissScale = realRailLive ? 0.22 : 0.60;

      // LRT Jabodebek hollow concrete U-girder resonance (105..190 Hz) vs steel viaduct vs ballast ground
      const rollCenter = isLRT ? (108 + spdN * 140) : (isElev ? 135 : 195) + spdN * 220;
      safeSetTarget(v.rollBP.frequency, rollCenter, now, tc);
      safeSetTarget(v.rollG.gain, moving ? ((2.2 + 2.6 * spdN) * smoothScale * synRollScale) : 0.05, now, tc);
      safeSetTarget(v.railHissBP.frequency, (isLRT ? 1850 : 1550) + spdN * 1150, now, tc);
      // LRT uses 750V DC third-rail (no overhead pantograph wire hiss!)
      const hissMul = isLRT ? 0.52 : smoothScale;
      safeSetTarget(v.railHissG.gain, moving ? ((1.0 + 1.5 * spdN) * hissMul * synHissScale) : 0.01, now, tc);
      const viaductRes = isLRT ? 2.45 : isElev ? 1.85 : 0;
      safeSetTarget(v.viaductG.gain, (moving && viaductRes > 0) ? (viaductRes * spdN * smoothScale) : 0, now, tc);

      // Curvature + speed-coupled flange squeal (sharper on tight steel curves & LRT/KRL bends)
      const squealThresh = isLRT ? 0.16 : isMRT ? 0.26 : 0.18;
      const squealK = (moving && spd > 2.8 && curvature > squealThresh)
        ? clamp((curvature - squealThresh) * 1.55, 0, 1) * clamp(spdN, 0.22, 1.05) * (isMRT ? 0.45 : isLRT ? 0.75 : 1.0)
        : 0;
      safeSetTarget(v.squealBP.frequency, clamp(((isLRT ? 3150 : 2800) + curvature * 720) * doppler, 2200, 4200), now, 0.08);
      safeSetTarget(v.squealG.gain, squealK * 0.46, now, 0.08);

      // Dwelling rooftop AC / blower hum (alive at station platforms)
      safeSetTarget(v.idleG.gain, (!moving && !isKAI) ? 0.46 : (moving ? 0.10 : 0.12), now, 0.10);

      // Traction motor / diesel prime mover modulated by REAL simulation acceleration (`trainAcc`)!
      const accLoad = clamp(1.0 + clamp(trainAcc * 0.45, -0.35, 0.65), 0.65, 1.65);
      if (isKAI) {
        safeSetTarget(v.invG.gain, 0, now, tc);
        if (vi < 2) safeSetTarget(workletNode?.parameters.get(`trainSpd${vi}`), 0, now, 0.07);
        const notchBoost = clamp(Math.max(0, trainAcc) * 0.40, 0, 0.55);
        safeSetTarget(v.dslOsc.frequency, (42 + spdN * 36 + notchBoost * 16) * doppler, now, tc);
        safeSetTarget(v.dslSub.frequency, (30 + spdN * 22 + notchBoost * 10) * doppler, now, tc);
        safeSetTarget(v.dslG.gain, moving ? ((0.48 + 0.38 * spdN) * accLoad) : 0.44, now, tc);

        if (vi === 0 && moving && pr.frustumVis > 0.30) {
          anyKaiEligible = true;
          if (!kaiArmed) {
            kaiArmed = true;
            nextKaiHornAt = Math.max(nextKaiHornAt, now + 3.0 + Math.random() * 4.0);
          } else if (now >= nextKaiHornAt) {
            const hVol = clamp(pr.frustumVis * prox * trainZoomGate * (diniHariK > 0.4 ? 0.28 : 0.22), 0.05, 0.28);
            triggerTrainDepartHorn(pr, now, hVol, false, true, airCut, canyonH, isNight);
            nextKaiHornAt = now + (diniHariK > 0.4 ? 18 : 26) + Math.random() * 18;
          }
        }
      } else {
        safeSetTarget(v.dslG.gain, 0, now, tc);
        const invEnv = moving ? (smoothstep(0.22, 1.8, spd) * (1 - smoothstep(14.5, 22, spd) * 0.36) * accLoad) : 0;
        const modernElectric = isMRT || isLRT || isARS;
        if (vi < 2 && vvvfSplit) {
          safeSetTarget(workletNode?.parameters.get(`trainSpd${vi}`), spd, now, tc);
          safeSetTarget(workletNode?.parameters.get(`trainDop${vi}`), clamp(doppler, 0.72, 1.32), now, tc);
          safeSetValue(workletNode?.parameters.get(`trainMode${vi}`), modernElectric ? 1 : 0, now);
          const fBase = isLRT ? (960 + spdN * 1080) : isMRT ? (820 + spdN * 980) : isARS ? (640 + spdN * 920) : (380 + spdN * 820);
          safeSetTarget(v.invBP.frequency, clamp(fBase * doppler, 260, 3100), now, tc);
          safeSetTarget(v.invG.gain, invEnv * (isLRT ? 0.46 : isMRT ? 0.50 : isARS ? 0.54 : 0.64), now, tc);
        } else if (v.invOsc1) {
          const fInv = (modernElectric ? (440 + spdN * 560) : (195 + spdN * 420)) * doppler;
          safeSetTarget(v.invOsc1.frequency, fInv, now, tc);
          safeSetTarget(v.invOsc2.frequency, fInv * (isLRT ? 1.33 : 1.5), now, tc);
          safeSetTarget(v.invBP.frequency, clamp(fInv * 1.25, 220, 2100), now, tc);
          safeSetTarget(v.invG.gain, invEnv * 0.38, now, tc);
        }
      }

      // ---- PER-TRAIN STATION & DOOR LIFECYCLE FSM (BOUND TO LIVE T.dwell + T.doorOpen + T.stopInfo!) ----
      const evBaseVol = clamp(pr.frustumVis * prox * trainZoomGate * celMute, 0.04, 1.15);

      // 1) APPROACH braking squeal when decelerating hard into a station stop
      if (dwell <= 0 && spd > 1.2 && trainAcc < -0.45 && !st.approachBrakeFired && pr.frustumVis > 0.22 && isNearTrainStop(T, 90)) {
        st.approachBrakeFired = true;
        triggerTrainBrakeSqueal(pr, now, clamp(evBaseVol * 0.24, 0.03, 0.24), isMRT || isLRT, canyonH, isNight);
      }

      // 2) ARRIVE at station (dwell just started)
      if (st.prevDwell <= 0 && dwell > 0) {
        st.departWarnFired = false;
        st.departHornFired = false;
        st.approachBrakeFired = false;
        st.paFiredForStop = false;
        if (pr.frustumVis > 0.20) {
          triggerStationArrival(pr, now, clamp(evBaseVol * 0.32, 0.04, 0.30), isMRT || isLRT, isKAI, pr.dist3D < 240, canyonH, isNight);
        }
      }

      // 2b) DOOR OPEN -> genuine Indonesian KAI/KRL station PA at major Jakarta stations!
      if (dwell > 4.5 && st.prevDoorOpen < 0.15 && doorOpen >= 0.15 && !st.paFiredForStop && pr.frustumVis > 0.24 && pr.dist3D < 220 && diniHariK < 0.55) {
        st.paFiredForStop = true;
        if (isKAI || !isMRT) {
          if (triggerIndonesianStationPa(pr, now, clamp(evBaseVol * 0.18, 0.03, 0.14), canyonH, isNight)) {
            _evCounters.stationPaIndo++;
          }
        }
      }

      // 3) DOOR CLOSING / DEPART_WARN (bound directly to live doorOpen closing OR dwell <= 2.4s)
      const doorClosing = (st.prevDoorOpen > 0.90 && doorOpen <= 0.90 && dwell < (T.dwellTotal || 14) * 0.5);
      if (dwell > 0 && (doorClosing || dwell <= 2.4) && !st.departWarnFired && pr.frustumVis > 0.20) {
        st.departWarnFired = true;
        triggerTrainDoorWarn(pr, now, clamp(evBaseVol * 0.32, 0.04, 0.28), isMRT || isLRT, isKAI, canyonH, isNight);
      }

      // 4) DEPART_HORN (~0.85s before rolling out): KRL commuter horn / KAI Semboyan 35 / MRT-LRT departure horn
      if (dwell > 0 && dwell <= 0.85 && !st.departHornFired && pr.frustumVis > 0.18) {
        st.departHornFired = true;
        triggerTrainDepartHorn(pr, now, clamp(evBaseVol * 0.30, 0.05, 0.30), isMRT || isLRT, isKAI, airCut, canyonH, isNight);
      }

      // 5) ACCEL pull-away reset
      if (st.prevDwell > 0 && dwell <= 0) {
        st.departWarnFired = false;
        st.departHornFired = false;
        st.approachBrakeFired = false;
        st.paFiredForStop = false;
      }

      st.prevDwell = dwell;
      st.prevV = spd;
      st.prevDoorOpen = doorOpen;

      // Speed & physical rail-bar / bogie-spacing synced rail-joint impacts!
      if (moving && spd > 1.3 && pr.frustumVis > 0.18 && pr.dist3D < 280) {
        // Real track physics: 12.5m rail bars for ground KRL/KAI (double bogie hit per joint), 25m CWR expansion joints for MRT/LRT
        const barLen = isCwrWelded ? 25.0 : 12.5;
        st.clackPhase += (spd * dt) / Math.max(6, st.jointSpan || barLen);
        if (st.clackPhase >= 1) {
          st.clackPhase -= Math.floor(st.clackPhase);
          st.jointSpan = barLen * (0.94 + Math.random() * 0.12);
          const jKey = realRailJointBag.next();
          const jGain = clamp(baseVol * (isCwrWelded ? 0.26 : 0.62) * clamp(0.45 + spdN * 0.65, 0.4, 1.15), 0.04, 0.58);
          const playedRealJoint = sampleBank && jKey && sampleBank.getBuffer(jKey) && (() => {
            if (director && !director.tryAcquire('bogie_clack', now, 0.11, 'normal')) return true;
            const panner = leaseTrainEvent(pr, revAmt, 0.56, now);
            if (!panner) return true;
            _evCounters.railClacks++;
            return sampleBank.playSampleOneShot(jKey, panner, now, {
              gain: jGain,
              rate: clamp((0.76 + spdN * 0.42) * doppler, 0.70, 1.28),
              rateJitter: 0.05,
              lpFreq: clamp(airCut * 0.60, 480, 1750),
              hpFreq: 42,
              attack: 0.012,
              release: 0.16,
              maxDur: 0.50,
            });
          })();
          if (!playedRealJoint && !realRailLive) {
            const nearStp = isNearTrainStop(T, 165);
            const clVol = clamp(evBaseVol * (isCwrWelded ? 0.14 : 0.28) * clamp(0.32 + spdN * 0.72, 0.28, 1.0), 0.03, 0.30);
            triggerBogieCascade(pr, now, clVol, spd, isElev, isCwrWelded, nearStp, canyonH, isNight);
          }
        }
      }
    }
    if (!anyKaiEligible) kaiArmed = false;

    // ----- 3b) LIVE RAILWAY LEVEL CROSSING BELLS (BOUND DIRECTLY TO rail-crossings.js jpl.warn / jpl.closed!) -----
    let xingActive = 0;
    const liveJpls = ctxLive.railCrossings?.jpls || ctxLive.WORLD_ANCHORS?.railCrossings || [];
    if (!inCel && liveJpls.length && corridorK > 0.36) {
      for (let i = 0; i < liveJpls.length; i++) {
        const jpl = liveJpls[i];
        if (!jpl || (!jpl.warn && !jpl.closed)) continue;
        const pr = frustum.projectEntity(jpl.x, 2.2, jpl.z, camFrame, 14, 1.05);
        if (pr.frustumVis < 0.24 || pr.dist3D > 230) continue;
        xingActive = 1;
        const prox = computeAttenuation(pr.dist3D, 'point_spherical', 65, 240);
        const occX = frustum.sampleBuildingOcclusion(jpl.x, 2.2, jpl.z, camFrame, 'street_corridor');
        const bVol = clamp(pr.frustumVis * prox * (1 - occX * 0.45) * corridorK * 0.24 * celMute, 0.03, 0.22);
        triggerCrossingBell(pr, now, bVol, canyonH, isNight);
        recordEmitter({
          id: `jpl:${i}`, type: 'rail_crossing', label: jpl.name || `JPL #${i}`,
          worldPos: [Math.round(jpl.x), 2, Math.round(jpl.z)],
          velocity: [0, 0, 0], dist3D: Math.round(pr.dist3D),
          hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
          doppler: 1.0, occlusion: +occX.toFixed(2),
          reverbSend: +frustum.computeReverbSend(clamp(pr.dist3D / 220, 0, 1), occX, canyonH, isNight).toFixed(2),
          gain: +bVol.toFixed(3), attenuationModel: 'point_spherical',
          lifecycle: jpl.closed ? 'CLOSED_WARN' : 'ARM_MOVING',
        });
        break;
      }
    }

    // ----- 3c) STATION PA CHIMES & DEPO LOKOMOTIF TANAH ABANG PARKED DIESEL IDLE -----
    let depotActive = 0;
    if (!inCel && RAIL_STATIONS && RAIL_STATIONS.length && microK > 0.25) {
      let bestDepotPr = null;
      let bestDepotDist = 9999;
      let bestPaStn = null, bestPaPr = null, bestPaDist = 9999;

      for (let i = 0; i < RAIL_STATIONS.length; i++) {
        const stn = RAIL_STATIONS[i];
        const pr = frustum.projectEntity(stn.x, stn.y || 2.5, stn.z, camFrame, 28, 0.95);
        if (pr.frustumVis < 0.32 || pr.dist3D > 165) continue;
        if (stn.kind === 'depot') {
          if (pr.dist3D < bestDepotDist) { bestDepotDist = pr.dist3D; bestDepotPr = { ...pr }; }
        } else if (diniHariK < 0.55 && pr.dist3D < bestPaDist) {
          bestPaDist = pr.dist3D; bestPaStn = stn; bestPaPr = { ...pr };
        }
      }

      if (bestDepotPr) {
        depotActive = 1;
        setPannerCoords(depotVoice.panner, bestDepotPr.hrtfX, bestDepotPr.hrtfY, bestDepotPr.hrtfZ, now, 0.08);
        const prox = 1 / (1 + Math.pow(bestDepotDist / 55, 1.4));
        const mod = 0.88 + 0.12 * Math.sin(t * 2.1);
        const dLvl = bestDepotPr.frustumVis * prox * microK * 0.115 * mod * celMute;
        safeSetTarget(depotVoice.outG.gain, dLvl, now, 0.12);
        if (depotVoice.depotDeck) {
          depotVoice.depotDeck.setGain(depotVoice.depotDeck.isReady() ? 1.15 : 0, now, 0.12);
          safeSetTarget(depotVoice.synG.gain, depotVoice.depotDeck.isPlaying() ? 0.20 : 0.90, now, 0.12);
        }
      } else {
        safeSetTarget(depotVoice.outG.gain, 0, now, 0.10);
        depotVoice.depotDeck?.setGain(0, now, 0.10);
      }

      if (bestPaStn && bestPaPr) {
        const prox = computeAttenuation(bestPaDist, 'point_spherical', 85, 220);
        setPannerCoords(stationAmbVoice.panner, bestPaPr.hrtfX, bestPaPr.hrtfY, bestPaPr.hrtfZ, now, 0.09);
        const stnLvl = bestPaPr.frustumVis * prox * microK * (1 - diniHariK * 0.78) * (1 - (rainLocal || 0) * 0.45) * 0.145 * celMute;
        safeSetTarget(stationAmbVoice.outG.gain, stnLvl, now, 0.14);
        safeSetTarget(stationAmbVoice.lp.frequency, clamp(Math.min(computeAirAbsorptionHz(bestPaDist, humidK, 6200), airLPF), 900, 6200), now, 0.12);
        stationAmbVoice.deck?.setGain(stnLvl > 0.003 ? 1.0 : 0, now, 0.14);
        recordEmitter({
          id: `stn:${bestPaStn.name || 'hub'}`, type: 'station_platform', label: bestPaStn.name || 'Stasiun',
          worldPos: [Math.round(bestPaStn.x), Math.round(bestPaStn.y || 2.5), Math.round(bestPaStn.z)],
          velocity: [0, 0, 0], dist3D: Math.round(bestPaDist),
          hrtf: [+bestPaPr.hrtfX.toFixed(1), +bestPaPr.hrtfY.toFixed(1), +bestPaPr.hrtfZ.toFixed(1)],
          doppler: 1.0, occlusion: 0.1, reverbSend: 0.42, gain: +stnLvl.toFixed(3),
          attenuationModel: 'point_spherical', lifecycle: 'ACTIVE',
        });
        if (now >= nextStationPaAt) {
          const playedRealPa = bestPaStn.kind !== 'mrt' && triggerIndonesianStationPa(bestPaPr, now, clamp(bestPaPr.frustumVis * prox * microK * 0.14 * celMute, 0.025, 0.13), canyonH, isNight);
          if (playedRealPa) _evCounters.stationPaIndo++;
          else triggerStationPaChime(bestPaPr, now, clamp(bestPaPr.frustumVis * prox * microK * 0.11 * celMute, 0.02, 0.11), bestPaStn.kind, canyonH, isNight);
          nextStationPaAt = now + 24.0 + Math.random() * 18.0;
        }
      } else {
        safeSetTarget(stationAmbVoice.outG.gain, 0, now, 0.12);
        stationAmbVoice.deck?.setGain(0, now, 0.12);
      }
    } else {
      safeSetTarget(depotVoice.outG.gain, 0, now, 0.10);
      depotVoice.depotDeck?.setGain(0, now, 0.10);
      safeSetTarget(stationAmbVoice.outG.gain, 0, now, 0.12);
      stationAmbVoice.deck?.setGain(0, now, 0.12);
    }

    // ----- 4) SPATIAL-HASHED OSM CONTEXTUAL MICRO-EMITTERS (CONSTRUCTION / ROOFTOP HVAC / INTIMATE FOUNTAIN) -----
    let activeCtxMicro = 0;
    if (!inCel && gis && (corridorK > 0.35 || microK > 0.25)) {
      const nearStat = gis.queryStaticEmitters(camFrame.camX, camFrame.camZ, 180, _staticCandBuf);
      let bestCont = null;
      let bestContScore = 0;
      for (let i = 0; i < nearStat.length; i++) {
        const em = nearStat[i];
        // Daytime OSM construction machinery pulse
        if (em.type === 'construction' && dryOk && (pagiK + siangK + soreK) > 0.40 && now >= nextConstrAt) {
          const pr = frustum.projectEntity(em.x, em.y, em.z, camFrame, 16, 0.95);
          if (pr.frustumVis > 0.32 && pr.dist3D < 165) {
            const att = computeAttenuation(pr.dist3D, 'point_spherical', 52, 175);
            triggerConstructionPulse(pr, now, clamp(pr.frustumVis * att * corridorK * 0.14 * celMute, 0.02, 0.12), canyonH, isNight);
            _evCounters.construction++;
            nextConstrAt = now + 7.5 + Math.random() * 9.5;
          }
          continue;
        }
        // Continuous intimate micro-emitters (rooftop HVAC, or strictly ultra-close <34m micro-only fountain)
        if (em.type === 'hvac' && microK > 0.28) {
          const pr = frustum.projectEntity(em.x, em.y, em.z, camFrame, 14, 0.90, {});
          if (pr.frustumVis > 0.30 && pr.dist3D < 95) {
            const sc = pr.frustumVis * computeAttenuation(pr.dist3D, 'micro_intimate', 32, 95) * microK;
            if (sc > bestContScore) { bestContScore = sc; bestCont = { em, pr, freq: 240, q: 1.8, maxG: 0.028 }; }
          }
        } else if ((em.type === 'fountain' || em.type === 'river_edge') && microK > 0.55 && dryOk) {
          // Ultra-restrained intimate water edge ONLY when zoomed right down onto the fountain/bank (< 34 m)!
          const pr = frustum.projectEntity(em.x, em.y, em.z, camFrame, 6, 0.75, {});
          if (pr.frustumVis > 0.50 && pr.dist3D < 34) {
            const sc = pr.frustumVis * computeAttenuation(pr.dist3D, 'micro_intimate', 14, 34) * microK;
            if (sc > bestContScore) { bestContScore = sc; bestCont = { em, pr, freq: 1450, q: 0.9, maxG: 0.016 }; }
          }
        }
      }
      if (bestCont && bestContScore > 0.05) {
        activeCtxMicro = 1;
        const { em, pr, freq, q, maxG } = bestCont;
        const snap = ctxMicroVoice.activeId !== em.id;
        ctxMicroVoice.activeId = em.id;
        setPannerCoords(ctxMicroVoice.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, snap ? 0 : 0.09);
        safeSetTarget(ctxMicroVoice.bp.frequency, freq, now, 0.12);
        safeSetTarget(ctxMicroVoice.bp.Q, q, now, 0.12);
        const gVal = clamp(bestContScore * maxG * celMute, 0, maxG);
        safeSetTarget(ctxMicroVoice.outG.gain, gVal, now, 0.14);
        recordEmitter({
          id: em.id, type: em.type, label: em.name,
          worldPos: [Math.round(em.x), Math.round(em.y), Math.round(em.z)],
          velocity: [0, 0, 0], dist3D: Math.round(pr.dist3D),
          hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
          doppler: 1.0, occlusion: 0, reverbSend: 0.18, gain: +gVal.toFixed(3),
          attenuationModel: 'micro_intimate', lifecycle: 'ACTIVE',
        });
      } else {
        safeSetTarget(ctxMicroVoice.outG.gain, 0, now, 0.12);
      }
    } else {
      safeSetTarget(ctxMicroVoice.outG.gain, 0, now, 0.12);
    }

    // ----- 5) 4-VOICE REALISTIC URBAN VEHICLES (ALL JAKARTA VEHICLE CLASSES + REAL ACCEL/BRAKE + WET SPRAY) -----
    const topVehs = scan.topVehs || [];
    const vehZoomEnv = clamp(0.06 * skyK * (1 - corridorK * 0.5) + 0.96 * groundPresence, 0, 1.32) * celMute;
    const vehSlots = assignStickySlotsFSM(vehVoices, (!inCel && vehZoomEnv > 0.05) ? topVehs : [], c => c.ref, 'vehRef', now, 0.14);
    let activeVehs = 0;

    for (let vi = 0; vi < vehVoices.length; vi++) {
      const v = vehVoices[vi];
      const item = vehSlots[vi];
      if (!item || item.pr.frustumVis <= 0.005) {
        safeSetTarget(v.outG.gain, 0, now, 0.06);
        safeSetTarget(workletNode?.parameters.get(`vehRpm${vi}`), 0, now, 0.055);
        safeSetTarget(workletNode?.parameters.get(`vehSpd${vi}`), 0, now, 0.055);
        continue;
      }
      activeVehs++;
      const { x, z, vx, vz, spd, acc, type, braking, pr } = item;
      const vRight = vx * rightX + vz * rightZ;
      const vDepth = -(vx * fwdX + vz * fwdZ);
      const vRad = clamp(-(vRight * pr.rayRx + vDepth * pr.rayRz) / Math.max(8, pr.rayDist), -30, 30);
      const doppler = 343 / (343 - vRad * 1.55);

      const typeCode = VEH_TYPE_CODE[type] ?? 0;
      const isContainerOrTruck = type === 'truck' || type === 'container';
      const rpm = computeVehicleRpm(type, spd, acc);
      const load = clamp(Math.max(0, acc) * 0.55 + (spd > 8 ? 0.24 : (spd < 0.45 ? 0.16 : 0.09)), 0.05, 1.0);
      const occ = frustum.sampleBuildingOcclusion(x, 1.4, z, camFrame, 'street_corridor');

      setPannerCoords(v.panner, pr.hrtfX, pr.hrtfY, pr.hrtfZ, now, v.justAcquired ? 0 : 0.05);
      const prox = computeAttenuation(pr.dist3D, 'point_spherical', isContainerOrTruck ? 58 : 46, 260);
      const distCut = computeAirAbsorptionHz(pr.dist3D, humidK, 7600);
      const airCut = clamp(Math.min(distCut, airLPF) * (1 - occ * 0.50), 420, 7800);
      const revAmt = frustum.computeReverbSend(clamp(pr.dist3D / 200, 0, 1), occ, canyonH, isNight);
      safeSetTarget(v.airLP.frequency, airCut, now, tc);
      safeSetTarget(v.revS.gain, revAmt, now, 0.14);

      if (workletNode) {
        safeSetValue(workletNode.parameters.get(`vehType${vi}`), typeCode, now);
        safeSetTarget(workletNode.parameters.get(`vehRpm${vi}`), rpm, now, 0.045);
        safeSetTarget(workletNode.parameters.get(`vehSpd${vi}`), spd, now, 0.045);
        safeSetTarget(workletNode.parameters.get(`vehLoad${vi}`), load, now, 0.055);
        safeSetTarget(workletNode.parameters.get(`vehDop${vi}`), clamp(doppler, 0.72, 1.32), now, 0.045);
      } else if (v.fbOsc) {
        safeSetTarget(v.fbOsc.frequency, (40 + rpm * 95) * doppler, now, 0.05);
      }

      // Per-class engine cutoff & weight (heavy container/truck deeper than bus; bajaj choppy; moto crisp; wet asphalt adds upper sheen)
      const wetLift = (wetK || 0) * clamp(spd / 12, 0, 1) * 480;
      const engCut = typeCode === 1 ? (1520 + load * 920 + wetLift)
        : typeCode === 2 ? (1180 + load * 560)
        : isContainerOrTruck ? (680 + load * 620 + wetLift * 0.5)
        : typeCode === 3 ? (880 + load * 750 + wetLift * 0.6)
        : (1350 + load * 850 + wetLift);
      const classGain = isContainerOrTruck ? 0.62 : typeCode === 3 ? 0.54 : typeCode === 2 ? 0.46 : typeCode === 1 ? 0.42 : 0.38;
      const nightSoloBoost = (diniHariK > 0.45 && spd > 6.0) ? 1.32 : 1.0;
      const outGainVal = pr.frustumVis * pr.focusW * prox * vehZoomEnv * 0.38 * nightSoloBoost;

      safeSetTarget(v.engLP.frequency, clamp(engCut, 320, 3400), now, 0.05);
      safeSetTarget(v.engG.gain, classGain, now, 0.05);
      safeSetTarget(v.outG.gain, outGainVal, now, 0.055);

      recordEmitter({
        id: `veh:${item.id}`, type: `veh_${type}`, label: `${type} (${spd.toFixed(1)}m/s)`,
        worldPos: [Math.round(x), 1, Math.round(z)],
        velocity: [+vx.toFixed(1), 0, +vz.toFixed(1)],
        dist3D: Math.round(pr.dist3D),
        hrtf: [+pr.hrtfX.toFixed(1), +pr.hrtfY.toFixed(1), +pr.hrtfZ.toFixed(1)],
        doppler: +doppler.toFixed(3), occlusion: +occ.toFixed(2), reverbSend: +revAmt.toFixed(2),
        gain: +outGainVal.toFixed(3), attenuationModel: 'point_spherical',
        lifecycle: braking ? 'BRAKING' : acc > 0.8 ? 'ACCEL' : spd < 0.5 ? 'IDLE' : 'ROLLING',
      });

      if (typeCode === 3 && braking && pr.frustumVis > 0.35 && pr.dist3D < 120 && corridorK > 0.25 && now - v.lastBrakeAt > 5.5) {
        v.lastBrakeAt = now;
        triggerBusAirBrake(pr, now, clamp(pr.frustumVis * prox * 0.28 * vehZoomEnv, 0.04, 0.24), false, canyonH, isNight);
      }
    }

    // ----- 6) TRANSJAKARTA HALTE ARRIVAL (STABLE v.uid) + JAKLINGKO TURNSTILE BEEPS -----
    const busDwells = ctxLive.state?.BUS_DWELLS;
    _curDwellIds.clear();
    if (!inCel && busDwells && busDwells.length && corridorK > 0.28) {
      for (let i = 0; i < busDwells.length; i++) {
        const bd = busDwells[i];
        _curDwellIds.add(bd.id);
        if (!_prevDwellIds.has(bd.id) && now - lastHalteChimeAt > 5.2) {
          const pr = frustum.projectEntity(bd.x, (bd.y || 0) + 1.8, bd.z, camFrame, 12, 0.95);
          if (pr.frustumVis > 0.35 && pr.dist3D < 180) {
            lastHalteChimeAt = now;
            const prox = 1 / (1 + Math.pow(pr.dist3D / 65, 1.4));
            triggerBusAirBrake(pr, now, clamp(pr.frustumVis * prox * 0.28 * groundPresence * celMute, 0.04, 0.25), pr.dist3D < 115, canyonH, isNight);
          }
        }
      }
    }
    _prevDwellIds.clear();
    for (const id of _curDwellIds) _prevDwellIds.add(id);

    // Poll zero-alloc JakLingko NFC turnstile tap ring buffer (only in micro-zoom near active halte!)
    const tapBuf = ctxLive.state?.TJ_TAP_EVENTS;
    if (tapBuf && tapBuf.seq > lastTapSeq) {
      const startSeq = Math.max(lastTapSeq + 1, tapBuf.seq - 15);
      if (!inCel && microK > 0.24) {
        for (let sq = startSeq; sq <= tapBuf.seq; sq++) {
          const ev = tapBuf.ring[sq & 15];
          if (!ev || ev.seq !== sq) continue;
          const pr = frustum.projectEntity(ev.x, (ev.y || 1.2), ev.z, camFrame, 4, 0.90);
          if (pr.frustumVis > 0.42 && pr.dist3D < 95) {
            const prox = 1 / (1 + Math.pow(pr.dist3D / 36, 1.4));
            triggerTurnstileTap(pr, now, clamp(pr.frustumVis * prox * microK * 0.052 * celMute, 0.012, 0.052), canyonH, isNight);
            break; // max 1 tap beep per tick
          }
        }
      }
      lastTapSeq = tapBuf.seq;
    }

    // ----- 7) CONTEXT-AWARE JAKARTA KLAKSONS & BRAKE SQUEAKS (STRICT IN-VIEW + SHUFFLE BAG) -----
    const evPres = clamp(groundPresence, 0, 1.20) * celMute;
    const evContextOk = !inCel && evPres > 0.22 && cfdK < 0.35 && greenK < 0.62;

    const honkCand = scan.honkCand || scan.ngetemCand;
    const honkEligible = evContextOk && !!honkCand && (macetK > 0.24 || honkCand.reason === 'hardbrake' || honkCand.reason === 'ngetem') && diniHariK < 0.55;
    if (!honkEligible) {
      honkArmed = false;
    } else if (!honkArmed) {
      honkArmed = true;
      nextHonkAt = Math.max(nextHonkAt, now + 2.0 + Math.random() * 2.8);
    } else if (now >= nextHonkAt) {
      const pr = honkCand.pr;
      const occ = frustum.sampleBuildingOcclusion(honkCand.x, 1.2, honkCand.z, camFrame);
      const distF = 1 / (1 + Math.pow(pr.dist3D / 120, 1.35));
      const vScale = clamp(pr.frustumVis * pr.focusW * distF * evPres, 0.16, 1.08);
      triggerFormantKlaxon(honkCand, pr, now, airLPF, occ, canyonH, isNight, vScale, 0);
      if (scan.honkCand2 && macetK > 0.56 && (rushK > 0.45 || soreK > 0.50) && Math.random() < 0.36) {
        const pr2 = scan.honkCand2.pr;
        const occ2 = frustum.sampleBuildingOcclusion(scan.honkCand2.x, 1.2, scan.honkCand2.z, camFrame);
        triggerFormantKlaxon(scan.honkCand2, pr2, now, airLPF, occ2, canyonH, isNight, vScale * 0.82, 0.38 + Math.random() * 0.32);
      }
      const urgency = clamp(macetK * 0.60 + rushK * 0.30 + soreK * 0.22 + siangK * 0.08, 0.08, 1.15);
      const pace = lerp(13.5, 4.0, clamp(urgency, 0, 1));
      nextHonkAt = now + pace + Math.random() * pace * 0.72;
    }

    const brakeCand = scan.brakingVeh;
    const squeakEligible = evContextOk && !!brakeCand && macetK > 0.20 && corridorK > 0.34;
    if (!squeakEligible) {
      squeakArmed = false;
    } else if (!squeakArmed) {
      squeakArmed = true;
      nextSqueakAt = Math.max(nextSqueakAt, now + 2.8 + Math.random() * 3.8);
    } else if (now >= nextSqueakAt) {
      const pr = brakeCand.pr;
      const distF = 1 / (1 + Math.pow(pr.dist3D / 82, 1.4));
      triggerBrakeSqueak(pr, now, clamp(pr.frustumVis * distF * evPres, 0.14, 0.95), canyonH, isNight);
      nextSqueakAt = now + 6.8 + Math.random() * 8.5;
    }

    // ----- 8) LIVE ELANG BONDOL / MONAS PIGEONS (BOAT WATER SPLASH DISABLED) -----

    if (!inCel && dryOk && (pagiK + siangK + soreK) > 0.35 && BIRDS && BIRDS.length && now >= nextBirdEntAt) {
      let firedBird = false;
      // Check Elang Bondol first (high-soaring kites in skyline/corridor)
      if (skyK > 0.22 || corridorK > 0.30) {
        for (let i = BIRDS.length - 1; i >= 0; i--) {
          const b = BIRDS[i];
          if (!b || !b.kite || !b.p) continue;
          const pr = frustum.projectEntity(b.p.x, b.p.y, b.p.z, camFrame, 10, 0.95);
          if (pr.frustumVis > 0.48 && pr.dist3D < 320) {
            const prox = 1 / (1 + Math.pow(pr.dist3D / 140, 1.3));
            triggerBirdEntityEvent(pr, now, clamp(pr.frustumVis * prox * 0.048 * celMute, 0.012, 0.048), true, canyonH, isNight);
            firedBird = true;
            break;
          }
        }
      }
      // Otherwise check Monas pigeon flock wing-flutter in micro zoom
      if (!firedBird && microK > 0.38) {
        for (let i = 0; i < BIRDS.length; i += 2) {
          const b = BIRDS[i];
          if (!b || b.kite || !b.p) continue;
          const pr = frustum.projectEntity(b.p.x, b.p.y, b.p.z, camFrame, 5, 0.90);
          if (pr.frustumVis > 0.45 && pr.dist3D < 85) {
            const prox = 1 / (1 + Math.pow(pr.dist3D / 42, 1.35));
            triggerBirdEntityEvent(pr, now, clamp(pr.frustumVis * prox * microK * 0.042 * celMute, 0.012, 0.042), false, canyonH, isNight);
            firedBird = true;
            break;
          }
        }
      }
      nextBirdEntAt = now + (firedBird ? (10.0 + Math.random() * 12.0) : 2.0);
    }

    _activeStats = {
      jets: activeJets,
      helis: activeHelis,
      trains: activeTrains,
      vehs: activeVehs,
      ctxMicro: activeCtxMicro,
      xingActive,
      depotActive,
      totalActiveVoices: activeJets + activeHelis + activeTrains + activeVehs + activeCtxMicro + xingActive + depotActive,
      nearestJetDist: Math.round(nearestJetDist),
      nearestHeliDist: Math.round(nearestHeliDist),
      nearestTrainDist: Math.round(nearestTrainDist),
      heliVis0: heliVis[0] || 0,
      heliVis1: heliVis[1] || 0,
      heliVis2: heliVis[2] || 0,
      heliCountTotal: AIR_HELIS ? AIR_HELIS.length : 0,
      events: { ..._evCounters },
    };
  }

  function setHrtf(enabled) {
    useHrtf = !!enabled;
    const mode = useHrtf ? 'HRTF' : 'equalpower';
    for (let i = 0; i < allPanners.length; i++) allPanners[i].panningModel = mode;
  }

  function dispose() {
    for (const j of jetVoices) { try { j.fan1.stop(); j.fan2.stop(); j.jetDeck?.dispose(); } catch (_) {} }
    for (const h of heliVoices) { try { h.turbOsc.stop(); h.fbLfo?.stop(); h.heliDeck?.dispose(); } catch (_) {} }
    for (const tr of trainVoices) { try { tr.idleOsc.stop(); tr.invOsc1?.stop(); tr.invOsc2?.stop(); tr.dslOsc.stop(); tr.dslSub.stop(); tr.railDeck?.dispose(); } catch (_) {} }
    try { ctxMicroVoice.outG.disconnect(); } catch (_) {}
    try { depotVoice.osc1.stop(); depotVoice.osc2.stop(); depotVoice.depotDeck?.dispose(); } catch (_) {}
    try { stationAmbVoice.deck?.dispose(); } catch (_) {}
    for (const v of vehVoices) { try { v.fbOsc?.stop(); } catch (_) {} }
  }

  return {
    update,
    onLightning,
    rearmTimers,
    setHrtf,
    get hrtf() { return useHrtf; },
    getStats: () => _activeStats,
    getActiveEmitters: () => _activeEmitters.slice(),
    dispose,
  };
}
