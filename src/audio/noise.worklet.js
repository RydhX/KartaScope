/**
 * JakSim Living Spatial Soundscape v5 — Off-Main-Thread Physical DSP AudioWorklet.
 * Zero per-quantum allocations, 7 decorrelated phase-continuous outputs (zero loop seams!):
 *   Output 0 (4ch): 4-Quadrant Decorrelated Atmospheric/Wind/Rain Pink+Brown Noise with irrational-ratio drift
 *   Output 1 (4ch): 4-Quadrant Decorrelated Urban Traffic/Asphalt Broadband Noise with organic drift
 *   Output 2 (2ch): Aviation & Rail Turbulent Aerodynamic Noise (L, R)
 *   Output 3 (2ch): Dual-Surface Stochastic Rain Patter ('atap seng' tin roof + asphalt micro-splashes)
 *   Output 4 (2ch): 2-Voice Multi-Profile Helicopter BVI (0=H145 Polisi, 1=VIP Bell429, 2=Heavy 2-Blade Huey) + Approach Directivity
 *   Output 5 (2ch): 2-Voice KRL Stepped GTO-VVVF & MRT Ratangga Smooth IGBT Traction Inverter + Gearbox Harmonic
 *   Output 6 (4ch): 4-Voice Realistic Urban Vehicle Physics (Tyre-on-Asphalt + Warm Idle + CVT Moto + Bajaj + Diesel Turbo)
 */
class JakSimNoiseProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const p = [
      { name: 'brownMix',     defaultValue: 0.35, minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'wetMix',       defaultValue: 0,    minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'dropRate',     defaultValue: 0,    minValue: 0, maxValue: 950,  automationRate: 'k-rate' },
      { name: 'dropBright',   defaultValue: 0.55, minValue: 0.1, maxValue: 1,  automationRate: 'k-rate' },
      { name: 'sengMix',      defaultValue: 0.45, minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'heliFreq0',    defaultValue: 14.2, minValue: 5, maxValue: 26,   automationRate: 'k-rate' },
      { name: 'heliFreq1',    defaultValue: 11.6, minValue: 5, maxValue: 26,   automationRate: 'k-rate' },
      { name: 'heliActive0',  defaultValue: 0,    minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'heliActive1',  defaultValue: 0,    minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'heliProfile0', defaultValue: 0,    minValue: 0, maxValue: 2,    automationRate: 'k-rate' }, // 0=H145, 1=VIP, 2=Heavy 2-blade
      { name: 'heliProfile1', defaultValue: 1,    minValue: 0, maxValue: 2,    automationRate: 'k-rate' },
      { name: 'heliApp0',     defaultValue: 0.5,  minValue: 0, maxValue: 1,    automationRate: 'k-rate' }, // approach directivity (1=approaching, 0=receding)
      { name: 'heliApp1',     defaultValue: 0.5,  minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
      { name: 'trainSpd0',    defaultValue: 0,    minValue: 0, maxValue: 30,   automationRate: 'k-rate' },
      { name: 'trainSpd1',    defaultValue: 0,    minValue: 0, maxValue: 30,   automationRate: 'k-rate' },
      { name: 'trainDop0',    defaultValue: 1,    minValue: 0.7, maxValue: 1.35, automationRate: 'k-rate' },
      { name: 'trainDop1',    defaultValue: 1,    minValue: 0.7, maxValue: 1.35, automationRate: 'k-rate' },
      { name: 'trainMode0',   defaultValue: 0,    minValue: 0, maxValue: 1,    automationRate: 'k-rate' }, // 0=KRL GTO, 1=MRT IGBT
      { name: 'trainMode1',   defaultValue: 0,    minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
    ];
    for (let i = 0; i < 4; i++) {
      p.push(
        { name: `vehType${i}`, defaultValue: 0, minValue: 0, maxValue: 3,    automationRate: 'k-rate' }, // 0=car, 1=moto, 2=bajaj, 3=bus/truck
        { name: `vehRpm${i}`,  defaultValue: 0, minValue: 0, maxValue: 1.2,  automationRate: 'k-rate' },
        { name: `vehSpd${i}`,  defaultValue: 0, minValue: 0, maxValue: 25,   automationRate: 'k-rate' },
        { name: `vehLoad${i}`, defaultValue: 0, minValue: 0, maxValue: 1,    automationRate: 'k-rate' },
        { name: `vehDop${i}`,  defaultValue: 1, minValue: 0.7, maxValue: 1.35, automationRate: 'k-rate' },
      );
    }
    return p;
  }

  constructor() {
    super();
    // 14 independent Xorshift32 RNG streams (zero inter-channel phase correlation)
    this._rng = new Uint32Array([
      0x12345679, 0x9e3779b9, 0x243f6a88, 0x85a308d3, // 0..3: Quad Wind/Rain (FL, FR, RL, RR)
      0x51a7c3f1, 0x7f4a7c15, 0x13198a2e, 0x03707344, // 4..7: Quad Traffic/Road (FL, FR, RL, RR)
      0x2f6e2b1d, 0xc2b2ae35,                         // 8..9: Aviation/Rail (L, R)
      0x85ebca6b, 0x27d4eb2f,                         // 10..11: Raindrops (L, R)
      0x3c6ef372, 0xbb67ae85,                         // 12..13: Vehicles & Heli turbulence
    ]);

    // 10 Paul Kellet pink + brown filter states
    this._pk = Array.from({ length: 10 }, () => new Float32Array(7));
    this._br = new Float32Array(10);
    // Slow irrational-ratio drift phase accumulator (prevents perceptual monotony on continuous beds)
    this._driftT = 0;

    // 6-voice modal raindrop resonators per channel
    this._dr = [
      Array.from({ length: 6 }, () => ({ y1: 0, y2: 0, c1: 0, c2: 0 })),
      Array.from({ length: 6 }, () => ({ y1: 0, y2: 0, c1: 0, c2: 0 })),
    ];
    this._drIdx = [0, 0];

    // 2-voice Multi-Profile Helicopter BVI rotor state
    this._hPh = new Float64Array(2);
    this._hTailPh = new Float64Array(2);
    this._hLp1 = new Float32Array(2);
    this._hLp2 = new Float32Array(2);
    this._hLp3 = new Float32Array(2);
    this._hActSm = new Float32Array(2);
    this._hAppSm = new Float32Array([0.5, 0.5]);
    this._hBviJit = new Float32Array([1, 1]);
    this._hBladeIdx = new Int8Array(2);

    // 2-voice Train VVVF/IGBT traction state
    this._tMotPh = new Float64Array(2);
    this._tCarPh = new Float64Array(2);
    this._tGearPh = new Float64Array(2);
    this._tLp = new Float32Array(2);
    this._tSpdSm = new Float32Array(2);

    // 4-voice Physical Vehicle state
    this._vPh = new Float64Array(4);
    this._vSubPh = new Float64Array(4);
    this._vAuxPh = new Float64Array(4);
    this._vTirePh = new Float64Array(4);
    this._vLp1 = new Float32Array(4);
    this._vLp2 = new Float32Array(4);
    this._vTyreLp1 = new Float32Array(4);
    this._vTyreLp2 = new Float32Array(4);
    this._vJitter = new Float32Array([1, 1, 1, 1]);
    this._vRpmSm = new Float32Array(4);
    this._vSpdSm = new Float32Array(4);
    this._vLoadSm = new Float32Array(4);
    this._vTypeCur = new Int8Array([-1, -1, -1, -1]);
    this._vTypeFade = new Float32Array([1, 1, 1, 1]);
  }

  _rand(slot) {
    let x = this._rng[slot];
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._rng[slot] = x >>> 0;
    return (x >>> 0) * 2.3283064365386963e-10;
  }

  _stepPinkBrown(slot, brownMix) {
    const w = this._rand(slot) * 2 - 1;
    const b = this._pk[slot];
    b[0] = 0.99886 * b[0] + w * 0.0555179;
    b[1] = 0.99332 * b[1] + w * 0.0750759;
    b[2] = 0.96900 * b[2] + w * 0.1538520;
    b[3] = 0.86650 * b[3] + w * 0.3104856;
    b[4] = 0.55000 * b[4] + w * 0.5329522;
    b[5] = -0.7616 * b[5] - w * 0.0168980;
    const pink = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11;
    b[6] = w * 0.115926;

    let br = this._br[slot];
    br = (br + 0.022 * w) * 0.985;
    this._br[slot] = br;
    return pink * (1 - brownMix) + br * 3.1 * brownMix;
  }

  process(_inputs, outputs, parameters) {
    const outWind = outputs[0];
    const outTraf = outputs[1];
    const outAir  = outputs[2];
    const outDrop = outputs[3];
    const outHeli = outputs[4];
    const outVvvf = outputs[5];
    const outVeh  = outputs[6];

    const brownMix   = parameters.brownMix[0];
    const wetMix     = parameters.wetMix[0];
    const dropRate   = parameters.dropRate[0];
    const dropBright = parameters.dropBright[0];
    const sengMix    = parameters.sengMix[0];

    const heliFreq    = [parameters.heliFreq0[0],    parameters.heliFreq1[0]];
    const heliAct     = [parameters.heliActive0[0],  parameters.heliActive1[0]];
    const heliProfile = [Math.round(parameters.heliProfile0[0]), Math.round(parameters.heliProfile1[0])];
    const heliApp     = [parameters.heliApp0[0],     parameters.heliApp1[0]];
    const trainSpd    = [parameters.trainSpd0[0],    parameters.trainSpd1[0]];
    const trainDop    = [parameters.trainDop0[0],    parameters.trainDop1[0]];
    const trainMode   = [parameters.trainMode0[0],   parameters.trainMode1[0]];

    const invSr = 1 / sampleRate;
    const twoPi = 6.283185307179586;
    const pDrop = dropRate * invSr * 0.55;
    const len = (outWind && outWind[0]) ? outWind[0].length : 128;

    this._driftT += len * invSr;
    const dT = this._driftT;

    // 1) 4-Quadrant Decorrelated Wind/Rain & Traffic/Road Noise with subtle non-periodic drift (never loops!)
    if (outWind) {
      const nW = Math.min(4, outWind.length);
      for (let ch = 0; ch < nW; ch++) {
        const buf = outWind[ch];
        if (!buf) continue;
        // Irrational-ratio organic air-pressure drift per quadrant (~0.92..1.08)
        const drift = 0.94 + 0.06 * Math.sin(dT * (0.137 + ch * 0.041) + ch * 1.7)
                           + 0.04 * Math.sin(dT * (0.311 + ch * 0.073) + ch * 2.9);
        const locBr = Math.min(0.85, Math.max(0.05, brownMix + 0.05 * Math.sin(dT * 0.193 + ch * 2.1)));
        for (let i = 0; i < len; i++) buf[i] = this._stepPinkBrown(ch, locBr) * drift;
      }
    }
    if (outTraf) {
      const nT = Math.min(4, outTraf.length);
      for (let ch = 0; ch < nT; ch++) {
        const buf = outTraf[ch];
        if (!buf) continue;
        const slot = 4 + ch;
        const drift = 0.95 + 0.05 * Math.sin(dT * (0.223 + ch * 0.053) + ch * 1.3)
                           + 0.03 * Math.sin(dT * (0.577 + ch * 0.089) + ch * 0.8);
        const tBr = Math.min(0.75, Math.max(0.05, brownMix * 0.80 + 0.04 * Math.cos(dT * 0.173 + ch)));
        for (let i = 0; i < len; i++) buf[i] = this._stepPinkBrown(slot, tBr) * drift;
      }
    }
    if (outAir) {
      const nA = Math.min(2, outAir.length);
      const aBr = brownMix * 0.58;
      for (let ch = 0; ch < nA; ch++) {
        const buf = outAir[ch];
        if (!buf) continue;
        const slot = 8 + ch;
        // 1.35x normalized headroom gives rail & aviation filters crisp body without extreme downstream gain
        for (let i = 0; i < len; i++) buf[i] = this._stepPinkBrown(slot, aBr) * 1.35;
      }
    }

    // 2) Dual-Surface Stochastic Rain Patter ('atap seng' tin roof + wet asphalt micro-drops)
    if (outDrop) {
      for (let ch = 0; ch < 2; ch++) {
        const dBuf = outDrop[ch];
        if (!dBuf) continue;
        const voices = this._dr[ch];
        const slot = 10 + ch;
        if (dropRate < 0.5) {
          let energy = 0;
          for (let i = 0; i < len; i++) {
            let sum = 0;
            for (let k = 0; k < 6; k++) {
              const v = voices[k];
              const y = v.c1 * v.y1 + v.c2 * v.y2;
              v.y2 = v.y1; v.y1 = y; sum += y;
            }
            const out = sum * 0.45;
            dBuf[i] = out;
            energy += Math.abs(out);
          }
          if (energy < 1e-6) {
            for (let k = 0; k < 6; k++) { voices[k].y1 = 0; voices[k].y2 = 0; }
          }
          continue;
        }
        for (let i = 0; i < len; i++) {
          if (this._rand(slot) < pDrop) {
            const vi = this._drIdx[ch] = (this._drIdx[ch] + 1) % 6;
            const v = voices[vi];
            const u = this._rand(slot);
            const isSeng = this._rand(slot) < sengMix;
            const freq = isSeng
              ? (1320 + u * u * 3650) * (0.65 + dropBright * 0.52)
              : (620 + u * u * 2450) * (0.55 + dropBright * 0.58);
            const r = isSeng
              ? (0.948 + this._rand(slot) * 0.028)
              : (0.880 + this._rand(slot) * 0.050);
            const omega = twoPi * Math.min(freq, sampleRate * 0.42) * invSr;
            v.c1 = 2 * r * Math.cos(omega);
            v.c2 = -(r * r);
            const amp = (0.26 + this._rand(slot) * 0.72) * (isSeng ? 0.82 : 0.66);
            v.y1 += amp * (0.4 + 0.6 * (1 - u));
          }
          let sum = 0;
          for (let k = 0; k < 6; k++) {
            const v = voices[k];
            const y = v.c1 * v.y1 + v.c2 * v.y2;
            v.y2 = v.y1; v.y1 = y; sum += y;
          }
          dBuf[i] = Math.tanh(sum * 0.56);
        }
      }
    }

    // 3) 2-Voice Multi-Profile Helicopter BVI + Approach/Recede Directivity (Strict Zero-Leak Sleep!)
    //    Profile 0: H145 Polisi Udara (4-blade crisp 14.2 Hz + high Fenestron tail buzz)
    //    Profile 1: VIP Bell 429 / AW139 (smooth deep 4/5-blade 11.6 Hz, mellow aerodynamic wash)
    //    Profile 2: Heavy 2-Blade Huey / Bell 212 (deep iconic slow 8.4 Hz asymmetrical 'wop-wop-wop' slap!)
    if (outHeli) {
      for (let ch = 0; ch < 2; ch++) {
        const hBuf = outHeli[ch];
        if (!hBuf) continue;
        const actTgt = heliAct[ch];
        let actSm = this._hActSm[ch];
        if (actTgt < 0.0015 && actSm < 0.0015) {
          this._hActSm[ch] = 0;
          this._hLp1[ch] = 0; this._hLp2[ch] = 0; this._hLp3[ch] = 0;
          hBuf.fill(0);
          continue;
        }
        const prof = heliProfile[ch];
        const fMain = heliFreq[ch];
        const tailRatio = prof === 2 ? 3.25 : prof === 1 ? 4.85 : 5.20;
        const fTail = fMain * tailRatio;
        let ph = this._hPh[ch], tPh = this._hTailPh[ch];
        let lp1 = this._hLp1[ch], lp2 = this._hLp2[ch], lp3 = this._hLp3[ch];
        let jit = this._hBviJit[ch];
        let appSm = this._hAppSm[ch];
        let bIdx = this._hBladeIdx[ch];
        const appTgt = heliApp[ch];
        const dPh = fMain * invSr, dTPh = fTail * invSr;
        const slot = 12 + ch;

        // Distinct low/mid filter voicing per helicopter class
        const cLo = prof === 2 ? 0.022 : prof === 1 ? 0.028 : 0.036;
        const cMid = prof === 2 ? 0.115 : prof === 1 ? 0.135 : 0.165;
        const cHi = 0.34;

        for (let i = 0; i < len; i++) {
          actSm += 0.005 * (actTgt - actSm);
          appSm += 0.004 * (appTgt - appSm);
          ph += dPh;
          if (ph >= 1) {
            ph -= 1;
            bIdx = (bIdx + 1) & 3;
            // Per-blade aerodynamic vortex asymmetry (makes 2-blade & 4-blade sound alive, never metronomic!)
            const asym = prof === 2 ? (bIdx & 1 ? 1.14 : 0.86) : (bIdx === 0 ? 1.07 : 0.96);
            jit = asym * (0.86 + this._rand(slot) * 0.28);
          }
          tPh += dTPh; if (tPh >= 1) tPh -= 1;

          const s = Math.sin(ph * twoPi);
          const pos = s > 0 ? s : 0;
          const p2 = pos * pos, p4 = p2 * p2;
          // Heavy 2-blade has sharper, punchier BVI impulse; VIP Bell 429 has rounder, smoother pulse
          const bviRaw = prof === 2 ? (p4 * p4 * p4 * p2) : prof === 1 ? (p4 * p2) : (p4 * p4 * p2);
          // Approach directivity: BVI slap is dramatic when approaching, mellows into wash when receding!
          const slapK = (0.35 + 1.15 * appSm) * jit;
          const bviPulse = bviRaw * slapK;

          const wn = this._rand(slot) * 2 - 1;
          lp1 += cLo * (wn - lp1);
          lp2 += cMid * (wn - lp2);
          lp3 += cHi * (wn - lp3);
          const bpMid = lp2 - lp1;
          const bpAir = lp3 - lp2;

          let sig;
          if (prof === 2) {
            // Heavy 2-Blade Huey/Bell 212: huge sub-thump + aggressive blade slap + slower tail chopper
            const thump = Math.sin(ph * twoPi) * 0.38 + Math.sin(ph * twoPi * 2) * 0.18 + Math.sin(ph * twoPi * 3) * 0.07;
            const slap = (0.28 + 3.20 * bviPulse) * lp1 * 2.95 + bviPulse * bpMid * 2.75;
            const wash = (0.22 + (1.0 - appSm) * 0.45 + 0.55 * p2) * bpAir * 0.62;
            const tail = (Math.sin(tPh * twoPi) * 0.12 + Math.sin(tPh * twoPi * 2) * 0.05) * (0.65 + 0.35 * (1 - appSm));
            sig = thump + slap + wash + tail;
          } else if (prof === 1) {
            // VIP Twin-Turbine Bell 429: plush low-mid purr + smooth rushing air wash + understated tail
            const thump = Math.sin(ph * twoPi) * 0.22 + Math.sin(ph * twoPi * 2) * 0.10;
            const slap = (0.38 + 1.65 * bviPulse) * lp1 * 2.35 + bviPulse * bpMid * 1.65;
            const wash = (0.32 + (1.0 - appSm) * 0.55 + 0.60 * p2) * bpAir * 0.78;
            const tail = Math.sin(tPh * twoPi) * 0.08 * (0.5 + 0.5 * (1 - appSm));
            sig = thump + slap + wash + tail;
          } else {
            // H145 Polisi Udara: tight 4-blade crisp flutter + distinct Fenestron shrouded tail buzz
            const thump = Math.sin(ph * twoPi) * 0.24 + Math.sin(ph * twoPi * 2) * 0.13;
            const slap = (0.34 + 2.25 * bviPulse) * lp1 * 2.55 + bviPulse * bpMid * 2.20;
            const wash = (0.20 + (1.0 - appSm) * 0.48 + 0.72 * p2) * bpAir * 0.72;
            const tail = (Math.sin(tPh * twoPi) * 0.14 + Math.sin(tPh * twoPi * 2) * 0.07) * (0.6 + 0.4 * (1 - appSm));
            sig = thump + slap + wash + tail;
          }

          hBuf[i] = Math.tanh(sig * 0.88) * actSm;
        }

        this._hActSm[ch] = actSm;
        this._hAppSm[ch] = appSm;
        this._hPh[ch] = ph; this._hTailPh[ch] = tPh;
        this._hLp1[ch] = lp1; this._hLp2[ch] = lp2; this._hLp3[ch] = lp3;
        this._hBviJit[ch] = jit;
        this._hBladeIdx[ch] = bIdx;
      }
    }

    // 4) 2-Voice KRL Stepped GTO-VVVF & MRT Ratangga Smooth IGBT Traction Synthesizer + Traction Gearbox Whine
    if (outVvvf) {
      for (let ch = 0; ch < 2; ch++) {
        const vBuf = outVvvf[ch];
        if (!vBuf) continue;
        const spdTgt = trainSpd[ch];
        let spdSm = this._tSpdSm[ch];
        if (spdTgt < 0.20 && spdSm < 0.20) {
          this._tSpdSm[ch] = 0;
          this._tLp[ch] = 0;
          vBuf.fill(0);
          continue;
        }
        spdSm += 0.15 * (spdTgt - spdSm);
        this._tSpdSm[ch] = spdSm;
        const dop = trainDop[ch];
        const isMrt = trainMode[ch] >= 0.5;
        let mPh = this._tMotPh[ch], cPh = this._tCarPh[ch], gPh = this._tGearPh[ch], lp = this._tLp[ch];
        const fGear = (85 + spdSm * 24.5) * dop;
        const dG = fGear * invSr;

        if (isMrt) {
          // MRT Jakarta Ratangga: sleek modern IGBT smooth asynchronous sweep + helical gearbox hum
          const fCar = (940 + spdSm * 46) * dop;
          const fMot = (16 + spdSm * 5.2) * dop;
          const dM = fMot * invSr, dC = fCar * invSr;
          for (let i = 0; i < len; i++) {
            mPh += dM; if (mPh >= 1) mPh -= 1;
            cPh += dC; if (cPh >= 1) cPh -= 1;
            gPh += dG; if (gPh >= 1) gPh -= 1;
            const inv = Math.sin(cPh * twoPi) * 0.50 + Math.sin((cPh + mPh) * twoPi) * 0.20 + Math.sin((cPh - mPh) * twoPi) * 0.20;
            const gear = Math.sin(gPh * twoPi) * 0.18 * Math.min(1, spdSm / 6);
            lp += 0.24 * ((inv + gear) - lp);
            vBuf[i] = lp * 0.72;
          }
        } else {
          // KRL Commuter Line (JR 205 / Tokyo Metro): iconic stepped GTO-VVVF harmonic cadence + DC/AC traction growl
          const fMot = (12 + spdSm * 4.4) * dop;
          let fCar, harmMix;
          if (spdSm < 4.8)       { fCar = (410 + spdSm * 38) * dop; harmMix = 0.88; }
          else if (spdSm < 9.8)  { fCar = fMot * 9.0;               harmMix = 0.76; }
          else if (spdSm < 15.2) { fCar = fMot * 5.0;               harmMix = 0.58; }
          else                   { fCar = fMot * 3.0;               harmMix = 0.34; }
          const dM = fMot * invSr, dC = fCar * invSr;
          for (let i = 0; i < len; i++) {
            mPh += dM; if (mPh >= 1) mPh -= 1;
            cPh += dC; if (cPh >= 1) cPh -= 1;
            gPh += dG; if (gPh >= 1) gPh -= 1;
            const inv = (
              Math.sin(cPh * twoPi) * 0.46 +
              (Math.sin((cPh + 2 * mPh) * twoPi) + Math.sin((cPh - 2 * mPh) * twoPi)) * 0.28 +
              Math.sin(cPh * 1.5 * twoPi) * 0.22
            ) * harmMix;
            const gear = (Math.sin(gPh * twoPi) * 0.24 + Math.sin(gPh * 2 * twoPi) * 0.08) * Math.min(1, spdSm / 5);
            lp += 0.28 * ((inv + gear) - lp);
            vBuf[i] = lp * 0.80;
          }
        }
        this._tMotPh[ch] = mPh; this._tCarPh[ch] = cPh; this._tGearPh[ch] = gPh; this._tLp[ch] = lp;
      }
    }

    // 5) 4-Voice Realistic Urban Vehicle Physics Synth (with audible warm idling for macet/traffic-light stops!)
    if (outVeh) {
      for (let ch = 0; ch < 4; ch++) {
        const buf = outVeh[ch];
        if (!buf) continue;
        const rpmTgt  = parameters[`vehRpm${ch}`][0];
        const spdTgt  = parameters[`vehSpd${ch}`][0];
        const loadTgt = parameters[`vehLoad${ch}`][0];
        const reqType = Math.round(parameters[`vehType${ch}`][0]);
        let rpmSm  = this._vRpmSm[ch];
        let spdSm  = this._vSpdSm[ch];
        let loadSm = this._vLoadSm[ch];

        if (rpmTgt < 0.012 && rpmSm < 0.012 && spdTgt < 0.1 && spdSm < 0.1) {
          this._vRpmSm[ch] = 0;
          this._vSpdSm[ch] = 0;
          this._vLp1[ch] = 0; this._vLp2[ch] = 0;
          this._vTyreLp1[ch] = 0; this._vTyreLp2[ch] = 0;
          this._vTypeCur[ch] = reqType;
          this._vTypeFade[ch] = 1;
          buf.fill(0);
          continue;
        }

        if (this._vTypeCur[ch] < 0) this._vTypeCur[ch] = reqType;
        let curType = this._vTypeCur[ch];
        let tFade = this._vTypeFade[ch];
        const switching = curType !== reqType;

        rpmSm  += 0.14 * (rpmTgt - rpmSm);
        spdSm  += 0.14 * (spdTgt - spdSm);
        loadSm += 0.14 * (loadTgt - loadSm);
        this._vRpmSm[ch] = rpmSm;
        this._vSpdSm[ch] = spdSm;
        this._vLoadSm[ch] = loadSm;

        const dop = parameters[`vehDop${ch}`][0];
        let ph = this._vPh[ch];
        let subPh = this._vSubPh[ch];
        let auxPh = this._vAuxPh[ch];
        let tirePh = this._vTirePh[ch];
        let lp1 = this._vLp1[ch];
        let lp2 = this._vLp2[ch];
        let tLp1 = this._vTyreLp1[ch];
        let tLp2 = this._vTyreLp2[ch];
        let jit = this._vJitter[ch];
        const slot = 12 + (ch & 1);

        let fFire, fAux = 0;
        if (curType === 1) {
          fFire = (24 + rpmSm * 78) * dop;
          fAux  = (265 + rpmSm * 510) * dop;
        } else if (curType === 2) {
          fFire = (20 + rpmSm * 48) * dop;
        } else if (curType === 3) {
          fFire = (17 + rpmSm * 42) * dop;
          fAux  = (1120 + rpmSm * 1450) * dop;
        } else {
          fFire = (23 + rpmSm * 58) * dop;
        }

        const dPh   = fFire * invSr;
        const dSub  = (fFire * 0.5) * invSr;
        const dAux  = fAux * invSr;
        const spdN  = Math.min(1.4, spdSm / 12.0);
        const dTire = ((2.2 + spdSm * 1.15) * dop) * invSr;
        const tCutLo = 0.025 + Math.min(0.08, spdN * 0.045);
        const tCutHi = 0.14 + Math.min(0.32, spdN * 0.16 + wetMix * 0.14);

        for (let i = 0; i < len; i++) {
          if (switching) {
            tFade -= 0.008;
            if (tFade <= 0) {
              tFade = 0;
              curType = reqType;
              this._vTypeCur[ch] = reqType;
            }
          } else if (tFade < 1) {
            tFade = Math.min(1, tFade + 0.008);
          }

          ph += dPh;
          if (ph >= 1) {
            ph -= 1;
            const jSpan = curType === 2 ? 0.36 : (curType === 3 ? 0.20 : 0.12);
            jit = 1.0 + (this._rand(slot) * 2 - 1) * jSpan;
          }
          subPh += dSub; if (subPh >= 1) subPh -= 1;
          tirePh += dTire; if (tirePh >= 1) tirePh -= 1;

          const wn = this._rand(slot) * 2 - 1;
          const wn2 = this._rand(slot) * 2 - 1;

          // A) Tyre-on-Asphalt Rolling Broadband Layer
          tLp1 += tCutLo * (wn - tLp1);
          tLp2 += tCutHi * (wn - tLp2);
          const tireBand = tLp2 - tLp1;
          const treadMod = 0.78 + 0.22 * Math.sin(tirePh * twoPi);
          const wetSpray = wetMix * (wn - tLp2) * 0.68;
          const tyreSig = (tireBand * 1.90 * treadMod + wetSpray) * Math.min(1.25, spdN * (curType === 1 ? 0.42 : curType === 3 ? 1.08 : 1.25));

          // B) Physically Muffled Exhaust Pulse-Train + Warm Idle Presence
          const a = ph * twoPi;
          const s = Math.sin(a);
          const pos = s > 0 ? s : 0;
          const p2 = pos * pos;
          const p4 = p2 * p2;
          const firePulse = p4 * p2 * jit;

          let engSig = 0;
          if (curType === 1) {
            auxPh += dAux; if (auxPh >= 1) auxPh -= 1;
            const exhaust = (firePulse * (0.72 + loadSm * 0.78) - 0.12) + wn2 * (0.15 + firePulse * 0.44) * (0.55 + loadSm * 0.7);
            lp1 += (0.052 + rpmSm * 0.058) * (exhaust - lp1);
            const cvt = Math.sin(auxPh * twoPi) * 0.072 * (0.25 + loadSm * 0.85) * Math.min(1, rpmSm * 1.45);
            engSig = Math.tanh(lp1 * (1.28 + loadSm * 0.7)) * 0.78 + cvt;
          } else if (curType === 2) {
            const exhaust = firePulse * 1.02 + wn2 * firePulse * 0.54 - 0.14;
            lp1 += 0.098 * (exhaust - lp1);
            engSig = Math.tanh(lp1 * 1.38) * 0.82;
          } else if (curType === 3) {
            auxPh += dAux; if (auxPh >= 1) auxPh -= 1;
            const lowChug = Math.sin(subPh * twoPi) * 0.34 + firePulse * 0.92 - 0.14;
            const knock = p4 * p4 * (0.48 + wn2 * 0.55) * jit;
            lp1 += 0.030 * (lowChug - lp1);
            lp2 += 0.165 * (knock - lp2);
            const turbo = Math.sin(auxPh * twoPi) * 0.062 * Math.max(0, loadSm - 0.22) * rpmSm;
            engSig = Math.tanh((lp1 * 2.05 + lp2 * (0.42 + loadSm * 0.48) + turbo) * 0.95) * 0.90;
          } else {
            const exhaust = (firePulse * (0.52 + loadSm * 0.68) - 0.08) + wn2 * (0.14 + loadSm * 0.26);
            lp1 += (0.036 + rpmSm * 0.034) * (exhaust - lp1);
            engSig = Math.tanh(lp1 * (1.18 + loadSm * 0.6)) * (0.46 + loadSm * 0.36);
          }

          buf[i] = Math.tanh((tyreSig + engSig * (0.48 + rpmSm * 0.56)) * 0.88) * tFade;
        }

        this._vPh[ch] = ph; this._vSubPh[ch] = subPh; this._vAuxPh[ch] = auxPh; this._vTirePh[ch] = tirePh;
        this._vLp1[ch] = lp1; this._vLp2[ch] = lp2;
        this._vTyreLp1[ch] = tLp1; this._vTyreLp2[ch] = tLp2;
        this._vJitter[ch] = jit;
        this._vTypeFade[ch] = tFade;
      }
    }

    return true;
  }
}

registerProcessor('jaksim-noise-dsp', JakSimNoiseProcessor);
