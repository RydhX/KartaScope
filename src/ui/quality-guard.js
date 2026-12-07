/**
 * Penjaga tombol kualitas Ultra untuk GPU terintegrasi.
 * Tier terdeteksi dari `GPU.defaultQuality` (hasil `classifyGpuPreset()` di core/capabilities.js).
 * Jika 'lite' (mis. Intel UHD 620), Ultra diberi tooltip peringatan + tanda visual, tetapi tetap bisa diklik.
 */
export const ULTRA_IGPU_HINT = 'Disarankan GPU diskrit — dapat menyebabkan lag pada iGPU';
export const ULTRA_IGPU_NOTICE = 'Ultra dapat menyebabkan lag pada iGPU. Kembali ke Lite jika tampilan tersendat.';

/** True bila tombol Ultra perlu diberi peringatan untuk perangkat ini. */
export function shouldWarnUltra(gpu) {
  return !!gpu && gpu.defaultQuality === 'lite';
}

export function initQualityGuard(ctx) {
  const $ = ctx.$;
  const btn = $('#qual button[data-q="ultra"]');
  if (!btn || !shouldWarnUltra(ctx.GPU)) return null;

  btn.title = ULTRA_IGPU_HINT;
  btn.dataset.warn = '1';

  const note = $('#qualNote');
  let timer = 0;
  btn.addEventListener('click', () => {
    if (!note) return;
    note.textContent = ULTRA_IGPU_NOTICE;
    note.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { note.hidden = true; }, 6000);
  });
  /* pindah ke preset lain menutup catatan */
  for (const b of $('#qual').querySelectorAll('button')) {
    if (b !== btn) b.addEventListener('click', () => { clearTimeout(timer); if (note) note.hidden = true; });
  }
  return { btn };
}
