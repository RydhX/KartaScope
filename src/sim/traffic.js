import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CEL_VEHICLE_GLSL } from '../shaders/cel-shaders.js';
import { buildVehicleGeometries } from './traffic-models.js';
const BUS_FLEET_PALETTE = [new THREE.Color('#1f6f54'), new THREE.Color('#2d5a9e'), new THREE.Color('#c84b31')];
function createBusLiveryStub() {
  return {
    pickLiveryForPos: (_x, _z, rng) => Math.floor((rng ? rng() : 0) * BUS_FLEET_PALETTE.length),
    updateBusFront() {},
    updateBusRear() {},
    finalize() {},
  };
}
import { createContainerLiverySystem, CONTAINER_PALETTE, TRACTOR_CAB_PALETTE } from './container-livery.js';
import { createFleetLiverySystem, FLEET_BODY_COL } from './fleet-livery.js';

export async function initTraffic(ctx) {
  const {
    Buckets, CFG, DX, PL, Qd, R, RAILPL, ROADS, SX0, SX1, SZ0, SZ1, U, chunkKey, colorize, fillAttr, groundMat, hj, loaderSet, ortho, patch, pick, renderer, rep, ribbon, rr, scene, tick0, toXZ
  } = ctx;
  loaderSet('Menyusun graf lalu lintas…', 0.72); await tick0();
  const DRIVE = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential', 'unclassified', 'busway', 'living_street', 'service']);
  const CLSW = {
    motorway: 21, motorway_link: 8.0,
    trunk: 17.5, trunk_link: 6.2,
    primary: 15.5, primary_link: 5.5,
    secondary: 10.2, secondary_link: 4.2,
    tertiary: 4.2, tertiary_link: 1.8,
    residential: 0.78, unclassified: 0.75,
    living_street: 0.34, service: 0.20,
    busway: 1.8
  };

  /* ================================================================
     CITY SCHEDULE ENGINE (Rutinitas Kota Jakarta: Jam Sibuk Macet Panjang, Siang, Malam PKL, Jumat Istiqlal, Minggu CFD)
     ================================================================ */
  const CITY_SCHED = {
    dayMode: 0, /* 0 = Hari Kerja, 1 = Jumat Siang (Istiqlal), 2 = Minggu Pagi CFD (Thamrin-Sudirman) */
    rushAM: 0, rushPM: 0, pulangKerja: 0, rush: 0, midday: 0, nightPKL: 0, lateNight: 0, jumat: 0, cfd: 0, jamK: 0.35, ojolK: 0.7, scrubBurst: 0, lastH: -1,
    update(h) {
      const ss = THREE.MathUtils.smoothstep;
      if (this.lastH >= 0 && Math.abs(h - this.lastH) > 0.25) this.scrubBurst = 2.8;
      this.lastH = h;
      const am = ss(h, 6.0, 6.9) * (1 - ss(h, 9.1, 10.1));
      /* Pulang Kerja Jakarta 17:00 - 19:30 (puncak macet sore-malam hari kerja & Jumat sore!) */
      const pmRaw = ss(h, 16.20, 17.00) * (1 - ss(h, 19.35, 20.65));
      const pmDayMul = this.dayMode === 2 ? 0.45 : (this.dayMode === 1 ? 1.08 : 1.0);
      this.cfd = this.dayMode === 2 ? ss(h, 5.4, 6.1) * (1 - ss(h, 10.0, 11.0)) : 0;
      this.jumat = this.dayMode === 1 ? ss(h, 10.6, 11.3) * (1 - ss(h, 13.3, 14.3)) : 0;
      this.rushAM = am * (1 - this.cfd);
      this.rushPM = THREE.MathUtils.clamp(pmRaw * pmDayMul, 0, 1.0);
      this.pulangKerja = this.dayMode === 2 ? 0 : ss(h, 16.55, 17.05) * (1 - ss(h, 19.25, 20.25));
      this.rush = Math.max(this.rushAM, this.rushPM);
      this.midday = ss(h, 11.0, 12.0) * (1 - ss(h, 13.8, 14.9));
      this.nightPKL = Math.max(ss(h, 17.2, 18.4), 1 - ss(h, 0.4, 2.2));
      this.lateNight = ss(h, 0.2, 1.2) * (1 - ss(h, 4.2, 5.4));
      /* Dini hari lancar kencang (0.04), siang lancar hidup (0.28), jam sibuk pagi & pulang kerja 17-19 MACET PANJANG (1.0)! */
      const dayBase = ss(h, 5.4, 6.8) * (1 - ss(h, 21.8, 23.8)) * (1 - this.cfd * 0.65);
      this.jamK = THREE.MathUtils.clamp(dayBase * 0.28 + Math.max(this.rushAM * 0.74, this.rushPM * 0.84), 0.04, 1.0);
      this.ojolK = THREE.MathUtils.clamp(0.18 + dayBase * 0.48 + this.rush * 0.46 + this.nightPKL * 0.24 - this.lateNight * 0.25, 0.12, 1.0);
    }
  };
  CITY_SCHED.update(CFG.hour);

  const _TH_A = toXZ(106.8229, -6.1785), _TH_B = toXZ(106.7994, -6.2294);
  const _isThamrinSudirman = (x, z, name) => {
    if (/thamrin|sudirman/i.test(name || '')) return true;
    if (z < _TH_A[1] - 60 || z > _TH_B[1] + 90) return false;
    const dx = _TH_B[0] - _TH_A[0], dz = _TH_B[1] - _TH_A[1], l2 = dx * dx + dz * dz || 1;
    const u = Math.max(0, Math.min(1, ((x - _TH_A[0]) * dx + (z - _TH_A[1]) * dz) / l2));
    return Math.hypot(x - (_TH_A[0] + dx * u), z - (_TH_A[1] + dz * u)) < 95;
  };

  const ARTERY_SET = new Set(['motorway', 'trunk', 'primary', 'secondary']);

  /* Magnet kepadatan kendaraan nyata se-Jakarta (Pusat + Barat + Selatan) */
  const TRAFFIC_HOTSPOTS = [
    { p: toXZ(106.82300, -6.19498), r: 480, m: 7.4, zone: 'hi' },    // Bundaran HI & Jl. M.H. Thamrin
    { p: toXZ(106.82714, -6.17539), r: 560, m: 5.6, zone: 'monas' }, // Lingkar Monas / Medan Merdeka / Stasiun Gambir / Patung Kuda
    { p: toXZ(106.81350, -6.18620), r: 520, m: 7.2, zone: 'ta' },    // Pasar & Stasiun Tanah Abang
    { p: toXZ(106.82290, -6.20070), r: 420, m: 6.2, zone: 'hi' },    // Sudirman / Dukuh Atas / Karet
    { p: toXZ(106.82020, -6.16820), r: 420, m: 6.4, zone: 'tomang_pm' }, // Simpang Harmoni / Gajah Mada / Hayam Wuruk / Suryopranoto
    { p: [-1150, -1555],            r: 440, m: 7.4, zone: 'tomang_pm' }, // Jl. Suryopranoto · Petojo -> Harmoni (Macet Pulang Kerja!)
    { p: [-1660, -1430],            r: 460, m: 7.9, zone: 'tomang_pm' }, // Jl. Balikpapan Raya · Jembatan Cideng · Petojo (Macet Sore-Malam!)
    { p: [-2090, -1345],            r: 440, m: 7.8, zone: 'tomang_pm' }, // Jl. Kyai Caringin · RS Tarakan · Cideng Barat
    { p: [-2640, -990],             r: 470, m: 7.6, zone: 'tomang_pm' }, // Jl. Tomang Raya · Biak · Roxy
    { p: [-3180, -660],             r: 450, m: 7.4, zone: 'tomang_pm' }, // Jl. Tomang Raya Barat · Keluar Tol Tomang
    { p: toXZ(106.80250, -6.16950), r: 460, m: 5.8, zone: 'ta' },    // Cideng / Roxy / Kyai Tapa
    { p: toXZ(106.84150, -6.17650), r: 440, m: 4.8, zone: 'monas' }, // Senen / Kwitang / Gunung Sahari
    { p: toXZ(106.79480, -6.17820), r: 500, m: 7.0, zone: 'tomang_pm' }, // Simpang Susun Tomang / Tol Merak / S. Parman
    { p: [-4020, -140],             r: 600, m: 6.8, zone: 'tol' },   // Tol Jakarta-Merak · GT Tomang · Mall Taman Anggrek · GT Tanjung Duren
    { p: [-4355, -1815],            r: 420, m: 6.0, zone: 'tol' },   // Simpang Grogol · Trisakti · UNTAR · Tol Pluit/Dalam Kota
    { p: toXZ(106.79800, -6.19750), r: 480, m: 6.4, zone: 'tol' },   // Slipi · Kemanggisan · Tol Dalam Kota
    { p: toXZ(106.80000, -6.21020), r: 460, m: 6.0, zone: 'tol' },   // DPR/MPR RI · Tol Dalam Kota · Stasiun Palmerah
    { p: toXZ(106.81250, -6.20850), r: 420, m: 5.4, zone: 'hi' },    // Bendungan Hilir (Benhil) · Pejompongan
    { p: toXZ(106.81300, -6.22060), r: 560, m: 7.8, zone: 'tol' },   // Simpang Susun Semanggi · Gatot Subroto · Sudirman
    { p: toXZ(106.82150, -6.22480), r: 480, m: 6.8, zone: 'tol' },   // Gatot Subroto · Kuningan · Komdak
    { p: toXZ(106.80820, -6.22620), r: 520, m: 7.2, zone: 'hi' },    // SCBD · Pacific Place · District 8 · BEI
    { p: toXZ(106.79980, -6.22780), r: 540, m: 6.6, zone: 'hi' },    // GBK · Plaza Senayan · Senayan City · Bundaran Senayan
    { p: toXZ(106.80950, -6.23550), r: 480, m: 5.5, zone: 'hi' },    // Senopati · Gunawarman · Kebayoran Baru
    { p: toXZ(106.79850, -6.24220), r: 580, m: 7.2, zone: 'ta' },    // CSW · ASEAN · M Bloc · Taman Literasi · Blok M · Melawai
  ];

  /* Titik leher-botol (chokepoint) macet nyata Jakarta saat Jam Sibuk:
     Membatasi debit keluar di mulut simpang/weaving sehingga antrean macet panjang terbentuk FISIK oleh IDM ke belakang!
     pmBoost > 1 memperkuat penyempitan khusus saat Pulang Kerja 17:00-19:30 (koridor Tomang -> Kyai Caringin -> Balikpapan Raya -> Suryopranoto -> Harmoni!). */
  const CHOKEPOINTS = [
    { p: toXZ(106.8012, -6.2028), r: 190, k: 1.00, pmBoost: 1.15 }, // Tol Dalam Kota Slipi - Pejompongan exit weaving
    { p: toXZ(106.8142, -6.2212), r: 215, k: 1.00, pmBoost: 1.18 }, // Simpang Susun Semanggi & Tol Dalam Kota - Gatot Subroto
    { p: toXZ(106.7932, -6.1786), r: 215, k: 0.96, pmBoost: 1.32 }, // Simpang Susun Tomang & GT Tomang
    { p: [-3180, -660],           r: 235, k: 0.90, pmBoost: 1.38 }, // Jl. Tomang Raya Barat (Keluar Tol Tomang -> Roxy)
    { p: [-2640, -990],           r: 245, k: 0.92, pmBoost: 1.42 }, // Jl. Tomang Raya · Biak · Roxy
    { p: [-2090, -1345],          r: 245, k: 0.95, pmBoost: 1.46 }, // Jl. Kyai Caringin · RS Tarakan
    { p: [-1860, -1405],          r: 235, k: 0.96, pmBoost: 1.48 }, // Jl. Kyai Caringin / Jembatan Cideng Barat
    { p: [-1660, -1430],          r: 245, k: 0.97, pmBoost: 1.48 }, // Jl. Balikpapan Raya · Cideng · Petojo
    { p: [-1420, -1465],          r: 230, k: 0.95, pmBoost: 1.44 }, // Jl. Balikpapan Raya Timur -> Suryopranoto
    { p: [-1150, -1555],          r: 235, k: 0.93, pmBoost: 1.42 }, // Jl. Suryopranoto · Petojo -> Harmoni
    { p: [-4355, -1815],          r: 185, k: 0.90, pmBoost: 1.12 }, // Simpang Grogol - S. Parman
    { p: toXZ(106.8230, -6.1950), r: 180, k: 0.94, pmBoost: 1.18 }, // Bundaran HI weaving
    { p: toXZ(106.8016, -6.2275), r: 190, k: 0.92, pmBoost: 1.15 }, // Bundaran Senayan - Sudirman
    { p: toXZ(106.7986, -6.2422), r: 190, k: 0.92, pmBoost: 1.15 }, // CSW - ASEAN - Blok M
    { p: toXZ(106.8135, -6.1862), r: 200, k: 0.95, pmBoost: 1.15 }, // Pasar Tanah Abang - Jatibaru
    { p: toXZ(106.8202, -6.1682), r: 195, k: 0.92, pmBoost: 1.30 }, // Simpang Harmoni
    { p: toXZ(106.8086, -6.2248), r: 170, k: 0.88, pmBoost: 1.22 }, // SCBD - Sudirman exit
    { p: toXZ(106.8229, -6.2007), r: 165, k: 0.88, pmBoost: 1.20 }, // Dukuh Atas - Karet
  ];

  /* ================================================================
     TOPOLOGY-AWARE POLYLINE SPLITTING & ELEVATION-GUARDED ROAD GRAPH
     ================================================================ */
  const NODES = new Map(), EDGES = [], CFD_EDGES = [];
  const nkey = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
  const vkey3 = (p, y) => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2) + ',' + Math.round(y / 3.2);
  const rdElev = (rd, s) => rd.yfn ? rd.yfn(s) : rd.y0;
  /* Zona steril Kompleks Parlemen DPR/MPR/DPD RI: NOL kendaraan umum/ojol/angkot/bajaj masuk menembus gerbang & halaman DPR!
     Poligon berada ketat di DALAM pagar keliling (Jl. Gatot Subroto, Tol Dalam Kota, Tentara Pelajar & Lapangan Tembak 100% tetap lancar!) */
  const _DPR_BAN_POLY = [
    [-2836, 2546], [-2704, 2692], [-2586, 2834], [-2692, 2948], [-2756, 3042], [-2818, 3114],
    [-2965, 3136], [-3120, 3134], [-3258, 3116], [-3348, 3088], [-3384, 3004], [-3390, 2910],
    [-3372, 2835], [-3328, 2750], [-3232, 2724], [-3112, 2692], [-2975, 2622],
  ];
  const _inDprNoTraffic = (x, z) => {
    if (x < -3395 || x > -2580 || z < 2540 || z > 3142) return false;
    let ins = false;
    for (let i = 0, j = _DPR_BAN_POLY.length - 1; i < _DPR_BAN_POLY.length; j = i++) {
      const xi = _DPR_BAN_POLY[i][0], zi = _DPR_BAN_POLY[i][1];
      const xj = _DPR_BAN_POLY[j][0], zj = _DPR_BAN_POLY[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi || 1e-9) + xi)) ins = !ins;
    }
    return ins;
  };
  const ELIGIBLE_ROADS = [];
  for (const rd of ROADS) {
    const r = rd.r;
    if (!DRIVE.has(r.c)) continue;
    if (rd.pl.L < 2.2) continue;
    if (r.c === 'service' && (r.w < 2.8 || rd.pl.L < 10 || rd.y0 < 0.16)) continue;
    /* Tolak seluruh jalan internal Kompleks Parlemen DPR/MPR RI (biarkan jalan protokol luar tetap hidup 100%!) */
    if (!/Gatot Subroto|Tol Dalam Kota|Tentara Pelajar|Lapangan Tembak|Gerbang Pemuda/i.test(r.n || '')) {
      const pMid = rd.pl.at(rd.pl.L * 0.5);
      const p0 = rd.pl.p[0], p1 = rd.pl.p[rd.pl.p.length - 1];
      if (/Kompleks Parlemen|Dpr|Mpr/i.test(r.n || '') || _inDprNoTraffic(pMid[0], pMid[1]) || (_inDprNoTraffic(p0[0], p0[1]) && _inDprNoTraffic(p1[0], p1[1]))) continue;
    }
    ELIGIBLE_ROADS.push(rd);
  }
  const vTouchCount = new Map();
  for (const rd of ELIGIBLE_ROADS) {
    const seen = new Set();
    const pts = rd.pl.p, cs = rd.pl.c;
    for (let i = 0; i < pts.length; i++) {
      const k = vkey3(pts[i], rdElev(rd, cs[i]));
      if (!seen.has(k)) {
        seen.add(k);
        vTouchCount.set(k, (vTouchCount.get(k) || 0) + 1);
      }
    }
  }

  const NO_TOLL_TYPES = new Set(['moto', 'bajaj', 'mikro']);
  function canUseEdge(type, e) {
    if (!e) return false;
    if (e.bus) return type === 'bus';
    /* INVARIAN MUTLAK JAKARTA: TOL KHUSUS RODA 4+ (MOBIL, TAKSI, BOXVAN, TRUK, KONTAINER, BUS). NOL MOTOR/BAJAJ/MIKRO DI TOL! */
    if (e.isToll) return !NO_TOLL_TYPES.has(type);
    if (type === 'bus') return e.isArtery || (/link/.test(e.r.c || '') && e.r.w >= 6.0);
    if (type === 'coach') return !e.isAlley && !e.isNarrow && (e.isArtery || (/link/.test(e.r.c || '') && e.r.w >= 6.0));
    /* Truk kontainer 40ft khusus koridor tol & arteri logistik lebar (tidak masuk gang/jalan lokal sempit!) */
    if (type === 'container') {
      if (e.isAlley || e.isNarrow || e.cfdClosed) return false;
      const c = e.r.c || '';
      return c === 'trunk' || c === 'trunk_link' || ((c === 'primary' || c === 'primary_link') && e.r.w >= 7.2);
    }
    if (type === 'truck') return !e.isAlley && !e.isNarrow && (e.isArtery || /link/.test(e.r.c || '') || (e.r.c === 'tertiary' && e.r.w >= 6.2));
    if (type === 'boxvan') return !e.isNarrow;
    if (type === 'car' || type === 'taxi') return !e.isTinyAlley;
    if (type === 'mikro') return e.r.w >= 3.8;
    return true;
  }

  /* [INVARIAN KESELAMATAN REL MUTLAK]: Spatial hash seluruh segmen rel rendah (y < 4.5 m, termasuk transisi MRT Sisingamangaraja!)
     sehingga TIDAK ADA SATUPUN lajur busway maupun kendaraan umum yang bisa berjalan sejajar masuk ke badan rel atau menembus portal MRT!
     Perlintasan sebidang tegak lurus (|dot| <= 0.72) tetap 100% diizinkan melintas normal! */
  const LOW_RAIL_GRID = new Map(), LRG_C = 32;
  if (Array.isArray(RAILPL)) {
    for (const rl of RAILPL) {
      const ptsR = rl.pl?.p; if (!ptsR || ptsR.length < 2) continue;
      for (let i = 0; i < ptsR.length - 1; i++) {
        const a = ptsR[i], b = ptsR[i + 1];
        const sA = rl.pl.c[i], sB = rl.pl.c[i + 1];
        const yA = rl.yfn ? rl.yfn(sA) : (rl.y || 0);
        const yB = rl.yfn ? rl.yfn(sB) : (rl.y || 0);
        if (Math.min(yA, yB) >= 4.5) continue;
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz); if (len < 0.2) continue;
        const seg = { ax: a[0], az: a[1], bx: b[0], bz: b[1], tx: dx / len, tz: dz / len, isMrt: !!rl.isMrt };
        const pad = 6.5;
        for (let gx = Math.floor((Math.min(a[0], b[0]) - pad) / LRG_C); gx <= Math.floor((Math.max(a[0], b[0]) + pad) / LRG_C); gx++) {
          for (let gz = Math.floor((Math.min(a[1], b[1]) - pad) / LRG_C); gz <= Math.floor((Math.max(a[1], b[1]) + pad) / LRG_C); gz++) {
            const k = gx + ',' + gz;
            if (!LOW_RAIL_GRID.has(k)) LOW_RAIL_GRID.set(k, []);
            LOW_RAIL_GRID.get(k).push(seg);
          }
        }
      }
    }
  }
  const _clearLaneFromParallelRail = (lanePl, yMax) => {
    if (yMax >= 4.2 || !LOW_RAIL_GRID.size) return lanePl;
    let moved = false;
    const out = lanePl.p.map((pt, idx) => {
      let [x, z] = pt;
      const pPrev = lanePl.p[Math.max(0, idx - 1)], pNext = lanePl.p[Math.min(lanePl.p.length - 1, idx + 1)];
      const rdx = pNext[0] - pPrev[0], rdz = pNext[1] - pPrev[1], rlen = Math.hypot(rdx, rdz) || 1;
      const rtx = rdx / rlen, rtz = rdz / rlen;
      /* 1) Penjagaan keras kotak Portal & U-Trough MRT Sisingamangaraja (x in [-3222.4 .. -3210.6], z in [5502 .. 5630]) */
      if (z >= 5502 && z <= 5630 && x > -3222.4 && x < -3210.6) {
        x = x < -3216.5 ? -3223.8 : -3209.2;
        moved = true;
      }
      /* 2) Penjagaan paralel global terhadap seluruh segmen rel rendah (jarak aman >= 3.65 m dari sumbu rel) */
      const arr = LOW_RAIL_GRID.get(Math.floor(x / LRG_C) + ',' + Math.floor(z / LRG_C));
      if (arr) {
        for (let si = 0; si < arr.length; si++) {
          const s = arr[si];
          const dot = Math.abs(rtx * s.tx + rtz * s.tz);
          if (dot < 0.72) continue; /* perlintasan sebidang melintang: loloskan */
          const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
          const u = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
          const cx = s.ax + ex * u, cz = s.az + ez * u;
          const vx = x - cx, vz = z - cz, d = Math.hypot(vx, vz);
          const minClr = s.isMrt ? 4.4 : 3.55;
          if (d < minClr) {
            const push = minClr - d + 0.25;
            if (d > 0.05) { x += (vx / d) * push; z += (vz / d) * push; }
            else { x += s.tz * push; z -= s.tx * push; }
            moved = true;
          }
        }
      }
      return [x, z];
    });
    return moved ? new PL(out) : lanePl;
  };

  for (const rd of ELIGIBLE_ROADS) {
    const r = rd.r, pts = rd.pl.p, cs = rd.pl.c, totL = rd.pl.L;
    const splitIdx = [0];
    let lastS = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const k = vkey3(pts[i], rdElev(rd, cs[i]));
      if ((vTouchCount.get(k) || 0) >= 2 && (cs[i] - lastS) >= 1.8 && (totL - cs[i]) >= 1.8) {
        splitIdx.push(i);
        lastS = cs[i];
      }
    }
    splitIdx.push(pts.length - 1);

    const isArtery = ARTERY_SET.has(r.c);
    const isToll = /^motorway/.test(r.c || '') || /\btol\b|simpang susun/i.test(r.n || '');
    const isAlley = r.c === 'living_street' || r.c === 'service' || (r.c === 'residential' && r.w < 5.2);
    const isNarrow = r.w < 4.4 || r.c === 'living_street' || r.c === 'service';
    const isTinyAlley = r.w < 3.4;

    /* [TRUE MULTI-LANE AWARENESS]: Hitung jumlah lajur per arah dari tag OSM `r.ln` DAN lebar fisik `r.w`!
       Menjamin jalan 1-arah lebar (Tol, S. Parman, Sudirman, Gatot Subroto) punya 2-4 lajur aktif,
       dan jalan 2-arah lebar selalu mengisi KEDUA sisi badan jalan dengan 1-3 lajur per arah (LHT)! */
    let lanesPerDir, lw;
    if (r.c === 'busway') {
      lanesPerDir = Math.min(2, Math.max(1, r.ln || 1));
      lw = r.w / lanesPerDir;
    } else if (isAlley || isTinyAlley) {
      lanesPerDir = 1;
      lw = Math.max(2.1, r.o ? r.w : r.w * 0.5);
    } else if (r.o) {
      const wLn = r.w >= 11.8 ? 4 : r.w >= 8.5 ? 3 : r.w >= 5.5 ? 2 : 1;
      lanesPerDir = Math.min(4, Math.max(1, r.ln || 1, wLn));
      lw = r.w / lanesPerDir;
    } else {
      const halfW = r.w * 0.5;
      const wLn = halfW >= 8.4 ? 3 : halfW >= 5.2 ? 2 : 1;
      lanesPerDir = Math.min(3, Math.max(1, Math.floor((r.ln || 2) / 2), wLn));
      lw = halfW / lanesPerDir;
    }

    for (let si = 0; si < splitIdx.length - 1; si++) {
      const i0 = splitIdx[si], i1 = splitIdx[si + 1];
      const subPts = pts.slice(i0, i1 + 1);
      const subPl = (si === 0 && splitIdx.length === 2) ? rd.pl : new PL(subPts);
      if (subPl.L < 1.5) continue;
      const sStart = cs[i0], sEnd = cs[i1];
      const dirs = r.o ? [subPl] : [subPl, subPl.reversed()];
      dirs.forEach((pl, di) => {
        const lanes = [];
        const laneOffs = [];
        const rev = di === 1;
        const yA = rdElev(rd, rev ? sEnd : sStart);
        const yB = rdElev(rd, rev ? sStart : sEnd);
        const yMaxEdge = Math.max(yA, yB);
        /* LHT Indonesia (LAJUR KIRI): lanes[0] lajur kiri (lambat/tepi), lanes[last] lajur kanan (cepat/mendahului) */
        for (let k = 0; k < lanesPerDir; k++) {
          const off = r.w * 0.5 - (k + 0.5) * lw;
          laneOffs.push(off);
          lanes.push(_clearLaneFromParallelRail(pl.offset(off), yMaxEdge));
        }
        const midP = pl.at(pl.L * 0.5);
        const endP = pl.at(pl.L);
        const cfdClosed = r.c !== 'busway' && !isToll && !rd.yfn && _isThamrinSudirman(midP[0], midP[1], r.n);
        let hotM = isToll ? 6.5 : 1.0, zone = isToll ? 'tol' : 'city';
        for (const hs of TRAFFIC_HOTSPOTS) {
          if (Math.hypot(midP[0] - hs.p[0], midP[1] - hs.p[1]) < hs.r) {
            if (hs.m >= hotM) { hotM = hs.m; if (!isToll) zone = hs.zone; }
          }
        }
        let choke = 0, chokePM = 1.0;
        const isPmCorridor = /tomang raya|kyai caringin|balikpapan|suryopranoto|cideng timur|cideng barat|biak/i.test(r.n || '') || zone === 'tomang_pm';
        if (isArtery || isToll || isPmCorridor || /link/.test(r.c || '') || r.c === 'tertiary') {
          for (const cp of CHOKEPOINTS) {
            const dc = Math.hypot(endP[0] - cp.p[0], endP[1] - cp.p[1]);
            if (dc < cp.r) {
              const ck = cp.k * (1 - dc / cp.r * 0.45);
              if (ck > choke) { choke = ck; chokePM = Math.max(chokePM, cp.pmBoost || 1.0); }
            }
          }
          if (isPmCorridor && choke < 0.78) { choke = Math.max(choke, 0.82); chokePM = Math.max(chokePM, 1.38); }
        }
        const reg = midP[1] > 2600 ? 'jaksel' : midP[0] < -1300 ? 'jakbar' : 'jakpus';
        const a = vkey3(pl.p[0], yA);
        const b = vkey3(pl.p[pl.p.length - 1], yB);
        const e = {
          i: EDGES.length, r, rd, pl, lanes, laneOffs, lw, rev, sStart, sEnd, yA, yB, a, b,
          midX: midP[0], midZ: midP[1], reg, choke, chokePM, isPmCorridor,
          veh: lanes.map(() => []),
          bus: r.c === 'busway', isArtery, isToll, isAlley, isNarrow, isTinyAlley,
          cfdClosed, hotM, zone,
          w: (CLSW[r.c] || 0.30) * pl.L * (1 + (hotM - 1) * 0.45) * (1 + (lanesPerDir - 1) * 0.42),
          light: null, out: [], uTurn: null, xws: null, jpls: null, spbuDocks: null
        };
        if (cfdClosed && pl.L > 14) CFD_EDGES.push(e);
        e.yat = s => {
          const sc = Math.max(0, Math.min(pl.L, s));
          return rd.yfn ? rd.yfn(rev ? (sEnd - sc) : (sStart + sc)) + 0.02 : rd.y0 + 0.02;
        };
        EDGES.push(e);
        if (!NODES.has(a)) NODES.set(a, { out: [], inn: [], x: pl.p[0][0], z: pl.p[0][1], y: yA });
        if (!NODES.has(b)) NODES.set(b, { out: [], inn: [], x: pl.p[pl.p.length - 1][0], z: pl.p[pl.p.length - 1][1], y: yB });
        NODES.get(a).out.push(e);
        NODES.get(b).inn.push(e);
      });
    }
  }

  /* Hubungkan keluar di setiap simpul (hindari putar balik langsung ke segmen balik ruas yang sama) */
  for (const [, n] of NODES) {
    for (const e of n.inn) {
      e.out = n.out.filter(o => !(o.r === e.r && o.rev !== e.rev && o.sStart === e.sStart));
    }
  }

  /* Lampu lalu lintas terkelompok per persimpangan SIGP OSM */
  const SIGNALS = [], SIGP = [];
  { const d = DX.sig?.d || []; for (let i = 0; i < d.length; i += 2) SIGP.push([d[i] * Qd, d[i + 1] * Qd]); }
  {
    const angOf = e => { const [, , tx, tz] = e.pl.at(Math.max(0, e.pl.L - 1)); return Math.atan2(tz, tx); };
    const sigClustered = [];
    for (const [sx, sz] of SIGP) {
      if (sigClustered.some(c => Math.hypot(c[0] - sx, c[1] - sz) < 24)) continue;
      sigClustered.push([sx, sz]);
    }
    const nodeArr = [...NODES.values()];
    for (const [sx, sz] of sigClustered) {
      const innAll = [];
      const seenRoads = new Set();
      for (let i = 0; i < nodeArr.length; i++) {
        const n = nodeArr[i];
        if (n.y > 3.2) continue;
        if (Math.hypot(n.x - sx, n.z - sz) < 28) {
          for (const e of n.inn) {
            if (e.isToll || e.light) continue;
            innAll.push(e);
            seenRoads.add(e.r);
          }
          for (const e of n.out) seenRoads.add(e.r);
        }
      }
      if (innAll.length >= 1 && seenRoads.size >= 2) {
        const a0 = angOf(innAll[0]);
        const sig = { phase: hj(Math.round(sx), Math.round(sz)) * 44, cycle: 44, n: { inn: innAll } };
        for (const e of innAll) {
          const d = Math.abs(Math.sin(angOf(e) - a0));
          e.light = { sig, grp: d > 0.65 ? 1 : 0 };
        }
        SIGNALS.push({ sig, x: sx, z: sz });
      }
    }
  }

  /* [GRAPH STITCHING v4]: Sambung celah OSM di arteri/link/ramp (18 m) & lokal (12.5 m) dengan guard elevasi */
  {
    const startGrid = new Map(), sgK = (x, z) => Math.floor(x / 16) + ',' + Math.floor(z / 16);
    const nearSlab = p => (p[0] < SX0 + 28 || p[0] > SX1 - 28 || p[1] < SZ0 + 28 || p[1] > SZ1 - 28);
    for (const e of EDGES) {
      const p0 = e.pl.p[0], p1 = e.pl.p[e.pl.p.length - 1];
      e.isEntry = nearSlab(p0);
      e.atSlab = nearSlab(p1);
      const k = sgK(p0[0], p0[1]);
      if (!startGrid.has(k)) startGrid.set(k, []);
      startGrid.get(k).push(e);
    }
    for (const e of EDGES) {
      if (e.out.length > 0 || e.atSlab) continue;
      const pEnd = e.pl.p[e.pl.p.length - 1], [, , txA, tzA] = e.pl.at(e.pl.L);
      const isMajorLink = e.isArtery || /link/.test(e.r.c || '') || e.r.c === 'tertiary';
      const maxR = e.bus ? 28 : isMajorLink ? 18.0 : 12.5;
      const radC = maxR > 16 ? 2 : 1;
      const minDot = e.bus ? 0.12 : -0.35;
      const gx = Math.floor(pEnd[0] / 16), gz = Math.floor(pEnd[1] / 16);
      for (let dx = -radC; dx <= radC; dx++) for (let dz = -radC; dz <= radC; dz++) {
        for (const cand of startGrid.get((gx + dx) + ',' + (gz + dz)) || []) {
          if (cand.r === e.r && cand.rev !== e.rev) continue;
          if (cand === e) continue;
          if (Math.abs(cand.yA - e.yB) > 2.6) continue;
          if (e.bus ? (!cand.bus && !cand.isArtery) : cand.bus) continue;
          const pS = cand.pl.p[0], d = Math.hypot(pS[0] - pEnd[0], pS[1] - pEnd[1]);
          if (d <= maxR) {
            const [, , txB, tzB] = cand.pl.at(0);
            if (txA * txB + tzA * tzB > minDot) e.out.push(cand);
          }
        }
      }
      if (!e.out.length && !e.atSlab) {
        let uBest = null, uDist = 28;
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          for (const cand of startGrid.get((gx + dx) + ',' + (gz + dz)) || []) {
            if (cand === e) continue;
            if (Math.abs(cand.yA - e.yB) > 2.6) continue;
            if (e.bus ? (!cand.bus && !cand.isArtery) : cand.bus) continue;
            if (!e.isToll && cand.isToll) continue;
            const pS = cand.pl.p[0], d = Math.hypot(pS[0] - pEnd[0], pS[1] - pEnd[1]);
            const sameRev = (cand.r === e.r && cand.rev !== e.rev);
            const score = sameRev ? d * 0.25 : d;
            if (d < 28 && score < uDist) { uDist = score; uBest = cand; }
          }
        }
        if (uBest) e.uTurn = uBest;
      }
    }
    /* Reverse reachability 4W, Non-Toll, dan Container */
    for (const e of EDGES) {
      e.canLoop = e.atSlab || e.out.length > 0;
      e.canLoopNoToll = !e.isToll && !e.bus && (e.atSlab || e.out.some(o => !o.isToll && !o.bus));
      e.canLoopCont = canUseEdge('container', e) && (e.atSlab || e.out.some(o => canUseEdge('container', o)));
    }
    let changed = true, iter = 0;
    while (changed && iter++ < 32) {
      changed = false;
      for (const e of EDGES) {
        if (e.canLoop && !e.atSlab && !e.out.some(o => o.canLoop)) { e.canLoop = false; changed = true; }
        if (e.canLoopNoToll && !e.atSlab && !e.out.some(o => o.canLoopNoToll)) { e.canLoopNoToll = false; changed = true; }
        if (e.canLoopCont && !e.atSlab && !e.out.some(o => o.canLoopCont)) { e.canLoopCont = false; changed = true; }
      }
    }
  }

  /* ================================================================
     IKAT ZEBRA CROSS (WORLD_ANCHORS.crosswalks) KE RUAS JALAN & LAMPU MERAH
     ================================================================ */
  if (ctx.WORLD_ANCHORS && ctx.WORLD_ANCHORS.crosswalks.length) {
    const eGrid = new Map(), eCell = 36;
    const addEGrid = e => {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of e.pl.p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; }
      const pad = e.r.w * 0.6 + 6;
      for (let cx = Math.floor((x0 - pad) / eCell); cx <= Math.floor((x1 + pad) / eCell); cx++) {
        for (let cz = Math.floor((z0 - pad) / eCell); cz <= Math.floor((z1 + pad) / eCell); cz++) {
          const k = cx + ',' + cz; if (!eGrid.has(k)) eGrid.set(k, []); eGrid.get(k).push(e);
        }
      }
    };
    for (const e of EDGES) {
      if (!e.isToll && !e.rd.yfn && !e.r.y && !e.r.underpass && e.yA < 2.2) addEGrid(e);
    }
    const projOnPL = (pl, x, z) => {
      let bestD = 1e9, bestS = 0;
      const pts = pl.p;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const d = Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z);
        if (d < bestD) { bestD = d; bestS = pl.c[i] + u * Math.sqrt(l2); }
      }
      return [bestD, bestS];
    };
    for (const xw of ctx.WORLD_ANCHORS.crosswalks) {
      const mx = xw.mid[0], mz = xw.mid[1];
      const cands = eGrid.get(Math.floor(mx / eCell) + ',' + Math.floor(mz / eCell)) || [];
      let bestSig = null, bestGrp = 0, bestSigD = 1e9;
      for (let i = 0; i < cands.length; i++) {
        const e = cands[i];
        const [d, s] = projOnPL(e.pl, mx, mz);
        if (d <= Math.max(4.5, e.r.w * 0.55 + 1.8)) {
          if (!e.xws) e.xws = [];
          e.xws.push({ xw, s });
          if (e.light && (e.pl.L - s) < 28 && d < bestSigD) {
            bestSigD = d; bestSig = e.light.sig; bestGrp = e.light.grp;
          }
        }
      }
      if (!bestSig) {
        let bd = 34;
        for (const s of SIGNALS) {
          const ds = Math.hypot(s.x - mx, s.z - mz);
          if (ds < bd) { bd = ds; bestSig = s.sig; bestGrp = 0; }
        }
      }
      xw.sig = bestSig;
      xw.vehGrp = bestGrp;
    }
  }

  /* ================================================================
     IKAT PERLINTASAN SEBIDANG KAI (WORLD_ANCHORS.railCrossings / JPL)
     KE RUAS JALAN PERMUKAAN AGAR KENDARAAN BERHENTI RAPI DI BELAKANG PALANG!
     ================================================================ */
  if (ctx.WORLD_ANCHORS && ctx.WORLD_ANCHORS.railCrossings?.length) {
    const projOnPL2 = (pl, x, z) => {
      let bestD = 1e9, bestS = 0;
      const pts = pl.p;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const d = Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z);
        if (d < bestD) { bestD = d; bestS = pl.c[i] + u * Math.sqrt(l2); }
      }
      return [bestD, bestS];
    };
    for (let ei = 0; ei < EDGES.length; ei++) {
      const e = EDGES[ei];
      if (e.isToll || e.rd.yfn || e.r.y || e.r.underpass || e.yA >= 2.2) continue;
      for (let ji = 0; ji < ctx.WORLD_ANCHORS.railCrossings.length; ji++) {
        const jpl = ctx.WORLD_ANCHORS.railCrossings[ji];
        const [d, s] = projOnPL2(e.pl, jpl.x, jpl.z);
        if (d <= Math.max(6.5, e.r.w * 0.65 + 2.5)) {
          if (!e.jpls) e.jpls = [];
          e.jpls.push({ jpl, s });
        }
      }
    }
  }

  /* ================================================================
     IKAT GERBANG TOL JASA MARGA (WORLD_ANCHORS.tollGates) KE RUAS TOL
     ================================================================ */
  const TOLL_GATE_EDGE_SET = new Set();
  if (ctx.WORLD_ANCHORS && ctx.WORLD_ANCHORS.tollGates && ctx.WORLD_ANCHORS.tollGates.length) {
    for (const tg of ctx.WORLD_ANCHORS.tollGates) {
      let matched = false;
      for (let i = 0; i < EDGES.length; i++) {
        const e = EDGES[i];
        if (e.r.id === tg.rdId && tg.s >= e.sStart - 1.5 && tg.s <= e.sEnd + 1.5) {
          const sLoc = Math.max(2, Math.min(e.pl.L - 2, e.rev ? (e.sEnd - tg.s) : (tg.s - e.sStart)));
          if (!e.tollGates) e.tollGates = [];
          e.tollGates.push(sLoc);
          TOLL_GATE_EDGE_SET.add(e.r.id);
          matched = true;
        }
      }
      if (!matched) {
        let bestE = null, bestD = 9.0, bestS = 0;
        for (let i = 0; i < EDGES.length; i++) {
          const e = EDGES[i];
          if (!e.isToll) continue;
          const pts = e.pl.p;
          for (let k = 0; k < pts.length - 1; k++) {
            const a = pts[k], b = pts[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
            const u = Math.max(0, Math.min(1, ((tg.x - a[0]) * dx + (tg.z - a[1]) * dz) / l2));
            const d = Math.hypot(a[0] + dx * u - tg.x, a[1] + dz * u - tg.z);
            if (d < bestD) { bestD = d; bestE = e; bestS = e.pl.c[k] + u * Math.sqrt(l2); }
          }
        }
        if (bestE) {
          if (!bestE.tollGates) bestE.tollGates = [];
          bestE.tollGates.push(Math.max(2, Math.min(bestE.pl.L - 2, bestS)));
          TOLL_GATE_EDGE_SET.add(bestE.r.id);
        }
      }
    }
  }

  /* ================================================================
     IKAT 29 SPBU JAKARTA (ctx.SPBU_DOCKS) KE LAJUR KIRI (LHT) JALAN RAYA
     AGAR KENDARAAN NPC ASLI BISA BELOK MASUK, ANTRE ISI BBM & KELUAR KE JALAN!
     ================================================================ */
  const SPBU_DOCKED = [];
  const _spbuStats = { dockedStations: 0, totalEntries: 0, totalExits: 0 };
  if (ctx.SPBU_DOCKS && ctx.SPBU_DOCKS.length) {
    const projSpbuPL = (pl, x, z) => {
      let bestD = 1e9, bestS = 0;
      const pts = pl.p;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
        const d = Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z);
        if (d < bestD) { bestD = d; bestS = pl.c[i] + u * Math.sqrt(l2); }
      }
      const at = pl.at(bestS);
      return [bestD, bestS, at[0], at[1], at[2], at[3]];
    };

    const surfEdges = EDGES.filter(e =>
      !e.isToll && !e.bus && !e.rd.yfn && !e.r.y && !e.r.underpass && e.yA < 2.2 && !e.isTinyAlley && e.pl.L >= 8
    );

    for (let si = 0; si < ctx.SPBU_DOCKS.length; si++) {
      const st = ctx.SPBU_DOCKS[si];
      const ux = st.f.u[0], uz = st.f.u[1];
      let bestE = null, bestScore = 1e9, bestInfo = null;

      for (let ei = 0; ei < surfEdges.length; ei++) {
        const e = surfEdges[ei];
        if (Math.hypot(e.midX - st.cx, e.midZ - st.cz) > e.pl.L * 0.5 + 110) continue;
        const pMid = projSpbuPL(e.lanes[0], st.cx, st.cz);
        const dMid = pMid[0];
        if (dMid > 88) continue;
        const rtx = pMid[4], rtz = pMid[5];
        const align = Math.abs(rtx * ux + rtz * uz);
        if (align < 0.10 && dMid > 42) continue;
        /* Indonesia LHT: vector LEFT of travel direction (rtx, rtz) is (+rtz, -rtx) */
        const leftDot = (st.cx - pMid[2]) * rtz + (st.cz - pMid[3]) * (-rtx);
        const score = dMid - (leftDot > 0 ? 22 : 0) - (e.isArtery ? 7 : 0) - (e.isAlley ? -18 : 0) - align * 8;
        if (score < bestScore) {
          bestScore = score;
          bestE = e;
          bestInfo = pMid;
        }
      }
      if (!bestE) continue;

      const dirSign = (bestInfo[4] * ux + bestInfo[5] * uz) >= 0 ? 1 : -1;
      const inAnchor = st.f.P(-dirSign * (st.canL * 0.5 + 8.5), st.roadV);
      const outAnchor = st.f.P(+dirSign * (st.canL * 0.5 + 8.5), st.roadV);

      let entryE = bestE, exitE = bestE;
      let pIn = projSpbuPL(entryE.lanes[0], inAnchor[0], inAnchor[1]);
      let pOut = projSpbuPL(exitE.lanes[0], outAnchor[0], outAnchor[1]);
      let entryS = pIn[1], exitS = pOut[1];

      /* Handle split road segments across the SPBU driveway cleanly */
      if (exitS <= entryS + 4.0 || exitS >= entryE.pl.L - 1.5) {
        let candOut = null, candOutD = 62, candOutS = 0;
        const searchList = [...bestE.out];
        for (const o of bestE.out) if (o.out) for (const o2 of o.out) searchList.push(o2);
        for (let ci = 0; ci < searchList.length; ci++) {
          const oe = searchList[ci];
          if (!oe || oe.isToll || oe.bus || oe.yA >= 2.2 || oe.pl.L < 6) continue;
          const po = projSpbuPL(oe.lanes[0], outAnchor[0], outAnchor[1]);
          if (po[0] < candOutD && (po[4] * ux * dirSign + po[5] * uz * dirSign) > 0.20) {
            candOutD = po[0]; candOut = oe; candOutS = po[1];
          }
        }
        if (candOut) {
          exitE = candOut;
          exitS = Math.max(1.2, Math.min(exitE.pl.L - 1.5, candOutS));
        }
      }

      if (entryE === exitE) {
        entryS = Math.max(1.5, Math.min(entryE.pl.L - 5.5, entryS));
        exitS = Math.max(entryS + 4.5, Math.min(entryE.pl.L - 1.2, exitS));
        if (exitS <= entryS + 2.0) {
          entryS = Math.max(1.2, entryE.pl.L * 0.22);
          exitS = Math.min(entryE.pl.L - 1.2, Math.max(entryS + 3.5, entryE.pl.L * 0.78));
        }
      } else {
        entryS = Math.max(1.5, Math.min(entryE.pl.L - 1.8, entryS));
        exitS = Math.max(1.2, Math.min(exitE.pl.L - 1.8, exitS));
      }

      const inAt = entryE.lanes[0].at(entryS);
      const outAt = exitE.lanes[0].at(exitS);
      const dock = {
        st, entryE, exitE, entryS, exitS, dirSign,
        entryPt: [inAt[0], inAt[1]], entryDir: [inAt[2], inAt[3]],
        exitPt:  [outAt[0], outAt[1]], exitDir: [outAt[2], outAt[3]],
        yEntry: entryE.yat(entryS),
        yExit: exitE.yat(exitS),
        yApron: 0.255,
        bayU: [dirSign * ux, dirSign * uz],
      };

      /* Precompute per-lane exact metric Hermite entry + straight canopy bay + Hermite exit */
      const uIn = -dirSign * (st.canL * 0.44);
      const uOut = +dirSign * (st.canL * 0.44);
      for (let li = 0; li < st.lanes.length; li++) {
        const ln = st.lanes[li];
        const inBay = st.f.P(uIn, ln.laneV);
        const outBay = st.f.P(uOut, ln.laneV);
        const L1 = Math.max(9.5, Math.hypot(inBay[0] - dock.entryPt[0], inBay[1] - dock.entryPt[1]) * 1.14);
        const L2 = Math.max(10.0, Math.hypot(outBay[0] - inBay[0], outBay[1] - inBay[1]));
        const L3 = Math.max(9.5, Math.hypot(dock.exitPt[0] - outBay[0], dock.exitPt[1] - outBay[1]) * 1.14);
        ln._path = { inBay, outBay, L1, L2, L3, Ltot: L1 + L2 + L3, sPump: L1 + L2 * 0.50 };
      }

      st.dock = dock;
      if (!entryE.spbuDocks) entryE.spbuDocks = [];
      entryE.spbuDocks.push(dock);
      SPBU_DOCKED.push(st);
    }
    _spbuStats.dockedStations = SPBU_DOCKED.length;
  }

  /* Analytic cubic Hermite evaluator for SPBU entry -> pump bay -> road exit (zero GC!) */
  function evalSpbuPathInto(dock, ln, s, out) {
    const p = ln._path;
    const sc = Math.max(0, Math.min(p.Ltot, s));
    let fy = dock.yApron;
    if (sc <= p.L1) {
      const u = sc / p.L1, u2 = u * u, u3 = u2 * u;
      const m = p.L1 * 0.68;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      const dh00 = 6 * u2 - 6 * u, dh10 = 3 * u2 - 4 * u + 1, dh01 = -6 * u2 + 6 * u, dh11 = 3 * u2 - 2 * u;
      const p0x = dock.entryPt[0], p0z = dock.entryPt[1], t0x = dock.entryDir[0] * m, t0z = dock.entryDir[1] * m;
      const p1x = p.inBay[0], p1z = p.inBay[1], t1x = dock.bayU[0] * m, t1z = dock.bayU[1] * m;
      out[0] = h00 * p0x + h10 * t0x + h01 * p1x + h11 * t1x;
      out[1] = h00 * p0z + h10 * t0z + h01 * p1z + h11 * t1z;
      const dx = dh00 * p0x + dh10 * t0x + dh01 * p1x + dh11 * t1x;
      const dz = dh00 * p0z + dh10 * t0z + dh01 * p1z + dh11 * t1z;
      const dl = Math.hypot(dx, dz) || 1;
      out[2] = dx / dl; out[3] = dz / dl;
      const rk = Math.min(1, u / 0.38);
      fy = dock.yEntry + (dock.yApron - dock.yEntry) * rk;
    } else if (sc <= p.L1 + p.L2) {
      const u = (sc - p.L1) / p.L2;
      out[0] = p.inBay[0] + (p.outBay[0] - p.inBay[0]) * u;
      out[1] = p.inBay[1] + (p.outBay[1] - p.inBay[1]) * u;
      out[2] = dock.bayU[0]; out[3] = dock.bayU[1];
      fy = dock.yApron;
    } else {
      const u = (sc - p.L1 - p.L2) / p.L3, u2 = u * u, u3 = u2 * u;
      const m = p.L3 * 0.68;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      const dh00 = 6 * u2 - 6 * u, dh10 = 3 * u2 - 4 * u + 1, dh01 = -6 * u2 + 6 * u, dh11 = 3 * u2 - 2 * u;
      const p0x = p.outBay[0], p0z = p.outBay[1], t0x = dock.bayU[0] * m, t0z = dock.bayU[1] * m;
      const p1x = dock.exitPt[0], p1z = dock.exitPt[1], t1x = dock.exitDir[0] * m, t1z = dock.exitDir[1] * m;
      out[0] = h00 * p0x + h10 * t0x + h01 * p1x + h11 * t1x;
      out[1] = h00 * p0z + h10 * t0z + h01 * p1z + h11 * t1z;
      const dx = dh00 * p0x + dh10 * t0x + dh01 * p1x + dh11 * t1x;
      const dz = dh00 * p0z + dh10 * t0z + dh01 * p1z + dh11 * t1z;
      const dl = Math.hypot(dx, dz) || 1;
      out[2] = dx / dl; out[3] = dz / dl;
      const rk = Math.max(0, (u - 0.62) / 0.38);
      fy = dock.yApron + (dock.yExit - dock.yApron) * rk;
    }
    return fy;
  }

  /* Lampu merah adaptif jam sibuk: siklus merah memanjang saat Rush Hour sehingga antrean panjang tumbuh organik! */
  const sigState = (sig, grp) => {
    const cyc = sig.cycle + CITY_SCHED.rush * 14;
    const half = cyc * 0.5;
    const amb = 3.6;
    const t = (ctx.state.simT + sig.phase) % cyc;
    return grp === 0
      ? (t < half - amb ? 'g' : t < half ? 'y' : 'r')
      : (t >= half && t < cyc - amb ? 'g' : t >= cyc - amb ? 'y' : 'r');
  };

  /* EXACT BUMPER GEOMETRY + REALISTIC JAKARTA FREE-FLOW SPEEDS (m/s):
     front = jarak pusat v.s ke bumper depan, rear = jarak pusat v.s ke bumper belakang (termasuk gandengan bus/kontainer 40ft!)
     -> Gap bumper-ke-bumper PASTI = (ld.s - VT[ld.type].rear) - (me.s + VT[me.type].front) -> NOL CLIPPING! */
  const VT = {
    car:       { front: 2.38, rear: 2.38, len: 4.76, v0: 15.6, a: 1.95, b: 3.0,  s0: 1.85, T: 1.02 },
    taxi:      { front: 2.30, rear: 2.30, len: 4.60, v0: 16.0, a: 2.05, b: 3.1,  s0: 1.80, T: 0.98 },
    boxvan:    { front: 2.55, rear: 2.55, len: 5.10, v0: 13.4, a: 1.45, b: 2.6,  s0: 2.25, T: 1.22 },
    truck:     { front: 4.10, rear: 4.20, len: 8.30, v0: 11.8, a: 1.05, b: 2.2,  s0: 2.80, T: 1.42 },
    container: { front: 3.05, rear: 14.60,len: 17.65,v0: 11.2, a: 0.85, b: 2.0,  s0: 3.40, T: 1.62 },
    moto:      { front: 1.05, rear: 1.05, len: 2.10, v0: 15.4, a: 2.85, b: 3.6,  s0: 1.05, T: 0.78 },
    bus:       { front: 4.95, rear: 14.65,len: 19.60,v0: 12.4, a: 1.05, b: 2.15, s0: 2.95, T: 1.48 },
    coach:     { front: 5.80, rear: 5.80, len: 11.60,v0: 13.4, a: 1.15, b: 2.35, s0: 2.75, T: 1.38 },
    bajaj:     { front: 1.45, rear: 1.45, len: 2.90, v0: 10.6, a: 1.60, b: 2.8,  s0: 1.35, T: 0.95 },
    mikro:     { front: 2.38, rear: 2.38, len: 4.76, v0: 13.2, a: 1.65, b: 2.7,  s0: 1.85, T: 1.12 },
  };

  /* Geometri 3D kendaraan + 40ft Container Semi-Trailer + Alphard MPV + Executive Sedan + Armada Lengkap Jakarta */
  const VGEO = buildVehicleGeometries({ colorize, fillAttr });

  renderer.localClippingEnabled = true;
  const SLAB_CLIP = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -SX0 - 0.05),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), SX1 - 0.05),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -SZ0 - 0.05),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), SZ1 - 0.05)
  ];
  const _trAt = new Float32Array(4), _trAt2 = new Float32Array(4);
  const _trWant = { car: 0, taxi: 0, boxvan: 0, truck: 0, container: 0, moto: 0, bus: 0, coach: 0, bajaj: 0, mikro: 0 };
  const _trHave = { car: 0, taxi: 0, boxvan: 0, truck: 0, container: 0, moto: 0, bus: 0, coach: 0, bajaj: 0, mikro: 0 };
  const VEH_TYPES = ['car', 'taxi', 'boxvan', 'truck', 'container', 'moto', 'bus', 'coach', 'bajaj', 'mikro'];
  const BOOT_TYPES = ['bus', 'coach', 'container', 'bajaj', 'mikro', 'taxi', 'boxvan', 'truck', 'car', 'moto'];
  const VMESH_KEYS = [
    'car', 'hatch', 'suv', 'pickup', 'mpvLux', 'sedan', 'evMicro', 'patwal',
    'taxi', 'boxvan', 'ambulance', 'vanCommuter',
    'truck', 'truckBak', 'truckMixer', 'truckTank', 'truckDump', 'truckSampah', 'truckFire',
    'semiCab', 'semiTrailer',
    'bus', 'busR', 'busJoint', 'busDouble', 'busCoach', 'busSingle',
    'moto', 'motoOjol', 'motoPillion', 'motoMaxi', 'motoSport', 'motoCargo',
    'bajaj', 'bajajOrg', 'mikro', 'angkot'
  ];
  const VEH_CAP = 20500;

  const _uploadRange = (attr, count) => {
    if (!attr || count <= 0) return;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, count * attr.itemSize);
    attr.needsUpdate = true;
  };
  const _rmSwap = (arr, item) => {
    const idx = arr.indexOf(item);
    if (idx < 0) return;
    const last = arr.length - 1;
    if (idx !== last) arr[idx] = arr[last];
    arr.pop();
  };
  const _insertSorted = (arr, item) => {
    arr.push(item);
    let k = arr.length - 1;
    const s = item.s;
    while (k > 0 && arr[k - 1].s > s) { arr[k] = arr[k - 1]; k--; }
    arr[k] = item;
  };
  const plAtExtInto = (pl, s, out) => {
    if (s >= 0 && s <= pl.L) return pl.atInto(s, out);
    pl.atInto(s < 0 ? 0 : pl.L, out);
    const d = s < 0 ? s : s - pl.L;
    out[0] += out[2] * d;
    out[1] += out[3] * d;
    return out;
  };

  /* Multi-edge smooth curve sampler for 16-19 m articulated vehicles (TransJakarta & 40ft Container Semi-Trailer) */
  function sampleArticulated(v, backDist, out) {
    let rEdge = v.e, rLane = v.lane, rS = v.s - backDist;
    if (rS < 0 && v.prevE) {
      rEdge = v.prevE;
      rLane = Math.min(v.prevLane, rEdge.lanes.length - 1);
      rS = v.prevL + rS;
      if (rS < 0 && v.prevE2) {
        rEdge = v.prevE2;
        rLane = Math.min(v.prevLane2, rEdge.lanes.length - 1);
        rS = v.prevL2 + rS;
      }
    }
    plAtExtInto(rEdge.lanes[rLane], rS, out);
    return rEdge.yat(Math.max(0, Math.min(rEdge.pl.L, rS)));
  }

  const vehMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.38, clippingPlanes: SLAB_CLIP, clipShadows: true }), 'veh', sh => {
    sh.vertexShader = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute float aLight; attribute float aBrake; attribute float aPaint; attribute float aMatId; varying float vLight; varying float vBrake; varying float vPaint; varying float vMatId; varying float vVehY; varying float vVehId;');
    sh.vertexShader = rep(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight; vBrake = aBrake; vPaint = aPaint; vMatId = aMatId; vVehY = position.y; vVehId = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);');
    sh.vertexShader = rep(sh.vertexShader, '#include <color_vertex>', `vColor = vec3(1.0); vColor *= color;
      #ifdef USE_INSTANCING_COLOR
      float _pId = floor(aPaint + 0.5);
      if (_pId > 1.5) {
        float _ch = fract(dot(instanceColor.rgb, vec3(12.9898, 78.233, 37.719)) * 437.5453);
        float _ch2 = fract(dot(instanceColor.rgb, vec3(39.346, 11.135, 83.155)) * 291.73);
        vec3 _secCol = _pId < 2.5
          ? (_ch < 0.16 ? vec3(0.13, 0.23, 0.44) : _ch < 0.32 ? vec3(0.60, 0.12, 0.14) : _ch < 0.48 ? vec3(0.84, 0.85, 0.84) : _ch < 0.64 ? vec3(0.13, 0.14, 0.16) : _ch < 0.80 ? vec3(0.16, 0.42, 0.36) : vec3(0.72, 0.44, 0.14))
          : (_ch2 < 0.22 ? vec3(0.90, 0.90, 0.91) : _ch2 < 0.44 ? vec3(0.10, 0.11, 0.13) : _ch2 < 0.66 ? vec3(0.74, 0.14, 0.14) : _ch2 < 0.84 ? vec3(0.12, 0.28, 0.58) : vec3(0.84, 0.68, 0.14));
        vColor *= _secCol;
      } else {
        vColor *= mix(vec3(1.0), instanceColor.xyz, aPaint);
      }
      #endif`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying float vLight; varying float vBrake; varying float vPaint; varying float vMatId; varying float vVehY; varying float vVehId;');
    sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float _vWet = wetAt(vWPos.xz);
      float _vRain = rainAt(vWPos.xz);
      float _mId = floor(vMatId + 0.5);
      float _isGlass  = step(0.5, _mId) * step(_mId, 1.5) * (1.0 - step(0.5, vLight));
      float _isRubber = step(1.5, _mId) * step(_mId, 2.5);
      float _isChrome = step(2.5, _mId) * step(_mId, 3.5);
      float _isTrim   = step(3.5, _mId) * step(_mId, 4.5);
      float _isAlum   = step(4.5, _mId);
      roughnessFactor = _isGlass > 0.5 ? 0.045 : (_isRubber > 0.5 ? 0.88 : (_isChrome > 0.5 ? 0.17 : (_isTrim > 0.5 ? 0.64 : (_isAlum > 0.5 ? 0.34 : 0.14))));
      /* Efek basah realistis per bagian mobil: cat & kaca berbutir air hujan (0.12..0.17 saat hujan aktif, 0.08 pasca-hujan), ban karet hitam lembap (0.44), trim gelap lembap (0.34), cipratan jalan bawah bodi */
      float _vBead = mix(0.085, 0.165, clamp(_vRain * 0.95, 0.0, 1.0));
      float _vWetR = _isRubber > 0.5 ? 0.44 : (_isTrim > 0.5 ? 0.34 : (_isGlass > 0.5 ? mix(0.055, 0.12, clamp(_vRain, 0.0, 1.0)) : _vBead));
      roughnessFactor = mix(roughnessFactor, _vWetR, _vWet * 0.78);
      float _rockerSpray = (1.0 - smoothstep(0.18, 0.58, vVehY)) * _vWet * 0.14;
      diffuseColor.rgb *= mix(0.58, 1.0, smoothstep(0.06, 0.52, vVehY)) * (1.0 - (0.12 + 0.14 * _isRubber) * _vWet * (1.0 - _isGlass) - _rockerSpray);`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      float _mIdM = floor(vMatId + 0.5);
      metalnessFactor = _mIdM > 4.5 ? 0.58 : (_mIdM > 3.5 ? 0.06 : (_mIdM > 2.5 ? 0.90 : (_mIdM > 1.5 ? 0.02 : (_mIdM > 0.5 ? 0.12 : 0.36))));`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
      {
        vec3 _Vv = normalize(vViewPosition), _Nv = normalize(normal), _Lv = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
        float _fresV = pow(1.0 - clamp(dot(_Nv, _Vv), 0.0, 1.0), 3.4);
        float _ndHv = max(dot(_Nv, normalize(_Vv + _Lv)), 0.0);
        float _albLv = max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.04);
        float _litV = smoothstep(0.02, 0.22, dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) / _albLv) * _sunTrans;
        float _mIdA = floor(vMatId + 0.5);
        float _vSurf = _mIdA < 0.5 ? 1.0 : (_mIdA < 1.5 ? 1.18 : (_mIdA < 2.5 ? 0.0 : (_mIdA < 3.5 ? 0.75 : (_mIdA < 4.5 ? 0.10 : 0.38))));
        float _vOv = max(uOvercast, overcastAt(vWPos.xz));
        float _vSkyOcc = skyOccAt(vWPos.xz);
        float _lowSunV = (1.0 - smoothstep(0.16, 0.56, uSunDir.y)) * smoothstep(0.01, 0.08, uSunDir.y) * (1.0 - uMoonK) * (1.0 - _vOv * 0.85) * _sunTrans;
        float _vWetS = wetAt(vWPos.xz);
        float _coat = (pow(_ndHv, 86.0) * (1.05 + 0.65 * _lowSunV) + _fresV * (0.20 + 0.18 * _lowSunV)) * _vSurf * _litV * (1.0 - uCel);
        vec3 _glintV = mix(uSunCol * (1.15 + 0.45 * _lowSunV), uSunCol * 0.95 + uSkyHorCol * 0.18, uMoonK);
        reflectedLight.directSpecular = min(reflectedLight.directSpecular + _glintV * _coat * (1.0 - uNight * 0.62), vec3(1.55));
        /* Konservasi energi IBL kendaraan basah: diredam oleh _vSkyOcc & _vOv agar atap mobil tidak jadi bercak putih menyilaukan saat badai! */
        vec3 _skyRefV = mix(uSkyZenCol, uSkyHorCol, 0.52 + 0.26 * _fresV) * _vSkyOcc * (1.0 - _vOv * 0.50);
        reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * clamp(1.0 + _fresV * 0.28 * _vSurf * _vSkyOcc * (1.0 - uCel), 1.0, 1.45)
          + _skyRefV * _fresV * _vSurf * (0.14 + 0.22 * _lowSunV + 0.09 * _vWetS) * (1.0 - uNight * 0.72) * (1.0 - uCel);
        float _vLampW = max(uNight, _vOv * smoothstep(15.8, 17.8, uHour) * 0.45);
        if (_vLampW > 0.01) {
          vec2 _vpju = pjuCircuitState(vWPos.xz, uHour, 0.5);
          float _vLamp = texture2D(uLampTex, mapUV(vWPos)).r;
          vec3 _lCol = mix(vec3(1.0, 0.36, 0.08), vec3(1.12, 0.76, 0.40), _vpju.y) * _vLamp * max(_vpju.x, _vLampW * 0.65);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * _lCol * 0.52 * _vLampW;
          reflectedLight.indirectSpecular += _lCol * _vSurf * (0.20 + 0.48 * _fresV + 0.22 * _vWetS) * _vLampW;
        }
      }`);
    sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${CEL_VEHICLE_GLSL}
      float _vRainL = smoothstep(0.14, 0.50, rainAt(vWPos.xz));
      float _vhh = uHour < 12.0 ? uHour + 24.0 : uHour;
      float _vhOn = 17.32 + vVehId * 0.68;
      float _vhOff = 29.88 - vVehId * 0.38;
      float _vStag = smoothstep(_vhOn, _vhOn + 0.04, _vhh) * (1.0 - smoothstep(_vhOff, _vhOff + 0.05, _vhh));
      float _vLampOn = max(_vStag, _vRainL * 0.88);
      vec3 _headTint = mix(vec3(1.0, 0.88, 0.66), vec3(0.90, 0.96, 1.0), smoothstep(0.38, 0.72, vVehId));
      if (vLight > 0.5 && vLight < 1.5) totalEmissiveRadiance += _headTint * (0.04 + 9.2 * _vLampOn);
      if (vLight > 1.5 && vLight < 2.5) totalEmissiveRadiance += vec3(1.0,0.05,0.03) * (0.08 + 2.8 * _vLampOn + 5.8 * vBrake);
      if (vLight > 2.5 && vLight < 3.5) totalEmissiveRadiance += vec3(1.0,0.55,0.12) * (0.55 + 3.0 * _vStag) * (0.75 + 0.25*step(0.5, fract(vWPos.x*0.9 + vWPos.z*0.9)));
      if (vLight > 3.5 && vLight < 4.5) {
        float _stB = step(0.5, fract(uTime * 4.2 + vVehId * 3.7));
        totalEmissiveRadiance += vec3(0.08, 0.48, 1.0) * (_stB * (2.6 + 6.5 * _vLampOn) + 0.35);
      }
      if (vLight > 4.5) {
        float _stR = 1.0 - step(0.5, fract(uTime * 4.2 + vVehId * 3.7));
        totalEmissiveRadiance += vec3(1.0, 0.08, 0.06) * (_stR * (2.6 + 6.5 * _vLampOn) + 0.35);
      }`);
  });

  const contMax = CFG.traffic.container || 90;
  const coachMax = CFG.traffic.coach || 105;
  const BEAM_MAX = Math.min(9200, CFG.traffic.car + CFG.traffic.taxi + CFG.traffic.boxvan + CFG.traffic.truck + contMax + CFG.traffic.moto + CFG.traffic.bus + coachMax + 128);
  const beamGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const headBeamGeo = (() => {
    const g0 = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).toNonIndexed();
    fillAttr(g0, 'aLayer', 1, [0]);
    const g1 = new THREE.PlaneGeometry(1, 0.86).rotateX(-Math.PI / 2).toNonIndexed();
    const p1 = g1.attributes.position;
    for (let i = 0; i < p1.count; i++) {
      const ux = p1.getX(i) + 0.5;
      p1.setY(i, 0.58 * (1 - ux) + 0.08 * ux);
    }
    fillAttr(g1, 'aLayer', 1, [1]);
    return mergeGeometries([g0, g1]);
  })();
  const tailBeamGeo = beamGeo.clone();
  const tailBrakeAttr = new THREE.InstancedBufferAttribute(new Float32Array(BEAM_MAX), 1);
  tailBrakeAttr.setUsage(THREE.DynamicDrawUsage);
  tailBeamGeo.setAttribute('aBrake', tailBrakeAttr);
  const beamMat = (head) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uNight: U.uNight, uHour: U.uHour, uWet: U.uWet, uOvercast: U.uOvercast, uMapXf: U.uMapXf, uRainOn: U.uRainOn, uRainCell: U.uRainCell },
    vertexShader: head
      ? `attribute float aLayer; varying vec2 vUv; varying vec3 vWPos; varying float vLayer; varying float vHid;
         void main(){
           vUv = uv; vLayer = aLayer; vHid = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
           vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
           vWPos = wp.xyz;
           gl_Position = projectionMatrix * viewMatrix * wp;
         }`
      : `attribute float aBrake; varying vec2 vUv; varying vec3 vWPos; varying float vBrake; varying float vHid;
         void main(){
           vUv = uv; vBrake = aBrake; vHid = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
           vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
           vWPos = wp.xyz;
           gl_Position = projectionMatrix * viewMatrix * wp;
         }`,
    fragmentShader: head
      ? `uniform float uNight, uHour, uWet, uOvercast, uRainOn; uniform vec4 uMapXf; uniform vec4 uRainCell[8];
         varying vec2 vUv; varying vec3 vWPos; varying float vLayer; varying float vHid;
         float locRainB(vec2 xz){ float m = 0.0; for (int i = 0; i < 8; i++) { vec4 c = uRainCell[i]; if (c.w <= 0.01) continue; float d = length(xz - c.xy) / max(c.z, 1.0); m = max(m, (1.0 - smoothstep(0.18, 1.12, d)) * c.w); } return clamp(m, 0.0, 1.2); }
         void main(){
           vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
           float inS = smoothstep(0.0, 5.0, min(dEdge.x, dEdge.y));
           if (inS < 0.005) discard;
           float rLoc = locRainB(vWPos.xz), wLoc = clamp(max(rLoc * 1.15, uWet * 0.25), 0.0, 1.0);
           float u = vUv.x, v = abs(vUv.y - 0.5) * 2.0, wd = 0.22 + 0.78 * u;
           float fwd = smoothstep(0.0, 0.07, u) * pow(max(1.0 - u, 0.0), 1.38);
           float cone = (1.0 - smoothstep(wd * 0.42, wd, v)) * fwd;
           float twin = (1.0 - smoothstep(0.10, 0.36, abs(v - (0.20 + 0.14 * u)))) * smoothstep(0.0, 0.09, u) * pow(max(1.0 - u, 0.0), 1.55) * 0.78;
           float wetSpec = 1.0 + wLoc * (0.78 + 0.35 * sin(vWPos.x * 2.4 + vWPos.z * 2.1));
           float _bhh = uHour < 12.0 ? uHour + 24.0 : uHour;
           float _bhOn = 17.32 + vHid * 0.68, _bhOff = 29.88 - vHid * 0.38;
           float _bStag = smoothstep(_bhOn, _bhOn + 0.04, _bhh) * (1.0 - smoothstep(_bhOff, _bhOff + 0.05, _bhh));
           float dayRainK = (1.0 - _bStag) * smoothstep(0.12, 0.48, rLoc);
           float duskVis = max(_bStag, max(smoothstep(0.12, 0.45, rLoc) * 0.82, wLoc * uOvercast * 0.38));
           float dayBoost = mix(1.0, 1.65, dayRainK);
           float a = 0.0;
           if (vLayer < 0.5) {
             float pool = (cone * 0.84 + twin * 1.05) * wetSpec;
             a = pool * duskVis * dayBoost * (0.95 + 0.52 * wLoc + 0.18 * uOvercast) * inS;
           } else {
             float airCone = (1.0 - smoothstep(wd * 0.28, wd * 0.92, v)) * smoothstep(0.0, 0.14, u) * pow(max(1.0 - u, 0.0), 1.85);
             a = airCone * duskVis * mix(1.0, 1.45, dayRainK) * (0.24 + 0.42 * uOvercast + 0.58 * max(rLoc, uRainOn) + 0.28 * wLoc) * inS;
           }
           if (a < 0.005) discard;
           vec3 col = mix(vec3(1.0, 0.87, 0.64), vec3(0.88, 0.95, 1.0), smoothstep(0.35, 0.72, vHid));
           gl_FragColor = vec4(col * a, 1.0);
         }`
      : `uniform float uNight, uHour, uWet, uOvercast; uniform vec4 uMapXf; uniform vec4 uRainCell[8];
         varying vec2 vUv; varying vec3 vWPos; varying float vBrake; varying float vHid;
         float locRainB(vec2 xz){ float m = 0.0; for (int i = 0; i < 8; i++) { vec4 c = uRainCell[i]; if (c.w <= 0.01) continue; float d = length(xz - c.xy) / max(c.z, 1.0); m = max(m, (1.0 - smoothstep(0.18, 1.12, d)) * c.w); } return clamp(m, 0.0, 1.2); }
         void main(){
           vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
           float inS = smoothstep(0.0, 5.0, min(dEdge.x, dEdge.y));
           if (inS < 0.005) discard;
           float rLoc = locRainB(vWPos.xz), wLoc = clamp(max(rLoc * 1.15, uWet * 0.25), 0.0, 1.0);
           float u = 1.0 - vUv.x;
           float y = abs(vUv.y - 0.5) * 2.0;
           float twinR = (1.0 - smoothstep(0.12, 0.48, abs(y - 0.36))) * smoothstep(0.0, 0.12, u) * pow(max(1.0 - u, 0.0), 1.45);
           float wetSmear = (1.0 - smoothstep(0.0, 0.82, y)) * pow(max(1.0 - u, 0.0), mix(2.1, 1.10, wLoc)) * (0.45 + 1.05 * wLoc);
           float grain = 0.84 + 0.16 * sin(vWPos.x * 3.1 - vWPos.z * 2.7);
           float brakeBoost = 1.0 + vBrake * (2.55 + 1.55 * wLoc);
           float _bhh = uHour < 12.0 ? uHour + 24.0 : uHour;
           float _bhOn = 17.32 + vHid * 0.68, _bhOff = 29.88 - vHid * 0.38;
           float _bStag = smoothstep(_bhOn, _bhOn + 0.04, _bhh) * (1.0 - smoothstep(_bhOff, _bhOff + 0.05, _bhh));
           float dayRainK = (1.0 - _bStag) * smoothstep(0.12, 0.48, rLoc);
           float vis = max(_bStag, max(smoothstep(0.12, 0.45, rLoc) * 0.82, (wLoc * 0.38 + uOvercast * 0.22) * (0.28 + 0.72 * vBrake)));
           float a = (twinR * 0.90 + wetSmear * 0.68) * grain * brakeBoost * vis * mix(1.0, 1.55, dayRainK) * (0.64 + 0.68 * wLoc + 0.18 * uOvercast) * inS;
           if (a < 0.005) discard;
           vec3 col = mix(vec3(1.0, 0.07, 0.03), vec3(1.15, 0.16, 0.04), vBrake * 0.55);
           gl_FragColor = vec4(col * a, 1.0);
         }`
  });
  const headBeams = new THREE.InstancedMesh(headBeamGeo, beamMat(true), BEAM_MAX), tailBeams = new THREE.InstancedMesh(tailBeamGeo, beamMat(false), BEAM_MAX);
  for (const b of [headBeams, tailBeams]) { b.instanceMatrix.setUsage(THREE.DynamicDrawUsage); b.frustumCulled = false; b.layers.set(1); b.count = 0; b.visible = false; b.renderOrder = 2; scene.add(b); }

  const VEH_SH_MAX = BEAM_MAX + 256;
  const vehShMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    uniforms: { uNight: U.uNight, uOvercast: U.uOvercast, uSkyZenCol: U.uSkyZenCol, uSunDir: U.uSunDir, uCel: U.uCel, uMapXf: U.uMapXf, uWeatherLUT: U.uWeatherLUT, uWeatherLUTOn: U.uWeatherLUTOn },
    vertexShader: `varying vec2 vUv; varying vec3 vWPos;
      void main(){ vUv = uv; vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vWPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform float uNight, uOvercast, uCel, uWeatherLUTOn; uniform vec3 uSkyZenCol, uSunDir; uniform vec4 uMapXf; uniform sampler2D uWeatherLUT;
      varying vec2 vUv; varying vec3 vWPos;
      void main(){
        vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
        float inS = smoothstep(0.0, 4.0, min(dEdge.x, dEdge.y));
        if (inS < 0.01) discard;
        vec2 p = abs(vUv - 0.5) * 2.0;
        float d = length(max(p - vec2(0.56, 0.44), 0.0));
        float core = 1.0 - smoothstep(0.04, 0.44, d);
        float soft = 1.0 - smoothstep(0.0, 0.54, length(max(p - vec2(0.46, 0.34), 0.0)));
        float ovLoc = uOvercast;
        if (uWeatherLUTOn > 0.5) {
          vec2 wuv = (vWPos.xz - uMapXf.xy) / uMapXf.zw;
          if (wuv.x >= 0.0 && wuv.x <= 1.0 && wuv.y >= 0.0 && wuv.y <= 1.0) ovLoc = max(ovLoc, textureLod(uWeatherLUT, wuv, 0.0).a);
        }
        float sunK = smoothstep(0.02, 0.20, uSunDir.y) * (1.0 - uNight) * (1.0 - ovLoc * 0.85);
        /* Di dalam hujan mendung: core kontak bawah mobil tetap membumi lembut agar kendaraan tidak melayang! */
        float a = (core * (0.46 + 0.14 * sunK) + soft * (0.18 + 0.10 * sunK)) * mix(1.0, 0.82, uNight) * (1.0 - uCel * 0.55) * inS;
        if (a < 0.01) discard;
        vec3 shCol = mix(vec3(0.04, 0.05, 0.08), clamp(uSkyZenCol * 0.18, vec3(0.03), vec3(0.14)), sunK * 0.65);
        gl_FragColor = vec4(shCol, clamp(a, 0.0, 0.68));
      }`
  });
  const vehShadowMesh = new THREE.InstancedMesh(beamGeo, vehShMat, VEH_SH_MAX);
  vehShadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); vehShadowMesh.frustumCulled = false; vehShadowMesh.count = 0; vehShadowMesh.visible = false; vehShadowMesh.renderOrder = 1; scene.add(vehShadowMesh);
  const VEH_SH_DIM = {
    car: [4.6, 2.25, 1.45], hatch: [4.0, 2.05, 1.35], suv: [4.9, 2.38, 1.75], pickup: [4.95, 2.25, 1.65],
    mpvLux: [5.15, 2.35, 1.95], sedan: [4.85, 2.20, 1.38], evMicro: [3.2, 1.75, 1.55], patwal: [4.8, 2.30, 1.80],
    taxi: [4.6, 2.25, 1.45],
    boxvan: [5.4, 2.35, 2.35], ambulance: [5.4, 2.35, 2.35], vanCommuter: [5.5, 2.30, 2.25],
    truck: [7.8, 2.75, 3.1], truckBak: [7.8, 2.75, 3.2], truckMixer: [7.8, 2.75, 3.4],
    truckTank: [7.8, 2.75, 3.1], truckDump: [7.8, 2.75, 3.1], truckSampah: [7.8, 2.75, 3.1], truckFire: [7.9, 2.80, 3.2],
    semiCab: [6.0, 2.85, 3.5], semiTrailer: [12.5, 2.85, 4.0],
    bus: [9.8, 2.85, 3.1], busR: [9.4, 2.85, 3.1],
    busDouble: [11.8, 2.90, 4.1], busCoach: [11.8, 2.90, 3.7], busSingle: [11.8, 2.85, 3.2],
    moto: [2.15, 0.95, 1.05], motoOjol: [2.25, 1.00, 1.25], motoPillion: [2.25, 0.98, 1.15],
    motoMaxi: [2.30, 1.05, 1.20], motoSport: [2.25, 0.98, 1.10], motoCargo: [2.25, 1.28, 1.20],
    bajaj: [2.85, 1.55, 1.7], bajajOrg: [2.75, 1.50, 1.7],
    mikro: [4.7, 2.15, 2.0], angkot: [4.3, 1.95, 1.9]
  };
  const animeTrailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uNight: U.uNight, uCel: U.uCel },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uNight, uCel; varying vec2 vUv;
      void main(){
        float u = vUv.x, y = abs(vUv.y - 0.5) * 2.0;
        float twin = (1.0 - smoothstep(0.14, 0.30, abs(y - 0.64))) + 0.35 * (1.0 - smoothstep(0.0, 0.35, y));
        float lenF = smoothstep(0.0, 0.72, u) * (1.0 - smoothstep(0.92, 1.0, u));
        float a = twin * lenF * uCel;
        if (a < 0.01) discard;
        vec3 cDay = vec3(0.75, 0.94, 1.05) * 0.42;
        vec3 cNight = mix(vec3(1.9, 0.14, 0.10), vec3(2.4, 0.45, 0.18), u) * 0.92;
        gl_FragColor = vec4(mix(cDay, cNight, uNight) * a, a);
      }`
  });
  const animeTrails = new THREE.InstancedMesh(beamGeo, animeTrailMat, BEAM_MAX);
  animeTrails.instanceMatrix.setUsage(THREE.DynamicDrawUsage); animeTrails.frustumCulled = false; animeTrails.layers.set(1); animeTrails.count = 0; animeTrails.visible = false; animeTrails.renderOrder = 3; scene.add(animeTrails);

  const BM = new THREE.Matrix4(), BP = new THREE.Vector3(), BS = new THREE.Vector3();
  const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _zA = new THREE.Vector3(0, 0, 1), _xA = new THREE.Vector3(1, 0, 0);
  const VMESH = {}, PAL = {
    car: ['#f3f2ee', '#16181c', '#a8afb6', '#3d424a', '#f1f0ec', '#191c22', '#8f2222', '#1d3b66', '#cfc8b8', '#566068', '#485d50', '#b82722', '#7a6552', '#2d4e5a', '#d8dde2'],
    taxi: ['#1982d8', '#1982d8', '#1982d8', '#1982d8', '#00c4b4', '#00c4b4', '#00c4b4', '#16191e', '#e6e9ec'],
    boxvan: ['#e8eaed', '#f4f5f7', '#d2dae2', '#1f5eb0', '#e8aa14', '#c72c24', '#b4d2c8', '#224c8c', '#e6e8eb'],
    truck: ['#d8dde2', '#efefef', '#23416b', '#e26b1b', '#b62d26', '#2e6b3e', '#1f7a7a', '#d8a620'],
    container: ['#137A3C'],
    moto: ['#1d1f24', '#b3261e', '#264a78', '#ecebe7', '#2e5c42', '#c78c28', '#484d56', '#8e2430', '#36586e', '#6e3458', '#b44424'],
    bus: ['#ffffff'], coach: ['#1058b0'], bajaj: ['#ffffff'], mikro: ['#ffffff']
  };
  const LUX_COL = ['#14161a', '#16181d', '#f4f4f0', '#ecece8', '#2d3138'].map(c => new THREE.Color(c));
  const EV_COL = ['#f0f2f4', '#cde6da', '#f6d8ca', '#b8d6ee', '#f2e08e', '#22262e', '#d6c8e8'].map(c => new THREE.Color(c));
  const VAN_COL = ['#f2f3f5', '#c0c6cc', '#1d2228', '#1e3c68', '#6e2428', '#cfc4ae'].map(c => new THREE.Color(c));
  const TRUCK_CAB_COL = ['#e8a814', '#1d6f42', '#f2f3f5', '#1f58a8', '#d84818', '#c42824'].map(c => new THREE.Color(c));
  const MIXER_COL = ['#e86814', '#1668b8', '#187c42', '#c82428', '#e6a814'].map(c => new THREE.Color(c));
  const BUS_DOUBLE_COL = ['#d42228', '#f0aa14', '#1674c4', '#9e2468', '#108866'].map(c => new THREE.Color(c));
  const BUS_COACH_COL = ['#183a78', '#c82228', '#0e6c44', '#d87a14', '#ecece8', '#5e2678', '#1c7296'].map(c => new THREE.Color(c));
  const BUS_SINGLE_COL = ['#1058b0', '#0096d6', '#168a5c', '#f06a14', '#1c3668'].map(c => new THREE.Color(c));
  const ANGKOT_COL = ['#1488b4', '#1898c0', '#8e1c26', '#147e96', '#b82e26'].map(c => new THREE.Color(c));
  const OJOL = ['#00a54f', '#00b14f', '#00c458', '#00a54f', '#ee4d2d', '#f4b400'];
  const PAL_COL = {};
  for (const t of VEH_TYPES) PAL_COL[t] = PAL[t].map(c => new THREE.Color(c));
  const OJOL_COL = OJOL.map(c => new THREE.Color(c));
  const OJOL_RAIN_COL = new THREE.Color('#00d85c');

  for (const t of VMESH_KEYS) {
    const max = (t === 'busR' || t === 'busJoint') ? CFG.traffic.bus
      : (t === 'semiCab' || t === 'semiTrailer') ? contMax
      : t === 'car' ? Math.ceil(CFG.traffic.car * 0.36)
      : t === 'hatch' ? Math.ceil(CFG.traffic.car * 0.26)
      : t === 'suv' ? Math.ceil(CFG.traffic.car * 0.24)
      : t === 'mpvLux' ? Math.ceil(CFG.traffic.car * 0.24)
      : t === 'sedan' ? Math.ceil(CFG.traffic.car * 0.22)
      : t === 'pickup' ? Math.ceil(CFG.traffic.car * 0.14)
      : t === 'evMicro' ? Math.ceil(CFG.traffic.car * 0.15)
      : t === 'patwal' ? Math.max(24, Math.ceil(CFG.traffic.car * 0.06))
      : t === 'boxvan' ? Math.ceil(CFG.traffic.boxvan * 0.70)
      : t === 'vanCommuter' ? Math.ceil(CFG.traffic.boxvan * 0.50)
      : t === 'ambulance' ? Math.max(24, Math.ceil(CFG.traffic.boxvan * 0.24))
      : t === 'truck' ? Math.ceil(CFG.traffic.truck * 0.40)
      : (t === 'truckBak' || t === 'truckMixer' || t === 'truckTank') ? Math.ceil(CFG.traffic.truck * 0.32)
      : (t === 'truckDump' || t === 'truckSampah') ? Math.ceil(CFG.traffic.truck * 0.24)
      : t === 'truckFire' ? Math.max(16, Math.ceil(CFG.traffic.truck * 0.14))
      : (t === 'busDouble' || t === 'busCoach' || t === 'busSingle') ? Math.ceil(coachMax * 0.65)
      : t === 'motoOjol' ? Math.ceil(CFG.traffic.moto * 0.38)
      : t === 'motoPillion' ? Math.ceil(CFG.traffic.moto * 0.34)
      : t === 'moto' ? Math.ceil(CFG.traffic.moto * 0.32)
      : t === 'motoMaxi' ? Math.ceil(CFG.traffic.moto * 0.24)
      : (t === 'motoSport' || t === 'motoCargo') ? Math.ceil(CFG.traffic.moto * 0.18)
      : t === 'bajaj' ? Math.ceil(CFG.traffic.bajaj * 0.85)
      : t === 'bajajOrg' ? Math.ceil(CFG.traffic.bajaj * 0.45)
      : t === 'mikro' ? Math.ceil(CFG.traffic.mikro * 0.72)
      : t === 'angkot' ? Math.ceil(CFG.traffic.mikro * 0.62)
      : CFG.traffic[t];
    const im = new THREE.InstancedMesh(VGEO[t], vehMat, max);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    const ab = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); ab.setUsage(THREE.DynamicDrawUsage); im.geometry.setAttribute('aBrake', ab);
    const lo = VGEO['_' + t + 'Box'];
    if (lo) { lo.setAttribute('aBrake', ab); im.userData.geoHi = VGEO[t]; im.userData.geoLo = lo; }
    im.count = 0; im.frustumCulled = false; im.castShadow = true; im.userData.dyn = true; im.receiveShadow = true; scene.add(im); VMESH[t] = im;
  }
  const tjLivery = createBusLiveryStub();
  const contLivery = createContainerLiverySystem(ctx, contMax, SLAB_CLIP);
  const fleetCaps = {};
  for (const t of VMESH_KEYS) fleetCaps[t] = VMESH[t].instanceMatrix.count;
  const fleetLivery = createFleetLiverySystem(ctx, fleetCaps, SLAB_CLIP);
  ctx.state.BUS_DWELLS = [];

  const VEH = [];
  let _vehUid = 0;
  const DRIVE_ALL = EDGES.filter(e => !e.bus), BUS_ALL = EDGES.filter(e => e.bus);
  const DRIVE_E = DRIVE_ALL.filter(e => e.canLoop); if (!DRIVE_E.length) DRIVE_E.push(...DRIVE_ALL);
  const BUS_E = BUS_ALL.filter(e => e.canLoop); if (!BUS_E.length) BUS_E.push(...BUS_ALL);

  /* Pool ruas per jenis kendaraan & wilayah Jakarta (Pusat / Barat / Selatan) agar SEMUA kawasan terisi merata! */
  const TOLL_E = DRIVE_E.filter(e => e.isToll);
  const NO_TOLL_E = DRIVE_E.filter(e => !e.isToll && e.canLoopNoToll);
  const ALLEY_MOTO_E = NO_TOLL_E.filter(e => e.isAlley);
  const CAR_E = DRIVE_E.filter(e => canUseEdge('car', e));
  const TRUCK_E = DRIVE_E.filter(e => canUseEdge('truck', e));
  const CONT_E = DRIVE_E.filter(e => e.canLoopCont);
  const CONT_FALLBACK = CONT_E.length ? CONT_E : TOLL_E;
  const BOX_E = DRIVE_E.filter(e => canUseEdge('boxvan', e));
  const MIKRO_E = NO_TOLL_E.filter(e => canUseEdge('mikro', e));
  const ARTERY_4W_E = CAR_E.filter(e => e.isArtery);
  const ARTERY_NOTOLL_E = NO_TOLL_E.filter(e => e.isArtery);
  const LOCAL_4W_E = CAR_E.filter(e => !e.isArtery && !e.isToll);
  const LOCAL_NT_E = NO_TOLL_E.filter(e => !e.isArtery && !e.isAlley);
  const ENTRY_4W_E = CAR_E.filter(e => e.isEntry);
  const TOLL_ENTRY_E = TOLL_E.filter(e => e.isEntry);
  const ENTRY_TRUCK_E = TRUCK_E.filter(e => e.isEntry);
  const ENTRY_CONT_E = CONT_FALLBACK.filter(e => e.isEntry);
  const ENTRY_NOTOLL_E = NO_TOLL_E.filter(e => e.isEntry);
  const BUS_ENTRY_E = BUS_E.filter(e => e.isEntry);
  const HOT_4W_E = CAR_E.filter(e => e.hotM >= 2.2);
  const HOT_NOTOLL_E = NO_TOLL_E.filter(e => e.hotM >= 2.2);
  const PM_CORRIDOR_4W_E = CAR_E.filter(e => e.isPmCorridor && !e.isToll);
  const PM_CORRIDOR_NT_E = NO_TOLL_E.filter(e => e.isPmCorridor);
  const HI_4W_E = CAR_E.filter(e => e.zone === 'hi');
  const MONAS_4W_E = CAR_E.filter(e => e.zone === 'monas');
  const TA_NOTOLL_E = NO_TOLL_E.filter(e => e.zone === 'ta');
  const TA_MIKRO_E = MIKRO_E.filter(e => e.zone === 'ta');
  const BUS_MIX_E = [...BUS_E, ...ARTERY_4W_E.filter(e => e.hotM >= 2.2 || e.isToll)];
  const wsum = a => a.reduce((s, e) => s + e.w, 0);

  /* Regional balanced pools (Jakpus / Jakbar / Jaksel) */
  const REGIONS = ['jakpus', 'jakbar', 'jaksel'];
  const REG_POOLS = {};
  for (const rg of REGIONS) {
    const cArr = CAR_E.filter(e => e.reg === rg);
    const nArr = NO_TOLL_E.filter(e => e.reg === rg);
    const tArr = TRUCK_E.filter(e => e.reg === rg);
    const kArr = CONT_FALLBACK.filter(e => e.reg === rg);
    REG_POOLS[rg] = {
      car: cArr, carW: wsum(cArr),
      nt: nArr, ntW: wsum(nArr),
      truck: tArr, truckW: wsum(tArr),
      cont: kArr, contW: wsum(kArr),
    };
  }

  /* Coarse spatial grid for O(1) camera-ring replenishment (cell = 360 m) */
  const SPAWN_CELL = 360;
  const SPAWN_GRID = new Map();
  for (let i = 0; i < DRIVE_E.length; i++) {
    const e = DRIVE_E[i];
    if (e.pl.L < 14) continue;
    const k = Math.floor(e.midX / SPAWN_CELL) + ',' + Math.floor(e.midZ / SPAWN_CELL);
    let b = SPAWN_GRID.get(k);
    if (!b) { b = []; SPAWN_GRID.set(k, b); }
    b.push(e);
  }

  const W = {
    car: wsum(CAR_E), truck: wsum(TRUCK_E), cont: wsum(CONT_FALLBACK), box: wsum(BOX_E), mikro: wsum(MIKRO_E),
    bus: wsum(BUS_E), busMix: wsum(BUS_MIX_E), busEnt: wsum(BUS_ENTRY_E),
    ent4w: wsum(ENTRY_4W_E), entTrk: wsum(ENTRY_TRUCK_E), entCont: wsum(ENTRY_CONT_E), entNt: wsum(ENTRY_NOTOLL_E),
    toll: wsum(TOLL_E), nt: wsum(NO_TOLL_E), alley: wsum(ALLEY_MOTO_E),
    art4w: wsum(ARTERY_4W_E), artNt: wsum(ARTERY_NOTOLL_E),
    loc4w: wsum(LOCAL_4W_E), locNt: wsum(LOCAL_NT_E),
    hot4w: wsum(HOT_4W_E), hotNt: wsum(HOT_NOTOLL_E),
    pm4w: wsum(PM_CORRIDOR_4W_E), pmNt: wsum(PM_CORRIDOR_NT_E),
    hi: wsum(HI_4W_E), monas: wsum(MONAS_4W_E), ta: wsum(TA_NOTOLL_E), taMikro: wsum(TA_MIKRO_E)
  };
  const pickEdge = (arr, tot) => {
    if (!arr || !arr.length) return null;
    let t = R() * tot;
    for (let i = 0; i < arr.length; i++) { t -= arr[i].w; if (t <= 0) return arr[i]; }
    return arr[arr.length - 1];
  };

  /* Pick a nearby off-screen edge in camera's active ring (110..1050 m around VIEW) so EVERY district is alive! */
  const _ringCands = [];
  function pickCameraRingEdge(type) {
    if (!VIEW.ok) return null;
    const cx = Math.floor(VIEW.cx / SPAWN_CELL), cz = Math.floor(VIEW.cz / SPAWN_CELL);
    _ringCands.length = 0;
    let totW = 0;
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        const bucket = SPAWN_GRID.get((cx + dx) + ',' + (cz + dz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          if (!canUseEdge(type, e)) continue;
          const d = Math.hypot(e.midX - VIEW.cx, e.midZ - VIEW.cz);
          if (d < 85 || d > 1100) continue;
          if (inView(e.midX, e.midZ, 50)) continue;
          _ringCands.push(e);
          totW += e.w;
        }
      }
    }
    if (!_ringCands.length) return null;
    return pickEdge(_ringCands, totW);
  }

  const SPRAY_MAX = 420;
  const sprayMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: U.uTime, uSunCol: U.uSunCol, uAmbCol: U.uAmbCol, uNight: U.uNight, uMapXf: U.uMapXf },
    vertexShader: `varying vec2 vUv; varying vec3 vWPos; varying float vSid;
      void main(){
        vUv = uv; vSid = float(gl_InstanceID);
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `uniform float uTime, uNight; uniform vec3 uSunCol, uAmbCol; uniform vec4 uMapXf;
      varying vec2 vUv; varying vec3 vWPos; varying float vSid;
      void main(){
        vec2 dEdge = min(vWPos.xz - uMapXf.xy, (uMapXf.xy + uMapXf.zw) - vWPos.xz);
        float inS = smoothstep(0.0, 4.0, min(dEdge.x, dEdge.y));
        if (inS < 0.01) discard;
        float u = 1.0 - vUv.x;
        float y = abs(vUv.y - 0.5) * 2.0;
        float twin = (1.0 - smoothstep(0.08, 0.44, abs(y - (0.48 + 0.16 * u)))) + 0.35 * (1.0 - smoothstep(0.0, 0.72, y));
        float puff = 0.65 + 0.35 * sin(u * 14.0 - uTime * 22.0 + vSid * 3.7) * cos(y * 9.0 + vSid);
        float a = twin * smoothstep(0.0, 0.14, u) * pow(max(1.0 - u, 0.0), 1.45) * puff * inS * mix(0.46, 0.30, uNight);
        if (a < 0.01) discard;
        vec3 c = mix(vec3(0.76, 0.82, 0.88) * (0.45 + 0.65 * length(uAmbCol + uSunCol * 0.4)), vec3(0.42, 0.48, 0.58), uNight);
        gl_FragColor = vec4(c, a);
      }`
  });
  const sprayMesh = new THREE.InstancedMesh(beamGeo, sprayMat, SPRAY_MAX);
  sprayMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); sprayMesh.frustumCulled = false; sprayMesh.layers.set(1); sprayMesh.count = 0; sprayMesh.visible = false; sprayMesh.renderOrder = 3; scene.add(sprayMesh);
  const RAINCOAT_PAL = ['#00d25b', '#00c853', '#1e88e5', '#f9a825', '#d6ecfa', '#26a69a'];
  const RAINCOAT_COL = RAINCOAT_PAL.map(c => new THREE.Color(c));
  const rainAtSafe = (x, z) => (typeof ctx.rainAtJS === 'function' ? ctx.rainAtJS(x, z) : 0);

  function canMotoSplit(e) {
    return !e.isAlley && !e.isNarrow && ((e.lanes.length >= 2 && e.lw >= 3.0) || e.lw >= 3.6);
  }
  function motoLat(v) {
    if (!canMotoSplit(v.e)) return v.latK * Math.max(0, v.e.lw * 0.24 - 0.12);
    return v.split ? Math.sign(v.latK || 1) * Math.max(0, v.e.lw * 0.5 - 0.14) : v.latK * Math.max(0, v.e.lw * 0.42 - 0.45);
  }
  function pickCarSub(e) {
    const rSub = R();
    const isVIP = e && (e.zone === 'hi' || e.zone === 'monas' || e.reg === 'jaksel');
    if (isVIP) {
      if (rSub < 0.22) return 'car';
      if (rSub < 0.37) return 'hatch';
      if (rSub < 0.53) return 'suv';
      if (rSub < 0.71) return 'mpvLux';
      if (rSub < 0.83) return 'sedan';
      if (rSub < 0.925) return 'evMicro';
      if (rSub < 0.955) return 'patwal';
      return 'pickup';
    }
    if (rSub < 0.27) return 'car';
    if (rSub < 0.45) return 'hatch';
    if (rSub < 0.61) return 'suv';
    if (rSub < 0.72) return 'mpvLux';
    if (rSub < 0.83) return 'sedan';
    if (rSub < 0.895) return 'evMicro';
    if (rSub < 0.92) return 'patwal';
    return 'pickup';
  }
  function pickBoxvanSub(e) {
    const r = R();
    if (r < 0.54) return 'boxvan';
    if (r < 0.88) return 'vanCommuter';
    return 'ambulance';
  }
  function pickTruckSub(e) {
    const r = R();
    if (e && e.isToll) {
      if (r < 0.28) return 'truck';
      if (r < 0.48) return 'truckBak';
      if (r < 0.66) return 'truckTank';
      if (r < 0.82) return 'truckMixer';
      if (r < 0.94) return 'truckDump';
      return r < 0.97 ? 'truckSampah' : 'truckFire';
    }
    if (r < 0.22) return 'truck';
    if (r < 0.42) return 'truckBak';
    if (r < 0.58) return 'truckMixer';
    if (r < 0.72) return 'truckTank';
    if (r < 0.84) return 'truckDump';
    if (r < 0.94) return 'truckSampah';
    return 'truckFire';
  }
  function pickCoachSub(e) {
    const r = R();
    if (e && (e.zone === 'monas' || e.zone === 'hi' || e.cfdClosed)) {
      if (r < 0.50) return 'busDouble';
      if (r < 0.85) return 'busSingle';
      return 'busCoach';
    }
    if (e && e.isToll) {
      if (r < 0.62) return 'busCoach';
      if (r < 0.92) return 'busSingle';
      return 'busDouble';
    }
    if (r < 0.50) return 'busSingle';
    if (r < 0.80) return 'busCoach';
    return 'busDouble';
  }
  function pickMotoSub(e) {
    const r = R();
    const isMarket = e && (e.zone === 'ta' || e.isAlley || !e.isArtery);
    if (isMarket) {
      if (r < 0.24) return 'motoOjol';
      if (r < 0.46) return 'motoPillion';
      if (r < 0.66) return 'moto';
      if (r < 0.77) return 'motoMaxi';
      if (r < 0.84) return 'motoSport';
      return 'motoCargo';
    }
    if (r < 0.26) return 'motoOjol';
    if (r < 0.48) return 'motoPillion';
    if (r < 0.67) return 'moto';
    if (r < 0.82) return 'motoMaxi';
    if (r < 0.92) return 'motoSport';
    return 'motoCargo';
  }
  const _pickCol = arr => arr[Math.floor(R() * arr.length)];
  function pickVehicleAppearance(type, e, s) {
    const palCols = PAL_COL[type];
    let sub = type, baseCol = _pickCol(palCols), colHex = null, trailerCol = null, isOjol = false, busRow = 0, contRow = 0;
    if (type === 'car') {
      sub = pickCarSub(e);
      if (sub === 'mpvLux') baseCol = _pickCol(LUX_COL);
      else if (sub === 'evMicro') baseCol = _pickCol(EV_COL);
      else if (sub === 'patwal') baseCol = PAL_COL.bus[0];
    } else if (type === 'taxi') {
      const ti = Math.floor(R() * palCols.length);
      baseCol = palCols[ti];
      colHex = PAL.taxi[ti];
    } else if (type === 'boxvan') {
      sub = pickBoxvanSub(e);
      if (sub === 'vanCommuter') baseCol = _pickCol(VAN_COL);
      else if (sub === 'ambulance') baseCol = PAL_COL.bus[0];
    } else if (type === 'truck') {
      sub = pickTruckSub(e);
      if (sub === 'truckBak' || sub === 'truckDump') baseCol = _pickCol(TRUCK_CAB_COL);
      else if (sub === 'truckMixer') baseCol = _pickCol(MIXER_COL);
      else if (sub === 'truckTank' || sub === 'truckSampah' || sub === 'truckFire') baseCol = PAL_COL.bus[0];
    } else if (type === 'bus') {
      if (e && e.pl) {
        e.pl.atInto(Math.max(0, Math.min(e.pl.L, s || 0)), _trAt);
        busRow = tjLivery.pickLiveryForPos(_trAt[0], _trAt[1], R);
      }
      baseCol = BUS_FLEET_PALETTE[busRow % BUS_FLEET_PALETTE.length];
    } else if (type === 'coach') {
      sub = pickCoachSub(e);
      baseCol = sub === 'busDouble' ? _pickCol(BUS_DOUBLE_COL) : sub === 'busCoach' ? _pickCol(BUS_COACH_COL) : _pickCol(BUS_SINGLE_COL);
    } else if (type === 'container') {
      contRow = contLivery.pickContainerLine(R);
      baseCol = _pickCol(TRACTOR_CAB_PALETTE);
      trailerCol = CONTAINER_PALETTE[contRow];
    } else if (type === 'moto') {
      sub = pickMotoSub(e);
      isOjol = sub === 'motoOjol' || (sub === 'motoPillion' && R() < 0.28);
      if (isOjol) {
        const oi = Math.floor(R() * OJOL_COL.length);
        baseCol = OJOL_COL[oi];
        colHex = OJOL[oi];
      } else {
        baseCol = _pickCol(palCols);
      }
    } else if (type === 'bajaj') {
      sub = R() < 0.72 ? 'bajaj' : 'bajajOrg';
    } else if (type === 'mikro') {
      sub = R() < 0.54 ? 'mikro' : 'angkot';
      if (sub === 'angkot') baseCol = _pickCol(ANGKOT_COL);
    }
    const fleetRow = fleetLivery.pickFleetRow(sub, colHex, R);
    if (fleetRow >= 0 && FLEET_BODY_COL[fleetRow] && sub !== 'motoOjol' && sub !== 'taxi') {
      baseCol = FLEET_BODY_COL[fleetRow];
    }
    const rainCol = type === 'moto' ? (isOjol ? OJOL_RAIN_COL : _pickCol(RAINCOAT_COL)) : null;
    return { sub, baseCol, trailerCol, rainCol, isOjol, busRow, contRow, fleetRow };
  }
  function mapLane(v, nextE) {
    const nL = nextE.lanes.length;
    if (nL <= 1) return 0;
    if (v.type === 'container' || v.type === 'truck' || v.type === 'coach') return 0;
    if ((v.type === 'boxvan' || v.type === 'bajaj' || v.type === 'mikro') && R() < 0.72) return 0;
    const prevN = v.e.lanes.length;
    if (prevN <= 1) return Math.min(nL - 1, Math.floor(R() * nL));
    const ratio = v.lane / Math.max(1, prevN - 1);
    return Math.max(0, Math.min(nL - 1, Math.round(ratio * (nL - 1))));
  }

  /* O(k_visible) Spatial Edge Bucketing (512m tiles) + O(1) incremental VEH & edge-occupancy tracking */
  const EDGE_TILE_SZ = 512;
  const EDGE_TILES = [];
  {
    const _etMap = new Map();
    for (let ei = 0; ei < EDGES.length; ei++) {
      const e = EDGES[ei];
      const gx = Math.floor((e.midX - SX0) / EDGE_TILE_SZ);
      const gz = Math.floor((e.midZ - SZ0) / EDGE_TILE_SZ);
      const k = ((gx + 256) << 12) | (gz + 256);
      let tl = _etMap.get(k);
      if (!tl) {
        tl = {
          idx: EDGE_TILES.length,
          cx: SX0 + (gx + 0.5) * EDGE_TILE_SZ,
          cz: SZ0 + (gz + 0.5) * EDGE_TILE_SZ,
          half: EDGE_TILE_SZ * 0.72,
          occ: [],
        };
        _etMap.set(k, tl);
        EDGE_TILES.push(tl);
      }
      e._tile = tl;
      e._tileIdx = -1;
      e._vehCnt = 0;
      e._visTick = -1;
    }
  }
  const SPBU_VEH = [];
  const _spbuVehAdd = v => {
    if (v._spbuIdx >= 0) return;
    v._spbuIdx = SPBU_VEH.length;
    SPBU_VEH.push(v);
  };
  const _spbuVehRemove = v => {
    const i = v._spbuIdx;
    if (i == null || i < 0) return;
    const last = SPBU_VEH.length - 1;
    if (i !== last) {
      const m = SPBU_VEH[last];
      SPBU_VEH[i] = m;
      m._spbuIdx = i;
    }
    SPBU_VEH.pop();
    v._spbuIdx = -1;
  };
  const _tileAddOcc = e => {
    const tl = e._tile;
    if (!tl || e._tileIdx >= 0) return;
    e._tileIdx = tl.occ.length;
    tl.occ.push(e);
  };
  const _tileRemOcc = e => {
    const tl = e._tile;
    const i = e._tileIdx;
    if (!tl || i < 0) return;
    const last = tl.occ.length - 1;
    if (i !== last) {
      const m = tl.occ[last];
      tl.occ[i] = m;
      m._tileIdx = i;
    }
    tl.occ.pop();
    e._tileIdx = -1;
  };
  const _edgeAttach = (e, li, v) => {
    _insertSorted(e.veh[li], v);
    if (++e._vehCnt === 1) _tileAddOcc(e);
  };
  const _edgeDetach = (e, li, v) => {
    const arr = e.veh[li];
    const idx = arr.indexOf(v);
    if (idx < 0) return false;
    const last = arr.length - 1;
    if (idx !== last) arr[idx] = arr[last];
    arr.pop();
    if (--e._vehCnt <= 0) { e._vehCnt = 0; _tileRemOcc(e); }
    return true;
  };
  const _vehAdd = v => {
    v._vehIdx = VEH.length;
    v._spbuIdx = -1;
    v._renF = -2;
    VEH.push(v);
    _trHave[v.type] = (_trHave[v.type] || 0) + 1;
  };
  const _vehRemoveAt = idx => {
    if (idx < 0 || idx >= VEH.length) return;
    const v = VEH[idx];
    const last = VEH.length - 1;
    if (idx !== last) {
      const m = VEH[last];
      VEH[idx] = m;
      m._vehIdx = idx;
    }
    VEH.pop();
    v._vehIdx = -1;
    if (_trHave[v.type] > 0) _trHave[v.type]--;
  };
  const _vehRemove = v => {
    if (v._vehIdx >= 0 && VEH[v._vehIdx] === v) _vehRemoveAt(v._vehIdx);
    else {
      const idx = VEH.indexOf(v);
      if (idx >= 0) _vehRemoveAt(idx);
    }
  };

  function spawn(type, preferArtery = false, fastScrub = false, maxCount = Infinity, forceRegion = null) {
    if (maxCount <= 0) return 0;
    const isBus = type === 'bus', noToll = NO_TOLL_TYPES.has(type), cfdOn = CITY_SCHED.cfd > 0.35 && !isBus;
    let e = null;

    /* 42% of runtime replacement spawns replenish camera's current neighborhood ring! */
    if (!forceRegion && ctx.state.simT > 1 && !isBus && R() < (fastScrub ? 0.55 : 0.42)) {
      e = pickCameraRingEdge(type);
    }

    if (!e) {
      let arr, tot;
      if (forceRegion && REG_POOLS[forceRegion]) {
        const rp = REG_POOLS[forceRegion];
        if (type === 'container' && rp.cont.length) { arr = rp.cont; tot = rp.contW; }
        else if (type === 'truck' && rp.truck.length) { arr = rp.truck; tot = rp.truckW; }
        else if (noToll && rp.nt.length) { arr = rp.nt; tot = rp.ntW; }
        else if (!isBus && rp.car.length) { arr = rp.car; tot = rp.carW; }
      }
      if (!arr) {
        if (isBus) {
          if (BUS_E.length && R() < 0.52) { arr = BUS_E; tot = W.bus; }
          else if (BUS_MIX_E.length) { arr = BUS_MIX_E; tot = W.busMix; }
          else { arr = ARTERY_4W_E; tot = W.art4w; }
        } else if (type === 'coach') {
          if (MONAS_4W_E.length && R() < 0.22) { arr = MONAS_4W_E; tot = W.monas; }
          else if (HI_4W_E.length && R() < 0.28) { arr = HI_4W_E; tot = W.hi; }
          else if (TOLL_E.length && R() < 0.30) { arr = TOLL_E; tot = W.toll; }
          else { arr = ARTERY_4W_E; tot = W.art4w; }
        } else if (type === 'container') {
          if (TOLL_E.length && R() < 0.72) { arr = TOLL_E; tot = W.toll; }
          else { arr = CONT_FALLBACK; tot = W.cont; }
        } else if (type === 'mikro') {
          if (TA_MIKRO_E.length && R() < 0.32) { arr = TA_MIKRO_E; tot = W.taMikro; }
          else { arr = MIKRO_E; tot = W.mikro; }
        } else if (type === 'bajaj') {
          if (TA_NOTOLL_E.length && R() < 0.34) { arr = TA_NOTOLL_E; tot = W.ta; }
          else if (ALLEY_MOTO_E.length && R() < 0.22) { arr = ALLEY_MOTO_E; tot = W.alley; }
          else if (HOT_NOTOLL_E.length && R() < 0.40) { arr = HOT_NOTOLL_E; tot = W.hotNt; }
          else { arr = NO_TOLL_E; tot = W.nt; }
        } else if (type === 'moto') {
          if (CITY_SCHED.rushPM > 0.30 && PM_CORRIDOR_NT_E.length && R() < (fastScrub ? 0.32 : 0.24)) { arr = PM_CORRIDOR_NT_E; tot = W.pmNt; }
          else if (ALLEY_MOTO_E.length && R() < 0.16) { arr = ALLEY_MOTO_E; tot = W.alley; }
          else if (LOCAL_NT_E.length && R() < 0.24) { arr = LOCAL_NT_E; tot = W.locNt; }
          else if (HOT_NOTOLL_E.length && R() < 0.42) { arr = HOT_NOTOLL_E; tot = W.hotNt; }
          else if (preferArtery && ARTERY_NOTOLL_E.length) { arr = ARTERY_NOTOLL_E; tot = W.artNt; }
          else { arr = NO_TOLL_E; tot = W.nt; }
        } else if (type === 'truck') {
          if (TOLL_E.length && R() < 0.54) { arr = TOLL_E; tot = W.toll; }
          else { arr = TRUCK_E; tot = W.truck; }
        } else if (type === 'boxvan') {
          if (TOLL_E.length && R() < 0.34) { arr = TOLL_E; tot = W.toll; }
          else { arr = BOX_E; tot = W.box; }
        } else if (type === 'taxi') {
          if (CITY_SCHED.rushPM > 0.30 && PM_CORRIDOR_4W_E.length && R() < (fastScrub ? 0.28 : 0.22)) { arr = PM_CORRIDOR_4W_E; tot = W.pm4w; }
          else if (HI_4W_E.length && R() < 0.36) { arr = HI_4W_E; tot = W.hi; }
          else if (MONAS_4W_E.length && R() < 0.16) { arr = MONAS_4W_E; tot = W.monas; }
          else if (TOLL_E.length && R() < 0.16) { arr = TOLL_E; tot = W.toll; }
          else if (HOT_4W_E.length && R() < 0.48) { arr = HOT_4W_E; tot = W.hot4w; }
          else { arr = CAR_E; tot = W.car; }
        } else {
          if (CITY_SCHED.rushPM > 0.30 && PM_CORRIDOR_4W_E.length && R() < (fastScrub ? 0.32 : 0.25)) { arr = PM_CORRIDOR_4W_E; tot = W.pm4w; }
          else if (TOLL_E.length && R() < 0.24) { arr = TOLL_E; tot = W.toll; }
          else if (LOCAL_4W_E.length && R() < 0.22) { arr = LOCAL_4W_E; tot = W.loc4w; }
          else if (HOT_4W_E.length && R() < 0.40) { arr = HOT_4W_E; tot = W.hot4w; }
          else if (preferArtery && ARTERY_4W_E.length) { arr = ARTERY_4W_E; tot = W.art4w; }
          else { arr = CAR_E; tot = W.car; }
        }
      }
      if (!arr || !arr.length) return 0;
      const entArr = isBus ? BUS_ENTRY_E : (type === 'container' ? ENTRY_CONT_E : type === 'truck' ? ENTRY_TRUCK_E : (noToll ? ENTRY_NOTOLL_E : ENTRY_4W_E));
      const entW = isBus ? W.busEnt : (type === 'container' ? W.entCont : type === 'truck' ? W.entTrk : (noToll ? W.entNt : W.ent4w));
      const usePortal = !forceRegion && !fastScrub && ctx.state.simT > 1 && entArr.length > 0 && R() < 0.18;
      e = usePortal ? pickEdge(entArr, entW) : pickEdge(arr, tot);
      if (e) e._usePortal = usePortal;
    }
    if (!e || !canUseEdge(type, e)) return 0;
    const usePortal = !!e._usePortal;
    e._usePortal = false;
    if (cfdOn && e.cfdClosed) return 0;

    /* Distribusi Lajur LHT Nyata:
       - Truk/kontainer/bajaj/mikro dominan lajur kiri (lane 0), sesekali lane 1 di tol 3-4 lajur
       - Mobil/taksi/motor mengisi MERATA SELURUH LAJUR (0..N-1), bukan menumpuk di satu lajur saja! */
    let lane = Math.floor(R() * e.lanes.length);
    if (e.lanes.length >= 2) {
      if ((type === 'container' || type === 'truck' || type === 'coach') && R() < 0.88) lane = 0;
      else if ((type === 'boxvan' || type === 'bajaj' || type === 'mikro') && R() < 0.72) lane = 0;
      else if ((type === 'car' || type === 'taxi') && e.isToll && e.lanes.length >= 3 && R() < 0.35) lane = e.lanes.length - 1;
    }
    const P = VT[type];
    if (!usePortal && type === 'container' && e.pl.L < 22) return 0;
    const s0 = usePortal ? -4 : R() * e.pl.L;
    const L = e.veh[lane];
    const minSp = P.front + P.rear + (type === 'moto' ? 1.6 : (type === 'bus' || type === 'coach' || type === 'container') ? 4.5 : 2.4);
    /* Platoon/convoy jam sibuk di koridor macet (terutama saat jam sibuk atau scrub ke jam sibuk!) */
    const rawConvoy = (!usePortal && (e.hotM >= 2.2 || e.isToll || e.choke > 0 || e.isPmCorridor) && (type === 'car' || type === 'taxi' || type === 'moto'))
      ? (type === 'moto'
          ? (e.isPmCorridor && CITY_SCHED.rushPM > 0.30 ? (3 + Math.floor(R() * 4)) : (2 + Math.floor(R() * 4)))
          : ((CITY_SCHED.rush > 0.30 || e.choke > 0.5 || (e.isPmCorridor && CITY_SCHED.rushPM > 0.25)) ? (3 + Math.floor(R() * 3)) : (R() < 0.45 ? 2 : 1)))
      : 1;
    const convoyN = Math.min(rawConvoy, maxCount);
    const palCols = PAL_COL[type];
    let spawned = 0;
    for (let c = 0; c < convoyN; c++) {
      const s = s0 - c * (minSp + rr(0.6, 2.2));
      if (s < (usePortal ? -10 : Math.max(2.0, P.rear * 0.35)) || s > e.pl.L - P.front - 1.0) continue;
      let blocked = false;
      for (let li = 0; li < L.length; li++) {
        const o = L[li], oP = VT[o.type];
        const minGap = (s < o.s) ? (P.front + oP.rear + 1.2) : (oP.front + P.rear + 1.2);
        if (Math.abs(o.s - s) < minGap) { blocked = true; break; }
      }
      if (blocked) continue;
      if (!usePortal && ctx.state.simT > 1 && VIEW.ok) {
        e.pl.atInto(s, _trAt);
        if (inView(_trAt[0], _trAt[1], fastScrub ? 18 : 62)) continue;
      }
      const { sub, baseCol, trailerCol, rainCol, isOjol, busRow, contRow, fleetRow } = pickVehicleAppearance(type, e, s);
      const v = {
        uid: ++_vehUid,
        type, sub, e, lane, s,
        v: P.v0 * rr(0.55, 0.95),
        v0: P.v0 * rr(0.88, 1.14),
        lat: 0, laneSlide: 0,
        col: baseCol, baseCol, trailerCol, rainCol, isOjol, busRow, contRow, fleetRow, dwellGlow: 0,
        brake: 0, sc: 1, acc: 0, yaw: null, pit: 0, pv: 0, rol: 0, rv: 0,
        pauseT: 0, pauseCd: rr(10, 26), lcCd: rr(0.6, 2.2), yieldT: 0,
        servedE: -1, servedS: -1,
        prevE: null, prevLane: 0, prevL: 0,
        prevE2: null, prevLane2: 0, prevL2: 0
      };
      if (type === 'moto') {
        v.split = R() < 0.62;
        v.latK = v.split ? (R() < 0.5 ? -1 : 1) : rr(-0.35, 0.35);
        v.lat = motoLat(v);
      }
      v.nx = chooseNext(v);
      _edgeAttach(e, lane, v); _vehAdd(v);
      spawned++;
    }
    return spawned;
  }

  const _cands = [], _candW = [];
  function chooseNext(v) {
    const isBus = v.type === 'bus', cfdOn = CITY_SCHED.cfd > 0.35 && !isBus, noToll = NO_TOLL_TYPES.has(v.type);
    const outs = v.e.out;
    if (!outs.length) {
      const ut = v.e.uTurn;
      return (ut && canUseEdge(v.type, ut)) ? ut : null;
    }
    v.e.pl.atInto(Math.max(0, v.e.pl.L - 0.5), _trAt);
    const tx = _trAt[2], tz = _trAt[3];
    _cands.length = 0; _candW.length = 0;
    let bestTier = -1;
    for (let i = 0; i < outs.length; i++) {
      const o = outs[i];
      if (!canUseEdge(v.type, o)) continue;
      const loopOk = v.type === 'container' ? o.canLoopCont : (noToll ? o.canLoopNoToll : o.canLoop);
      const tier = (cfdOn && !o.cfdClosed ? 4 : 0) + (loopOk ? 2 : 0) + (v.e.isAlley && !o.isAlley ? 1 : 0);
      if (tier < bestTier) continue;
      if (tier > bestTier) { bestTier = tier; _cands.length = 0; _candW.length = 0; }
      o.pl.atInto(Math.min(0.5, o.pl.L), _trAt2);
      const dot = tx * _trAt2[2] + tz * _trAt2[3];
      let w = (v.e.isAlley && !o.isAlley)
        ? (dot > -0.45 ? 2.6 : 0.55)
        : (dot > 0.65 ? 2.60 : dot > -0.25 ? 1.15 : 0.24);
      if (isBus && o.bus) w *= 4.8;
      else if (v.type === 'coach' && (o.isArtery || o.isToll)) w *= 2.2;
      else if (v.type === 'container' && o.isToll) w *= 3.8;
      else if (v.type === 'truck' && o.isToll) w *= 2.3;
      else if ((v.type === 'car' || v.type === 'taxi') && o.isArtery) w *= 1.28;
      else if (v.type === 'moto' && o.isAlley) w *= 0.80;
      if (!noToll && (o.tollGates || o.r.id === 'w320156377' || o.r.id === 'w164124676' || o.r.id === 'w828989547' || o.r.id === 'w745612160' || o.r.id === 'w406822995' || o.r.id === 'w509530221')) w *= 1.85;
      _cands.push(o);
      _candW.push(w);
    }
    if (!_cands.length) {
      const ut = v.e.uTurn;
      return (ut && canUseEdge(v.type, ut)) ? ut : null;
    }
    if (_cands.length === 1) return _cands[0];
    let sum = 0;
    for (let i = 0; i < _candW.length; i++) sum += _candW[i];
    let pickT = R() * sum;
    for (let i = 0; i < _cands.length; i++) { pickT -= _candW[i]; if (pickT <= 0) return _cands[i]; }
    return _cands[_cands.length - 1];
  }

  const idm = (v, gap, dv, P, v0) => {
    const ss = P.s0 + Math.max(0, v * P.T + v * dv / (2 * Math.sqrt(P.a * P.b)));
    return P.a * (1 - Math.pow(v / v0, 4) - (ss / Math.max(gap, 0.18)) ** 2);
  };

  /* Camera-first fast boot spawn: seed 100% of Jakpus (Monas/Thamrin/HI) immediately for live Frame 1 traffic,
     seed 35% of outer regions synchronously, and let stepTraffic backfill the rest organically over ~2s! */
  ctx.state.simT = 0;
  const REG_WEIGHTS = [['jakpus', 0.30], ['jakbar', 0.12], ['jaksel', 0.16]];
  for (const t of BOOT_TYPES) {
    const target = Math.ceil((CFG.traffic[t] || 60) * 1.0);
    for (const [rg, frac] of REG_WEIGHTS) {
      const regTarget = Math.ceil(target * frac);
      let regMade = 0, tries = 0;
      while (regMade < regTarget && tries < regTarget * 2.0 && VEH.length < VEH_CAP) {
        tries++;
        const add = spawn(t, false, false, regTarget - regMade, rg);
        regMade += add;
      }
    }
  }

  /* Warm-Start Real Sculpted NPC Vehicles Inside Every Docked SPBU (Refueling & Queuing from Frame 1!) */
  if (SPBU_DOCKED.length) {
    const seedSpbuVeh = (st, ln, sPos, phase, fuelT) => {
      if (VEH.length >= VEH_CAP || !st.dock || !ln._path) return;
      const dock = st.dock;
      const type = ln.isMoto ? 'moto' : (R() < 0.20 ? 'taxi' : 'car');
      const P = VT[type];
      const { sub, baseCol, rainCol, isOjol, fleetRow } = pickVehicleAppearance(type, dock.entryE, dock.entryS);
      const fuelDur = type === 'moto' ? rr(5.5, 9.5) : rr(8.5, 13.5);
      const v = {
        uid: ++_vehUid,
        type, sub, e: dock.exitE, lane: 0, s: dock.exitS,
        v: phase === 'FUEL' ? 0 : 3.2,
        v0: P.v0 * rr(0.90, 1.12),
        lat: 0, laneSlide: 0,
        col: baseCol, baseCol, trailerCol: null, rainCol, isOjol, busRow: 0, contRow: 0, fleetRow, dwellGlow: 0,
        brake: phase === 'FUEL' ? 0.85 : 0.2, sc: 1, acc: 0, yaw: null, pit: 0, pv: 0, rol: 0, rv: 0,
        pauseT: 0, pauseCd: rr(10, 26), lcCd: rr(0.6, 2.2), yieldT: 0,
        servedE: -1, servedS: -1, fueledCd: 0,
        prevE: null, prevLane: 0, prevL: 0, prevE2: null, prevLane2: 0, prevL2: 0,
        spbu: { dock, st, ln, s: sPos, spd: phase === 'FUEL' ? 0 : 3.4, phase, fuelT, fuelDur, waitT: 0 },
      };
      if (type === 'moto') { v.split = R() < 0.62; v.latK = v.split ? (R() < 0.5 ? -1 : 1) : rr(-0.35, 0.35); }
      v.nx = chooseNext(v);
      ln.queue.push(v);
      if (phase === 'FUEL') ln.fuelingVeh = v;
      _vehAdd(v);
      _spbuVehAdd(v);
    };

    for (let si = 0; si < SPBU_DOCKED.length; si++) {
      const st = SPBU_DOCKED[si];
      for (let li = 0; li < st.lanes.length; li++) {
        const ln = st.lanes[li];
        const p = ln._path;
        if (!p) continue;
        if (ln.isMoto) {
          seedSpbuVeh(st, ln, p.sPump, 'FUEL', rr(1.0, 5.5));
          seedSpbuVeh(st, ln, Math.max(2.0, p.sPump - 3.6), 'ENTER', 0);
        } else {
          if (li === 0 || R() < 0.78) {
            seedSpbuVeh(st, ln, p.sPump, 'FUEL', rr(1.5, 8.5));
            if (st.busyBias >= 1.25 && p.sPump > 11.5) {
              seedSpbuVeh(st, ln, Math.max(2.5, p.sPump - 7.0), 'ENTER', 0);
            }
          } else {
            seedSpbuVeh(st, ln, Math.max(2.5, p.sPump - 6.0), 'ENTER', 0);
          }
        }
      }
    }
  }

  const VIEW = { cx: 0, cz: 0, rx: 1, rz: 1, sx: 0, sz: 1, ok: false, persp: false, maxD: 2200, camX: 0, camZ: 0 };
  const _cFrust = new THREE.Frustum(), _cPM = new THREE.Matrix4(), _cSph = new THREE.Sphere(new THREE.Vector3(), 20);
  function updView() {
    const { CAM, PITCH, viewH } = ctx;
    const vh = viewH(CAM.cur.zoom), y = CAM.cur.yaw;
    VIEW.cx = CAM.cur.x; VIEW.cz = CAM.cur.z; VIEW.sx = Math.sin(y); VIEW.sz = Math.cos(y);
    if (ctx.state.cam === ortho) {
      VIEW.rx = vh * Math.max(1, innerWidth) / Math.max(1, innerHeight) * 0.5 + 40; VIEW.rz = vh * 0.5 / Math.sin(PITCH) + 60;
      VIEW.persp = false; VIEW.ok = true;
    } else {
      ctx.state.cam.updateMatrixWorld();
      _cPM.multiplyMatrices(ctx.state.cam.projectionMatrix, ctx.state.cam.matrixWorldInverse);
      _cFrust.setFromProjectionMatrix(_cPM, ctx.state.cam.coordinateSystem, ctx.state.cam.reversedDepth);
      VIEW.camX = ctx.state.cam.position.x; VIEW.camZ = ctx.state.cam.position.z;
      VIEW.maxD = Math.min(2800, vh * 2.4 + 480);
      VIEW.persp = true; VIEW.ok = true;
    }
  }
  const inView = (x, z, pad = 0) => {
    if (!VIEW.ok) return true;
    if (VIEW.persp) {
      const dx = x - VIEW.camX, dz = z - VIEW.camZ, lim = VIEW.maxD + pad;
      if (dx * dx + dz * dz > lim * lim) return false;
      _cSph.center.set(x, 8, z); _cSph.radius = 22 + pad;
      return _cFrust.intersectsSphere(_cSph);
    }
    const dx = x - VIEW.cx, dz = z - VIEW.cz, f = dx * VIEW.sx + dz * VIEW.sz, l = dx * VIEW.sz - dz * VIEW.sx;
    return Math.abs(l) < VIEW.rx + pad && f < VIEW.rz + pad + 40 && f > -VIEW.rz - pad - 260;
  };

  /* ================================================================
     ZERO-GC SPATIAL CONFLICT GRID (Anti-Tembus Simpang Tak Bersinyal & Bundaran)
     ================================================================ */
  const SG_MAX = 5600, SG_BUCKETS = 4096, SG_CELL = 7.0;
  const SG_HEAD = new Int32Array(SG_BUCKETS);
  const SG_NEXT = new Int32Array(SG_MAX);
  const SG_X = new Float32Array(SG_MAX);
  const SG_Z = new Float32Array(SG_MAX);
  const SG_Y = new Float32Array(SG_MAX);
  const SG_TX = new Float32Array(SG_MAX);
  const SG_TZ = new Float32Array(SG_MAX);
  const SG_R = new Float32Array(SG_MAX);
  const SG_EID = new Int32Array(SG_MAX);
  const SG_UID = new Int32Array(SG_MAX);
  const SG_PRI = new Uint8Array(SG_MAX);
  let _sgCount = 0;
  const _sgHash = (cx, cz) => (((cx * 73856093) ^ (cz * 19349663)) >>> 0) & (SG_BUCKETS - 1);
  function _sgInsert(x, z, y, tx, tz, rad, eid, uid, pri) {
    if (_sgCount >= SG_MAX) return;
    const id = _sgCount++;
    SG_X[id] = x; SG_Z[id] = z; SG_Y[id] = y;
    SG_TX[id] = tx; SG_TZ[id] = tz; SG_R[id] = rad;
    SG_EID[id] = eid; SG_UID[id] = uid; SG_PRI[id] = pri;
    const h = _sgHash(Math.floor(x / SG_CELL), Math.floor(z / SG_CELL));
    SG_NEXT[id] = SG_HEAD[h];
    SG_HEAD[h] = id;
  }

  /* Scan ALL vehicles on target edge lane (guaranteed sorted!) for lowest-s blocking leader */
  function findNextEdgeLeader(me, nextE, targetLane) {
    const nl = nextE.veh[targetLane];
    if (!nl || !nl.length) return null;
    const splitOk = me.split && canMotoSplit(nextE);
    for (let i = 0; i < nl.length; i++) {
      const o = nl[i];
      if (splitOk) {
        if (o.split && o.latK * me.latK > 0) return o;
      } else {
        if (!o.split || !canMotoSplit(nextE)) return o;
      }
    }
    return null;
  }

  /* MOBIL Multi-Lane Change Check: returns target lane index or -1 */
  function tryLaneChange(me, e, li, curGap, capV) {
    const nL = e.lanes.length;
    if (nL < 2 || me.type === 'bus' || me.s < 8 || me.s > e.pl.L - 12) return -1;
    const P = VT[me.type];
    const isHeavy = me.type === 'container' || me.type === 'truck';
    const maxLane = isHeavy ? Math.min(1, nL - 1) : (nL - 1);
    const wantOvertake = me.v < capV * 0.74 && curGap < Math.max(15, me.v * 1.45);
    const heavyReturnLeft = isHeavy && li > 0 && curGap > 18;
    if (!wantOvertake && !heavyReturnLeft) return -1;

    /* LHT Indonesia: mendahului ke kanan (li + 1), kembali/balancing ke kiri (li - 1) */
    const tryOrder = heavyReturnLeft
      ? [li - 1]
      : (li < maxLane ? (li > 0 ? [li + 1, li - 1] : [li + 1]) : [li - 1]);

    for (let ti = 0; ti < tryOrder.length; ti++) {
      const cand = tryOrder[ti];
      if (cand < 0 || cand > maxLane || cand === li) continue;
      const T = e.veh[cand];
      let fwdGap = e.pl.L - me.s - P.front + 20;
      let rearGap = 999;
      let rearV = 0;
      let blocked = false;
      for (let k = 0; k < T.length; k++) {
        const o = T[k], oP = VT[o.type];
        if (o.s >= me.s) {
          const g = (o.s - oP.rear) - (me.s + P.front);
          if (g < fwdGap) fwdGap = g;
        } else {
          const g = (me.s - P.rear) - (o.s + oP.front);
          if (g < rearGap) { rearGap = g; rearV = o.v; }
        }
      }
      const minFwd = Math.max(3.6, me.v * 0.72);
      const minRear = Math.max(3.4, rearV * 0.72);
      if (fwdGap < minFwd || rearGap < minRear) blocked = true;
      if (!blocked && (heavyReturnLeft || fwdGap > curGap + 7.0 || fwdGap > 28)) {
        return cand;
      }
    }
    return -1;
  }

  const _trCounts = Object.fromEntries(VMESH_KEYS.map(k => [k, 0]));
  const _trM = new THREE.Matrix4(), _trQ = new THREE.Quaternion(), _trY = new THREE.Vector3(0, 1, 0), _trP = new THREE.Vector3(), _trS = new THREE.Vector3();
  const _visEdges = [], _offEdges = [], _transQ = [], _visVehs = [];
  let _trTick = 0;

  function stepTraffic(dt) {
    const { CAM, ENV } = ctx;
    if (CITY_SCHED.scrubBurst > 0) CITY_SCHED.scrubBurst = Math.max(0, CITY_SCHED.scrubBurst - dt);
    const cRush = CITY_SCHED.rush, cRushPM = CITY_SCHED.rushPM, cMid = CITY_SCHED.midday, cNight = CITY_SCHED.nightPKL, cLate = CITY_SCHED.lateNight, cCfd = CITY_SCHED.cfd, cJam = CITY_SCHED.jamK;
    const carMul   = THREE.MathUtils.clamp(0.62 + cRush * 0.36 + cRushPM * 0.08 - cMid * 0.04 - cLate * 0.38 - cCfd * 0.14, 0.22, 1.0);
    const taxiMul  = THREE.MathUtils.clamp(0.66 + cRush * 0.32 + cRushPM * 0.08 + cNight * 0.12 - cLate * 0.34 - cCfd * 0.18, 0.26, 1.0);
    const boxMul   = THREE.MathUtils.clamp(0.66 + cMid * 0.22 + cRush * 0.14 - cLate * 0.20, 0.36, 1.0);
    const truckMul = THREE.MathUtils.clamp(0.56 + cLate * 0.40 + cNight * 0.26 + cMid * 0.12 - cRush * 0.08, 0.42, 1.0);
    const contMul  = THREE.MathUtils.clamp(0.62 + cLate * 0.36 + cNight * 0.26 + cMid * 0.10 - cRush * 0.06, 0.50, 1.0);
    const motoMul  = THREE.MathUtils.clamp(0.66 + cRush * 0.32 + cRushPM * 0.10 + cNight * 0.16 - cLate * 0.42 - cCfd * 0.16, 0.24, 1.0);
    const busMul   = THREE.MathUtils.clamp(0.66 + cRush * 0.32 + cRushPM * 0.08 - cLate * 0.40, 0.28, 1.0);

    _trWant.car = Math.round(CFG.traffic.car * carMul);
    _trWant.taxi = Math.round(CFG.traffic.taxi * taxiMul);
    _trWant.boxvan = Math.round(CFG.traffic.boxvan * boxMul);
    _trWant.truck = Math.round(CFG.traffic.truck * truckMul);
    _trWant.container = Math.round(contMax * contMul);
    _trWant.moto = Math.round(CFG.traffic.moto * motoMul);
    _trWant.bus = Math.round(CFG.traffic.bus * busMul);
    _trWant.coach = Math.round(coachMax * busMul);
    _trWant.bajaj = Math.round(CFG.traffic.bajaj * (0.58 + cRush * 0.42 - cLate * 0.35));
    _trWant.mikro = Math.round(CFG.traffic.mikro * (0.58 + cRush * 0.42 - cLate * 0.35));

    const want = _trWant, have = _trHave;
    const simTick = ++_trTick;

    const fastS = CITY_SCHED.scrubBurst > 0;
    const maxAdd = fastS ? 140 : 56;
    for (let ti = 0; ti < VEH_TYPES.length; ti++) {
      const t = VEH_TYPES[ti], need = want[t] - have[t];
      if (need > 0 && VEH.length < VEH_CAP) {
        let budget = Math.min(maxAdd, need), tries = 0;
        while (budget > 0 && tries < maxAdd && VEH.length < VEH_CAP) {
          tries++;
          const added = spawn(t, t !== 'bus' && (cRush > 0.30 || R() < 0.65), fastS, budget);
          budget -= added;
        }
      }
    }

    /* Feeder kontinu portal jalan tol tepi slab (termasuk truk kontainer 40ft Evergreen/Maersk/ONE/Meratus!) */
    ctx.state._tollFeedAcc = (ctx.state._tollFeedAcc || 0) + dt * (0.65 + cRush * 0.85 + (1 - cLate) * 0.45);
    if (TOLL_ENTRY_E.length && ctx.state._tollFeedAcc >= 0.58 && VEH.length < VEH_CAP - 100) {
      ctx.state._tollFeedAcc = 0;
      for (let ti = 0; ti < TOLL_ENTRY_E.length && VEH.length < VEH_CAP - 100; ti++) {
        const te = TOLL_ENTRY_E[ti];
        const rPick = R();
        const tType = rPick < 0.48 ? 'car' : rPick < 0.62 ? 'taxi' : rPick < 0.74 ? 'boxvan' : rPick < 0.84 ? 'truck' : rPick < 0.91 ? 'container' : rPick < 0.96 ? 'coach' : 'bus';
        if (!canUseEdge(tType, te)) continue;
        let lane = Math.floor(R() * te.lanes.length);
        if (te.lanes.length >= 2) {
          if ((tType === 'container' || tType === 'truck' || tType === 'coach') && R() < 0.90) lane = 0;
          else if (tType === 'boxvan' && R() < 0.75) lane = 0;
          else if ((tType === 'car' || tType === 'taxi') && R() < 0.55) lane = te.lanes.length - 1;
        }
        const L = te.veh[lane], P = VT[tType];
        const needClr = P.front + 22;
        let clear = true;
        for (let li = 0; li < L.length; li++) { if (L[li].s - VT[L[li].type].rear < needClr) { clear = false; break; } }
        if (!clear) continue;
        const { sub, baseCol, trailerCol, busRow, contRow, fleetRow } = pickVehicleAppearance(tType, te, 0);
        const v = {
          uid: ++_vehUid,
          type: tType, sub, e: te, lane, s: -4.5, v: P.v0 * rr(0.78, 1.08), v0: P.v0 * rr(0.92, 1.16),
          lat: 0, laneSlide: 0, col: baseCol, baseCol, trailerCol, rainCol: null, isOjol: false, busRow, contRow, fleetRow, dwellGlow: 0,
          brake: 0, sc: 1, acc: 0, yaw: null, pit: 0, pv: 0, rol: 0, rv: 0,
          pauseT: 0, pauseCd: rr(12, 26), lcCd: rr(0.8, 2.4), yieldT: 0,
          servedE: -1, servedS: -1,
          prevE: null, prevLane: 0, prevL: 0, prevE2: null, prevLane2: 0, prevL2: 0
        };
        v.nx = chooseNext(v);
        _edgeAttach(te, lane, v); _vehAdd(v);
      }
    }

    /* Feeder khusus Jam Pulang Kerja 17:00-19:30 di koridor Tomang -> Jl. Tomang Raya -> Jl. Kyai Caringin -> Jl. Balikpapan Raya -> Suryopranoto -> Harmoni! */
    if (cRushPM > 0.35 && PM_CORRIDOR_4W_E.length && VEH.length < VEH_CAP - 120) {
      ctx.state._pmFeedAcc = (ctx.state._pmFeedAcc || 0) + dt * (2.2 + cRushPM * 3.8 + (fastS ? 6.0 : 0));
      let pmBursts = Math.min(fastS ? 14 : 6, Math.floor(ctx.state._pmFeedAcc));
      if (pmBursts > 0) {
        ctx.state._pmFeedAcc -= pmBursts;
        for (let bi = 0; bi < pmBursts && VEH.length < VEH_CAP - 120; bi++) {
          const rT = R();
          const pType = rT < 0.44 ? 'car' : rT < 0.56 ? 'taxi' : 'moto';
          const pe = pType === 'moto' ? pickEdge(PM_CORRIDOR_NT_E, W.pmNt) : pickEdge(PM_CORRIDOR_4W_E, W.pm4w);
          if (!pe || !canUseEdge(pType, pe) || pe.pl.L < 14) continue;
          const lane = Math.floor(R() * pe.lanes.length);
          const L = pe.veh[lane], P = VT[pType];
          const s = rr(3.5, Math.max(4.0, pe.pl.L - 5.0));
          let clear = true;
          for (let li = 0; li < L.length; li++) {
            const o = L[li], oP = VT[o.type];
            const minG = (s < o.s) ? (P.front + oP.rear + 1.4) : (oP.front + P.rear + 1.4);
            if (Math.abs(o.s - s) < minG) { clear = false; break; }
          }
          if (!clear) continue;
          if (!fastS && VIEW.ok) {
            pe.pl.atInto(s, _trAt);
            if (inView(_trAt[0], _trAt[1], 18)) continue;
          }
          const { sub, baseCol, rainCol, isOjol, fleetRow } = pickVehicleAppearance(pType, pe, s);
          const v = {
            uid: ++_vehUid,
            type: pType, sub, e: pe, lane, s,
            v: P.v0 * rr(0.18, 0.48), v0: P.v0 * rr(0.88, 1.12),
            lat: 0, laneSlide: 0, col: baseCol, baseCol, trailerCol: null, rainCol, isOjol, busRow: 0, contRow: 0, fleetRow, dwellGlow: 0,
            brake: 0.65, sc: 1, acc: 0, yaw: null, pit: 0, pv: 0, rol: 0, rv: 0,
            pauseT: 0, pauseCd: rr(10, 26), lcCd: rr(0.6, 2.2), yieldT: 0,
            servedE: -1, servedS: -1, fueledCd: 0,
            prevE: null, prevLane: 0, prevL: 0, prevE2: null, prevLane2: 0, prevL2: 0
          };
          if (pType === 'moto') { v.split = R() < 0.62; v.latK = v.split ? (R() < 0.5 ? -1 : 1) : rr(-0.35, 0.35); v.lat = motoLat(v); }
          v.nx = chooseNext(v);
          _edgeAttach(pe, lane, v); _vehAdd(v);
        }
      }
    }

    /* Recycle merata lintas seluruh wilayah dengan kursor rotasi bounded O(1) (256 probe per 4 tick -> nol scan O(N)!) */
    let nTrim = 0, maxTrim = fastS ? 110 : 32;
    const lenV = VEH.length;
    if (lenV > 0 && (fastS || (simTick & 3) === 0)) {
      let idx = ((ctx.state._trimPtr || 0) % lenV);
      let checked = 0;
      const maxCheck = Math.min(lenV, fastS ? 1200 : 256);
      while (checked < maxCheck && nTrim < maxTrim && VEH.length > 0) {
        if (idx >= VEH.length) idx = 0;
        const v = VEH[idx];
        if (v.spbu) { idx = (idx + 7) % VEH.length; checked++; continue; }
        const overType = have[v.type] > want[v.type] + 6;
        const farRecycle = VIEW.ok && !overType && nTrim < 6 && Math.hypot(v.e.midX - VIEW.cx, v.e.midZ - VIEW.cz) > 2900 && R() < 0.008;
        if (overType || farRecycle) {
          plAtExtInto(v.e.lanes[v.lane], v.s, _trAt);
          if (!inView(_trAt[0], _trAt[1], 60)) {
            _edgeDetach(v.e, v.lane, v);
            _vehRemoveAt(idx);
            nTrim++;
            checked++;
            continue;
          }
        }
        idx = (idx + 7) % VEH.length;
        checked++;
      }
      ctx.state._trimPtr = idx;
    }

    /* 0) SELECT ONLY VIEWPORT-OVERLAPPING SPATIAL EDGE TILES + ROTATING 1/8TH OFFSCREEN SLICE (O(k_visible)!) */
    const offSlice = simTick & 7;
    _visEdges.length = 0;
    _offEdges.length = 0;
    for (let ti = 0; ti < EDGE_TILES.length; ti++) {
      const tl = EDGE_TILES[ti];
      const occ = tl.occ;
      const nOcc = occ.length;
      if (!nOcc) continue;
      if (inView(tl.cx, tl.cz, tl.half + 160)) {
        for (let oi = 0; oi < nOcc; oi++) {
          const e = occ[oi];
          if (inView(e.midX, e.midZ, 160)) {
            e._vis = true;
            e._visTick = simTick;
            _visEdges.push(e);
          } else if ((tl.idx & 7) === offSlice) {
            e._vis = false;
            _offEdges.push(e);
          }
        }
      } else if ((tl.idx & 7) === offSlice) {
        for (let oi = 0; oi < nOcc; oi++) {
          const e = occ[oi];
          e._vis = false;
          _offEdges.push(e);
        }
      }
    }

    /* 1) SORT ONLY VISIBLE + SLICE OCCUPIED LANE ARRAYS + POPULATE NEAR-VIEW SPATIAL CONFLICT GRID */
    SG_HEAD.fill(-1);
    _sgCount = 0;
    for (let ei = 0; ei < _visEdges.length; ei++) {
      const e = _visEdges[ei];
      let hasVeh = false;
      for (let li = 0; li < e.veh.length; li++) {
        const laneArr = e.veh[li];
        const len = laneArr.length;
        if (!len) continue;
        hasVeh = true;
        if (len > 1) {
          for (let a = 1; a < len; a++) {
            const cur = laneArr[a], cs = cur.s;
            let b = a - 1;
            while (b >= 0 && laneArr[b].s > cs) { laneArr[b + 1] = laneArr[b]; b--; }
            laneArr[b + 1] = cur;
          }
        }
      }
      e._hasVeh = hasVeh;
      if (!hasVeh) { e._vis = false; continue; }
      const pri = e.isToll ? 3 : e.isArtery ? 2 : 1;
      for (let li = 0; li < e.veh.length; li++) {
        const L = e.veh[li];
        for (let i = 0; i < L.length; i++) {
          const v = L[i], P = VT[v.type];
          plAtExtInto(e.lanes[li], v.s, _trAt);
          const vy = e.yat(Math.max(0, Math.min(e.pl.L, v.s)));
          const vx = _trAt[0] + _trAt[3] * (v.lat + (v.laneSlide || 0));
          const vz = _trAt[1] - _trAt[2] * (v.lat + (v.laneSlide || 0));
          _sgInsert(vx, vz, vy, _trAt[2], _trAt[3], Math.min(4.8, P.front + 0.9), e.i, v.uid, pri);
          /* Untuk gandengan 16-19 m (kontainer 40ft & bus TJ), sisipkan titik konflik kedua di badan trailer agar tidak ditabrak arus melintang! */
          if (v.type === 'container' || v.type === 'bus') {
            const ry = sampleArticulated(v, 8.8, _trAt2);
            _sgInsert(_trAt2[0], _trAt2[1], ry, _trAt2[2], _trAt2[3], 5.4, e.i, v.uid, pri);
          }
        }
      }
    }
    for (let ei = 0; ei < _offEdges.length; ei++) {
      const e = _offEdges[ei];
      let hasVeh = false;
      for (let li = 0; li < e.veh.length; li++) {
        const laneArr = e.veh[li];
        const len = laneArr.length;
        if (!len) continue;
        hasVeh = true;
        if (len > 1) {
          for (let a = 1; a < len; a++) {
            const cur = laneArr[a], cs = cur.s;
            let b = a - 1;
            while (b >= 0 && laneArr[b].s > cs) { laneArr[b + 1] = laneArr[b]; b--; }
            laneArr[b + 1] = cur;
          }
        }
      }
      e._hasVeh = hasVeh;
    }

    /* 2) FRONT-TO-BACK NON-CLIPPING IDM + MOBIL LANE CHANGING + REAL CHOKEPOINT MACET PANJANG */
    const wetGlobal = U.uWet.value, hasAnyRain = (ENV.anyRain || 0) > 0.02;
    const simT = ctx.state.simT;
    /* 2-OFF) Offscreen rotating 1/8th macro tier: smooth amortized flow conservation without 10-frame spikes */
    const offDt = Math.min(0.24, dt * 8);
    for (let ei = 0; ei < _offEdges.length; ei++) {
      const e = _offEdges[ei];
      if (!e._hasVeh) continue;
      const cfdBlk = cCfd > 0.35 && e.cfdClosed;
      const macMax = cfdBlk ? 0 : (e.isToll ? 18.0 : e.isArtery ? 11.5 : 8.5) * (1 - cJam * 0.45);
      for (let li = 0; li < e.veh.length; li++) {
        const L = e.veh[li];
        for (let i = L.length - 1; i >= 0; i--) {
          const me = L[i];
          if (me._stepF === simTick) continue;
          me._stepF = simTick;
          const P = VT[me.type];
          const tgtV = Math.min(me.v0, macMax);
          me.v += (tgtV - me.v) * Math.min(1, offDt * 1.6);
          let nextS = me.s + me.v * offDt;
          if (i < L.length - 1) {
            const ld = L[i + 1], lP = VT[ld.type];
            const maxS = ld.s - lP.rear - P.front - P.s0;
            if (nextS > maxS) { nextS = Math.max(me.s, maxS); me.v = Math.min(me.v, ld.v); }
          }
          me.s = nextS;
        }
      }
    }
    /* 2-VIS) Full IDM + MOBIL + signals + crosswalks + conflict grid strictly on viewport-visible edges */
    for (let ei = 0; ei < _visEdges.length; ei++) {
      const e = _visEdges[ei];
      if (!e._hasVeh) continue;
      const eVis = true;
      const eDt = Math.min(0.24, dt);
      const isCfdBlock = cCfd > 0.35 && e.cfdClosed;
      const splitAllowed = canMotoSplit(e);

      for (let li = 0; li < e.veh.length; li++) {
        const L = e.veh[li];
        /* FRONT-TO-BACK: leader di depan SUDAH update s terbaru -> hard clamp 100% bebas tembus! */
        for (let i = L.length - 1; i >= 0; i--) {
          const me = L[i];
          if (me._stepF === simTick) continue;
          me._stepF = simTick;
          const P = VT[me.type];
          const meSplit = me.split && splitAllowed;
          let gap = 1e4, dv = 0;
          let ld = null, ld2 = null;
          let capV = me.v0;

          /* Kecepatan free-flow realistis Jakarta (LANCAR = KENCANG, bukan merayap palsu!) */
          if (e.isToll) {
            if (me.type === 'container' || me.type === 'truck') capV *= (li === 0 ? 1.38 : 1.48);
            else capV *= (e.lanes.length >= 2 && li === e.lanes.length - 1) ? 1.44 : 1.26;
          } else if (e.r.c === 'trunk' || e.r.c === 'primary') {
            capV *= 1.0;
          } else if (e.r.c === 'secondary' || e.r.c === 'tertiary') {
            capV *= 0.82;
          } else if (e.isAlley) {
            capV = Math.min(capV, 5.8);
          } else {
            capV *= 0.64;
          }

          /* 2A. Exact Bumper-to-Bumper Leader Detection in Current Lane */
          for (let j = i + 1; j < L.length && j < i + 10; j++) {
            const o = L[j];
            const oSplit = o.split && splitAllowed;
            if (meSplit) {
              if (oSplit && o.latK * me.latK > 0) { ld = o; break; }
              if (!oSplit && o.s - me.s < 16) capV = Math.min(capV, o.v + 4.2);
            } else if (!oSplit) {
              ld = o; break;
            }
          }
          if (ld) {
            gap = (ld.s - VT[ld.type].rear) - (me.s + P.front);
            dv = me.v - ld.v;
          } else if (me.nx) {
            const tgtLane = mapLane(me, me.nx);
            ld2 = findNextEdgeLeader(me, me.nx, tgtLane);
            if (ld2) {
              gap = (e.pl.L - me.s - P.front) + (ld2.s - VT[ld2.type].rear);
              dv = me.v - ld2.v;
            }
          }

          /* 2B. Traffic Signals (lampu merah adaptif jam sibuk) */
          let atGreenLight = false;
          if (e.light) {
            const st = sigState(e.light.sig, e.light.grp);
            if (st === 'g') atGreenLight = true;
            else {
              const g2 = e.pl.L - (meSplit ? 1.2 : 2.6) - (me.s + P.front);
              if (g2 > -0.6 && g2 < gap && (st === 'r' || g2 > me.v * 1.15)) {
                gap = Math.max(0.08, g2); dv = me.v;
              }
            }
          }

          /* 2C. Zebra Cross Pedestrian Yielding */
          if (e.xws && !isCfdBlock) {
            const stopPad = meSplit ? 1.8 : 3.0;
            for (let xi = 0; xi < e.xws.length; xi++) {
              const xwi = e.xws[xi];
              if (xwi.xw.activePeds > 0) {
                const gXw = xwi.s - stopPad - (me.s + P.front);
                if (gXw > -0.3 && gXw < gap && gXw < 26) { gap = Math.max(0.10, gXw); dv = me.v; }
              }
            }
          }

          /* 2C2. KAI JPL Level Crossing Gate Yielding (Berhenti Rapi di Belakang Palang Pintu KAI!) */
          if (e.jpls && !isCfdBlock) {
            const jplStopPad = meSplit ? 6.8 : 7.6;
            for (let ji = 0; ji < e.jpls.length; ji++) {
              const jpi = e.jpls[ji];
              if (jpi.jpl.closed || jpi.jpl.armAng > 0.14) {
                const gJpl = jpi.s - jplStopPad - (me.s + P.front);
                if (gJpl > -0.5 && gJpl < gap && gJpl < 44) {
                  gap = Math.max(0.06, gJpl); dv = me.v;
                }
              }
            }
          }

          /* 2D. Tap e-Toll Gerbang Tol Jasa Marga */
          if (e.tollGates) {
            for (let gi = 0; gi < e.tollGates.length; gi++) {
              const gDist = e.tollGates[gi] - me.s;
              if (gDist > -2.5 && gDist < 28) {
                const targetV = gDist < 4.5 ? 2.6 : 2.6 + (gDist - 4.5) * 0.36;
                capV = Math.min(capV, targetV);
              }
            }
          }

          /* 2E. Real Cornering / Alley Exit Slowdown */
          if (me.nx && e.pl.L - me.s < 16) {
            if (e.uTurn && me.nx === e.uTurn) capV = Math.min(capV, 3.8);
            else if (e.isAlley && !me.nx.isAlley) capV = Math.min(capV, 4.8);
            else if (me.type === 'container' || me.type === 'bus') capV = Math.min(capV, 8.5);
          }

          /* 2F. TransJakarta Bus Halte Dwell */
          if (me.type === 'bus' && e.stops) {
            if (me.dwell > 0) {
              me.dwell -= eDt; gap = 0.05; dv = me.v;
              if (me.dwell <= 0) { me.servedE = e.i; me.servedS = me.stopS; }
            } else {
              for (let si = 0; si < e.stops.length; si++) {
                const s = e.stops[si];
                if ((me.servedE === e.i && me.servedS === s) || s < me.s - 0.5) continue;
                const g4 = s - (me.s + P.front * 0.5);
                if (g4 < gap) { gap = Math.max(0.05, g4); dv = me.v; }
                if (g4 < P.s0 + 1.8 && me.v < 0.50) { me.dwell = 5.5 + cRush * 3.5; me.stopS = s; }
                break;
              }
            }
          }

          /* 2G. Regional Curbside Ngetem/Drop-off (ONLY lane 0 on multi-lane roads so overtaking lanes flow!) */
          if (!e.isToll && !e.isAlley && !isCfdBlock && li === 0 && e.lanes.length >= 2) {
            if (me.pauseT > 0) {
              me.pauseT -= eDt;
              gap = Math.min(gap, 0.30); dv = me.v;
            } else {
              me.pauseCd = (me.pauseCd || 14) - eDt;
              if (me.pauseCd <= 0 && me.s > 10 && me.s < e.pl.L - 12) {
                const isNgetem = e.zone === 'ta' && (me.type === 'bajaj' || me.type === 'mikro') && R() < 0.22;
                const isDropoff = e.zone === 'hi' && me.type === 'taxi' && R() < 0.09;
                if (isNgetem) { me.pauseT = rr(2.2, 4.0); me.pauseCd = rr(18, 34); }
                else if (isDropoff) { me.pauseT = rr(1.8, 3.0); me.pauseCd = rr(24, 42); }
                else me.pauseCd = rr(12, 24);
              }
            }
          }

          /* 2H. REAL JAKARTA RUSH-HOUR CHOKEPOINT BOTTLENECK ("MACET PANJANG" ORGANIK):
             Hanya aktif di mulut chokepoint nyata saat jam sibuk/padat (cJam > 0.36)!
             Saat Pulang Kerja 17:00-19:30 (cRushPM > 0.30), koridor Tomang -> Jl. Tomang Raya -> Jl. Kyai Caringin ->
             Jl. Balikpapan Raya -> Jl. Suryopranoto -> Harmoni menyempit merayap bumper-to-bumper di semua lajur! */
          if (e.choke > 0 && cJam > 0.36 && !isCfdBlock && !e.bus) {
            const pmActive = e.isPmCorridor && cRushPM > 0.30;
            const mouthLen = pmActive ? 58 : 28;
            const dMouth = e.pl.L - me.s;
            if (dMouth >= 0 && dMouth < mouthLen) {
              const pmMul = 1 + cRushPM * ((e.chokePM || 1.0) - 1.0);
              const chokeStrength = THREE.MathUtils.clamp(((cJam - 0.36) / 0.54) * e.choke * pmMul, 0, 1.15);
              const pulse = 0.5 + 0.5 * Math.sin(simT * (pmActive ? 0.34 : 0.42) + e.i * 1.13 + li * 0.7);
              /* Stop-and-go wave hanya di mulut bottleneck jam sibuk -> menular ke hulu sebagai gelombang macet panjang! */
              const dischargeV = meSplit
                ? (pmActive ? (2.6 + 2.4 * pulse) : (4.2 + 3.4 * pulse))
                : (pmActive
                    ? THREE.MathUtils.lerp(9.2, 0.42 + 1.95 * pulse, Math.min(1, chokeStrength))
                    : THREE.MathUtils.lerp(11.5, 0.85 + 3.2 * pulse, Math.min(1, chokeStrength)));
              capV = Math.min(capV, dischargeV);
            }
          }

          /* 2I. Unsignalized Intersection / Roundabout / Merge Cross-Traffic Conflict Avoidance (ZERO CROSS-CLIPPING!) */
          if (eVis && !atGreenLight && (!e.isToll || /link/.test(e.r.c || '')) && (e.pl.L - me.s < 22 || me.s < 12)) {
            plAtExtInto(e.lanes[li], me.s, _trAt);
            const mx = _trAt[0] + _trAt[3] * (me.lat + (me.laneSlide || 0));
            const mz = _trAt[1] - _trAt[2] * (me.lat + (me.laneSlide || 0));
            const mtx = _trAt[2], mtz = _trAt[3];
            const my = e.yat(Math.max(0, Math.min(e.pl.L, me.s)));
            const look = Math.min(12.5, P.front + 2.6 + me.v * 0.48);
            const prX = mx + mtx * (look * 0.55), prZ = mz + mtz * (look * 0.55);
            const cx0 = Math.floor(prX / SG_CELL), cz0 = Math.floor(prZ / SG_CELL);
            const myPri = e.isToll ? 3 : e.isArtery ? 2 : 1;
            let hitConflict = false;
            if ((me.yieldT || 0) < 3.0) {
              for (let dx = -1; dx <= 1; dx++) {
                for (let dz = -1; dz <= 1; dz++) {
                  let id = SG_HEAD[_sgHash(cx0 + dx, cz0 + dz)];
                  while (id >= 0) {
                    if (SG_EID[id] !== e.i && SG_UID[id] !== me.uid && Math.abs(SG_Y[id] - my) < 2.2) {
                      const rx = SG_X[id] - mx, rz = SG_Z[id] - mz;
                      const fwd = rx * mtx + rz * mtz;
                      const rad = SG_R[id];
                      if (fwd > -0.4 && fwd < look + rad) {
                        const latD = Math.abs(rx * mtz - rz * mtx);
                        const dot = mtx * SG_TX[id] + mtz * SG_TZ[id];
                        /* Hindari konflik dengan arus melintang/menyatu (abaikan arus berlawanan yang terpisah lajur > 2.3 m) */
                        const minLat = dot < -0.75 ? 2.15 : (1.75 + rad * 0.45);
                        if (latD < minLat) {
                          const oPri = SG_PRI[id];
                          const mustYield = (fwd > 0.8) && (oPri > myPri || (oPri === myPri && (fwd > 2.4 || SG_UID[id] < me.uid)));
                          if (mustYield) {
                            const cg = Math.max(0.12, fwd - P.front - rad * 0.72 - 0.65);
                            if (cg < gap) { gap = cg; dv = Math.max(dv, me.v); }
                            hitConflict = true;
                          }
                        }
                      }
                    }
                    id = SG_NEXT[id];
                  }
                }
              }
            }
            if (hitConflict) me.yieldT = (me.yieldT || 0) + eDt;
            else me.yieldT = Math.max(0, (me.yieldT || 0) - eDt * 1.6);
          }

          /* 2K. Rain Slowdown & CFD Evacuation */
          let locR = 0;
          if (hasAnyRain && eVis) {
            e.pl.atInto(Math.max(0, Math.min(e.pl.L, me.s)), _trAt);
            locR = rainAtSafe(_trAt[0], _trAt[1]);
          }
          me.locR = locR;
          const wetSlow = Math.max(locR, wetGlobal * 0.65);
          if (wetSlow > 0.18) capV *= (1 - 0.24 * Math.min(1, wetSlow));
          if (isCfdBlock && me.type !== 'bus') capV = 16.0;

          /* 2L. IDM Acceleration + HARD NON-PENETRATION INVARIANT */
          const oldS = me.s;
          const a = Math.max(-3.2 * P.b, idm(me.v, Math.max(0.08, gap), dv, P, Math.max(0.55, capV)));
          me.brake += ((a < -0.42 || (me.v < 1.8 && gap < 6.0) ? 1 : 0) - me.brake) * Math.min(1, eDt * 8.5);
          me.acc = me.v <= 0 && a < 0 ? 0 : a;
          me.v = Math.max(0, me.v + a * eDt);
          me.s += me.v * eDt;

          /* HARD CLAMP: Secara matematis mustahil me melewati bumper belakang leader ld atau ld2! */
          if (ld) {
            const hardMaxS = ld.s - VT[ld.type].rear - P.front - 0.55;
            if (me.s > hardMaxS) {
              me.s = oldS <= hardMaxS ? hardMaxS : Math.min(oldS, hardMaxS);
              me.v = Math.min(me.v, ld.v * 0.96);
              me.brake = Math.max(me.brake, 0.88);
            }
          } else if (ld2) {
            const hardMaxS2 = e.pl.L + ld2.s - VT[ld2.type].rear - P.front - 0.55;
            if (me.s > hardMaxS2) {
              me.s = Math.min(me.s, hardMaxS2);
              me.v = Math.min(me.v, ld2.v * 0.96);
              me.brake = Math.max(me.brake, 0.88);
            }
          }
          me.sc = 1;

          /* 2M. MOBIL Multi-Lane Changing / Overtaking (sebarkan arus merata & salip kendaraan lambat/berhenti!) */
          me.lcCd = (me.lcCd || 1.2) - eDt;
          if (me.lcCd <= 0 && e.lanes.length >= 2) {
            me.lcCd = rr(0.7, 1.8);
            const newLi = tryLaneChange(me, e, li, gap, capV);
            if (newLi >= 0) {
              const oldOff = e.laneOffs ? e.laneOffs[li] : 0;
              const newOff = e.laneOffs ? e.laneOffs[newLi] : 0;
              me.laneSlide = THREE.MathUtils.clamp((me.laneSlide || 0) + (oldOff - newOff), -4.5, 4.5);
              me.lane = newLi;
              L.splice(i, 1);
              const T = e.veh[newLi];
              T.push(me);
              let k = T.length - 1;
              while (k > 0 && T[k - 1].s > me.s) { T[k] = T[k - 1]; k--; }
              T[k] = me;
            }
          }
        }
      }
    }

    /* 2N) REAL NPC ROAD -> SPBU ENTRY DIVERSION (Mobil, Taksi, Motor & Ojol belok mulus masuk pom bensin!) */
    if (SPBU_DOCKED.length) {
      for (let si = 0; si < SPBU_DOCKED.length; si++) {
        const st = SPBU_DOCKED[si], dock = st.dock;
        if (!dock) continue;
        const e = dock.entryE;
        const L = e.veh[0];
        if (L && L.length) {
          for (let vi = L.length - 1; vi >= 0; vi--) {
            const v = L[vi];
            if (v.spbu || v.fueledCd > 0) continue;
            if (v.type !== 'car' && v.type !== 'taxi' && v.type !== 'moto') continue;
            if (v.s < dock.entryS - 4.2 || v.s > dock.entryS + 4.5) continue;
            if (v._spbuCheckId === st.id) continue;
            v._spbuCheckId = st.id;
            const pEnter = THREE.MathUtils.clamp((0.36 + cJam * 0.28) * st.busyBias, 0.26, 0.78);
            if (R() > pEnter) continue;

            const isMoto = v.type === 'moto';
            let bestLn = null, bestQ = 999;
            const Pv = VT[v.type];
            for (let li = 0; li < st.lanes.length; li++) {
              const ln = st.lanes[li];
              if (ln.isMoto !== isMoto) continue;
              const capQ = Math.min(ln.maxQueue, isMoto ? (2 + Math.round(cJam * 2)) : (2 + Math.round(cJam)));
              if (ln.queue.length >= capQ) continue;
              const tail = ln.queue.length ? ln.queue[ln.queue.length - 1] : null;
              if (tail && tail.spbu.s < Pv.front + VT[tail.type].rear + 3.2) continue;
              if (ln.queue.length < bestQ) { bestQ = ln.queue.length; bestLn = ln; }
            }
            if (!bestLn) continue;

            L.splice(vi, 1);
            if (--e._vehCnt <= 0) { e._vehCnt = 0; _tileRemOcc(e); }
            const initSpd = Math.max(2.6, Math.min(5.8, v.v));
            v.spbu = {
              dock, st, ln: bestLn, s: 0.0, spd: initSpd, phase: 'ENTER',
              fuelT: 0, fuelDur: isMoto ? rr(5.5, 9.5) : rr(8.5, 13.5), waitT: 0,
            };
            v.v = initSpd; v.lat = 0; v.laneSlide = 0; v.jump = 1;
            bestLn.queue.push(v);
            _spbuVehAdd(v);
            _spbuStats.totalEntries++;
          }
        }

        /* 2O) REAL SPBU FORECOURT QUEUING, REFUELING & ROAD MERGE-OUT PHYSICS */
        for (let li = 0; li < st.lanes.length; li++) {
          const ln = st.lanes[li];
          const p = ln._path;
          if (!p) continue;
          ln.fuelingVeh = null;
          for (let qi = 0; qi < ln.queue.length; qi++) {
            const v = ln.queue[qi], sp = v.spbu, Pv = VT[v.type];
            if (!sp) { ln.queue.splice(qi, 1); qi--; continue; }
            const prevSpd = sp.spd;
            const lead = qi > 0 ? ln.queue[qi - 1] : null;
            const maxS = lead
              ? (lead.spbu.s - VT[lead.type].rear - Pv.front - (ln.isMoto ? 0.85 : 1.50))
              : (p.Ltot + 2.5);

            if (sp.phase === 'ENTER') {
              const stopS = Math.min(p.sPump, maxS);
              const rem = stopS - sp.s;
              const cruise = ln.isMoto ? 5.6 : 4.8;
              const tgtV = rem < 7.5 ? Math.max(0.0, Math.min(cruise, rem * 0.72)) : cruise;
              const acc = tgtV > sp.spd ? 2.6 : -4.2;
              sp.spd = Math.max(0, Math.min(cruise, sp.spd + acc * dt));
              if (tgtV > sp.spd && sp.spd > tgtV) sp.spd = tgtV;
              sp.s = Math.min(stopS, sp.s + sp.spd * dt);
              const braking = rem < 4.5 || sp.spd < 0.6;
              v.brake += ((braking ? 1 : 0) - v.brake) * Math.min(1, dt * 7);
              if (p.sPump - sp.s <= 0.22 && (!lead || maxS >= p.sPump - 0.1)) {
                sp.s = p.sPump; sp.spd = 0; sp.phase = 'FUEL'; sp.fuelT = 0;
              }
            } else if (sp.phase === 'FUEL') {
              sp.spd = 0;
              sp.fuelT += dt;
              v.brake += (0.88 - v.brake) * Math.min(1, dt * 6);
              ln.fuelingVeh = v;
              if (sp.fuelT >= sp.fuelDur) { sp.phase = 'EXIT'; sp.waitT = 0; }
            } else {
              /* EXIT phase: accelerate smoothly out of canopy and merge onto dock.exitE.veh[0] */
              const cruise = ln.isMoto ? 6.4 : 5.6;
              const stopLim = Math.min(p.Ltot - 0.2, maxS);
              const remLead = stopLim - sp.s;
              if (sp.s >= p.Ltot - 1.35) {
                const exL = dock.exitE.veh[0];
                let clear = true;
                for (let k = 0; k < exL.length; k++) {
                  const o = exL[k];
                  const minG = Pv.front + VT[o.type].rear + 2.0;
                  if (Math.abs(o.s - dock.exitS) < minG) { clear = false; break; }
                }
                if (clear || sp.waitT > 2.4) {
                  ln.queue.splice(qi, 1); qi--;
                  v.spbu = null;
                  v.e = dock.exitE;
                  v.lane = 0;
                  v.s = Math.max(0.6, Math.min(dock.exitE.pl.L - 1.2, dock.exitS));
                  v.v = Math.max(3.2, sp.spd);
                  v.fueledCd = rr(75, 130);
                  v._spbuCheckId = null;
                  v.lat = v.type === 'moto' ? motoLat(v) : 0;
                  v.laneSlide = 0;
                  v.jump = 1;
                  _spbuVehRemove(v);
                  _edgeAttach(v.e, 0, v);
                  if (v.e._visTick !== simTick && inView(v.e.midX, v.e.midZ, 160)) {
                    v.e._vis = true; v.e._visTick = simTick; _visEdges.push(v.e);
                  }
                  v.nx = chooseNext(v);
                  _spbuStats.totalExits++;
                  continue;
                } else {
                  sp.waitT += dt;
                  sp.spd = Math.max(0, sp.spd - 6.5 * dt);
                  v.brake = Math.min(1, v.brake + dt * 7);
                }
              } else {
                const tgtV = remLead < 5.5 ? Math.max(0, Math.min(cruise, remLead * 0.85)) : cruise;
                sp.spd = Math.max(0, Math.min(cruise, sp.spd + (tgtV > sp.spd ? 2.9 : -4.4) * dt));
                sp.s = Math.min(stopLim, sp.s + sp.spd * dt);
                v.brake += ((tgtV < sp.spd - 0.4 ? 0.9 : 0.0) - v.brake) * Math.min(1, dt * 7);
              }
            }
            v.v = sp.spd;
            v.acc = (sp.spd - prevSpd) / Math.max(0.01, dt);
          }
        }
      }
    }

    /* 3) EDGE TRANSITIONS WITH ENTRY OCCUPANCY GUARD (O(k_visible + k_offslice), ZERO full-VEH scan!) */
    _transQ.length = 0;
    const _collectTrans = (edgeList, stepDt) => {
      for (let ei = 0; ei < edgeList.length; ei++) {
        const e = edgeList[ei];
        const cfdCheck = cCfd > 0.55 && e.cfdClosed;
        const eLen = e.pl.L;
        for (let li = 0; li < e.veh.length; li++) {
          const L = e.veh[li];
          for (let k = 0; k < L.length; k++) {
            const v = L[k];
            if (v._trF === simTick) continue;
            v._trF = simTick;
            if (v.fueledCd > 0) v.fueledCd = Math.max(0, v.fueledCd - stepDt);
            if (v.s >= eLen || (cfdCheck && v.type !== 'bus')) _transQ.push(v);
          }
        }
      }
    };
    _collectTrans(_visEdges, dt);
    _collectTrans(_offEdges, offDt);

    for (let qi = 0; qi < _transQ.length; qi++) {
      const v = _transQ[qi];
      if (v.spbu || v._vehIdx < 0) continue;
      if (cCfd > 0.55 && v.type !== 'bus' && v.e.cfdClosed) {
        plAtExtInto(v.e.lanes[v.lane], v.s, _trAt);
        if (!inView(_trAt[0], _trAt[1], 40) || v.s >= v.e.pl.L - 2) {
          _edgeDetach(v.e, v.lane, v);
          _vehRemove(v);
          continue;
        }
      }
      if (v.s >= v.e.pl.L) {
        if (!v.nx) {
          plAtExtInto(v.e.lanes[v.lane], v.s, _trAt);
          const pastSlab = _trAt[0] < SX0 - 16 || _trAt[0] > SX1 + 16 || _trAt[1] < SZ0 - 16 || _trAt[1] > SZ1 + 16;
          if (pastSlab || v.s >= v.e.pl.L + 26) {
            _edgeDetach(v.e, v.lane, v);
            _vehRemove(v);
          }
          continue;
        }
        const P = VT[v.type];
        const nx = v.nx;
        let chosenLane = mapLane(v, nx);

        /* Pastikan lajur tujuan di nx benar-benar kosong di pintu masuk; jika penuh, cari lajur sebelah yang kosong! */
        const laneFree = (lIdx) => {
          const arr = nx.veh[lIdx];
          const spOk = v.split && canMotoSplit(nx);
          for (let k = 0; k < arr.length; k++) {
            const o = arr[k];
            if (spOk && !(o.split && o.latK * v.latK > 0)) continue;
            if (!spOk && o.split && canMotoSplit(nx)) continue;
            if (o.s - VT[o.type].rear < P.front + 0.55) return false;
          }
          return true;
        };

        if (!laneFree(chosenLane)) {
          let alt = -1;
          const maxL = (v.type === 'container' || v.type === 'truck') ? Math.min(1, nx.lanes.length - 1) : nx.lanes.length - 1;
          for (let l = 0; l <= maxL; l++) {
            if (l !== chosenLane && laneFree(l)) { alt = l; break; }
          }
          if (alt >= 0) {
            chosenLane = alt;
          } else {
            /* Spillback macet sejati: tahan kendaraan di ujung ruas lama, JANGAN tembus ke mobil di depan! */
            v.s = Math.max(0, v.e.pl.L - 0.08);
            v.v = 0;
            v.brake = 1.0;
            continue;
          }
        }

        _edgeDetach(v.e, v.lane, v);
        v.prevE2 = v.prevE; v.prevLane2 = v.prevLane; v.prevL2 = v.prevL;
        v.prevE = v.e; v.prevLane = v.lane; v.prevL = v.e.pl.L;
        v.s = Math.min(Math.max(0.05, v.s - v.e.pl.L), Math.max(0.05, nx.pl.L - 0.5));
        v.e = nx;
        v.lane = chosenLane;
        v.laneSlide = 0;
        if (v.type === 'moto') v.lat = motoLat(v);
        v.jump = 1;
        _edgeAttach(v.e, v.lane, v);
        if (nx._visTick !== simTick && inView(nx.midX, nx.midZ, 160)) {
          nx._vis = true; nx._visTick = simTick; _visEdges.push(nx);
        }
        v.nx = chooseNext(v);
      }
    }

    /* 4) INSTANCE BUFFER UPLOAD + ARTICULATED BUS & 40ft CONTAINER TRAILER RENDER */
    const writeReal = U.uCel.value <= 0.35;
    const duskCascadeOn = ENV.hour >= 17.25 || ENV.hour <= 6.10;
    const beamsOn = duskCascadeOn || U.uNight.value > 0.02 || (ENV.anyRain || 0) > 0.20 || (U.uWet.value > 0.25 && U.uOvercast.value > 0.25);
    const trailsOn = U.uCel.value > 0.02;
    const sprayOn = writeReal && (wetGlobal > 0.22 || U.uRainOn.value > 0.08);
    let nb = 0, nt = 0, nsp = 0, nsh = 0;
    const sDirV = U.uSunDir.value, shDay = (1 - U.uNight.value) * (1 - U.uOvercast.value * 0.55) * THREE.MathUtils.smoothstep(sDirV.y, 0.02, 0.18);
    const shShiftK = shDay * Math.min(1.65, 0.42 / Math.max(0.24, sDirV.y));
    const shOffUX = -sDirV.x * shShiftK, shOffUZ = -sDirV.z * shShiftK;

    for (let i = 0; i < VMESH_KEYS.length; i++) _trCounts[VMESH_KEYS[i]] = 0;
    const counts = _trCounts, M = _trM, Q = _trQ, Y = _trY, Pv = _trP, S = _trS;
    const busDwells = ctx.state.BUS_DWELLS;
    busDwells.length = 0;
    const showBusDecals = writeReal && CAM.cur.zoom >= 0.85;
    const showContDecals = writeReal && CAM.cur.zoom >= 0.75;
    const showFleetDecals = writeReal && CAM.cur.zoom >= 0.85;
    const near = CAM.cur.zoom > 1.2 && dt > 0;
    const slideDecay = Math.exp(-3.4 * dt);

    if (writeReal) {
      fleetLivery.reset();
      for (let i = 0; i < VMESH_KEYS.length; i++) {
        const m = VMESH[VMESH_KEYS[i]], ud = m.userData;
        if (ud.geoLo) { const g = CAM.cur.zoom < 0.85 ? ud.geoLo : ud.geoHi; if (m.geometry !== g) m.geometry = g; }
      }
    }

    _visVehs.length = 0;
    for (let ei = 0; ei < _visEdges.length; ei++) {
      const e = _visEdges[ei];
      for (let li = 0; li < e.veh.length; li++) {
        const L = e.veh[li];
        for (let k = 0; k < L.length; k++) _visVehs.push(L[k]);
      }
    }
    for (let si = 0; si < SPBU_VEH.length; si++) _visVehs.push(SPBU_VEH[si]);

    for (let vi = 0; vi < _visVehs.length; vi++) {
      const v = _visVehs[vi];
      if (v._renF === simTick) continue;
      const wasVisPrev = v._renF === simTick - 1;
      v._renF = simTick;
      if (!wasVisPrev) {
        v.yaw = null; v.hasRp = false; v.ry = null; v.ox = v.oz = 0; v.jump = 0;
      }
      if (v.laneSlide) {
        v.laneSlide *= slideDecay;
        if (Math.abs(v.laneSlide) < 0.015) v.laneSlide = 0;
      }
      let x, z, tx, tz, fySpbu = 0;
      if (v.spbu) {
        fySpbu = evalSpbuPathInto(v.spbu.dock, v.spbu.ln, v.spbu.s, _trAt);
        x = _trAt[0]; z = _trAt[1]; tx = _trAt[2]; tz = _trAt[3];
      } else {
        plAtExtInto(v.e.lanes[v.lane], v.s, _trAt);
        x = _trAt[0]; z = _trAt[1]; tx = _trAt[2]; tz = _trAt[3];
      }
      if (v.type === 'bus') {
        const targetDw = v.dwell > 0 ? 1 : 0;
        v.dwellGlow = (v.dwellGlow || 0) + (targetDw - (v.dwellGlow || 0)) * Math.min(1, Math.max(0.15, dt * 6));
        if (v.dwell > 0) {
          busDwells.push({ x, y: v.e.yat(Math.max(0, Math.min(v.e.pl.L, v.s))), z, tx, tz, dwell: v.dwell, route: v.busRow || 0, id: v.uid });
        }
      }
      if (!inView(x, z, 70)) { v._renF = -1; v.yaw = null; v.hasRp = false; v.ry = null; v.ox = v.oz = 0; v.jump = 0; continue; }

      const yaw = Math.atan2(-tz, tx);
      const latTot = v.spbu ? 0 : (v.lat + (v.laneSlide || 0));
      let px = x + tz * latTot, pz = z - tx * latTot;
      /* Clamp visual spring <= 6.5 m agar tidak melayang menembus lajur sebelah saat perpindahan edge */
      if (v.jump && v.hasRp) {
        v.ox = (v.ox || 0) + v.rpx - (px + (v.ox || 0));
        v.oz = (v.oz || 0) + v.rpz - (pz + (v.oz || 0));
        if (Math.hypot(v.ox, v.oz) > 6.5) v.ox = v.oz = 0;
      }
      v.jump = 0;
      if (v.ox || v.oz) {
        const kd = Math.exp(-(v.v * 0.45 + 1.8) * dt);
        v.ox *= kd; v.oz *= kd;
        if (Math.abs(v.ox) + Math.abs(v.oz) < 0.01) v.ox = v.oz = 0;
        px += v.ox; pz += v.oz;
      }
      v.rpx = px; v.rpz = pz; v.hasRp = true;
      if (v.ry == null) v.ry = yaw;
      else { let dy = yaw - v.ry; dy -= Math.round(dy / 6.2832) * 6.2832; v.ry += dy * Math.min(1, dt * (2.6 + v.v * 0.60)); }

      if (near) {
        let yr = 0;
        if (v.yaw !== null) { let d = yaw - v.yaw; d -= Math.round(d / 6.2832) * 6.2832; yr = THREE.MathUtils.clamp(d / dt, -1.5, 1.5); }
        v.yaw = yaw;
        const moto = v.type === 'moto';
        const isHeavy = v.type === 'bus' || v.type === 'coach' || v.type === 'container' || v.type === 'truck';
        const pT = THREE.MathUtils.clamp(-v.acc * (moto ? 0.006 : isHeavy ? 0.007 : 0.014), -0.045, 0.045);
        const rT = THREE.MathUtils.clamp(yr * v.v * (moto ? -0.09 : 0.011), moto ? -0.48 : -0.055, moto ? 0.48 : 0.055);
        const kS = moto ? 40 : 22, kD = moto ? 11 : 6.5;
        v.pv += (kS * (pT - v.pit) - kD * v.pv) * dt; v.pit += v.pv * dt;
        v.rv += (kS * (rT - v.rol) - kD * v.rv) * dt; v.rol += v.rv * dt;
      }

      const needTrail = trailsOn && v.v > 2.0 && nt < BEAM_MAX;
      const needBeam = beamsOn && nb < BEAM_MAX;
      if (!writeReal && !needBeam && !needTrail) continue;

      const meshKey = v.type === 'container' ? 'semiCab' : (v.sub || v.type);
      const im = VMESH[meshKey];
      let k = -1;
      if (writeReal) {
        if (counts[meshKey] >= im.instanceMatrix.count) continue;
        k = counts[meshKey]++;
      }

      const sClamp = v.spbu ? 0 : Math.max(0, Math.min(v.e.pl.L, v.s));
      const roadSlope = (!v.spbu && v.e.rd.yfn) ? THREE.MathUtils.clamp(Math.atan2(v.e.yat(Math.min(v.e.pl.L, sClamp + 1.5)) - v.e.yat(Math.max(0, sClamp - 1.5)), 3.0), -0.22, 0.22) : 0;
      _qa.setFromAxisAngle(Y, v.ry); _qb.setFromAxisAngle(_zA, v.pit + roadSlope); _qc.setFromAxisAngle(_xA, v.rol);
      Q.copy(_qa).multiply(_qb).multiply(_qc);
      const fy = v.spbu ? fySpbu : v.e.yat(sClamp);
      const vLocR = (hasAnyRain && (writeReal || needBeam)) ? rainAtSafe(px, pz) : 0;

      if (writeReal) {
        Pv.set(px, fy, pz); S.setScalar(1);
        const drawCol = (v.type === 'moto' && vLocR > 0.16 && v.rainCol) ? v.rainCol : v.col;
        M.compose(Pv, Q, S); im.setMatrixAt(k, M); im.setColorAt(k, drawCol); im.geometry.attributes.aBrake.array[k] = v.brake;
        if (v.type === 'bus' && showBusDecals) tjLivery.updateBusFront(k, M, v.busRow || 0, v.dwellGlow || 0);
        if (showFleetDecals && v.fleetRow >= 0) fleetLivery.push(meshKey, M, v.fleetRow);
        if (nsh < VEH_SH_MAX) {
          const sd = VEH_SH_DIM[meshKey] || VEH_SH_DIM.car;
          _qa.setFromAxisAngle(Y, v.ry); _qa.multiply(_qb);
          BP.set(px + shOffUX * sd[2] * 0.45, fy + 0.032, pz + shOffUZ * sd[2] * 0.45);
          BS.set(sd[0] * (1 + shDay * 0.10), 1, sd[1] * (1 + shDay * 0.10));
          BM.compose(BP, _qa, BS); vehShadowMesh.setMatrixAt(nsh++, BM);
        }
      }

      let tailX = px, tailY = fy, tailZ = pz, tailTx = tx, tailTz = tz;
      if (v.type === 'bus') {
        const ry2 = sampleArticulated(v, 9.8, _trAt2);
        const rx = _trAt2[0], rz = _trAt2[1], rtx = _trAt2[2], rtz = _trAt2[3];
        if (writeReal && counts.busR < VMESH.busR.instanceMatrix.count) {
          const kr = counts.busR++, imR = VMESH.busR;
          _qa.setFromAxisAngle(Y, Math.atan2(-rtz, rtx)); _qa.multiply(_qb);
          Pv.set(rx, ry2, rz); S.setScalar(1); M.compose(Pv, _qa, S);
          imR.setMatrixAt(kr, M); imR.setColorAt(kr, v.col); imR.geometry.attributes.aBrake.array[kr] = v.brake;
          if (showBusDecals) tjLivery.updateBusRear(kr, M, v.busRow || 0, v.dwellGlow || 0);
          if (nsh < VEH_SH_MAX) {
            const sd = VEH_SH_DIM.busR;
            BP.set(rx + shOffUX * sd[2] * 0.45, ry2 + 0.032, rz + shOffUZ * sd[2] * 0.45);
            BS.set(sd[0] * (1 + shDay * 0.10), 1, sd[1] * (1 + shDay * 0.10));
            BM.compose(BP, _qa, BS); vehShadowMesh.setMatrixAt(nsh++, BM);
          }
          /* Dynamic midpoint 7-pleat accordion articulation bellows bridging bus rear (-4.62) to busR front (+4.48) — ZERO gap even on sharp turns! */
          if (counts.busJoint < VMESH.busJoint.instanceMatrix.count) {
            const kj = counts.busJoint++, imJ = VMESH.busJoint;
            const fTx = Math.cos(v.ry), fTz = -Math.sin(v.ry);
            const fRearX = px - fTx * 4.62, fRearZ = pz - fTz * 4.62;
            const rFrontX = rx + rtx * 4.48, rFrontZ = rz + rtz * 4.48;
            const jdx = fRearX - rFrontX, jdz = fRearZ - rFrontZ;
            const jLen = Math.hypot(jdx, jdz);
            _qa.setFromAxisAngle(Y, jLen > 0.05 ? Math.atan2(-jdz, jdx) : v.ry);
            _qa.multiply(_qb);
            Pv.set((fRearX + rFrontX) * 0.5, (fy + ry2) * 0.5, (fRearZ + rFrontZ) * 0.5);
            S.set(Math.max(0.36, Math.min(2.2, jLen + 0.30)), 1, 1);
            M.compose(Pv, _qa, S);
            imJ.setMatrixAt(kj, M); imJ.setColorAt(kj, v.col); imJ.geometry.attributes.aBrake.array[kj] = 0;
          }
        }
        tailX = rx; tailY = ry2; tailZ = rz; tailTx = rtx; tailTz = rtz;
      } else if (v.type === 'container') {
        /* 40ft ISO Container Semi-Trailer trailing smoothly along v.e / v.prevE / v.prevE2! */
        const ry2 = sampleArticulated(v, 8.35, _trAt2);
        const rx = _trAt2[0] + _trAt2[3] * (v.laneSlide || 0) * 0.65;
        const rz = _trAt2[1] - _trAt2[2] * (v.laneSlide || 0) * 0.65;
        const rtx = _trAt2[2], rtz = _trAt2[3];
        if (writeReal && counts.semiTrailer < VMESH.semiTrailer.instanceMatrix.count) {
          const kr = counts.semiTrailer++, imR = VMESH.semiTrailer;
          _qa.setFromAxisAngle(Y, Math.atan2(-rtz, rtx)); _qa.multiply(_qb);
          Pv.set(rx, ry2, rz); S.setScalar(1); M.compose(Pv, _qa, S);
          imR.setMatrixAt(kr, M); imR.setColorAt(kr, v.trailerCol || CONTAINER_PALETTE[0]); imR.geometry.attributes.aBrake.array[kr] = v.brake;
          if (showContDecals) contLivery.updateTrailer(kr, M, v.contRow || 0);
          if (nsh < VEH_SH_MAX) {
            const sd = VEH_SH_DIM.semiTrailer;
            BP.set(rx + shOffUX * sd[2] * 0.45, ry2 + 0.032, rz + shOffUZ * sd[2] * 0.45);
            BS.set(sd[0] * (1 + shDay * 0.10), 1, sd[1] * (1 + shDay * 0.10));
            BM.compose(BP, _qa, BS); vehShadowMesh.setMatrixAt(nsh++, BM);
          }
        }
        tailX = rx; tailY = ry2; tailZ = rz; tailTx = rtx; tailTz = rtz;
      }

      if (sprayOn && nsp < SPRAY_MAX && v.type !== 'moto' && v.v > 3.0 && (vLocR > 0.14 || wetGlobal > 0.30)) {
        const spLen = THREE.MathUtils.clamp(v.v * 0.62, 2.2, 7.2);
        const spWid = (v.type === 'bus' || v.type === 'coach' || v.type === 'truck' || v.type === 'container') ? 2.9 : v.type === 'boxvan' ? 2.3 : 2.1;
        const spOff = v.type === 'container' ? 6.1 : v.type === 'coach' ? 5.6 : v.type === 'bus' ? 4.4 : v.type === 'truck' ? 4.0 : v.type === 'boxvan' ? 2.5 : 2.0;
        _qa.setFromAxisAngle(Y, Math.atan2(-tailTz, tailTx));
        BP.set(tailX - tailTx * (spOff + spLen * 0.45), tailY + 0.34, tailZ - tailTz * (spOff + spLen * 0.45));
        BS.set(spLen, 1, spWid); BM.compose(BP, _qa, BS); sprayMesh.setMatrixAt(nsp++, BM);
      }

      if (needBeam && (duskCascadeOn || U.uNight.value > 0.02 || vLocR > 0.16 || (U.uWet.value > 0.25 && U.uOvercast.value > 0.25))) {
        const fTx = Math.cos(v.ry), fTz = -Math.sin(v.ry);
        const isHeavy = v.type === 'bus' || v.type === 'coach' || v.type === 'truck' || v.type === 'container';
        const bLen = (isHeavy ? 21 : v.type === 'moto' ? 11.5 : 17.5);
        const bWid = (isHeavy ? 7.6 : v.type === 'moto' ? 3.8 : 6.6);
        const hOff = (v.type === 'coach' ? 5.6 : v.type === 'bus' ? 4.8 : v.type === 'container' ? 2.9 : v.type === 'truck' ? 3.6 : v.type === 'boxvan' ? 2.4 : v.type === 'moto' ? 0.9 : 2.1);
        BP.set(px + fTx * (hOff + bLen * 0.5), fy + 0.08, pz + fTz * (hOff + bLen * 0.5)); BS.set(bLen, 1, bWid); BM.compose(BP, Q, BS); headBeams.setMatrixAt(nb, BM);
        const tOff = (v.type === 'container' ? 6.1 : v.type === 'coach' ? 5.6 : v.type === 'bus' ? 4.6 : v.type === 'truck' ? 3.9 : v.type === 'boxvan' ? 2.5 : v.type === 'moto' ? 0.9 : 2.1);
        const tLen = (isHeavy ? 6.4 : v.type === 'moto' ? 3.8 : 5.2) * (1 + v.brake * 0.68 + U.uWet.value * 0.55);
        const tWid = (isHeavy ? 3.9 : v.type === 'moto' ? 2.1 : 3.2) * (1 + v.brake * 0.35);
        _qa.setFromAxisAngle(Y, Math.atan2(-tailTz, tailTx)); _qa.multiply(_qb);
        BP.set(tailX - tailTx * (tOff + tLen * 0.5), tailY + 0.07, tailZ - tailTz * (tOff + tLen * 0.5)); BS.set(tLen, 1, tWid); BM.compose(BP, _qa, BS); tailBeams.setMatrixAt(nb, BM);
        tailBrakeAttr.array[nb++] = v.brake;
      }

      if (needTrail) {
        const tLen = Math.min(18, Math.max(3.0, v.v * (U.uNight.value > 0.35 ? 1.45 : 1.05)));
        const tWid = ((v.type === 'bus' || v.type === 'coach' || v.type === 'truck' || v.type === 'container') ? 2.4 : v.type === 'moto' ? 0.85 : 1.65);
        const hOff = (v.type === 'container' ? 6.2 : v.type === 'coach' ? 5.6 : v.type === 'bus' ? 5.2 : v.type === 'truck' ? 4.0 : v.type === 'boxvan' ? 2.5 : v.type === 'moto' ? 1.0 : 2.2);
        BP.set(tailX - tailTx * (hOff + tLen * 0.5), tailY + (v.type === 'moto' ? 0.55 : 0.72), tailZ - tailTz * (hOff + tLen * 0.5));
        BS.set(tLen, 1, tWid); BM.compose(BP, Q, BS); animeTrails.setMatrixAt(nt++, BM);
      }
    }

    const bCnt = beamsOn ? nb : 0;
    headBeams.count = tailBeams.count = bCnt;
    headBeams.visible = tailBeams.visible = bCnt > 0;
    if (bCnt > 0) { _uploadRange(headBeams.instanceMatrix, bCnt); _uploadRange(tailBeams.instanceMatrix, bCnt); _uploadRange(tailBrakeAttr, bCnt); }
    sprayMesh.visible = sprayOn && nsp > 0; sprayMesh.count = sprayOn ? nsp : 0; if (sprayMesh.visible) _uploadRange(sprayMesh.instanceMatrix, nsp);
    vehShadowMesh.visible = writeReal && nsh > 0; vehShadowMesh.count = writeReal ? nsh : 0; if (vehShadowMesh.visible) _uploadRange(vehShadowMesh.instanceMatrix, nsh);
    animeTrails.visible = trailsOn && nt > 0; animeTrails.count = trailsOn ? nt : 0; if (animeTrails.visible) _uploadRange(animeTrails.instanceMatrix, nt);
    if (writeReal) {
      for (let i = 0; i < VMESH_KEYS.length; i++) {
        const t = VMESH_KEYS[i], im = VMESH[t], c = counts[t] || 0;
        im.count = c;
        if (c > 0) {
          _uploadRange(im.instanceMatrix, c);
          if (im.instanceColor) _uploadRange(im.instanceColor, c);
          _uploadRange(im.geometry.attributes.aBrake, c);
        }
      }
    }
    tjLivery.finalize(counts.bus, counts.busR, showBusDecals);
    contLivery.finalize(counts.semiTrailer, showContDecals);
    fleetLivery.finalize(showFleetDecals);
    return VEH.length;
  }

  // Garis henti di depan lampu merah (chunk 840 m agar tidak memecah ratusan draw call mikro!)
  {
    const Bs = new Buckets();
    const stopChunkKey = (x, z) => Math.floor((x - SX0) / 840) + ',' + Math.floor((z - SZ0) / 840);
    for (const e of EDGES) {
      if (!e.light || e.pl.L < 7.5) continue;
      const two = !e.r.o, half = two ? e.r.w * 0.5 : e.r.w, off = two ? e.r.w * 0.25 : 0;
      const a = e.pl.at(Math.max(0.4, e.pl.L - 3.5)), b = e.pl.at(Math.max(0.9, e.pl.L - 3.0));
      const pl = new PL([[a[0] + a[3] * off, a[1] - a[2] * off], [b[0] + b[3] * off, b[1] - b[2] * off]]);
      Bs.add(stopChunkKey(a[0], a[1]), ribbon(pl, Math.max(1.2, half - 0.4), e.rd.y0 + 0.07, [half, 1, 0], [pl.L, 0], -1));
    }
    Bs.flush(groundMat(11));
  }

  window.__tollTrafficAudit = () => {
    const ids = new Set(['w509530222', 'w509530221', 'w406822995', 'w406822996', 'w406822997', 'w406822998', 'w828989547', 'w320156377', 'w164124676', 'w844134210']);
    let merak = 0, gtTomang = 0, allGates = 0, overlapCount = 0;
    const byRegion = { jakpus: 0, jakbar: 0, jaksel: 0 };
    const byType = {};
    const bySub = {};
    let avgFreeV = 0, freeN = 0, brakingN = 0;
    let pmVeh = 0, pmBraking = 0, pmVSum = 0, spbuIn = 0, spbuFuel = 0;
    for (let i = 0; i < VEH.length; i++) {
      const v = VEH[i], e = v.e;
      if (v.spbu) { spbuIn++; if (v.spbu.phase === 'FUEL') spbuFuel++; continue; }
      if (ids.has(e.r.id)) merak++;
      if (e.r.id === 'w828989547' || e.r.id === 'w320156377' || e.r.id === 'w164124676') gtTomang++;
      if (e.tollGates) allGates++;
      if (e.isPmCorridor && !e.isToll) { pmVeh++; pmVSum += v.v; if (v.brake > 0.45 || v.v < 2.2) pmBraking++; }
      byRegion[e.reg] = (byRegion[e.reg] || 0) + 1;
      byType[v.type] = (byType[v.type] || 0) + 1;
      bySub[v.sub || v.type] = (bySub[v.sub || v.type] || 0) + 1;
      if (v.brake > 0.5) brakingN++;
      if (v.v > 4) { avgFreeV += v.v; freeN++; }
    }
    for (let ei = 0; ei < EDGES.length; ei++) {
      const e = EDGES[ei];
      for (let li = 0; li < e.veh.length; li++) {
        const L = e.veh[li];
        for (let i = 0; i < L.length - 1; i++) {
          const a = L[i], b = L[i + 1];
          if ((a.split || b.split) && canMotoSplit(e)) continue;
          const gap = (b.s - VT[b.type].rear) - (a.s + VT[a.type].front);
          if (gap < -0.15) overlapCount++;
        }
      }
    }
    return {
      totalVeh: VEH.length, tollEntries: TOLL_ENTRY_E.length, boundGateEdges: TOLL_GATE_EDGE_SET.size,
      merak, gtTomang, allGates, containers: byType.container || 0,
      byRegion, byType, bySub, overlapCount, brakingN,
      avgMovingKmh: freeN ? +(avgFreeV / freeN * 3.6).toFixed(1) : 0,
      jamK: +CITY_SCHED.jamK.toFixed(2), rush: +CITY_SCHED.rush.toFixed(2),
      rushPM: +CITY_SCHED.rushPM.toFixed(2), pulangKerja: +CITY_SCHED.pulangKerja.toFixed(2),
      pmCorridor: {
        veh: pmVeh,
        braking: pmBraking,
        avgKmh: pmVeh ? +(pmVSum / pmVeh * 3.6).toFixed(1) : 0,
      },
      spbu: {
        dockedStations: _spbuStats.dockedStations,
        activeInSpbu: spbuIn,
        liveFueling: spbuFuel,
        totalEntries: _spbuStats.totalEntries,
        totalExits: _spbuStats.totalExits,
      },
    };
  };

  /* Optional query-gated live telemetry panel (?trafficAudit=1): zero cost for normal users! */
  if (typeof location !== 'undefined' && /[?&]trafficAudit=1/.test(location.search)) {
    const box = document.createElement('div');
    box.id = 'trafficAuditBox';
    box.style.cssText = 'position:fixed;top:56px;right:12px;z-index:9999;background:rgba(10,14,20,0.88);color:#d7f5e3;font:11px/1.35 monospace;padding:8px 10px;border-radius:6px;max-width:360px;pointer-events:auto;';
    const jumpCam = (x, z, zoom = 3.2) => {
      if (!ctx.CAM) return;
      Object.assign(ctx.CAM.goal, { x, z, zoom });
      Object.assign(ctx.CAM.cur, { x, z, zoom });
      if (ctx.CAM.vel) for (const k in ctx.CAM.vel) ctx.CAM.vel[k] = 0;
    };
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;';
    const mkBtn = (id, label, bg, fn) => {
      const b = document.createElement('button');
      b.id = id; b.textContent = label;
      b.style.cssText = `padding:3px 6px;background:${bg};color:#fff;border:none;border-radius:4px;cursor:pointer;font:700 10px sans-serif;`;
      b.onclick = fn;
      btnRow.appendChild(b);
    };
    mkBtn('focusCswBtn', 'CSW Hub', '#b81c74', () => jumpCam(-3221, 6215, 3.6));
    mkBtn('focusBundaranSnyBtn', 'Bundaran Sny', '#c86a1e', () => jumpCam(-3114, 5056, 2.7));
    mkBtn('focusTribecaBtn', 'Tribeca Park', '#1b8a4e', () => jumpCam(-4108, -700, 3.1));
    mkBtn('focusGsaBlvdBtn', 'CP / GSA Blvd', '#266d5e', () => jumpCam(-4175, -738, 2.05));
    mkBtn('focusPullmanBtn', 'Pullman CP', '#1d566b', () => jumpCam(-4154, -602, 2.7));
    mkBtn('focusMediteraniaBtn', 'Mediterania All', '#9e3e2c', () => jumpCam(-4308, -875, 1.38));
    mkBtn('focusPlazaSenayanBtn', 'Plaza Senayan', '#168d96', () => jumpCam(-3178, 4638, 2.75));
    mkBtn('focusSenayanCityBtn', 'Senayan City', '#594296', () => jumpCam(-3312, 4862, 2.25));
    mkBtn('focusSenayanGolfBtn', 'Senayan Golf', '#276b3b', () => jumpCam(-3410, 4440, 1.35));
    mkBtn('focusFairmontBtn', 'Fairmont/GBK', '#7d5a32', () => jumpCam(-3100, 4195, 2.2));
    mkBtn('focusSenayanWideBtn', 'Senayan All', '#1e4f68', () => jumpCam(-3285, 4495, 1.08));
    mkBtn('toggleAuditBodyBtn', 'Hide', '#444b54', () => {
      const hidden = pre.style.display === 'none';
      pre.style.display = hidden ? 'block' : 'none';
      document.getElementById('toggleAuditBodyBtn').textContent = hidden ? 'Hide' : 'Show';
    });
    mkBtn('focusLrtBtn', 'LRT Longspan', '#cc1c24', () => {
      const ra = window.__railAudit?.();
      const t = ra?.trains?.find(x => x.svc === 'lrt' && x.z > 4400) || ra?.trains?.find(x => x.svc === 'lrt');
      jumpCam(t ? t.x : 180, t ? t.z : 5600, 3.0);
    });
    mkBtn('focusLrtStnBtn', 'LRT Dukuh Atas', '#9c1820', () => jumpCam(-209, 2348, 3.4));
    mkBtn('focusBniBtn', 'BNI City / Sudirman', '#133163', () => jumpCam(-640, 2035, 3.0));
    mkBtn('focusJplBtn', 'Active JPL', '#c97a10', () => {
      const ra = window.__railAudit?.();
      const closed = ra?.jplList?.find(j => j.closed);
      jumpCam(closed ? closed.x : -2894, closed ? closed.z : 2234, 4.4);
    });
    mkBtn('focusMrtBtn', 'MRT Ramp / Blok M', '#0b4c8c', () => jumpCam(-3210, 5660, 3.4));
    mkBtn('focusContainerBtn', 'Container', '#007A3D', () => {
      const c = VEH.find(v => v.type === 'container' && v.e.isToll && v.s > 12) || VEH.find(v => v.type === 'container');
      if (c) { plAtExtInto(c.e.lanes[c.lane], c.s, _trAt); jumpCam(_trAt[0], _trAt[1], 4.5); }
    });
    const pre = document.createElement('pre');
    pre.id = 'trafficAuditPre';
    pre.style.cssText = 'margin:0;white-space:pre-wrap;word-break:break-word;max-height:320px;overflow:auto;';
    box.appendChild(btnRow);
    box.appendChild(pre);
    document.body.appendChild(box);
    setInterval(() => {
      try {
        const ta = window.__tollTrafficAudit ? window.__tollTrafficAudit() : null;
        const na = window.__npcAudit ? window.__npcAudit() : null;
        const ra = window.__railAudit ? window.__railAudit() : null;
        const railCompact = ra ? {
          corridors: ra.corridors.map(c => `${c.name}(${c.lenM}m)`),
          totalTrains: ra.totalTrains,
          activeByService: ra.activeByService,
          stations: ra.stations,
          jplCount: ra.jplCount,
          jplClosed: ra.jplClosed,
          jplList: ra.jplList,
        } : null;
        pre.textContent = JSON.stringify({ rail: railCompact, traffic: ta, npc: na }, null, 1);
      } catch (_) {}
    }, 1200);
  }

  Object.assign(ctx, {
    BUS_E, CFD_EDGES, CITY_SCHED, DRIVE, DRIVE_E, EDGES, EDGE_TILES, EDGE_TILE_SZ, OJOL, SIGNALS, SIGP, SLAB_CLIP, VEH, VGEO, VIEW, VMESH, _isThamrinSudirman, _xA, beamGeo, canUseEdge, inView, nkey, rainAtSafe, sigState, sprayMesh, stepTraffic, updView, vehMat
  });
}
