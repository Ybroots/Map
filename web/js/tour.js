(() => {
  'use strict';
  const KEY = 'tour-v1';
  const $ = (s) => document.querySelector(s);

  const STEPS = [
    { el: '#q', title: 'Tìm trạm', text: 'Gõ tên trạm hoặc tên xã, phường. Bản đồ và số liệu lọc theo ngay khi bạn gõ.' },
    { el: '#locate', title: 'Quanh bạn', text: 'Bấm “Định vị tôi” để xem có bao nhiêu trạm quanh vị trí của bạn. Hoặc chọn một điểm bất kỳ trên bản đồ.', panel: true },
    { el: '#radiusSeg', title: 'Bán kính', text: 'Chọn bán kính từ 1 đến 20 km. Kết quả gồm số trạm theo nhà mạng, loại trạm và các trạm gần nhất.', panel: true },
    { el: '#groups .grp', title: 'Bộ lọc', text: 'Bật hoặc tắt từng nhóm để thu hẹp bản đồ: nhà mạng, tỉnh cũ, công nghệ, độ cao, VR 360… Số trên mỗi nút là số trạm khớp.', panel: true },
    { el: '.colorby', title: 'Tô màu theo', text: 'Đổi tiêu chí tô màu ghim trên bản đồ. Chú giải ở góc dưới bên phải đổi theo.' },
    { el: '#map', title: 'Ghim trạm', text: 'Rê chuột để xem tên, bấm vào ghim để xem chi tiết. Ghim có huy hiệu mắt màu xanh là trạm có ảnh VR 360, bấm “Xem VR 360” để mở ngay trên trang.', center: true },
    { el: '#baseSeg', title: 'Bản đồ nền', text: 'Chuyển giữa ảnh vệ tinh, bản đồ đường phố và nền sáng.' },
    { el: '#aiBtn', title: 'Trợ lý AI', text: 'Hỏi bằng tiếng Việt, ví dụ “xã Gia Hiệp có bao nhiêu trạm Viettel” hoặc “trạm 4G của VinaPhone cao trên 30 m”.', optional: true },
  ];

  let steps = [], i = 0, hole, card;
  const phone = () => window.matchMedia('(max-width:760px)').matches;

  function build() {
    hole = document.createElement('div'); hole.className = 'tour-hole';
    card = document.createElement('div'); card.className = 'tour-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-live', 'polite');
    document.body.append(hole, card);
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      ({ next, prev, skip: end })[b.dataset.a]();
    });
  }

  function place(target, s) {
    const m = 8, pad = 6, vw = innerWidth, vh = innerHeight;
    let r = target.getBoundingClientRect();
    r = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    if (s.center) r = { left: vw / 2 - 40, top: vh / 2 - 40, width: 80, height: 80, right: vw / 2 + 40, bottom: vh / 2 + 40 };
    hole.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
    const cw = Math.min(330, vw - 24), ch = card.offsetHeight;
    card.style.width = cw + 'px';
    let x, y;
    if (phone()) { x = (vw - cw) / 2; y = r.top > vh / 2 ? Math.max(12, r.top - ch - 16) : Math.min(vh - ch - 12, r.bottom + 16); }
    else if (r.right + m + cw < vw - 12) { x = r.right + 16; y = r.top; }
    else if (r.bottom + ch + 24 < vh) { x = r.left; y = r.bottom + 16; }
    else if (r.top - ch - 24 > 0) { x = r.left; y = r.top - ch - 16; }
    else { x = r.left - cw - 16; y = r.top; }
    x = Math.max(12, Math.min(x, vw - cw - 12)); y = Math.max(12, Math.min(y, vh - ch - 12));
    card.style.left = x + 'px'; card.style.top = y + 'px';
  }

  function show() {
    const s = steps[i];
    const target = $(s.el);
    const open = $('#sheetBtn').getAttribute('aria-expanded') === 'true';
    if (phone() && !!s.panel !== open) $('#sheetBtn').click();
    if (s.panel) target.scrollIntoView({ block: 'center' });
    card.innerHTML = `<div class="tour-n">${i + 1} / ${steps.length}</div><h3>${s.title}</h3><p>${s.text}</p>` +
      `<div class="tour-b"><button class="link" data-a="skip">Bỏ qua</button><span></span>` +
      (i ? '<button class="tbtn" data-a="prev">Trước</button>' : '') +
      `<button class="tbtn primary" data-a="next">${i === steps.length - 1 ? 'Xong' : 'Tiếp'}</button></div>`;
    setTimeout(() => { if (!card) return; place(target, s); card.querySelector('[data-a=next]').focus({ preventScroll: true }); }, phone() ? 350 : s.panel ? 120 : 0);
  }
  const next = () => (i < steps.length - 1 ? (i++, show()) : end());
  const prev = () => { if (i) { i--; show(); } };
  function end() {
    hole.remove(); card.remove(); hole = card = null;
    document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize);
    try { localStorage.setItem(KEY, '1'); } catch (e) { /* bỏ qua */ }
    if (phone() && $('#sheetBtn').getAttribute('aria-expanded') === 'true') $('#sheetBtn').click();
    const h = $('#helpBtn'); if (h) h.focus();
  }
  const onKey = (e) => { if (e.key === 'Escape') end(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev(); };
  const onResize = () => { if (card) show(); };

  function start() {
    if (card) return;
    steps = STEPS.filter((s) => { const e = $(s.el); return e && e.getClientRects().length; });
    if (!steps.length) return;
    i = 0; build(); show();
    document.addEventListener('keydown', onKey); addEventListener('resize', onResize);
  }

  window.Tour = { start, seen: () => { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } } };
})();
