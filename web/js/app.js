// Bản đồ trạm BTS: đọc data/sites.json (do pipeline/build_data.py tạo), lọc và tô màu theo danh mục.
(() => {
  const FALLBACK = ['#e1251b', '#0a6fd6', '#1f9e5a', '#f28c00', '#7b3fbf', '#00a6a6', '#c2185b', '#8d6e63'];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => n.toLocaleString('vi-VN');

  // Mỗi danh mục: key, nhãn, thứ tự hiển thị, màu, hàm lấy giá trị từ một trạm.
  const DIMS = [
    { key: 'operator', label: 'Nhà mạng', order: ['Viettel', 'VinaPhone', 'MobiFone', 'Vietnamobile', 'Gtel'],
      colors: { Viettel: '#e1251b', VinaPhone: '#0a6fd6', MobiFone: '#1f9e5a', Vietnamobile: '#f28c00', Gtel: '#7b3fbf' } },
    { key: 'province', label: 'Tỉnh cũ', order: ['Lâm Đồng', 'Bình Thuận', 'Đắk Nông', 'Không xác định'],
      colors: { 'Lâm Đồng': '#2a7f62', 'Bình Thuận': '#d9822b', 'Đắk Nông': '#7a5195', 'Không xác định': '#999' } },
    { key: 'type', label: 'Loại trạm', order: ['Macro', 'RRU / CRAN / Remote', 'Small cell / Femto', 'In-building', 'Khác (tổng hợp…)', 'Chưa phân loại'],
      colors: { Macro: '#1d4e89', 'RRU / CRAN / Remote': '#00a6a6', 'Small cell / Femto': '#ef6f6c', 'In-building': '#8e44ad', 'Khác (tổng hợp…)': '#b48a3c', 'Chưa phân loại': '#b8bfc5' } },
    { key: 'tech_top', label: 'Công nghệ cao nhất', order: ['5G', '4G', '3G', '2G', 'Không có cờ'],
      colors: { '5G': '#c2185b', '4G': '#1565c0', '3G': '#2e7d32', '2G': '#f9a825', 'Không có cờ': '#9e9e9e' } },
    { key: 'height_group', label: 'Nhóm độ cao cột', order: ['< 12 m', '12–30 m', '30–45 m', '≥ 45 m', 'Không có (0)'],
      colors: { '< 12 m': '#fdd835', '12–30 m': '#7cb342', '30–45 m': '#1e88e5', '≥ 45 m': '#d81b60', 'Không có (0)': '#9e9e9e' } },
    { key: 'colocated', label: 'Dùng chung vị trí', order: ['Có', 'Không'], colors: { Có: '#d1495b', Không: '#5c7c8a' },
      get: (r) => (r.colocated ? 'Có' : 'Không') },
  ];
  DIMS.forEach((d) => { d.get = d.get || ((r) => r[d.key] || 'Không rõ'); });

  let rows = [];
  let shown = [];
  const active = {};

  // ----- bản đồ -----
  const map = L.map('map', { preferCanvas: true }).setView([11.6, 108.0], 8);
  const bases = {
    osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }),
    light: L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 19, attribution: '© OpenStreetMap © CARTO' }),
    sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri World Imagery' }),
  };
  let curBase = bases.sat.addTo(map); // mặc định: ảnh vệ tinh Esri (OpenStreetMap có thể bị chặn ở một số mạng)
  const renderer = L.canvas({ padding: 0.3 });
  const layer = L.layerGroup().addTo(map);
  const legend = L.control({ position: 'bottomright' });
  legend.onAdd = () => { const d = L.DomUtil.create('div', 'legend'); d.id = 'legend'; return d; };
  legend.addTo(map);

  const colorDim = () => DIMS.find((d) => d.key === $('colorBy').value) || DIMS[0];

  function popup(r) {
    const tech = ['2G', '3G', '4G', '5G'].filter((_, i) => r.flags[i] === '1').join(', ') || 'Không có';
    const line = (k, v) => (v === '' || v == null ? '' : `<tr><td>${k}</td><td>${esc(v)}</td></tr>`);
    const type = r.type + (r.note && r.note !== r.type ? ` (${r.note})` : '');
    return `<div class="pp"><b>${esc(r.name)}</b><table>` +
      line('Nhà mạng', r.operator) + line('Tỉnh cũ', r.province) + line('Xã/phường', r.area) + line('Công nghệ', tech) +
      line('Loại trạm', type) + line('Kiểu lắp đặt', r.mount) + line('Độ cao cột', r.height ? `${r.height} m (${r.height_group})` : 'Không có') +
      line('Dùng chung (khai báo)', r.sharing) + line('Dùng chung vị trí', r.colocated ? 'Có, < 50 m' : 'Không') +
      line('Tọa độ', `${r.lat.toFixed(6)}, ${r.lon.toFixed(6)}${r.fixed ? ' (đã sửa đảo)' : ''}`) + line('ID', r.id) +
      `</table><a href="https://www.google.com/maps?q=${r.lat},${r.lon}" target="_blank" rel="noopener">Mở trong Google Maps</a></div>`;
  }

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
    // vẽ nhóm đông trước, nhóm hiếm sau cùng để nổi lên trên
    [...shown].sort((a, b) => freq[cd.get(b)] - freq[cd.get(a)]).forEach((r) => {
      L.circleMarker([r.lat, r.lon], { renderer, radius: 5, weight: 1, color: '#fff', fillColor: cd.colors[cd.get(r)], fillOpacity: 0.9 })
        .bindPopup(() => popup(r)).bindTooltip(r.name, { direction: 'top', offset: [0, -4] }).addTo(layer);
    });
    $('nShow').textContent = fmt(shown.length);
    $('nAll').textContent = fmt(rows.length);
    $('legend').innerHTML = `<b>${esc(cd.label)}</b><br>` +
      cd.values.filter((v) => active[cd.key].has(v)).map((v) => `<i style="background:${cd.colors[v]}"></i>${esc(v)} (${fmt(freq[v] || 0)})`).join('<br>');
    updateCounts();
    if (here && $('onlyFiltered').checked) updateNear(false);
  }

  function updateCounts() {
    const cd = colorDim();
    DIMS.forEach((d) => {
      const c = {};
      rows.forEach((r) => { if (passes(r, d.key)) { const v = d.get(r); c[v] = (c[v] || 0) + 1; } });
      document.querySelectorAll(`[data-dim="${d.key}"]`).forEach((el) => {
        const v = el.dataset.val;
        el.querySelector('.n').textContent = fmt(c[v] || 0);
        el.classList.toggle('off', !active[d.key].has(v));
        el.querySelector('.sw').style.visibility = d === cd ? 'visible' : 'hidden';
      });
    });
  }

  function init() {
    DIMS.forEach((d) => {
      const present = new Set(rows.map(d.get));
      d.values = [...d.order.filter((v) => present.has(v)), ...[...present].filter((v) => !d.order.includes(v))];
      d.values.forEach((v, i) => { if (!d.colors[v]) d.colors[v] = FALLBACK[i % FALLBACK.length]; });
      active[d.key] = new Set(d.values);
    });
    $('colorBy').innerHTML = DIMS.map((d) => `<option value="${d.key}">${esc(d.label)}</option>`).join('');
    $('groups').innerHTML = DIMS.map((d) =>
      `<div class="grp"><h3 data-all="${d.key}">${esc(d.label)} <span class="t">chọn tất cả / bỏ</span></h3>` +
      d.values.map((v) => `<label class="opt" data-dim="${d.key}" data-val="${esc(v)}"><input type="checkbox" checked><span class="sw" style="background:${d.colors[v]}"></span>${esc(v)}<span class="n"></span></label>`).join('') +
      '</div>').join('');
    document.querySelectorAll('.opt input').forEach((cb) => cb.addEventListener('change', (e) => {
      const el = e.target.closest('.opt');
      e.target.checked ? active[el.dataset.dim].add(el.dataset.val) : active[el.dataset.dim].delete(el.dataset.val);
      render();
    }));
    document.querySelectorAll('[data-all]').forEach((h) => h.addEventListener('click', () => {
      const d = DIMS.find((x) => x.key === h.dataset.all);
      const all = active[d.key].size === d.values.length;
      active[d.key] = new Set(all ? [] : d.values);
      document.querySelectorAll(`[data-dim="${d.key}"] input`).forEach((cb) => { cb.checked = !all; });
      render();
    }));
  }

  const fit = () => { if (shown.length) map.fitBounds(L.latLngBounds(shown.map((r) => [r.lat, r.lon])), { padding: [20, 20] }); };

  $('colorBy').addEventListener('change', render);
  let timer;
  $('q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 200); });
  $('base').addEventListener('change', (e) => { map.removeLayer(curBase); curBase = bases[e.target.value].addTo(map); });
  $('reset').addEventListener('click', () => {
    $('q').value = '';
    DIMS.forEach((d) => { active[d.key] = new Set(d.values); });
    document.querySelectorAll('.opt input').forEach((cb) => { cb.checked = true; });
    render(); fit();
  });
  $('fit').addEventListener('click', fit);
  $('toggle').addEventListener('click', () => $('side').classList.toggle('open'));
  $('csv').addEventListener('click', () => {
    const head = ['ID', 'Tên trạm', 'Nhà mạng', 'Tỉnh cũ', 'Xã/phường', 'Vĩ độ', 'Kinh độ', 'Công nghệ', 'Độ cao (m)', 'Loại trạm', 'Dùng chung vị trí'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(q).join(',')].concat(shown.map((r) =>
      [r.id, r.name, r.operator, r.province, r.area, r.lat, r.lon, r.tech_combo, r.height, r.type, r.colocated ? 'Có' : 'Không'].map(q).join(',')));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = 'tram_bts_loc.csv';
    a.click();
  });

  // ----- Quanh vị trí của tôi -----
  // Vị trí chỉ xử lý trong trình duyệt, không gửi đi đâu.
  const nearLayer = L.layerGroup().addTo(map);
  let here = null;      // {lat, lon, acc}
  let inside = [];      // các trạm trong bán kính, đã sắp xếp theo khoảng cách
  let picking = false;
  const toRad = (x) => (x * Math.PI) / 180;
  const dist = (aLat, aLon, bLat, bLon) => { // km, công thức haversine
    const dLat = toRad(bLat - aLat), dLon = toRad(bLon - aLon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  };
  const nearMsg = (text, bad) => { const m = $('nearMsg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('bad', !!bad); };
  const countBy = (list, fn) => { const c = {}; list.forEach((r) => { const v = fn(r); c[v] = (c[v] || 0) + 1; }); return c; };

  function updateNear(fly) {
    nearLayer.clearLayers();
    if (!here) { $('nearRes').innerHTML = ''; return; }
    const km = +$('radius').value;
    const pool = $('onlyFiltered').checked ? shown : rows;
    const all = pool.map((r) => ({ r, d: dist(here.lat, here.lon, r.lat, r.lon) })).sort((a, b) => a.d - b.d);
    inside = all.filter((x) => x.d <= km);

    L.circle([here.lat, here.lon], { radius: km * 1000, color: '#2563eb', weight: 2, dashArray: '6 6', fillColor: '#2563eb', fillOpacity: 0.06, interactive: false }).addTo(nearLayer);
    if (here.acc && here.acc < 20000) L.circle([here.lat, here.lon], { radius: here.acc, color: '#2563eb', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(nearLayer);
    inside.slice(0, 1500).forEach((x) => L.circleMarker([x.r.lat, x.r.lon], { radius: 8, color: '#111', weight: 2, fill: false, interactive: false }).addTo(nearLayer));
    L.circleMarker([here.lat, here.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).bindTooltip('Vị trí của bạn').addTo(nearLayer);
    if (fly) map.fitBounds(L.latLng(here.lat, here.lon).toBounds(km * 2000), { padding: [30, 30] });

    // gần đúng số vị trí cột: gộp các trạm cách nhau dưới ~50 m
    const poles = new Set(inside.map((x) => `${Math.round(x.r.lat * 2000)}|${Math.round(x.r.lon * 2000)}`)).size;
    const opDim = DIMS.find((d) => d.key === 'operator');
    const byOp = countBy(inside.map((x) => x.r), (r) => r.operator);
    const byType = countBy(inside.map((x) => x.r), (r) => r.type);
    const typeDim = DIMS.find((d) => d.key === 'type');
    const row = (dim, label, n) => `<tr><td><span class="dot" style="background:${dim.colors[label] || '#999'}"></span>${esc(label)}</td><td>${fmt(n)}</td></tr>`;
    let html = `<div class="res"><div class="big">${fmt(inside.length)} <small>trạm trong bán kính ${km} km</small></div>`;
    if (inside.length) {
      html += `<div class="sub">≈ ${fmt(poles)} vị trí cột (trạm cách nhau dưới 50 m tính chung)</div>` +
        `<h4>Theo nhà mạng</h4><table>${opDim.values.filter((v) => byOp[v]).map((v) => row(opDim, v, byOp[v])).join('')}</table>` +
        `<h4>Theo loại trạm</h4><table>${typeDim.values.filter((v) => byType[v]).map((v) => row(typeDim, v, byType[v])).join('')}</table>` +
        `<h4>Gần nhất</h4>` + inside.slice(0, 8).map((x, i) => `<button class="nb" data-i="${i}"><span>${esc(x.r.name)} · ${esc(x.r.operator)}</span><span>${x.d.toFixed(2)} km</span></button>`).join('');
    } else if (all.length) {
      html += `<div class="sub">Trạm gần nhất: ${esc(all[0].r.name)} (${esc(all[0].r.operator)}), cách ${all[0].d.toFixed(1)} km. Thử tăng bán kính.</div>`;
    }
    $('nearRes').innerHTML = html + '</div>';
    const far = all.length && all[0].d > 30;
    nearMsg(far ? 'Vị trí này nằm xa vùng có dữ liệu (chỉ gồm trạm của tỉnh Lâm Đồng sau sáp nhập).' : '', false);
  }

  function setHere(lat, lon, acc, fly = true) {
    here = { lat, lon, acc: acc || null };
    nearMsg('');
    updateNear(fly);
  }

  $('nearRes').addEventListener('click', (e) => {
    const b = e.target.closest('.nb'); if (!b) return;
    const x = inside[+b.dataset.i]; if (!x) return;
    map.setView([x.r.lat, x.r.lon], Math.max(map.getZoom(), 15));
    L.popup().setLatLng([x.r.lat, x.r.lon]).setContent(popup(x.r)).openOn(map);
  });

  $('locate').addEventListener('click', () => {
    if (!navigator.geolocation) { nearMsg('Trình duyệt này không hỗ trợ định vị. Hãy dùng "Chọn điểm trên bản đồ".', true); return; }
    nearMsg('Đang xác định vị trí… (hãy cho phép trình duyệt truy cập vị trí)');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere(p.coords.latitude, p.coords.longitude, p.coords.accuracy);
        if (p.coords.accuracy > 1000) nearMsg(`Độ chính xác thấp (±${Math.round(p.coords.accuracy)} m). Máy tính thường định vị theo Wi-Fi hoặc IP nên có thể lệch nhiều; dùng "Chọn điểm trên bản đồ" nếu cần chính xác.`);
      },
      (err) => {
        const m = { 1: 'Bạn đã từ chối quyền vị trí. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép "Vị trí", rồi thử lại.', 2: 'Không xác định được vị trí. Hãy bật dịch vụ định vị của thiết bị hoặc dùng "Chọn điểm trên bản đồ".', 3: 'Hết thời gian chờ định vị. Hãy thử lại.' };
        nearMsg(m[err.code] || 'Không định vị được.', true);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });

  function setPicking(on) {
    picking = on;
    $('pick').classList.toggle('on', on);
    $('pick').textContent = on ? 'Bấm vào bản đồ… (bấm để hủy)' : 'Chọn điểm trên bản đồ';
    map.getContainer().classList.toggle('picking', on);
  }
  $('pick').addEventListener('click', () => setPicking(!picking));
  map.on('click', (e) => { if (picking) { setPicking(false); setHere(e.latlng.lat, e.latlng.lng, null); } });

  function goCoord() {
    const m = $('coord').value.match(/-?\d+(?:[.,]\d+)?/g);
    const [lat, lon] = (m || []).map((s) => parseFloat(s.replace(',', '.')));
    if (m && m.length === 2 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) setHere(lat, lon, null);
    else nearMsg('Nhập đúng dạng "vĩ độ, kinh độ", ví dụ 11.94, 108.44 (dùng dấu chấm cho số thập phân).', true);
  }
  $('coordGo').addEventListener('click', goCoord);
  $('coord').addEventListener('keydown', (e) => { if (e.key === 'Enter') goCoord(); });
  $('radius').addEventListener('change', () => updateNear(true));
  $('onlyFiltered').addEventListener('change', () => updateNear(false));

  fetch('data/sites.json')
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => {
      rows = data;
      $('srcinfo').textContent = `Nguồn: data/sites.json (${fmt(rows.length)} trạm có tọa độ hợp lệ)`;
      init(); render(); fit();
    })
    .catch((e) => {
      $('srcinfo').innerHTML = `<span class="err">Không tải được data/sites.json (${esc(e.message)}). Hãy chạy qua máy chủ web (make serve), đừng mở trực tiếp tệp HTML.</span>`;
    });
})();
