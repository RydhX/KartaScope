import { detectHardware, probeWebGPU, createConfig, MOBILE, REDUCED } from './capabilities.js';

export function initDom(ctx) {
  const $ = s => document.querySelector(s);

  // Concave top-right clip-path + hairline SVG border for #dock (rAF-throttled + dimension cached)
  {
    const dockEl = $('#dock'), bgEl = $('#dockBg'), rimSvg = $('#dockRim'), rimP = $('#dockRimPath'), togEl = $('#dockTog');
    let rafId = 0, lastW = -1, lastH = -1, lastNW = -1, lastNH = -1;
    const syncDockShape = () => {
      rafId = 0;
      if (!dockEl || !bgEl || !rimP) return;
      const W = Math.round(dockEl.offsetWidth), H = Math.round(dockEl.offsetHeight);
      if (W < 80 || H < 32) return;
      const togW = togEl ? Math.round(togEl.offsetWidth) || 32 : 32;
      const togH = togEl ? Math.round(togEl.offsetHeight) || 30 : 30;
      const nw = Math.min(W - 30, togW + 3);
      const nh = Math.min(togH + 3, Math.max(27, H - 11));
      if (W === lastW && H === lastH && nw === lastNW && nh === lastNH) return;
      lastW = W; lastH = H; lastNW = nw; lastNH = nh;
      const rs = Math.min(8, Math.max(2, (H - nh) * 0.40));
      const R = Math.min(14, H * 0.34, Math.max(4, H - nh - rs));
      const rc = Math.min(14, Math.max(2, nh - rs - 1));
      const d = `M ${R} 0 L ${W - nw - rs} 0 Q ${W - nw} 0 ${W - nw} ${rs} L ${W - nw} ${nh - rc} Q ${W - nw} ${nh} ${W - nw + rc} ${nh} L ${W - rs} ${nh} Q ${W} ${nh} ${W} ${nh + rs} L ${W} ${H - R} Q ${W} ${H} ${W - R} ${H} L ${R} ${H} Q 0 ${H} 0 ${H - R} L 0 ${R} Q 0 0 ${R} 0 Z`;
      bgEl.style.clipPath = `path('${d}')`;
      bgEl.style.webkitClipPath = `path('${d}')`;
      rimSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      rimP.setAttribute('d', d);
    };
    const scheduleSync = () => {
      if (!rafId) rafId = requestAnimationFrame(syncDockShape);
    };
    if (dockEl) {
      new ResizeObserver(scheduleSync).observe(dockEl);
      scheduleSync();
    }
  }

  const showErr = e => {
    const el = $('#err');
    if (!el) return;
    el.style.display = 'block';
    el.textContent = 'Terjadi kendala tampilan: ' + (e && e.message ? e.message : String(e));
  };
  window.addEventListener('error', e => showErr(e.error || e.message));

  const LMAP = { p: 0, d: 0, draw: null };

  const LQUIP = (() => {
    const L = [
      'Menyusuri Sumbu Filosofis Yogyakarta…',
      'Mengkalibrasi elevasi lereng Merapi…',
      'Menyusun bantaran Kali Code…',
      'Menata koridor Tugu – Malioboro – Kraton…',
      'Menyiapkan andong & becak Malioboro…',
      'Menyelaraskan arah utara Tugu Pal Putih…',
      'Memuat ruang kampus Bulaksumur…',
      'Menyiapkan simulasi iklim tropis Yogyakarta…',
    ];
    for (let i = L.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [L[i], L[j]] = [L[j], L[i]];
    }
    let k = 0, hid = 0;
    const el = () => document.getElementById('lquip');
    const swap = txt => {
      const e = el(); if (!e) return;
      e.textContent = txt; e.classList.remove('qin'); void e.offsetWidth; e.classList.add('qin');
    };
    const iv = setInterval(() => swap(L[k++ % L.length]), 2400);
    swap(L[k++]);
    return {
      end() {
        clearInterval(iv);
        if (!hid) { hid = 1; swap('Yogyakarta siap.'); }
      },
    };
  })();

  const loaderSet = (t, p) => {
    const ltxt = $('#ltxt'), lbar = $('#lbar'), pc = $('#lpct');
    if (ltxt) ltxt.textContent = t;
    if (lbar) lbar.style.width = (p * 100) + '%';
    if (pc) pc.textContent = p >= 1 ? 'OK' : Math.round(p * 100) + '%';
    LMAP.p = p;
    if (LMAP.draw) LMAP.draw();
    if (p >= 1 && !LMAP.doneAt) {
      LMAP.doneAt = performance.now();
      $('#loader')?.classList.add('done');
      LQUIP.end();
    }
  };

  const tick0 = () => new Promise(r => setTimeout(r, 0));

  // Cross-platform hardware profiler (Mac M1-M4, iPhone 15/16+, iPad Pro M-series, Android flagships, WebGPU probe)
  const GPU = detectHardware();
  GPU.name = GPU.raw;
  GPU.pk = GPU.storeKey;
  GPU.isAppleSilicon = GPU.isApple && !GPU.isIOS;
  GPU.isAppleM3Plus = GPU.profile === 'mac-m3-m4' || GPU.isAppleProMax;
  GPU.isHighDiscrete = GPU.profile === 'discrete-high';
  probeWebGPU(GPU); // Async non-blocking WebGPU adapter info enrichment

  const CFG = createConfig(GPU);
  const { T3, T4 } = CFG;

  Object.assign(ctx, {
    $, CFG, GPU, LMAP, MOBILE, REDUCED, T3, T4, loaderSet, tick0, showErr,
  });
}
