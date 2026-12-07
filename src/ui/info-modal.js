/**
 * Modal Info & Pintasan (#infoModal). Dibuka dari tombol #infoBtn atau tombol `?`.
 * Menutup lewat #infoClose, klik di luar kartu, atau Esc. Saat terbuka, pintasan peta di belakangnya tidak aktif.
 * Daftar pintasan di index.html harus sama dengan handler keydown di camera-picking-hud.js.
 */
const isTypingTarget = t =>
  !!(t && ((t.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type)) || t.tagName === 'TEXTAREA' || t.isContentEditable));

export function initInfoModal(ctx) {
  const $ = ctx.$;
  const modal = $('#infoModal'), btn = $('#infoBtn'), closeBtn = $('#infoClose');
  if (!modal || !btn || !closeBtn) return null;
  let lastFocus = null;

  const isOpen = () => !modal.hidden;
  const open = () => {
    if (isOpen()) return;
    lastFocus = document.activeElement;
    modal.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    closeBtn.focus({ preventScroll: true });
    ctx.audio?.playUiTick?.('btn');
  };
  const close = () => {
    if (!isOpen()) return;
    modal.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    (lastFocus && lastFocus.focus ? lastFocus : btn).focus({ preventScroll: true });
    lastFocus = null;
  };

  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  closeBtn.addEventListener('click', close);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) close(); });

  /* capture: Esc menutup modal saja (tidak ikut melepas pilihan gedung) dan pintasan peta tidak bocor ke belakang modal */
  addEventListener('keydown', e => {
    if (isOpen()) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key === 'Tab') { e.preventDefault(); closeBtn.focus({ preventScroll: true }); }
      e.stopImmediatePropagation();
      return;
    }
    if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '?') { e.preventDefault(); open(); }
  }, true);

  return { open, close, isOpen };
}
