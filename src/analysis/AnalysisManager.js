/**
 * KartaScope Phase 4 — Pure Spatial Analysis & SDSS Lens Manager (`src/analysis/AnalysisManager.js`).
 *
 * Completely decoupled from `THREE.WebGLRenderer` and DOM globals via dependency injection
 * so all LUT byte-offset math, lazy-fetch caching, `AbortController` cancellation, TypedArray
 * indexing, threshold filtering, and SDSS building inspection run deterministically in Node tests.
 */

export const LENS_LUT_WIDTH = 512;
export const LENS_LUT_HEIGHT = 512;
export const LENS_LUT_CAPACITY = LENS_LUT_WIDTH * LENS_LUT_HEIGHT; // 262,144 slots

/** Convert an integer feature ID (`fid`) to `(x, y)` texel coordinates and RGBA8 byte offset. */
export function fidToLutCoords(fid) {
  const id = fid | 0;
  const x = id % LENS_LUT_WIDTH;
  const y = Math.floor(id / LENS_LUT_WIDTH);
  const byteOffset = (y * LENS_LUT_WIDTH + x) * 4;
  return { x, y, byteOffset };
}

/** Parse `#rrggbb` or `rrggbb` hex string into `[r, g, b]` (`0..255`). */
export function parseHexRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [226, 232, 240];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const round2 = (n) => Math.round(n * 100) / 100;

export class AnalysisManager {
  /**
   * @param {object} opts
   * @param {Map<string, number>} opts.bidMap `ctx.BID` mapping `osmId -> fid`
   * @param {{ needsUpdate: boolean } | null} [opts.lutTexture] Shared 512x512 `uLensLUT` DataTexture
   * @param {Uint8Array} [opts.lutData] Underlying `Uint8Array(512 * 256 * 4)` buffer
   * @param {{ value: number }} [opts.uLensMix] Shared shader uniform `{ value: 0..1 }`
   * @param {(state: object) => void} [opts.onStateChange] UI listener notified outside `tick()`
   * @param {() => (void | Promise<void>)} [opts.ensureRealismMode] Guard switching World B / Cel -> Realism
   * @param {typeof fetch} [opts.fetchFn] Optional custom `fetch` implementation for testing
   */
  constructor(opts = {}) {
    this.bidMap = opts.bidMap || new Map();
    this.lutData = opts.lutData || new Uint8Array(LENS_LUT_CAPACITY * 4);
    this.lutTexture = opts.lutTexture || null;
    this.uLensMix = opts.uLensMix || { value: 0 };
    this._onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    this._ensureRealismMode = typeof opts.ensureRealismMode === 'function' ? opts.ensureRealismMode : null;
    this._fetchFn = typeof opts.fetchFn === 'function' ? opts.fetchFn : null;

    this._lutCapacity = this.lutData.length >>> 2;
    this._cache = new Map();
    this._abortController = null;
    this._reqSeq = 0;

    this._activeLensId = null;
    this._activePayload = null;
    this._loading = false;
    this._threshold = 0;

    // Flat TypedArray analytical index (allocated/resized on lens activation, zero per-building JS objects)
    this.depthByFid = new Float32Array(0);
    this.handByFid = new Float32Array(0);
    this.classByFid = new Uint8Array(0);
    this.actionByFid = new Uint8Array(0);
    this.activeFids = new Uint32Array(0);
    this._slotPlusOneByFid = new Uint32Array(0);
    this._activeOsmIds = [];
    this._paletteRgb = new Uint8Array(0);
  }

  get activeLensId() {
    return this._activeLensId;
  }

  get activePayload() {
    return this._activePayload;
  }

  get loading() {
    return this._loading;
  }

  get threshold() {
    return this._threshold;
  }

  /** Activate a spatial analysis lens by ID (lazy-fetching & caching its JSON payload if needed). */
  async activate(lensId, endpoint = null) {
    if (!lensId) {
      this.deactivate();
      return null;
    }

    // Cancel any stale in-flight request before starting a new transition
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    const reqSeq = ++this._reqSeq;

    // World B / Cel mode hides REAL_BLDG and lacks aMeta — force Realism mode before activating
    if (this._ensureRealismMode) {
      await this._ensureRealismMode();
      if (reqSeq !== this._reqSeq) return null;
    }

    let payload = this._cache.get(lensId);
    if (!payload) {
      const controller = new AbortController();
      this._abortController = controller;
      this._loading = true;
      this._emitState();

      const fetchImpl = this._fetchFn || globalThis.fetch;
      if (typeof fetchImpl !== 'function') {
        this._loading = false;
        this._abortController = null;
        throw new Error('No fetch implementation available for AnalysisManager');
      }

      const url = endpoint || `/data/analysis/${lensId}.json`;
      try {
        const res = await fetchImpl(url, { signal: controller.signal });
        if (controller.signal.aborted || reqSeq !== this._reqSeq) return null;
        if (!res || !res.ok) {
          throw new Error(`HTTP ${res?.status ?? 'ERR'} loading analysis lens '${lensId}'`);
        }
        payload = await res.json();
      } catch (err) {
        if (controller.signal.aborted || err?.name === 'AbortError' || reqSeq !== this._reqSeq) {
          if (reqSeq === this._reqSeq) {
            this._loading = false;
            this._abortController = null;
          }
          return null;
        }
        if (reqSeq === this._reqSeq) {
          this._loading = false;
          this._abortController = null;
          this._emitState();
        }
        throw err;
      }

      if (payload && typeof payload === 'object') {
        this._cache.set(lensId, payload);
      }
      if (controller.signal.aborted || reqSeq !== this._reqSeq) return null;
      this._abortController = null;
      this._loading = false;
    }

    this._activeLensId = lensId;
    this._activePayload = payload;
    this._buildTypedIndex(payload);

    const defThresh = Number.isFinite(payload?.meta?.defaultThreshold)
      ? payload.meta.defaultThreshold
      : 0;
    this._threshold = round2(Math.max(0, defThresh));
    this.applyThreshold(this._threshold);
    this.uLensMix.value = 1;
    this._emitState();
    return this.getState();
  }

  /** Deactivate the current lens, zero `uLensLUT`, trigger 1 GPU upload, and reset `uLensMix = 0`. */
  deactivate() {
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
    this._reqSeq++;
    this._loading = false;
    this._activeLensId = null;
    this._activePayload = null;
    this._threshold = 0;

    this.lutData.fill(0);
    if (this.lutTexture) this.lutTexture.needsUpdate = true;
    this.uLensMix.value = 0;

    this._emitState();
  }

  /** Update active minimum threshold, repaint `uLensLUT` with zero allocations, and return summary. */
  setThreshold(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return this.computeSummary();
    const maxT = Number.isFinite(this._activePayload?.meta?.maxThreshold)
      ? this._activePayload.meta.maxThreshold
      : Infinity;
    this._threshold = round2(Math.max(0, Math.min(maxT, num)));
    if (this._activeLensId && this._activePayload) {
      this.applyThreshold(this._threshold);
      this._emitState();
    }
    return this.computeSummary();
  }

  /**
   * Zero-allocation LUT painter: clears `lutData`, writes `(r, g, b, 255)` for active `fid`s
   * meeting `depth >= minVal`, and flags `lutTexture.needsUpdate = true` strictly outside `tick()`.
   */
  applyThreshold(minVal) {
    const lut = this.lutData;
    lut.fill(0);
    if (!this._activeLensId || !this._activePayload) {
      if (this.lutTexture) this.lutTexture.needsUpdate = true;
      return;
    }

    const fids = this.activeFids;
    const depths = this.depthByFid;
    const classes = this.classByFid;
    const palRgb = this._paletteRgb;
    const maxClass = Math.max(0, (palRgb.length / 3) - 1);
    const cap = this._lutCapacity;
    const epsMin = minVal - 1e-6;

    for (let i = 0; i < fids.length; i++) {
      const fid = fids[i];
      if (depths[fid] < epsMin) continue;
      if (fid < cap) {
        const cIdx = classes[fid] <= maxClass ? classes[fid] : maxClass;
        const pOff = cIdx * 3;
        const byteOff = fid * 4;
        lut[byteOff] = palRgb[pOff];
        lut[byteOff + 1] = palRgb[pOff + 1];
        lut[byteOff + 2] = palRgb[pOff + 2];
        lut[byteOff + 3] = 255;
      }
    }

    if (this.lutTexture) this.lutTexture.needsUpdate = true;
  }

  /** Compute live SDSS KPIs at the current threshold (`affectedCount`, `criticalCount`, `maxDepth`, `threshold`). */
  computeSummary() {
    if (!this._activeLensId || !this._activePayload) {
      return { affectedCount: 0, criticalCount: 0, maxDepth: 0, threshold: 0 };
    }
    const fids = this.activeFids;
    const depths = this.depthByFid;
    const classes = this.classByFid;
    const critIdx = Math.max(1, (this._activePayload.palette?.length || 5) - 1);
    const epsMin = this._threshold - 1e-6;

    let affectedCount = 0;
    let criticalCount = 0;
    let maxDepth = 0;
    for (let i = 0; i < fids.length; i++) {
      const fid = fids[i];
      const v = depths[fid];
      if (v < epsMin) continue;
      affectedCount++;
      if (classes[fid] >= critIdx) criticalCount++;
      if (v > maxDepth) maxDepth = v;
    }

    return {
      affectedCount,
      criticalCount,
      maxDepth: round2(maxDepth),
      threshold: this._threshold,
    };
  }

  /**
   * O(1) TypedArray lookup for hover/click building raycast (`renderTipDOM`).
   * Returns `null` if no lens is active, `fid` has no analytical exposure, or `depthM < threshold`.
   */
  inspectBuilding(fid) {
    if (!this._activeLensId || !this._activePayload) return null;
    if (!Number.isInteger(fid) || fid < 0 || fid >= this._slotPlusOneByFid.length) return null;

    const slotPlusOne = this._slotPlusOneByFid[fid];
    if (slotPlusOne === 0) return null;

    const depthM = round2(this.depthByFid[fid]);
    if (depthM < this._threshold - 1e-6) return null;

    const handM = round2(this.handByFid[fid]);
    const cIdx = this.classByFid[fid];
    const aIdx = this.actionByFid[fid];
    const labels = this._activePayload.labels || [];
    const actions = this._activePayload.actions || [];
    const palette = this._activePayload.palette || [];

    return {
      osmId: this._activeOsmIds[slotPlusOne - 1],
      depthM,
      handM,
      riskClass: labels[cIdx] ?? `Kelas ${cIdx}`,
      sdssAction: actions[aIdx] ?? '',
      colorHex: palette[cIdx] ?? '#38bdf8',
    };
  }

  getState() {
    return {
      activeLensId: this._activeLensId,
      loading: this._loading,
      meta: this._activePayload?.meta || null,
      palette: this._activePayload?.palette || [],
      labels: this._activePayload?.labels || [],
      summary: this.computeSummary(),
    };
  }

  _buildTypedIndex(payload) {
    const palette = Array.isArray(payload?.palette) && payload.palette.length > 0
      ? payload.palette
      : ['#e2e8f0', '#7dd3fc', '#38bdf8', '#0284c7', '#1e3a8a'];
    this._paletteRgb = new Uint8Array(palette.length * 3);
    for (let i = 0; i < palette.length; i++) {
      const [r, g, b] = parseHexRgb(palette[i]);
      this._paletteRgb[i * 3] = r;
      this._paletteRgb[i * 3 + 1] = g;
      this._paletteRgb[i * 3 + 2] = b;
    }

    const entries = payload?.buildings && typeof payload.buildings === 'object'
      ? Object.entries(payload.buildings)
      : [];

    const resolvedFids = [];
    const resolvedOsmIds = [];
    const resolvedRecs = [];
    let maxFid = this._lutCapacity - 1;

    for (let i = 0; i < entries.length; i++) {
      const [osmId, rec] = entries[i];
      const fid = this.bidMap.get(osmId);
      if (!Number.isInteger(fid) || fid < 0 || !rec) continue;
      if (fid > maxFid) maxFid = fid;
      resolvedFids.push(fid);
      resolvedOsmIds.push(osmId);
      resolvedRecs.push(rec);
    }

    const neededLen = maxFid + 1;
    if (this.depthByFid.length < neededLen) {
      this.depthByFid = new Float32Array(neededLen);
      this.handByFid = new Float32Array(neededLen);
      this.classByFid = new Uint8Array(neededLen);
      this.actionByFid = new Uint8Array(neededLen);
      this._slotPlusOneByFid = new Uint32Array(neededLen);
    } else {
      this.depthByFid.fill(0);
      this.handByFid.fill(0);
      this.classByFid.fill(0);
      this.actionByFid.fill(0);
      this._slotPlusOneByFid.fill(0);
    }

    const count = resolvedFids.length;
    this.activeFids = new Uint32Array(count);
    this._activeOsmIds = resolvedOsmIds;
    const maxC = Math.max(0, palette.length - 1);
    const maxA = Math.max(0, (payload?.actions?.length || 5) - 1);

    for (let i = 0; i < count; i++) {
      const fid = resolvedFids[i];
      const rec = resolvedRecs[i];
      this.activeFids[i] = fid;
      this.depthByFid[fid] = Number.isFinite(rec.v) ? rec.v : 0;
      this.handByFid[fid] = Number.isFinite(rec.h) ? rec.h : 0;
      this.classByFid[fid] = Math.max(0, Math.min(maxC, rec.c | 0));
      this.actionByFid[fid] = Math.max(0, Math.min(maxA, rec.a | 0));
      this._slotPlusOneByFid[fid] = i + 1;
    }
  }

  _emitState() {
    if (this._onStateChange) {
      this._onStateChange(this.getState());
    }
  }
}
