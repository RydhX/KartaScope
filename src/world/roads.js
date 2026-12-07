import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attachCpuDropOnUpload } from './tile-stream-manager.js';

export async function initRoads(ctx) {
  const {
    Buckets, DX, GB, PICK, PL, Qd, REC, SX0, SX1, SZ0, SZ1, WATER_MESHES, addFeat, buildingMat, chunkKey, colorize, groundAttrs, groundMat, loaderSet, patch, pts2, rep, ribbon, scene, tick0, waterMat
  } = ctx;
const CH_ROAD = 840, roadChunkKey = (x, z) => Math.floor((x - SX0) / CH_ROAD) + ',' + Math.floor((z - SZ0) / CH_ROAD);
loaderSet('Jalan dan trotoar…', 0.26); await tick0();
/* tangga elevasi ketat anti z-fighting (jarak vertikal lebar ≥3-5 cm antar kelas + stagger prima 41 tingkat):
   lahan ≤0,15 < bantaran 0,155 < air 0,175 < trotoar disk 0,205 < trotoar 0,222..0,246 < pejalan kaki 0,265 < gang 0,305..0,32 < lokal 0,355..0,425 < sekunder 0,46..0,48 < arteri 0,515..0,54 < busway 0,585 < zebra cross 0,62+ */
const ROADCLS = { motorway: [0.572, 6, 'Jalan Tol'], motorway_link: [0.552, 5, 'Ramp Jalan Tol'], trunk: [0.532, 6, 'Jalan arteri utama'], trunk_link: [0.510, 5, 'Penghubung arteri'], primary: [0.488, 6, 'Jalan arteri'], primary_link: [0.466, 5, 'Penghubung arteri'], secondary: [0.444, 5, 'Jalan kolektor'], secondary_link: [0.422, 5, 'Penghubung kolektor'], tertiary: [0.400, 4, 'Jalan lokal'], tertiary_link: [0.380, 4, 'Penghubung lokal'],
  residential: [0.360, 3, 'Jalan permukiman'], unclassified: [0.340, 3, 'Jalan lingkungan'], living_street: [0.320, 2, 'Gang / jalan lingkungan'], service: [0.302, 2, 'Jalan akses'], busway: [0.592, 5, 'Jalur TransJakarta'],
  pedestrian: [0.286, 0, 'Area pejalan kaki'], cycleway: [0.278, 0, 'Jalur sepeda'], steps: [0.270, 0, 'Tangga'], footway: [0.262, 0, 'Jalur pejalan kaki'], path: [0.252, 0, 'Jalan setapak'] };
const SIDEWALK = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'primary_link', 'secondary_link']);
const ROAD_JN = new Map(); /* simpul simpang (diisi di blok aspal simpang, dibaca lagi oleh filter lampu PJU di blok terpisah) */
const ROADS = [], LAMPS = [], PIERS = [], JPO_CLEAR = [], KALI_PARAPETS = [], TOMANG_PARAPETS = [], BUSWAY_MCB = [], FLY_DECKS = [], RAMP = 45;
const TOMANG_UP_IDS = new Set(['w762108343', 'w164123508', 'w560008525', 'w164123498']);
const TOMANG_UP_GORE_ID = 'w164123499';
const TOMANG_UP_BUSWAY_ID = 'w722458805';
const TOMANG_UP_DATA = {};
const SCBD_UP_DATA = {};
const SCBD_UP_SLIP_IDS = new Set(['w22094392', 'w28197433', 'w28197304', 'w458015977']);
const TOMANG_BRANDED_PIER_IDS = new Set(['w320149214', 'w320149211', 'w560008527']);
/* 3D elevation-aware parallel-flyover detector (spatial-hashed 48m grid + |ySelf - yOther| < 2.2m!) */
const FLY_GRID = new Map(), FG_CELL = 48;
const indexFlyDeck = fs => {
  const p = fs.pl.p, pad = fs.hw + 2;
  for (let j = 0; j < p.length - 1; j++) {
    const a = p[j], b = p[j + 1];
    const x0 = Math.floor((Math.min(a[0], b[0]) - pad) / FG_CELL), x1 = Math.floor((Math.max(a[0], b[0]) + pad) / FG_CELL);
    const z0 = Math.floor((Math.min(a[1], b[1]) - pad) / FG_CELL), z1 = Math.floor((Math.max(a[1], b[1]) + pad) / FG_CELL);
    const seg = [a[0], a[1], b[0], b[1], fs.pl.c[j], fs.pl.c[j + 1], fs.hw, fs.id, fs.yfn];
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = gx + ',' + gz; let arr = FLY_GRID.get(k); if (!arr) { arr = []; FLY_GRID.set(k, arr); } arr.push(seg);
    }
  }
};
const nearParallelFly3D = (mx, mz, my, selfId) => {
  const gx = Math.floor(mx / FG_CELL), gz = Math.floor(mz / FG_CELL);
  const arr = FLY_GRID.get(gx + ',' + gz);
  if (!arr) return false;
  for (let i = 0; i < arr.length; i++) {
    const s = arr[i]; if (s[7] === selfId) continue;
    const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
    const u = Math.max(0, Math.min(1, ((mx - s[0]) * dx + (mz - s[1]) * dz) / l2));
    if (Math.hypot(s[0] + dx * u - mx, s[1] + dz * u - mz) < s[6] - 0.15) {
      const yOther = s[8](s[4] + (s[5] - s[4]) * u);
      if (Math.abs(yOther - my) < 1.15) return true;
    }
  }
  return false;
};
/* Seluruh 4 lajur sejajar Jembatan Tomang Raya (2 lajur utama + 2 lajur busway tengah) menyatu sebagai 1 lengkung cembung seamless TANPA pembatas/dinding di tengah! */
const TOMANG_BRIDGE_IDS = new Set(['w28225267', 'w28225269', 'w1239781890', 'w493606858']);
const TOMANG_OUTER_IDS = new Set(['w28225267', 'w28225269']);
/* Jembatan Overpass Jl. Jenderal Sudirman & TransJakarta Koridor 1 di atas Rel KRL Stasiun Sudirman / Dukuh Atas / Terowongan Kendal (+6.8 m seamless!) */
const SUDIRMAN_BRIDGE_IDS = new Set(['w11591853', 'w692808096', 'w453253825', 'w485764788', 'w1214084112']);
const SUDIRMAN_OUTER_IDS = new Set(['w11591853', 'w692808096', 'w453253825']);
/* Jalan Tol Jakarta–Merak (Tomang – Kemanggisan – Tanjung Duren – Kebon Jeruk):
   Tanggul elevated +4.65 m di atas Jl. Arjuna Utara & Jl. Arjuna Selatan (melintasi Terowongan Underpass Tanjung Duren Selatan w406822994 secara bebas tabrakan!),
   lalu melandai mulus (C1 smoothstep) di w406822995 & w406822997 menuju Simpang Susun Tomang! */
const TOL_MERAK_IDS = new Set(['w406822995', 'w406822996', 'w406822997', 'w406822998', 'w509530221', 'w509530222']);
const TOL_MERAK_HIGH_IDS = new Set(['w406822996', 'w406822998', 'w509530221', 'w509530222']);
const TOL_MERAK_UNDERPASS_ID = 'w406822994';
/* Koridor 13 Elevated Busway Skyway (Tendean – CSW – Ciledug): 2-arah mulus di badan utama, 1-arah ramping mengapit Halte CSW 1 & ramp akses Trunojoyo / Wolter Monginsidi! */
const KOR13_MAIN_TWOWAY = new Set(['w475879142', 'w475879140', 'w475879138', 'w1249875199', 'w1249875197', 'w475879136', 'w475879134', 'w512158852', 'w678149041']);
const KOR13_SPLIT_ONEWAY = new Set(['w475879139', 'w985965765', 'w475879141', 'w722441297', 'w475879135', 'w985965764', 'w475879137', 'w985965762', 'w760210690', 'w760209693', 'w760209694']);
/* Footway/steps layang mikro OSM di dalam kompleks CSW & MRT ASEAN (sudah dibangun utuh sebagai arsitektur skybridge CSW & eskalator di blokm-csw-mbloc.js -> hapus bilah abu-abu mentah!) */
const CSW_SUPPRESS_FOOT_IDS = new Set([
  'w991825611', 'w1068811814', 'w1068811816', 'w1068811819', 'w1068811820', 'w1068811823', 'w1068811824',
  'w1068811825', 'w1068811827', 'w1068811828', 'w1225902143', 'w1225902145', 'w1225902146', 'w1225902147',
  'w1225902148', 'w1225902149', 'w1225902151', 'w1225902152', 'w1225902153', 'w1225902154', 'w1225902155',
  'w1225902156', 'w1225902157', 'w1225902158', 'w1225902162', 'w1299039815', 'w1299039823',
  'w1558807238', /* 2 m OSM connector stub di atas atap Halte M.H. Thamrin (bukan JPO terpisah) */
  'w1466121936', /* Skybridge IIFC BSI Tower <-> Menara Danareksa di atas Jl. H. Agus Salim (dibangun utuh sebagai skybridge kaca arsitektural di monas-south-ring.js!) */
]);
/* Harmonisasi lebar Tol Jakarta–Merak & frontage roads Jl. Arjuna Utara (w30177600) + Jl. Arjuna Selatan (w509530226) SEBELUM solver jembatan & trafik! */
for (const r of REC.r) {
  if (TOL_MERAK_IDS.has(r.id)) { r.w = 9.6; r.ln = 3; r.y = 4.08; r.bk = 'tol_merak'; }
  /* JPO Sarinah / Halte M.H. Thamrin (w1514023979): luruskan kait 90° barat yang menabrak dinding selatan Bawaslu RI (z=462)
     menjadi bentang E-W bersih melintasi tengah celah Bawaslu–Menara Topas ke Plaza Sarinah! */
  if (r.id === 'w1514023979') {
    r.p = [
      Math.round(-519.6 / Qd), Math.round(467.8 / Qd),
      Math.round(-497.5 / Qd), Math.round(468.8 / Qd),
      Math.round(-474.8 / Qd), Math.round(470.0 / Qd),
    ];
    r.w = 3.2;
  }
  /* Harmonisasi ramp & plaza Gerbang Tol Tomang: 2 lajur aktif presisi (4.10 m/lajur) sejajar tengah Gardu 03 & Gardu 04 -> nol mobil nembus pulau tol! */
  if (r.id === 'w828989547') { r.w = 8.2; r.ln = 2; }
  else if (r.id === 'w164124676' || r.id === 'w844134210') { r.w = 7.8; r.ln = 2; }
  /* Harmonisasi 10 ruas Gerbang Tol Dalam Kota (2-bay: 8.0m/2ln -> lajur ±2.0m; 3-bay: 11.4m/3ln -> lajur -3.8/0/+3.8m) agar kendaraan meluncur tepat tengah gardu tanpa menyerempet pulau beton! */
  else if (r.id === 'w480613378' || r.id === 'w685779893' || r.id === 'w28208457' || r.id === 'w685784080' || r.id === 'w28197273') { r.w = 8.0; r.ln = 2; }
  else if (r.id === 'w685779280' || r.id === 'w685776277' || r.id === 'w685774244' || r.id === 'w688616771' || r.id === 'w756763154') { r.w = 11.4; r.ln = 3; }
  else if (r.id === 'w30177600' || r.id === 'w509530226') { r.w = 5.6; r.ln = 2; r.o = 0; }
  else if (KOR13_MAIN_TWOWAY.has(r.id)) {
    /* Badan utama jalan layang Koridor 13: 2 arah penuh (o=0, 8.2m / 2 lajur) agar bus mengalir lancar dua arah tanpa putar balik liar di CSW! */
    r.w = 8.2; r.ln = 2; r.o = 0;
  } else if (KOR13_SPLIT_ONEWAY.has(r.id)) {
    /* Jalur sisip 1-arah mengapit Halte CSW 1 (w475879139 utara & w985965765 selatan) + ramp turun Trunojoyo (w760210690) & ramp naik Wolter Monginsidi (w760209693-94)! */
    r.w = 4.6; r.ln = 1;
  } else if (SUDIRMAN_BRIDGE_IDS.has(r.id)) {
    /* Jembatan Sudirman Dukuh Atas melintas DI ATAS rel KRL & Terowongan Kendal -> nol mobil/busway menembus kereta! */
    r.y = 6.8; r.ly = 1;
  } else if (r.id === 'w761348384') {
    /* Perpanjangan jembatan Jl. Madiun (Menteng) menyambung w168972805 melewati rel KRL Tanah Abang-Manggarai secara bersih! */
    r.y = 6.5; r.ly = 1;
  }
}
/* Jahit celah 12.6-17.9 m Koridor 13 Tendean (w562434844 <-> w562434847) agar nol dek beton terpotong di udara */
{
  const qInv = 1 / Qd;
  const r562a = REC.r.find(x => x.id === 'w562434844');
  const r562b = REC.r.find(x => x.id === 'w562434847');
  if (r562a && r562b && r562a.p && r562b.p) {
    r562a.p = [...r562a.p, r562b.p[0], r562b.p[1]];
  }
}
/* Endpoint-preserving Chaikin smoothing untuk kurva flyover/ramp mulus (titik awal & akhir 100% terkunci pada simpul topologi!) */
const smoothCurvePts = (pts, k = 0.20) => {
  if (pts.length < 4) return pts;
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (i > 0) out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    if (i < pts.length - 2) out.push([a[0] + (b[0] - a[0]) * (1 - k), a[1] + (b[1] - a[1]) * (1 - k)]);
  }
  out.push(pts[pts.length - 1]);
  return out;
};
const subdividePL = (pl, step = 8) => {
  const out = [pl.p[0]];
  for (let i = 0; i < pl.p.length - 1; i++) {
    const a = pl.p[i], b = pl.p[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n)]);
  }
  return new PL(out);
};
const DRIVE_ANY = c => /^(primary|secondary|tertiary|residential|unclassified|busway|trunk|motorway|living_street|service)/.test(c || '');
{
  /* =========================================================================
     GLOBAL GRAPH-BASED DIJKSTRA-SPLINE FLYOVER & BRIDGE ELEVATION SOLVER
     Menjamin 0.000 m patahan tangga / tebing melayang di seluruh 10.481 ruas!
     ========================================================================= */
  /* Klasifikasi & solver topologi graf elevasi (JPO/Kali/Flyover) + indeks jalan/underpass/rel/kali/gedung untuk Oprit & Pilar bebas tabrakan */
  const GND_ROAD_SEGS = new Map(), GND_RAIL_SEGS = new Map(), GND_UP_SEGS = new Map(), GND_WATER_SEGS = new Map(), BLDG_GRID = new Map(), GRS_C = 32;
  const UP_FOOTPRINT_IDS = new Set([...TOMANG_UP_IDS, 'w1109088785', 'syn_scbd_up_tunnel', 'w28197468', TOL_MERAK_UNDERPASS_ID]);
  const indexSegToGrid = (grid, a, b, hw, id = '', cls = '') => {
    const seg = [a[0], a[1], b[0], b[1], hw, id, cls];
    const x0 = Math.floor((Math.min(a[0], b[0]) - hw - 4) / GRS_C), x1 = Math.floor((Math.max(a[0], b[0]) + hw + 4) / GRS_C);
    const z0 = Math.floor((Math.min(a[1], b[1]) - hw - 4) / GRS_C), z1 = Math.floor((Math.max(a[1], b[1]) + hw + 4) / GRS_C);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cx + ',' + cz; let arr = grid.get(k); if (!arr) { arr = []; grid.set(k, arr); } arr.push(seg);
    }
  };
  const segGridHit = (grid, x, z, pad, ignoreRoadIds = null) => {
    const gx = Math.floor(x / GRS_C), gz = Math.floor(z / GRS_C);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      for (const s of grid.get((gx + ox) + ',' + (gz + oz)) || []) {
        if (ignoreRoadIds && ignoreRoadIds.has(s[5])) continue;
        const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / l2));
        if (Math.hypot(s[0] + dx * u - x, s[1] + dz * u - z) < s[4] + pad) return true;
      }
    }
    return false;
  };
  const hitsGroundObstacle = (x, z, opts = {}) => {
    const { roadPad = 1.6, railPad = 2.0, waterPad = 1.6, bldgPad = 0.8, ignoreRoadIds = null } = opts;
    if (segGridHit(GND_ROAD_SEGS, x, z, roadPad, ignoreRoadIds)) return true;
    if (segGridHit(GND_UP_SEGS, x, z, roadPad + 0.8, null)) return true;
    if (segGridHit(GND_RAIL_SEGS, x, z, railPad, null)) return true;
    if (segGridHit(GND_WATER_SEGS, x, z, waterPad, null)) return true;
    if (bldgPad >= 0) {
      const gx = Math.floor(x / GRS_C), gz = Math.floor(z / GRS_C);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        for (const b of BLDG_GRID.get((gx + ox) + ',' + (gz + oz)) || []) {
          if (x >= b[0] - bldgPad && x <= b[2] + bldgPad && z >= b[1] - bldgPad && z <= b[3] + bldgPad) return true;
        }
      }
    }
    return false;
  };
  const footingClear5 = (cx, cz, tx, tz, halfL, halfW, opts = {}) => {
    const nx = tz, nz = -tx;
    if (hitsGroundObstacle(cx, cz, opts)) return false;
    for (const sl of [-1, 1]) for (const sw of [-1, 1]) {
      const px = cx + tx * halfL * sl + nx * halfW * sw;
      const pz = cz + tz * halfL * sl + nz * halfW * sw;
      if (hitsGroundObstacle(px, pz, opts)) return false;
    }
    return true;
  };
  const hitsGroundRoadOrRail = (x, z, pad = 1.8) => hitsGroundObstacle(x, z, { roadPad: pad, railPad: pad + 0.2, waterPad: pad, bldgPad: -1 });
  {
    const G = new Map(), C = GRS_C;
    const addRailSeg = (a, b) => {
      const seg = [a[0], a[1], b[0], b[1], -1];
      for (let cx = Math.floor((Math.min(a[0], b[0]) - 5) / C); cx <= Math.floor((Math.max(a[0], b[0]) + 5) / C); cx++)
        for (let cz = Math.floor((Math.min(a[1], b[1]) - 5) / C); cz <= Math.floor((Math.max(a[1], b[1]) + 5) / C); cz++) {
          const k = cx + ',' + cz;
          let arr = G.get(k); if (!arr) { arr = []; G.set(k, arr); } arr.push(seg);
          let arrR = GND_RAIL_SEGS.get(k); if (!arrR) { arrR = []; GND_RAIL_SEGS.set(k, arrR); } arrR.push(seg);
        }
    };
    const gndEP = new Map(), epCell = (x, z) => Math.floor(x / 8) + ',' + Math.floor(z / 8);
    const addGndEP = (pt, w) => { const k = epCell(pt[0], pt[1]); if (!gndEP.has(k)) gndEP.set(k, []); gndEP.get(k).push([pt[0], pt[1], w || 0]); };
    const touchesGround = (pt, tol = 1.8) => {
      const gx = Math.floor(pt[0] / 8), gz = Math.floor(pt[1] / 8);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        for (const q of gndEP.get((gx + ox) + ',' + (gz + oz)) || []) {
          if (Math.hypot(q[0] - pt[0], q[1] - pt[1]) <= tol) return true;
        }
      }
      return false;
    };
    const groundWidthAt = (pt, tol = 2.0) => {
      const gx = Math.floor(pt.x / 8), gz = Math.floor(pt.z / 8);
      let best = 0, bd = tol;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        for (const q of gndEP.get((gx + ox) + ',' + (gz + oz)) || []) {
          const d = Math.hypot(q[0] - pt.x, q[1] - pt.z);
          if (d <= bd && q[2] > 2) { bd = d; best = q[2]; }
        }
      }
      return best;
    };
    for (const r of REC.r) {
      if (UP_FOOTPRINT_IDS.has(r.id) && r.p) {
        const p = r._pts || (r._pts = pts2(r.p)), hwR = (r.w || 6) * 0.5 + 1.4;
        for (let i = 0; i < p.length - 1; i++) indexSegToGrid(GND_UP_SEGS, p[i], p[i + 1], hwR, r.id, r.c);
        continue;
      }
      if (!r.y && (ROADCLS[r.c] || [0, 0])[1] >= 1) {
        const p = r._pts || (r._pts = pts2(r.p)), hwR = (r.w || 6) * 0.5;
        for (let i = 0; i < p.length - 1; i++) indexSegToGrid(GND_ROAD_SEGS, p[i], p[i + 1], hwR, r.id, r.c);
        addGndEP(p[0], r.w); addGndEP(p[p.length - 1], r.w);
      }
    }
    for (const wr of REC.w) {
      if (wr.id === 'w330572240' || (wr.w || 0) < 4.0 || !wr.p) continue;
      const wp = pts2(wr.p), hwW = (wr.w || 6) * 0.5;
      for (let i = 0; i < wp.length - 1; i++) indexSegToGrid(GND_WATER_SEGS, wp[i], wp[i + 1], hwW, wr.id, 'water');
    }
    for (const br of REC.b) {
      if (!br.r || !br.r[0] || br.t === 'roof' || br.id === 'w500593024' || br.id === 'w500590679') continue;
      const bp = pts2(br.r[0]);
      let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      for (let i = 0; i < bp.length; i++) {
        if (bp[i][0] < bx0) bx0 = bp[i][0]; if (bp[i][0] > bx1) bx1 = bp[i][0];
        if (bp[i][1] < bz0) bz0 = bp[i][1]; if (bp[i][1] > bz1) bz1 = bp[i][1];
      }
      const boxB = [bx0, bz0, bx1, bz1];
      for (let gx = Math.floor((bx0 - 2) / GRS_C); gx <= Math.floor((bx1 + 2) / GRS_C); gx++)
        for (let gz = Math.floor((bz0 - 2) / GRS_C); gz <= Math.floor((bz1 + 2) / GRS_C); gz++) {
          const k = gx + ',' + gz; let arr = BLDG_GRID.get(k); if (!arr) { arr = []; BLDG_GRID.set(k, arr); } arr.push(boxB);
        }
    }
    for (const r of REC.l) if (!r.y) { const p = pts2(r.p); for (let i = 0; i < p.length - 1; i++) addRailSeg(p[i], p[i + 1]); }
    const X = (a, b, c0, c1, d0, d1) => { const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px)); return o(a[0], a[1], b[0], b[1], c0, c1) * o(a[0], a[1], b[0], b[1], d0, d1) < 0 && o(c0, c1, d0, d1, a[0], a[1]) * o(c0, c1, d0, d1, b[0], b[1]) < 0; };
    const plLen = p => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
    const vehBr = [], footBr = [];
    for (const r of REC.r) {
      if (!r.y || CSW_SUPPRESS_FOOT_IDS.has(r.id)) continue;
      const p = r._pts || (r._pts = pts2(r.p)), L = plLen(p);
      let cross = false;
      for (let i = 0; i < p.length - 1 && !cross; i++) {
        const seen = new Set();
        for (let cx = Math.floor(Math.min(p[i][0], p[i + 1][0]) / C); cx <= Math.floor(Math.max(p[i][0], p[i + 1][0]) / C) && !cross; cx++)
          for (let cz = Math.floor(Math.min(p[i][1], p[i + 1][1]) / C); cz <= Math.floor(Math.max(p[i][1], p[i + 1][1]) / C) && !cross; cz++) {
            const k = cx + ',' + cz;
            for (const s of GND_ROAD_SEGS.get(k) || []) { if (seen.has(s)) continue; seen.add(s); if (X(p[i], p[i + 1], s[0], s[1], s[2], s[3])) { cross = true; break; } }
            if (!cross) for (const s of G.get(k) || []) { if (seen.has(s)) continue; seen.add(s); if (X(p[i], p[i + 1], s[0], s[1], s[2], s[3])) { cross = true; break; } }
          }
      }
      const foot = (ROADCLS[r.c] || [0, 0])[1] === 0;
      if (TOMANG_BRIDGE_IDS.has(r.id)) {
        r.arch = true; r.y = 5.6; r.bk = 'arch'; r.rl = 0;
        continue;
      }
      if (SUDIRMAN_BRIDGE_IDS.has(r.id)) {
        r.arch = true; r.y = 6.8; r.bk = 'arch'; r.rl = 0;
        continue;
      }
      if (TOL_MERAK_IDS.has(r.id)) {
        /* Tanggul elevated Tol Jakarta–Merak (+4.65 m di atas Jl. Arjuna Utara/Selatan + melandai mulus ke Simpang Susun Tomang!) */
        r.y = 4.08; r.bk = 'tol_merak'; r.rl = 0;
        continue;
      }
      r._brPts = p; r._brL = L; r._brCross = cross;
      if (foot) footBr.push(r); else vehBr.push(r);
    }
    /* Helper klaster simpul spasial eksak dengan hash 4m (O(1) per simpul, bebas batas grid!) */
    const buildGraph = (arr, tol = 1.5) => {
      const nodes = [], ng = new Map(), nc = Math.max(4, tol * 2);
      const addNode = pt => {
        const gx = Math.floor(pt[0] / nc), gz = Math.floor(pt[1] / nc);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const b = ng.get((gx + dx) + ',' + (gz + dz));
          if (!b) continue;
          for (let k = 0; k < b.length; k++) {
            const i = b[k];
            if (Math.hypot(nodes[i].x - pt[0], nodes[i].z - pt[1]) <= tol) return i;
          }
        }
        const id = nodes.length;
        nodes.push({ x: pt[0], z: pt[1], inc: [] });
        const key = gx + ',' + gz; let b = ng.get(key); if (!b) { b = []; ng.set(key, b); } b.push(id);
        return id;
      };
      arr.forEach((r, idx) => {
        const p = r._brPts;
        r._nA = addNode(p[0]); r._nB = addNode(p[p.length - 1]);
        nodes[r._nA].inc.push({ idx, end: 0, other: r._nB, L: r._brL });
        nodes[r._nB].inc.push({ idx, end: 1, other: r._nA, L: r._brL });
      });
      return nodes;
    };
    /* 1) Promosi komponen JPO pejalan kaki + klasifikasi 3 tipologi arsitektur Jakarta ('tol' Jasa Marga louver, 'dki' revitalisasi modern, 'std' arteri standar) */
    {
      const mwSegs = [];
      for (const mr of REC.r) {
        if (!/^motorway/.test(mr.c || '') || !mr.p) continue;
        const mp = pts2(mr.p);
        for (let k = 0; k < mp.length - 1; k++) mwSegs.push([mp[k][0], mp[k][1], mp[k + 1][0], mp[k + 1][1]]);
      }
      const ptNearMw = (px, pz, rad = 24) => {
        for (let k = 0; k < mwSegs.length; k++) {
          const [ax, az, bx, bz] = mwSegs[k];
          if (px < Math.min(ax, bx) - rad || px > Math.max(ax, bx) + rad || pz < Math.min(az, bz) - rad || pz > Math.max(az, bz) + rad) continue;
          const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
          const u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
          if (Math.hypot(ax + dx * u - px, az + dz * u - pz) < rad) return true;
        }
        return false;
      };
      const fnodes = buildGraph(footBr, 1.5), seen = new Uint8Array(footBr.length);
      const jpoComps = [];
      for (let i = 0; i < footBr.length; i++) {
        if (seen[i]) continue;
        const comp = [], q = [i]; seen[i] = 1;
        while (q.length) {
          const cur = q.shift(), r = footBr[cur]; comp.push(r);
          for (const ni of [r._nA, r._nB]) for (const adj of fnodes[ni].inc) if (!seen[adj.idx]) { seen[adj.idx] = 1; q.push(adj.idx); }
        }
        const isJpo = comp.some(r => r._brCross || (r.ly || 1) >= 2);
        let jpoTyp = 'std';
        if (isJpo) {
          let sx = 0, sz = 0, sn = 0, nearMw = comp.some(r => r.id === 'w557274373');
          for (const r of comp) {
            const pts = r._brPts || [];
            for (let k = 0; k < pts.length; k++) {
              sx += pts[k][0]; sz += pts[k][1]; sn++;
              if (!nearMw && ptNearMw(pts[k][0], pts[k][1], 24)) nearMw = true;
              if (!nearMw && k < pts.length - 1 && ptNearMw((pts[k][0] + pts[k + 1][0]) * 0.5, (pts[k][1] + pts[k + 1][1]) * 0.5, 24)) nearMw = true;
            }
          }
          const mx = sn ? sx / sn : 0, mz = sn ? sz / sn : 0;
          if (nearMw) jpoTyp = 'tol';
          else if (
            (mx > -1450 && mx < 280 && mz > -1750 && mz < 1950) ||
            (mx > -980 && mx < 1200 && mz > -2350 && mz < -1380) ||
            (mx < -3250 && mx > -4550 && mz > -1850 && mz < 350) ||
            (mx > -3350 && mx < -400 && mz >= 1950 && mz < 5300)
          ) jpoTyp = 'dki';
        }
        const jcid = isJpo ? jpoComps.length : -1;
        if (isJpo) jpoComps.push(comp);
        for (const r of comp) { r.bk = isJpo ? 'jpo' : 'kali'; r.y = isJpo ? 5.6 : 0.55; r.rl = isJpo ? 0 : 10; if (isJpo) { r._jpoTyp = jpoTyp; r._jpoCid = jcid; } }
      }
      ctx._jpoCompsTmp = jpoComps;
    }
    /* 2) Promosi komponen flyover kendaraan + Multi-Source Dijkstra 3-Tier C1 Smoothstep Solver! */
    {
      const jpoComps = ctx._jpoCompsTmp || [];
      delete ctx._jpoCompsTmp;
      const vnodes = buildGraph(vehBr, 1.5), seen = new Uint8Array(vehBr.length);
      const flyComps = [];
      for (let i = 0; i < vehBr.length; i++) {
        if (seen[i]) continue;
        const comp = [], q = [i]; seen[i] = 1;
        while (q.length) {
          const cur = q.shift(), r = vehBr[cur]; comp.push(r);
          for (const ni of [r._nA, r._nB]) for (const adj of vnodes[ni].inc) if (!seen[adj.idx]) { seen[adj.idx] = 1; q.push(adj.idx); }
        }
        const totL = comp.reduce((s, r) => s + r._brL, 0);
        const isFly = comp.some(r => r._brCross || (r.ly || 1) >= 2) && !(comp.length === 1 && totL < 55 && (comp[0].ly || 1) <= 1);
        if (!isFly) {
          for (const r of comp) { r.bk = 'kali'; r.y = 0.55; r.rl = 10; }
        } else {
          const cid = flyComps.length;
          flyComps.push(comp);
          for (const r of comp) { r.bk = 'fly'; r._cid = cid; }
        }
      }
      /* Deteksi flyover-di-atas-flyover (lyU > lyV) + flyover-vs-JPO 3D clearance agar Simpang Grogol, Casablanca, S. Parman, & Tomang 100% nol tabrakan vertikal! */
      const flyWays = vehBr.filter(r => r.bk === 'fly');
      const jpoWays = footBr.filter(r => r.bk === 'jpo');
      const crossesLowerFly = new Set();
      const crossesLowerJpo = new Set();
      const jpoUnderFlyPairs = []; // [jpoCid, flyCid]
      const jpoOverFlyPairs = [];  // [jpoCid, flyCid]
      for (let i = 0; i < flyWays.length; i++) {
        const a = flyWays[i], lyA = a.ly || 1;
        const pA = a._brPts;
        if (lyA >= 2) {
          for (let j = 0; j < flyWays.length; j++) {
            const b = flyWays[j], lyB = b.ly || 1; if (lyB >= lyA || a._cid === b._cid) continue;
            const pB = b._brPts; let hit = false;
            for (let u = 0; u < pA.length - 1 && !hit; u++)
              for (let v = 0; v < pB.length - 1 && !hit; v++)
                if (X(pA[u], pA[u + 1], pB[v][0], pB[v][1], pB[v + 1][0], pB[v + 1][1])) hit = true;
            if (hit) { crossesLowerFly.add(a.id); break; }
          }
        }
        for (let j = 0; j < jpoWays.length; j++) {
          const b = jpoWays[j], lyB = b.ly || 1;
          const pB = b._brPts; let hit = false;
          for (let u = 0; u < pA.length - 1 && !hit; u++)
            for (let v = 0; v < pB.length - 1 && !hit; v++)
              if (X(pA[u], pA[u + 1], pB[v][0], pB[v][1], pB[v + 1][0], pB[v + 1][1])) hit = true;
          if (!hit) continue;
          if (lyA > lyB) { crossesLowerJpo.add(a.id); jpoUnderFlyPairs.push([b._jpoCid, a._cid]); }
          else if (lyB > lyA) { jpoOverFlyPairs.push([b._jpoCid, a._cid]); }
        }
      }
      /* Promosi & elevasi khusus jembatan layang Tanah Abang:
         - Flyover Jatibaru (w776898790, w28799323) & Flyover KS Tubun (w18081192, w492945036) melintasi 6 rel KRL aktif -> puncak 8.6 m (ruang bebas >= 1.45 m di atas kawat listrik aliran atas 5.75 m!)
         - Flyover Fachrudin / Cideng (w28706767, w28799336, w493578195, w493578196, w678368784, w491571570) melintasi Jl. Jatibaru -> puncak 7.2 m */
      const TA_RAIL_FLY = new Set(['w776898790', 'w28799323', 'w18081192', 'w492945036']);
      const TA_CITY_FLY = new Set(['w28706767', 'w28799336', 'w493578195', 'w493578196', 'w678368784', 'w491571570']);
      /* KEDUA lengkung turbin Simpang Susun Semanggi 2017 (Loop 1 Grogol->Blok M & Loop 2 Cawang->HI) melangkah bersih di +13.6 m (7.0 m di atas Tol Dalam Kota +6.6 m!) */
      const SEMANGGI_TURBINE = new Set(['w28196854', 'w551564889', 'w506871878', 'w456934777', 'w525856264', 'w551564894', 'w506871877']);
      const normRp = rp => Array.isArray(rp) ? rp : (rp ? [1, 1] : [0, 0]);
      /* Puncak elevasi per komponen (6.5 m / 7.2 m / 8.6 m / 10.8 m Grogol & Casablanca over JPO / 11.5 m / 13.6 m Semanggi 2017 / 16.5 m / 20.5 m Koridor 13 CSW Skyway!) */
      const compPeak = flyComps.map(comp => {
        let pk = 6.5;
        const isKor13 = comp.some(r => r.c === 'busway' && r._brPts && r._brPts.some(p => p[1] > 5500));
        if (isKor13) return 21.8;
        for (const r of comp) {
          const ly = r.ly || 1;
          if (TA_RAIL_FLY.has(r.id)) pk = Math.max(pk, 8.6);
          else if (TA_CITY_FLY.has(r.id)) pk = Math.max(pk, 7.2);
          else if (SEMANGGI_TURBINE.has(r.id)) pk = Math.max(pk, 13.6);
          if (ly >= 3) pk = Math.max(pk, 16.5);
          else if (ly === 2 && (crossesLowerFly.has(r.id) || r._brL > 150)) pk = Math.max(pk, 11.5);
          else if (ly >= 2 && crossesLowerJpo.has(r.id)) pk = Math.max(pk, 10.8);
        }
        return pk;
      });
      /* Terapkan elevasi JPO terkopel 3D:
         - JPO di bawah flyover 10.8 m (Grogol Reformasi, Casablanca) turun ke 5.1 m -> celah udara bebas ~1.91 m di bawah soffit box girder & 4.49 m di atas busway!
         - JPO di atas flyover (w1316970112 S. Parman Central Park) naik ke peakFly + 5.6 m (~12.1 m) -> bebas penuh melangkahi truk tol/flyover! */
      const jpoUnderLowFly = new Set();
      for (const [jcid, fcid] of jpoUnderFlyPairs) {
        if (compPeak[fcid] < 15.0 && jpoComps[jcid]) {
          jpoUnderLowFly.add(jcid);
          for (const jr of jpoComps[jcid]) jr.y = Math.min(jr.y, 5.1);
        }
      }
      for (const [jcid, fcid] of jpoOverFlyPairs) {
        if (jpoComps[jcid]) {
          const targetY = compPeak[fcid] + 5.6;
          for (const jr of jpoComps[jcid]) jr.y = Math.max(jr.y, targetY);
        }
      }
      /* JPO-Over-Halte 3D Clearance Invariant:
         Setiap JPO yang melintasi Halte TransJakarta darat (kecuali yang terikat di kolong flyover rendah < 15 m seperti Grogol)
         wajib naik di atas puncak atap Halte + 1.55 m (dek JPO 6.80..7.20 m -> soffit girder >= 1.35 m BERSIH di atas atap Halte -> NOL potong atap!) */
      {
        const SKIP_H = new Set(['w1225902150', 'r16738416', 'w1302415715']);
        const WING_H = new Set(['w1233571414', 'w1233820853', 'w1233838806', 'w1302415718', 'w1302415719', 'w1239624799', 'w1240891736', 'w1225579112', 'w1284828518', 'w1284828519']);
        const halteBoxes = [];
        for (const hb of REC.b) {
          if (SKIP_H.has(hb.id) || !hb.r || !hb.r[0]) continue;
          if (hb.t !== 'transportation' && !/Halte|BRT/i.test(hb.n || '')) continue;
          const hpts = pts2(hb.r[0]);
          let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
          for (let k = 0; k < hpts.length; k++) {
            const hx = hpts[k][0], hz = hpts[k][1];
            if (hx < x0) x0 = hx; if (hx > x1) x1 = hx; if (hz < z0) z0 = hz; if (hz > z1) z1 = hz;
          }
          const roofH = WING_H.has(hb.id) ? 5.35 : 4.95;
          halteBoxes.push([x0 - 2.0, z0 - 2.0, x1 + 2.0, z1 + 2.0, roofH]);
        }
        const segHitsBox = (a, b, bx0, bz0, bx1, bz1) => {
          if (Math.max(a[0], b[0]) < bx0 || Math.min(a[0], b[0]) > bx1 || Math.max(a[1], b[1]) < bz0 || Math.min(a[1], b[1]) > bz1) return false;
          for (let s = 0; s <= 1.001; s += 0.125) {
            const px = a[0] + (b[0] - a[0]) * s, pz = a[1] + (b[1] - a[1]) * s;
            if (px >= bx0 && px <= bx1 && pz >= bz0 && pz <= bz1) return true;
          }
          return false;
        };
        for (let jcid = 0; jcid < jpoComps.length; jcid++) {
          if (jpoUnderLowFly.has(jcid)) continue;
          const comp = jpoComps[jcid];
          let maxRoof = 0;
          for (const jr of comp) {
            const p = jr._brPts || [];
            for (let i = 0; i < p.length - 1; i++) {
              for (let hi = 0; hi < halteBoxes.length; hi++) {
                const hb = halteBoxes[hi];
                if (segHitsBox(p[i], p[i + 1], hb[0], hb[1], hb[2], hb[3])) maxRoof = Math.max(maxRoof, hb[4]);
              }
            }
          }
          if (maxRoof > 0) {
            const targetY = maxRoof + 1.55;
            for (const jr of comp) jr.y = Math.max(jr.y, targetY);
          }
        }
      }
      /* Multi-source Dijkstra distGnd[nid] — ujung tepi slab (z=±1984 / x=±slab) tetap melayang datar! */
      const onSlabEdge = nd => nd.x <= SX0 + 10 || nd.x >= SX1 - 10 || nd.z <= SZ0 + 10 || nd.z >= SZ1 - 10;
      const distGnd = new Float64Array(vnodes.length).fill(Infinity);
      const pq = [];
      for (let nid = 0; nid < vnodes.length; nid++) {
        const nd = vnodes[nid];
        const flyInc = nd.inc.filter(e => vehBr[e.idx].bk === 'fly');
        if (flyInc.length !== 1 || onSlabEdge(nd)) continue;
        const e0 = flyInc[0], r0 = vehBr[e0.idx], rp0 = normRp(r0.rp);
        /* Koridor 13 elevated skyway (z > 5500) turun mulus ke permukaan di portal timur Tendean (x > 240)
           SERTA ramp turun Trunojoyo (w760210690) & ramp naik Wolter Monginsidi (w760209693); sisanya tetap melayang datar +21.8 m! */
        const isKor13End = r0.c === 'busway' && nd.z > 5500;
        const isKor13Ramp = r0.id === 'w760210690' || r0.id === 'w760209693';
        if (isKor13End && nd.x < 240 && !isKor13Ramp) continue;
        if (touchesGround([nd.x, nd.z], 2.8) || rp0[e0.end]) {
          distGnd[nid] = 0; pq.push(nid);
        }
      }
      while (pq.length) {
        let bestI = 0;
        for (let k = 1; k < pq.length; k++) if (distGnd[pq[k]] < distGnd[pq[bestI]]) bestI = k;
        const u = pq.splice(bestI, 1)[0], du = distGnd[u];
        for (const e of vnodes[u].inc) {
          if (vehBr[e.idx].bk !== 'fly') continue;
          const nd = du + e.L;
          if (nd < distGnd[e.other]) { distGnd[e.other] = nd; pq.push(e.other); }
        }
      }
      /* Hitung compRL konstan + harmonisasi lebar kontinu + miter normal simpul -> 0.000 m patahan elevasi & 0.000 m anak tangga lebar! */
      flyComps.forEach((comp, cid) => {
        const pk = compPeak[cid];
        let maxD = 0;
        for (const r of comp) {
          const dA = distGnd[r._nA], dB = distGnd[r._nB], L = r._brL;
          let dm = 0;
          if (isFinite(dA) && isFinite(dB)) dm = Math.min(Math.max(dA, dB), (dA + dB + L) * 0.5);
          else if (isFinite(dA)) dm = dA + L;
          else if (isFinite(dB)) dm = dB + L;
          else dm = 9999;
          if (dm > maxD) maxD = dm;
        }
        /* Kemiringan ramp teknik sipil (~6.5-7.5%): naik mulus di oprit beton SEBELUM simpang, lalu DATAR konsisten melintasi simpang! */
        const RL = Math.min(pk * 11.2, Math.max(36.0, maxD * 0.65));
        /* Harmonisasi lebar per grup (kelas, lajur) dalam 1 komponen -> hapus total lompatan OSM 13m <-> 10.08m <-> 9.43m di Tol Tomang! */
        const wGroups = new Map();
        for (const r of comp) {
          const gk = (r.c || '') + '|' + (r.ln || 0);
          if (!wGroups.has(gk)) wGroups.set(gk, []);
          wGroups.get(gk).push(r);
        }
        for (const [gk, arr] of wGroups) {
          const ws = arr.map(r => r.w || 8).sort((a, b) => a - b);
          let targetW = ws[Math.floor(ws.length * 0.5)];
          if (arr[0].c === 'motorway' && (arr[0].ln || 0) >= 3) targetW = 10.6;
          else if (arr[0].c === 'motorway_link' && (arr[0].ln || 0) === 2) targetW = 7.2;
          else if (arr[0].id === 'w560008527') targetW = 8.8;
          for (const r of arr) r.w = targetW;
        }
        for (const r of comp) {
          r.y = pk; r.rl = RL; r._dA = distGnd[r._nA]; r._dB = distGnd[r._nB];
        }
      });
      /* Simpul sambungan flyover: tandai ujung tersambung (_connA/_connB), lebar bersama (_wA/_wB), & normal miter bersama (_nStart/_nEnd)! */
      for (let nid = 0; nid < vnodes.length; nid++) {
        const nd = vnodes[nid];
        const flyInc = nd.inc.filter(e => vehBr[e.idx].bk === 'fly');
        if (!flyInc.length) continue;
        if (flyInc.length >= 2) {
          const avgW = flyInc.reduce((s, e) => s + (vehBr[e.idx].w || 8), 0) / flyInc.length;
          for (const e of flyInc) {
            const r = vehBr[e.idx];
            if (e.end === 0) { r._connA = true; r._wA = avgW; }
            else { r._connB = true; r._wB = avgW; }
          }
          if (flyInc.length === 2) {
            const [e0, e1] = flyInc, r0 = vehBr[e0.idx], r1 = vehBr[e1.idx];
            const outTan = (r, end) => {
              const p = r._brPts, a = end === 0 ? p[0] : p[p.length - 1], b = end === 0 ? p[1] : p[p.length - 2];
              const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
              return [dx / l, dz / l];
            };
            const u0 = outTan(r0, e0.end), u1 = outTan(r1, e1.end);
            const tIn = [-u0[0], -u0[1]], tOut = [u1[0], u1[1]];
            if (tIn[0] * tOut[0] + tIn[1] * tOut[1] > 0.25) {
              let tx = tIn[0] + tOut[0], tz = tIn[1] + tOut[1];
              const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
              const nx = tz, nz = -tx, dot = nx * tIn[1] - nz * tIn[0], m = 1 / Math.max(0.70, Math.abs(dot));
              const nm = [nx * m, nz * m], nmNeg = [-nx * m, -nz * m];
              if (e0.end === 1) r0._nEnd = nm; else r0._nStart = nmNeg;
              if (e1.end === 0) r1._nStart = nm; else r1._nEnd = nmNeg;
            }
          }
        } else {
          const e0 = flyInc[0], r0 = vehBr[e0.idx], gw = groundWidthAt(nd, 2.2);
          if (gw > 2 && Math.abs(gw - r0.w) <= 3.5) {
            if (e0.end === 0) r0._wA = gw; else r0._wB = gw;
          }
        }
      }
    }
  }
  const ISTANA_DRIVE_IDS = new Set(['w674368509', 'w201190478', 'w201190474', 'w736400261', 'w950115082', 'w916231051',
    'w674361318', 'w674361319', 'w674361320', 'w674361321', 'w674361325', 'w674361326', 'w760195731', 'w760195732', 'w916235621', 'w1057795851']);
  const Bs = new Buckets(), Bw = new Buckets(), Bp = new GB(); var JPOSEG = [];
  const GT_TOMANG_STUB_IDS = new Set(['w1319676915', 'w1319676917', 'w1492418282', 'w514166633']); // potongan tangga/footway OSM putus di atas bahu Tol Simpang Susun (bukan JPO w557274373)
  /* Inject synthetic subterranean SCBD Underpass tunnel box linking w1109088785 (Discovery/Equity West Portal) -> w28197468 (Capital Res/Electronic City East Portal)! */
  if (!REC.r.some(rr => rr.id === 'syn_scbd_up_tunnel')) {
    REC.r.push({
      id: 'syn_scbd_up_tunnel',
      c: 'secondary',
      n: 'Jl. Underpass SCBD',
      w: 6.8,
      ln: 2,
      o: 1,
      p: [
        Math.round(-2068.0 / Qd), Math.round(4664.8 / Qd),
        Math.round(-1956.0 / Qd), Math.round(4664.4 / Qd),
        Math.round(-1845.5 / Qd), Math.round(4664.0 / Qd),
      ],
    });
  }
  /* Pass 1: Bangun PL, kurva halus, profil elevasi yfn(s) (termasuk Tomang & SCBD Underpass!), dan daftar FLY_DECKS 3D */
  const ROAD_PREP = [];
  let _rt0 = performance.now(), _ri0 = 0;
  for (const r of REC.r) {
    if ((++_ri0 & 1023) === 0 && performance.now() - _rt0 > 24) { await tick0(); _rt0 = performance.now(); }
    if (GT_TOMANG_STUB_IDS.has(r.id) || CSW_SUPPRESS_FOOT_IDS.has(r.id)) continue;
    let pts = pts2(r.p);
    /* Underpass Tomang: geser halus +1.35 m ke selatan (+0.60, +1.21) agar bersih dari jalur busway utara w722458805! */
    const UP_DX = 0.60, UP_DZ = 1.21;
    let isUnderpass = false;
    if (r.id === TOMANG_UP_GORE_ID) {
      const n = pts.length;
      pts = pts.map((p, i) => { const f = i / Math.max(1, n - 1); return [p[0] + UP_DX * f, p[1] + UP_DZ * f]; });
      r.w = 6.2;
    } else if (r.id === 'w762108343' || r.id === 'w164123508' || r.id === 'w560008525') {
      pts = pts.map(p => [p[0] + UP_DX, p[1] + UP_DZ]);
      r.w = 6.0; isUnderpass = true;
    } else if (r.id === 'w164123498') {
      const plTmp = new PL(pts);
      pts = pts.map((p, i) => { const f = Math.max(0, 1 - plTmp.c[i] / 68); return [p[0] + UP_DX * f, p[1] + UP_DZ * f]; });
      r.w = 5.6; isUnderpass = true;
    } else if (r.id === 'w557274373') {
      /* JPO Gerbang Tol Tomang: tarik ujung NE dari [-3720.5,-255.5] (nyerempet lajur Tol Simpang Susun w164124681) mundur 4.4 m ke tengah pulau rumput hijau (-3724.0,-258.2)! */
      pts = [[-3724.0, -258.2], [-3743.5, -273.0]];
    } else if (r.id === 'w1109088785') {
      /* SCBD Underpass West Portal Ramp (Discovery SCBD / Equity Tower -> dive underground to y = -4.6 m at (-2068, 4664.8)) */
      pts = [[-2229.0, 4684.5], [-2179.0, 4671.0], [-2152.0, 4665.8], [-2134.0, 4664.8], [-2068.0, 4664.8]];
      r.w = 6.8; r.ln = 2; r.o = 1; r.n = 'Jl. Underpass SCBD'; isUnderpass = true;
    } else if (r.id === 'syn_scbd_up_tunnel') {
      /* SCBD Underpass Subterranean Tunnel Box beneath Pacific Place SW/SE junctions & Habitat Park north */
      r.w = 6.8; r.ln = 2; r.o = 1; r.n = 'Jl. Underpass SCBD'; isUnderpass = true;
    } else if (r.id === 'w28197468') {
      /* SCBD Underpass East Portal Exit Ramp (emerge at y = -4.6 m in front of Capital Residence & Electronic City -> back to grade at s = 84 m) */
      r.w = 6.7; r.ln = 2; r.o = 1; r.n = 'Jl. Underpass SCBD'; isUnderpass = true;
    } else if (r.id === TOMANG_UP_BUSWAY_ID) {
      const n = pts.length;
      pts = pts.map((p, i) => { const f = Math.sin(Math.PI * (i / Math.max(1, n - 1))); return [p[0] - 0.16 * f, p[1] - 0.32 * f]; });
      r.w = 3.6;
    } else if (r.id === 'w30177600') {
      /* Jalan Arjuna Utara (jalur samping utara Tol Jakarta–Merak): geser halus -3.2 m ke utara agar bebas dari tol DAN bebas dari bangunan & gang eksisting! */
      const plTmp = new PL(pts), ns = plTmp.normals();
      pts = pts.map((p, i) => {
        const tMask = 1 - THREE.MathUtils.smoothstep(p[0], -3985, -3930);
        if (tMask <= 0.001) return p;
        const ny = ns[i][1] < 0 ? ns[i][1] : -ns[i][1], nx = ns[i][1] < 0 ? ns[i][0] : -ns[i][0];
        return [p[0] + nx * 3.2 * tMask, p[1] + ny * 3.2 * tMask];
      });
      r.w = 5.6; r.ln = 2; r.o = 0;
    } else if (r.id === 'w509530226') {
      /* Jalan Arjuna Selatan (jalur samping selatan Tol Jakarta–Merak): geser halus +3.2 m ke selatan agar bebas dari tol DAN bebas dari Jl. Arjuna I A! */
      const plTmp = new PL(pts), ns = plTmp.normals();
      pts = pts.map((p, i) => {
        const ny = ns[i][1] > 0 ? ns[i][1] : -ns[i][1], nx = ns[i][1] > 0 ? ns[i][0] : -ns[i][0];
        return [p[0] + nx * 3.2, p[1] + ny * 3.2];
      });
      r.w = 5.6; r.ln = 2; r.o = 0;
    } else if (r.id === 'w453631215' || r.id === 'w1225902168') {
      /* Koridor 1 TransJakarta pengapit Portal Transisi MRT Sisingamangaraja (z=5478..5712):
         OSM salah menandai w=7.4m / 2 lajur sehingga aspal merah & bus masuk menerobos dinding terowongan MRT!
         Kunci ke 1 lajur steril (w=3.4m, ln=1) & geser simpul interior keluar >=1.95 m dari dinding U-trough MRT
         sambil mempertahankan simpul ujung (0 & last) tetap persis agar graf lalu lintas tetap tersambung 100%! */
      const isEast = r.id === 'w453631215';
      const subP = subdividePL(new PL(pts), 14).p;
      pts = subP.map((p, i) => {
        if (i === 0 || i === subP.length - 1) return p;
        const z = p[1];
        const mIn = THREE.MathUtils.smoothstep(z, 5482, 5508) * (1 - THREE.MathUtils.smoothstep(z, 5652, 5690));
        if (mIn <= 0.001) return p;
        const targetX = isEast ? Math.max(p[0], -3207.75) : Math.min(p[0], -3225.25);
        return [THREE.MathUtils.lerp(p[0], targetX, mIn), z];
      });
      r.w = 3.4; r.ln = 1;
    }
    if (r.bk === 'fly' && pts.length >= 4) pts = smoothCurvePts(pts, 0.20);
    let pl = new PL(pts); if (pl.L < 1.5) continue;
    const isPalDrive = ISTANA_DRIVE_IDS.has(r.id);
    const [yBase, cls] = isPalDrive ? [0.136, 0] : (ROADCLS[r.c] || [0.30, 1]), foot = cls === 0, yb = r.y || 0;
    if (yb && r.bk !== 'jpo') pl = subdividePL(pl, (r.bk === 'fly' || r.bk === 'arch' || r.bk === 'tol_merak') ? 5 : 8);
    if (isUnderpass) pl = subdividePL(pl, 4);
    const rSeed = parseInt((r.id || '0').slice(1)) || 0, stagger = r.bk === 'tol_merak' ? 0 : (r.bk === 'fly' ? ((r._nStart || r._nEnd) ? 0 : ((rSeed % 17) / 17) * 0.012) : (foot ? ((rSeed % 13) / 13) * 0.005 : ((rSeed % 17) / 17) * 0.014)), y0 = isPalDrive ? 0.162 : (yBase + stagger);
    const rp = r.bk === 'jpo' ? [0, 0] : (Array.isArray(r.rp) ? r.rp : (r.rp ? [1, 1] : [0, 0]));
    let yfn = null, wfn = null, nOvr = null;
    if (isUnderpass) {
      r.underpass = true; r.bk = 'underpass';
      const L = pl.L;
      if (r.id === 'w762108343') {
        yfn = s => { const t = THREE.MathUtils.smoothstep(s, 10, Math.max(20, L - 5)); return THREE.MathUtils.lerp(y0, -4.2, t); };
      } else if (r.id === 'w164123508' || r.id === 'w560008525') {
        yfn = () => -4.2;
      } else if (r.id === 'w164123498') {
        yfn = s => { const t = THREE.MathUtils.smoothstep(s, 4, 68); return THREE.MathUtils.lerp(-4.2, y0, t); };
      } else if (r.id === 'w1109088785') {
        yfn = s => { const t = THREE.MathUtils.smoothstep(s, 82, Math.max(110, L - 6)); return THREE.MathUtils.lerp(y0, -4.6, t); };
      } else if (r.id === 'syn_scbd_up_tunnel') {
        yfn = () => -4.6;
      } else if (r.id === 'w28197468') {
        yfn = s => { const t = THREE.MathUtils.smoothstep(s, 4, 84); return THREE.MathUtils.lerp(-4.6, y0, t); };
      }
    } else if (yb) {
      if (r.bk === 'jpo') {
        yfn = () => y0 + yb;
      } else if (r.bk === 'tol_merak') {
        if (TOL_MERAK_HIGH_IDS.has(r.id)) {
          yfn = () => y0 + yb;
        } else if (r.id === 'w406822995') {
          yfn = s => y0 + yb * (1 - THREE.MathUtils.smoothstep(s, 6, Math.max(12, pl.L - 4)));
        } else if (r.id === 'w406822997') {
          yfn = s => y0 + yb * THREE.MathUtils.smoothstep(s, 4, Math.max(12, pl.L - 6));
        } else {
          yfn = () => y0 + yb;
        }
      } else if (r.bk === 'arch') {
        if (SUDIRMAN_BRIDGE_IDS.has(r.id)) {
          /* Elevasi seragam berbasis koordinat dunia Z (z=1997..2166) -> 4 lajur Sudirman & Koridor 1 menyatu rata sempurna 0.000 m selisih di atas rel KRL (z=2067)! */
          yfn = s => {
            const z = pl.at(Math.max(0, Math.min(pl.L, s)))[1];
            const u = THREE.MathUtils.clamp((z - 1996.5) / 170.0, 0, 1);
            return y0 + yb * Math.pow(Math.sin(Math.PI * u), 0.72);
          };
        } else {
          yfn = s => { const t = Math.max(0, Math.min(1, s / Math.max(1, pl.L))); return y0 + yb * Math.pow(Math.sin(Math.PI * t), 0.78); };
        }
      } else if (r.bk === 'fly') {
        const dA = r._dA, dB = r._dB, L = Math.max(1, pl.L), RL = Math.max(1, r.rl || RAMP);
        yfn = s => {
          const d = Math.min(dA + s, dB + (L - s));
          const t = Math.min(1, Math.max(0, d / RL));
          return y0 + yb * (t * t * (3 - 2 * t));
        };
        /* Lebar kontinu wfn(s): transisi mulus di simpul sambungan (0.000 m anak tangga 90°!) */
        const w0 = r._wA || r.w, w1 = r._wB || r.w, wMid = r.w, spanW = Math.min(24, L * 0.45);
        if (Math.abs(w0 - wMid) > 0.05 || Math.abs(w1 - wMid) > 0.05) {
          wfn = s => {
            if (s < spanW && Math.abs(w0 - wMid) > 0.05) return THREE.MathUtils.lerp(w0, wMid, THREE.MathUtils.smoothstep(s, 0, spanW));
            if (L - s < spanW && Math.abs(w1 - wMid) > 0.05) return THREE.MathUtils.lerp(w1, wMid, THREE.MathUtils.smoothstep(L - s, 0, spanW));
            return wMid;
          };
        }
        /* Normal miter bersama di ujung tersambung -> aspal, box-girder, & parapet menyatu rapat 0.000 m celah! */
        if (r._nStart || r._nEnd) {
          nOvr = pl.normals();
          if (r._nStart) nOvr[0] = r._nStart;
          if (r._nEnd) nOvr[nOvr.length - 1] = r._nEnd;
        }
      } else {
        yfn = s => { let f = 1; const RL = r.rl || RAMP; if (rp[0]) f = Math.min(f, THREE.MathUtils.smoothstep(s, 0, RL)); if (rp[1]) f = Math.min(f, THREE.MathUtils.smoothstep(pl.L - s, 0, RL)); return y0 + yb * f; };
      }
    }
    const id = addFeat('r', r, pl.at(pl.L / 2), (yb || 0) + 3);
    const entry = { r, pl, id, y0, yfn, wfn, nOvr, cls, foot, yb, isPalDrive, rSeed };
    ROAD_PREP.push(entry);
    /* Margin parallel deck diperketat (+0.45 m): hanya menyembunyikan parapet bila dua dek benar-benar menempel/merging, BUKAN menghapus parapet median tol! */
    if (r.bk === 'fly' || r.bk === 'tol_merak') { const fs = { id: r.id, pl, yfn, hw: (r.w || 8) * 0.5 + 0.45 }; FLY_DECKS.push(fs); indexFlyDeck(fs); }
    if (r.id === 'w762108343') TOMANG_UP_DATA.east = entry;
    else if (r.id === 'w164123508') TOMANG_UP_DATA.t1 = entry;
    else if (r.id === 'w560008525') TOMANG_UP_DATA.t2 = entry;
    else if (r.id === 'w164123498') TOMANG_UP_DATA.west = entry;
    else if (r.id === TOMANG_UP_GORE_ID) TOMANG_UP_DATA.gore = entry;
    else if (r.id === TOMANG_UP_BUSWAY_ID) TOMANG_UP_DATA.busway = entry;
    else if (r.id === 'w1109088785') SCBD_UP_DATA.west = entry;
    else if (r.id === 'syn_scbd_up_tunnel') SCBD_UP_DATA.tunnel = entry;
    else if (r.id === 'w28197468') SCBD_UP_DATA.east = entry;
  }
  /* Global spatial index of ALL elevated 'fly' & 'arch' bridge decks (for zero-piercing lamp/pole/wire clearance map-wide!) */
  const ELEV_GRID = new Map(), EG_CELL = 32;
  for (const { r, pl, yfn } of ROAD_PREP) {
    if (r.bk !== 'fly' && r.bk !== 'arch' && r.bk !== 'tol_merak') continue;
    const hw = (r.w || 8) * 0.5;
    for (let i = 0; i < pl.p.length - 1; i++) {
      const a = pl.p[i], b = pl.p[i + 1], ya = yfn(pl.c[i]), yb2 = yfn(pl.c[i + 1]);
      if (Math.max(ya, yb2) < 1.15) continue;
      const seg = { id: r.id, bk: r.bk, ax: a[0], az: a[1], bx: b[0], bz: b[1], ya, yb: yb2, hw };
      const pad = hw + 4.5;
      const ix0 = Math.floor((Math.min(a[0], b[0]) - pad) / EG_CELL), ix1 = Math.floor((Math.max(a[0], b[0]) + pad) / EG_CELL);
      const iz0 = Math.floor((Math.min(a[1], b[1]) - pad) / EG_CELL), iz1 = Math.floor((Math.max(a[1], b[1]) + pad) / EG_CELL);
      for (let gx = ix0; gx <= ix1; gx++) for (let gz = iz0; gz <= iz1; gz++) {
        const k = gx + ',' + gz;
        if (!ELEV_GRID.has(k)) ELEV_GRID.set(k, []);
        ELEV_GRID.get(k).push(seg);
      }
    }
  }
  window.__elevDeckAt = (x, z, margin = 3.0) => {
    const gx = Math.floor(x / EG_CELL), gz = Math.floor(z / EG_CELL);
    let best = null;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = ELEV_GRID.get((gx + dx) + ',' + (gz + dz));
      if (!arr) continue;
      for (const s of arr) {
        const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
        const d = Math.hypot(s.ax + ex * u - x, s.az + ez * u - z);
        if (d < s.hw + margin) {
          const deckY = s.ya + (s.yb - s.ya) * u;
          if (deckY > 1.2 && (!best || deckY < best.deckY)) best = { deckY, bk: s.bk, id: s.id };
        }
      }
    }
    return best;
  };
  window.__elevDeckAbove = (x, z, ySelf, selfId, margin = 2.6) => {
    const gx = Math.floor(x / EG_CELL), gz = Math.floor(z / EG_CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const arr = ELEV_GRID.get((gx + dx) + ',' + (gz + dz));
      if (!arr) continue;
      for (const s of arr) {
        if (s.id === selfId) continue;
        const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
        if (Math.hypot(s.ax + ex * u - x, s.az + ez * u - z) < s.hw + margin) {
          const deckY = s.ya + (s.yb - s.ya) * u;
          if (deckY > ySelf + 0.6 && deckY < ySelf + 8.5) return true;
        }
      }
    }
    return false;
  };
  window.__segHitsElevDeck = (x0, z0, x1, z1, margin = 2.5) => {
    for (let k = 0; k <= 4; k++) {
      const t = k * 0.25;
      if (window.__elevDeckAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, margin)) return true;
    }
    return false;
  };
  /* Builder geometri Continuous 3D Extruded Concrete Box-Girder & Sloped Galvanized Steel Railing */
  const fgP = [], fgN = [], fgC = [], stP = [], stN = [];
  const pushQ = (P, N, C, a, b, c, d, col) => {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    for (const q of [a, b, c, a, c, d]) {
      P.push(q[0], q[1], q[2]); N.push(nx, ny, nz);
      if (C) C.push(col[0], col[1], col[2]);
    }
  };
  const pushTubeSeg = (a, b, ya, yb2, hw, hh) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.05) return;
    const nx = dz / l * hw, nz = -dx / l * hw;
    const a0 = [a[0] + nx, ya + hh, a[1] + nz], a1 = [a[0] + nx, ya - hh, a[1] + nz], a2 = [a[0] - nx, ya - hh, a[1] - nz], a3 = [a[0] - nx, ya + hh, a[1] - nz];
    const b0 = [b[0] + nx, yb2 + hh, b[1] + nz], b1 = [b[0] + nx, yb2 - hh, b[1] + nz], b2 = [b[0] - nx, yb2 - hh, b[1] - nz], b3 = [b[0] - nx, yb2 + hh, b[1] - nz];
    pushQ(stP, stN, null, a0, b0, b1, a1);
    pushQ(stP, stN, null, a1, b1, b2, a2);
    pushQ(stP, stN, null, a2, b2, b3, a3);
    pushQ(stP, stN, null, a3, b3, b0, a0);
  };
  const pushPost = (x, z, y0p, y1p, r) => {
    const p0 = [x - r, y0p, z - r], p1 = [x + r, y0p, z - r], p2 = [x + r, y0p, z + r], p3 = [x - r, y0p, z + r];
    const q0 = [x - r, y1p, z - r], q1 = [x + r, y1p, z - r], q2 = [x + r, y1p, z + r], q3 = [x - r, y1p, z + r];
    pushQ(stP, stN, null, p0, q0, q1, p1); pushQ(stP, stN, null, p1, q1, q2, p2);
    pushQ(stP, stN, null, p2, q2, q3, p3); pushQ(stP, stN, null, p3, q3, q0, p0);
  };
  /* Precast Jakarta flyover concrete palette (light warm-grey segmental box girder + Betawi Koridor 13 yellow-green gigi balang trim!) */
  const CON_LIP = [0.76, 0.75, 0.72], CON_WEB = [0.64, 0.63, 0.60], CON_SOF = [0.48, 0.47, 0.45], CON_OPR = [0.62, 0.60, 0.57], CON_ABUT = [0.55, 0.54, 0.50];
  const K13_YEL = [0.88, 0.76, 0.22], K13_GRN = [0.16, 0.52, 0.28];
  let _portalsAdded = 0, _portalsSkipped = 0, _piersShifted = 0;
  /* Helper: Sculpted concrete C-pier (cantilever) or tight haunched straddle bent — ZERO wide goalpost ears, ZERO road/canal/building overlap! */
  const hasDeckPierConflict = (fx, fz, yTop, selfId) => {
    const gx = Math.floor(fx / EG_CELL), gz = Math.floor(fz / EG_CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const s of ELEV_GRID.get((gx + dx) + ',' + (gz + dz)) || []) {
        if (s.id === selfId) continue;
        const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez || 1;
        const u = Math.max(0, Math.min(1, ((fx - s.ax) * ex + (fz - s.az) * ez) / l2));
        if (Math.hypot(s.ax + ex * u - fx, s.az + ez * u - fz) < s.hw + 1.55) {
          const deckY = s.ya + (s.yb - s.ya) * u;
          if (deckY < yTop + 1.5) return true;
        }
      }
    }
    return false;
  };
  const tryPushSculptedBent = (x, z, tx, tz, yTop, halfSpan, selfId) => {
    const nx = tz, nz = -tx;
    const pierSpotClear = (fx, fz) => (
      footingClear5(fx, fz, tx, tz, 1.28, 1.28, { roadPad: 1.35, railPad: 1.85, waterPad: 1.5, bldgPad: 0.9 }) &&
      !hasDeckPierConflict(fx, fz, yTop, selfId)
    );
    const pushTaperedShaft = (cx, cz, y0b, y1b, r0, r1, col) => {
      const seg = 8, ch = 0.72;
      const ringAt = (y, rad) => {
        const pts = [];
        for (let k = 0; k < seg; k++) {
          const a = (k / seg) * Math.PI * 2 + Math.PI / 8;
          const lu = Math.cos(a) * rad * ch + (Math.cos(a) > 0 ? 1 : -1) * rad * (1 - ch);
          const lv = Math.sin(a) * rad * ch + (Math.sin(a) > 0 ? 1 : -1) * rad * (1 - ch);
          pts.push([cx + tx * lu + nx * lv, y, cz + tz * lu + nz * lv]);
        }
        return pts;
      };
      const bot = ringAt(y0b, r0), top = ringAt(y1b, r1);
      for (let k = 0; k < seg; k++) {
        const kn = (k + 1) % seg;
        pushQ(fgP, fgN, fgC, bot[k], bot[kn], top[kn], top[k], col);
      }
    };
    const pushHaunchedCap = (latA, latB, dA, dB) => {
      const thickT = 0.78;
      const ax = x + nx * latA, az = z + nz * latA, bx = x + nx * latB, bz = z + nz * latB;
      const a0 = [ax - tx * thickT, yTop - dA, az - tz * thickT], a1 = [ax + tx * thickT, yTop - dA, az + tz * thickT];
      const a2 = [ax + tx * thickT, yTop + 0.10, az + tz * thickT], a3 = [ax - tx * thickT, yTop + 0.10, az - tz * thickT];
      const b0 = [bx - tx * thickT, yTop - dB, bz - tz * thickT], b1 = [bx + tx * thickT, yTop - dB, bz + tz * thickT];
      const b2 = [bx + tx * thickT, yTop + 0.10, bz + tz * thickT], b3 = [bx - tx * thickT, yTop + 0.10, bz - tz * thickT];
      pushQ(fgP, fgN, fgC, a0, b0, b3, a3, CON_ABUT);
      pushQ(fgP, fgN, fgC, b1, a1, a2, b2, CON_ABUT);
      pushQ(fgP, fgN, fgC, a3, b3, b2, a2, CON_LIP);
      pushQ(fgP, fgN, fgC, a1, b1, b0, a0, CON_SOF);
      pushQ(fgP, fgN, fgC, a0, a1, a2, a3, CON_WEB);
      pushQ(fgP, fgN, fgC, b1, b0, b3, b2, CON_WEB);
    };
    const capBottom = yTop - 1.32;
    /* Priority 1: Asymmetric Sculpted Cantilever C-Pier (compact, NO sticking-out frame!) */
    for (const latOff of [halfSpan + 1.35, halfSpan + 2.20, halfSpan + 3.05]) {
      for (const sd of [1, -1]) {
        const fx = x + nx * sd * latOff, fz = z + nz * sd * latOff;
        if (pierSpotClear(fx, fz)) {
          pushTaperedShaft(fx, fz, -0.25, 0.50, 1.25, 1.15, CON_ABUT);
          pushTaperedShaft(fx, fz, 0.50, capBottom + 0.08, 0.88, 1.04, CON_WEB);
          const armEnd = -sd * Math.max(1.25, halfSpan * 0.78);
          const outerEnd = sd * (latOff + 0.82);
          if (sd > 0) pushHaunchedCap(armEnd, outerEnd, 0.68, 1.36);
          else pushHaunchedCap(outerEnd, armEnd, 1.36, 0.68);
          _portalsAdded++;
          return true;
        }
      }
    }
    /* Priority 2: Tight Haunched Concrete Straddle Bent (strictly <= halfSpan + 2.45 m!) */
    for (const latOff of [halfSpan + 1.45, halfSpan + 2.40]) {
      const lxA = x + nx * latOff, lzA = z + nz * latOff, lxB = x - nx * latOff, lzB = z - nz * latOff;
      if (pierSpotClear(lxA, lzA) && pierSpotClear(lxB, lzB)) {
        pushTaperedShaft(lxA, lzA, -0.25, 0.48, 1.18, 1.08, CON_ABUT);
        pushTaperedShaft(lxB, lzB, -0.25, 0.48, 1.18, 1.08, CON_ABUT);
        pushTaperedShaft(lxA, lzA, 0.48, capBottom + 0.08, 0.82, 0.96, CON_WEB);
        pushTaperedShaft(lxB, lzB, 0.48, capBottom + 0.08, 0.82, 0.96, CON_WEB);
        pushHaunchedCap(-latOff - 0.68, latOff + 0.68, 1.26, 1.26);
        _portalsAdded++;
        return true;
      }
    }
    _portalsSkipped++;
    return false;
  };
  /* Pass 2: Bangun aspal kontinu, oprit/fondasi beton sebelum simpang + kepala jembatan (abutment), box-girder trapesium 3D, parapet + pagar pipa baja miring, & pilar */
  const SKIRT_CHUNKS = new Map();
  const getSkirt = ck => { let b = SKIRT_CHUNKS.get(ck); if (!b) { b = { P: [], N: [], C: [] }; SKIRT_CHUNKS.set(ck, b); } return b; };
  const pushSkirtQ = (b, a0, a1, b1, b0, nx, ny, nz, cTop, cBot) => {
    for (const [q, col] of [[a0, cTop], [a1, cTop], [b1, cBot], [a0, cTop], [b1, cBot], [b0, cBot]]) {
      b.P.push(q[0], q[1], q[2]); b.N.push(nx, ny, nz); b.C.push(col[0], col[1], col[2]);
    }
  };
  const emitSkirtPair = (pl, hwTop, hwBot, yTop, yBot, colTop, colBot, ck, nOvr) => {
    if (pl.p.length < 2) return;
    const b = getSkirt(ck);
    const N = (nOvr || pl.normals()).map(([nx, nz]) => {
      const ml = Math.hypot(nx, nz) || 1;
      return ml > 1.25 ? [nx * (1.25 / ml), nz * (1.25 / ml)] : [nx, nz];
    });
    const dy = yTop - yBot, dx = hwBot - hwTop, invL = 1 / (Math.hypot(dx, dy) || 1);
    const ny = dx * invL, nOut = dy * invL;
    for (let i = 0; i < pl.p.length - 1; i++) {
      const p0 = pl.p[i], p1 = pl.p[i + 1];
      const sdx = p1[0] - p0[0], sdz = p1[1] - p0[1], segL = Math.hypot(sdx, sdz);
      if (segL < 0.8) continue;
      const tx = sdx / segL, tz = sdz / segL;
      for (const sd of [1, -1]) {
        const aTop = [p0[0] + N[i][0] * sd * hwTop, yTop, p0[1] + N[i][1] * sd * hwTop];
        const bTop = [p1[0] + N[i + 1][0] * sd * hwTop, yTop, p1[1] + N[i + 1][1] * sd * hwTop];
        const eDx = bTop[0] - aTop[0], eDz = bTop[2] - aTop[2], eLen = Math.hypot(eDx, eDz);
        if (eLen < 0.6 || eDx * tx + eDz * tz <= 0.35 * eLen) continue;
        const aBot = [p0[0] + N[i][0] * sd * hwBot, yBot, p0[1] + N[i][1] * sd * hwBot];
        const bBot = [p1[0] + N[i + 1][0] * sd * hwBot, yBot, p1[1] + N[i + 1][1] * sd * hwBot];
        const ox = tz * sd * nOut, oz = -tx * sd * nOut;
        if (sd > 0) pushSkirtQ(b, aTop, bTop, bBot, aBot, ox, ny, oz, colTop, colBot);
        else pushSkirtQ(b, bTop, aTop, aBot, bBot, ox, ny, oz, colTop, colBot);
      }
    }
  };
  const CURB_TOP = [0.66, 0.64, 0.60], CURB_BOT = [0.42, 0.41, 0.38];
  const SHLD_TOP = [0.34, 0.35, 0.36], SHLD_BOT = [0.42, 0.40, 0.36];
  let _rt2 = performance.now(), _ri2 = 0;
  for (const { r, pl, id, y0, yfn, wfn, nOvr, cls, foot, yb, isPalDrive, rSeed } of ROAD_PREP) {
    if ((++_ri2 & 511) === 0 && performance.now() - _rt2 > 24) { await tick0(); _rt2 = performance.now(); }
    const midP = pl.at(pl.L / 2);
    const inHarmoniX = midP[0] > -795 && midP[0] < -690 && midP[1] > -1835 && midP[1] < -1720;
    const inTomangX = !yb && midP[0] > -3538 && midP[0] < -3435 && midP[1] > -502 && midP[1] < -418;
    const nearNorthEdge = midP[1] < -1945 && midP[0] > -820 && midP[0] < -680;
    /* Hanya jalur BRT permukaan (at-grade) yang dicat merah bata; jalan layang Koridor 13 pakai aspal abu-abu gelap realistis di atas box-girder precast! */
    const paintBus = r.c === 'busway' && !yb && r.bk !== 'fly' && !inHarmoniX && !inTomangX && !nearNorthEdge && pl.L >= 24;
    const isKor13Fly = r.c === 'busway' && r.bk === 'fly' && midP[1] > 5500;
    const noZeb = (r.bk === 'fly' || r.bk === 'underpass' || r.bk === 'arch' || r.bk === 'tol_merak' || r.id === TOL_MERAK_UNDERPASS_ID || inTomangX || /^motorway/.test(r.c || '')) ? 8 : 0;
    const flags = (r.o ? 0 : 1) + (paintBus ? 2 : 0) + (foot ? 4 : 0) + noZeb;
    const ckRoad = roadChunkKey(...pl.p[0]);
    Bs.add(ckRoad, ribbon(pl, isPalDrive ? Math.min(r.w, 4.0) : r.w, y0, [r.w, r.ln, flags], [pl.L, cls], id, yfn, wfn, nOvr));
    if (SIDEWALK.has(r.c) && !yb && !r.underpass && !inTomangX && !SCBD_UP_SLIP_IDS.has(r.id) && r.id !== TOL_MERAK_UNDERPASS_ID) {
      const ySw = 0.222 + ((rSeed % 37) / 37) * 0.024;
      Bw.add(ckRoad, ribbon(pl, r.w + 4.2, ySw, [r.w + 4.2, 1, 4], [pl.L, 0], -1));
      emitSkirtPair(pl, r.w * 0.5 + 2.08, r.w * 0.5 + 2.28, ySw, -0.05, CURB_TOP, CURB_BOT, ckRoad, nOvr);
    } else if (!yb && !r.underpass && !foot && !inTomangX && !SCBD_UP_SLIP_IDS.has(r.id) && cls >= 2) {
      const hwR = (isPalDrive ? Math.min(r.w, 4.0) : r.w) * 0.5;
      emitSkirtPair(pl, hwR, hwR + 0.45, y0, -0.04, SHLD_TOP, SHLD_BOT, ckRoad, nOvr);
    }
    /* Simpan kandidat zebra-cross prosedural yang benar-benar dicat shader ground.js (cls > 3.5, L > 40, bukan busway/flyover/tol) */
    if (!yb && !r.underpass && !noZeb && r.c !== 'busway' && cls > 3.5 && pl.L > 40 && ctx.WORLD_ANCHORS) {
      for (const zs of [4.5, pl.L - 4.5]) {
        const [zx, zz, ztx, ztz] = pl.at(zs);
        const nx = ztz, nz = -ztx, halfSpan = r.w * 0.5 + 1.15;
        ctx.WORLD_ANCHORS._procXw = ctx.WORLD_ANCHORS._procXw || [];
        ctx.WORLD_ANCHORS._procXw.push({
          kind: 'proc', rdId: r.id, s: zs,
          p0: [zx + nx * halfSpan, zz + nz * halfSpan],
          p1: [zx - nx * halfSpan, zz - nz * halfSpan],
          mid: [zx, zz], L: halfSpan * 2, w: 4.0, y: 0.24, activePeds: 0
        });
      }
    }
    if (yb) {
      const NV = nOvr || pl.normals();
      const mkSide = sd => new PL(pl.p.map((p, i) => {
        const wi = wfn ? wfn(pl.c[i]) : r.w, off = wi * 0.5 + 0.16;
        return [p[0] + NV[i][0] * off * sd, p[1] + NV[i][1] * off * sd];
      }));
      const L = mkSide(1), Rr = mkSide(-1);
      if (r.bk === 'kali') {
        if (!foot && r.c !== 'busway') {
          for (const side of [L, Rr]) {
            const p0 = side.p[0], p1 = side.p[side.p.length - 1];
            if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) >= 4) KALI_PARAPETS.push({ pts: side.p, yfn, c: pl.c, id, rid: r.id });
          }
        }
      } else if (r.bk === 'arch') {
        if (TOMANG_OUTER_IDS.has(r.id)) {
          for (let i = 0; i < L.p.length - 1; i++) {
            const ya = yfn(pl.c[i]), yb2 = yfn(pl.c[i + 1]);
            if (Math.max(ya, yb2) < y0 + 1.35) continue;
            TOMANG_PARAPETS.push({ a: L.p[i], b: L.p[i + 1], ya, yb: yb2, id, idx: i });
            if (Math.max(ya, yb2) >= y0 + 1.8) {
              Bp.meta = [id, 0, -1, 0];
              Bp.slopedWall(L.p[i], L.p[i + 1], Math.max(0.2, ya - 0.65), ya - 0.04, Math.max(0.2, yb2 - 0.65), yb2 - 0.04, 0.26, [3, 4, 0, 99], 3);
            }
          }
        } else if (SUDIRMAN_BRIDGE_IDS.has(r.id)) {
          /* Jembatan Sudirman Dukuh Atas: balok tepi beton tebal & parapet bersih hanya di sisi luar (nol dinding tengah di antara Sudirman & Koridor 1!) */
          if (SUDIRMAN_OUTER_IDS.has(r.id)) {
            const side = r.id === 'w453253825' ? Rr : L;
            for (let i = 0; i < side.p.length - 1; i++) {
              if (Math.hypot(side.p[i + 1][0] - side.p[i][0], side.p[i + 1][1] - side.p[i][1]) < 0.25) continue;
              const ya = yfn(pl.c[i]), yb2 = yfn(pl.c[i + 1]);
              if (Math.max(ya, yb2) < y0 + 1.15) continue;
              TOMANG_PARAPETS.push({ a: side.p[i], b: side.p[i + 1], ya, yb: yb2, id, idx: i });
              Bp.meta = [id, 0, -1, 0];
              Bp.slopedWall(side.p[i], side.p[i + 1], Math.max(0.22, ya - 1.05), ya - 0.03, Math.max(0.22, yb2 - 1.05), yb2 - 0.03, 0.34, [3, 4, 0, 99], 3);
            }
          }
          /* Pelat balok soffit bawah jembatan di sisi luar area rel KRL (bebas ruang bebas rel z=2055..2085!) */
          for (let s = 26; s < pl.L - 22; s += 30) {
            const [px, pz, tx, tz] = pl.at(s), ym = yfn(s);
            if (ym >= 3.6 && (pz < 2046 || pz > 2092)) PIERS.push([px, pz, Math.atan2(-tz, tx), ym - 1.05, Math.min(7.2, r.w * 0.72)]);
          }
        }
      } else if (r.bk === 'tol_merak') {
        /* Tanggul Elevated Tol Jakarta–Merak (+4.65 m): dek beton struktural 0.72 m di atas Terowongan Tanjung Duren Selatan (w406822994)
           & dinding penahan tanah beton padat sampai y = -0.15 m di luar terowongan (NOL KALI_PARAPETS kuning!) */
        const dSegUp = (px, pz) => {
          const ux = -3923.5 - (-3914.0), uz = -15.5 - 17.0, l2 = ux * ux + uz * uz;
          const t = Math.max(0, Math.min(1, ((px - (-3914.0)) * ux + (pz - 17.0) * uz) / l2));
          return Math.hypot(px - (-3914.0 + t * ux), pz - (17.0 + t * uz));
        };
        const hwTm = (r.w || 9.6) * 0.5 + 0.16;
        for (let i = 0; i < pl.p.length - 1; i++) {
          const pA = pl.p[i], pB = pl.p[i + 1], nA = NV[i], nB = NV[i + 1];
          const yA = yfn(pl.c[i]), yB = yfn(pl.c[i + 1]);
          if (Math.max(yA, yB) < y0 + 0.20) continue;
          const mx = (pA[0] + pB[0]) * 0.5, mz = (pA[1] + pB[1]) * 0.5;
          const overUp = dSegUp(mx, mz) < 8.4;
          const yBotA = overUp ? Math.max(y0, yA - 0.72) : -0.15;
          const yBotB = overUp ? Math.max(y0, yB - 0.72) : -0.15;
          const aL0 = [pA[0] + nA[0] * hwTm, yA - 0.03, pA[1] + nA[1] * hwTm];
          const bL0 = [pB[0] + nB[0] * hwTm, yB - 0.03, pB[1] + nB[1] * hwTm];
          const aL1 = [pA[0] + nA[0] * hwTm, yBotA,     pA[1] + nA[1] * hwTm];
          const bL1 = [pB[0] + nB[0] * hwTm, yBotB,     pB[1] + nB[1] * hwTm];
          const aR0 = [pA[0] - nA[0] * hwTm, yA - 0.03, pA[1] - nA[1] * hwTm];
          const bR0 = [pB[0] - nB[0] * hwTm, yB - 0.03, pB[1] - nB[1] * hwTm];
          const aR1 = [pA[0] - nA[0] * hwTm, yBotA,     pA[1] - nA[1] * hwTm];
          const bR1 = [pB[0] - nB[0] * hwTm, yBotB,     pB[1] - nB[1] * hwTm];
          const wallC = overUp ? CON_LIP : CON_OPR;
          pushQ(fgP, fgN, fgC, aL0, bL0, bL1, aL1, wallC);
          pushQ(fgP, fgN, fgC, bR0, aR0, aR1, bR1, wallC);
          if (overUp) {
            /* Plafon beton solid di atas terowongan underpass -> nol celah tembus langit! */
            pushQ(fgP, fgN, fgC, aL1, bL1, bR1, aR1, CON_SOF);
          }
        }
      } else if (r.bk === 'fly') {
        /* 1) CONTINUOUS 3D TRAPEZOIDAL BOX-GIRDER + ZERO-OVERLAP LOW CONCRETE OPRIT FOUNDATION + ABUTMENT! */
        const ownTouchIds = new Set();
        for (const endPt of [pl.p[0], pl.p[pl.p.length - 1]]) {
          const gx = Math.floor(endPt[0] / GRS_C), gz = Math.floor(endPt[1] / GRS_C);
          for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
            for (const s of GND_ROAD_SEGS.get((gx + ox) + ',' + (gz + oz)) || []) {
              const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
              const u = Math.max(0, Math.min(1, ((endPt[0] - s[0]) * dx + (endPt[1] - s[1]) * dz) / l2));
              if (Math.hypot(s[0] + dx * u - endPt[0], s[1] + dz * u - endPt[1]) < s[4] + 3.2) ownTouchIds.add(s[5]);
            }
          }
        }
        const isUpperFly = (r.ly || 1) >= 2 || (r.y || 0) >= 9.5;
        const ringsG = [];
        for (let i = 0; i < pl.p.length; i++) {
          const p = pl.p[i], n = NV[i], s = pl.c[i], yt = yfn(s), hA = Math.max(0, yt - y0);
          const wi = wfn ? wfn(s) : r.w;
          const hwTop = wi * 0.5 + 0.26, hwBot = Math.max(0.75, wi * 0.5 - 0.85), hwBase = hwTop + 0.16;
          /* Oprit / Fondasi beton penuh hanya di pangkal rendah (0.10 < hA < 2.55 m) & 100% bebas jalan sejajar/melintang/underpass/rel/kali! */
          const distFromGrade = Math.min((r._dA ?? 9999) + s, (r._dB ?? 9999) + (pl.L - s));
          const nearTouch = distFromGrade < 8.5 && hA < 1.15;
          const igIds = nearTouch ? ownTouchIds : null;
          const blockedBySurface = isUpperFly || hA >= 2.55 || hA <= 0.10 ||
            hitsGroundObstacle(p[0], p[1], { roadPad: hwBase + 1.55, railPad: hwBase + 2.2, waterPad: hwBase + 1.6, bldgPad: -1, ignoreRoadIds: igIds }) ||
            hitsGroundObstacle(p[0] + n[0] * hwBase, p[1] + n[1] * hwBase, { roadPad: 1.45, railPad: 2.0, waterPad: 1.4, bldgPad: -1, ignoreRoadIds: igIds }) ||
            hitsGroundObstacle(p[0] - n[0] * hwBase, p[1] - n[1] * hwBase, { roadPad: 1.45, railPad: 2.0, waterPad: 1.4, bldgPad: -1, ignoreRoadIds: igIds });
          const oprit = !blockedBySurface;
          /* Lengkungan bawah dek (haunched arch girder) khas Simpang Susun Tomang di atas Jl. Tomang Raya (foto Street View 2025!):
             ramping di tengah bentang (1.02m) dan melengkung menebal mulus (2.35m) saat menumpu ke pilar/fondasi abutment utara & selatan! */
          let D = THREE.MathUtils.smoothstep(hA, 0.55, 2.6) * 1.18;
          if (TOMANG_BRANDED_PIER_IDS.has(r.id) && p[1] >= -505 && p[1] <= -426 && hA > 3.2) {
            const zMid = r.id === 'w320149214' ? -468.0 : r.id === 'w320149211' ? -465.0 : -461.0;
            const uSpan = Math.min(1, Math.abs(p[1] - zMid) / 33.5);
            D = 1.02 + Math.pow(uSpan, 2.15) * 1.32;
          }
          const yEdge = yt - 0.04, yLip = yt - Math.min(0.32, Math.max(0.14, D * 0.32)), yBot = yt - Math.max(0.22, D);
          ringsG.push({
            hA, D, oprit, hwTop, hwBase, yEdge, yLip, yBot, p, n,
            pts: [
              [p[0] + n[0] * hwTop, yEdge, p[1] + n[1] * hwTop],
              [p[0] + n[0] * hwTop, yLip,  p[1] + n[1] * hwTop],
              [p[0] + n[0] * hwBot, yBot,  p[1] + n[1] * hwBot],
              [p[0] - n[0] * hwBot, yBot,  p[1] - n[1] * hwBot],
              [p[0] - n[0] * hwTop, yLip,  p[1] - n[1] * hwTop],
              [p[0] - n[0] * hwTop, yEdge, p[1] - n[1] * hwTop],
            ],
            opPts: [
              [p[0] + n[0] * hwTop,  yEdge, p[1] + n[1] * hwTop],
              [p[0] + n[0] * hwTop,  yLip,  p[1] + n[1] * hwTop],
              [p[0] + n[0] * hwBase, -0.25, p[1] + n[1] * hwBase],
              [p[0] - n[0] * hwBase, -0.25, p[1] - n[1] * hwBase],
              [p[0] - n[0] * hwTop,  yLip,  p[1] - n[1] * hwTop],
              [p[0] - n[0] * hwTop,  yEdge, p[1] - n[1] * hwTop],
            ]
          });
        }
        /* Histeresis oprit (hilangkan kedipan 1-simpul saat melintasi jalan kecil agar nol lubang segitiga di transisi jembatan!) */
        for (let i = 1; i < ringsG.length - 1; i++) {
          if (ringsG[i].oprit !== ringsG[i - 1].oprit && ringsG[i].oprit !== ringsG[i + 1].oprit) {
            ringsG[i].oprit = ringsG[i - 1].oprit;
          }
        }
        /* Simpan penanda oprit per vertex agar pilar tidak menumpuk di dalam fondasi beton padat */
        const opritFlags = ringsG.map(rg => rg.oprit);
        const fCols = [CON_LIP, CON_WEB, CON_SOF, CON_WEB, CON_LIP];
        const opCols = [CON_LIP, CON_OPR, CON_SOF, CON_OPR, CON_LIP];
        for (let i = 0; i < ringsG.length - 1; i++) {
          const rA = ringsG[i], rB = ringsG[i + 1];
          if (Math.max(rA.hA, rB.hA) < 0.04) continue;
          if (rA.oprit && rB.oprit) {
            /* FONDASI BETON PENAHAN TIMBUNAN (OPRIT / MSE RETAINING WALL) solid dari bibir dek sampai y=0! */
            pushQ(fgP, fgN, fgC, rA.opPts[0], rB.opPts[0], rB.opPts[1], rA.opPts[1], opCols[0]);
            pushQ(fgP, fgN, fgC, rA.opPts[1], rB.opPts[1], rB.opPts[2], rA.opPts[2], opCols[1]);
            pushQ(fgP, fgN, fgC, rA.opPts[3], rB.opPts[3], rB.opPts[4], rA.opPts[4], opCols[3]);
            pushQ(fgP, fgN, fgC, rA.opPts[4], rB.opPts[4], rB.opPts[5], rA.opPts[5], opCols[4]);
            /* Pilaster beton vertikal tiap ~10m pada dinding oprit -> detail teknik sipil realistis! */
            if (i % 2 === 1 && Math.min(rA.yLip, rB.yLip) > 0.8) {
              for (const sd of [1, -1]) {
                const px = rA.p[0] + rA.n[0] * (rA.hwTop + 0.08) * sd, pz = rA.p[1] + rA.n[1] * (rA.hwTop + 0.08) * sd;
                const dpx = (rB.p[0] - rA.p[0]) * 0.08, dpz = (rB.p[1] - rA.p[1]) * 0.08;
                const a0 = [px - dpx, rA.yLip, pz - dpz], a1 = [px + dpx, rA.yLip, pz + dpz];
                const b0 = [px - dpx + rA.n[0] * 0.14 * sd, 0.0, pz - dpz + rA.n[1] * 0.14 * sd];
                const b1 = [px + dpx + rA.n[0] * 0.14 * sd, 0.0, pz + dpz + rA.n[1] * 0.14 * sd];
                if (sd > 0) pushQ(fgP, fgN, fgC, a0, a1, b1, b0, CON_ABUT);
                else pushQ(fgP, fgN, fgC, a1, a0, b0, b1, CON_ABUT);
              }
            }
          } else {
            /* BENTANG JEMBATAN BOX-GIRDER TRAPESIUM TERBUKA di atas simpang! */
            for (let k = 0; k < 5; k++) pushQ(fgP, fgN, fgC, rA.pts[k], rB.pts[k], rB.pts[k + 1], rA.pts[k + 1], fCols[k]);
            /* KEPALA JEMBATAN (CONCRETE BRIDGE ABUTMENT HEADWALL + COLLAR SKIRT) rapat di peralihan oprit -> jembatan terbuka! */
            if (rA.oprit !== rB.oprit) {
              const ab = rA.oprit ? rA : rB;
              const flip = !rA.oprit;
              const q = ab.opPts;
              if (!flip) {
                pushQ(fgP, fgN, fgC, q[1], q[4], q[3], q[2], CON_ABUT);
                pushQ(fgP, fgN, fgC, q[0], q[5], q[4], q[1], CON_LIP);
              } else {
                pushQ(fgP, fgN, fgC, q[4], q[1], q[2], q[3], CON_ABUT);
                pushQ(fgP, fgN, fgC, q[5], q[0], q[1], q[4], CON_LIP);
              }
            }
          }
        }
        /* Tutup ujung potongan box-girder HANYA di ujung bebas tepi slab (bukan di sambungan antar-segmen jalan tol!) */
        for (const [ri, flip, isConn] of [[0, false, !!r._connA], [ringsG.length - 1, true, !!r._connB]]) {
          if (isConn) continue;
          const rg = ringsG[ri];
          if (rg.D > 0.35) {
            const q = rg.oprit ? rg.opPts : rg.pts;
            if (!flip) { pushQ(fgP, fgN, fgC, q[0], q[1], q[4], q[5], CON_WEB); pushQ(fgP, fgN, fgC, q[1], q[2], q[3], q[4], CON_WEB); }
            else       { pushQ(fgP, fgN, fgC, q[5], q[4], q[1], q[0], CON_WEB); pushQ(fgP, fgN, fgC, q[4], q[3], q[2], q[1], CON_WEB); }
          }
        }
        /* 2) OUTER CONCRETE PARAPET + KORIDOR 13 BETAWI GIGI BALANG TRIM + SLOPED STEEL RAILING */
        for (const [side, sideSign] of [[L, 1], [Rr, -1]]) {
          let postAcc = 0;
          for (let i = 0; i < side.p.length - 1; i++) {
            const a = side.p[i], b = side.p[i + 1], ya = yfn(pl.c[i]), yb2 = yfn(pl.c[i + 1]);
            if (Math.max(ya, yb2) < y0 + 0.45) continue;
            const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5, my = (ya + yb2) * 0.5;
            if (nearParallelFly3D(mx, mz, my, r.id)) continue;
            Bp.meta = [id, 0, -1, 0];
            Bp.slopedWall(a, b, Math.max(y0, ya - 0.14), ya + 0.78, Math.max(y0, yb2 - 0.14), yb2 + 0.78, 0.28, [3, 4, 0, 99], 3);
            if (isKor13Fly) {
              /* Pita ornamen Gigi Balang Betawi (kuning-hijau) khas pagar layang Koridor 13 CSW-Tendean-Ciledug! */
              const dx = b[0] - a[0], dz = b[1] - a[1], sl = Math.hypot(dx, dz) || 1;
              const ox = (dz / sl) * 0.19 * sideSign, oz = (-dx / sl) * 0.19 * sideSign;
              const g0 = [a[0] + ox, ya + 0.34, a[1] + oz], g1 = [b[0] + ox, yb2 + 0.34, b[1] + oz];
              const g2 = [b[0] + ox, yb2 + 0.62, b[1] + oz], g3 = [a[0] + ox, ya + 0.62, a[1] + oz];
              const y2 = [b[0] + ox, yb2 + 0.84, b[1] + oz], y3 = [a[0] + ox, ya + 0.84, a[1] + oz];
              if (sideSign > 0) {
                pushQ(fgP, fgN, fgC, g0, g1, g2, g3, K13_GRN);
                pushQ(fgP, fgN, fgC, g3, g2, y2, y3, K13_YEL);
              } else {
                pushQ(fgP, fgN, fgC, g1, g0, g3, g2, K13_GRN);
                pushQ(fgP, fgN, fgC, g2, g3, y3, y2, K13_YEL);
              }
            }
            pushTubeSeg(a, b, ya + 0.96, yb2 + 0.96, 0.035, 0.035);
            pushTubeSeg(a, b, ya + 1.18, yb2 + 1.18, 0.04, 0.04);
            const segL = Math.hypot(b[0] - a[0], b[1] - a[1]);
            for (let t = Math.max(0, 3.0 - postAcc); t <= segL; t += 3.0) {
              const f = t / Math.max(0.01, segL);
              pushPost(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, ya + (yb2 - ya) * f + 0.74, ya + (yb2 - ya) * f + 1.22, 0.038);
            }
            postAcc = (postAcc + segL) % 3.0;
          }
        }
        /* Pilar penumpu: cari median/bahu jalan terdekat (geser ±3..12 m bila mengenai lajur), pakai sculpted C-pier / tight bent bila 100% bebas jalan/kanal/gedung, atau clear-span bersih! */
        let lastPierS = -999;
        for (let s = 16; s < pl.L - 12; s += 26) {
          const yy = yfn(s);
          if (yy <= 3.8) continue;
          const wi = wfn ? wfn(s) : r.w;
          const pierPad = Math.max(1.25, Math.min(wi * 0.52, 3.2) * 0.25 + 0.65);
          let placed = false;
          for (const ds of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
            const sTry = s + ds;
            if (sTry < 10 || sTry > pl.L - 8 || sTry - lastPierS < 11.5) continue;
            const yTry = yfn(sTry);
            if (yTry <= 3.8) continue;
            let vi = 0; while (vi < pl.c.length - 1 && pl.c[vi] < sTry) vi++;
            if (opritFlags[vi]) continue;
            const [xt, zt, txt, tzt] = pl.at(sTry);
            if (xt >= -3540 && xt <= -3445 && zt >= -492 && zt <= -422) continue;
            if (TOMANG_BRANDED_PIER_IDS.has(r.id) && xt >= -3555 && xt <= -3445 && zt >= -550 && zt <= -395) continue;
            if (Math.hypot(xt + 3221.0, zt - 6222.0) < 46) continue;
            const wt = wfn ? wfn(sTry) : r.w;
            const halfW = Math.min(wt * 0.52, 3.2) * 0.5 + 0.65;
            if (footingClear5(xt, zt, txt, tzt, 1.35, halfW, { roadPad: 1.25, railPad: 1.8, waterPad: 1.45, bldgPad: 0.75 })) {
              PIERS.push([xt, zt, Math.atan2(-tzt, txt), Math.max(1.8, yTry - 1.18), wt * 0.52]);
              lastPierS = sTry;
              if (ds !== 0) _piersShifted++;
              placed = true;
              break;
            }
          }
          if (!placed && yy > 5.8) {
            let vi = 0; while (vi < pl.c.length - 1 && pl.c[vi] < s) vi++;
            if (!opritFlags[vi]) {
              const [x, z, tx, tz] = pl.at(s);
              if (!(x >= -3540 && x <= -3445 && z >= -492 && z <= -422) && !(TOMANG_BRANDED_PIER_IDS.has(r.id) && x >= -3555 && x <= -3445 && z >= -550 && z <= -395) && Math.hypot(x + 3221.0, z - 6222.0) >= 46) {
                if (tryPushSculptedBent(x, z, tx, tz, yy - 1.15, wi * 0.5, r.id)) lastPierS = s;
              }
            }
          }
        }
      } else {
        /* Pilar untuk jembatan non-fly (jpo / kali tinggi) */
        for (let s = 16; s < pl.L - 12; s += 26) {
          const yy = yfn(s);
          if (yy > 3.2) {
            const [x, z, tx, tz] = pl.at(s);
            PIERS.push([x, z, Math.atan2(-tz, tx), Math.max(1.8, yy - 0.8), r.w * 0.52]);
          }
        }
      }
      if (r.bk === 'jpo') {
        for (let i = 0; i < pl.p.length - 1; i++) { const a = pl.p[i], b = pl.p[i + 1], ya = yfn(pl.c[i]), yb2 = yfn(pl.c[i + 1]); JPOSEG.push([a, b, ya, yb2, r.w, r._jpoTyp || 'std']); JPO_CLEAR.push([a, b]); }
      }
    }
    if (['footway', 'pedestrian'].includes(r.c) && !yb && !r.underpass && pl.L > 30) for (let s = 20; s < pl.L - 5; s += 60) { const [x, z, tx, tz] = pl.at(s), lx = x + tz * (r.w / 2 + 0.8), lz = z - tx * (r.w / 2 + 0.8); if (!window.__elevDeckAt(lx, lz, 3.0)) LAMPS.push([lx, lz, 5.5, Math.atan2(-tx, -tz), 1.0]); }
    if (cls >= 4 && !yb && !r.underpass && r.id !== TOL_MERAK_UNDERPASS_ID) { const tier = cls >= 6 ? 0.0 : 0.5, radL = cls >= 6 ? 11.2 : 9.0; for (let s = 10; s < pl.L - 4; s += 34) for (const sd of [1, -1]) { const [x, z, tx, tz] = pl.at(s), lx = x + tz * sd * (r.w / 2 + 1.4), lz = z - tx * sd * (r.w / 2 + 1.4); if (!window.__elevDeckAt(lx, lz, 3.0)) LAMPS.push([lx, lz, radL, Math.atan2(-tx * sd, -tz * sd), tier]); } }
    ROADS.push({ r, pl, id, y0, yfn });
  }
  if (fgP.length) {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fgP, 3));
    fg.setAttribute('normal', new THREE.Float32BufferAttribute(fgN, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(fgC, 3));
    const fm = new THREE.Mesh(fg, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 2 }), 'flyGirder'));
    fm.castShadow = fm.receiveShadow = true; scene.add(fm);
  }
  if (stP.length) {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(stP, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(stN, 3));
    const sm = new THREE.Mesh(sg, patch(new THREE.MeshStandardMaterial({ color: 0xbcc4cc, roughness: 0.36, metalness: 0.72, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }), 'flySteel'));
    sm.castShadow = sm.receiveShadow = true; scene.add(sm);
  }
  Bs.flush(groundMat(2), { keepForPicking: true }).forEach(m => PICK.push(m)); Bw.flush(groundMat(3));
  // simpang: isi celah miter antar ribbon dengan cakram aspal setinggi ruas tertinggi di simpang minus 8 mm (kecualikan ruas underpass!)
  const JN = ROAD_JN, Bj = new Buckets(), Bjs = new Buckets();
  for (const rd of ROADS) { const r = rd.r; if ((ROADCLS[r.c] || [0, 0])[1] < 2 || r.y || r.underpass || r.id === TOMANG_UP_GORE_ID) continue; for (const e of [0, 1]) { const p = e ? rd.pl.p[rd.pl.p.length - 1] : rd.pl.p[0], k = Math.round(p[0]) + ',' + Math.round(p[1]);
    const j = JN.get(k) || { p, n: 0, w: 0, maxY: 0.28, side: false }; j.n++; j.w = Math.max(j.w, r.w); j.maxY = Math.max(j.maxY, rd.y0); j.side ||= SIDEWALK.has(r.c); JN.set(k, j); } }
  const disk = (x, z, rad, y) => { const g = new THREE.CircleGeometry(rad, 20).rotateX(-Math.PI / 2); g.translate(x, y, z); g.deleteAttribute('uv'); groundAttrs(g); const a = g.attributes.aRoad; for (let i = 0; i < a.count; i++) a.setXYZ(i, rad * 2, 1, 4 * 0); return g; };
  let jIdx = 0;
  for (const j of JN.values()) if (j.n >= 2) { jIdx++;
    const jStag = ((jIdx % 23) / 23) * 0.012;
    Bj.add(roadChunkKey(...j.p), disk(j.p[0], j.p[1], j.w * 0.52, j.maxY - 0.016 - jStag * 0.4));
    if (j.side) {
      const ckJ = roadChunkKey(...j.p), rIn = j.w * 0.52 + 2.08, rOut = rIn + 0.20, yTopJ = 0.202 + jStag;
      Bjs.add(ckJ, disk(j.p[0], j.p[1], j.w * 0.52 + 2.1, yTopJ));
      const bSk = getSkirt(ckJ), segJ = 20;
      for (let s = 0; s < segJ; s++) {
        const a0 = (s / segJ) * Math.PI * 2, a1 = ((s + 1) / segJ) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const mx = Math.cos((a0 + a1) * 0.5), mz = Math.sin((a0 + a1) * 0.5);
        pushSkirtQ(bSk,
          [j.p[0] + c0 * rIn, yTopJ, j.p[1] + s0 * rIn],
          [j.p[0] + c1 * rIn, yTopJ, j.p[1] + s1 * rIn],
          [j.p[0] + c1 * rOut, -0.05, j.p[1] + s1 * rOut],
          [j.p[0] + c0 * rOut, -0.05, j.p[1] + s0 * rOut],
          mx * 0.78, 0.62, mz * 0.78, CURB_TOP, CURB_BOT
        );
      }
    }
  }
  /* Disk simpang pakai pure-units polygonOffset sedikit di bawah ruas jalan (-4 vs -6) & trotoar (-1 vs -2) -> NOL z-fighting di persimpangan! */
  Bj.flush(groundMat(2, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 }));
  Bjs.flush(groundMat(3, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -1 }));
  {
    const skirtMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }), 'roadSkirt');
    for (const b of SKIRT_CHUNKS.values()) {
      if (!b.P.length) continue;
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
      sg.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
      sg.setAttribute('color', new THREE.Float32BufferAttribute(b.C, 3));
      sg.computeBoundingSphere();
      attachCpuDropOnUpload(sg, false);
      const sm = new THREE.Mesh(sg, skirtMat);
      sm.castShadow = false; sm.receiveShadow = true; sm.frustumCulled = true;
      sm.matrixAutoUpdate = false; sm.updateMatrix();
      scene.add(sm);
    }
  }
  // zebra cross dari way OSM footway=crossing (dedup spatial hash 16m anti tumpang-tindih + bebas ujung tepi peta!)
  const Bz = new Buckets(), xwGrid = new Map(), XWC = 16;
  const nearXw = (mx, mz, lim) => {
    const gx = Math.floor(mx / XWC), gz = Math.floor(mz / XWC);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const b = xwGrid.get((gx + dx) + ',' + (gz + dz));
      if (!b) continue;
      for (let i = 0; i < b.length; i++) if (Math.hypot(b[i][0] - mx, b[i][1] - mz) < lim) return true;
    }
    return false;
  };
  const addXwPt = (mx, mz) => { const k = Math.floor(mx / XWC) + ',' + Math.floor(mz / XWC); let b = xwGrid.get(k); if (!b) { b = []; xwGrid.set(k, b); } b.push([mx, mz]); };
  let xwIdx = 0;
  for (const a of (DX.xw?.d || [])) {
    const pl = new PL(pts2(a)); if (pl.L < 2.2 || pl.L > 42) continue;
    const m = pl.at(pl.L * 0.5);
    if (m[1] < SZ0 + 25 || m[1] > SZ1 - 25 || m[0] < SX0 + 25 || m[0] > SX1 - 25) continue;
    if (nearXw(m[0], m[1], 5.5)) continue;
    addXwPt(m[0], m[1]); xwIdx++;
    Bz.add(roadChunkKey(...pl.p[0]), ribbon(pl, 3.2, 0.620 + ((xwIdx % 17) / 17) * 0.016, [3.2, 1, 0], [pl.L, 0], -1));
    if (ctx.WORLD_ANCHORS) {
      ctx.WORLD_ANCHORS.crosswalks.push({
        kind: 'osm', pl, p0: pl.p[0], p1: pl.p[pl.p.length - 1],
        mid: [m[0], m[1]], L: pl.L, w: 3.2, y: 0.24, activePeds: 0
      });
    }
  }
  if (ctx.WORLD_ANCHORS && ctx.WORLD_ANCHORS._procXw) {
    const xws = ctx.WORLD_ANCHORS.crosswalks;
    for (const pxw of ctx.WORLD_ANCHORS._procXw) {
      const mx = pxw.mid[0], mz = pxw.mid[1];
      if (mx < SX0 + 25 || mx > SX1 - 25 || mz < SZ0 + 25 || mz > SZ1 - 25) continue;
      if (nearXw(mx, mz, 8.5)) continue;
      addXwPt(mx, mz);
      xws.push(pxw);
    }
    delete ctx.WORLD_ANCHORS._procXw;
  }
  Bz.flush(groundMat(10));
  if (Bp.p.length) { const m = new THREE.Mesh(Bp.build(), buildingMat()); m.castShadow = m.receiveShadow = true; scene.add(m); }
  /* JPO JAKARTA 3 TIPOLOGI ARSITEKTUR NYATA (bukan 1 kotak kaca biru generik!):
     1) 'tol' (JPO Tol Jasa Marga, e.g. JPO GT Tomang): kisi-kisi louver aluminium putih horizontal rapat + kasa anti-lempar gelap + atap datar baja modern;
     2) 'dki' (JPO Revitalisasi DKI Thamrin/Sudirman/Merdeka/Senen/S.Parman): dek kayu conwood hangat + rusuk portal parametrik putih-perunggu + skylight + LED emas malam;
     3) 'std' (JPO Arteri Standar): rangka truss baja galvanis matte + atap polikarbonat netral lembut! */
  if (JPOSEG.length) {
    const G = [], GLED = [], GCAN = [], M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Yv = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1);
    const pushTo = (arr, g, col, ang, cx, cy, cz, rx = 0, rz = 0, ly = 0, lz = 0) => {
      g.deleteAttribute('uv'); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(0, ly, lz);
      Q.setFromAxisAngle(Yv, ang); M4.compose(P.set(cx, cy, cz), Q, S1); g.applyMatrix4(M4);
      arr.push(colorize(g.toNonIndexed(), () => col));
    };
    const box = (w, h, d, ly, lz, col, ang, cx, cy, cz, arr = G, rx = 0, rz = 0) => pushTo(arr, new THREE.BoxGeometry(w, h, d), col, ang, cx, cy, cz, rx, rz, ly, lz);
    const STL = [0.24, 0.27, 0.31], DKSTL = [0.18, 0.20, 0.23], WHT = [0.90, 0.90, 0.89], CRM = [0.93, 0.91, 0.87];
    const GRY = [0.56, 0.58, 0.60], SILV = [0.74, 0.76, 0.78], TEAK = [0.54, 0.37, 0.22], BRZ = [0.74, 0.48, 0.26];
    const CAN_STD = [0.68, 0.75, 0.80], CAN_SMK = [0.24, 0.29, 0.34], CAN_CLR = [0.76, 0.83, 0.86];
    const LED_GOLD = [1.0, 0.84, 0.52], LED_WHT = [0.92, 0.96, 1.0];
    for (const [a, b, ya, yb, w, typ] of JPOSEG) {
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.5) continue;
      const ang = Math.atan2(-dz, dx), cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, cy = (ya + yb) / 2, W = Math.max(w, 2.8);

      if (typ === 'tol') {
        /* 1) JPO TOL JASA MARGA (horizontal white aluminum louvers + anti-throw smoked screen + sleek flat metal roof) */
        box(l + 0.3, 0.52, W + 0.16, -0.28, 0, STL, ang, cx, cy, cz);
        for (const sd of [-1, 1]) {
          box(l + 0.36, 0.60, 0.16, -0.22, sd * (W / 2 + 0.10), WHT, ang, cx, cy, cz); // fascia beton/ACP putih bawah
          /* 7 bilah kisi-kisi louver aluminium putih horizontal khas JPO Tol Jakarta (persis foto JPO GT Tomang!) */
          for (const ry of [0.28, 0.56, 0.84, 1.12, 1.40, 1.68, 1.96]) {
            box(l + 0.24, 0.08, 0.10, ry, sd * (W / 2 + 0.09), WHT, ang, cx, cy, cz);
          }
          box(l + 0.26, 0.12, 0.12, 2.34, sd * (W / 2 + 0.06), STL, ang, cx, cy, cz); // balok tepi atas louver
          /* kasa anti-lempar / kaca asap tipis di belakang kisi-kisi */
          box(l, 2.05, 0.04, 1.15, sd * (W / 2 + 0.01), CAN_SMK, ang, cx, cy, cz, GCAN);
          /* lis fascia atap datar putih + talang tipis */
          box(l + 0.44, 0.24, 0.16, 2.94, sd * (W / 2 + 0.46), WHT, ang, cx, cy, cz);
        }
        /* atap datar metal standing-seam penuh + plafon putih bersih + lampu neon koridor */
        box(l + 0.44, 0.10, W + 0.96, 2.90, 0, WHT, ang, cx, cy, cz);
        box(l + 0.46, 0.10, W + 1.02, 3.00, 0, GRY, ang, cx, cy, cz);
        box(l + 0.18, 0.06, 0.18, 2.82, 0, LED_WHT, ang, cx, cy, cz, GLED);
        const nRib = Math.max(2, Math.round(l / 3.6));
        for (let i = 0; i <= nRib; i++) {
          const f = i / nRib, rx2 = a[0] + dx * f, rz2 = a[1] + dz * f, ry2 = ya + (yb - ya) * f;
          for (const sd of [-1, 1]) box(0.14, 2.92, 0.14, 1.44, sd * (W / 2 + 0.04), STL, ang, rx2, ry2, rz2);
          box(0.14, 0.14, W + 0.84, 2.86, 0, STL, ang, rx2, ry2, rz2);
        }
      } else if (typ === 'dki') {
        /* 2) JPO REVITALISASI DKI MODERN (dek kayu conwood hangat + rusuk portal parametrik putih-perunggu + skylight + LED emas malam) */
        box(l + 0.3, 0.46, W + 0.14, -0.25, 0, DKSTL, ang, cx, cy, cz);
        box(l + 0.22, 0.08, W - 0.08, 0.02, 0, TEAK, ang, cx, cy, cz); // dek kayu conwood hangat
        for (const sd of [-1, 1]) {
          box(l + 0.34, 0.44, 0.14, -0.18, sd * (W / 2 + 0.10), BRZ, ang, cx, cy, cz); // fascia aksen perunggu/terakota modern
          box(l + 0.22, 0.12, 0.08, 0.10, sd * (W / 2 + 0.02), DKSTL, ang, cx, cy, cz);
          for (const ry of [0.58, 1.08]) box(l + 0.22, 0.05, 0.06, ry, sd * (W / 2 + 0.02), SILV, ang, cx, cy, cz);
          box(l, 1.06, 0.04, 0.62, sd * (W / 2 + 0.02), CAN_CLR, ang, cx, cy, cz, GCAN);
          /* pita LED hangat di sepanjang tepi pegangan */
          box(l + 0.12, 0.04, 0.05, 1.02, sd * (W / 2 - 0.02), LED_GOLD, ang, cx, cy, cz, GLED);
        }
        /* atap skylight kaca/membran datar melayang di tengah portal + tulang punggung LED emas hangat */
        box(l + 0.36, 0.06, W + 0.72, 3.04, 0, CAN_CLR, ang, cx, cy, cz, GCAN);
        box(l + 0.38, 0.10, 0.20, 3.10, 0, DKSTL, ang, cx, cy, cz);
        box(l + 0.20, 0.06, 0.14, 2.98, 0, LED_GOLD, ang, cx, cy, cz, GLED);
        /* rusuk cincin portal parametrik bergaya JPO GBK/Senen tiap 2.5 m */
        const nRib = Math.max(2, Math.round(l / 2.5));
        for (let i = 0; i <= nRib; i++) {
          const f = i / nRib, rx2 = a[0] + dx * f, rz2 = a[1] + dz * f, ry2 = ya + (yb - ya) * f;
          const ribCol = i % 3 === 0 ? BRZ : CRM;
          const flare = 0.16 + 0.08 * Math.sin(f * Math.PI);
          for (const sd of [-1, 1]) {
            box(0.18, 3.12, 0.16, 1.50, sd * (W / 2 + 0.24), ribCol, ang, rx2, ry2, rz2, G, sd * -flare, 0);
            box(0.14, 0.18, W / 2 + 0.52, 3.08, sd * (W / 4 + 0.18), ribCol, ang, rx2, ry2, rz2, G, sd * 0.08, 0);
          }
          box(0.16, 0.14, W + 0.36, -0.34, 0, ribCol, ang, rx2, ry2, rz2);
        }
      } else {
        /* 3) JPO ARTERI STANDAR (rangka Warren truss baja galvanis matte + atap polikarbonat netral lembut) */
        box(l + 0.3, 0.48, W + 0.16, -0.26, 0, GRY, ang, cx, cy, cz);
        for (const sd of [-1, 1]) {
          box(l + 0.35, 0.54, 0.14, -0.22, sd * (W / 2 + 0.10), WHT, ang, cx, cy, cz);
          box(l + 0.2, 0.16, 0.08, 0.12, sd * (W / 2 + 0.02), STL, ang, cx, cy, cz);
          for (const ry of [0.56, 0.90, 1.24]) box(l + 0.2, 0.055, 0.065, ry, sd * (W / 2 + 0.02), SILV, ang, cx, cy, cz);
          box(l, 0.96, 0.04, 0.68, sd * (W / 2 + 0.02), CAN_STD, ang, cx, cy, cz, GCAN);
          box(l + 0.4, 0.07, W / 2 + 0.58, 2.96, sd * (W / 4 + 0.22), CAN_STD, ang, cx, cy, cz, GCAN, sd * 0.16, 0);
          box(l + 0.42, 0.14, 0.12, 2.84, sd * (W / 2 + 0.46), SILV, ang, cx, cy, cz);
        }
        box(l + 0.44, 0.14, 0.18, 3.10, 0, STL, ang, cx, cy, cz);
        box(l + 0.2, 0.07, 0.14, 2.95, 0, LED_GOLD, ang, cx, cy, cz, GLED);
        const nRib = Math.max(2, Math.round(l / 3.2));
        for (let i = 0; i <= nRib; i++) {
          const f = i / nRib, rx2 = a[0] + dx * f, rz2 = a[1] + dz * f, ry2 = ya + (yb - ya) * f;
          for (const sd of [-1, 1]) {
            box(0.14, 2.95, 0.14, 1.46, sd * (W / 2 + 0.06), STL, ang, rx2, ry2, rz2);
            box(0.12, 0.14, W / 2 + 0.54, 2.95, sd * (W / 4 + 0.20), SILV, ang, rx2, ry2, rz2, G, sd * 0.16, 0);
          }
          if (i < nRib) {
            const segL = l / nRib, mx2 = rx2 + dx / nRib * 0.5, mz2 = rz2 + dz / nRib * 0.5, diagL = Math.hypot(segL, 1.48), tilt = Math.atan2(1.48, segL) * (i % 2 ? 1 : -1);
            for (const sd of [-1, 1]) box(diagL, 0.055, 0.055, 2.04, sd * (W / 2 + 0.06), SILV, ang, mx2, ry2, mz2, G, 0, tilt);
          }
        }
      }
    }
    const jpoMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.38 }), 'jpo');
    const m = new THREE.Mesh(mergeGeometries(G), jpoMat); m.castShadow = m.receiveShadow = true; scene.add(m);
    if (GCAN.length) {
      const canMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.14, transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide }), 'jpoCan', sh => {
        sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 _jN = normalize(normal);
            vec3 _jV = normalize(vViewPosition);
            float _jFr = pow(1.0 - max(dot(abs(_jN), _jV), 0.0), 3.0);
            vec3 _jSky = mix(uSkyHorCol, uSkyZenCol, 0.48) * (1.0 - uNight * 0.72);
            totalEmissiveRadiance += _jSky * _jFr * 0.36;
          }`);
      });
      const mc = new THREE.Mesh(mergeGeometries(GCAN), canMat); mc.castShadow = true; mc.receiveShadow = true; scene.add(mc);
    }
    if (GLED.length) {
      const ledMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 0.02 }), 'jpoLed', sh => {
        sh.fragmentShader = rep(sh.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (0.04 + 2.35 * smoothstep(0.05, 0.65, uNight));'); });
      scene.add(new THREE.Mesh(mergeGeometries(GLED), ledMat));
    }
  }
}

/* ---------- sungai & kanal (Ciliwung, Cideng, Krukut) + dinding turap beton 3D tepi kali ---------- */
{
  const Bwat = new Buckets(), Bbank = new Buckets(), Bturap = [];
  /* indeks jalan & rel kereta perlintasan kali + indeks perairan lain agar turap beton berhenti rapi di jembatan jalan, jembatan rel, & pertigaan sungai (NOL turap memotong jalan/rel/air!) */
  const RDG = new Map(); for (const rd of ROADS) { const p = rd.pl.p, hw = (rd.r.w || 5) / 2 + 2.6;
    for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1];
      for (let gx = Math.floor((Math.min(ax, bx) - hw) / 24); gx <= Math.floor((Math.max(ax, bx) + hw) / 24); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - hw) / 24); gz <= Math.floor((Math.max(az, bz) + hw) / 24); gz++) {
          const k = gx + ',' + gz; if (!RDG.has(k)) RDG.set(k, []); RDG.get(k).push([ax, az, bx, bz, hw]); } } }
  for (const rl of REC.l) { if ((rl.y || 0) >= 8.5 || !rl.p) continue; const p = pts2(rl.p), hw = 3.2;
    for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1];
      for (let gx = Math.floor((Math.min(ax, bx) - hw) / 24); gx <= Math.floor((Math.max(ax, bx) + hw) / 24); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - hw) / 24); gz <= Math.floor((Math.max(az, bz) + hw) / 24); gz++) {
          const k = gx + ',' + gz; if (!RDG.has(k)) RDG.set(k, []); RDG.get(k).push([ax, az, bx, bz, hw]); } } }
  /* Verified underground stormwater culverts (Saluran Bundaran HI / Jl. H.M. Saleh Ishak / Sutan Syahrir — covered under road/plaza in satellite, NOT open river!) */
  const CULVERT_WATER_IDS = new Set(['w330572240']);
  const WTG = new Map(); for (const wr of REC.w) { if (CULVERT_WATER_IDS.has(wr.id)) continue; const p = pts2(wr.p), hw = (wr.w || 6) / 2 + 1.6;
    for (let i = 0; i < p.length - 1; i++) { const [ax, az] = p[i], [bx, bz] = p[i + 1];
      for (let gx = Math.floor((Math.min(ax, bx) - hw) / 24); gx <= Math.floor((Math.max(ax, bx) + hw) / 24); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - hw) / 24); gz <= Math.floor((Math.max(az, bz) + hw) / 24); gz++) {
          const k = gx + ',' + gz; if (!WTG.has(k)) WTG.set(k, []); WTG.get(k).push([ax, az, bx, bz, hw, wr.id]); } } }
  const hitRoadW = (x, z) => { for (const [ax, az, bx, bz, hw] of RDG.get(Math.floor(x / 24) + ',' + Math.floor(z / 24)) || []) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(ax + dx * u - x, az + dz * u - z) < hw) return true; } return false; };
  const hitOtherWater = (x, z, selfId) => { for (const [ax, az, bx, bz, hw, wid] of WTG.get(Math.floor(x / 24) + ',' + Math.floor(z / 24)) || []) {
    if (wid === selfId) continue;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(ax + dx * u - x, az + dz * u - z) < hw) return true; } return false; };
  const twP = [], twN = [], twC = [], trP = [], trN = [];
  const addRailBox = (a, b, y0, y1, hw) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.15) return;
    const nx = dz / l * hw, nz = -dx / l * hw;
    const p0 = [a[0] + nx, y0, a[1] + nz], p1 = [b[0] + nx, y0, b[1] + nz], p2 = [b[0] + nx, y1, b[1] + nz], p3 = [a[0] + nx, y1, a[1] + nz];
    const q0 = [a[0] - nx, y0, a[1] - nz], q1 = [b[0] - nx, y0, b[1] - nz], q2 = [b[0] - nx, y1, b[1] - nz], q3 = [a[0] - nx, y1, a[1] - nz];
    const pushF = (A, B, C, D, n) => { for (const k of [A, B, C, A, C, D]) { trP.push(...k); trN.push(...n); } };
    pushF(p0, p1, p2, p3, [dz / l, 0, -dx / l]);
    pushF(q1, q0, q3, q2, [-dz / l, 0, dx / l]);
    pushF(p3, p2, q2, q3, [0, 1, 0]);
  };
  const addQuadW = (a, b, y0, y1, nx, nz, c0, c1) => {
    const q = [[a[0], y0, a[1], c0], [b[0], y0, b[1], c0], [b[0], y1, b[1], c1], [a[0], y1, a[1], c1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { twP.push(q[i][0], q[i][1], q[i][2]); twN.push(nx, 0, nz); twC.push(...q[i][3]); }
  };
  const addTopW = (a0, b0, a1, b1, y, c) => {
    const q = [[a0[0], y, a0[1]], [b0[0], y, b0[1]], [b1[0], y, b1[1]], [a1[0], y, a1[1]]];
    for (const i of [0, 1, 2, 0, 2, 3]) { twP.push(q[i][0], q[i][1], q[i][2]); twN.push(0, 1, 0); twC.push(...c); }
  };
  const cWet = [0.16, 0.21, 0.16], cDry = [0.54, 0.53, 0.49], cCap = [0.64, 0.63, 0.59], cApron = [0.10, 0.14, 0.11];
  const addSlopeW = (aTop, bTop, aBot, bBot, yTop, yBot, nx, ny, nz, cTop, cBot) => {
    const q = [[aBot[0], yBot, aBot[1], cBot], [bBot[0], yBot, bBot[1], cBot], [bTop[0], yTop, bTop[1], cTop], [aTop[0], yTop, aTop[1], cTop]];
    for (const i of [0, 1, 2, 0, 2, 3]) { twP.push(q[i][0], q[i][1], q[i][2]); twN.push(nx, ny, nz); twC.push(...q[i][3]); }
  };
  const boomGeos = [];
  const cBoomOrg = [0.90, 0.35, 0.09], cBoomYel = [0.92, 0.78, 0.14];
  /* Helper cakram penutup sambungan/tikungan sungai (aRoad2.y = 0 -> world-space river flow, selalu 4-14mm di bawah pita sungai!) */
  const waterDisk = (cx, cz, rad, y, id, seg = 16) => {
    const pos = [], nrm = [], uvw = [], rd = [], rd2 = [], mt = [], idx = [];
    pos.push(cx, y, cz); nrm.push(0, 1, 0); uvw.push(0, 0.5); rd.push(rad * 2, 1, 0); rd2.push(rad * 2, 0); mt.push(id, 0, -1, 0);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, px = cx + Math.cos(a) * rad, pz = cz + Math.sin(a) * rad;
      pos.push(px, y, pz); nrm.push(0, 1, 0); uvw.push(0, 0.5); rd.push(rad * 2, 1, 0); rd2.push(rad * 2, 0); mt.push(id, 0, -1, 0);
      if (i > 0) idx.push(0, i + 1, i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('aUvW', new THREE.Float32BufferAttribute(uvw, 2));
    g.setAttribute('aRoad', new THREE.Float32BufferAttribute(rd, 3));
    g.setAttribute('aRoad2', new THREE.Float32BufferAttribute(rd2, 2));
    g.setAttribute('aMeta', new THREE.Float32BufferAttribute(mt, 4));
    g.setIndex(idx);
    return g;
  };
  /* Graph-coloring elevasi sungai REC.w: dua pita sungai bertemu/bercabang DIJAMIN beda >= 2.8 mm, selalu di atas waterDisk (0.146..0.153) & Bbank (0.136), dan 6-18 mm di bawah poligon tepi sungai REC.a (0.176..0.194) -> 0% Z-fighting! */
  const _rwItems = [];
  for (const r of REC.w) {
    if (CULVERT_WATER_IDS.has(r.id)) continue;
    const pl = new PL(pts2(r.p)); if (pl.L < 2) continue;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    const hw = (r.w || 6) * 0.5 + 2;
    for (const [px, pz] of pl.p) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (pz < z0) z0 = pz; if (pz > z1) z1 = pz; }
    const used = new Set();
    for (let j = 0; j < _rwItems.length; j++) {
      const o = _rwItems[j];
      if (!(x1 + hw < o.x0 || o.x1 < x0 - hw || z1 + hw < o.z0 || o.z1 < z0 - hw)) used.add(o.layer);
    }
    let lv = 0; while (used.has(lv)) lv++;
    _rwItems.push({ r, pl, x0: x0 - hw, x1: x1 + hw, z0: z0 - hw, z1: z1 + hw, layer: lv % 5 });
  }
  const _ter = ctx.terrain;
  const _carved = !!(_ter && _ter.mode !== 'flat');
  const _turapBaseY = _carved ? _ter.constants.TURAP_BASE_Y : 0.10;
  const _turapTopY  = _carved ? _ter.constants.TURAP_TOP_Y  : 0.62;
  const _boomY      = _carved ? _ter.constants.TRASH_BOOM_Y : 0.22;
  for (const { r, pl, layer } of _rwItems) { const id = addFeat('w', r, pl.at(pl.L / 2), 2);
    const yRib = _ter ? _ter.getWaterY(0, layer, true) : (0.158 + layer * 0.0028);
    const yDisk = _carved ? (_ter.constants.RIVER_DISK_Y + layer * 0.002) : (0.146 + layer * 0.0018);
    /* aRoad.z = 0 (bioma Sungai/Kanal), aRoad2.y = 1 (ribbon UV aliran hilir) */
    Bwat.add(roadChunkKey(...pl.p[0]), ribbon(pl, r.w, yRib, [r.w, 1, 0], [pl.L, 1], id));
    if (!_carved) Bbank.add(roadChunkKey(...pl.p[0]), ribbon(pl, r.w + 3.2, 0.136, [r.w + 3.2, 1, 4], [pl.L, 0], -1));
    if (r.w >= 4.5) {
      const ck = roadChunkKey(...pl.p[0]), inSlabW = ([px, pz]) => px > SX0 + 6 && px < SX1 - 6 && pz > SZ0 + 6 && pz < SZ1 - 6;
      if (inSlabW(pl.p[0])) Bwat.add(ck, waterDisk(pl.p[0][0], pl.p[0][1], r.w * 0.5, yDisk, id));
      if (inSlabW(pl.p[pl.p.length - 1])) Bwat.add(ck, waterDisk(pl.p[pl.p.length - 1][0], pl.p[pl.p.length - 1][1], r.w * 0.5, yDisk, id));
      for (let i = 1; i < pl.p.length - 1; i++) if (inSlabW(pl.p[i])) Bwat.add(ck, waterDisk(pl.p[i][0], pl.p[i][1], r.w * 0.5, yDisk, id, 12));
    }
    if (r.w >= 4.5 && pl.L >= 8) {
      const hw = r.w / 2 + 0.18, th = 0.42;
      /* Bangun turap beton PER SEGMEN dengan normal miter ter-clamp (maks 1.25x) -> NOL segitiga putih tajam melompati tikungan kanal! */
      const N = pl.normals().map(([nx, nz]) => {
        const ml = Math.hypot(nx, nz) || 1;
        return ml > 1.25 ? [nx * (1.25 / ml), nz * (1.25 / ml)] : [nx, nz];
      });
      for (let i = 0; i < pl.p.length - 1; i++) {
        const p0 = pl.p[i], p1 = pl.p[i + 1], dx = p1[0] - p0[0], dz = p1[1] - p0[1], segL = Math.hypot(dx, dz);
        if (segL < 1.0) continue;
        const tx = dx / segL, tz = dz / segL;
        for (const sd of [-1, 1]) {
          const aIn0 = [p0[0] + N[i][0] * sd * hw, p0[1] + N[i][1] * sd * hw];
          const bIn0 = [p1[0] + N[i + 1][0] * sd * hw, p1[1] + N[i + 1][1] * sd * hw];
          /* Buang segmen lipatan dalam (inner miter fold-back) yang bikin paku segitiga tajam! */
          const eDx = bIn0[0] - aIn0[0], eDz = bIn0[1] - aIn0[1], eLen = Math.hypot(eDx, eDz);
          if (eLen < 0.8 || eDx * tx + eDz * tz <= 0.4 * eLen) continue;
          const nSub = Math.max(1, Math.ceil(eLen / 4.5));
          for (let k = 0; k < nSub; k++) {
            const f0 = k / nSub, f1 = (k + 1) / nSub;
            const aIn = [aIn0[0] + eDx * f0, aIn0[1] + eDz * f0], bIn = [aIn0[0] + eDx * f1, aIn0[1] + eDz * f1];
            const mx = (aIn[0] + bIn[0]) * 0.5, mz = (aIn[1] + bIn[1]) * 0.5;
            if (hitRoadW(mx, mz) || hitOtherWater(mx, mz, r.id) || hitOtherWater(aIn[0], aIn[1], r.id) || hitOtherWater(bIn[0], bIn[1], r.id)) continue;
            const aOut = [aIn[0] + tz * sd * th, aIn[1] - tx * sd * th], bOut = [bIn[0] + tz * sd * th, bIn[1] - tx * sd * th];
            const aApr = [aIn[0] - tz * sd * 0.78, aIn[1] + tx * sd * 0.78], bApr = [bIn[0] - tz * sd * 0.78, bIn[1] + tx * sd * 0.78];
            const aBank = [aOut[0] + tz * sd * 1.65, aOut[1] - tx * sd * 1.65], bBank = [bOut[0] + tz * sd * 1.65, bOut[1] - tx * sd * 1.65];
            const bankOk = !hitRoadW((aBank[0] + bBank[0]) * 0.5, (aBank[1] + bBank[1]) * 0.5) && !hitOtherWater((aBank[0] + bBank[0]) * 0.5, (aBank[1] + bBank[1]) * 0.5, r.id);
            const yOutBot = _carved ? -0.35 : 0.10;
            const yAprTop = _carved ? -0.92 : 0.24;
            const yAprBot = _carved ? -1.68 : -0.05;
            const yBankTop = _carved ? (_turapTopY - 0.08) : 0.54;
            if (sd > 0) {
              addQuadW(bIn, aIn, _turapBaseY, _turapTopY, -tz, tx, cWet, cDry);
              addQuadW(aOut, bOut, yOutBot, _turapTopY, tz, -tx, cDry, cCap);
              addTopW(aIn, bIn, aOut, bOut, _turapTopY, cCap);
              addSlopeW(bIn, aIn, bApr, aApr, yAprTop, yAprBot, -tz * 0.35, 0.93, tx * 0.35, cWet, cApron);
              if (bankOk) addSlopeW(aOut, bOut, aBank, bBank, yBankTop, -0.05, tz * 0.33, 0.94, -tx * 0.33, [0.44, 0.46, 0.38], [0.30, 0.40, 0.24]);
            } else {
              addQuadW(aIn, bIn, _turapBaseY, _turapTopY, tz, -tx, cWet, cDry);
              addQuadW(bOut, aOut, yOutBot, _turapTopY, -tz, tx, cDry, cCap);
              addTopW(bIn, aIn, bOut, aOut, _turapTopY, cCap);
              addSlopeW(aIn, bIn, aApr, bApr, yAprTop, yAprBot, tz * 0.35, 0.93, -tx * 0.35, cWet, cApron);
              if (bankOk) addSlopeW(bOut, aOut, bBank, aBank, yBankTop, -0.05, -tz * 0.33, 0.94, tx * 0.33, [0.44, 0.46, 0.38], [0.30, 0.40, 0.24]);
            }
            /* Pagar pengaman besi galvanis tepi kanal lebar (BKB, Ciliwung, Kali Grogol >= 8m) di atas mahkota turap! */
            if (r.w >= 8.0) {
              const aM = [(aIn[0] + aOut[0]) * 0.5, (aIn[1] + aOut[1]) * 0.5], bM = [(bIn[0] + bOut[0]) * 0.5, (bIn[1] + bOut[1]) * 0.5];
              addRailBox(aM, bM, _turapTopY + 0.70, _turapTopY + 0.76, 0.04);
              addRailBox(aM, bM, _turapTopY + 0.32, _turapTopY + 0.37, 0.03);
              const postEnd = [aM[0] + tx * 0.08, aM[1] + tz * 0.08];
              addRailBox(aM, postEnd, _turapTopY, _turapTopY + 0.78, 0.045);
            }
          }
        }
      }
      /* Kubus apung (floating trash-boom barrier Dinas LH DKI) menyilang diagonal rapi di kanal besar (>= 11 m), bebas kolong jembatan */
      if (r.w >= 11.0 && pl.L >= 180) {
        for (let sB = 140; sB < pl.L - 110; sB += 440) {
          const [bx, bz, tx, tz] = pl.at(sB);
          if (hitRoadW(bx, bz) || hitOtherWater(bx, bz, r.id)) continue;
          const span = Math.min(r.w - 1.2, 26), nCube = Math.max(4, Math.floor(span / 1.15));
          const ang = Math.atan2(-tz, tx) + 0.42;
          for (let ci = 0; ci < nCube; ci++) {
            const u = (ci + 0.5) / nCube - 0.5;
            const px = bx + (tz * u * span) + tx * u * span * 0.38;
            const pz = bz + (-tx * u * span) + tz * u * span * 0.38;
            const cg = new THREE.BoxGeometry(0.92, 0.24, 0.56).toNonIndexed();
            cg.deleteAttribute('uv');
            cg.rotateY(ang);
            cg.translate(px, _boomY, pz);
            const bCol = ci % 2 === 0 ? cBoomOrg : cBoomYel;
            colorize(cg, () => bCol);
            boomGeos.push(cg);
          }
        }
      }
    }
  }
  Bwat.flush(waterMat, { keepForPicking: true }).forEach(m => { PICK.push(m); WATER_MESHES.push(m); }); Bbank.flush(groundMat(9, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 3 }));
  /* Jembatan Box-Culvert Beton Simpang Grogol (Kali Grogol w29308293 & Kali Sekretaris w521155514):
     Menutup celah air biru antar-lajur Simpang Grogol & dek penyangga Halte Grogol Reformasi Barat pada y = 0.235 m (di atas air 0.175 m, di bawah aspal 0.488..0.592 m!) */
  if (REC.w.some(w => w.id === 'w29308293')) {
    const culvGeos = [];
    const cSlab = [0.60, 0.59, 0.56], cWall = [0.52, 0.51, 0.48], cTrim = [0.72, 0.71, 0.67];
    const addCulvBox = (cx, cz, w, h, d, y0, ang, col) => {
      const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      g.deleteAttribute('uv');
      if (ang) g.rotateY(ang);
      g.translate(cx, y0 + h * 0.5, cz);
      colorize(g, () => col);
      culvGeos.push(g);
    };
    /* 1) Pelat beton box-culvert penuh di bawah Simpang Grogol (z = -1894..-1826 mengikuti poros Kali Grogol (-4384,-1804)->(-4367.5,-1881.5), lebar 30 m agar semua celah antar-lajur & zebra cross tertutup beton mulus!) */
    addCulvBox(-4372.5, -1860.0, 29.0, 0.08, 68.0, 0.165, -0.21, cSlab);
    /* Kepala gorong-gorong / parapet beton di ujung terbuka utara (z≈-1894) & selatan simpang (z≈-1826), tertanam sampai dasar kanal! */
    const culvFootY = _carved ? -1.55 : 0.14;
    const culvWallH = 0.70 - culvFootY;
    addCulvBox(-4365.4, -1893.6, 23.0, culvWallH, 0.62, culvFootY, -0.21, cWall);
    addCulvBox(-4365.4, -1893.6, 23.2, 0.10, 0.76, 0.68, -0.21, cTrim);
    /* 2) Pelat beton box-culvert penyangga presisi tepat di bawah Halte Grogol Reformasi Sisi Barat (rapih mengikuti tepi peron tanpa menjorok ke kanal!) */
    addCulvBox(-4395.0, -1811.6, 11.2, 0.09, 32.5, 0.165, -0.22, cSlab);
    /* Kepala gorong-gorong sisi barat (mulut Kali Sekretaris di x≈-4402) */
    addCulvBox(-4401.2, -1810.5, 0.65, 0.76 - culvFootY, 22.0, culvFootY, -0.22, cWall);
    addCulvBox(-4401.2, -1810.5, 0.80, 0.10, 22.2, 0.74, -0.22, cTrim);
    const cm = new THREE.Mesh(mergeGeometries(culvGeos), patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.03, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 1 }), 'grogolCulvert'));
    cm.castShadow = false; cm.receiveShadow = true; scene.add(cm);
    culvGeos.forEach(g => g.dispose());
  }
  if (boomGeos.length) {
    const bm = new THREE.Mesh(mergeGeometries(boomGeos), patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.04 }), 'trashBoom'));
    bm.castShadow = true; bm.receiveShadow = true; scene.add(bm);
    boomGeos.forEach(g => g.dispose());
  }
  if (twP.length) {
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(twP, 3));
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(twN, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(twC, 3));
    const wlLo = (_carved ? -1.08 : 0.17).toFixed(2);
    const wlHi = (_carved ? -0.45 : 0.44).toFixed(2);
    const turapMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }), 'turap', sh => {
      sh.fragmentShader = rep(sh.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
        /* Garis air basah & lumut tropis pada dinding turap beton tepat di atas permukaan air terukir! */
        float _wlMoss = 1.0 - smoothstep(${wlLo}, ${wlHi}, vWPos.y + vnoise(vWPos.xz * 0.9) * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.40, 0.50, 0.36), _wlMoss * 0.76);`);
      sh.fragmentShader = rep(sh.fragmentShader, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float _wlWet = 1.0 - smoothstep(${wlLo}, ${wlHi}, vWPos.y);
        roughnessFactor = mix(roughnessFactor, 0.22, _wlWet * 0.78);`);
    });
    const tm = new THREE.Mesh(tg, turapMat);
    tm.castShadow = true; tm.receiveShadow = true; scene.add(tm);
  }
  if (trP.length) {
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(trP, 3));
    rg.setAttribute('normal', new THREE.Float32BufferAttribute(trN, 3));
    const rm = new THREE.Mesh(rg, patch(new THREE.MeshStandardMaterial({ color: 0x3b4249, roughness: 0.46, metalness: 0.58 }), 'turapRail'));
    rm.castShadow = false; rm.receiveShadow = true; scene.add(rm);
  }
}

/* ---------- rel KRL & KAI: viaduk layang Gambir (y=9 m) + koridor permukaan Duri–Tanah Abang–Manggarai & Tanah Abang–Merak ---------- */
loaderSet('Rel & Viaduk KAI/KRL…', 0.32); await tick0();
const RAILPL = [];
{
  /* 1) Jahit 7 celah putus OSM di koridor Tanah Abang (termasuk celah 42.5 m sepur 2 Merak, 2 wesel emplasemen utara Duri–Tanah Abang, & celah 0.5 m slab x=-1185) */
  const qInv = 1 / Qd;
  const railStitches = [
    { id: 'ta_stitch_merak2', n: 'Jalur Kereta Api Tanah Abang–Merak', y: 0, p: [-1834.0 * qInv, 387.0 * qInv, -1834.0 * qInv, 344.5 * qInv] },
    { id: 'ta_stitch_mri',    n: 'Jalur Kereta Api Tanah Abang–Manggarai', y: 0, p: [-1185.0 * qInv, 1919.5 * qInv, -1185.0 * qInv, 1920.0 * qInv] },
    { id: 'ta_stitch_yardN',  n: 'Jalur Kereta Api Duri–Tanah Abang', y: 0, p: [-1882.5 * qInv, -142.0 * qInv, -1884.0 * qInv, -151.0 * qInv] },
    { id: 'ta_stitch_yardW',  n: 'Jalur Kereta Api Duri–Tanah Abang', y: 0, p: [-1886.0 * qInv, -98.5 * qInv, -1882.5 * qInv, -99.0 * qInv] },
    { id: 'ta_stitch_north1', n: 'Jalur Kereta Api Duri–Tanah Abang', y: 0, p: [-1928.0 * qInv, -444.0 * qInv, -1923.0 * qInv, -417.0 * qInv] },
    { id: 'ta_stitch_north2', n: 'Jalur Kereta Api Duri–Tanah Abang', y: 0, p: [-1919.5 * qInv, -406.0 * qInv, -1916.0 * qInv, -376.5 * qInv] },
    { id: 'ta_stitch_depo',   n: 'Sepur Depo Lokomotif Tanah Abang', y: 0, p: [-1908.5 * qInv, 998.5 * qInv, -1923.5 * qInv, 985.5 * qInv] },
  ];
  for (const st of railStitches) REC.l.push(st);

  const gb = new GB(), BbGnd = new Buckets(), BbElev = new Buckets();
  const STEEL_BR = patch(new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.48, metalness: 0.58 }), 'railSteelBr');
  const BUF_RED = patch(new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.55, metalness: 0.18 }), 'railBufRed');
  const BUF_WHT = patch(new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.65, metalness: 0.1 }), 'railBufWht');
  const steelParts = [], bufRedP = [], bufWhtP = [];
  /* Indeks sungai/kanal (r.w >= 4.5) untuk otomatis membangun jembatan baja pelat + dek menerus di SEMUA perlintasan rel-kali (termasuk koridor Tomang / BKB!) */
  const WRG = new Map();
  for (const wr of REC.w) {
    if ((wr.w || 0) < 4.5 || !wr.p) continue;
    const wp = pts2(wr.p), hw = (wr.w || 6) * 0.5 + 1.2;
    for (let i = 0; i < wp.length - 1; i++) {
      const [ax, az] = wp[i], [bx, bz] = wp[i + 1];
      for (let gx = Math.floor((Math.min(ax, bx) - hw) / 32); gx <= Math.floor((Math.max(ax, bx) + hw) / 32); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - hw) / 32); gz <= Math.floor((Math.max(az, bz) + hw) / 32); gz++) {
          const k = gx + ',' + gz; if (!WRG.has(k)) WRG.set(k, []); WRG.get(k).push([ax, az, bx, bz, hw]);
        }
    }
  }
  const overWaterR = (x, z) => {
    for (const [ax, az, bx, bz, hw] of WRG.get(Math.floor(x / 32) + ',' + Math.floor(z / 32)) || []) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(ax + dx * u - x, az + dz * u - z) < hw) return true;
    }
    return false;
  };
  const PALMERAH_CANAL_BR = new Set(['w498447355', 'w498447357']);
  const MRT_VIADUCT_IDS = new Set(['w898547116', 'w898547118']);
  const MRT_POCKET_IDS = new Set(['w512998830', 'w512998831', 'w512998832', 'w661828343', 'w661828344']);
  const LRT_XOVER_IDS = new Set(['w987145645', 'w987145646', 'w987145647', 'w987145648']);
  const GAMBIR_XOVER_IDS = new Set(['w1218969709', 'w1218969710', 'w1218969711', 'w1218969712']);
  /* Fungsi elevasi dunia C1 terpadu untuk SELURUH koridor LRT Jabodebek (100% sinkron antara viaduk 3D & kereta 6-gerbong!):
     - Baseline 10.5 m (selaras 4 stasiun LRT: Dukuh Atas BSI, Setiabudi, Rasuna Said, Kuningan)
     - Lengkungan halus +12.8 m melampaui Jl. Kuningan Flyover (92, 2414)
     - JEMBATAN LENGKUNG BENTANG PANJANG KUNINGAN (karya Arvila Delitriana): melambung +15.8 m di atas Tol Dalam Kota & Jl. Gatot Subroto (-12, 5890)! */
  const yOfLrt = (x, z) => {
    let ym = 10.5;
    const dKF = Math.hypot(x - 92, z - 2450);
    if (dKF < 205) {
      const t = 1 - THREE.MathUtils.smoothstep(dKF, 35, 205);
      ym = Math.max(ym, 10.5 + 2.3 * (t * t * (3 - 2 * t)));
    }
    const dLS = Math.hypot(x - 35, z - 5890);
    if (dLS < 540) {
      const t = 1 - THREE.MathUtils.smoothstep(dLS, 140, 540);
      ym = Math.max(ym, 10.5 + 5.3 * (t * t * (3 - 2 * t)));
    }
    return ym;
  };
  const LRT_STN_CENTERS = [[-209, 2348], [297, 2838], [525, 4208], [630, 5002]];
  const inLrtStation = (x, z) => LRT_STN_CENTERS.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 76);
  /* Builder U-Girder beton precast 3D tertutup penuh (lantai soffit solid + dinding akustik tebal + bibir parapet) untuk SEMUA viaduk layang MRT Jakarta, LRT Jabodebek & KRL! */
  const rcP = [], rcN = [], rcC = [];
  const pushRQ = (a, b, c, d, col) => {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    for (const q of [a, b, c, a, c, d]) { rcP.push(q[0], q[1], q[2]); rcN.push(nx, ny, nz); rcC.push(col[0], col[1], col[2]); }
  };
  const RC_TOP = [0.78, 0.77, 0.74], RC_WALL = [0.72, 0.71, 0.68], RC_WEB = [0.62, 0.61, 0.58], RC_SOF = [0.47, 0.46, 0.43], RC_IN = [0.58, 0.57, 0.54];
  const emitRailUGirder = (subPL, yAtS, hwIn = 2.45, depthFn = null) => {
    const nv = subPL.normals();
    const hwOut = hwIn + 0.34, hwBot = Math.max(1.2, hwIn - 0.65);
    const rings = [];
    for (let i = 0; i < subPL.p.length; i++) {
      const p = subPL.p[i], n = nv[i], ym = yAtS(subPL.c[i], p);
      const dBox = depthFn ? depthFn(subPL.c[i], p, ym) : 1.58;
      const yPar = ym + 1.08, yDeck = ym + 0.14, yWeb = ym - 0.25, yBot = Math.max(0.05, ym - dBox);
      /* 10-vertex closed U-girder section: inner-L top -> outer-L top -> outer-L lip -> bot-L -> bot-R -> outer-R lip -> outer-R top -> inner-R top -> inner-R deck -> inner-L deck */
      rings.push([
        [p[0] + n[0] * hwIn,  yPar,  p[1] + n[1] * hwIn],
        [p[0] + n[0] * hwOut, yPar,  p[1] + n[1] * hwOut],
        [p[0] + n[0] * hwOut, yWeb,  p[1] + n[1] * hwOut],
        [p[0] + n[0] * hwBot, yBot,  p[1] + n[1] * hwBot],
        [p[0] - n[0] * hwBot, yBot,  p[1] - n[1] * hwBot],
        [p[0] - n[0] * hwOut, yWeb,  p[1] - n[1] * hwOut],
        [p[0] - n[0] * hwOut, yPar,  p[1] - n[1] * hwOut],
        [p[0] - n[0] * hwIn,  yPar,  p[1] - n[1] * hwIn],
        [p[0] - n[0] * hwIn,  yDeck, p[1] - n[1] * hwIn],
        [p[0] + n[0] * hwIn,  yDeck, p[1] + n[1] * hwIn],
      ]);
    }
    const cols = [RC_TOP, RC_WALL, RC_WEB, RC_SOF, RC_WEB, RC_WALL, RC_TOP, RC_IN, RC_SOF, RC_IN];
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i], b = rings[i + 1];
      for (let k = 0; k < 10; k++) {
        const kn = (k + 1) % 10;
        pushRQ(a[k], b[k], b[kn], a[kn], cols[k]);
      }
    }
    /* Tutup ujung potongan precast di awal & akhir */
    for (const [idx, flip] of [[0, false], [rings.length - 1, true]]) {
      const q = rings[idx];
      if (!flip) { pushRQ(q[1], q[2], q[5], q[6], RC_WEB); pushRQ(q[2], q[3], q[4], q[5], RC_WEB); }
      else       { pushRQ(q[6], q[5], q[2], q[1], RC_WEB); pushRQ(q[5], q[4], q[3], q[2], RC_WEB); }
    }
  };
  let ri = 0;
  for (const r of REC.l) {
    const pl = new PL(pts2(r.p)); if (pl.L < 0.4) continue;
    /* Jembatan kanal pendek Tanah Abang & Palmerah (y=8..9 tersambung ke rel y=0!) JANGAN melayang -> ubah jadi jembatan baja rendah rata rel! */
    const isLowCanalBr = ((r.y || 0) > 0 && (r.y || 0) < 8.5) || PALMERAH_CANAL_BR.has(r.id);
    if (isLowCanalBr) r.y = 0;
    const isMrtRamp = MRT_VIADUCT_IDS.has(r.id);
    const isMrtPocket = MRT_POCKET_IDS.has(r.id);
    const isLrt = /LRT\s+Jabodebek/i.test(r.n || '');
    const isLrtXover = LRT_XOVER_IDS.has(r.id);
    const isGambirXover = GAMBIR_XOVER_IDS.has(r.id);
    const y = r.y || 0, id = addFeat('l', r, pl.at(pl.L / 2), y + 4);
    const rw = y >= 8.5 ? 4.8 : 3.45;
    if (isMrtRamp) {
      /* Viaduk MRT Jakarta Utara-Selatan: naik mulus dari portal terowongan Sisingamangaraja (z=5534..5730) ke U-girder beton masif +11.5 m menuju ASEAN & Blok M BCA! */
      const sub = subdividePL(pl, 10);
      const yOfZ = z => {
        const t = Math.max(0, Math.min(1, (z - 5534) / 196));
        return 0.25 + (11.5 - 0.25) * (t * t * (3 - 2 * t));
      };
      const yfnMrt = s => yOfZ(sub.at(s)[1]) + 0.30;
      BbElev.add(roadChunkKey(...sub.p[0]), ribbon(sub, rw, 11.8, [rw, 1, 0], [sub.L, 0], id, yfnMrt));
      /* Emit SATU U-girder kembar monolitik (hwIn=4.65 -> lebar luar 10.0m, pas [-3221.5..-3211.5]) mulai z>=5610
         agar sambung mulus dari U-trough beton portal (z=5508..5614) & NOL dinding ganda saling tabrak di tengah rel! */
      if (r.id === 'w898547116') {
        const elevPts = [];
        for (let s = 0; s <= sub.L; s += 8) {
          const [x, z] = sub.at(s);
          if (z >= 5610) elevPts.push([x + 3.0, z]);
        }
        const pEnd = sub.at(sub.L);
        if (pEnd[1] >= 5610) elevPts.push([pEnd[0] + 3.0, pEnd[1]]);
        if (elevPts.length >= 2) {
          emitRailUGirder(new PL(elevPts), (_s, p) => yOfZ(p[1]), 4.65);
        }
        for (let s = 16; s < sub.L - 8; s += 26) {
          const [x, z, tx, tz] = sub.at(s), ym = yOfZ(z);
          /* Pilar tepat di sumbu tengah jalur kembar (x+3.0), hanya setelah keluar dari U-trough (z>=5624) & di luar stasiun/CSW */
          if (z >= 5624 && ym >= 4.2 && !(z > 5995 && z < 6178) && !(z > 6620 && z < 6820) && Math.hypot(x + 3221.0, z - 6222.0) > 46) {
            PIERS.push([x + 3.0, z, Math.atan2(-tz, tx), ym - 1.55, 6.2]);
          }
        }
      }
      RAILPL.push({ pl: sub, y, yfn: yfnMrt, isMrt: true, r });
      continue;
    }
    if (isLrt) {
      /* Koridor Layang LRT Jabodebek (11.8 km): Dukuh Atas BSI -> Setiabudi -> Rasuna Said -> Kuningan -> Jembatan Lengkung Bentang Panjang Kuningan (+15.8 m di atas Tol!) */
      const sub = subdividePL(pl, 10);
      const yfnLrt = s => { const p = sub.at(Math.max(0, Math.min(sub.L, s))); return yOfLrt(p[0], p[1]) + 0.30; };
      BbElev.add(roadChunkKey(...sub.p[0]), ribbon(sub, isLrtXover ? 3.2 : rw, 10.8, [rw, 1, 0], [sub.L, 0], id, yfnLrt));
      /* 4 segmen wesel pendek (LRT_XOVER_IDS) menempel rata di dek bersama -> NOL U-girder ganda & NOL pilar melayang menabrak jalur utama! */
      if (!isLrtXover) {
        emitRailUGirder(sub, (_s, p) => yOfLrt(p[0], p[1]), 2.42, (_s, p, ym) => {
          /* Box girder beton lengkung lebih tebal (haunched longspan 1.65..3.05 m) di bentang panjang Kuningan di atas Tol Dalam Kota! */
          const dTol = Math.hypot(p[0] - (-12), p[1] - 5890);
          return ym > 12.2 ? (1.75 + 1.35 * (1 - THREE.MathUtils.smoothstep(dTol, 28, 175))) : 1.58;
        });
        /* Pasang pilar beton hanya di luar stasiun LRT & di luar badan bentang bebas Tol Dalam Kota (-12, 5890) */
        const emitPierOnThisTrack = /w1422433005|w1553689669|w1553689670|w1553689671|w1553689672|w1553689673|w1553689674|w1553689675|w1361642970|w1361642973|w1553689676/.test(r.id);
        if (emitPierOnThisTrack) {
          for (let s = 14; s < sub.L - 10; s += 28) {
            const [x, z, tx, tz] = sub.at(s), ym = yOfLrt(x, z);
            if (inLrtStation(x, z)) continue;
            if (Math.hypot(x - (-12), z - 5890) < 52) continue; /* bentang bebas Jembatan Lengkung Bentang Panjang di atas Tol Dalam Kota! */
            PIERS.push([x, z, Math.atan2(-tz, tx), ym - 1.55, ym > 13.0 ? 7.2 : 5.8]);
          }
        }
      }
      RAILPL.push({ pl: sub, y: 10.5, yfn: yfnLrt, isLrt: true, isXover: isLrtXover, r });
      continue;
    }
    /* Naikkan yRib rel permukaan ke 0.275+ m (di atas permukaan air 0.175 m & bank 0.155 m -> NOL rel tenggelam terputus di perlintasan kanal Tomang!) */
    const yRib = y >= 8.5 ? (y + 0.30) : (isLowCanalBr ? 0.30 : 0.275 + (ri++ % 5) * 0.004);
    (y >= 8.5 ? BbElev : BbGnd).add(roadChunkKey(...pl.p[0]), ribbon(pl, (isGambirXover || isMrtPocket) ? 3.2 : rw, yRib, [rw, 1, 0], [pl.L, 0], id));
    if (y >= 8.5 && !isGambirXover && !(isMrtPocket && r.id !== 'w512998830')) {
      const subElev = subdividePL(pl, 12);
      emitRailUGirder(subElev, () => y, isMrtPocket ? 2.15 : 2.50);
      if (!isMrtPocket) {
        for (let s = 12; s < pl.L - 8; s += 24) {
          const [x, z, tx, tz] = pl.at(s);
          PIERS.push([x, z, Math.atan2(-tz, tx), y - 1.55, 5.6]);
        }
      }
    } else if (isLowCanalBr) {
      /* gelagar pelat baja sisi kiri-kanan jembatan kereta Banjir Kanal Barat / Kali Krukut (rata permukaan rel, nol tebing 8 m!) */
      for (let i = 0; i < pl.p.length - 1; i++) {
        const a = pl.p[i], b = pl.p[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], sl = Math.hypot(dx, dz); if (sl < 0.5) continue;
        const ang = Math.atan2(-dz, dx), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, nx = dz / sl, nz = -dx / sl;
        for (const sd of [-2.05, 2.05]) {
          const g = new THREE.BoxGeometry(sl + 0.4, 1.45, 0.34).rotateY(ang).translate(mx + nx * sd, 0.85, mz + nz * sd);
          g.deleteAttribute('uv'); steelParts.push(g.toNonIndexed());
        }
        const deck = new THREE.BoxGeometry(sl + 0.4, 0.42, 4.3).rotateY(ang).translate(mx, 0.06, mz);
        deck.deleteAttribute('uv'); steelParts.push(deck.toNonIndexed());
      }
    } else {
      /* Deteksi otomatis SEMUA perlintasan rel permukaan menyeberangi kanal/sungai (mis. w494047093 & w497608688 di Tomang):
         bangun dek beton-baja + gelagar pelat baja sisi kiri-kanan agar jembatan kereta nyambung mulus persis jalan sebelah! */
      let inSpan = false, s0 = 0;
      const emitRailBridge = (aS, bS) => {
        const sa = Math.max(0, aS - 1.4), sb = Math.min(pl.L, bS + 1.4), sl = sb - sa;
        if (sl < 3.5) return;
        const [x0, z0] = pl.at(sa), [x1, z1] = pl.at(sb);
        const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 3.0) return;
        const ang = Math.atan2(-dz, dx), mx = (x0 + x1) * 0.5, mz = (z0 + z1) * 0.5, nx = dz / L, nz = -dx / L;
        const deck = new THREE.BoxGeometry(L + 0.6, 0.24, 3.85).rotateY(ang).translate(mx, 0.14, mz);
        deck.deleteAttribute('uv'); steelParts.push(deck.toNonIndexed());
        for (const sd of [-1.98, 1.98]) {
          const gr = new THREE.BoxGeometry(L + 0.8, 0.92, 0.28).rotateY(ang).translate(mx + nx * sd, 0.62, mz + nz * sd);
          gr.deleteAttribute('uv'); steelParts.push(gr.toNonIndexed());
        }
      };
      for (let s = 0; s <= pl.L; s += 2.0) {
        const [rx, rz] = pl.at(s), ov = overWaterR(rx, rz);
        if (ov && !inSpan) { inSpan = true; s0 = s; }
        else if (!ov && inSpan) { inSpan = false; emitRailBridge(s0, s); }
      }
      if (inSpan) emitRailBridge(s0, pl.L);
    }
    RAILPL.push({ pl, y, r });
  }
  /* Sepur badug (buffer stop merah-putih KAI) di ujung buntu Depo Tanah Abang & overrun barat terminus LRT Dukuh Atas BSI! */
  const BADUG_ENDS = [
    ['w1217668324', 1], ['w1217668325', 1],
    ['w1422433004', 1], ['w1422433005', 0],
  ];
  for (const [bid, end] of BADUG_ENDS) {
    const it = RAILPL.find(x => x.r.id === bid); if (!it) continue;
    const p = it.pl.p, a = end ? p[p.length - 1] : p[0], b = end ? p[p.length - 2] : p[1];
    const ang = Math.atan2(-(a[1] - b[1]), a[0] - b[0]);
    const yB = it.yfn ? it.yfn(end ? it.pl.L : 0) : (it.y || 0);
    const gR = new THREE.BoxGeometry(0.55, 1.15, 2.55).rotateY(ang).translate(a[0], yB + 0.56, a[1]); gR.deleteAttribute('uv'); bufRedP.push(gR.toNonIndexed());
    const gW = new THREE.BoxGeometry(0.62, 0.28, 2.60).rotateY(ang).translate(a[0], yB + 0.76, a[1]); gW.deleteAttribute('uv'); bufWhtP.push(gW.toNonIndexed());
  }
  /* =========================================================================
     DETEKSI OTOMATIS SELURUH PERLINTASAN SEBIDANG NYATA JAKARTA (JPL KAI)
     Mencatat semua perpotongan jalan permukaan x rel permukaan (di luar jembatan layang Sudirman/Madiun)
     ke WORLD_ANCHORS.railCrossings agar palang pintu KAI & pengereman lalu lintas tersinkron 100%!
     ========================================================================= */
  if (ctx.WORLD_ANCHORS) {
    const jplList = ctx.WORLD_ANCHORS.railCrossings = [];
    const gndRails = RAILPL.filter(rl => (rl.y || 0) < 4 && !rl.isMrt && !rl.isLrt);
    const gndDrives = ROADS.filter(rd => !rd.r.y && !rd.r.underpass && (ROADCLS[rd.r.c]?.[1] || 0) >= 2 && rd.r.c !== 'service');
    const segCross2 = (a, b, c, d) => {
      const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
      const den = rx * sz - rz * sx; if (Math.abs(den) < 1e-6) return null;
      const qx = c[0] - a[0], qz = c[1] - a[1];
      const t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
      return (t >= 0 && t <= 1 && u >= 0 && u <= 1) ? [a[0] + t * rx, a[1] + t * rz] : null;
    };
    const rawHits = [];
    for (let ri2 = 0; ri2 < gndDrives.length; ri2++) {
      const rd = gndDrives[ri2], rpts = rd.pl.p;
      for (let i = 0; i < rpts.length - 1; i++) {
        const a = rpts[i], b = rpts[i + 1];
        const rx0 = Math.min(a[0], b[0]), rx1 = Math.max(a[0], b[0]), rz0 = Math.min(a[1], b[1]), rz1 = Math.max(a[1], b[1]);
        for (let li = 0; li < gndRails.length; li++) {
          const rl = gndRails[li], lpts = rl.pl.p;
          for (let j = 0; j < lpts.length - 1; j++) {
            const c = lpts[j], d = lpts[j + 1];
            if (Math.max(c[0], d[0]) < rx0 || Math.min(c[0], d[0]) > rx1 || Math.max(c[1], d[1]) < rz0 || Math.min(c[1], d[1]) > rz1) continue;
            const p = segCross2(a, b, c, d);
            if (p) {
              const rdx = b[0] - a[0], rdz = b[1] - a[1], rlL = Math.hypot(rdx, rdz) || 1;
              const ldx = d[0] - c[0], ldz = d[1] - c[1], llL = Math.hypot(ldx, ldz) || 1;
              rawHits.push({ x: p[0], z: p[1], roadTx: rdx / rlL, roadTz: rdz / rlL, railTx: ldx / llL, railTz: ldz / llL, roadW: rd.r.w || 6, name: rd.r.n || rd.r.id, rdId: rd.r.id });
            }
          }
        }
      }
    }
    /* Klaster per perlintasan sebidang (radius 24 m) -> 1 titik JPL lengkap dengan lebar efektif & arah jalan/rel! */
    for (const h of rawHits) {
      let cl = jplList.find(g => Math.hypot(g.x - h.x, g.z - h.z) < 24);
      if (!cl) {
        cl = {
          id: jplList.length, x: h.x, z: h.z, sx: h.x, sz: h.z, n: 1,
          roadTx: h.roadTx, roadTz: h.roadTz, railTx: h.railTx, railTz: h.railTz,
          roadW: h.roadW, name: h.name, closed: false, warn: 0, armAng: 0
        };
        jplList.push(cl);
      } else {
        cl.sx += h.x; cl.sz += h.z; cl.n++;
        cl.x = cl.sx / cl.n; cl.z = cl.sz / cl.n;
        if (h.roadW > cl.roadW) { cl.roadW = h.roadW; cl.roadTx = h.roadTx; cl.roadTz = h.roadTz; cl.name = h.name; }
      }
    }
  }
  ctx.yOfLrt = yOfLrt;
  /* Rel permukaan datar castShadow = false; dek viaduk KRL layang tetap castShadow = true agar matahari TIDAK tembus viaduk! */
  const railMat = groundMat(4);
  BbGnd.flush(railMat, { cast: false, keepForPicking: true }).forEach(m => PICK.push(m));
  BbElev.flush(railMat, { cast: true, keepForPicking: true }).forEach(m => PICK.push(m));
  if (rcP.length) {
    const rcg = new THREE.BufferGeometry();
    rcg.setAttribute('position', new THREE.Float32BufferAttribute(rcP, 3));
    rcg.setAttribute('normal', new THREE.Float32BufferAttribute(rcN, 3));
    rcg.setAttribute('color', new THREE.Float32BufferAttribute(rcC, 3));
    const rcm = new THREE.Mesh(rcg, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 2 }), 'railUGirder'));
    rcm.castShadow = rcm.receiveShadow = true; scene.add(rcm);
  }
  if (gb.p.length) { const m = new THREE.Mesh(gb.build(), buildingMat()); m.castShadow = m.receiveShadow = true; scene.add(m); }
  if (steelParts.length) { const m = new THREE.Mesh(mergeGeometries(steelParts), STEEL_BR); m.castShadow = m.receiveShadow = true; scene.add(m); }
  if (bufRedP.length) { const m = new THREE.Mesh(mergeGeometries(bufRedP), BUF_RED); m.castShadow = true; scene.add(m); }
  if (bufWhtP.length) { const m = new THREE.Mesh(mergeGeometries(bufWhtP), BUF_WHT); scene.add(m); }
  window.__flyoverAudit = {
    mrtUGirderVerts: rcP.length / 3,
    semanggiTurbineWays: ROADS.filter(d => ['w28196854','w551564889','w506871878','w456934777','w525856264','w551564894','w506871877'].includes(d.r.id)).map(d => ({ id: d.r.id, y: d.r.y, peak: +(d.yfn ? d.yfn(d.pl.L * 0.5) : 0).toFixed(2) })),
    kor13Ways: ROADS.filter(d => d.r.c === 'busway' && d.r.bk === 'fly' && d.pl.at(d.pl.L * 0.5)[1] > 5500).map(d => ({ id: d.r.id, y: d.r.y, minY: +(d.yfn ? Math.min(d.yfn(0), d.yfn(d.pl.L * 0.5), d.yfn(d.pl.L)) : 0).toFixed(2) })),
  };
}
/* pilar tidak boleh berdiri di badan jalan permukaan, rel, kanal, atau gedung (5-point rotated pile-cap sweep!) */
{ const G = new Map(), GW = new Map(), GB2 = new Map(), C = 25;
  const add = (grid, a, b, hw) => { for (let cx = Math.floor((Math.min(a[0], b[0]) - hw - 3) / C); cx <= Math.floor((Math.max(a[0], b[0]) + hw + 3) / C); cx++) for (let cz = Math.floor((Math.min(a[1], b[1]) - hw - 3) / C); cz <= Math.floor((Math.max(a[1], b[1]) + hw + 3) / C); cz++) { const k = cx + ',' + cz; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([a, b, hw]); } };
  for (const rd of ROADS) if ((!rd.r.y || rd.r.underpass) && (ROADCLS[rd.r.c] || [0, 0])[1] >= 1) { const p = rd.pl.p; for (let i = 0; i < p.length - 1; i++) add(G, p[i], p[i + 1], rd.r.w / 2 + (rd.r.underpass ? 2.4 : 0)); }
  for (const r of REC.l) if (!r.y) { const p = pts2(r.p); for (let i = 0; i < p.length - 1; i++) add(G, p[i], p[i + 1], 3.8); }
  for (const wr of REC.w) if (wr.id !== 'w330572240' && (wr.w || 0) >= 4.0 && wr.p) { const p = pts2(wr.p); for (let i = 0; i < p.length - 1; i++) add(GW, p[i], p[i + 1], (wr.w || 6) * 0.5); }
  for (const br of REC.b) {
    if (!br.r || !br.r[0] || br.t === 'roof' || br.id === 'w500593024' || br.id === 'w500590679') continue;
    const bp = pts2(br.r[0]); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < bp.length; k++) { if (bp[k][0] < x0) x0 = bp[k][0]; if (bp[k][0] > x1) x1 = bp[k][0]; if (bp[k][1] < z0) z0 = bp[k][1]; if (bp[k][1] > z1) z1 = bp[k][1]; }
    for (let cx = Math.floor((x0 - 2) / C); cx <= Math.floor((x1 + 2) / C); cx++) for (let cz = Math.floor((z0 - 2) / C); cz <= Math.floor((z1 + 2) / C); cz++) {
      const k = cx + ',' + cz; if (!GB2.has(k)) GB2.set(k, []); GB2.get(k).push([x0, z0, x1, z1]);
    }
  }
  const hitSeg = (grid, x, z, pad) => (grid.get(Math.floor(x / C) + ',' + Math.floor(z / C)) || []).some(([a, b, hw]) => { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)); return Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z) < hw + pad; });
  const hitB = (x, z, pad) => (GB2.get(Math.floor(x / C) + ',' + Math.floor(z / C)) || []).some(b => x >= b[0] - pad && x <= b[2] + pad && z >= b[1] - pad && z <= b[3] + pad);
  const hit5 = (x, z, a, halfW) => {
    const ca = Math.cos(a), sa = Math.sin(a), ox = -sa, oz = -ca, tx = ca, tz = -sa;
    const pts = [[x, z]];
    for (const sl of [-1, 1]) for (const sw of [-1, 1]) pts.push([x + tx * 1.25 * sl + ox * halfW * sw, z + tz * 1.25 * sl + oz * halfW * sw]);
    return pts.some(([px, pz]) => hitSeg(G, px, pz, 0.95) || hitSeg(GW, px, pz, 1.25) || hitB(px, pz, 0.6));
  };
  const before = PIERS.length;
  for (let i = PIERS.length - 1; i >= 0; i--) {
    const halfW = Math.min(PIERS[i][4] || 3.2, 3.2) * 0.5 + 0.55;
    if (hit5(PIERS[i][0], PIERS[i][1], PIERS[i][2], halfW)) PIERS.splice(i, 1);
  }
  window.__pierAudit = { kept: PIERS.length, finalDropped: before - PIERS.length }; }
/* Lampu jalan (PJU) dilarang keras tumbuh di dalam koridor Portal/Rel MRT Sisingamangaraja atau di atas jalur rel manapun! */
{ const RG = new Map(), C = 28;
  for (const rl of RAILPL) {
    const p = rl.pl.p;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1], pad = 4.2;
      for (let cx = Math.floor((Math.min(a[0], b[0]) - pad) / C); cx <= Math.floor((Math.max(a[0], b[0]) + pad) / C); cx++)
        for (let cz = Math.floor((Math.min(a[1], b[1]) - pad) / C); cz <= Math.floor((Math.max(a[1], b[1]) + pad) / C); cz++) {
          const k = cx + ',' + cz; if (!RG.has(k)) RG.set(k, []); RG.get(k).push([a, b]);
        }
    }
  }
  const nearAnyRail = (x, z) => (RG.get(Math.floor(x / C) + ',' + Math.floor(z / C)) || []).some(([a, b]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    return Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z) < 3.4;
  });
  const HALTE_LAMP_SKIP = [];
  for (const hb of REC.b) {
    if (!hb.r || !hb.r[0]) continue;
    if (hb.t !== 'transportation' && !/Halte|BRT/i.test(hb.n || '')) continue;
    const hpts = pts2(hb.r[0]);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < hpts.length; k++) {
      const hx = hpts[k][0], hz = hpts[k][1];
      if (hx < x0) x0 = hx; if (hx > x1) x1 = hx; if (hz < z0) z0 = hz; if (hz > z1) z1 = hz;
    }
    HALTE_LAMP_SKIP.push([x0 - 2.8, z0 - 2.8, x1 + 2.8, z1 + 2.8]);
  }
  const inAnyHalteBox = (x, z) => {
    for (let k = 0; k < HALTE_LAMP_SKIP.length; k++) {
      const b = HALTE_LAMP_SKIP[k];
      if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return true;
    }
    return false;
  };
  const majorJns = [];
  for (const j of ROAD_JN.values()) if (j.n >= 3 && j.w >= 7) majorJns.push([j.p[0], j.p[1], j.w * 0.46]);
  const inMajorJn = (x, z) => {
    for (let k = 0; k < majorJns.length; k++) {
      const j = majorJns[k];
      if (Math.hypot(x - j[0], z - j[1]) < j[2]) return true;
    }
    return false;
  };
  let lDrop = 0;
  for (let i = LAMPS.length - 1; i >= 0; i--) {
    const lx = LAMPS[i][0], lz = LAMPS[i][1];
    const inMrtPortalCorridor = lx >= -3223.4 && lx <= -3209.6 && lz >= 5485 && lz <= 5730;
    const inScbdUpTrench = (lz >= 4659.0 && lz <= 4670.5) && ((lx >= -2154 && lx <= -2065) || (lx >= -1850 && lx <= -1758));
    const inTolMerakUpPortal = Math.hypot(lx - (-3923.0), lz - (-16.0)) < 23.0 || Math.hypot(lx - (-3914.0), lz - (20.0)) < 23.0;
    const inTomangPlaza = lx >= -3558 && lx <= -3440 && lz >= -502 && lz <= -414;
    if (inMrtPortalCorridor || inScbdUpTrench || inTolMerakUpPortal || inTomangPlaza || inMajorJn(lx, lz) || nearAnyRail(lx, lz) || inAnyHalteBox(lx, lz)) { LAMPS.splice(i, 1); lDrop++; }
  }
  window.__lampsRailDropped = lDrop;
}

  Object.assign(ctx, {
    DRIVE_ANY, FLY_DECKS, JPO_CLEAR, JPOSEG, KALI_PARAPETS, LAMPS, PIERS, RAILPL, ROADCLS, ROADS, SCBD_UP_DATA, SIDEWALK, TOMANG_PARAPETS, TOMANG_UP_BUSWAY_ID, TOMANG_UP_DATA, TOMANG_UP_GORE_ID, nearParallelFly3D
  });
}
