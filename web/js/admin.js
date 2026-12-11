(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const OPS = ['Viettel', 'VinaPhone', 'MobiFone', 'Vietnamobile', 'Gtel'];
  const PROVS = ['Lâm Đồng', 'Bình Thuận', 'Đắk Nông', 'Không xác định'];
  const TYPES = ['Macro', 'RRU / CRAN / Remote', 'Small cell / Femto', 'In-building', 'Khác (tổng hợp…)', 'Chưa phân loại'];
  const TECH = ['2G', '3G', '4G', '5G'];
  const SIZE = 50;
  let me = null, fields = [], page = 1, total = 0, tab = 'sites';

  async function api(path, opt = {}) {
    const o = { credentials: 'same-origin', headers: { 'x-requested-with': 'fetch' }, ...opt };
    if (opt.body && typeof opt.body !== 'string') { o.body = JSON.stringify(opt.body); o.headers['content-type'] = 'application/json'; }
    const r = await fetch(path, o);
    if (r.status === 401 && path !== '/api/auth/login') { showLogin(); throw new Error('Cần đăng nhập'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Có lỗi xảy ra');
    return j;
  }
  function toast(msg, bad) {
    document.querySelectorAll('.toast').forEach((x) => x.remove()); const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg; t.setAttribute('role', 'status');
    document.body.append(t); setTimeout(() => t.remove(), 2800);
  }
  const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

  // ---------- đăng nhập ----------
  function showLogin() { $('appView').hidden = true; $('loginView').hidden = false; $('lu').focus(); }
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); $('loginErr').textContent = '';
    try { me = await api('/api/auth/login', { method: 'POST', body: { username: $('lu').value, password: $('lp').value } }); $('lp').value = ''; await start(); }
    catch (err) { $('loginErr').textContent = err.message; }
  });
  $('logout').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); me = null; location.reload(); });

  async function start() {
    $('loginView').hidden = true; $('appView').hidden = false;
    $('who').textContent = `${me.username} (${me.role === 'admin' ? 'quản trị viên' : 'biên tập viên'})`;
    const isAdmin = me.role === 'admin';
    const tabs = [['sites', 'Trạm'], ['vr', 'Nhập VR 360'], ...(isAdmin ? [['fields', 'Trường dữ liệu'], ['users', 'Tài khoản'], ['log', 'Nhật ký']] : [])];
    $('tabs').innerHTML = tabs.map(([k, l]) => `<button role="tab" data-t="${k}" aria-selected="${k === tab}">${l}</button>`).join('');
    $('addSite').hidden = !isAdmin; $('exp').hidden = !isAdmin;
    const sel = $('sop'); if (sel.options.length < 2) OPS.forEach((o) => sel.add(new Option(o, o)));
    fields = await api('/api/admin/fields');
    show(tab);
  }
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.t); });
  function show(t) {
    tab = t;
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.t === t));
    ['sites', 'vr', 'fields', 'users', 'log'].forEach((k) => { $('v-' + k).hidden = k !== t; });
    ({ sites: loadSites, fields: loadFields, users: loadUsers, log: loadLog, vr: () => {} })[t]().catch((e) => toast(e.message, true));
  }

  // ---------- trạm ----------
  async function loadSites() {
    const qs = new URLSearchParams({ q: $('sq').value.trim(), operator: $('sop').value, vr: $('svr').value, hidden: $('shid').value, page, size: SIZE });
    const [res, st] = await Promise.all([api('/api/admin/sites?' + qs), api('/api/admin/stats')]);
    total = res.total;
    $('stats').innerHTML = [['Tổng trạm', st.sites], ['Có VR 360', st.vr360], ['Đang ẩn', st.hidden], ...Object.entries(st.by_operator)]
      .map(([l, n]) => `<div class="stat"><b>${n.toLocaleString('vi-VN')}</b><span>${esc(l)}</span></div>`).join('');
    $('sbody').innerHTML = res.items.length ? res.items.map((s) =>
      `<tr class="row" data-id="${s.id}"><td>${s.id}</td><td><b>${esc(s.name)}</b></td><td>${esc(s.operator)}</td><td>${esc(s.area)}</td><td>${esc(s.tech_combo)}</td><td class="num">${s.height || ''}</td>` +
      `<td>${s.vr360 ? '<span class="tag ok">Có</span>' : '<span class="tag">Chưa</span>'}</td><td>${s.hidden ? '<span class="tag off">Ẩn</span>' : '<span class="tag">Hiện</span>'}</td></tr>`).join('')
      : '<tr><td colspan="8" class="empty">Không có trạm nào khớp.</td></tr>';
    const pages = Math.max(1, Math.ceil(total / SIZE));
    $('pinfo').textContent = `${total.toLocaleString('vi-VN')} trạm · trang ${page}/${pages}`;
    $('prev').disabled = page <= 1; $('next').disabled = page >= pages;
  }
  let t0; const refilter = () => { clearTimeout(t0); t0 = setTimeout(() => { page = 1; loadSites().catch((e) => toast(e.message, true)); }, 250); };
  ['sq', 'sop', 'svr', 'shid'].forEach((id) => $(id).addEventListener(id === 'sq' ? 'input' : 'change', refilter));
  $('prev').addEventListener('click', () => { page--; loadSites(); });
  $('next').addEventListener('click', () => { page++; loadSites(); });
  $('sbody').addEventListener('click', guard(async (e) => { const tr = e.target.closest('tr.row'); if (tr) openEditor(await api('/api/admin/sites/' + tr.dataset.id)); }));
  $('addSite').addEventListener('click', () => openEditor(null));

  const FIELD_HTML = {
    name: (v, d) => `<input type="text" name="name" value="${esc(v)}" maxlength="120" required ${d}>`,
    operator: (v, d) => `<select name="operator" ${d}>${OPS.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`,
    province: (v, d) => `<select name="province" ${d}>${PROVS.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`,
    type: (v, d) => `<select name="type" ${d}>${TYPES.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`,
    lat: (v, d) => `<input type="number" name="lat" step="any" value="${v ?? ''}" required ${d}>`,
    lon: (v, d) => `<input type="number" name="lon" step="any" value="${v ?? ''}" required ${d}>`,
    height: (v, d) => `<input type="number" name="height" step="any" min="0" max="300" value="${v ?? 0}" ${d}>`,
    flags: (v, d) => `<div class="chk">${TECH.map((t, i) => `<label><input type="checkbox" name="tech" value="${i}"${(v || '0000')[i] === '1' ? ' checked' : ''} ${d}>${t}</label>`).join('')}</div>`,
    vr360: (v, d) => `<input type="url" name="vr360" value="${esc(v)}" placeholder="https://…" ${d}>`,
    note: (v, d) => `<textarea name="note" rows="2" ${d}>${esc(v)}</textarea>`,
  };

  function openEditor(site) {
    const isNew = !site, admin = me.role === 'admin';
    site = site || { name: '', operator: 'Viettel', province: 'Lâm Đồng', type: 'Chưa phân loại', flags: '0000', height: 0, extra: {}, hidden: false };
    const ok = (f) => admin || f.editor;
    const body = fields.map((f) => {
      const dis = ok(f) ? '' : 'disabled';
      let inner;
      if (f.kind === 'custom') inner = `<input type="${f.ftype === 'number' ? 'number' : f.ftype === 'url' ? 'url' : 'text'}" name="x:${esc(f.key)}" value="${esc((site.extra || {})[f.key] ?? '')}" maxlength="500" ${dis}>`;
      else if (FIELD_HTML[f.key]) inner = FIELD_HTML[f.key](site[f.key], dis);
      else inner = `<input type="text" name="${esc(f.key)}" value="${esc(site[f.key])}" maxlength="300" ${dis}>`;
      const pub = f.public ? '' : ' <span class="hint">(đang ẩn khỏi bản đồ)</span>';
      const wide = ['flags', 'note', 'vr360', 'name'].includes(f.key) ? ' style="grid-column:1/-1"' : '';
      return `<label class="f"${wide}><span>${esc(f.label)}${pub}</span>${inner}</label>`;
    }).join('');
    const bg = document.createElement('div'); bg.className = 'drawer-bg';
    bg.innerHTML = `<form class="drawer" role="dialog" aria-modal="true" aria-label="${isNew ? 'Thêm trạm' : 'Sửa trạm'}"><h2>${isNew ? 'Thêm trạm' : `Sửa trạm #${site.id}`}</h2>` +
      (!isNew ? `<p class="mono" style="color:var(--ink-3);margin:-8px 0 12px">Cập nhật: ${site.updated_by ? esc(site.updated_by) : 'dữ liệu gốc'}${site.colocated ? ' · dùng chung vị trí' : ''}</p>` : '') +
      `<div class="grid2">${body}</div>` +
      (admin ? `<label class="chk" style="margin:4px 0 12px"><input type="checkbox" name="hidden"${site.hidden ? ' checked' : ''}> Ẩn trạm này khỏi bản đồ</label>` : '') +
      `<p class="err" id="edErr" role="alert"></p><div class="foot"><button class="btn primary" type="submit">Lưu</button><button class="btn" type="button" data-x>Hủy</button><span style="flex:1"></span>` +
      (!isNew && admin ? '<button class="btn danger" type="button" data-del>Xóa trạm</button>' : '') + '</div></form>';
    document.body.append(bg);
    const close = () => bg.remove();
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    bg.querySelector('[data-x]').onclick = close;
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    bg.querySelector('input,select,textarea')?.focus();
    const del = bg.querySelector('[data-del]');
    if (del) del.onclick = guard(async () => { if (!confirm(`Xóa vĩnh viễn trạm ${site.name}?`)) return; await api('/api/admin/sites/' + site.id, { method: 'DELETE' }); close(); toast('Đã xóa'); loadSites(); });
    bg.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target), data = {}, extra = {};
      fields.forEach((f) => {
        if (!ok(f)) return;
        if (f.kind === 'custom') extra[f.key] = fd.get('x:' + f.key) || '';
        else if (f.key === 'flags') data.flags = TECH.map((_, i) => (fd.getAll('tech').includes(String(i)) ? '1' : '0')).join('');
        else if (['lat', 'lon', 'height'].includes(f.key)) data[f.key] = fd.get(f.key) === '' ? '' : Number(fd.get(f.key));
        else data[f.key] = fd.get(f.key) ?? '';
      });
      if (Object.keys(extra).length) data.extra = extra;
      if (admin) data.hidden = fd.has('hidden');
      try {
        if (isNew) await api('/api/admin/sites', { method: 'POST', body: data });
        else {
          const diff = {};
          for (const [k, v] of Object.entries(data)) if (k === 'extra' ? JSON.stringify(v) !== JSON.stringify(site.extra) : String(v) !== String(site[k])) diff[k] = v;
          if (Object.keys(diff).length) await api('/api/admin/sites/' + site.id, { method: 'PATCH', body: diff });
        }
        close(); toast('Đã lưu'); loadSites();
      } catch (err) { $('edErr').textContent = err.message; }
    });
  }

  // ---------- VR 360 ----------
  $('vrGo').addEventListener('click', guard(async () => {
    const r = await api('/api/admin/vr360/import', { method: 'POST', body: { text: $('vrText').value } });
    $('vrRes').textContent = `Đã cập nhật ${r.updated} trạm.` + (r.missing.length ? `\nKhông tìm thấy: ${r.missing.join(', ')}` : '') + (r.invalid.length ? `\nDòng không hợp lệ: ${r.invalid.join(' | ')}` : '');
    toast(`Đã cập nhật ${r.updated} trạm`);
  }));

  // ---------- trường ----------
  async function loadFields() {
    fields = await api('/api/admin/fields');
    $('fbody').innerHTML = fields.map((f) => `<tr data-k="${esc(f.key)}"><td><input type="text" data-label value="${esc(f.label)}" maxlength="60" aria-label="Tên trường" style="max-width:240px"></td>` +
      `<td><span class="tag">${f.kind === 'core' ? 'Gốc' : 'Thêm'}</span></td>` +
      `<td><label class="sw"><input type="checkbox" data-pub${f.public ? ' checked' : ''}${f.locked ? ' disabled' : ''} aria-label="Công khai"><i></i></label></td>` +
      `<td><label class="sw"><input type="checkbox" data-ed${f.editor ? ' checked' : ''} aria-label="Biên tập viên sửa"><i></i></label></td>` +
      `<td>${f.kind === 'custom' ? '<button class="btn sm danger" data-del>Xóa</button>' : ''}</td></tr>`).join('');
  }
  const fpatch = guard(async (k, body) => { await api('/api/admin/fields/' + encodeURIComponent(k), { method: 'PATCH', body }); toast('Đã lưu'); });
  $('fbody').addEventListener('change', (e) => {
    const k = e.target.closest('tr').dataset.k;
    if (e.target.matches('[data-pub]')) fpatch(k, { public: e.target.checked });
    else if (e.target.matches('[data-ed]')) fpatch(k, { editor: e.target.checked });
    else if (e.target.matches('[data-label]')) fpatch(k, { label: e.target.value });
  });
  $('fbody').addEventListener('click', guard(async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const k = b.closest('tr').dataset.k;
    if (!confirm('Xóa trường này và dữ liệu của nó ở mọi trạm?')) return;
    await api('/api/admin/fields/' + encodeURIComponent(k), { method: 'DELETE' }); toast('Đã xóa'); loadFields();
  }));
  $('nfAdd').addEventListener('click', guard(async () => {
    await api('/api/admin/fields', { method: 'POST', body: { label: $('nfl').value, ftype: $('nft').value } });
    $('nfl').value = ''; toast('Đã thêm trường'); loadFields();
  }));

  // ---------- người dùng ----------
  async function loadUsers() {
    const us = await api('/api/admin/users');
    $('ubody').innerHTML = us.map((u) => `<tr data-id="${u.id}"><td><b>${esc(u.username)}</b>${u.username === me.username ? ' <span class="tag">bạn</span>' : ''}</td>` +
      `<td><select data-role aria-label="Vai trò" style="width:auto"${u.username === me.username ? ' disabled' : ''}><option value="editor"${u.role === 'editor' ? ' selected' : ''}>Biên tập viên</option><option value="admin"${u.role === 'admin' ? ' selected' : ''}>Quản trị viên</option></select></td>` +
      `<td>${u.active ? '<span class="tag ok">Hoạt động</span>' : '<span class="tag off">Đã khóa</span>'}</td>` +
      `<td><button class="btn sm" data-pw>Đặt mật khẩu</button> ${u.username === me.username ? '' : `<button class="btn sm" data-act>${u.active ? 'Khóa' : 'Mở khóa'}</button> <button class="btn sm danger" data-del>Xóa</button>`}</td></tr>`).join('');
    $('ubody').users = us;
  }
  $('ubody').addEventListener('change', guard(async (e) => {
    if (!e.target.matches('[data-role]')) return;
    await api('/api/admin/users/' + e.target.closest('tr').dataset.id, { method: 'PATCH', body: { role: e.target.value } }); toast('Đã lưu'); loadUsers();
  }));
  $('ubody').addEventListener('click', guard(async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('tr').dataset.id, u = $('ubody').users.find((x) => String(x.id) === id);
    if (b.matches('[data-pw]')) { const p = prompt(`Mật khẩu mới cho ${u.username} (ít nhất 8 ký tự):`); if (!p) return; await api('/api/admin/users/' + id, { method: 'PATCH', body: { password: p } }); toast('Đã đổi mật khẩu'); }
    else if (b.matches('[data-act]')) { await api('/api/admin/users/' + id, { method: 'PATCH', body: { active: !u.active } }); loadUsers(); }
    else if (b.matches('[data-del]')) { if (!confirm(`Xóa tài khoản ${u.username}?`)) return; await api('/api/admin/users/' + id, { method: 'DELETE' }); loadUsers(); }
  }));
  $('nuAdd').addEventListener('click', guard(async () => {
    await api('/api/admin/users', { method: 'POST', body: { username: $('nu').value, password: $('np').value, role: $('nr').value } });
    $('nu').value = ''; $('np').value = ''; toast('Đã thêm tài khoản'); loadUsers();
  }));

  // ---------- nhật ký ----------
  async function loadLog() {
    const rows = await api('/api/admin/audit?limit=200');
    $('lbody').innerHTML = rows.map((r) => `<tr><td class="mono">${new Date(r.ts * 1000).toLocaleString('vi-VN')}</td><td>${esc(r.username)}</td><td>${esc(r.action)}</td><td>${r.site_id ?? ''}</td><td class="mono">${esc(r.detail)}</td></tr>`).join('');
  }

  api('/api/auth/me').then((u) => { me = u; return start(); }).catch(() => showLogin());
})();
