import * as THREE from 'three';

/**
 * ALL-STATION TRAIN BOARDING / ALIGHTING + STASIUN TANAH ABANG BARU COMMUTER LIFE SIM
 * Zero-GC dynamic InstancedMesh simulation (~296 articulated human NPCs):
 *  1) Universal All-Station Boarding & Alighting Pool (84 dynamic NPCs):
 *     Scans every stopped train in ctx.TRAINS with open sliding doors (T.doorOpen > 0.35).
 *     First half of dwell: alighting passengers step physically OUT of open doors onto the platform
 *     while waiting passengers queue cleanly beside the door frames.
 *     Second half of dwell: waiting passengers walk straight INTO the open cabin before doors close!
 *  2) All-Station Platform Waiters (36 NPCs) across Juanda, Gambir, Gondangdia, Karet,
 *     BNI City, Sudirman, Palmerah, MRT ASEAN/Blok M, and LRT Dukuh Atas/Setiabudi/Rasuna/Kuningan.
 *  3) Stasiun Tanah Abang Baru Hub Commuters (176 NPCs):
 *     - Commuters walking from Parkiran Motor, Parkiran Mobil, Halte JakLingko & Ojol Shelter
 *       UP the curved granite steps and physically INTO / OUT OF the Oval Rotunda Main Hall
 *     - Platform waiters along Stasiun Tanah Abang Baru North & South halls (y = 1.15 m)
 *     - JPM Skybridge Tanah Abang commuters (y = 6.84 m)
 *     - Uniformed KAI Services parking gate attendants & green-jacket Ojol drivers
 *     - Banjir Kanal Barat promenade walkers + orange-uniform UPK Badan Air river crew
 */
export function initStationCommuterSim(ctx) {
  const { scene, patch, CAM, SLAB_CLIP } = ctx;

  let _s = 3917241;
  const rnd = () => { _s = (_s * 1664525 + 1013904223) >>> 0; return _s / 4294967296; };
  const pick = arr => arr[(rnd() * arr.length) | 0];

  /* Exact Stasiun Tanah Abang Baru local coordinate frame (matches transit-decor.js 1:1) */
  const C0 = [-1854, 70], dX = 29, dZ = 385, dL = Math.hypot(dX, dZ);
  const ax = [dX / dL, dZ / dL], nv = [-ax[1], ax[0]];
  const W2 = (u, v) => [C0[0] + ax[0] * u + nv[0] * v, C0[1] + ax[1] * u + nv[1] * v];

  /* Exact Oval Rotunda center & granite step floor elevation */
  const ROT_X = -1811.5, ROT_Z = -25.5, ROT_R = 21.8;
  const rotundaFloorY = (x, z) => {
    const r = Math.hypot(x - ROT_X, z - ROT_Z);
    if (r < ROT_R + 2.0) return 1.08;
    if (r < ROT_R + 4.2) return 0.74;
    if (r < ROT_R + 6.4) return 0.40;
    return 0.16;
  };

  /* Exact Banjir Kanal Barat centerline interpolation for west promenade walkers */
  const BKB_PTS = [[-1961, -429], [-1941, -355], [-1905.5, 65], [-1867.5, 385.5], [-1860.5, 546]];
  const bkbAtZ = (zTarget) => {
    for (let i = 0; i < BKB_PTS.length - 1; i++) {
      const a = BKB_PTS[i], b = BKB_PTS[i + 1];
      if ((zTarget >= a[1] && zTarget <= b[1]) || i === BKB_PTS.length - 2) {
        const u = Math.max(0, Math.min(1, (zTarget - a[1]) / (b[1] - a[1] || 1)));
        const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
        return { x: a[0] + dx * u, z: a[1] + dz * u, tx: dx / l, tz: dz / l, nx: -dz / l, nz: dx / l };
      }
    }
    return { x: -1905.5, z: zTarget, tx: 0.1, tz: 0.995, nx: -0.995, nz: 0.1 };
  };

  const SHIRTS_COMMUTER = [
    0xf4f4f0, 0x223854, 0x2c5c8f, 0xd8463e, 0x2d6a56, 0x454c58,
    0xe8c796, 0x72324c, 0x1d232e, 0x6286ab, 0xc76b48, 0xe8edf2, 0x3b6e8c,
  ];
  const PANTS_COMMUTER = [0x1c212a, 0x2c3442, 0x3c3a36, 0x252c36, 0x4d4a44, 0x181c22];
  const SKINS = [0xdba57e, 0xc9926b, 0xe4b58f, 0xb8815b];
  const BAGS = [0x1e232c, 0x2e3b4e, 0x5c3a28, 0x243b32, 0x7a2b34, 0xb89664];

  const AGENTS = [];

  const addWalker = (pts, opts = {}) => {
    let totalLen = 0;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1];
      const len = Math.hypot(dx, dz) || 0.01;
      segs.push({ x0: pts[i][0], z0: pts[i][1], dx, dz, len, s0: totalLen, s1: totalLen + len });
      totalLen += len;
    }
    AGENTS.push({
      kind: opts.kind || 'walker',
      segs,
      totalLen,
      oneWay: !!opts.oneWay,
      rotundaY: !!opts.rotundaY,
      dist: rnd() * totalLen,
      dir: opts.dir ?? (rnd() < 0.5 ? 1 : -1),
      speed: opts.speed ?? (1.18 + rnd() * 0.58),
      yBase: opts.yBase ?? 0.16,
      phase: rnd() * Math.PI * 2,
      shirt: opts.shirt ?? pick(SHIRTS_COMMUTER),
      pants: opts.pants ?? pick(PANTS_COMMUTER),
      skin: pick(SKINS),
      bag: opts.bag ?? (rnd() < 0.68 ? pick(BAGS) : 0),
      scale: 0.94 + rnd() * 0.14,
      x: pts[0][0], z: pts[0][1], yaw: 0,
    });
  };

  const addStationed = (x, z, yaw, opts = {}) => {
    AGENTS.push({
      kind: opts.kind || 'waiter',
      segs: null,
      x0: x, z0: z, x, z, yaw,
      yBase: opts.yBase ?? 0.16,
      radius: opts.radius ?? 0.45,
      phase: rnd() * Math.PI * 2,
      speed: opts.speed ?? (0.35 + rnd() * 0.35),
      shirt: opts.shirt ?? pick(SHIRTS_COMMUTER),
      pants: opts.pants ?? pick(PANTS_COMMUTER),
      skin: pick(SKINS),
      bag: opts.bag ?? (rnd() < 0.55 ? pick(BAGS) : 0),
      scale: 0.94 + rnd() * 0.13,
    });
  };

  /* --------------------------------------------------------------------------
     1) 84 UNIVERSAL DYNAMIC DOOR BOARDING & ALIGHTING COMMUTERS (ALL STATIONS!)
        Automatically bound every frame to EVERY train with T.doorOpen > 0.35!
     -------------------------------------------------------------------------- */
  const N_DOOR_PAX = 84;
  const doorStartIdx = AGENTS.length;
  for (let i = 0; i < N_DOOR_PAX; i++) {
    AGENTS.push({
      kind: 'door_pax',
      slot: i,
      role: i % 2 === 0 ? 'alight' : 'board',
      rank: (i >> 1) % 3,
      sideSign: ((i >> 2) % 2 === 0) ? 1 : -1,
      tangJitter: (rnd() - 0.5) * 0.65,
      phase: rnd() * Math.PI * 2,
      shirt: pick(SHIRTS_COMMUTER),
      pants: pick(PANTS_COMMUTER),
      skin: pick(SKINS),
      bag: rnd() < 0.72 ? pick(BAGS) : 0,
      scale: 0.94 + rnd() * 0.14,
      x: -1861.5, z: -30, yaw: 0, yBase: 1.15,
    });
  }

  /* --------------------------------------------------------------------------
     2) 36 PERMANENT PLATFORM WAITERS ACROSS ALL OTHER STATIONS ON THE MAP
        (Karet, BNI City, Sudirman, Palmerah, Juanda, Gondangdia, Gambir, MRT, LRT)
     -------------------------------------------------------------------------- */
  const OTHER_STATIONS = [
    { x: 325.3, z: -1842, y: 10.15, dx: -0.04, dz: -0.999, n: 3 }, // Stasiun Juanda (viaduk +9 m, peron +10.15 m)
    { x: 341.9, z: -778,  y: 10.15, dx: 0.12,  dz: 0.992,  n: 4 }, // Stasiun Gambir (exact w201183532!)
    { x: 570.5, z: 271,   y: 10.15, dx: 0.10,  dz: 0.995,  n: 3 }, // Stasiun Gondangdia
    { x: -1266, z: 1909,  y: 1.35,  dx: 0.97,  dz: 0.22,   n: 3 }, // Stasiun Karet
    { x: -794,  z: 2002,  y: 1.35,  dx: 0.97,  dz: 0.22,   n: 4 }, // Stasiun BNI City
    { x: -400,  z: 2087,  y: 1.35,  dx: 0.97,  dz: 0.22,   n: 4 }, // Stasiun Sudirman
    { x: -3338, z: 2634,  y: 1.35,  dx: -0.68, dz: 0.73,   n: 3 }, // Stasiun Palmerah
    { x: -3218, z: 6079,  y: 12.65, dx: -0.06, dz: 0.998,  n: 3 }, // Stasiun MRT ASEAN
    { x: -3257, z: 6720,  y: 12.65, dx: -0.06, dz: 0.998,  n: 3 }, // Stasiun MRT Blok M BCA
    { x: -209,  z: 2348,  y: 11.65, dx: 0.85,  dz: 0.52,   n: 3 }, // Stasiun LRT Dukuh Atas BSI
    { x: 297,   z: 2838,  y: 11.65, dx: 0.24,  dz: 0.97,   n: 1 }, // Stasiun LRT Setiabudi
    { x: 525,   z: 4208,  y: 11.65, dx: 0.13,  dz: 0.99,   n: 1 }, // Stasiun LRT Rasuna Said
    { x: 630,   z: 5002,  y: 11.65, dx: 0.14,  dz: 0.99,   n: 1 }, // Stasiun LRT Kuningan
  ];
  for (const st of OTHER_STATIONS) {
    const nx = -st.dz, nz = st.dx;
    for (let k = 0; k < st.n; k++) {
      const sOff = (k - (st.n - 1) * 0.5) * 12 + (rnd() - 0.5) * 4;
      const lat = (k % 2 === 0 ? 1 : -1) * (3.2 + rnd() * 1.4);
      const wx = st.x + st.dx * sOff + nx * lat;
      const wz = st.z + st.dz * sOff + nz * lat;
      addStationed(wx, wz, Math.atan2(-nx * (lat > 0 ? 1 : -1), -nz * (lat > 0 ? 1 : -1)), {
        kind: 'plat_wait', yBase: st.y, radius: 0.65, speed: 0.35 + rnd() * 0.25,
      });
    }
  }

  /* --------------------------------------------------------------------------
     3) 38 ROTUNDA MAIN HALL ENTRANCE / EXIT FLOWS (STASIUN TANAH ABANG BARU!)
        Commuters physically climb the granite steps & enter/exit the Rotunda Hall!
     -------------------------------------------------------------------------- */
  const ROT_ROUTES = [
    /* From Parkiran Motor -> Plaza -> Up Granite Steps -> INSIDE Oval Rotunda Lobby */
    [[-1773, -96], [-1773, -72], [-1780, -48], [-1788, -32], [-1793.5, -27], [-1802.5, -26]],
    [[-1768, -86], [-1776, -62], [-1783, -40], [-1791, -28], [-1801.5, -24]],
    /* From Parkiran Mobil -> Pedestrian Path -> Up Granite Steps -> INSIDE Oval Rotunda Lobby */
    [[-1764, -132], [-1771, -112], [-1776, -84], [-1781, -50], [-1789, -31], [-1802.0, -25]],
    [[-1752, -124], [-1762, -108], [-1774, -76], [-1784, -44], [-1792, -30], [-1801.0, -27]],
    /* From Halte Integrasi TransJakarta / Mikrotrans JakLingko -> Rotunda Lobby */
    [[-1751, -70], [-1759, -56], [-1772, -40], [-1785, -28], [-1794, -25.5], [-1803.0, -25.5]],
    [[-1749, -42], [-1761, -34], [-1775, -26], [-1788, -25.5], [-1802.5, -25.5]],
    [[-1754, -26], [-1767, -23], [-1780, -24], [-1791, -25.0], [-1802.0, -25.0]],
    /* From Zona Ojol Drop-Off Shelter (South-East Apron) -> Rotunda Lobby */
    [[-1771, 24], [-1774, 8], [-1780, -8], [-1789, -18], [-1796, -23], [-1803.0, -25]],
    [[-1764, 16], [-1770, 2], [-1779, -12], [-1788, -20], [-1802.0, -24]],
    /* From Kiosks & Front Drop-Off Barrel-Vault Canopy -> Rotunda Lobby */
    [[-1778, -16], [-1786, -21], [-1794, -24], [-1803.5, -25.5]],
    [[-1779, -36], [-1787, -31], [-1795, -27], [-1803.5, -25.5]],
  ];
  for (let i = 0; i < 38; i++) {
    const r = ROT_ROUTES[i % ROT_ROUTES.length];
    const jx = (rnd() - 0.5) * 1.4, jz = (rnd() - 0.5) * 1.2;
    const pts = r.map(([px, pz], idx) => idx === r.length - 1 ? [px, pz + (rnd() - 0.5) * 2.2] : [px + jx, pz + jz]);
    addWalker(pts, {
      kind: 'ta_rotunda',
      rotundaY: true,
      speed: 1.15 + rnd() * 0.55,
      dir: i % 2 === 0 ? 1 : -1,
    });
  }

  /* --------------------------------------------------------------------------
     4) 30 PARKIRAN MOTOR / MOBIL COMMUTERS + KAI SERVICES PARKING ATTENDANTS
     -------------------------------------------------------------------------- */
  const PARK_ROUTES = [
    [[-1781, -100], [-1781, -78], [-1778, -62]],
    [[-1773, -102], [-1773, -82], [-1775, -60]],
    [[-1765, -98],  [-1765, -75], [-1772, -58]],
    [[-1780, -138], [-1764, -138], [-1750, -132], [-1760, -118]],
    [[-1744, -128], [-1758, -126], [-1772, -122], [-1775, -108]],
  ];
  for (let i = 0; i < 24; i++) {
    const r = PARK_ROUTES[i % PARK_ROUTES.length];
    const pts = r.map(([px, pz]) => [px + (rnd() - 0.5) * 1.2, pz + (rnd() - 0.5) * 1.2]);
    addWalker(pts, { kind: 'ta_park', yBase: 0.14, speed: 1.05 + rnd() * 0.45 });
  }
  /* 6 Uniformed KAI Services Parking Gate & Security Officers (Navy + High-Vis Orange) */
  const KAI_STAFF = [
    [-1761.5, -115.5, 0.3],  // Pos Parkir Mobil
    [-1759.5, -116.5, -0.5], // Gate Mobil
    [-1762.0, -63.0, 1.4],   // Pos Parkir Motor
    [-1776.5, -62.5, 2.2],   // Security Parkir Motor
    [-1788.5, -21.0, 1.57],  // Security Pintu Rotunda Selatan
    [-1788.5, -30.0, 1.57],  // Security Pintu Rotunda Utara
  ];
  for (let i = 0; i < KAI_STAFF.length; i++) {
    const [sx, sz, sy] = KAI_STAFF[i];
    addStationed(sx, sz, sy, {
      kind: 'ta_staff',
      yBase: i >= 4 ? rotundaFloorY(sx, sz) : 0.14,
      shirt: i % 2 === 0 ? 0xed6b23 : 0x1b3058,
      pants: 0x161b24,
      bag: 0,
      radius: 0.35,
    });
  }

  /* --------------------------------------------------------------------------
     5) 26 HALTE INTEGRASI JAKLINGKO COMMUTERS + GREEN-JACKET OJOL DRIVERS
     -------------------------------------------------------------------------- */
  /* 16 Commuters queuing & boarding at Halte Integrasi TransJakarta / JakLingko (Jalur 1–3) */
  for (let i = 0; i < 16; i++) {
    const isEast = i % 2 === 0;
    const hx = isEast ? -1747.5 + (rnd() - 0.5) * 1.2 : -1755.0 + (rnd() - 0.5) * 1.2;
    const hz = -82 + (i / 15) * 56 + (rnd() - 0.5) * 2.0;
    addStationed(hx, hz, isEast ? -Math.PI * 0.5 : Math.PI * 0.5, {
      kind: 'ta_halte', yBase: 0.38, radius: 0.60, speed: 0.4 + rnd() * 0.3,
    });
  }
  /* 10 Signature Emerald-Green Gojek / Grab Ojol Drivers & Riders at Zona Pick-Up Ojol */
  for (let i = 0; i < 10; i++) {
    const ox = -1778 + (i % 5) * 4.2 + (rnd() - 0.5) * 1.0;
    const oz = 10 + ((i / 5) | 0) * 13.5 + (rnd() - 0.5) * 1.8;
    addStationed(ox, oz, (rnd() - 0.5) * Math.PI * 2, {
      kind: 'ta_ojol',
      yBase: 0.14,
      shirt: i < 7 ? 0x109c44 : pick(SHIRTS_COMMUTER), // 7 green-jacket Ojol drivers + 3 waiting passengers!
      pants: 0x1b2028,
      bag: i < 7 ? 0 : pick(BAGS),
      radius: 0.55,
    });
  }

  /* --------------------------------------------------------------------------
     6) 36 ACTIVE COMMUTERS ON STASIUN TANAH ABANG BARU PLATFORMS (North + South)
     -------------------------------------------------------------------------- */
  const TA_PLAT_VS = [-16.2, -5.2, 5.4, 15.8];
  for (let i = 0; i < 36; i++) {
    const pv = TA_PLAT_VS[i % TA_PLAT_VS.length] + (rnd() - 0.5) * 1.6;
    const isSouth = i >= 24;
    const u0 = isSouth ? (108 + rnd() * 54) : (-176 + rnd() * 132);
    const u1 = u0 + (rnd() < 0.5 ? 1 : -1) * (10 + rnd() * 16);
    const u1c = isSouth ? Math.max(106, Math.min(184, u1)) : Math.max(-182, Math.min(-18, u1));
    const [x0, z0] = W2(u0, pv);
    const [x1, z1] = W2(u1c, pv);
    addWalker([[x0, z0], [x1, z1]], {
      kind: 'ta_platform',
      yBase: 1.15,
      speed: 0.72 + rnd() * 0.45,
    });
  }

  /* --------------------------------------------------------------------------
     7) 16 ACTIVE JPM SKYBRIDGE TANAH ABANG WALKERS (y = 6.84 m)
     -------------------------------------------------------------------------- */
  const sbA = [-1821.5, 152], sbB = [-1779.5, 535];
  const sdx = sbB[0] - sbA[0], sdz = sbB[1] - sbA[1], sbL = Math.hypot(sdx, sdz);
  const sax = [sdx / sbL, sdz / sbL], snv = [-sax[1], sax[0]];
  for (let i = 0; i < 16; i++) {
    const off = (rnd() - 0.5) * 3.8;
    const s0 = 18 + (i / 16) * (sbL - 90);
    const s1 = Math.min(sbL - 18, s0 + 70 + rnd() * 60);
    addWalker([
      [sbA[0] + sax[0] * s0 + snv[0] * off, sbA[1] + sax[1] * s0 + snv[1] * off],
      [sbA[0] + sax[0] * s1 + snv[0] * off, sbA[1] + sax[1] * s1 + snv[1] * off],
    ], {
      kind: 'ta_skybridge',
      yBase: 6.84,
      speed: 1.05 + rnd() * 0.5,
    });
  }

  /* --------------------------------------------------------------------------
     8) 12 BANJIR KANAL BARAT WATERFRONT PROMENADE WALKERS & UPK BADAN AIR CREW
     -------------------------------------------------------------------------- */
  /* 8 Promenade Walkers / Joggers along West Bank Jalan Inspeksi BKB (avoiding bridges) */
  const BKB_SPANS = [[-390, -130], [-92, 34], [108, 315], [392, 515]];
  for (let i = 0; i < 8; i++) {
    const [zA, zB] = BKB_SPANS[i % BKB_SPANS.length];
    const pts = [];
    const lat = 15.8 + (rnd() - 0.5) * 2.2; // West promenade deck (offset -15.8 m from canal centerline)
    for (let k = 0; k <= 5; k++) {
      const zv = zA + (zB - zA) * (k / 5);
      const b = bkbAtZ(zv);
      pts.push([b.x + b.nx * lat, b.z + b.nz * lat]);
    }
    addWalker(pts, { kind: 'bkb_walk', yBase: 0.24, speed: 1.15 + rnd() * 0.75 });
  }
  /* 4 Bright-Orange UPK Badan Air DKI Jakarta ("Pasukan Oranye") River Maintenance Crew */
  for (let i = 0; i < 4; i++) {
    const zv = i < 2 ? (8 + i * 6.5) : (52 + (i - 2) * 8.0);
    const b = bkbAtZ(zv);
    const lat = i < 2 ? 12.8 : 16.5;
    addStationed(b.x + b.nx * lat, b.z + b.nz * lat, Math.atan2(-b.nx, -b.nz), {
      kind: 'bkb_upk',
      yBase: i < 2 ? 0.56 : 0.28,
      shirt: 0xff6210, // Iconic orange UPK Badan Air DKI Jakarta jersey!
      pants: 0x1a2638,
      bag: 0,
      radius: 0.75,
    });
  }

  const N = AGENTS.length;

  /* ---- 5 Articulated Zero-GC InstancedMeshes (Slab-Clipped & Crisp at Zoom 1.4..6.0) ---- */
  const gTorso = new THREE.BoxGeometry(0.42, 0.62, 0.24);
  const gHead  = new THREE.SphereGeometry(0.16, 8, 6);
  const gLeg   = new THREE.BoxGeometry(0.14, 0.64, 0.16);
  const gBag   = new THREE.BoxGeometry(0.14, 0.36, 0.26);

  const npcMat = patch(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.68, metalness: 0.04, clippingPlanes: SLAB_CLIP,
  }), 'senNpcMat');
  const imTorso = new THREE.InstancedMesh(gTorso, npcMat, N);
  const imHead  = new THREE.InstancedMesh(gHead,  npcMat, N);
  const imLegL  = new THREE.InstancedMesh(gLeg,   npcMat, N);
  const imLegR  = new THREE.InstancedMesh(gLeg,   npcMat, N);
  const imBag   = new THREE.InstancedMesh(gBag,   npcMat, N);

  const group = new THREE.Group();
  group.name = 'StationCommuterLifeNPCs';
  for (const im of [imTorso, imHead, imLegL, imLegR, imBag]) {
    im.frustumCulled = false;
    im.castShadow = false;
    im.receiveShadow = true;
    group.add(im);
  }
  scene.add(group);

  const col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = AGENTS[i];
    imTorso.setColorAt(i, col.setHex(a.shirt));
    imHead.setColorAt(i,  col.setHex(a.skin));
    imLegL.setColorAt(i,  col.setHex(a.pants));
    imLegR.setColorAt(i,  col.setHex(a.pants));
    imBag.setColorAt(i,   col.setHex(a.bag || 0x1e232c));
  }
  for (const im of [imTorso, imHead, imLegL, imLegR, imBag]) {
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  /* Zero-GC Pre-Allocated Scratch Math */
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _sc = new THREE.Vector3();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const _openTrains = [];

  let ticks = 0;
  let _acc = 0;

  const audit = {
    totalNpcs: N,
    doorPaxPool: N_DOOR_PAX,
    openDoorTrains: 0,
    activeBoarding: 0,
    activeAlighting: 0,
    openStops: [],
    ticks: 0,
  };
  window.__stationCommuterAudit = audit;

  function poseHuman(idx, x, y0, z, yaw, stride, lean, sc, hasBag) {
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    /* Torso */
    _e.set(lean, yaw, 0); _q.setFromEuler(_e);
    _p.set(x, y0 + 0.94 * sc, z); _sc.set(sc, sc, sc);
    _m.compose(_p, _q, _sc);
    imTorso.setMatrixAt(idx, _m);
    /* Head */
    _e.set(0, yaw, 0); _q.setFromEuler(_e);
    _p.set(x + sinY * lean * 0.25, y0 + 1.44 * sc, z + cosY * lean * 0.25);
    _m.compose(_p, _q, _sc);
    imHead.setMatrixAt(idx, _m);
    /* Legs */
    const hipOff = 0.12 * sc;
    _e.set(stride, yaw, 0); _q.setFromEuler(_e);
    _p.set(x + cosY * hipOff, y0 + 0.34 * sc, z - sinY * hipOff);
    _m.compose(_p, _q, _sc);
    imLegL.setMatrixAt(idx, _m);

    _e.set(-stride, yaw, 0); _q.setFromEuler(_e);
    _p.set(x - cosY * hipOff, y0 + 0.34 * sc, z + sinY * hipOff);
    _m.compose(_p, _q, _sc);
    imLegR.setMatrixAt(idx, _m);

    /* Commuter backpack / sling bag */
    if (hasBag) {
      const bagOff = -0.18 * sc;
      _e.set(lean, yaw, 0); _q.setFromEuler(_e);
      _p.set(x + sinY * bagOff, y0 + 0.96 * sc, z + cosY * bagOff);
      _m.compose(_p, _q, _sc);
      imBag.setMatrixAt(idx, _m);
    } else {
      imBag.setMatrixAt(idx, _zero);
    }
  }

  function hideHuman(idx) {
    imTorso.setMatrixAt(idx, _zero);
    imHead.setMatrixAt(idx,  _zero);
    imLegL.setMatrixAt(idx,  _zero);
    imLegR.setMatrixAt(idx,  _zero);
    imBag.setMatrixAt(idx,   _zero);
  }

  function stepStationCommuters(dt, hour, t) {
    const zoom = CAM && CAM.cur ? (CAM.cur.zZoom ?? CAM.cur.zoom ?? 2.0) : 2.0;
    const visible = zoom > 0.34;
    group.visible = visible;
    if (!visible) return;

    _acc += dt;
    if (_acc < 0.028 && ticks > 2) return;
    const stepDt = Math.min(0.12, _acc || dt);
    _acc = 0;
    ticks++;

    /* Gather all currently door-open trains across EVERY station on the map! */
    const TRAINS = ctx.TRAINS || [];
    _openTrains.length = 0;
    const openStops = [];
    for (let ti = 0; ti < TRAINS.length; ti++) {
      const T = TRAINS[ti];
      if (T.doorOpen > 0.35 && T.doorSpots && T.doorSpots.length > 0) {
        _openTrains.push(T);
        openStops.push(T.stopInfo?.name || T.c?.corrName || 'Stasiun');
      }
    }

    let nBoard = 0, nAlight = 0;
    const isLateNight = hour >= 23.4 || hour < 4.5;

    /* 1) Update dynamic all-station boarding / alighting pool */
    if (_openTrains.length === 0) {
      for (let i = 0; i < N_DOOR_PAX; i++) hideHuman(doorStartIdx + i);
    } else {
      for (let i = 0; i < N_DOOR_PAX; i++) {
        const idx = doorStartIdx + i;
        const a = AGENTS[idx];
        const T = _openTrains[i % _openTrains.length];
        const spots = T.doorSpots;
        const sp = spots[(Math.floor(i / _openTrains.length) * 3 + a.rank) % spots.length];
        const dx = sp[0], dy = sp[1], dz = sp[2], nx = sp[3], nz = sp[4];
        const tx = -nz, tz = nx; /* platform tangent direction parallel to train */
        const dwellTot = Math.max(8, T.dwellTotal || 18);
        const dwellFrac = Math.min(1, Math.max(0, (dwellTot - T.dwell) / dwellTot));

        if (a.role === 'alight') {
          /* Alighting wave (dwellFrac 0.05..0.58): step physically OUT of open doorway onto platform & stroll away */
          const t0 = 0.05 + a.rank * 0.075;
          const u = (dwellFrac - t0) / 0.36;
          if (u <= 0 || u >= 1.15) {
            hideHuman(idx);
            continue;
          }
          nAlight++;
          const uStep = Math.min(1, u / 0.42);
          const uWalk = Math.max(0, (u - 0.38) / 0.77);
          const dOut = -0.35 + uStep * 1.95;
          const dTang = a.tangJitter * 0.45 + a.sideSign * uWalk * 4.6;
          const px = dx + nx * dOut + tx * dTang;
          const pz = dz + nz * dOut + tz * dTang;
          const vx = u < 0.40 ? nx : tx * a.sideSign;
          const vz = u < 0.40 ? nz : tz * a.sideSign;
          const yaw = Math.atan2(vx, vz);
          const ph = t * 7.8 + a.phase;
          const stride = Math.sin(ph) * 0.45;
          const bob = Math.abs(Math.sin(ph)) * 0.045;
          const scFade = u < 0.12 ? (u / 0.12) : u > 0.98 ? Math.max(0, (1.15 - u) / 0.17) : 1.0;
          poseHuman(idx, px, dy + bob, pz, yaw, stride, 0.05, a.scale * scFade, !!a.bag);
        } else {
          /* Boarding wave: wait politely beside door while alighting finishes, then step INTO open cabin (dwellFrac 0.42..0.90) */
          const tGo = 0.42 + a.rank * 0.085;
          const u = (dwellFrac - tGo) / 0.30;
          if (u >= 1.0) {
            /* Already boarded inside the train cabin! */
            hideHuman(idx);
            continue;
          }
          nBoard++;
          let dOut, dTang, vx, vz, stride = 0, bob = 0, scFade = 1.0;
          if (u <= 0) {
            /* Waiting neatly in side queue beside open door ("Dahulukan penumpang turun") */
            dOut = 1.62 + a.rank * 0.24;
            dTang = a.sideSign * (1.05 + a.rank * 0.42) + a.tangJitter * 0.25;
            vx = -nx; vz = -nz;
            stride = Math.sin(t * 2.2 + a.phase) * 0.05;
          } else {
            /* Walking briskly into the open doorway & vanishing inside cabin */
            const sm = u * u * (3 - 2 * u);
            dOut = (1.62 + a.rank * 0.24) * (1 - sm) + (-0.42) * sm;
            dTang = (a.sideSign * (1.05 + a.rank * 0.42)) * Math.max(0, 1 - u * 1.65);
            vx = -nx * 0.85 - tx * a.sideSign * Math.max(0, 0.55 - u);
            vz = -nz * 0.85 - tz * a.sideSign * Math.max(0, 0.55 - u);
            const ph = t * 8.2 + a.phase;
            stride = Math.sin(ph) * 0.46;
            bob = Math.abs(Math.sin(ph)) * 0.045;
            scFade = u > 0.82 ? Math.max(0, (1.0 - u) / 0.18) : 1.0;
          }
          const px = dx + nx * dOut + tx * dTang;
          const pz = dz + nz * dOut + tz * dTang;
          poseHuman(idx, px, dy + bob, pz, Math.atan2(vx, vz), stride, u > 0 ? 0.06 : 0, a.scale * scFade, !!a.bag);
        }
      }
    }

    /* 2) Update all static-route walkers & stationed commuters (Tanah Abang + Other Stations + BKB) */
    for (let i = doorStartIdx + N_DOOR_PAX; i < N; i++) {
      const a = AGENTS[i];
      if (isLateNight && a.kind !== 'ta_staff' && (i % 3 !== 0)) {
        hideHuman(i);
        continue;
      }

      let stride = 0, bob = 0, lean = 0, scMul = 1.0;
      if (a.segs) {
        a.dist += a.dir * a.speed * stepDt;
        if (a.dist >= a.totalLen) { a.dist = a.totalLen; a.dir = -1; }
        else if (a.dist <= 0)     { a.dist = 0;          a.dir = 1;  }
        let seg = a.segs[a.segs.length - 1];
        for (let k = 0; k < a.segs.length; k++) {
          if (a.dist <= a.segs[k].s1) { seg = a.segs[k]; break; }
        }
        const f = (a.dist - seg.s0) / seg.len;
        a.x = seg.x0 + seg.dx * f;
        a.z = seg.z0 + seg.dz * f;
        a.yaw = Math.atan2(seg.dx * a.dir, seg.dz * a.dir);
        const ph = t * (a.kind === 'ta_platform' ? 5.6 : 7.2) + a.phase;
        stride = Math.sin(ph) * 0.42;
        bob = Math.abs(Math.sin(ph)) * 0.045;
        lean = 0.04;
        /* Smooth fade when physically entering inside the Rotunda glass lobby doors! */
        if (a.rotundaY) {
          const rRot = Math.hypot(a.x - ROT_X, a.z - ROT_Z);
          if (rRot < ROT_R - 0.2) scMul = Math.max(0.05, (rRot - (ROT_R - 2.6)) / 2.4);
        }
      } else {
        const ph = t * a.speed + a.phase;
        a.x = a.x0 + Math.cos(ph) * a.radius;
        a.z = a.z0 + Math.sin(ph * 0.84) * a.radius;
        if (a.radius > 0.42) {
          a.yaw = Math.atan2(-Math.sin(ph), Math.cos(ph * 0.84) * 0.84);
          stride = Math.sin(t * 3.6 + a.phase) * 0.16;
          bob = Math.abs(Math.sin(t * 3.6 + a.phase)) * 0.018;
        }
      }

      const y0 = (a.rotundaY ? rotundaFloorY(a.x, a.z) : a.yBase) + bob;
      poseHuman(i, a.x, y0, a.z, a.yaw, stride, lean, a.scale * scMul, !!a.bag);
    }

    imTorso.instanceMatrix.needsUpdate = true;
    imHead.instanceMatrix.needsUpdate = true;
    imLegL.instanceMatrix.needsUpdate = true;
    imLegR.instanceMatrix.needsUpdate = true;
    imBag.instanceMatrix.needsUpdate = true;

    audit.openDoorTrains = _openTrains.length;
    audit.activeBoarding = nBoard;
    audit.activeAlighting = nAlight;
    audit.openStops = openStops;
    audit.ticks = ticks;
  }

  ctx.stepStationCommuters = stepStationCommuters;
  stepStationCommuters(0.033, 10.0, 0.0);
}
