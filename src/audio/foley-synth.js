/**
 * Architectural & UI micro-foley synthesizer (SimCity / Mini Motorways tactile language).
 * Uses modal resonator banks, filtered micro-transients, and soft harmonic pings
 * so every clicked landmark, building, park, river, cloud, or dock control sounds physical and material-aware.
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createFoleySynth(ac, dryBus, reverbSend) {
  // Short filtered noise burst buffer (0.35s) for crisp physical taps, foliage brushes, & air puffs
  const puffBuf = (() => {
    const sr = ac.sampleRate;
    const len = Math.floor(sr * 0.35);
    const buf = ac.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let sd = 0x3f91a2c5;
    for (let i = 0; i < len; i++) {
      sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5;
      d[i] = ((sd >>> 0) / 4294967296) * 2 - 1;
    }
    return buf;
  })();

  let lastTimeTick = 0;

  function modalPing({ freqs, amps, decays, pan = 0, rev = 0.35, baseGain = 0.08, delay = 0 }) {
    const now = ac.currentTime + delay;
    const p = ac.createStereoPanner();
    p.pan.value = clamp(pan, -0.85, 0.85);
    p.connect(dryBus);
    let rg = null;
    if (rev > 0.01) {
      rg = ac.createGain();
      rg.gain.value = rev;
      p.connect(rg).connect(reverbSend);
    }
    let remaining = freqs.length;
    const finish = () => {
      if (--remaining <= 0) {
        try { p.disconnect(); rg?.disconnect(); } catch (_) {}
      }
    };
    for (let i = 0; i < freqs.length; i++) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      const peak = Math.max(0.0002, baseGain * (amps[i] ?? 0.5));
      const dec = decays[i] ?? 0.25;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dec);
      osc.connect(g).connect(p);
      osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch (_) {} finish(); };
      osc.start(now);
      osc.stop(now + dec + 0.03);
    }
  }

  function noiseTap({ freq = 900, Q = 2.0, dur = 0.06, gain = 0.05, pan = 0, rev = 0.15, delay = 0, sweepTo = 0 }) {
    const now = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = puffBuf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, now);
    if (sweepTo > 0) bp.frequency.exponentialRampToValueAtTime(sweepTo, now + dur);
    bp.Q.value = Q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + Math.min(0.008, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    const p = ac.createStereoPanner();
    p.pan.value = clamp(pan, -0.85, 0.85);
    src.connect(bp).connect(g).connect(p);
    p.connect(dryBus);
    let rg = null;
    if (rev > 0.01) {
      rg = ac.createGain();
      rg.gain.value = rev;
      p.connect(rg).connect(reverbSend);
    }
    src.onended = () => { try { src.disconnect(); bp.disconnect(); g.disconnect(); p.disconnect(); rg?.disconnect(); } catch (_) {} };
    src.start(now, Math.random() * 0.1, Math.min(0.32, dur + 0.02));
  }

  /** Play material- and landmark-specific tactile click sound when inspecting any Jakarta feature. */
  function playFeatureClick(F, pan = 0) {
    if (!F) {
      // Soft matte diorama ground tap
      noiseTap({ freq: 520, Q: 1.8, dur: 0.045, gain: 0.036, pan, rev: 0.10 });
      return;
    }
    const r = F.rec || {};
    const name = String(r.n || '');
    const kind = F.kind || '';
    const typ = String(r.typ || r.t || '');
    const top = F.top || 10;

    // 1) Monas / Patung Pemuda / Monument: shimmering bronze + marble harmonic chord
    if (kind === 'm' || /monas|monumen|patung pemuda|bundaran senayan/i.test(name)) {
      if (/senayan|pemuda/i.test(name)) {
        noiseTap({ freq: 1650, Q: 1.5, dur: 0.16, gain: 0.032, pan, rev: 0.45, sweepTo: 940 });
      }
      modalPing({
        freqs: [392.0, 587.3, 880.0, 1567.9],
        amps: [0.65, 0.55, 0.35, 0.16],
        decays: [0.55, 0.45, 0.38, 0.24],
        pan, rev: 0.65, baseGain: 0.068,
      });
      noiseTap({ freq: 1400, Q: 2.5, dur: 0.09, gain: 0.028, pan, rev: 0.4 });
      return;
    }

    // 1B) GBK Stadiums (SUGBK / Istora / Indonesia Arena / Stadion Akuatik / Madya): expansive arched steel-canopy resonance
    if (typ === 'stadium' || /gelora bung karno|sugbk|istora|indonesia arena|stadion/i.test(name)) {
      modalPing({
        freqs: [220.0, 329.63, 440.0, 659.25, 1318.5],
        amps: [0.62, 0.48, 0.42, 0.26, 0.12],
        decays: [0.58, 0.48, 0.40, 0.32, 0.20],
        pan, rev: 0.78, baseGain: 0.066,
      });
      noiseTap({ freq: 1120, Q: 1.6, dur: 0.12, gain: 0.026, pan, rev: 0.55, sweepTo: 680 });
      return;
    }

    // 1C) Civic & Diplomatic Landmarks (DPR/MPR RI, Kejaksaan Agung, Sekretariat ASEAN, Istana, Bank Indonesia)
    if (/dpr|mpr|nusantara|kejaksaan|kejagung|gedung bundar|asean|bank indonesia|ojk|istana|balai kota/i.test(name)) {
      modalPing({
        freqs: [261.63, 392.0, 523.25, 1046.5],
        amps: [0.68, 0.50, 0.36, 0.14],
        decays: [0.46, 0.38, 0.32, 0.20],
        pan, rev: 0.62, baseGain: 0.064,
      });
      noiseTap({ freq: 920, Q: 2.2, dur: 0.055, gain: 0.028, pan, rev: 0.35 });
      return;
    }

    // 2) Masjid Istiqlal / Al-Azhar / Mosque: warm marble hall resonance + deep subtle bedug woody pulse
    if (/istiqlal|al-azhar|masjid|mosque/i.test(name) || typ === 'mosque') {
      modalPing({
        freqs: [110.0, 220.0, 329.6, 554.4],
        amps: [0.95, 0.48, 0.32, 0.14],
        decays: [0.42, 0.34, 0.48, 0.36],
        pan, rev: 0.72, baseGain: 0.075,
      });
      noiseTap({ freq: 240, Q: 3.2, dur: 0.06, gain: 0.045, pan, rev: 0.5 });
      return;
    }

    // 3) Katedral Jakarta / Church: delicate stone gothic bell harmonic
    if (/katedral|gereja|cathedral|church/i.test(name) || typ === 'church') {
      modalPing({
        freqs: [523.25, 783.99, 1046.5, 1975.5],
        amps: [0.55, 0.42, 0.32, 0.12],
        decays: [0.68, 0.52, 0.42, 0.28],
        pan, rev: 0.75, baseGain: 0.062,
      });
      return;
    }

    // 4) Modern MRT / CSW Disc Hub vs KRL Commuter Stations & Haltes
    if (/csw|cakra selaras|mrt\s|koridor 13/i.test(name)) {
      modalPing({ freqs: [783.99, 1567.9], amps: [0.62, 0.22], decays: [0.20, 0.12], pan, rev: 0.48, baseGain: 0.054 });
      modalPing({ freqs: [1046.5, 2093.0], amps: [0.58, 0.18], decays: [0.32, 0.18], pan, rev: 0.54, baseGain: 0.052, delay: 0.085 });
      noiseTap({ freq: 2600, Q: 3.8, dur: 0.028, gain: 0.020, pan, rev: 0.22 });
      return;
    }
    if (kind === 'l' || typ === 'stasiun' || typ === 'transportation' || /stasiun|gambir|tanah abang|palmerah|sudirman|halte|commuter|terminal blok m/i.test(name)) {
      modalPing({ freqs: [659.25, 1318.5], amps: [0.7, 0.25], decays: [0.22, 0.14], pan, rev: 0.45, baseGain: 0.058 });
      modalPing({ freqs: [987.77, 1975.5], amps: [0.65, 0.20], decays: [0.34, 0.20], pan, rev: 0.52, baseGain: 0.055, delay: 0.095 });
      noiseTap({ freq: 2100, Q: 4.0, dur: 0.03, gain: 0.024, pan, rev: 0.2 });
      return;
    }

    // 4B) M Bloc Space / Live House / Melawai Creative Courtyard: warm vintage wood + brick acoustic triad
    if (/m bloc|melawai|little tokyo|senopati|hutan kota.*plataran/i.test(name)) {
      modalPing({
        freqs: [329.63, 415.30, 493.88],
        amps: [0.62, 0.48, 0.36],
        decays: [0.24, 0.20, 0.16],
        pan, rev: 0.38, baseGain: 0.054,
      });
      noiseTap({ freq: 720, Q: 2.0, dur: 0.04, gain: 0.028, pan, rev: 0.18 });
      return;
    }

    // 5) Bundaran HI / Taman Literasi Reflecting Pool / Fountain / River / Canal: sparkling crystalline water droplets
    if (kind === 'hi' || kind === 'w' || /taman literasi|air mancur/i.test(name)) {
      noiseTap({ freq: 1650, Q: 1.5, dur: 0.16, gain: 0.034, pan, rev: 0.45, sweepTo: 920 });
      modalPing({ freqs: [1174.6, 1760.0], amps: [0.45, 0.3], decays: [0.14, 0.10], pan, rev: 0.45, baseGain: 0.042 });
      modalPing({ freqs: [1480.0], amps: [0.40], decays: [0.12], pan: pan * 0.7, rev: 0.4, baseGain: 0.038, delay: 0.06 });
      return;
    }

    // 6) Park / Green area: soft leaf brush + delicate bird pip
    if (kind === 'a') {
      noiseTap({ freq: 2400, Q: 1.2, dur: 0.13, gain: 0.032, pan, rev: 0.25, sweepTo: 1400 });
      modalPing({ freqs: [1567.9, 2093.0], amps: [0.32, 0.22], decays: [0.12, 0.09], pan, rev: 0.35, baseGain: 0.032, delay: 0.04 });
      return;
    }

    // 7) Malls & CBD Glass Skyscrapers (JakPus + SCBD / Senayan / Semanggi / Blok M): sleek glass-steel modal click
    if (top >= 45 || /grand indonesia|plaza indonesia|central park|taman anggrek|sarinah|menara|tower|hotel|kempinski|bca|thamrin|scbd|district 8|treasury|pacific place|langham|ritz-carlton|alila|sequis|equity|energy|bursa efek|idx|plaza senayan|senayan city|fx sudirman|semanggi|blok m|spark/i.test(name) || typ === 'kantor' || typ === 'hotel' || typ === 'apartemen' || typ === 'mall') {
      const pitchK = clamp(1.22 - top / 320, 0.72, 1.15);
      modalPing({
        freqs: [587.3 * pitchK, 880.0 * pitchK, 1760.0 * pitchK],
        amps: [0.60, 0.42, 0.18],
        decays: [0.24, 0.18, 0.12],
        pan, rev: 0.42, baseGain: 0.056,
      });
      noiseTap({ freq: 2600, Q: 3.5, dur: 0.025, gain: 0.022, pan, rev: 0.2 });
      return;
    }

    // 8) Ruko / Rumah / Kampung / Road: warm matte wooden/terracotta architectural click
    const hScale = clamp(1.15 - top / 65, 0.85, 1.15);
    modalPing({
      freqs: [293.7 * hScale, 587.3 * hScale],
      amps: [0.70, 0.28],
      decays: [0.11, 0.075],
      pan, rev: 0.22, baseGain: 0.052,
    });
    noiseTap({ freq: 860 * hScale, Q: 2.2, dur: 0.035, gain: 0.030, pan, rev: 0.12 });
  }

  /** Interactive cloud click foley (soft airy cumulus puff or crisp electrostatic storm snap). */
  function playCloudClick(isStorm, pan = 0) {
    if (isStorm) {
      noiseTap({ freq: 2400, Q: 1.4, dur: 0.09, gain: 0.09, pan, rev: 0.5, sweepTo: 520 });
      modalPing({ freqs: [140, 280], amps: [0.7, 0.3], decays: [0.18, 0.10], pan, rev: 0.4, baseGain: 0.065 });
    } else {
      noiseTap({ freq: 520, Q: 1.1, dur: 0.24, gain: 0.048, pan, rev: 0.35, sweepTo: 920 });
    }
  }

  /** Refined mechanical & optical UI dock micro-foley. */
  function playUiTick(kind = 'btn', arg = 0) {
    const now = ac.currentTime;
    if (kind === 'time') {
      if (now - lastTimeTick < 0.048) return; // smooth rate-limit during slider scrub
      lastTimeTick = now;
      const hNorm = clamp((arg || 12) / 24, 0, 1);
      // Warm day-cycle pitched clockwork escapement click
      const f = 520 + Math.sin(hNorm * Math.PI) * 340;
      modalPing({ freqs: [f], amps: [0.5], decays: [0.032], rev: 0.08, baseGain: 0.026 });
      return;
    }
    if (kind === 'seg') {
      // Crisp sliding magnetic pill detent
      modalPing({ freqs: [440, 880], amps: [0.55, 0.22], decays: [0.055, 0.035], rev: 0.10, baseGain: 0.040 });
      noiseTap({ freq: 1600, Q: 3.0, dur: 0.022, gain: 0.018, rev: 0.05 });
      return;
    }
    if (kind === 'rot') {
      // Gimbal mechanical detent click
      modalPing({ freqs: [240, 480], amps: [0.65, 0.28], decays: [0.075, 0.045], rev: 0.14, baseGain: 0.045 });
      noiseTap({ freq: 720, Q: 1.8, dur: 0.08, gain: 0.026, rev: 0.12, sweepTo: 1050 });
      return;
    }
    if (kind === 'zoom') {
      // Subtle pneumatic camera lens nudge
      const isIn = arg > 0;
      noiseTap({ freq: isIn ? 620 : 920, Q: 1.5, dur: 0.09, gain: 0.024, rev: 0.1, sweepTo: isIn ? 1020 : 540 });
      return;
    }
    if (kind === 'proj') {
      // Clean optical aperture shift (Ortho <-> Perspective)
      const toPersp = !!arg;
      noiseTap({ freq: toPersp ? 420 : 1200, Q: 1.6, dur: 0.18, gain: 0.034, rev: 0.28, sweepTo: toPersp ? 1350 : 420 });
      modalPing({ freqs: toPersp ? [392, 587.3] : [587.3, 392], amps: [0.45, 0.35], decays: [0.16, 0.22], rev: 0.32, baseGain: 0.036 });
      return;
    }
    if (kind === 'cel') {
      // Warm stylistic harmonic shimmer (Realism <-> Ilustrasi)
      const toCel = !!arg;
      modalPing({
        freqs: toCel ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25],
        amps: [0.45, 0.38, 0.30],
        decays: [0.35, 0.28, 0.22],
        rev: 0.55, baseGain: 0.042,
      });
      return;
    }
    if (kind === 'unmute') {
      modalPing({ freqs: [523.25, 783.99], amps: [0.55, 0.42], decays: [0.18, 0.26], rev: 0.35, baseGain: 0.048 });
      return;
    }
    // Default 'btn': low-profile tactile mechanical thock
    modalPing({ freqs: [310, 620], amps: [0.65, 0.20], decays: [0.042, 0.024], rev: 0.08, baseGain: 0.036 });
  }

  return {
    playFeatureClick,
    playCloudClick,
    playUiTick,
  };
}
