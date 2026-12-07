import { detectHardware, probeWebGPU, createConfig, MOBILE, REDUCED } from './capabilities.js';

export function initDom(ctx) {
  const $ = s => document.querySelector(s);

  const showErr = e => {
    const el = $('#err');
    if (!el) return;
    el.style.display = 'block';
    el.textContent = 'Terjadi kendala tampilan: ' + (e && e.message ? e.message : String(e));
  };
  window.addEventListener('error', e => showErr(e.error || e.message));

  const LMAP = { p: 0, d: 0, draw: null };

  /* Loader hanya menampilkan status nyata (#ltxt) dan persen (#lpct); tanpa teks hiasan. */
  const loaderSet = (t, p) => {
    const ltxt = $('#ltxt'), lbar = $('#lbar'), pc = $('#lpct');
    if (ltxt) ltxt.textContent = t;
    if (lbar) lbar.style.width = (p * 100) + '%';
    if (pc) pc.textContent = p >= 1 ? '100%' : Math.round(p * 100) + '%';
    LMAP.p = p;
    if (LMAP.draw) LMAP.draw();
    if (p >= 1 && !LMAP.doneAt) {
      LMAP.doneAt = performance.now();
      $('#loader')?.classList.add('done');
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
