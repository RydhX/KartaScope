import * as THREE from 'three';
import { CITY_CONFIG, isSyntheticDataMode } from '../config/city-config.js';
import { detectMobileAndConstrained } from '../core/capabilities.js';
import { createMobileCorridorFilter } from '../world/buildings/mobile-corridor.js';

async function fetchOsmOffThread(url) {
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('../workers/osm.worker.js', import.meta.url), { type: 'module' });
      return await new Promise((resolve, reject) => {
        worker.onmessage = (ev) => {
          worker.terminate();
          if (ev.data?.ok) resolve(ev.data.data);
          else reject(new Error(ev.data?.error || 'osm-worker failed'));
        };
        worker.onerror = (err) => {
          worker.terminate();
          reject(err);
        };
        worker.onmessageerror = (err) => {
          worker.terminate();
          reject(err);
        };
        worker.postMessage({ url });
      });
    } catch (_) {
      // Fall back cleanly to main-thread fetch + DecompressionStream
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading OSM dataset`);
  const buf = await res.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const isGz = u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
  if (!isGz) return JSON.parse(new TextDecoder().decode(u8));
  const text = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(text);
}

export async function initOsmData(ctx) {
  const { $, CFG, LMAP, loaderSet, tick0 } = ctx;
  loaderSet('Memuat data OSM…', 0.05);
  await tick0();

  let RAW = null;
  if (isSyntheticDataMode()) {
    RAW = [{
      k: 'meta',
      o: [CITY_CONFIG.origin.lon, CITY_CONFIG.origin.lat, CITY_CONFIG.projection.KX, CITY_CONFIG.projection.KZ],
      q: CITY_CONFIG.projection.quantizeM,
      slab: [...CITY_CONFIG.slab],
      ts: '2026-12-07T00:00:00.000Z',
      mpl: 3.5,
      src: 'KartaScope Phase 1 Synthetic Yogyakarta Skeleton',
      synthetic: true,
    }];
  } else {
    const dataUrl = new URL(CITY_CONFIG.data.osmUrl, window.location.href).href;
    RAW = await fetchOsmOffThread(dataUrl);
  }
  const META = RAW[0];
  const [LON0, LAT0, KX, KZ] = META.o, Qd = META.q;
  const toLL = (x, z) => [x / KX + LON0, -z / KZ + LAT0];
  const toXZ = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
  const [SX0, SZ0, SX1, SZ1] = META.slab, SW = SX1 - SX0, SD = SZ1 - SZ0;
  const pts2 = a => {
    const o = [];
    for (let i = 0; i < a.length; i += 2) o.push([a[i] * Qd, a[i + 1] * Qd]);
    return o;
  };

  const REC = { b: [], r: [], a: [], l: [], w: [], p: [] };
  ctx.state.TREEDATA = [];
  ctx.state.ROOFD = [];
  ctx.state.HIREC = null;
  const DX = {};
  for (let i = 1; i < RAW.length; i++) {
    const r = RAW[i];
    if (REC[r.k]) REC[r.k].push(r);
    else if (r.k === 'trees') ctx.state.TREEDATA = r.d;
    else if (r.k === 'roof') ctx.state.ROOFD = r.d;
    else if (r.k === 'hi') ctx.state.HIREC = r;
    else DX[r.k] = r;
  }
  RAW = null; // Release parsed root array reference immediately for GC

  // Loader road-network canvas projection
  {
    const cv = $('#lmap'), g2d = cv && cv.getContext('2d');
    if (g2d) {
      const dpr = Math.min(2, devicePixelRatio || 1), [mx, mz] = toXZ(...CFG.start), V = new THREE.Vector3(), oc = new THREE.OrthographicCamera();
      const RK = c => /^(motorway|trunk)/.test(c) ? 0 : /^primary/.test(c) ? 1 : /^secondary/.test(c) ? 2 : /^tertiary/.test(c) ? 3 : 4;
      const STY = [[2.0, 0.92], [1.5, 0.78], [1.1, 0.6], [0.8, 0.44], [0.55, 0.3]], L = [];
      for (const r of REC.r) {
        if (!r.p || r.p.length < 4 || r.y) continue;
        const p = pts2(r.p);
        let len = 0, cx = 0, cz = 0;
        for (let i = 0; i < p.length; i++) {
          cx += p[i][0]; cz += p[i][1];
          if (i) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        }
        const rk = RK(r.c || '');
        L.push({ p, rk, len, k: rk * 1e6 + Math.hypot(cx / p.length - mx, cz / p.length - mz) });
      }
      L.sort((a, b) => a.k - b.k);
      let tot = 0;
      for (const o of L) { o.c0 = tot; tot += o.len; }
      let W = 0, H = 0, done = 0, cam0 = null;
      // KINETIC ROAD FLOW: SVG overlay of telemetry pulses gliding along the real projected arterials (CSS stroke-dashoffset only).
      const SVGNS = 'http://www.w3.org/2000/svg', FLOW_MOTION = !matchMedia('(prefers-reduced-motion:reduce)').matches;
      const FLOW_MAX = [22, 14], FLOW_MIN_PX = [70, 120], BASE_A = [0.16, 0.16, 0.11, 0.085, 0.07];
      const fl = document.createElementNS(SVGNS, 'svg'); fl.id = 'lflow'; fl.setAttribute('aria-hidden', 'true'); cv.after(fl);
      let flN = [0, 0];
      const flowReset = cam => {
        flN = [0, 0];
        fl.setAttribute('viewBox', `0 0 ${W} ${H}`);
        V.set(mx, 0, mz).project(cam); // Tugu Pal Putih node (CFG.start = city origin)
        const nx = ((V.x + 1) * 0.5 * W).toFixed(1), ny = ((1 - V.y) * 0.5 * H).toFixed(1);
        fl.innerHTML = `<g class="lnode" transform="translate(${nx} ${ny})"><circle class="ln-r" r="176"/><circle class="ln-b" r="168"/><path class="ln-t" d="M0-184v14M0 170v14M-184 0h14M170 0h14"/></g>`;
      };
      const addFlow = (o, i) => {
        const c = o.rk <= 1 ? 0 : o.rk === 2 ? 1 : -1;
        if (!FLOW_MOTION || c < 0 || flN[c] >= FLOW_MAX[c] || o.sl < FLOW_MIN_PX[c]) return;
        const h = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296; // deterministic per-road phase
        const s = o.s, n = s.length / 2, rev = (flN[0] + flN[1]) & 1; // alternate direction: inbound / outbound
        let d = '';
        for (let j = 0; j < n; j++) { const k = (rev ? n - 1 - j : j) * 2; d += (j ? 'L' : 'M') + s[k].toFixed(1) + ' ' + s[k + 1].toFixed(1); }
        const len = o.sl, T = Math.min(c ? 34 : 68, len * 0.5);
        const dur = Math.min(9, Math.max(4, len / (c ? 70 : 95) + h * 2.5)), del = (-h * dur).toFixed(2);
        // tapered streak = stacked dashes sharing one front edge: offset_x = offset - T + Tx
        const LAY = c ? [['lf-i', T]] : [['lf-t', T], ['lf-m', T * 0.45], ['lf-h', T * 0.16]];
        for (const [cls, tx] of LAY) {
          const p = document.createElementNS(SVGNS, 'path');
          p.setAttribute('d', d); p.setAttribute('class', 'lf ' + cls);
          p.style.cssText = `stroke-dasharray:${tx.toFixed(1)} ${(len + T + 8).toFixed(1)};--a:${tx.toFixed(1)}px;--b:${(-len - T + tx).toFixed(1)}px;animation-duration:${dur.toFixed(2)}s;animation-delay:${del}s`;
          fl.appendChild(p);
        }
        flN[c]++;
      };
      const setup = cam => {
        W = innerWidth; H = innerHeight;
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); done = 0;
        if (!cam) {
          const asp = W / H, FH = CFG.frustumH, P = CFG.pitch, yaw = Math.PI / 4, Dd = 6000;
          Object.assign(oc, { left: -FH * asp / 2, right: FH * asp / 2, top: FH / 2, bottom: -FH / 2, zoom: CFG.zoom.start, near: 1, far: 20000 });
          oc.position.set(mx + Math.cos(P) * Math.sin(yaw) * Dd, Math.sin(P) * Dd, mz + Math.cos(P) * Math.cos(yaw) * Dd);
          oc.lookAt(mx, 0, mz); oc.updateProjectionMatrix(); oc.updateMatrixWorld();
          cam = oc;
        }
        cam0 = cam; cam.updateMatrixWorld();
        for (const o of L) {
          const s = new Float32Array(o.p.length * 2);
          let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, sl = 0;
          for (let i = 0; i < o.p.length; i++) {
            V.set(o.p[i][0], 0, o.p[i][1]).project(cam);
            const x = (V.x + 1) * 0.5 * W, y = (1 - V.y) * 0.5 * H;
            s[i * 2] = x; s[i * 2 + 1] = y;
            if (i) sl += Math.hypot(x - s[i * 2 - 2], y - s[i * 2 - 1]);
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          o.s = s; o.sl = sl; o.vis = x1 > -20 && x0 < W + 20 && y1 > -20 && y0 < H + 20;
        }
        g2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        g2d.clearRect(0, 0, W, H);
        g2d.lineCap = 'round'; g2d.lineJoin = 'round';
        flowReset(cam);
      };
      const draw = () => {
        if (!L.length) return;
        if (!W) setup(null);
        const f = LMAP.d * tot; let rk = -1;
        while (done < L.length && L[done].c0 + L[done].len <= f) {
          const oi = done++, o = L[oi]; if (!o.vis) continue;
          if (o.rk !== rk) {
            if (rk >= 0) g2d.stroke();
            rk = o.rk; g2d.beginPath(); g2d.lineWidth = STY[rk][0]; g2d.strokeStyle = `rgba(15,23,42,${BASE_A[rk]})`;
          }
          const s = o.s; g2d.moveTo(s[0], s[1]);
          for (let i = 2; i < s.length; i += 2) g2d.lineTo(s[i], s[i + 1]);
          addFlow(o, oi);
        }
        if (rk >= 0) g2d.stroke();
      };
      // RIPPLE kinetik: gelombang cahaya memancar dari tengah, jalan menyala + bergeser tipis mengikuti gelombang (ekor panjang di belakang muka gelombang). Digambar di WORKER.
      const WSRC = `
let cv,g,dpr=1,W=0,H=0,C=[],on=1;
const LW=[2.4,2,1.6,1.3,1.1],AL=[1,.92,.85,.78,.7],NB=6,SIG=16,TAIL=70,AMP=3.2,SPD=230;
onmessage=e=>{const m=e.data;
 if(m.t==='init'){cv=m.c;g=cv.getContext('2d');loop();}
 else if(m.t==='size'){dpr=m.dpr;W=m.w;H=m.h;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);C=[];}
 else if(m.t==='roads'){let n=0;for(const o of m.a)n+=o.s.length/2-1;const P=new Float32Array(n*4),K=new Uint8Array(n);let q=0;
  for(const o of m.a){const s=o.s;for(let i=2;i<s.length;i+=2){P[q*4]=s[i-2];P[q*4+1]=s[i-1];P[q*4+2]=s[i];P[q*4+3]=s[i+1];K[q]=o.k;q++;}}C.push({P,K,n});}
 else if(m.t==='stop'){on=0;self.close();}
};
function loop(){if(!on)return;const t=performance.now()/1000;
 if(W){g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,W,H);g.lineCap='round';
  const cx=W/2,cy=H/2,mr=Math.hypot(cx,cy)+120,per=mr+TAIL*2,F=[0,1,2].map(j=>(t*SPD+j*per/3)%per);
  const Q=[];for(let k=0;k<5;k++){const r=[];for(let l=0;l<NB;l++)r.push(new Path2D());Q.push(r);}
  const prof=(d)=>{let m=0;for(let j=0;j<3;j++){const x=F[j]-d;const v=x<0?Math.exp(-(x*x)/(SIG*SIG)):Math.exp(-x/TAIL)*(x<SIG*2?1:Math.exp(-(x-SIG*2)/TAIL*.5));if(v>m)m=v;}return m;};
  for(const c of C){const P=c.P,K=c.K;for(let i=0;i<c.n;i++){const a=i*4;let x0=P[a],y0=P[a+1],x1=P[a+2],y1=P[a+3];
   const dx0=x0-cx,dy0=y0-cy,dx1=x1-cx,dy1=y1-cy,d0=Math.hypot(dx0,dy0)||1,d1=Math.hypot(dx1,dy1)||1;
   const I0=prof(d0),I1=prof(d1),I=(I0+I1)*.5;if(I<.06)continue;
   const o0=AMP*I0/d0,o1=AMP*I1/d1;x0+=dx0*o0;y0+=dy0*o0;x1+=dx1*o1;y1+=dy1*o1;
   const l=Math.min(NB-1,(I*NB)|0),q=Q[K[i]][l];q.moveTo(x0,y0);q.lineTo(x1,y1);}}
  for(let k=0;k<5;k++)for(let l=0;l<NB;l++){g.lineWidth=LW[k]*(.6+.4*l/(NB-1));g.strokeStyle='rgba(236,252,170,'+(AL[k]*(l+1)/NB*.9).toFixed(3)+')';g.stroke(Q[k][l]);}}
 (self.requestAnimationFrame||(f=>setTimeout(f,16)))(loop);}
`;
      const LOADER_SWEEP = false; // loader terang: hanya jalan yang tergambar mengikuti progres, tanpa gelombang cahaya dekoratif
      let sw = null, wk = null, swDone = 0, swKey = '', swAt = 0;
      if (LOADER_SWEEP && !matchMedia('(prefers-reduced-motion:reduce)').matches && HTMLCanvasElement.prototype.transferControlToOffscreen) {
        try {
          sw = document.createElement('canvas'); sw.id = 'lsweep'; sw.setAttribute('aria-hidden', 'true'); cv.after(sw);
          const blobUrl = URL.createObjectURL(new Blob([WSRC], { type: 'text/javascript' }));
          try {
            wk = new Worker(blobUrl);
          } finally {
            URL.revokeObjectURL(blobUrl);
          }
          const oc2 = sw.transferControlToOffscreen();
          wk.postMessage({ t: 'init', c: oc2 }, [oc2]);
        } catch (e) { sw?.remove(); sw = wk = null; }
      }
      const sweep = now => {
        if (!wk || now - swAt < 100) return; swAt = now;
        const n = Math.min(done, L.length), key = W + 'x' + H;
        if (key !== swKey || n < swDone) { swKey = key; swDone = 0; wk.postMessage({ t: 'size', w: W, h: H, dpr }); }
        if (n > swDone) {
          const a = [];
          for (let i = swDone; i < n; i++) { const o = L[i]; if (o.vis) a.push({ k: o.rk, s: o.s.slice(), i }); }
          swDone = n; if (a.length) wk.postMessage({ t: 'roads', a });
        }
      };
      let _lmapRaf = 0;
      const loop = () => {
        if (!document.getElementById('lmap')) { _lmapRaf = 0; return; }
        const tgt = LMAP.p;
        if (LMAP.d < tgt) { LMAP.d = Math.min(tgt, LMAP.d + Math.max(0.004, (tgt - LMAP.d) * 0.12)); draw(); }
        else if (tgt < 1 && LMAP.d < Math.min(0.97, tgt + 0.1)) { LMAP.d += 0.0006; draw(); } // creep: jalan tetap tergambar walau load lagi stall
        if (W) sweep(performance.now());
        _lmapRaf = requestAnimationFrame(loop);
      };
      const onLmapResize = () => {
        if (document.getElementById('lmap') && W) { setup(cam0 === oc ? null : cam0); draw(); }
      };
      LMAP.draw = draw;
      LMAP.redraw = cam => { setup(cam); LMAP.d = 1; draw(); };
      LMAP.dispose = () => {
        if (_lmapRaf) { cancelAnimationFrame(_lmapRaf); _lmapRaf = 0; }
        window.removeEventListener('resize', onLmapResize);
        L.length = 0;
        cv.width = 0; cv.height = 0; fl.remove(); if (wk) { wk.postMessage({ t: 'stop' }); wk = null; } sw?.remove();
        LMAP.draw = null; LMAP.redraw = null; LMAP.dispose = null;
      };
      window.addEventListener('resize', onLmapResize);
      _lmapRaf = requestAnimationFrame(loop);
    }
  }

  // OSM anomaly curation (populated per-city in Phase 2+)
  {
    const DROP_B = new Set();
    REC.b = REC.b.filter(r => !DROP_B.has(r.id));
    REC.p = REC.p.filter(r => !DROP_B.has(r.id));
  }
  // Mobile / iOS Safari OOM guard: 1,400 m showcase corridor (Tugu / Malioboro / Kraton / UGM / full Kali Code).
  // Filtering happens before BID/fid assignment so IDs stay deterministic and lens LUT / picking remain consistent.
  {
    const env = detectMobileAndConstrained();
    const full = typeof location !== 'undefined' && new URLSearchParams(location.search).get('fullcity') === '1';
    if (env.mobileCorridorCapM > 0 && !full) {
      const keep = createMobileCorridorFilter({ radiusM: env.mobileCorridorCapM, qd: Qd, recW: REC.w });
      const inCorridor = r => {
        const ring = r.r && r.r[0] ? pts2(r.r[0]) : (r.p ? pts2(r.p) : null);
        if (!ring || !ring.length) return true;
        let cx = 0, cz = 0;
        for (let i = 0; i < ring.length; i++) { cx += ring[i][0]; cz += ring[i][1]; }
        return keep(cx / ring.length, cz / ring.length);
      };
      const before = REC.b.length;
      REC.b = REC.b.filter(inCorridor);
      REC.p = REC.p.filter(inCorridor);
      ctx.state.mobileCorridor = { before, after: REC.b.length, capM: env.mobileCorridorCapM };
    }
  }
  {
    const DROP_R = new Set();
    REC.r = REC.r.filter(r => !DROP_R.has(r.id));
  }

  if ($('#sub')) $('#sub').textContent = CITY_CONFIG.subtitle;
  if ($('#osmts')) {
    $('#osmts').textContent = 'data ' + new Date(META.ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }) + ' WIB';
  }

  Object.assign(ctx, {
    DX, META, Qd, REC, SD, SW, SX0, SX1, SZ0, SZ1, pts2, toLL, toXZ,
  });
}
