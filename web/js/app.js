(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const fmt = (n) => n.toLocaleString('vi-VN');
  const FALLBACK = ['#e1251b', '#0a6fd6', '#1f9e5a', '#f28c00', '#7b3fbf', '#00a6a6', '#c2185b', '#8d6e63'];
  const RADII = [1, 2, 3, 5, 10, 20];

  const DIMS = [
    { key: 'operator', label: 'Nhà mạng', order: ['Viettel', 'VinaPhone', 'MobiFone', 'Vietnamobile', 'Gtel'],
      colors: { Viettel: '#e1251b', VinaPhone: '#0a6fd6', MobiFone: '#1f9e5a', Vietnamobile: '#f28c00', Gtel: '#7b3fbf' } },
    { key: 'province', label: 'Tỉnh cũ', order: ['Lâm Đồng', 'Bình Thuận', 'Đắk Nông', 'Không xác định'],
      colors: { 'Lâm Đồng': '#2a7f62', 'Bình Thuận': '#d9822b', 'Đắk Nông': '#7a5195', 'Không xác định': '#999' } },
    { key: 'type', label: 'Loại trạm', order: ['Macro', 'RRU / CRAN / Remote', 'Small cell / Femto', 'In-building', 'Khác (tổng hợp…)', 'Chưa phân loại'],
      colors: { Macro: '#1d4e89', 'RRU / CRAN / Remote': '#00a6a6', 'Small cell / Femto': '#ef6f6c', 'In-building': '#8e44ad', 'Khác (tổng hợp…)': '#b48a3c', 'Chưa phân loại': '#b8bfc5' } },
    { key: 'tech_top', label: 'Công nghệ', order: ['5G', '4G', '3G', '2G', 'Không có cờ'],
      colors: { '5G': '#c2185b', '4G': '#1565c0', '3G': '#2e7d32', '2G': '#f9a825', 'Không có cờ': '#9e9e9e' } },
    { key: 'height_group', label: 'Độ cao cột', order: ['< 12 m', '12–30 m', '30–45 m', '≥ 45 m', 'Không có (0)'],
      colors: { '< 12 m': '#fdd835', '12–30 m': '#7cb342', '30–45 m': '#1e88e5', '≥ 45 m': '#d81b60', 'Không có (0)': '#9e9e9e' } },
    { key: 'vr', label: 'VR 360', order: ['Có', 'Chưa có'], colors: { Có: '#0a6e78', 'Chưa có': '#b8bfc5' },
      get: (r) => (r.vr360 ? 'Có' : 'Chưa có') },
    { key: 'colocated', label: 'Dùng chung vị trí', order: ['Có', 'Không'], colors: { Có: '#d1495b', Không: '#5c7c8a' },
      get: (r) => (r.colocated ? 'Có' : 'Không') },
  ];
  DIMS.forEach((d) => { d.get = d.get || ((r) => r[d.key] || 'Không rõ'); });
  const NOTES = {"province": "Suy ra từ vị trí theo mã trạm Viettel (LDG, BTN, DCN). Trạm sát ranh giới có thể bị gán nhầm.", "type": "Dữ liệu gốc chỉ phân loại cho phần lớn trạm Bình Thuận cũ. Các trạm khác nằm ở “Chưa phân loại”.", "tech_top": "Cờ công nghệ chỉ đầy đủ cho Lâm Đồng cũ. Ở Bình Thuận cũ và Đắk Nông cũ, dữ liệu thiếu hoặc ghi mặc định 3G.", "colocated": "Có trạm của nhà mạng khác trong bán kính 50 m."};
  const opDim = DIMS[0];
  const LOGO = { Viettel: 'viettel', VinaPhone: 'vinaphone', MobiFone: 'mobifone', Vietnamobile: 'vietnamobile', Gtel: 'gtel' };
  const logo = (op, cls = '') => (LOGO[op] ? `<img class="oplogo ${cls}${op === 'Vietnamobile' ? ' tall' : op === 'Gtel' ? ' semi' : ''}" src="img/logos/${LOGO[op]}.png" alt="${esc(op)}" title="${esc(op)}" loading="lazy">` : '');
  const typeDim = DIMS.find((d) => d.key === 'type');

  let rows = [];
  let aiIds = null;
  let aiOn = false;
  let fieldLabels = {};
  let shown = [];
  let here = null;
  let inside = [];
  let insideSet = null;
  let radiusKm = 5;
  let picking = false;
  let colorKey = 'operator';
  const active = {};

  const map = L.map('map', { preferCanvas: true, zoomControl: false }).setView([11.6, 108.0], 8);
  window.siteMap = map;
  L.control.zoom({ position: 'topright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
  const BASES = [
    { key: 'sat', label: 'Vệ tinh', layer: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri World Imagery' }) },
    { key: 'osm', label: 'Đường phố', layer: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }) },
    { key: 'light', label: 'Nền sáng', layer: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 19, attribution: '© OpenStreetMap © CARTO' }) },
  ];
  let curBase = BASES[0];
  curBase.layer.addTo(map);
  const sites = new SiteRenderer().addTo(map);
  const nearLayer = L.layerGroup().addTo(map);
  const colorDim = () => DIMS.find((d) => d.key === colorKey) || DIMS[0];
  const restyle = () => sites.setState((r) => (insideSet ? (insideSet.has(r) ? 'i' : 'o') : 'n'));
  const tip = L.tooltip({ direction: 'top', className: 'site-tip', opacity: 1 });

  const POPUP_OPT = () => (window.matchMedia('(max-width:760px)').matches
    ? { maxWidth: 300, autoPanPaddingTopLeft: [16, 110], autoPanPaddingBottomRight: [16, 16] }
    : { maxWidth: 300, autoPanPaddingTopLeft: [420, 80], autoPanPaddingBottomRight: [20, 20] });
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
  function popup(r) {
    const tech = r.flags == null ? '' : ['2G', '3G', '4G', '5G'].filter((_, i) => r.flags[i] === '1').join(', ') || 'Không có';
    const dd = (k, v) => (v === '' || v == null ? '' : `<dt>${k}</dt><dd>${esc(v)}</dd>`);
    const type = r.type == null ? '' : r.type + (r.note && r.note !== r.type ? ` (${r.note})` : '');
    const extra = Object.entries(r.extra || {}).map(([k, v]) => dd(esc(fieldLabels[k] || k), v)).join('');
    const vr = safeUrl(r.vr360) ? `<button class="vrbtn" data-vr="${r.id}"><svg viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="10" rx="8.2" ry="3.6" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="10" cy="10" r="3" fill="currentColor"/></svg>Xem VR 360</button>` : '';
    return `<div class="pop"><div class="pop-h"><i class="dot" style="background:${opDim.colors[r.operator] || '#999'}"></i><div><b>${esc(r.name)}</b><span class="sub">${logo(r.operator, 'sm') || esc(r.operator)}${r.province ? `<em>${esc(r.province)} cũ</em>` : ''}</span></div></div>${vr}<dl>` +
      dd('Xã, phường', r.area) + dd('Công nghệ', tech) + dd('Loại trạm', type) + dd('Kiểu lắp đặt', r.mount) +
      (r.height == null ? '' : dd('Độ cao cột', r.height ? `${r.height} m (${r.height_group})` : 'Không có')) + dd('Dùng chung (khai báo)', r.sharing) +
      dd('Dùng chung vị trí', r.colocated ? 'Có, trong 50 m' : 'Không') + extra +
      dd('Tọa độ', `${r.lat.toFixed(6)}, ${r.lon.toFixed(6)}${r.fixed ? ' (đã sửa đảo)' : ''}`) + dd('ID', r.id) +
      `</dl><a href="https://www.google.com/maps?q=${r.lat},${r.lon}" target="_blank" rel="noopener">Mở trong Google Maps</a>${aiOn ? `<button class="aisum" data-kind="site" data-id="${r.id}">✦ Tóm tắt bằng AI</button><div class="aisum-out"></div>` : ''}</div>`;
  }

  const toEl = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  const anchorY = () => -(sites.metrics().ay + 2);
  function openSite(r) {
    const pop = L.popup({ ...POPUP_OPT(), offset: [0, anchorY()] }).setLatLng([r.lat, r.lon]).setContent(toEl(popup(r)));
    pop._r = r;
    tip.remove();
    pop.openOn(map);
  }
  map.on('popupopen', (e) => sites.setSelected(e.popup._r || null));
  map.on('popupclose', () => sites.setSelected(null));
  map.on('click', (e) => {
    if (picking) return;
    const h = sites.pick(e.latlng);
    if (!h) return;
    if (h.cluster) {
      const bb = L.latLngBounds(h.cluster.map((r) => [r.lat, r.lon]));
      const dense = bb.getNorthEast().distanceTo(bb.getSouthWest()) < 30;
      if (dense) map.setView(bb.getCenter(), Math.min(map.getMaxZoom(), 17)); else map.fitBounds(bb, { padding: [60, 60], maxZoom: 16 });
      return;
    }
    openSite(h.r);
  });
  let hoverReq = 0;
  map.on('mousemove', (e) => {
    if (hoverReq) return;
    hoverReq = requestAnimationFrame(() => {
      hoverReq = 0;
      const h = picking ? null : sites.pick(e.latlng);
      map.getContainer().classList.toggle('over-site', !!h);
      if (h && h.cluster) { tip.setLatLng(e.latlng).setContent(`${fmt(h.cluster.length)} trạm · bấm để phóng to`).options.offset = [0, -(h.hr + 4)]; tip.addTo(map); }
      else if (h && !map._popup) tip.setLatLng([h.r.lat, h.r.lon]).setContent(esc(h.r.name)).options.offset = [0, anchorY()], tip.addTo(map);
      else tip.remove();
    });
  });
  map.on('mouseout', () => tip.remove());

  const vrBox = $('vr');
  function openVr(r) {
    const u = safeUrl(r.vr360); if (!u) return;
    $('vrTitle').textContent = `VR 360 · ${r.name}`;
    $('vrOpen').href = u;
    $('vrFrame').src = u;
    vrBox.hidden = false; $('vrClose').focus();
  }
  function closeVr() { vrBox.hidden = true; $('vrFrame').src = 'about:blank'; }
  $('vrClose').addEventListener('click', closeVr);
  vrBox.addEventListener('click', (e) => { if (e.target === vrBox) closeVr(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !vrBox.hidden) closeVr(); });
  map.on('popupopen', (e) => {
    const b = e.popup.getElement().querySelector('[data-vr]'); if (!b) return;
    b.addEventListener('click', () => openVr(rows.find((x) => String(x.id) === b.dataset.vr)));
  });

  function passes(r, skipKey) {
    if (aiIds && !aiIds.has(r.id)) return false;
    for (const d of DIMS) if (d.key !== skipKey && !active[d.key].has(d.get(r))) return false;
    const q = fold($('q').value.trim());
    return !q || r._n.includes(q) || r._a.includes(q);
  }

  function render() {
    const cd = colorDim();
    shown = rows.filter((r) => passes(r));
    const freq = {};
    shown.forEach((r) => { const v = cd.get(r); freq[v] = (freq[v] || 0) + 1; });
    sites.setItems([...shown].sort((a, b) => freq[cd.get(b)] - freq[cd.get(a)]).map((r) => ({ r, color: cd.colors[cd.get(r)] })));
    $('legend').innerHTML = `<h4>${esc(cd.label)}</h4>` +
      cd.values.filter((v) => active[cd.key].has(v)).map((v) => `<div><i class="dot" style="background:${cd.colors[v]}"></i>${cd.key === 'operator' ? logo(v) : esc(v)}<span>${fmt(freq[v] || 0)}</span></div>`).join('');
    $('sheetSum').textContent = `${fmt(shown.length)} trạm đang hiển thị`;
    $('srcinfo').textContent = shown.length === rows.length ? `${fmt(rows.length)} trạm` : `${fmt(shown.length)} trong ${fmt(rows.length)} trạm`;
    updateCounts();
    writeHash();
    if (here) updateNear(false);
  }

  function updateCounts() {
    DIMS.forEach((d) => {
      const c = {};
      rows.forEach((r) => { if (passes(r, d.key)) { const v = d.get(r); c[v] = (c[v] || 0) + 1; } });
      document.querySelectorAll(`.chip[data-dim="${d.key}"]`).forEach((el) => {
        el.querySelector('em').textContent = fmt(c[el.dataset.val] || 0);
        el.setAttribute('aria-pressed', active[d.key].has(el.dataset.val));
      });
      const btn = document.querySelector(`[data-all="${d.key}"]`);
      if (btn) btn.textContent = active[d.key].size === d.values.length ? 'Bỏ chọn' : 'Chọn tất cả';
    });
    const vb = $('vrOnly'); if (vb) vb.setAttribute('aria-pressed', active.vr.size === 1 && active.vr.has('Có'));
    const nOff = DIMS.filter((d) => !['operator', 'vr'].includes(d.key) && active[d.key].size !== d.values.length).length;
    const mb = $('moreBadge'); if (mb) { mb.hidden = !nOff; mb.textContent = nOff; }
  }

  function buildUI() {
    for (let i = DIMS.length - 1; i >= 0; i--) if (DIMS[i].key !== 'colocated' && DIMS[i].key !== 'vr' && rows.every((r) => r[DIMS[i].key] === undefined)) DIMS.splice(i, 1);
    if (!DIMS.some((d) => d.key === colorKey)) colorKey = 'operator';
    DIMS.forEach((d) => {
      const present = new Set(rows.map(d.get));
      d.values = [...d.order.filter((v) => present.has(v)), ...[...present].filter((v) => !d.order.includes(v))];
      d.values.forEach((v, i) => { if (!d.colors[v]) d.colors[v] = FALLBACK[i % FALLBACK.length]; });
      active[d.key] = new Set(d.values);
    });
    $('colorChips').innerHTML = DIMS.map((d) => `<button role="radio" aria-checked="${d.key === colorKey}" data-key="${d.key}">${esc(d.label)}</button>`).join('');
    const grpHtml = (d) =>
      `<div class="grp"><div class="grp-h"><h3>${esc(d.label)}${NOTES[d.key] ? `<button class="info" data-info="${d.key}" aria-expanded="false" aria-label="Giải thích ${esc(d.label)}">i</button>` : ''}</h3><button class="link" data-all="${d.key}">Bỏ chọn</button></div>${NOTES[d.key] ? `<p class="gnote" id="gn-${d.key}" hidden>${esc(NOTES[d.key])}</p>` : ''}<div class="chips">` +
      d.values.map((v) => `<button class="chip${d.key === 'operator' ? ' has-logo' : ''}" aria-pressed="true" data-dim="${d.key}" data-val="${esc(v)}" aria-label="${esc(v)}"><i class="dot" style="background:${d.colors[v]}"></i>${d.key === 'operator' ? logo(v) : esc(v)}<em></em></button>`).join('') +
      '</div></div>';
    const MAIN = ['operator', 'vr'];
    const nVr = rows.filter((r) => r.vr360).length;
    $('vrOnly').hidden = !nVr; $('vrOnlyN').textContent = fmt(nVr);
    $('groups').innerHTML = DIMS.filter((d) => d.key === 'operator').map(grpHtml).join('') +
      `<details class="morefilters" id="more"><summary>Lọc thêm<em id="moreBadge" hidden></em></summary>${DIMS.filter((d) => !MAIN.includes(d.key)).map(grpHtml).join('')}</details>`;
    $('baseSeg').innerHTML = BASES.map((b) => `<button role="radio" aria-checked="${b === curBase}" data-key="${b.key}">${esc(b.label)}</button>`).join('');
    $('radiusSeg').innerHTML = RADII.map((k) => `<button role="radio" aria-checked="${k === radiusKm}" data-km="${k}">${k} km</button>`).join('');
  }

  const setChecked = (container, el) => container.querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', b === el));


  let suggList = [];
  const closeSugg = () => { $('sugg').hidden = true; };
  function suggest() {
    const raw = $('q').value.trim(), q = fold(raw), box = $('sugg');
    if (q.length < 2) { closeSugg(); return; }
    const areas = new Map();
    const st = [];
    for (const r of rows) {
      if (r._a.includes(q) && r.area) {
        const k = r._a.replace(/^(xa|phuong|thi tran|dac khu)\s+(?=.{3,})/, '');
        const x = areas.get(k) || { name: r.area, n: 0, k, q: r.area.replace(/^(xã|phường|thị trấn|đặc khu)\s+(?=.{3,})/i, '') };
        if (/^(xã|phường|thị trấn|đặc khu)\s/i.test(r.area)) x.name = r.area;
        x.n++; areas.set(k, x);
      }
      if (r._n.includes(q) && st.length < 40) st.push(r);
    }
    const A = [...areas.values()].sort((x, y) => (y.k.startsWith(q) - x.k.startsWith(q)) || y.n - x.n).slice(0, 4);
    const S = st.sort((x, y) => (y._n.startsWith(q) - x._n.startsWith(q)) || x.name.localeCompare(y.name)).slice(0, 6);
    suggList = [...A.map((x) => ({ t: 'a', x })), ...S.map((x) => ({ t: 's', x }))];
    box.innerHTML = suggList.length
      ? suggList.map((s, i) => s.t === 'a'
        ? `<button data-i="${i}" role="option"><i class="sg-i">⌖</i><span>${esc(s.x.name)}</span><em>${fmt(s.x.n)} trạm</em></button>`
        : `<button data-i="${i}" role="option"><i class="dot" style="background:${opDim.colors[s.x.operator] || '#999'}"></i><span>${esc(s.x.name)}</span><em>${esc(s.x.operator)}</em></button>`).join('')
      : `<p class="sg-none">Không tìm thấy “${esc(raw)}”. Thử gõ không dấu hoặc ít chữ hơn.</p>`;
    box.hidden = false;
  }
  function pickSuggestion(i) {
    const s = suggList[i]; if (!s) return;
    closeSugg();
    if (window.matchMedia('(max-width:760px)').matches) setSheet(false);
    if (s.t === 'a') { $('q').value = s.x.q; render(); fit(); }
    else {
      $('q').value = ''; render();
      map.setView([s.x.lat, s.x.lon], Math.max(map.getZoom(), 16), { animate: false });
      openSite(s.x);
    }
  }


  let hashReady = false, hashTimer;
  function flushHash() {
    if (!hashReady) return;
    {
      const p = new URLSearchParams(), c = map.getCenter();
      p.set('v', `${c.lat.toFixed(4)},${c.lng.toFixed(4)},${map.getZoom()}`);
      const q = $('q').value.trim(); if (q) p.set('q', q);
      if (colorKey !== 'operator') p.set('c', colorKey);
      DIMS.forEach((d) => d.values.forEach((v) => { if (!active[d.key].has(v)) p.append('off', `${d.key}~${v}`); }));
      history.replaceState(null, '', '#' + p);
    }
  }
  function writeHash() { clearTimeout(hashTimer); hashTimer = setTimeout(flushHash, 250); }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1)), out = { view: null };
    if (p.get('q')) $('q').value = p.get('q').slice(0, 80);
    p.getAll('off').forEach((s) => {
      const [k, v] = s.split('~'); const d = DIMS.find((x) => x.key === k);
      if (d && d.values.includes(v)) active[k].delete(v);
    });
    const c = p.get('c'); if (c && DIMS.some((d) => d.key === c)) { colorKey = c; setChecked($('colorChips'), $('colorChips').querySelector(`[data-key="${c}"]`)); }
    const v = (p.get('v') || '').split(',').map(Number);
    if (v.length === 3 && v.every(Number.isFinite) && v[0] > 8 && v[0] < 13.5 && v[1] > 104 && v[1] < 110 && v[2] >= 5 && v[2] <= 19) out.view = v;
    return out;
  }

  function bindUI() {
    $('colorChips').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      colorKey = b.dataset.key; setChecked($('colorChips'), b); render();
    });
    $('baseSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      map.removeLayer(curBase.layer);
      curBase = BASES.find((x) => x.key === b.dataset.key); curBase.layer.addTo(map);
      setChecked($('baseSeg'), b);
    });
    $('groups').addEventListener('click', (e) => {
      const inf = e.target.closest('[data-info]');
      if (inf) { const n = $('gn-' + inf.dataset.info); n.hidden = !n.hidden; inf.setAttribute('aria-expanded', !n.hidden); return; }
      const chip = e.target.closest('.chip');
      if (chip) {
        const s = active[chip.dataset.dim];
        s.has(chip.dataset.val) ? s.delete(chip.dataset.val) : s.add(chip.dataset.val);
        render(); return;
      }
      const all = e.target.closest('[data-all]');
      if (all) {
        const d = DIMS.find((x) => x.key === all.dataset.all);
        active[d.key] = new Set(active[d.key].size === d.values.length ? [] : d.values);
        render();
      }
    });
    $('vrOnly').addEventListener('click', () => {
      const on = $('vrOnly').getAttribute('aria-pressed') === 'true';
      active.vr = new Set(on ? ['Có', 'Chưa có'] : ['Có']);
      render(); if (!on && shown.length) fit();
    });
    $('reset').addEventListener('click', () => {
      $('q').value = ''; aiIds = null;
      DIMS.forEach((d) => { active[d.key] = new Set(d.values); });
      render(); fit();
    });
    let timer;
    $('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 200); suggest(); });
    $('q').addEventListener('focus', suggest);
    $('q').addEventListener('keydown', (e) => {
      const box = $('sugg'), items = [...box.querySelectorAll('[data-i]')];
      const cur = items.findIndex((x) => x.classList.contains('on'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return; e.preventDefault();
        const n = (cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((x, i) => x.classList.toggle('on', i === n)); items[n].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (cur >= 0) pickSuggestion(+items[cur].dataset.i); else { clearTimeout(timer); render(); closeSugg(); fit(); }
      } else if (e.key === 'Escape') closeSugg();
    });
    $('sugg').addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); pickSuggestion(+b.dataset.i); } });
    document.addEventListener('click', (e) => { if (!e.target.closest('.head')) closeSugg(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); $('q').focus(); }
    });
    $('fit').addEventListener('click', fit);
    $('csv').addEventListener('click', () => exportCsv());
    $('share').addEventListener('click', async () => {
      clearTimeout(hashTimer); flushHash();
      const b = $('share'), old = b.textContent;
      try { await navigator.clipboard.writeText(location.href); b.textContent = 'Đã sao chép ✓'; } catch (e) { prompt('Sao chép liên kết:', location.href); }
      setTimeout(() => { b.textContent = old; }, 1600);
    });
    $('sheetBtn').addEventListener('click', () => setSheet(!$('panel').classList.contains('open')));
  }

  const fit = () => { if (shown.length) map.fitBounds(L.latLngBounds(shown.map((r) => [r.lat, r.lon])), { padding: [40, 40] }); };
  const setSheet = (open, h) => {
    const pn = $('panel');
    pn.classList.toggle('open', open); $('sheetBtn').setAttribute('aria-expanded', open);
    if (open && h) pn.style.height = h + 'px'; else pn.style.height = '';
  };
  const phoneNow = () => window.matchMedia('(max-width:760px)').matches;
  function bindSheetDrag() {
    const btn = $('sheetBtn'), pn = $('panel');
    let sy = 0, sh = 0, moved = false, drag = false;
    btn.addEventListener('pointerdown', (e) => { if (!phoneNow()) return; drag = true; moved = false; sy = e.clientY; sh = pn.offsetHeight; btn.setPointerCapture(e.pointerId); });
    btn.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - sy;
      if (Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      const h = Math.max(60, Math.min(innerHeight * 0.88, sh - dy));
      pn.style.transition = 'none'; pn.style.height = h + 'px'; pn.classList.toggle('open', h > 110);
    });
    const end = () => {
      if (!drag) return; drag = false; pn.style.transition = '';
      if (!moved) return;
      const h = pn.offsetHeight;
      if (h < 110) setSheet(false); else setSheet(true, h < innerHeight * 0.6 ? Math.round(innerHeight * 0.42) : Math.round(innerHeight * 0.84));
      setTimeout(() => { moved = false; }, 0);
    };
    btn.addEventListener('pointerup', end); btn.addEventListener('pointercancel', end);
    btn.addEventListener('click', (e) => { if (moved) { e.stopImmediatePropagation(); return; } }, true);
  }

  function exportCsv(list, name, withDist) {
    list = Array.isArray(list) ? list : shown.map((r) => ({ r }));
    const head = ['ID', 'Tên trạm', 'Nhà mạng', 'Tỉnh cũ', 'Xã, phường', 'Vĩ độ', 'Kinh độ', 'Công nghệ', 'Độ cao (m)', 'Loại trạm', 'Dùng chung vị trí', ...(rows.some((r) => r.vr360) ? ['VR 360'] : []), ...(withDist ? ['Cách (km)'] : [])];
    const hasVr = rows.some((r) => r.vr360);
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(',')].concat(list.map(({ r, d }) =>
      [r.id, r.name, r.operator, r.province, r.area, r.lat, r.lon, r.tech_combo, r.height, r.type, r.colocated ? 'Có' : 'Không', ...(hasVr ? [r.vr360 || ''] : []), ...(withDist ? [d.toFixed(3)] : [])].map(q).join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = name || 'tram_song_loc.csv';
    a.click();
  }

  const toRad = (x) => (x * Math.PI) / 180;
  const dist = (aLat, aLon, bLat, bLon) => {
    const dLat = toRad(bLat - aLat), dLon = toRad(bLon - aLon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  };
  const nearMsg = (text, bad) => { const m = $('nearMsg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
  const countBy = (list, fn) => { const c = {}; list.forEach((r) => { const v = fn(r); c[v] = (c[v] || 0) + 1; }); return c; };

  const renderEmpty = () => { $('nearRes').innerHTML = ''; };

  function updateNear(fly) {
    nearLayer.clearLayers();
    $('nearClear').hidden = !here;
    if (!here) { insideSet = null; inside = []; restyle(); renderEmpty(); return; }
    const pool = shown;
    const all = pool.map((r) => ({ r, d: dist(here.lat, here.lon, r.lat, r.lon) })).sort((a, b) => a.d - b.d);
    inside = all.filter((x) => x.d <= radiusKm);
    insideSet = new Set(inside.map((x) => x.r));
    restyle();

    const c = [here.lat, here.lon];
    L.circle(c, { radius: radiusKm * 1000, color: '#fff', weight: 5, opacity: 0.9, fill: false, interactive: false }).addTo(nearLayer);
    L.circle(c, { radius: radiusKm * 1000, color: '#0a6e78', weight: 2.5, dashArray: '7 6', fillColor: '#0a6e78', fillOpacity: 0.07, interactive: false }).addTo(nearLayer);
    if (here.acc && here.acc < 20000) L.circle(c, { radius: here.acc, color: '#0a6e78', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(nearLayer);
    L.circleMarker(c, { radius: 9, color: '#fff', weight: 3, fillColor: '#0a6e78', fillOpacity: 1 }).bindTooltip('Vị trí của bạn').addTo(nearLayer);
    if (fly) {
      const phone = window.matchMedia('(max-width:760px)').matches;
      const pad = phone && $('panel').classList.contains('open')
        ? { paddingTopLeft: [16, 112], paddingBottomRight: [16, $('panel').offsetHeight + 16] }
        : { padding: [40, 40] };
      map.fitBounds(L.latLng(c).toBounds(radiusKm * 2000), pad);
    }

    const byOp = countBy(inside.map((x) => x.r), (r) => r.operator);
    const byType = typeDim.values ? countBy(inside.map((x) => x.r), (r) => r.type) : {};
    const total = inside.length;
    let html = '';
    if (total) {
      const ops = opDim.values.filter((v) => byOp[v]);
      html = `<div class="hero"><svg class="rings pop-in" viewBox="0 0 92 92" aria-hidden="true">` +
        `<circle class="r" cx="46" cy="46" r="43" stroke-width="1.5" stroke-dasharray="4 4"/><circle class="r" cx="46" cy="46" r="29" stroke-width="1.5" opacity=".6"/><circle class="r" cx="46" cy="46" r="15" stroke-width="1.5" opacity=".35"/><circle cx="46" cy="46" r="4.5" fill="#0a6e78"/></svg>` +
        `<div><div class="num">${fmt(total)}</div><div class="cap">trạm trong bán kính ${radiusKm} km</div></div></div>` +
        `<div class="stack" role="img" aria-label="Tỷ lệ trạm theo nhà mạng">${ops.map((v) => `<i style="width:${(byOp[v] / total) * 100}%;background:${opDim.colors[v]}" title="${esc(v)}"></i>`).join('')}</div>` +
        `<ul class="ops">${ops.map((v) => `<li><i class="dot" style="background:${opDim.colors[v]}"></i><span class="opn">${logo(v, 'md')}</span><span class="n">${fmt(byOp[v])}</span><span class="p">${Math.round((byOp[v] / total) * 100)}%</span></li>`).join('')}</ul>` +
        `<button class="aisum" data-csv>⬇ Tải danh sách ${fmt(total)} trạm (CSV)</button>` +
        (aiOn ? '<button class="aisum" data-kind="area">✦ Tóm tắt khu vực bằng AI</button><div class="aisum-out"></div>' : '') +
        (typeDim.values ? `<h3 class="sub3">Loại trạm</h3><p class="types">${typeDim.values.filter((v) => byType[v]).map((v) => `${esc(v)} ${fmt(byType[v])}`).join(', ')}</p>` : '') +
        `<h3 class="sub3">Gần nhất</h3><ul class="nearest">${inside.slice(0, 8).map((x, i) => `<li><button data-i="${i}"><i class="dot" style="background:${opDim.colors[x.r.operator] || '#999'}"></i><span class="nm">${esc(x.r.name)}${x.r.vr360 ? '<b class="vrtag">VR</b>' : ''}<small>${esc(x.r.operator)}</small></span><span class="d">${x.d.toFixed(2)} km</span></button></li>`).join('')}</ul>`;
    } else {
      html = `<div class="hero"><svg class="rings" viewBox="0 0 92 92" aria-hidden="true"><circle class="r" cx="46" cy="46" r="43" stroke-width="1.5" stroke-dasharray="4 4"/><circle cx="46" cy="46" r="4.5" fill="#0a6e78"/></svg>` +
        `<div><div class="num">0</div><div class="cap">trạm trong bán kính ${radiusKm} km</div></div></div>` +
        (all.length ? `<p class="types" style="margin-top:12px">Trạm gần nhất là ${esc(all[0].r.name)} (${esc(all[0].r.operator)}), cách ${all[0].d.toFixed(1)} km. Thử chọn bán kính lớn hơn.</p>` : '');
    }
    $('nearRes').innerHTML = html;
    nearMsg(all.length && all[0].d > 30 ? 'Vị trí này nằm ngoài vùng có dữ liệu.' : '', false);
  }

  function setHere(lat, lon, acc, fly = true) {
    here = { lat, lon, acc: acc || null };
    nearMsg('');
    if (window.matchMedia('(max-width:760px)').matches) setSheet(true);
    updateNear(fly);
  }

  function bindNear() {
    $('radiusSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      radiusKm = +b.dataset.km; setChecked($('radiusSeg'), b); updateNear(true);
    });
    $('nearRes').addEventListener('click', (e) => {
      if (e.target.closest('[data-csv]')) { exportCsv(inside, `tram_quanh_ban_${radiusKm}km.csv`, true); return; }
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const x = inside[+b.dataset.i]; if (!x) return;
      map.setView([x.r.lat, x.r.lon], Math.max(map.getZoom(), 15));
      openSite(x.r);
      if (window.matchMedia('(max-width:760px)').matches) setSheet(false);
    });
    $('nearClear').addEventListener('click', () => { here = null; nearMsg(''); updateNear(false); });

    $('fab').addEventListener('click', () => $('locate').click());
    $('locate').addEventListener('click', () => {
      if (!navigator.geolocation) { nearMsg('Trình duyệt không hỗ trợ định vị.', true); return; }
      nearMsg('Đang xác định vị trí…');
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setHere(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
          if (p.coords.accuracy > 1000) nearMsg(`Sai số định vị khoảng ${Math.round(p.coords.accuracy)} m. Dùng “Chọn trên bản đồ” nếu cần chính xác.`);
        },
        (err) => {
          const m = { 1: 'Bạn đã từ chối quyền vị trí. Hãy cho phép “Vị trí” trong trình duyệt rồi thử lại.', 2: 'Không xác định được vị trí. Hãy chọn một điểm trên bản đồ.', 3: 'Hết thời gian chờ. Hãy thử lại.' };
          nearMsg(m[err.code] || 'Không định vị được.', true);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });

    const setPicking = (on) => {
      picking = on;
      $('pick').classList.toggle('on', on);
      $('pickTxt').textContent = on ? 'Bấm vào bản đồ…' : 'Chọn trên bản đồ';
      map.getContainer().classList.toggle('picking', on);
      if (on && window.matchMedia('(max-width:760px)').matches) setSheet(false);
    };
    $('pick').addEventListener('click', () => setPicking(!picking));
    map.on('click', (e) => { if (picking) { setPicking(false); setHere(e.latlng.lat, e.latlng.lng, null); } });
  }

  async function postJson(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Có lỗi xảy ra');
    return j;
  }
  const hereBody = () => (here ? { lat: here.lat, lon: here.lon } : {});

  function setAiIds(ids, label) {
    aiIds = ids ? new Set(ids) : null;
    $('aiTag').hidden = !aiIds;
    if (aiIds) $('aiTagTxt').textContent = `Lọc bởi AI: ${fmt(ids.length)} trạm`;
    render(); if (aiIds && shown.length) fit();
  }

  function bindAI() {
    const out = $('aiOut'), panel = $('ai');
    const sugg = ['Có bao nhiêu trạm Viettel 4G?', 'Trạm VinaPhone cao trên 30 m', 'Các trạm có VR 360', 'Trạm gần tôi nhất'];
    $('aiSug').innerHTML = sugg.map((s) => `<button type="button">${esc(s)}</button>`).join('');
    $('aiBtn').hidden = false;
    $('aiBtn').addEventListener('click', () => { panel.hidden = !panel.hidden; if (!panel.hidden) $('aiQ').focus(); });
    $('aiClose').addEventListener('click', () => { panel.hidden = true; });
    $('aiSug').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { $('aiQ').value = b.textContent; $('aiForm').requestSubmit(); } });
    $('aiTagX').addEventListener('click', () => setAiIds(null));
    $('aiForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = $('aiQ').value.trim(); if (!q) return;
      out.className = 'ai-out'; out.innerHTML = '<span class="wait">Đang hỏi Gemini…</span>'; $('aiGo').disabled = true;
      try {
        const r = await postJson('api/ai/ask', { question: q, here: hereBody() });
        out.textContent = r.answer;
        if (r.ids) {
          setAiIds(r.ids);
          const m = document.createElement('span'); m.className = 'meta'; m.textContent = r.ids.length ? `Đã lọc ${fmt(r.ids.length)} trạm trên bản đồ.` : 'Không có trạm nào khớp.'; out.append(m);
        }
      } catch (err) { out.className = 'ai-out bad'; out.textContent = err.message; }
      $('aiGo').disabled = false;
    });
    const runSummary = async (b) => {
      if (b.disabled) return;
      const box = b.nextElementSibling; b.disabled = true; box.className = 'aisum-out'; box.textContent = 'Đang tóm tắt…';
      try {
        const body = b.dataset.kind === 'site' ? { kind: 'site', id: b.dataset.id } : { kind: 'area', ...hereBody(), radius_km: radiusKm };
        box.textContent = (await postJson('api/ai/summary', body)).text;
      } catch (err) { box.className = 'aisum-out bad'; box.textContent = err.message; }
      b.disabled = false;
      if (map._popup) map._popup.update();
    };
    $('nearRes').addEventListener('click', (e) => { const b = e.target.closest('.aisum'); if (b) runSummary(b); });
    map.on('popupopen', (e) => e.popup.getElement().querySelectorAll('.aisum').forEach((b) => b.addEventListener('click', () => runSummary(b))));
  }

  renderEmpty();
  const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  Promise.all([
    getJson('api/sites').catch(() => getJson('data/sites.json')),
    getJson('api/config').catch(() => ({ fields: [] })),
  ])
    .then(([data, cfg]) => {
      rows = data;
      rows.forEach((r) => { r._n = fold(r.name); r._a = fold(r.area); });
      cfg.fields.forEach((f) => { fieldLabels[f.key] = f.label; });
      aiOn = !!cfg.ai;
      buildUI(); bindUI(); bindNear(); bindSheetDrag();
      const st = readHash();
      render();
      if (st.view) map.setView([st.view[0], st.view[1]], st.view[2], { animate: false }); else fit();
      hashReady = true; map.on('moveend', writeHash); writeHash();
      if (aiOn) bindAI();
      $('helpBtn').addEventListener('click', Tour.start);
      if (!Tour.seen()) setTimeout(Tour.start, 600);
    })
    .catch((e) => {
      $('srcinfo').textContent = 'Không tải được dữ liệu';
      $('sheetSum').textContent = 'Không tải được dữ liệu';
      $('sheetBtn').addEventListener('click', () => setSheet(!$('panel').classList.contains('open')));
      setSheet(true);
      nearMsg(`Không tải được dữ liệu (${e.message}). Hãy chạy máy chủ bằng make serve; đừng mở trực tiếp tệp HTML.`, true);
    });
})();
