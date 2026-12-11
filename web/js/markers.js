(() => {
  'use strict';
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const cache = new Map();

  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };

  const level = (z) => (z <= 9 ? 0 : z <= 11 ? 1 : z <= 13 ? 2 : 3);
  const SIZE = [{ w: 10, h: 10, ay: 5, hit: 6 }, { w: 14, h: 14, ay: 7, hit: 8 }, { w: 26, h: 26, ay: 13, hit: 13 }, { w: 34, h: 44, ay: 40, hit: 16 }];

  function tower(c, cx, cy, s, col) {
    c.strokeStyle = col; c.lineWidth = 1.6 * s; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(cx - 3.2 * s, cy + 5 * s); c.lineTo(cx, cy - 1 * s); c.lineTo(cx + 3.2 * s, cy + 5 * s); c.moveTo(cx - 1.9 * s, cy + 2.4 * s); c.lineTo(cx + 1.9 * s, cy + 2.4 * s); c.stroke();
    c.fillStyle = col; c.beginPath(); c.arc(cx, cy - 2.6 * s, 1.3 * s, 0, 7); c.fill();
    c.lineWidth = 1.3 * s;
    c.beginPath(); c.arc(cx, cy - 2.6 * s, 3.4 * s, -2.5, -0.64); c.stroke();
    c.beginPath(); c.arc(cx, cy - 2.6 * s, 3.4 * s, Math.PI + 0.64, Math.PI + 2.5); c.stroke();
  }

  function badge(c, x, y, r) {
    c.fillStyle = '#00a3c4'; c.strokeStyle = '#fff'; c.lineWidth = 1.6;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 1.2;
    c.beginPath(); c.ellipse(x, y, r * 0.62, r * 0.34, 0, 0, 7); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r * 0.2, 0, 7); c.fill();
  }

  function sprite(lv, color, vr) {
    const key = `${lv}|${color}|${vr ? 1 : 0}`;
    let cv = cache.get(key);
    if (cv) return cv;
    const sz = SIZE[lv];
    cv = document.createElement('canvas');
    cv.width = Math.ceil(sz.w * DPR); cv.height = Math.ceil(sz.h * DPR);
    const c = cv.getContext('2d');
    c.scale(DPR, DPR);
    const cx = sz.w / 2;
    c.shadowColor = 'rgba(8,24,36,.45)'; c.shadowBlur = lv === 0 ? 2 : 4; c.shadowOffsetY = lv === 0 ? 0.5 : 1.5;
    if (lv <= 1) {
      const r = lv === 0 ? 3.2 : 4.8;
      c.fillStyle = color; c.strokeStyle = '#fff'; c.lineWidth = lv === 0 ? 1.2 : 1.6;
      c.beginPath(); c.arc(cx, sz.h / 2, r, 0, 7); c.fill(); c.shadowColor = 'transparent'; c.stroke();
      if (vr && lv === 1) { c.fillStyle = '#00a3c4'; c.beginPath(); c.arc(cx + 5, 2.5, 2.6, 0, 7); c.fill(); }
    } else if (lv === 2) {
      c.fillStyle = color; c.strokeStyle = '#fff'; c.lineWidth = 2;
      c.beginPath(); c.arc(cx, 13, 9, 0, 7); c.fill(); c.shadowColor = 'transparent'; c.stroke();
      tower(c, cx, 13, 1, '#fff');
      if (vr) badge(c, cx + 8, 4.5, 5);
    } else {
      const r = 13, cy = 15, tip = 40;
      c.beginPath();
      c.moveTo(cx, tip);
      c.bezierCurveTo(cx - 3, tip - 7, cx - r - 1, cy + 9, cx - r, cy);
      c.arc(cx, cy, r, Math.PI, 0);
      c.bezierCurveTo(cx + r + 1, cy + 9, cx + 3, tip - 7, cx, tip);
      c.closePath();
      c.fillStyle = color; c.fill();
      c.shadowColor = 'transparent'; c.strokeStyle = '#fff'; c.lineWidth = 2.2; c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(cx, cy, 8.6, 0, 7); c.fill();
      tower(c, cx, cy + 0.6, 1.25, shade(color, 0.62));
      if (vr) badge(c, cx + 11, 5, 6.4);
    }
    cache.set(key, cv);
    return cv;
  }

  const SiteRenderer = L.Renderer.extend({
    options: { padding: 0.3 },
    initialize(opts) { L.Renderer.prototype.initialize.call(this, opts); this.items = []; this.state = () => 'n'; this.selected = null; },
    _initContainer() {
      const c = this._container = document.createElement('canvas');
      c.className = 'site-canvas'; c.style.pointerEvents = 'none';
      this._ctx = c.getContext('2d');
    },
    _update() {
      if (this._map._animatingZoom && this._bounds) return;
      L.Renderer.prototype._update.call(this);
      const b = this._bounds, size = b.getSize(), cv = this._container;
      L.DomUtil.setPosition(cv, b.min);
      cv.width = Math.round(size.x * DPR); cv.height = Math.round(size.y * DPR);
      cv.style.width = size.x + 'px'; cv.style.height = size.y + 'px';
      this._ctx.setTransform(DPR, 0, 0, DPR, -b.min.x * DPR, -b.min.y * DPR);
      this.fire('update');
    },
    _updatePaths() { this.draw(); },
    setItems(items) { this.items = items; if (this._map) this.draw(); },
    setState(fn) { this.state = fn; if (this._map) this.draw(); },
    setSelected(r) { this.selected = r; if (this._map) this.draw(); },
    metrics() { return SIZE[level(this._map.getZoom())]; },
    draw() {
      const map = this._map; if (!map || !this._bounds) return;
      const ctx = this._ctx, b = this._bounds, lv = level(map.getZoom()), sz = SIZE[lv];
      ctx.clearRect(b.min.x, b.min.y, b.getSize().x, b.getSize().y);
      const pad = 40, vis = [];
      this.hits = [];
      for (const it of this.items) {
        const p = map.latLngToLayerPoint([it.r.lat, it.r.lon]);
        if (p.x < b.min.x - pad || p.x > b.max.x + pad || p.y < b.min.y - pad || p.y > b.max.y + pad) continue;
        vis.push({ it, p, s: this.state(it.r) });
      }
      const rank = { o: 0, n: 1, i: 2 };
      vis.sort((a, c) => rank[a.s] - rank[c.s] || (a.it.r.vr360 ? 1 : 0) - (c.it.r.vr360 ? 1 : 0) || a.p.y - c.p.y);
      for (const v of vis) {
        const sc = v.s === 'o' ? 0.78 : v.s === 'i' ? 1.12 : 1;
        const sp = sprite(lv, v.it.color, !!v.it.r.vr360);
        ctx.globalAlpha = v.s === 'o' ? 0.32 : 1;
        const w = sz.w * sc, h = sz.h * sc;
        ctx.drawImage(sp, v.p.x - w / 2, v.p.y - sz.ay * sc, w, h);
        this.hits.push({ r: v.it.r, x: v.p.x, y: v.p.y - (lv === 3 ? 26 * sc : 0), sc });
      }
      ctx.globalAlpha = 1;
      const sel = this.selected && vis.find((v) => v.it.r === this.selected);
      if (sel) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(sel.p.x, sel.p.y - (lv === 3 ? 26 : 0), sz.hit + 4, 0, 7); ctx.stroke();
        ctx.strokeStyle = '#0a6e78'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sel.p.x, sel.p.y - (lv === 3 ? 26 : 0), sz.hit + 4, 0, 7); ctx.stroke();
      }
    },
    pick(latlng) {
      if (!this.hits || !this.hits.length) return null;
      const p = this._map.latLngToLayerPoint(latlng), hit = SIZE[level(this._map.getZoom())].hit;
      let best = null, bd = Infinity;
      for (let i = this.hits.length - 1; i >= 0; i--) {
        const h = this.hits[i], d = Math.hypot(h.x - p.x, h.y - p.y);
        if (d <= hit * h.sc + 2 && d < bd) { bd = d; best = h; }
      }
      return best;
    },
  });

  window.SiteRenderer = SiteRenderer;
})();
