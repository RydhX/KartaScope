/**
 * JakSim Unified 2D Forecourt Reservation Ledger & Street-Furniture Exclusion Bridge.
 *
 * Eliminates double-spawning collisions between `commercial-kits.js`, `jakarta-retail-kits.js`,
 * `parcel-composer.js`, `place-emitter.js`, and generic `street-furniture.js` props!
 *
 * Every parcel element (building plinth, entry clear zone, parking gate island, pos satpam,
 * pylon, patio deck, drive-thru lane, motorcycle shelter bay, car bay, ATM booth, planter)
 * reserves a named 2D bounding rectangle in edge-local `(u0, u1, o0, o1)` space before emitting.
 */

export class ParcelOccupancyLedger {
  constructor(edgeLen = 0, frontClear = 8) {
    this.edgeLen = edgeLen;
    this.frontClear = frontClear;
    this.rects = []; // { u0, u1, o0, o1, kind }
  }

  /** Check whether `(u0..u1, o0..o1)` overlaps any existing reservation (optionally allowing overlap with kinds in `ignoreKinds`). */
  isFree(u0, u1, o0, o1, pad = 0.15, ignoreKinds = null) {
    const a0 = Math.min(u0, u1) - pad, a1 = Math.max(u0, u1) + pad;
    const b0 = Math.min(o0, o1) - pad, b1 = Math.max(o0, o1) + pad;
    for (let i = 0; i < this.rects.length; i++) {
      const r = this.rects[i];
      if (ignoreKinds && ignoreKinds.has(r.kind)) continue;
      if (a1 <= r.u0 || a0 >= r.u1 || b1 <= r.o0 || b0 >= r.o1) continue;
      return false;
    }
    return true;
  }

  /** Reserve a rectangle if free; returns `true` if successfully reserved. */
  tryReserve(u0, u1, o0, o1, kind, pad = 0.12, ignoreKinds = null) {
    if (!this.isFree(u0, u1, o0, o1, pad, ignoreKinds)) return false;
    this.rects.push({
      u0: Math.min(u0, u1),
      u1: Math.max(u0, u1),
      o0: Math.min(o0, o1),
      o1: Math.max(o0, o1),
      kind,
    });
    return true;
  }

  /** Force-reserve a priority architectural zone (e.g., main entrance clear corridor or curb cut). */
  reserveForce(u0, u1, o0, o1, kind) {
    this.rects.push({
      u0: Math.min(u0, u1),
      u1: Math.max(u0, u1),
      o0: Math.min(o0, o1),
      o1: Math.max(o0, o1),
      kind,
    });
  }

  /** Find a free slot along `u` within `[uMin, uMax]` for an item of width `w` at depth `[o0, o1]`. */
  findFreeSlotU(w, o0, o1, uMin, uMax, step = 0.75, pad = 0.18) {
    const hw = w * 0.5;
    for (let u = uMin + hw; u <= uMax - hw + 1e-4; u += step) {
      if (this.isFree(u - hw, u + hw, o0, o1, pad)) return u;
    }
    return null;
  }

  hasKind(kind) {
    for (let i = 0; i < this.rects.length; i++) {
      if (this.rects[i].kind === kind) return true;
    }
    return false;
  }
}

/**
 * Register a commercial parcel / parking gate forecourt into `ctx.CUSTOM_STERILE_RECTS`
 * (consumed by `street-furniture.js`) so generic street benches, lamps, and parked motorbikes
 * never clip into driveways, parking barriers, guardhouses, or minimarket aprons.
 */
export function registerParcelExclusion(ctx, cx, cz, hx, hz, ang = 0, tag = 'parcel') {
  if (!ctx) return;
  if (!ctx.CUSTOM_STERILE_RECTS) ctx.CUSTOM_STERILE_RECTS = [];
  // Keep bounding list bounded & deduplicated within 3m
  const arr = ctx.CUSTOM_STERILE_RECTS;
  for (let i = arr.length - 1; i >= Math.max(0, arr.length - 64); i--) {
    const r = arr[i];
    if (Math.hypot((r.cx ?? r.x ?? 0) - cx, (r.cz ?? r.z ?? 0) - cz) < 2.8) return;
  }
  const cos = Math.abs(Math.cos(ang)), sin = Math.abs(Math.sin(ang));
  const rx = hx * cos + hz * sin;
  const rz = hx * sin + hz * cos;
  arr.push({
    x0: cx - rx, x1: cx + rx,
    z0: cz - rz, z1: cz + rz,
    cx, cz, hx, hz, ang, tag,
  });
}
