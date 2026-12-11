// Bản đồ trạm sóng Lâm Đồng. Đọc data/sites.json (do pipeline/build_data.py tạo),
// lọc và tô màu theo danh mục, đếm trạm quanh một vị trí. Vị trí chỉ xử lý trong trình duyệt.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => n.toLocaleString('vi-VN');
  const FALLBACK = ['#e1251b', '#0a6fd6', '#1f9e5a', '#f28c00', '#7b3fbf', '#00a6a6', '#c2185b', '#8d6e63'];
  const RADII = [1, 2, 3, 5, 10, 20];
  const QUICK = [
    { n: 'Đà Lạt', lat: 11.944, lon: 108.442 },
    { n: 'Phan Thiết', lat: 10.9289, lon: 108.1021 },
    { n: 'Gia Nghĩa', lat: 11.9969, lon: 107.6877 },
  ];

  // Mỗi danh mục: key, nhãn, thứ tự, màu, hàm lấy giá trị.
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
    { key: 'colocated', label: 'Dùng chung vị trí', order: ['Có', 'Không'], colors: { Có: '#d1495b', Không: '#5c7c8a' },
      get: (r) => (r.colocated ? 'Có' : 'Không') },
  ];
  DIMS.forEach((d) => { d.get = d.get || ((r) => r[d.key] || 'Không rõ'); });
  const opDim = DIMS[0];
  // Logo từng nhà mạng (web/img/logos). alt là tên nhà mạng khi logo đứng một mình.
  const LOGO = { Viettel: 'viettel', VinaPhone: 'vinaphone', MobiFone: 'mobifone', Vietnamobile: 'vietnamobile', Gtel: 'gtel' };
  const logo = (op, cls = '') => (LOGO[op] ? `<img class="oplogo ${cls}${op === 'Vietnamobile' ? ' tall' : op === 'Gtel' ? ' semi' : ''}" src="img/logos/${LOGO[op]}.png" alt="${esc(op)}" title="${esc(op)}" loading="lazy">` : '');
  const typeDim = DIMS[2];

  let rows = [];
  let shown = [];
  let marks = [];            // [{ r, m }] các điểm đang vẽ
  let here = null;           // { lat, lon, acc }
  let inside = [];           // [{ r, d }] trạm trong bán kính, gần trước
  let insideSet = null;      // Set các trạm trong bán kính (hoặc null khi chưa chọn vị trí)
  let radiusKm = 5;
  let picking = false;
  let colorKey = 'operator';
  const active = {};

  // ---------- bản đồ ----------
  const map = L.map('map', { preferCanvas: true, zoomControl: false }).setView([11.6, 108.0], 8);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
  const BASES = [
    { key: 'sat', label: 'Vệ tinh', layer: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri World Imagery' }) },
    { key: 'osm', label: 'Đường phố', layer: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }) },
    { key: 'light', label: 'Nền sáng', layer: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 19, attribution: '© OpenStreetMap © CARTO' }) },
  ];
  let curBase = BASES[0];
  curBase.layer.addTo(map);
  const renderer = L.canvas({ padding: 0.3 });
  const layer = L.layerGroup().addTo(map);
  const nearLayer = L.layerGroup().addTo(map);

  const dotSize = () => { const z = map.getZoom(); return z <= 8 ? 3.5 : z <= 10 ? 4.5 : z <= 12 ? 6 : 8; };
  const styleFor = (r, cd) => {
    const inn = !insideSet || insideSet.has(r);
    return { radius: dotSize() + (insideSet && inn ? 1.5 : 0), weight: insideSet && inn ? 2 : 1, color: '#fff', fillColor: cd.colors[cd.get(r)], fillOpacity: inn ? 0.95 : 0.28, opacity: inn ? 1 : 0.4 };
  };
  const colorDim = () => DIMS.find((d) => d.key === colorKey) || DIMS[0];
  const restyle = () => { const cd = colorDim(); marks.forEach(({ r, m }) => m.setStyle(styleFor(r, cd))); };
  map.on('zoomend', restyle);

  // ---------- popup ----------
  function popup(r) {
    const tech = ['2G', '3G', '4G', '5G'].filter((_, i) => r.flags[i] === '1').join(', ') || 'Không có';
    const dd = (k, v) => (v === '' || v == null ? '' : `<dt>${k}</dt><dd>${esc(v)}</dd>`);
    const type = r.type + (r.note && r.note !== r.type ? ` (${r.note})` : '');
    return `<div class="pop"><div class="pop-h"><i class="dot" style="background:${opDim.colors[r.operator] || '#999'}"></i><div><b>${esc(r.name)}</b><span class="sub">${logo(r.operator, 'sm') || esc(r.operator)}<em>${esc(r.province)} cũ</em></span></div></div><dl>` +
      dd('Xã, phường', r.area) + dd('Công nghệ', tech) + dd('Loại trạm', type) + dd('Kiểu lắp đặt', r.mount) +
      dd('Độ cao cột', r.height ? `${r.height} m (${r.height_group})` : 'Không có') + dd('Dùng chung (khai báo)', r.sharing) +
      dd('Dùng chung vị trí', r.colocated ? 'Có, trong 50 m' : 'Không') +
      dd('Tọa độ', `${r.lat.toFixed(6)}, ${r.lon.toFixed(6)}${r.fixed ? ' (đã sửa đảo)' : ''}`) + dd('ID', r.id) +
      `</dl><a href="https://www.google.com/maps?q=${r.lat},${r.lon}" target="_blank" rel="noopener">Mở trong Google Maps</a></div>`;
  }

  // ---------- lọc và vẽ ----------
  function passes(r, skipKey) {
    for (const d of DIMS) if (d.key !== skipKey && !active[d.key].has(d.get(r))) return false;
    const q = $('q').value.trim().toLowerCase();
    return !q || r.name.toLowerCase().includes(q) || r.area.toLowerCase().includes(q);
  }

  function render() {
    const cd = colorDim();
    layer.clearLayers();
    shown = rows.filter((r) => passes(r));
    const freq = {};
    shown.forEach((r) => { const v = cd.get(r); freq[v] = (freq[v] || 0) + 1; });
    // nhóm đông vẽ trước, nhóm hiếm vẽ sau cùng để nổi lên trên
    marks = [...shown].sort((a, b) => freq[cd.get(b)] - freq[cd.get(a)]).map((r) => {
      const m = L.circleMarker([r.lat, r.lon], { renderer, ...styleFor(r, cd) });
      m.bindPopup(() => popup(r), { maxWidth: 300 }).bindTooltip(r.name, { direction: 'top', offset: [0, -4] }).addTo(layer);
      return { r, m };
    });
    $('legend').innerHTML = `<h4>${esc(cd.label)}</h4>` +
      cd.values.filter((v) => active[cd.key].has(v)).map((v) => `<div><i class="dot" style="background:${cd.colors[v]}"></i>${cd.key === 'operator' ? logo(v) : esc(v)}<span>${fmt(freq[v] || 0)}</span></div>`).join('');
    $('sheetSum').textContent = `${fmt(shown.length)} trạm đang hiển thị`;
    $('srcinfo').textContent = shown.length === rows.length ? `${fmt(rows.length)} trạm có tọa độ hợp lệ` : `${fmt(shown.length)} trong ${fmt(rows.length)} trạm`;
    updateCounts();
    if (here && $('onlyFiltered').checked) updateNear(false);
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
  }

  // ---------- dựng giao diện ----------
  function buildUI() {
    DIMS.forEach((d) => {
      const present = new Set(rows.map(d.get));
      d.values = [...d.order.filter((v) => present.has(v)), ...[...present].filter((v) => !d.order.includes(v))];
      d.values.forEach((v, i) => { if (!d.colors[v]) d.colors[v] = FALLBACK[i % FALLBACK.length]; });
      active[d.key] = new Set(d.values);
    });
    $('colorChips').innerHTML = DIMS.map((d) => `<button role="radio" aria-checked="${d.key === colorKey}" data-key="${d.key}">${esc(d.label)}</button>`).join('');
    $('groups').innerHTML = DIMS.map((d) =>
      `<div class="grp"><div class="grp-h"><h3>${esc(d.label)}</h3><button class="link" data-all="${d.key}">Bỏ chọn</button></div><div class="chips">` +
      d.values.map((v) => `<button class="chip${d.key === 'operator' ? ' has-logo' : ''}" aria-pressed="true" data-dim="${d.key}" data-val="${esc(v)}" aria-label="${esc(v)}"><i class="dot" style="background:${d.colors[v]}"></i>${d.key === 'operator' ? logo(v) : esc(v)}<em></em></button>`).join('') +
      '</div></div>').join('');
    $('baseSeg').innerHTML = BASES.map((b) => `<button role="radio" aria-checked="${b === curBase}" data-key="${b.key}">${esc(b.label)}</button>`).join('');
    $('radiusSeg').innerHTML = RADII.map((k) => `<button role="radio" aria-checked="${k === radiusKm}" data-km="${k}">${k} km</button>`).join('');
    $('quick').innerHTML = QUICK.map((q, i) => `<button class="chip" data-q="${i}">${esc(q.n)}</button>`).join('');
  }

  const setChecked = (container, el) => container.querySelectorAll('[role=radio]').forEach((b) => b.setAttribute('aria-checked', b === el));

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
    $('reset').addEventListener('click', () => {
      $('q').value = '';
      DIMS.forEach((d) => { active[d.key] = new Set(d.values); });
      render(); fit();
    });
    let timer;
    $('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 200); });
    $('fit').addEventListener('click', fit);
    $('csv').addEventListener('click', exportCsv);
    $('sheetBtn').addEventListener('click', () => setSheet(!$('panel').classList.contains('open')));
  }

  const fit = () => { if (shown.length) map.fitBounds(L.latLngBounds(shown.map((r) => [r.lat, r.lon])), { padding: [40, 40] }); };
  const setSheet = (open) => { $('panel').classList.toggle('open', open); $('sheetBtn').setAttribute('aria-expanded', open); };

  function exportCsv() {
    const head = ['ID', 'Tên trạm', 'Nhà mạng', 'Tỉnh cũ', 'Xã, phường', 'Vĩ độ', 'Kinh độ', 'Công nghệ', 'Độ cao (m)', 'Loại trạm', 'Dùng chung vị trí'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(',')].concat(shown.map((r) =>
      [r.id, r.name, r.operator, r.province, r.area, r.lat, r.lon, r.tech_combo, r.height, r.type, r.colocated ? 'Có' : 'Không'].map(q).join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = 'tram_song_loc.csv';
    a.click();
  }

  // ---------- Quanh bạn ----------
  const toRad = (x) => (x * Math.PI) / 180;
  const dist = (aLat, aLon, bLat, bLon) => { // km, haversine
    const dLat = toRad(bLat - aLat), dLon = toRad(bLon - aLon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  };
  const nearMsg = (text, bad) => { const m = $('nearMsg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
  const countBy = (list, fn) => { const c = {}; list.forEach((r) => { const v = fn(r); c[v] = (c[v] || 0) + 1; }); return c; };

  function renderEmpty() {
    $('nearRes').innerHTML = '<p class="empty">Bấm “Định vị tôi”, chọn một điểm trên bản đồ hoặc nhập tọa độ để xem có bao nhiêu trạm quanh đó.</p>';
  }

  function updateNear(fly) {
    nearLayer.clearLayers();
    $('nearClear').hidden = !here;
    if (!here) { insideSet = null; inside = []; restyle(); renderEmpty(); return; }
    const pool = $('onlyFiltered').checked ? shown : rows;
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
        ? { paddingTopLeft: [16, 112], paddingBottomRight: [16, Math.round(window.innerHeight * 0.52) + 16] }
        : { padding: [40, 40] };
      map.fitBounds(L.latLng(c).toBounds(radiusKm * 2000), pad);
    }

    const poles = new Set(inside.map((x) => `${Math.round(x.r.lat * 2000)}|${Math.round(x.r.lon * 2000)}`)).size;
    const byOp = countBy(inside.map((x) => x.r), (r) => r.operator);
    const byType = countBy(inside.map((x) => x.r), (r) => r.type);
    const total = inside.length;
    let html = '';
    if (total) {
      const ops = opDim.values.filter((v) => byOp[v]);
      html = `<div class="hero"><svg class="rings pop-in" viewBox="0 0 92 92" aria-hidden="true">` +
        `<circle class="r" cx="46" cy="46" r="43" stroke-width="1.5" stroke-dasharray="4 4"/><circle class="r" cx="46" cy="46" r="29" stroke-width="1.5" opacity=".6"/><circle class="r" cx="46" cy="46" r="15" stroke-width="1.5" opacity=".35"/><circle cx="46" cy="46" r="4.5" fill="#0a6e78"/></svg>` +
        `<div><div class="num">${fmt(total)}</div><div class="cap">trạm trong bán kính ${radiusKm} km</div><div class="cap2">khoảng ${fmt(poles)} vị trí cột, trạm cách nhau dưới 50 m tính chung</div></div></div>` +
        `<div class="stack" role="img" aria-label="Tỷ lệ trạm theo nhà mạng">${ops.map((v) => `<i style="width:${(byOp[v] / total) * 100}%;background:${opDim.colors[v]}" title="${esc(v)}"></i>`).join('')}</div>` +
        `<ul class="ops">${ops.map((v) => `<li><i class="dot" style="background:${opDim.colors[v]}"></i><span class="opn">${logo(v, 'md')}</span><span class="n">${fmt(byOp[v])}</span><span class="p">${Math.round((byOp[v] / total) * 100)}%</span></li>`).join('')}</ul>` +
        `<h3 class="sub3">Loại trạm</h3><p class="types">${typeDim.values.filter((v) => byType[v]).map((v) => `${esc(v)} ${fmt(byType[v])}`).join(', ')}</p>` +
        `<h3 class="sub3">Gần nhất</h3><ul class="nearest">${inside.slice(0, 8).map((x, i) => `<li><button data-i="${i}"><i class="dot" style="background:${opDim.colors[x.r.operator] || '#999'}"></i><span class="nm">${esc(x.r.name)}<small>${esc(x.r.operator)}</small></span><span class="d">${x.d.toFixed(2)} km</span></button></li>`).join('')}</ul>`;
    } else {
      html = `<div class="hero"><svg class="rings" viewBox="0 0 92 92" aria-hidden="true"><circle class="r" cx="46" cy="46" r="43" stroke-width="1.5" stroke-dasharray="4 4"/><circle cx="46" cy="46" r="4.5" fill="#0a6e78"/></svg>` +
        `<div><div class="num">0</div><div class="cap">trạm trong bán kính ${radiusKm} km</div></div></div>` +
        (all.length ? `<p class="types" style="margin-top:12px">Trạm gần nhất là ${esc(all[0].r.name)} (${esc(all[0].r.operator)}), cách ${all[0].d.toFixed(1)} km. Thử chọn bán kính lớn hơn.</p>` : '');
    }
    $('nearRes').innerHTML = html;
    nearMsg(all.length && all[0].d > 30 ? 'Vị trí này nằm xa vùng có dữ liệu. Dữ liệu chỉ gồm trạm của tỉnh Lâm Đồng sau sáp nhập.' : '', false);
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
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const x = inside[+b.dataset.i]; if (!x) return;
      map.setView([x.r.lat, x.r.lon], Math.max(map.getZoom(), 15));
      L.popup({ maxWidth: 300 }).setLatLng([x.r.lat, x.r.lon]).setContent(popup(x.r)).openOn(map);
      if (window.matchMedia('(max-width:760px)').matches) setSheet(false);
    });
    $('nearClear').addEventListener('click', () => { here = null; nearMsg(''); updateNear(false); });
    $('onlyFiltered').addEventListener('change', () => updateNear(false));

    $('fab').addEventListener('click', () => $('locate').click());
    $('locate').addEventListener('click', () => {
      if (!navigator.geolocation) { nearMsg('Trình duyệt này không hỗ trợ định vị. Hãy chọn một điểm trên bản đồ.', true); return; }
      nearMsg('Đang xác định vị trí. Hãy cho phép trình duyệt truy cập vị trí của bạn.');
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setHere(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
          if (p.coords.accuracy > 1000) nearMsg(`Độ chính xác thấp (sai số khoảng ${Math.round(p.coords.accuracy)} m). Máy tính thường định vị theo Wi-Fi hoặc IP nên có thể lệch nhiều. Dùng “Chọn trên bản đồ” nếu cần chính xác.`);
        },
        (err) => {
          const m = { 1: 'Bạn đã từ chối quyền vị trí. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép “Vị trí” rồi thử lại.', 2: 'Không xác định được vị trí. Hãy bật dịch vụ định vị của thiết bị, hoặc chọn một điểm trên bản đồ.', 3: 'Hết thời gian chờ định vị. Hãy thử lại.' };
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

    const goCoord = () => {
      const m = $('coord').value.match(/-?\d+(?:[.,]\d+)?/g);
      const [lat, lon] = (m || []).map((s) => parseFloat(s.replace(',', '.')));
      if (m && m.length === 2 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) setHere(lat, lon, null);
      else nearMsg('Nhập đúng dạng “vĩ độ, kinh độ”, ví dụ 11.94, 108.44 (dùng dấu chấm cho số thập phân).', true);
    };
    $('coordGo').addEventListener('click', goCoord);
    $('coord').addEventListener('keydown', (e) => { if (e.key === 'Enter') goCoord(); });
    $('quick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) { const q = QUICK[+b.dataset.q]; setHere(q.lat, q.lon, null); } });
  }

  // ---------- khởi động ----------
  renderEmpty();
  fetch('data/sites.json')
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => { rows = data; buildUI(); bindUI(); bindNear(); render(); fit(); })
    .catch((e) => {
      $('srcinfo').textContent = 'Không tải được dữ liệu';
      $('sheetSum').textContent = 'Không tải được dữ liệu';
      $('sheetBtn').addEventListener('click', () => setSheet(!$('panel').classList.contains('open')));
      setSheet(true);
      nearMsg(`Không tải được data/sites.json (${e.message}). Hãy chạy qua máy chủ web (make serve) sau khi tạo dữ liệu bằng make data; đừng mở trực tiếp tệp HTML.`, true);
    });
})();
