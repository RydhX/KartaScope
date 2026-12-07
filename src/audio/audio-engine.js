import {
  createEventDirector,
  clamp,
  smoothstep,
  safeSetTarget,
  safeSetValue,
} from './event-director.js';
import { createSpatialFrustum } from './spatial-frustum.js';
import { createAcousticGIS } from './acoustic-gis.js';
import { createOcclusionSolver, createAcousticSpace } from './acoustic-propagation.js';
import { createAmbienceLayers } from './ambience-layers.js';
import { createSpatialEntities } from './spatial-entities.js';
import { createFoleySynth } from './foley-synth.js';
import { createSampleBank } from './sample-bank.js';

/**
 * JakSim Living Acoustic World Engine v7.
 *
 * Architectural Guarantees:
 *   1. True Frame-Rate-Independent Two-Tier Scheduler:
 *      - Spatial Control Tier (~28 Hz, 35.7 ms): camera sync, listener/HRTF updates, Doppler,
 *        zoom strata transitions, gain/filter automation, AudioContext-clock sample decks.
 *      - Environment Scan Tier (~6.5 Hz, 154 ms, or immediate on teleport/pan/projection flip):
 *        O(k_local) 512 m tile traffic scan (via `ctx.EDGE_TILES`), traffic-signal green-wave
 *        release detection, OSM Acoustic GIS multi-zone blending, crowd/bike density, and
 *        zone-driven sample residency updates.
 *   2. Data-Driven OSM Acoustic GIS (`acoustic-gis.js`):
 *      - 14 spatial influence channels + overlapping equal-power multi-zone blending + directional
 *        corridors + surface material acoustics + spatial-hashed OSM environmental emitters.
 *   3. Multi-Environment Propagation (`acoustic-propagation.js`):
 *      - Cached 5-tap Fresnel urban diffraction occlusion + viaduct/underpass shielding.
 *      - 3-IR Convolution Reverb + 4-tap Early Reflections continuously morphed across 7 spaces.
 *   4. Interactive Latency & Drift-Free Lifecycle:
 *      - `latencyHint: 'interactive'` (fallback safe) + generation-guarded suspend/resume FSM.
 */

const CONTROL_DT = 1 / 28; // ~28 Hz lightweight spatial control loop (20-30 Hz target)
const SCAN_DT = 1 / 6.5;   // ~6.5 Hz environment scan loop

function safeGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }

/** Compute smooth 5-phase Jakarta Time-of-Day weights (Pagi, Siang, Sore, Malam, Dini Hari). */
function computeTimeOfDayWeights(h) {
  const hr = ((h % 24) + 24) % 24;
  const pagiK     = smoothstep(4.8, 5.8, hr) * (1 - smoothstep(9.2, 10.6, hr));
  const siangK    = smoothstep(9.5, 10.8, hr) * (1 - smoothstep(14.8, 16.0, hr));
  const soreK     = smoothstep(15.0, 16.2, hr) * (1 - smoothstep(18.8, 20.0, hr));
  const malamK    = smoothstep(19.0, 20.2, hr) * (1 - smoothstep(23.0, 24.0, hr));
  const diniHariK = clamp((1 - smoothstep(4.2, 5.5, hr)) + smoothstep(23.2, 24.0, hr), 0, 1);
  let todLabel = 'SIANG';
  if (diniHariK >= 0.5) todLabel = 'DINI_HARI';
  else if (pagiK >= 0.5) todLabel = 'PAGI';
  else if (soreK >= 0.5) todLabel = 'SORE';
  else if (malamK >= 0.5) todLabel = 'MALAM';
  return { pagiK, siangK, soreK, malamK, diniHariK, todLabel };
}

export function initAudio(ctx) {
  const gis = createAcousticGIS(ctx);
  const occlusion = createOcclusionSolver(ctx, gis);
  const frustum = createSpatialFrustum(ctx, occlusion);
  const director = createEventDirector();

  const stored = safeGet('dio.audio');
  let muted = stored === '0';
  let volume = 0.88;

  // Monotonic generation-guarded Lifecycle FSM: 'IDLE' | 'STARTING' | 'RUNNING' | 'SUSPENDED'
  let fsmState = 'IDLE';
  let bootGen = 0;
  let stateGen = 0;
  let ac = null;
  let latencyMode = 'interactive';
  let ready = false;
  let startPromise = null;
  let masterGain = null;
  let toneShelf = null;
  let acousticSpace = null;
  let catGains = null;
  let catGainValues = { traffic: 1, trains: 1, aviation: 1, weather: 1, ecology: 1, foley: 1 };
  let meters = null;
  let ambience = null;
  let entities = null;
  let foley = null;
  let sampleBank = null;

  // Two-tier scheduler accumulators & live telemetry
  let _ctrlAcc = 0;
  let _scanAcc = SCAN_DT; // run initial scan immediately on first tick
  let _lastCtrlWallMs = 0;
  let _lastScanWallMs = 0;
  let _ctrlHzEma = 0;
  let _scanHzEma = 0;
  let _ctrlCpuMsEma = 0;
  let _scanCpuMsEma = 0;
  let _lastScanCamX = 1e9;
  let _lastScanCamZ = 1e9;

  let _lastState = null;
  let _cachedScan = null;
  let _cachedGis = null;
  let _cachedGreenQuad = [0, 0, 0, 0];
  let _cachedGreenK = 0;
  let _cachedCanyonH = 14;
  let _cachedCrowd = 0;
  let _cachedCfdBikes = 0;
  let _zoomDirVel = 0;
  let _suspendTimer = 0;
  let _prevCamX = null;
  let _prevCamZ = null;
  let _prevHour = null;
  let _nextVehUid = 1;

  // Live traffic-light green-wave tracker (detects RED -> GREEN phase transitions near camera!)
  const _prevSigState = new WeakMap();
  let _signalSurgeBoost = 0;

  const _meterBuf = new Float32Array(256);
  const readDb = (an) => {
    if (!an) return -99;
    an.getFloatTimeDomainData(_meterBuf);
    let sum = 0;
    for (let i = 0; i < _meterBuf.length; i++) sum += _meterBuf[i] * _meterBuf[i];
    const rms = Math.sqrt(sum / _meterBuf.length);
    return rms > 1e-5 ? +(20 * Math.log10(rms)).toFixed(1) : -99;
  };
  const readMeters = () => (!meters ? null : {
    master:   readDb(meters.master),
    traffic:  readDb(meters.traffic),
    trains:   readDb(meters.trains),
    aviation: readDb(meters.aviation),
    weather:  readDb(meters.weather),
    ecology:  readDb(meters.ecology),
  });

  const syncBtn = () => {
    const b = ctx.$?.('#audiob');
    if (!b) return;
    const active = !muted;
    b.setAttribute('aria-pressed', String(active));
    b.title = active ? 'Matikan suara kota (S)' : 'Aktifkan suara kota (S)';
  };
  syncBtn();

  function configureCanonicalListener(audioCtx) {
    const L = audioCtx.listener;
    if (!L) return;
    if (L.positionX) {
      L.positionX.value = 0; L.positionY.value = 0; L.positionZ.value = 0;
      L.forwardX.value = 0;  L.forwardY.value = 0;  L.forwardZ.value = -1;
      L.upX.value = 0;       L.upY.value = 1;       L.upZ.value = 0;
    } else if (L.setPosition && L.setOrientation) {
      L.setPosition(0, 0, 0);
      L.setOrientation(0, 0, -1, 0, 1, 0);
    }
  }

  /** Monotonic generation-guarded state reconciler: zero race conditions & zero drift on tab resume. */
  function reconcileAudioState() {
    const myGen = ++stateGen;
    if (_suspendTimer) { clearTimeout(_suspendTimer); _suspendTimer = 0; }
    if (!ready || !ac || !masterGain) return;

    const wantRun = !muted && !document.hidden;
    const now = ac.currentTime;

    if (wantRun) {
      _ctrlAcc = 0;
      _scanAcc = SCAN_DT;
      if (ac.state === 'suspended') {
        ac.resume().then(() => {
          if (myGen !== stateGen || !ac || muted || document.hidden) return;
          fsmState = 'RUNNING';
          const tNow = ac.currentTime;
          director.onResume(tNow);
          ambience?.rearmTimers?.(tNow);
          entities?.rearmTimers?.(tNow);
          masterGain.gain.cancelScheduledValues(tNow);
          safeSetTarget(masterGain.gain, volume, tNow, 0.08);
        }).catch(() => {});
      } else {
        fsmState = 'RUNNING';
        masterGain.gain.cancelScheduledValues(now);
        safeSetTarget(masterGain.gain, volume, now, 0.08);
      }
    } else {
      masterGain.gain.cancelScheduledValues(now);
      safeSetTarget(masterGain.gain, 0, now, 0.04);
      fsmState = 'SUSPENDED';
      if (ac.state === 'running') {
        _suspendTimer = setTimeout(() => {
          _suspendTimer = 0;
          if (myGen !== stateGen) return;
          if (ac && (muted || document.hidden) && ac.state === 'running') {
            ac.suspend().catch(() => {});
          }
        }, 160);
      }
    }
  }

  function ensureStarted() {
    if (ready) {
      reconcileAudioState();
      return Promise.resolve(true);
    }
    if (startPromise) return startPromise;
    if (muted) return Promise.resolve(false);
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return Promise.resolve(false);

    const myBoot = ++bootGen;
    fsmState = 'STARTING';
    startPromise = (async () => {
      let localAc = null;
      try {
        try {
          localAc = new AudioCtx({ latencyHint: 'interactive' });
          latencyMode = 'interactive';
        } catch (_) {
          localAc = new AudioCtx();
          latencyMode = 'default';
        }
        // Expose ac immediately so any synchronous user gesture during async graph/worklet init unlocks it immediately!
        ac = localAc;
        localAc.onstatechange = () => {
          if (ready && !muted && !document.hidden && ac === localAc && localAc.state === 'running' && fsmState !== 'RUNNING') {
            reconcileAudioState();
          }
        };
        if (localAc.state === 'suspended' && !muted && !document.hidden) {
          // Non-blocking kick: zero 450 ms stall during pre-warm; resumes instantaneously if autoplay is permitted!
          localAc.resume().catch(() => {});
        }
        configureCanonicalListener(localAc);

        masterGain = localAc.createGain();
        masterGain.gain.value = 0.0001;

        const comp = localAc.createDynamicsCompressor();
        comp.threshold.value = -14; comp.knee.value = 16; comp.ratio.value = 3.0;
        comp.attack.value = 0.010; comp.release.value = 0.16;

        const limiter = localAc.createDynamicsCompressor();
        limiter.threshold.value = -1.5; limiter.knee.value = 2; limiter.ratio.value = 16;
        limiter.attack.value = 0.002; limiter.release.value = 0.08;

        toneShelf = localAc.createBiquadFilter();
        toneShelf.type = 'highshelf';
        toneShelf.frequency.value = 3000;
        toneShelf.gain.value = 0;

        const dryBus = localAc.createGain();
        dryBus.gain.value = 1.0;

        // Multi-Environment 3-IR Convolution Reverb + 4-Tap Parametric Early Reflections
        acousticSpace = createAcousticSpace(localAc, toneShelf);
        const reverbSend = acousticSpace.inputBus;

        dryBus.connect(toneShelf);
        toneShelf.connect(comp).connect(limiter).connect(masterGain).connect(localAc.destination);

        catGains = {
          traffic:  localAc.createGain(),
          trains:   localAc.createGain(),
          aviation: localAc.createGain(),
          weather:  localAc.createGain(),
          ecology:  localAc.createGain(),
          foley:    localAc.createGain(),
        };
        for (const k of Object.keys(catGains)) {
          catGains[k].gain.value = catGainValues[k];
          catGains[k].connect(dryBus);
        }

        const mkMeter = (node) => {
          const an = localAc.createAnalyser();
          an.fftSize = 256;
          node.connect(an);
          return an;
        };
        meters = {
          master:   mkMeter(masterGain),
          traffic:  mkMeter(catGains.traffic),
          trains:   mkMeter(catGains.trains),
          aviation: mkMeter(catGains.aviation),
          weather:  mkMeter(catGains.weather),
          ecology:  mkMeter(catGains.ecology),
        };

        const buses = { dryBus, reverbSend, earlySend: null, catGains };
        sampleBank = createSampleBank(localAc, { memoryBudgetMB: 48, concurrency: 3 });
        ambience = await createAmbienceLayers(localAc, buses, director, sampleBank);

        if (myBoot !== bootGen) {
          ambience.dispose();
          sampleBank.dispose();
          acousticSpace.dispose();
          sampleBank = null;
          if (ac === localAc) ac = null;
          try { localAc.close(); } catch (_) {}
          return false;
        }

        entities = createSpatialEntities(localAc, ambience, buses, frustum, director, ctx, sampleBank, gis);
        foley = createFoleySynth(localAc, catGains.foley, reverbSend);

        // Demand-driven initial residency instead of unconditional preloadAll()
        sampleBank.ensureForContext({ wxMode: ctx.ENV?.wxMode || 0, rain: ctx.ENV?.rainT || 0, storm: ctx.ENV?.stormT || 0 });

        ac = localAc;
        ready = true;
        _scanAcc = SCAN_DT;
        director.onResume(ac.currentTime);
        ambience.rearmTimers(ac.currentTime);
        entities.rearmTimers(ac.currentTime);

        if (muted || document.hidden) {
          safeSetValue(masterGain.gain, 0, ac.currentTime);
          fsmState = 'SUSPENDED';
          if (ac.state === 'running') ac.suspend().catch(() => {});
        } else if (ac.state === 'running') {
          fsmState = 'RUNNING';
          const now = ac.currentTime;
          safeSetValue(masterGain.gain, 0.0001, now);
          masterGain.gain.linearRampToValueAtTime(volume, now + 0.18);
        } else {
          safeSetValue(masterGain.gain, 0.0001, ac.currentTime);
          fsmState = 'SUSPENDED';
        }
        return true;
      } catch (err) {
        console.warn('[JakSim Audio init skipped]', err);
        if (sampleBank) { try { sampleBank.dispose(); } catch (_) {} }
        if (acousticSpace) { try { acousticSpace.dispose(); } catch (_) {} }
        if (localAc) { try { localAc.close(); } catch (_) {} }
        ac = null; ready = false; fsmState = 'IDLE';
        ambience = null; entities = null; foley = null; meters = null; acousticSpace = null; sampleBank = null;
        return false;
      } finally {
        startPromise = null;
      }
    })();
    return startPromise;
  }

  function unlockFromGesture() {
    if (muted || document.hidden) return;
    if (ac && ac.state === 'suspended') {
      // Must execute synchronously inside the user-gesture call stack to beat browser autoplay lock!
      ac.resume().then(() => {
        if (ready && !muted && !document.hidden) reconcileAudioState();
      }).catch(() => {});
    }
    if (!ready) {
      ensureStarted();
    } else if (ac && ac.state === 'running' && fsmState !== 'RUNNING') {
      reconcileAudioState();
    }
  }

  const onUserGesture = () => {
    unlockFromGesture();
    if (ready && ac && ac.state === 'running' && fsmState === 'RUNNING') {
      window.removeEventListener('pointerdown', onUserGesture, true);
      window.removeEventListener('click', onUserGesture, true);
      window.removeEventListener('keydown', onUserGesture, true);
      window.removeEventListener('touchstart', onUserGesture, true);
      window.removeEventListener('wheel', onUserGesture, true);
    }
  };
  window.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true });
  window.addEventListener('click', onUserGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onUserGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onUserGesture, { capture: true, passive: true });
  window.addEventListener('wheel', onUserGesture, { capture: true, passive: true });
  // Pre-warm audio DSP graph + AudioWorklet + core samples immediately on Stage-0 boot (0 ms unlock wait!)
  if (!muted && !document.hidden) ensureStarted();

  document.addEventListener('visibilitychange', () => {
    reconcileAudioState();
  });

  function setMuted(m, playFeedback = false) {
    muted = !!m;
    safeSet('dio.audio', muted ? '0' : '1');
    syncBtn();
    if (!muted) {
      ensureStarted().then((ok) => {
        if (!ok || !ac || muted) return;
        reconcileAudioState();
        if (playFeedback && foley) foley.playUiTick('unmute');
      });
    } else {
      reconcileAudioState();
    }
  }

  function setVolume(v) {
    volume = clamp(Number(v) || 0, 0, 1.35);
    if (masterGain && ac && !muted && ac.state === 'running') {
      safeSetTarget(masterGain.gain, volume, ac.currentTime, 0.06);
    }
  }

  function setCategoryGain(cat, v) {
    const val = clamp(Number(v) || 0, 0, 1.8);
    if (catGainValues[cat] !== undefined) catGainValues[cat] = val;
    if (!catGains || !catGains[cat] || !ac) return false;
    safeSetTarget(catGains[cat].gain, val, ac.currentTime, 0.06);
    return true;
  }

  function setHrtf(enabled) {
    ambience?.setHrtf?.(enabled);
    entities?.setHrtf?.(enabled);
  }

  function toggle() {
    setMuted(!muted, true);
    return !muted;
  }

  function notifyZoom(signedImpulse) {
    if (!Number.isFinite(signedImpulse)) return;
    _zoomDirVel = clamp(_zoomDirVel * 0.45 + signedImpulse * 0.72, -1.5, 1.5);
  }

  /**
   * O(k_local) Spatial-Tile Traffic Scanner using `ctx.EDGE_TILES` (512 m buckets of occupied edges).
   * Eliminates full O(20,500) `VEH` iteration every tick, detects traffic-signal green-wave
   * RED -> GREEN releases near camera, and assigns deterministic vehicle IDs (`v._aid`)!
   */
  const _vehPosBuf = [0, 0, 0, 0];
  function scanTrafficSpatial(camFrame, rad, scanDt = SCAN_DT) {
    const { EDGE_TILES, VEH, sigState } = ctx;
    const { camX, camZ, rightX, rightZ, fwdX, fwdZ, vh, vw } = camFrame;
    const r2 = rad * rad;
    const rHalf2 = Math.max(900, (rad * 0.46) * (rad * 0.46));
    const maxHalfW = Math.max(36, vw * 0.68);
    const maxHalfH = Math.max(32, vh * 0.74);
    const closeR2 = Math.pow(clamp(vh * 0.72, 42, 220), 2);
    const eventR2 = Math.pow(clamp(vh * 0.85, 55, 270), 2);

    const qW = [0, 0, 0, 0];
    let spdSum = 0, wAll = 0;
    let tolW = 0, tolSpdSum = 0, tolRxSum = 0, tolRzSum = 0;
    let slowW = 0, fastW = 0, launchW = 0, dieselW = 0, scooterW = 0;
    let visitedVehs = 0;
    let greenReleases = 0;

    const topVehs = [];
    let honkCand = null, honkCand2 = null, hScore1 = -1, hScore2 = -1;
    let ngetemCand = null, ngetemScore = -1;
    let brakingVeh = null, brakeScore = -1;

    const evalVehicle = (v, e) => {
      visitedVehs++;
      const pl = e && e.pl;
      if (!pl || !pl.p || !pl.p.length) return;

      let vx, vz, dirX = 1, dirZ = 0;
      if (v.hasRp) {
        vx = v.rpx; vz = v.rpz;
        const dx0 = vx - camX, dz0 = vz - camZ;
        if (dx0 * dx0 + dz0 * dz0 >= r2) return;
        if (v.ry != null) { dirX = Math.cos(v.ry); dirZ = -Math.sin(v.ry); }
      } else if (pl.atInto) {
        pl.atInto(clamp(v.s || 0, 0, pl.L), _vehPosBuf);
        vx = _vehPosBuf[0]; vz = _vehPosBuf[1];
        const dx0 = vx - camX, dz0 = vz - camZ;
        if (dx0 * dx0 + dz0 * dz0 >= r2) return;
        dirX = _vehPosBuf[2]; dirZ = _vehPosBuf[3];
      } else {
        return;
      }

      const dx = vx - camX;
      const dz = vz - camZ;
      const rx = dx * rightX + dz * rightZ;
      const fwd = dx * fwdX + dz * fwdZ;
      if (Math.abs(rx) > maxHalfW || Math.abs(fwd) > maxHalfH) return;

      const d2 = dx * dx + dz * dz;
      const w = 1 / (1 + d2 / rHalf2);
      const spd = v.v || 0;
      const acc = v.acc || 0;
      const typ = v.type || 'car';
      const isHeavy = typ === 'bus' || typ === 'truck' || typ === 'container';

      if (isHeavy) dieselW += w;

      if (e.isToll) {
        tolW += w;
        tolSpdSum += spd * w;
        tolRxSum += rx * w;
        tolRzSum += (-fwd) * w;
      } else {
        const typW = isHeavy ? 1.46 : (typ === 'moto' ? 0.78 : typ === 'bajaj' ? 1.08 : 1.0);
        const ww = w * typW;
        const qSpan = Math.max(24, vh * 0.45);
        const lr = clamp(0.5 + rx / qSpan, 0, 1);
        const fb = clamp(0.5 - fwd / qSpan, 0, 1);
        qW[0] += ww * (1 - lr) * (1 - fb);
        qW[1] += ww * lr       * (1 - fb);
        qW[2] += ww * (1 - lr) * fb;
        qW[3] += ww * lr       * fb;
        wAll += ww;
        spdSum += spd * ww;

        if (spd < 3.0) slowW += ww;
        else if (spd > 6.0) fastW += ww;
        if (acc > 0.58 && spd < 8.5) launchW += ww;
        if (typ === 'moto' && (v.split || spd < 4.8)) scooterW += w;
      }

      if (d2 < closeR2 && (spd > 0.35 || d2 < 9000)) {
        const pr = frustum.projectEntity(vx, 1.2, vz, camFrame, 6, 0.95, {});
        if (pr.frustumVis > 0.04) {
          if (!v._aid) v._aid = _nextVehUid++;
          const moveBias = spd > 0.4 ? 1.0 : 0.72;
          const score = (pr.frustumVis * pr.focusW * moveBias * (isHeavy ? 1.28 : typ === 'bajaj' ? 1.12 : 1.0)) / (1 + pr.rayDist * 0.024);
          const item = {
            id: v._aid, ref: v, x: vx, z: vz,
            vx: dirX * spd, vz: dirZ * spd,
            spd, acc, type: typ, isToll: !!e.isToll,
            braking: acc < -1.0 || (v.brake || 0) > 0.65, pr, score,
          };
          if (topVehs.length < 4) {
            topVehs.push(item);
          } else {
            let minI = 0;
            for (let k = 1; k < 4; k++) if (topVehs[k].score < topVehs[minI].score) minI = k;
            if (score > topVehs[minI].score) topVehs[minI] = item;
          }
        }
      }

      if (!e.isToll && d2 < eventR2) {
        const isHardBrake = (acc < -1.30 || (v.brake || 0) > 0.75) && spd > 1.1;
        const isJammed = spd < 2.2;
        const isNgetem = (v.pauseT || 0) > 0.15;
        if (isHardBrake || isJammed || isNgetem) {
          const pr = frustum.projectEntity(vx, 1.2, vz, camFrame, 6, 0.85, {});
          if (pr.frustumVis > 0.35) {
            if (isHardBrake) {
              const bs = Math.max(-acc, (v.brake || 0) * 2.2) * pr.frustumVis / (1 + pr.rayDist * 0.02);
              if (bs > brakeScore) { brakeScore = bs; brakingVeh = { x: vx, z: vz, type: typ, pr }; }
            }
            if (isNgetem) {
              const ns = pr.frustumVis * pr.focusW / (1 + pr.rayDist * 0.02);
              if (ns > ngetemScore) { ngetemScore = ns; ngetemCand = { x: vx, z: vz, type: typ, pr, reason: 'ngetem' }; }
            }
            if (isHardBrake || isJammed) {
              const hSc = (isHardBrake ? 1.85 : 0.75 + Math.random() * 0.6) * pr.frustumVis * pr.focusW / (1 + pr.rayDist * 0.015);
              if (hSc > hScore1) {
                hScore2 = hScore1; honkCand2 = honkCand;
                hScore1 = hSc; honkCand = { x: vx, z: vz, type: typ, pr, reason: isHardBrake ? 'hardbrake' : 'macet' };
              } else if (hSc > hScore2) {
                hScore2 = hSc; honkCand2 = { x: vx, z: vz, type: typ, pr, reason: 'macet' };
              }
            }
          }
        }
      }
    };

    // Fast O(k_local) scan over 512 m spatial edge buckets (`ctx.EDGE_TILES`)!
    if (EDGE_TILES && EDGE_TILES.length) {
      for (let ti = 0; ti < EDGE_TILES.length; ti++) {
        const tl = EDGE_TILES[ti];
        if (!tl.occ.length) continue;
        const maxSpan = tl.half + rad + 120;
        if (Math.abs(tl.cx - camX) > maxSpan || Math.abs(tl.cz - camZ) > maxSpan) continue;
        const occ = tl.occ;
        for (let ei = 0; ei < occ.length; ei++) {
          const e = occ[ei];
          const edx = e.midX - camX, edz = e.midZ - camZ;
          const eReach = rad + (e.pl?.L || 60) * 0.5 + 30;
          if (edx * edx + edz * edz > eReach * eReach) continue;

          // Detect live traffic-light RED -> GREEN release on occupied queued edges near camera!
          if (e.light && sigState && e._vehCnt >= 2 && edx * edx + edz * edz < eventR2) {
            const stNow = sigState(e.light.sig, e.light.grp);
            const prevSt = _prevSigState.get(e);
            _prevSigState.set(e, stNow);
            if (prevSt === 0 && stNow === 2) greenReleases++;
          }

          const lanes = e.veh;
          for (let li = 0; li < lanes.length; li++) {
            const L = lanes[li];
            for (let k = 0; k < L.length; k++) {
              evalVehicle(L[k], e);
            }
          }
        }
      }
    } else if (VEH && VEH.length) {
      for (let i = 0; i < VEH.length; i++) {
        const v = VEH[i];
        if (v && v.e) evalVehicle(v, v.e);
      }
    }

    _signalSurgeBoost = Math.max(0, _signalSurgeBoost * Math.exp(-scanDt * 0.9) + greenReleases * 0.65);
    topVehs.sort((a, b) => b.score - a.score);

    const normArea = Math.max(0.22, Math.pow(rad / 170, 1.65));
    const scaleQ = 1 / (8.0 * normArea);
    const totalW = wAll + 0.001;
    const rawDensity = clamp(wAll / (16 * normArea), 0, 1.3);

    const slowFrac = slowW / totalW;
    const fastFrac = fastW / totalW;
    const macetK = clamp(slowFrac * clamp(rawDensity * 1.45, 0, 1.15), 0, 1);
    const flowK  = clamp(fastFrac * 0.85 + (1 - slowFrac) * 0.35, 0, 1);
    const launchK = clamp(launchW / (4.2 * normArea) + _signalSurgeBoost, 0, 1.15);
    const dieselDens = clamp(dieselW / (6.0 * normArea), 0, 1.2);
    const scooterSwarmK = clamp(scooterW / (4.5 * normArea), 0, 1);

    let tolDirX = 0, tolDirZ = -0.8;
    if (tolW > 0.01) {
      const m = Math.hypot(tolRxSum, tolRzSum) || 1;
      tolDirX = tolRxSum / m;
      tolDirZ = tolRzSum / m;
    }

    return {
      trafQuad: [
        clamp(qW[0] * scaleQ, 0, 1.35),
        clamp(qW[1] * scaleQ, 0, 1.35),
        clamp(qW[2] * scaleQ, 0, 1.35),
        clamp(qW[3] * scaleQ, 0, 1.35),
      ],
      avgSpd: wAll > 0.01 ? spdSum / wAll : 7,
      tolDens: clamp(tolW / (9.0 * normArea), 0, 1.35),
      tolSpd: tolW > 0.01 ? tolSpdSum / tolW : 16,
      tolDirX, tolDirZ,
      macetK, flowK, launchK, dieselDens, scooterSwarmK,
      visitedVehs, greenReleases,
      topVehs, honkCand, honkCand2, ngetemCand, brakingVeh,
    };
  }

  /** Schedule-accurate & viewport-tight live NPC crowd sampler over ctx.PEDS. */
  function sampleCrowdInView(camFrame, sched) {
    const PEDS = ctx.PEDS;
    if (!PEDS || !PEDS.length || camFrame.corridorK < 0.14) return 0;
    const { camX, camZ, rightX, rightZ, fwdX, fwdZ, vh, vw } = camFrame;
    const maxW = Math.max(30, vw * 0.62);
    const maxH = Math.max(28, vh * 0.66);
    const cfdOn = (sched?.cfd || 0) >= 0.08;
    const jumatOn = (sched?.jumat || 0) >= 0.08;
    const pklOn = (sched?.nightPKL || 0) >= 0.08;
    const warungOn = Math.max(sched?.midday || 0, (sched?.nightPKL || 0) * 0.55) >= 0.08;

    let cnt = 0;
    const stride = PEDS.length > 900 ? 2 : 1;
    for (let i = 0; i < PEDS.length; i += stride) {
      const p = PEDS[i];
      if (!p || p.x == null) continue;
      const role = p.role;
      if (role) {
        if (role === 'cfd' && !cfdOn) continue;
        if (role === 'jumat' && !jumatOn) continue;
        if (role === 'pkl' && !pklOn) continue;
        if (role === 'warung' && !warungOn) continue;
      }
      const dx = p.x - camX, dz = p.z - camZ;
      const rx = dx * rightX + dz * rightZ;
      if (Math.abs(rx) > maxW) continue;
      const fwd = dx * fwdX + dz * fwdZ;
      if (Math.abs(fwd) > maxH) continue;
      cnt += stride;
    }
    const normCap = clamp(vh * 0.28, 18, 56);
    return clamp(cnt / normCap, 0, 1.0);
  }

  /** Count active visible Car Free Day bicycles in view. */
  const _bikeBuf = [0, 0, 0, 0];
  function sampleCfdBikesInView(camFrame, cfdK) {
    const BIKES = ctx.CFD_BIKES;
    if (!BIKES || !BIKES.length || cfdK < 0.08 || camFrame.corridorK < 0.20) return 0;
    const { camX, camZ, rightX, rightZ, fwdX, fwdZ, vh, vw } = camFrame;
    const maxW = Math.max(35, vw * 0.65);
    const maxH = Math.max(30, vh * 0.68);
    let cnt = 0;
    for (let i = 0; i < BIKES.length; i++) {
      const b = BIKES[i];
      const pl = b?.e?.pl;
      if (!pl || !pl.atInto) continue;
      pl.atInto(clamp(b.s || 0, 0, pl.L), _bikeBuf);
      const dx = _bikeBuf[0] - camX, dz = _bikeBuf[1] - camZ;
      if (Math.abs(dx * rightX + dz * rightZ) > maxW) continue;
      if (Math.abs(dx * fwdX + dz * fwdZ) > maxH) continue;
      cnt++;
    }
    return cnt;
  }

  /**
   * Frame-rate-independent two-tier audio step called every rendered frame from frame-loop.js.
   *   Tier A (~28 Hz): camera sync, HRTF coordinates, moving entity Doppler/filters, sample decks.
   *   Tier B (~6.5 Hz or on camera jump/proj flip): O(k) tile traffic scan, GIS zones, residency.
   */
  function step(dt, t) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.12);
    _zoomDirVel *= Math.exp(-safeDt * 9.5);
    if (Math.abs(_zoomDirVel) < 0.002) _zoomDirVel = 0;
    if (!ready || muted || !ac || ac.state !== 'running' || !ambience || !entities) return;

    _ctrlAcc += safeDt;
    _scanAcc += safeDt;
    if (_ctrlAcc < CONTROL_DT) return;

    const tStartMs = performance.now();
    const stepDt = _ctrlAcc;
    _ctrlAcc = 0;

    if (_lastCtrlWallMs > 0) {
      const instHz = 1000 / Math.max(8, tStartMs - _lastCtrlWallMs);
      _ctrlHzEma = _ctrlHzEma > 0 ? (_ctrlHzEma * 0.85 + instHz * 0.15) : instHz;
    }
    _lastCtrlWallMs = tStartMs;

    const now = ac.currentTime;
    const camFrame = frustum.captureCamFrame(_zoomDirVel, stepDt);
    const {
      camX, camZ, zoom, zNorm, earY, vh, rightX, rightZ, fwdX, fwdZ,
      macroK, skyK, corridorK, microK, groundPresence, airLPF,
      heliZoomGate, jetZoomGate, trainZoomGate,
      celK, diveVel, ascendVel, signedZoomVel,
    } = camFrame;
    const { ENV, CITY_SCHED, U, windAt, gustAt, rainAtJS } = ctx;

    // 0) Teleport & time-scrub anti-burst telemetry -> Event Director
    const camJumpM = _prevCamX == null ? 0 : Math.hypot(camX - _prevCamX, camZ - _prevCamZ);
    const rawDh = _prevHour == null ? 0 : Math.abs(ENV.hour - _prevHour);
    const deltaHour = Math.min(rawDh, 24 - rawDh);
    _prevCamX = camX; _prevCamZ = camZ; _prevHour = ENV.hour;
    director.beginTick(now, stepDt, camJumpM, deltaHour);

    // 1) Time-of-Day + Weather & Rain Cells (lightweight)
    const tod = computeTimeOfDayWeights(ENV.hour);
    const wVec = windAt ? windAt(camX, camZ, t) : [2, 1];
    const wx = wVec[0] || 0, wz = wVec[1] || 0;
    const windMag = Math.hypot(wx, wz);
    const windDirX = windMag > 0.2 ? (wx * rightX + wz * rightZ) / windMag : 0;
    const windDirZ = windMag > 0.2 ? -(wx * fwdX + wz * fwdZ) / windMag : -0.4;
    const gustK = gustAt ? clamp(gustAt(camX, camZ, t) * 0.72, 0, 1.5) : 0.2;

    const rainLocal = rainAtJS ? clamp(rainAtJS(camX, camZ), 0, 1.25) : 0;
    const rainQuad = [0, 0, 0, 0];
    let rainBroad = 0, panNum = 0, panDen = 0;
    const cells = U.uRainCell?.value;
    if (cells) {
      const span = Math.max(150, vh * 0.78);
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        if (!c || c.w <= 0.01) continue;
        const dx = c.x - camX, dz = c.y - camZ;
        const d = Math.hypot(dx, dz);
        const reach = Math.max(c.z * 2.3, 320);
        const w = c.w * (1 - smoothstep(c.z * 0.35, reach, d));
        if (w > 0.005) {
          rainBroad = Math.max(rainBroad, w);
          const rx = dx * rightX + dz * rightZ;
          const fwd = dx * fwdX + dz * fwdZ;
          const lr = clamp(0.5 + rx / span, 0, 1);
          const fb = clamp(0.5 - fwd / span, 0, 1);
          rainQuad[0] = Math.max(rainQuad[0], w * (1 - lr) * (1 - fb) * 1.45);
          rainQuad[1] = Math.max(rainQuad[1], w * lr       * (1 - fb) * 1.45);
          rainQuad[2] = Math.max(rainQuad[2], w * (1 - lr) * fb       * 1.45);
          rainQuad[3] = Math.max(rainQuad[3], w * lr       * fb       * 1.45);
          panNum += clamp(rx / span, -1, 1) * w;
          panDen += w;
        }
      }
    }
    const rainPanVal = panDen > 0.01 ? panNum / panDen : 0;
    const wxMode = ENV.wxMode || 0;
    const anyRain = clamp(ENV.anyRain || 0, 0, 1.35);
    const rainT = clamp(ENV.rainT || 0, 0, 1);
    const stormK = clamp(Math.max(ENV.stormT || 0, ctx.cloudU?.uStormK?.value || 0), 0, 1);
    if (wxMode === 2) rainBroad = Math.max(rainBroad, anyRain * 0.58, rainT * 0.72);
    else if (wxMode === 3) rainBroad = Math.max(rainBroad, anyRain * 0.88, rainT * 0.95, stormK * 0.75);
    const rainLocalEff = wxMode === 3
      ? Math.max(rainLocal, rainBroad * 0.62)
      : wxMode === 2
      ? Math.max(rainLocal, rainBroad * 0.42)
      : rainLocal;
    const wetK = clamp(Math.max(rainLocalEff * 1.15, (U.uWet?.value || 0) * 0.55), 0, 1);
    const ptrWhoosh = clamp((U.uClPtr?.value?.w || 0) * 0.65 + (U.uPush?.value?.z || 0) * 0.22, 0, 1);

    // 2) TIER B — Environment Scan (~6.5 Hz, OR instant on teleport / >30m pan / projection change)
    const movedSinceScan = Math.hypot(camX - _lastScanCamX, camZ - _lastScanCamZ);
    const needScan = !_cachedScan || _scanAcc >= SCAN_DT || camFrame.teleported || camFrame.projChanged || movedSinceScan > 32;
    const cfdK = CITY_SCHED?.cfd || 0;

    if (needScan) {
      const scanT0 = performance.now();
      const scanDt = Math.max(0.03, _scanAcc);
      _scanAcc = 0;
      if (_lastScanWallMs > 0) {
        const instScanHz = 1000 / Math.max(16, scanT0 - _lastScanWallMs);
        _scanHzEma = _scanHzEma > 0 ? (_scanHzEma * 0.8 + instScanHz * 0.2) : instScanHz;
      }
      _lastScanWallMs = scanT0;
      _lastScanCamX = camX;
      _lastScanCamZ = camZ;

      // OSM Acoustic GIS Multi-Zone Field Evaluation (equal-power overlapping zones!)
      const immediateGis = !_cachedGis || camFrame.teleported;
      _cachedGis = gis.sampleAt(camX, camZ, tod, rainLocalEff, wetK, scanDt, immediateGis);

      // 4-Quadrant Park Green Sampling from GIS raster
      const qOff = clamp(vh * 0.28, 28, 190);
      const qFL = gis.sampleSurfaceMix(camX + (-rightX + fwdX) * qOff, camZ + (-rightZ + fwdZ) * qOff, wetK).grass;
      const qFR = gis.sampleSurfaceMix(camX + ( rightX + fwdX) * qOff, camZ + ( rightZ + fwdZ) * qOff, wetK).grass;
      const qRL = gis.sampleSurfaceMix(camX + (-rightX - fwdX) * qOff, camZ + (-rightZ - fwdZ) * qOff, wetK).grass;
      const qRR = gis.sampleSurfaceMix(camX + ( rightX - fwdX) * qOff, camZ + ( rightZ - fwdZ) * qOff, wetK).grass;
      _cachedGreenQuad = [clamp(qFL * 1.6, 0, 1), clamp(qFR * 1.6, 0, 1), clamp(qRL * 1.6, 0, 1), clamp(qRR * 1.6, 0, 1)];
      _cachedGreenK = clamp(Math.max(_cachedGis.fields.park, (_cachedGreenQuad[0] + _cachedGreenQuad[1] + _cachedGreenQuad[2] + _cachedGreenQuad[3]) * 0.25), 0, 1);

      _cachedCanyonH = frustum.sampleCanyonHeight(camX, camZ);
      _cachedCrowd = sampleCrowdInView(camFrame, CITY_SCHED);
      _cachedCfdBikes = sampleCfdBikesInView(camFrame, cfdK);

      const scanRad = clamp(vh * 0.72, 42, 480);
      _cachedScan = scanTrafficSpatial(camFrame, scanRad, scanDt);

      // Zone- & Stratum-Driven Sample Residency Update (lazy decode only what's relevant!)
      const prevVoiceStats = entities.getStats();
      sampleBank?.ensureForContext({
        highway: _cachedGis.fields.highway,
        tolDens: _cachedScan.tolDens,
        market: _cachedGis.fields.market,
        crowd: _cachedCrowd,
        nightlife: _cachedGis.fields.nightlife,
        rail: _cachedGis.fields.rail,
        station: _cachedGis.fields.station,
        nearRail: (prevVoiceStats?.nearestTrainDist || 9999) < 620,
        hasKai: true,
        nearJet: (prevVoiceStats?.nearestJetDist || 9999) < 1100,
        nearHeli: (prevVoiceStats?.nearestHeliDist || 9999) < 750,
        skyK,
        heliGate: heliZoomGate,
        rain: rainLocalEff,
        storm: stormK,
        wxMode,
      });

      const scanDur = performance.now() - scanT0;
      _scanCpuMsEma = _scanCpuMsEma > 0 ? (_scanCpuMsEma * 0.8 + scanDur * 0.2) : scanDur;
    }

    const scan = _cachedScan;
    const gisNow = _cachedGis;
    const canyonH = _cachedCanyonH;
    const greenK = _cachedGreenK;
    const greenQuad = _cachedGreenQuad;

    // 3) Blend directional arterial/highway flank influence when standing in a park beside a major road
    const tq = scan.trafQuad.slice();
    if (gisNow.fields.park > 0.35 && gisNow.dirs.arterial[2] > 0.15) {
      const [adx, adz, ag] = gisNow.dirs.arterial;
      const rx = adx * rightX + adz * rightZ;
      const fwd = adx * fwdX + adz * fwdZ;
      const lr = clamp(0.5 + rx * 0.5, 0, 1);
      const fb = clamp(0.5 - fwd * 0.5, 0, 1);
      const flank = ag * 0.22 * (1 - macroK);
      tq[0] += flank * (1 - lr) * (1 - fb);
      tq[1] += flank * lr       * (1 - fb);
      tq[2] += flank * (1 - lr) * fb;
      tq[3] += flank * lr       * fb;
    }

    // 4) Master Tonal Balance + Multi-Environment Acoustic Space Morph (7 Spaces + Surface Acoustics!)
    const todTiltDb = tod.pagiK * 1.6 - tod.malamK * 1.1 - tod.diniHariK * 2.0 - celK * 3.2;
    safeSetTarget(toneShelf.gain, todTiltDb, now, 0.14);
    acousticSpace?.updateSpace(gisNow.reverbMix, gisNow.surfaceMix, wetK, earY, tod.diniHariK > 0.4 || U.uNight.value > 0.55, now);

    const dominantRegion = macroK >= 0.65 ? 'JAKARTA_MACRO' : gisNow.dominantRegion;

    const state = {
      vh, zoom, zNorm, earY,
      dominantStratum: camFrame.dominantStratum,
      macroK, skyK, corridorK, microK, groundPresence, airLPF,
      heliZoomGate, jetZoomGate, trainZoomGate,
      hour: ENV.hour,
      nightK: U.uNight.value,
      celK,
      ...tod,
      trafQuad: tq,
      tolDens: scan.tolDens, tolSpd: scan.tolSpd, tolDirX: scan.tolDirX, tolDirZ: scan.tolDirZ,
      macetK: scan.macetK, flowK: scan.flowK, launchK: scan.launchK,
      dieselDens: scan.dieselDens, scooterSwarmK: scan.scooterSwarmK,
      trafficDensity: clamp((tq[0] + tq[1] + tq[2] + tq[3]) * 0.34, 0, 1.3),
      trafficSpeed: scan.avgSpd,
      rushK: CITY_SCHED?.rush || 0,
      jamK: CITY_SCHED?.jamK || 0,
      cfdK,
      cfdBikeCount: _cachedCfdBikes,
      jumatK: CITY_SCHED?.jumat || 0,
      pklK: CITY_SCHED?.nightPKL || 0,
      lateNightK: tod.diniHariK,
      windMag, windDirX, windDirZ, gustK, canyonH,
      greenK, greenQuad,
      wetK, rainLocal: rainLocalEff, rainBroad, rainQuad, rainPanVal, stormK, wxMode, simTime: t,
      diveVel, ascendVel, signedZoomVel, ptrWhoosh,
      crowdInView: _cachedCrowd,
      hubActivity: gisNow.socialEnergy,
      nightlifeK: gisNow.regionNightlifeK,
      parkSportK: gisNow.regionParkK,
      regionParkK: gisNow.regionParkK,
      regionMarketK: gisNow.regionMarketK,
      regionNightlifeK: gisNow.regionNightlifeK,
      regionCbdK: gisNow.regionCbdK,
      regionIndK: gisNow.regionIndK,
      regionResK: gisNow.regionResK,
      regionUnderpassK: gisNow.regionUnderpassK,
      regionHighwayK: gisNow.regionHighwayK,
      dominantRegion,
      dominantZoneLabel: gisNow.dominantZoneLabel,
      dominantCategory: gisNow.dominantCategory,
      topZones: gisNow.topZones,
      gisFields: gisNow.fields,
      reverbMix: gisNow.reverbMix,
      surfaceMix: gisNow.surfaceMix,
      listener: {
        pos: camFrame.listenerPos.map(v => +v.toFixed(1)),
        yawDeg: Math.round((camFrame.yaw * 180) / Math.PI),
        pitchDeg: Math.round((camFrame.pitchRad * 180) / Math.PI),
        proj: camFrame.isPersp ? 'PERSP' : 'ORTHO',
      },
      heroDuck: director.heroDuck,
    };

    // 5) TIER A — Spatial Entities + Ambience Beds + AudioContext-Clock Sample Decks
    entities.update(ctx, camFrame, scan, state, stepDt, t, now);
    state.heroDuck = director.heroDuck;
    ambience.update(state, now);
    sampleBank?.tick(now);

    state.voices = entities.getStats();
    state.activeEmitters = entities.getActiveEmitters();
    state.space = acousticSpace?.getTelemetry?.() || null;
    state.perf = {
      controlHz: +_ctrlHzEma.toFixed(1),
      scanHz: +_scanHzEma.toFixed(1),
      controlCpuMs: +_ctrlCpuMsEma.toFixed(2),
      scanCpuMs: +_scanCpuMsEma.toFixed(2),
      visitedVehs: scan.visitedVehs,
      occlusionCache: occlusion.getStats(),
    };
    _lastState = state;

    const ctrlDur = performance.now() - tStartMs;
    _ctrlCpuMsEma = _ctrlCpuMsEma > 0 ? (_ctrlCpuMsEma * 0.85 + ctrlDur * 0.15) : ctrlDur;

    if (_dbgOn) updateAudioDebug();
  }

  // ==================== REPRODUCIBLE 14 AUDIO VALIDATION SCENARIOS ====================
  const jumpCam = (x, z, zoom, opts = {}) => {
    if (!ctx.CAM) return;
    ctx.CAM.goal.x = x; ctx.CAM.goal.z = z; ctx.CAM.goal.zoom = zoom;
    if (!opts.smooth) {
      ctx.CAM.cur.x = x; ctx.CAM.cur.z = z; ctx.CAM.cur.zoom = zoom;
      if (ctx.CAM.vel) for (const k in ctx.CAM.vel) ctx.CAM.vel[k] = 0;
    }
    if (opts.hour !== undefined && ctx.ENV) {
      ctx.ENV.realtime = false;
      ctx.ENV.hour = opts.hour;
      ctx.CITY_SCHED?.update?.(opts.hour);
    }
    if (opts.wxMode !== undefined && ctx.ENV) {
      ctx.ENV.wxMode = opts.wxMode;
      ctx.ENV.rainT = opts.wxMode >= 2 ? (opts.wxMode === 3 ? 1.0 : 0.72) : 0;
      ctx.ENV.stormT = opts.wxMode === 3 ? 1.0 : 0;
      ctx.ENV.anyRain = opts.wxMode >= 2 ? 1.0 : 0;
      if (ctx.U?.uWet) ctx.U.uWet.value = opts.wxMode >= 2 ? 0.85 : 0.0;
    }
  };
  const ll = (lon, lat) => (ctx.toXZ ? ctx.toXZ(lon, lat) : [0, 0]);

  const SCENARIOS = [
    { id: 1, key: 'full_city_overview', name: '1. Full City Overview', run: () => { const [x, z] = ll(110.3670, -7.7829); jumpCam(x, z, 0.24, { hour: 11.0, wxMode: 0 }); } },
    { id: 2, key: 'urban_skyline', name: '2. Malioboro Corridor', run: () => { const [x, z] = ll(110.3658, -7.7926); jumpCam(x, z, 1.45, { hour: 15.5, wxMode: 0 }); } },
    { id: 3, key: 'dense_traffic_corridor', name: '3. Dense Traffic Corridor', run: () => { const [x, z] = ll(110.3670, -7.7829); jumpCam(x, z, 4.4, { hour: 17.6, wxMode: 0 }); } },
    { id: 4, key: 'traditional_market', name: '4. Traditional Market (Beringharjo)', run: () => { const [x, z] = ll(110.3656, -7.7988); jumpCam(x, z, 5.6, { hour: 10.5, wxMode: 0 }); } },
    { id: 5, key: 'urban_park', name: '5. Urban Park (UGM / Kraton)', run: () => { const [x, z] = ll(110.3775, -7.7714); jumpCam(x, z, 5.4, { hour: 7.2, wxMode: 0 }); } },
    { id: 6, key: 'railway_corridor', name: '6. Railway Corridor (Stasiun Tugu)', run: () => { const [x, z] = ll(110.3635, -7.7892); jumpCam(x, z, 4.8, { hour: 8.5, wxMode: 0 }); } },
    { id: 7, key: 'train_passing_camera', name: '7. Train Passing Camera', run: () => {
      const tr = (ctx.TRAINS || []).find(t => t && t.idle <= 0 && (t.v || 0) > 4 && t.c?.pl);
      if (tr) { const p = [0, 0, 0, 0]; tr.c.pl.atInto(clamp(tr.h, 0, tr.c.pl.L), p); jumpCam(p[0], p[1], 7.8, { hour: 9.0, wxMode: 0 }); }
      else { const [x, z] = ll(110.3635, -7.7892); jumpCam(x, z, 7.5, { hour: 9.0, wxMode: 0 }); }
    } },
    { id: 8, key: 'train_arrival_departure', name: '8. Train Arrival & Departure', run: () => {
      const dw = (ctx.TRAINS || []).find(t => t && t.idle <= 0 && t.dwell > 0 && t.c?.pl);
      if (dw) { const p = [0, 0, 0, 0]; dw.c.pl.atInto(clamp(dw.h, 0, dw.c.pl.L), p); jumpCam(p[0], p[1], 7.2, { hour: 8.2, wxMode: 0 }); }
      else { const [x, z] = ll(110.3635, -7.7892); jumpCam(x, z, 6.8, { hour: 8.2, wxMode: 0 }); }
    } },
    { id: 9, key: 'railway_crossing', name: '9. Railway Crossing (JPL)', run: () => {
      const jpls = ctx.railCrossings?.jpls || ctx.WORLD_ANCHORS?.railCrossings || [];
      const j = jpls.find(x => x.warn || x.closed) || jpls[0];
      if (j) jumpCam(j.x, j.z, 6.4, { hour: 8.5, wxMode: 0 });
      else { const [x, z] = ll(110.3635, -7.7892); jumpCam(x, z, 6.4, { hour: 8.5, wxMode: 0 }); }
    } },
    { id: 10, key: 'rainy_commercial_street', name: '10. Rainy Commercial Street', run: () => { const [x, z] = ll(110.3658, -7.7926); jumpCam(x, z, 5.4, { hour: 16.5, wxMode: 2 }); } },
    { id: 11, key: 'nightlife_area', name: '11. Nightlife Area (Malioboro / Tugu)', run: () => { const [x, z] = ll(110.3658, -7.7926); jumpCam(x, z, 5.8, { hour: 21.5, wxMode: 0 }); } },
    { id: 12, key: 'rapid_zoom_pan', name: '12. Rapid Zoom & Pan Sweep', run: () => {
      const [x1, z1] = ll(106.8271, -6.1754);
      const [x2, z2] = ll(106.8230, -6.1950);
      jumpCam(x1, z1, 0.55, { hour: 14.0, wxMode: 0 });
      setTimeout(() => jumpCam(x2, z2, 9.5, { smooth: true }), 120);
    } },
    { id: 13, key: 'camera_teleport', name: '13. Camera Teleport (Monas -> SCBD)', run: () => {
      const [x1, z1] = ll(106.8271, -6.1754);
      const [x2, z2] = ll(106.8082, -6.2262);
      jumpCam(x1, z1, 5.0, { hour: 13.0, wxMode: 0 });
      setTimeout(() => jumpCam(x2, z2, 5.5), 180);
    } },
    { id: 14, key: 'tab_background_resume', name: '14. Tab Suspend & Resume Check', run: () => {
      if (!ac) return;
      ac.suspend().then(() => setTimeout(() => { reconcileAudioState(); }, 250)).catch(() => {});
    } },
  ];

  function runScenario(idOrKey) {
    const sc = SCENARIOS.find(s => s.id === idOrKey || s.key === idOrKey);
    if (!sc) return null;
    sc.run();
    return { id: sc.id, key: sc.key, name: sc.name };
  }

  // ==================== UPGRADED ?audiodebug TELEMETRY HUD ====================
  const _dbgOn = typeof location !== 'undefined' && new URLSearchParams(location.search).has('audiodebug');
  let _dbgBox = null;
  let _dbgPre = null;
  let _dbgSuitePre = null;
  let _suiteRunning = false;

  async function runAllScenarios(dwellMs = 750) {
    if (_suiteRunning) return null;
    _suiteRunning = true;
    setMuted(false, false);
    await ensureStarted();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(650);
    const results = [];
    for (let i = 0; i < SCENARIOS.length; i++) {
      const sc = SCENARIOS[i];
      sc.run();
      await wait(sc.id >= 12 ? Math.max(1050, dwellMs) : dwellMs);
      const snap = getDebugSnapshot();
      results.push({
        id: sc.id,
        key: sc.key,
        zone: snap.zone,
        cat: snap.category,
        stratum: snap.strata?.dominant || '?',
        earY: snap.strata?.earY ?? -1,
        space: snap.space?.dominantSpace || '?',
        dBFS: snap.dBFS?.master ?? -99,
        ctrlHz: snap.perf?.controlHz ?? 0,
        scanHz: snap.perf?.scanHz ?? 0,
        cpuMs: snap.perf?.controlCpuMs ?? 0,
        tileVehs: snap.perf?.visitedVehs ?? 0,
        voices: snap.voices?.totalActiveVoices ?? 0,
        emitters: snap.activeEmitters?.length ?? 0,
        smpLoaded: snap.samples?.loaded ?? 0,
        smpTotal: snap.samples?.total ?? 0,
        smpMB: snap.samples?.decodedMB ?? 0,
        smpFail: snap.samples?.failed ?? 0,
        acState: snap.acState,
      });
      if (_dbgSuitePre) {
        _dbgSuitePre.textContent = formatSuiteReport(results, i + 1, SCENARIOS.length);
      }
    }
    _suiteRunning = false;
    if (_dbgBox) _dbgBox.dataset.suiteDone = '1';
    window.__audioSuiteResults = results;
    return results;
  }

  function formatSuiteReport(rows, doneN, totalN) {
    const hdr = `\n--- 14-SCENARIO SUITE (${doneN}/${totalN}) ---\nID  STRAT   EAR  dBFS  cHz  sHz  CPU   tVeh V/E  SMP(MB,f)  SPACE            ZONE`;
    const lines = rows.map(r =>
      `S${String(r.id).padEnd(2)} ${String(r.stratum).slice(0, 6).padEnd(6)} ${String(r.earY).padStart(4)}m ${String(r.dBFS).padStart(5)} ${String(r.ctrlHz).padStart(4)} ${String(r.scanHz).padStart(4)} ${String(r.cpuMs).padStart(4)}ms ${String(r.tileVehs).padStart(4)} ${r.voices}/${r.emitters}  ${r.smpLoaded}/${r.smpTotal}(${r.smpMB}M,f${r.smpFail}) ${String(r.space).slice(0, 15).padEnd(15)} ${String(r.zone).slice(0, 28)}`
    );
    return hdr + '\n' + lines.join('\n');
  }

  function getDebugSnapshot() {
    const s = _lastState;
    const sb = sampleBank?.getStats?.() || null;
    return {
      version: 'v7-acoustic-world',
      fsmState,
      acState: ac?.state || 'uninitialized',
      latencyHint: latencyMode,
      baseLatencyMs: ac?.baseLatency ? +(ac.baseLatency * 1000).toFixed(1) : null,
      outputLatencyMs: ac?.outputLatency ? +(ac.outputLatency * 1000).toFixed(1) : null,
      worklet: !!ambience?.isWorklet,
      hrtf: entities ? entities.hrtf : true,
      gisZonesTotal: gis.getZoneCount(),
      staticEmittersTotal: gis.getStaticEmitterCount(),
      zone: s?.dominantZoneLabel || 'UNINIT',
      category: s?.dominantCategory || 'none',
      topZones: s?.topZones || [],
      listener: s?.listener || null,
      strata: s ? { dominant: s.dominantStratum, zoom: +s.zoom.toFixed(2), zNorm: +s.zNorm.toFixed(2), earY: Math.round(s.earY), macro: +s.macroK.toFixed(2), sky: +s.skyK.toFixed(2), corr: +s.corridorK.toFixed(2), micro: +s.microK.toFixed(2) } : null,
      space: s?.space || null,
      surfaceMix: s?.surfaceMix || null,
      categoryGains: { ...catGainValues },
      dBFS: readMeters(),
      voices: s?.voices || null,
      activeEmitters: s?.activeEmitters || [],
      samples: sb,
      perf: s?.perf || null,
      director: director.getStats(),
    };
  }

  const updateAudioDebug = () => {
    if (!_dbgOn || typeof document === 'undefined') return;
    if (!_dbgBox) {
      _dbgBox = document.createElement('div');
      _dbgBox.id = 'audio-debug-hud';
      _dbgBox.style.cssText = 'position:fixed;top:12px;left:12px;z-index:9999;background:rgba(9,13,19,0.92);color:#d7f3e3;font:10.5px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;padding:8px 10px;border-radius:6px;max-width:740px;max-height:84vh;overflow:auto;border:1px solid rgba(120,210,170,0.28);';
      const bar = document.createElement('div');
      bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:3px;margin-bottom:6px;';
      const runAllBtn = document.createElement('button');
      runAllBtn.id = 'audio-run-all';
      runAllBtn.textContent = 'Run S1-S14';
      runAllBtn.style.cssText = 'padding:2px 7px;background:#1b6e4c;color:#fff;border:1px solid #45b887;border-radius:3px;cursor:pointer;font:700 10px monospace;';
      runAllBtn.onclick = () => { runAllScenarios(750); };
      bar.appendChild(runAllBtn);
      for (const sc of SCENARIOS) {
        const btn = document.createElement('button');
        btn.id = `audio-sc-${sc.id}`;
        btn.textContent = `S${sc.id}`;
        btn.title = sc.name;
        btn.style.cssText = 'padding:2px 5px;background:#1e3a4c;color:#e5f7ee;border:1px solid #35677f;border-radius:3px;cursor:pointer;font:700 9.5px monospace;';
        btn.onclick = () => { setMuted(false, false); ensureStarted(); runScenario(sc.id); };
        bar.appendChild(btn);
      }
      _dbgPre = document.createElement('pre');
      _dbgPre.style.cssText = 'margin:0;white-space:pre;pointer-events:none;';
      _dbgSuitePre = document.createElement('pre');
      _dbgSuitePre.id = 'audio-suite-report';
      _dbgSuitePre.style.cssText = 'margin:4px 0 0;white-space:pre;color:#a8e6cf;pointer-events:none;';
      _dbgBox.appendChild(bar);
      _dbgBox.appendChild(_dbgPre);
      _dbgBox.appendChild(_dbgSuitePre);
      document.body.appendChild(_dbgBox);
    }
    const s = _lastState;
    if (!s) {
      _dbgPre.textContent = `AUDIO v7 ACOUSTIC WORLD | fsm=${fsmState} ac=${ac?.state || 'uninit'} muted=${muted} gisZones=${gis.getZoneCount()} staticEmitters=${gis.getStaticEmitterCount()}\nClick canvas or "Run S1-S14" to unlock Web Audio & run live telemetry.`;
      return;
    }
    const v = s.voices || {};
    const ev = v.events || {};
    const m = readMeters() || {};
    const ds = director.getStats();
    const sb = sampleBank?.getStats?.() || { loaded: 0, total: 0, activeDecks: 0, decodedMB: 0, budgetMB: 48, failed: 0, failedKeys: [], activeDeckList: [] };
    const sp = s.space || {};
    const pf = s.perf || {};
    const znStr = (s.topZones || []).map(z => `${z.name}(${z.weight.toFixed(2)})`).join(' + ') || 'none';
    const deckStr = (sb.activeDeckList || []).map(d => `${d.label}:${d.key}`).join(', ') || 'idle';
    const emLines = (s.activeEmitters || []).slice(0, 7).map(e =>
      `  ${e.id.padEnd(11)} ${e.type.padEnd(13)} d=${String(e.dist3D).padStart(4)}m pos=[${e.worldPos.join(',')}] hrtf=[${e.hrtf.join(',')}] dop=${e.doppler.toFixed(2)} occ=${e.occlusion.toFixed(2)} rev=${e.reverbSend.toFixed(2)} ${e.lifecycle}`
    ).join('\n');

    _dbgPre.textContent =
      `AUDIO v7 ACOUSTIC WORLD | fsm=${fsmState} ac=${ac?.state} lat=${latencyMode}(${ac?.baseLatency ? (ac.baseLatency * 1000).toFixed(0) : '?'}ms) worklet=${!!ambience?.isWorklet} hrtf=${entities?.hrtf}\n` +
      `SCHED: ctrl=${pf.controlHz || 0}Hz (${pf.controlCpuMs || 0}ms) | scan=${pf.scanHz || 0}Hz (${pf.scanCpuMs || 0}ms) | tileVehs=${pf.visitedVehs || 0} | occCache=${pf.occlusionCache?.size || 0}(hit=${pf.occlusionCache?.hits || 0})\n` +
      `GIS ZONE: ${s.dominantZoneLabel} | blend: ${znStr}\n` +
      `SPACE: ${sp.dominantSpace || '?'} (open=${sp.openSend} cyn=${sp.canyonSend} enc=${sp.enclosedSend} er=${sp.erGain} lpf=${sp.wetLPF}Hz) | surfBright=${sp.surfBright}\n` +
      `LISTENER: pos=[${s.listener.pos.join(',')}] yaw=${s.listener.yawDeg}deg pitch=${s.listener.pitchDeg}deg ${s.listener.proj} | ${s.dominantStratum} z=${s.zoom.toFixed(2)} earY=${s.earY.toFixed(0)}m M/S/C/u=${s.macroK.toFixed(2)}/${s.skyK.toFixed(2)}/${s.corridorK.toFixed(2)}/${s.microK.toFixed(2)}\n` +
      `SAMPLES: ${sb.loaded}/${sb.total} loaded | mem=${sb.decodedMB}/${sb.budgetMB}MB | failed=${sb.failed}${sb.failed ? '(' + sb.failedKeys.join(',') + ')' : ''} | decks=${sb.activeDecks}/${sb.decks} [${deckStr}]\n` +
      `VOICES(${v.totalActiveVoices || 0}): jet=${v.jets || 0} heli=${v.helis || 0} trn=${v.trains || 0} veh=${v.vehs || 0} micro=${v.ctxMicro || 0} xing=${v.xingActive || 0} dep=${v.depotActive || 0} | duck=${ds.heroDuck.toFixed(2)} supp=${ds.suppressed ? 1 : 0}\n` +
      `dBFS: M=${m.master} traf=${m.traffic} trn=${m.trains} avi=${m.aviation} wx=${m.weather} eco=${m.ecology} | catG=${Object.entries(catGainValues).map(([k, val]) => `${k[0]}:${val.toFixed(1)}`).join(' ')}\n` +
      `TRAF: FL/FR/RL/RR=${s.trafQuad.map(x => x.toFixed(2)).join('/')} macet=${s.macetK.toFixed(2)} flow=${s.flowK.toFixed(2)} lnch=${s.launchK.toFixed(2)} sct=${s.scooterSwarmK.toFixed(2)} | ev(arr/wrn/hrn/clk/xng/pa/cns/thn)=${ev.arrive || 0}/${ev.departWarn || 0}/${ev.departHorn || 0}/${ev.railClacks || 0}/${ev.xingBell || 0}/${ev.stationPaIndo || 0}/${ev.construction || 0}/${ev.thunders || 0}\n` +
      `EMITTERS (${(s.activeEmitters || []).length}):\n${emLines || '  (none in active range)'}`;
  };

  function onLightning(fx, fy, fz, intensity, hasBolt, cls, meta) {
    if (!ready || muted || !ac || ac.state !== 'running' || !entities) return;
    entities.onLightning(fx, fy, fz, intensity, hasBolt, cls, frustum.captureCamFrame(_zoomDirVel), meta);
  }

  function playFeatureClick(F, sx) {
    if (muted) return;
    unlockFromGesture();
    if (!ready || !foley) return;
    const pan = typeof sx === 'number' ? clamp((sx / Math.max(1, innerWidth)) * 2 - 1, -0.8, 0.8) : 0;
    foley.playFeatureClick(F, pan);
  }

  function playCloudClick(isStorm, sx) {
    if (muted) return;
    unlockFromGesture();
    if (!ready || !foley) return;
    const pan = typeof sx === 'number' ? clamp((sx / Math.max(1, innerWidth)) * 2 - 1, -0.8, 0.8) : 0;
    foley.playCloudClick(isStorm, pan);
  }

  function playUiTick(kind, arg) {
    if (muted) return;
    unlockFromGesture();
    if (!ready || !foley) return;
    foley.playUiTick(kind, arg);
  }

  const api = {
    step,
    notifyZoom,
    onLightning,
    playFeatureClick,
    playCloudClick,
    playUiTick,
    toggle,
    setMuted,
    setVolume,
    setCategoryGain,
    setHrtf,
    unlock: unlockFromGesture,
    refreshDynamicAnchors: () => gis.refreshDynamicAnchors?.(),
    runScenario,
    runAllScenarios,
    scenarios: SCENARIOS.map(s => ({ id: s.id, key: s.key, name: s.name })),
    getDebugSnapshot,
    get muted() { return muted; },
    get volume() { return volume; },
    get ready() { return ready; },
    get fsmState() { return fsmState; },
    get hrtf() { return entities ? entities.hrtf : true; },
    get isWorklet() { return !!ambience?.isWorklet; },
    getState: () => ({
      ready,
      fsmState,
      muted,
      volume,
      latencyMode,
      hrtf: entities ? entities.hrtf : true,
      acState: ac?.state || 'uninitialized',
      isWorklet: !!ambience?.isWorklet,
      dBFS: readMeters(),
      samples: sampleBank?.getStats?.() || null,
      director: director.getStats(),
      gisZones: gis.getZoneCount(),
      staticEmitters: gis.getStaticEmitterCount(),
      crossingsCount: ctx.railCrossings?.jpls?.length || ctx.WORLD_ANCHORS?.railCrossings?.length || 0,
      last: _lastState,
    }),
  };

  ctx.audio = api;
  window.__audio = api;
  if (_dbgOn) updateAudioDebug();
  return api;
}
