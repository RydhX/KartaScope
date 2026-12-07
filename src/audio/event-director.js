/**
 * JakSim Spatial Soundscape v5 — Event Director, Anti-Repetition Shuffle Bags,
 * Seamless Equal-Power Crossfade Buffers, & Race-Free Safe AudioParam Guards.
 *
 * Invariants guaranteed:
 *   1. Zero NaN / Infinity / RangeError AudioParam poisoning (all exp ramps floored >= 1e-4).
 *   2. Zero back-to-back repetitive event playback (Fisher-Yates shuffle bags prevent immediate repeat).
 *   3. Zero burst-storms on tab resume, minimap teleport, or time-of-day scrubbing (global + category token bucket).
 *   4. Zero audible loop seams in fallback/procedural buffers (equal-power cosine/sine crossfade).
 */

export const MIN_EXP = 0.0001;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const smoothstep = (e0, e1, x) => {
  if (e1 === e0) return x >= e1 ? 1 : 0;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const lerp = (a, b, t) => a + (b - a) * t;
const safeNum = (v, fb = 0) => (Number.isFinite(v) ? v : fb);

/** Safe AudioParam helpers: never throw RangeError or inject NaN into Web Audio automation queues. */
export function safeSetValue(param, val, t) {
  if (!param) return;
  const v = safeNum(val, 0);
  const ts = Math.max(0, safeNum(t, 0));
  try {
    param.cancelScheduledValues(ts);
    param.setValueAtTime(v, ts);
  } catch (_) {}
}

export function safeSetTarget(param, val, now, tc = 0.05) {
  if (!param) return;
  const v = safeNum(val, 0);
  const ts = Math.max(0, safeNum(now, 0));
  const tau = Math.max(0.004, safeNum(tc, 0.05));
  try {
    param.setTargetAtTime(v, ts, tau);
  } catch (_) {}
}

export function safeExpRamp(param, val, t) {
  if (!param) return;
  const v = Math.max(MIN_EXP, safeNum(val, MIN_EXP));
  const ts = Math.max(0, safeNum(t, 0));
  try {
    param.exponentialRampToValueAtTime(v, ts);
  } catch (_) {}
}

export function safeLinearRamp(param, val, t) {
  if (!param) return;
  const v = safeNum(val, 0);
  const ts = Math.max(0, safeNum(t, 0));
  try {
    param.linearRampToValueAtTime(v, ts);
  } catch (_) {}
}

/** Schedule a click-free Attack-Hold-Release gain envelope on a fresh one-shot GainNode. */
export function scheduleAHR(gainParam, t0, peak, atk, hold, rel) {
  if (!gainParam) return t0 + atk + hold + rel;
  const p = Math.max(MIN_EXP * 2, safeNum(peak, 0.05));
  const a = Math.max(0.003, safeNum(atk, 0.01));
  const h = Math.max(0, safeNum(hold, 0));
  const r = Math.max(0.015, safeNum(rel, 0.1));
  const tStart = Math.max(0, safeNum(t0, 0));
  try {
    gainParam.cancelScheduledValues(tStart);
    gainParam.setValueAtTime(MIN_EXP, tStart);
    gainParam.linearRampToValueAtTime(p, tStart + a);
    if (h > 0.002) gainParam.setValueAtTime(p * 0.94, tStart + a + h);
    gainParam.exponentialRampToValueAtTime(MIN_EXP, tStart + a + h + r);
  } catch (_) {}
  return tStart + a + h + r;
}

/**
 * Equal-power cosine/sine crossfade for seamless looping AudioBuffers.
 * Blends the final `fadeLen` samples into the opening `fadeLen` samples while preserving constant RMS energy.
 */
export function applyEqualPowerLoopCrossfade(channelData, fadeLen) {
  const len = channelData.length;
  const n = Math.min(Math.floor(len * 0.25), Math.max(64, Math.floor(fadeLen)));
  const halfPi = Math.PI * 0.5;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const wOut = Math.cos(u * halfPi); // 1 -> 0
    const wIn = Math.sin(u * halfPi);  // 0 -> 1
    const tailIdx = len - n + i;
    channelData[tailIdx] = channelData[tailIdx] * wOut + channelData[i] * wIn;
  }
}

/**
 * Fisher-Yates Anti-Repetition Shuffle Bag.
 * Guarantees no two consecutive draws ever return the same item (when items.length >= 2)
 * and cycles through all variants before repeating.
 */
export function createShuffleBag(items) {
  const src = Array.isArray(items) ? items : [];
  const n = src.length;
  let bag = [];
  let lastIdx = -1;

  const refill = () => {
    bag = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = bag[i]; bag[i] = bag[j]; bag[j] = tmp;
    }
    // Enforce zero immediate back-to-back repeat across bag boundary
    if (n >= 2 && bag[n - 1] === lastIdx) {
      const swapI = Math.floor(Math.random() * (n - 1));
      const tmp = bag[n - 1]; bag[n - 1] = bag[swapI]; bag[swapI] = tmp;
    }
  };

  return {
    next() {
      if (n === 0) return null;
      if (n === 1) return src[0];
      if (!bag.length) refill();
      const idx = bag.pop();
      lastIdx = idx;
      return src[idx];
    },
    nextVariant(pitchSpan = 0.05, durSpan = 0.08) {
      const item = this.next();
      const pitchMul = 1 + (Math.random() * 2 - 1) * pitchSpan;
      const durMul = 1 + (Math.random() * 2 - 1) * durSpan;
      return { item, pitchMul, durMul };
    },
  };
}

/**
 * Central Event Director:
 *   - Prevents sound storms on tab resume, minimap teleport, or rapid time scrubbing.
 *   - Enforces per-tick polyphony budget & per-category minimum cooldowns.
 *   - Tracks hero-event ducking intensity so focal sounds stay crisp without turning the mix into mud.
 */
export function createEventDirector() {
  const catLastAt = new Map();
  let tickFiredNormal = 0;
  let tickFiredHero = 0;
  let suppressUntil = 0;
  let heroDuck = 0;
  let lastNow = 0;
  let totalFired = 0;
  let totalSuppressed = 0;

  function beginTick(now, dt, camJumpM = 0, deltaHour = 0) {
    lastNow = now;
    tickFiredNormal = 0;
    tickFiredHero = 0;
    // Camera teleport (>120 m jump) or rapid time-of-day scrub (>0.22 h) -> brief acoustic crossfade guard
    if (camJumpM > 120 || Math.abs(deltaHour) > 0.22) {
      suppressUntil = Math.max(suppressUntil, now + 0.65);
    }
    // Smooth exponential release of transient hero-event ducking
    heroDuck *= Math.exp(-Math.max(0.005, dt) * 2.4);
    if (heroDuck < 0.003) heroDuck = 0;
  }

  function onResume(now) {
    lastNow = now;
    suppressUntil = Math.max(suppressUntil, now + 0.75);
    heroDuck = 0;
  }

  /**
   * Check whether a one-shot event in `category` is allowed to fire right now.
   * priority: 'normal' (max 2/tick, respects teleport guard) | 'hero' (max 3/tick, e.g. lightning/train horn).
   */
  function tryAcquire(category, now, minGapSec = 0.25, priority = 'normal') {
    const isHero = priority === 'hero';
    if (!isHero && now < suppressUntil) {
      totalSuppressed++;
      return false;
    }
    if (!isHero && tickFiredNormal >= 2) {
      totalSuppressed++;
      return false;
    }
    if (isHero && tickFiredHero >= 3) {
      totalSuppressed++;
      return false;
    }
    const prev = catLastAt.get(category) ?? -1e6;
    if (now - prev < minGapSec) {
      return false;
    }
    catLastAt.set(category, now);
    if (isHero) tickFiredHero++;
    else tickFiredNormal++;
    totalFired++;
    return true;
  }

  /** Notify mixer of a focal hero sound (train horn, close train pass, jet/heli flyby, thunder) to smoothly duck background beds. */
  function pulseHeroDuck(amount) {
    const a = clamp(safeNum(amount, 0), 0, 1);
    if (a > heroDuck) heroDuck = a;
  }

  function getStats() {
    return {
      suppressed: lastNow < suppressUntil,
      heroDuck: +heroDuck.toFixed(3),
      totalFired,
      totalSuppressed,
    };
  }

  return {
    beginTick,
    onResume,
    tryAcquire,
    pulseHeroDuck,
    get heroDuck() { return heroDuck; },
    get isSuppressed() { return lastNow < suppressUntil; },
    getStats,
  };
}
