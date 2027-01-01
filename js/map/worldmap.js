/* HAREKÂT-İZ — Katmanlı Durumsal Harita Motoru (Canvas 2D, çevrimdışı)
 *
 * Özellikler:
 *  - Yerel vektör dünya haritası (202 ülke): Düz (Web-Mercator) ve Küre (Ortografik 3B) projeksiyonu
 *  - Taban katmanları: Topografya (topo), Uydu (uydu), Radar (radar), Kızılötesi (ir)
 *  - Taktik katmanlar: GPS/RF parazit altıgen ızgarası, Gerilim/Risk İndeksi baloncukları,
 *    Çelişki Köprüleri, Gece/Gündüz terminatörü
 *  - Çift kodlama (Renk + Şekil): HUMINT üçgen, IMINT kare, OSINT daire, RF/İz elmas
 *  - Yüksek kontrastlı durum halkaları: camgöbeği (doğrulandı), kehribar (çelişki), kırmızı (kritik)
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var geo = HI.geo, util = HI.util, schema = HI.schema;

  function WorldMap(canvas, opts) {
    opts = opts || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.countries = geo.decodeWorld(HI.WORLD);
    this.mode = opts.mode || 'flat'; // 'flat' | 'globe'
    this.base = opts.base || 'topo'; // 'topo' | 'uydu' | 'radar' | 'ir'
    this.layers = Object.assign({ jamming: true, risk: true, bridges: true, terminator: false, labels: true }, opts.layers);
    this.view = Object.assign({ lon: 36.5, lat: 36.2, zoom: 3.1 }, opts.view);
    this.target = null;
    this.selectedId = null;
    this.hoverItem = null;
    this.hoverCountry = null;
    this.cursorGeo = null;
    this.data = { view: [], regions: [], jamming: [], riskFn: null, now: Date.now() };
    this.hits = [];
    this.onSelect = opts.onSelect || function () {};
    this.onRegion = opts.onRegion || function () {};
    this.onHover = opts.onHover || function () {};
    this.w = 800; this.h = 500; this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._t0 = performance.now();
    this._buildMercPaths();
    this._bindEvents();
    this.resize();
    this._raf = 0;
    this._loop();
  }

  WorldMap.prototype._buildMercPaths = function () {
    var RAD = geo.RAD;
    this.landPath = new Path2D();
    this.countryPaths = this.countries.map(function (c) {
      var p = new Path2D();
      c.polys.forEach(function (poly) {
        poly.forEach(function (ring) {
          for (var i = 0; i < ring.length; i += 2) {
            var x = ring[i] * RAD, y = geo.mercY(ring[i + 1]);
            if (i === 0) { p.moveTo(x, y); } else { p.lineTo(x, y); }
          }
          p.closePath();
        });
      });
      this.landPath.addPath(p);
      return p;
    }, this);
  };

  WorldMap.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.w = Math.round(rect.width);
    this.h = Math.round(rect.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.render();
  };

  WorldMap.prototype.setData = function (data) {
    this.data = Object.assign(this.data, data);
    this.render();
  };

  WorldMap.prototype.setMode = function (mode) {
    this.mode = mode;
    if (mode === 'globe' && this.view.zoom > 2.2) this.view.zoom = 1.25;
    if (mode === 'flat' && this.view.zoom < 1.6) this.view.zoom = 2.6;
    this.render();
  };

  WorldMap.prototype.setBase = function (base) { this.base = base; this.render(); };
  WorldMap.prototype.setLayer = function (name, on) { this.layers[name] = !!on; this.render(); };
  WorldMap.prototype.setSelected = function (id) { this.selectedId = id; this.render(); };

  WorldMap.prototype.flyTo = function (lon, lat, zoom) {
    this.target = {
      lon: lon, lat: util.clamp(lat, -70, 75),
      zoom: zoom != null ? zoom : this.mode === 'globe' ? Math.max(this.view.zoom, 1.45) : Math.max(this.view.zoom, 5.2),
    };
  };

  WorldMap.prototype.zoomBy = function (factor) {
    var minZ = this.mode === 'globe' ? 0.85 : 1.0, maxZ = this.mode === 'globe' ? 3.5 : 16;
    this.view.zoom = util.clamp(this.view.zoom * factor, minZ, maxZ);
    this.target = null;
    this.render();
  };

  WorldMap.prototype.resetView = function () {
    this.flyTo(36.5, 36.2, this.mode === 'globe' ? 1.25 : 3.1);
  };

  WorldMap.prototype._proj = function () {
    return this.mode === 'globe' ? new geo.Globe(this.w, this.h, this.view) : new geo.Flat(this.w, this.h, this.view);
  };

  WorldMap.prototype._bindEvents = function () {
    var self = this, cv = this.canvas;
    var drag = null, moved = false;

    cv.addEventListener('pointerdown', function (e) {
      cv.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, lon: self.view.lon, lat: self.view.lat };
      moved = false;
      self.target = null;
    });

    cv.addEventListener('pointermove', function (e) {
      var rect = cv.getBoundingClientRect();
      var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.hypot(dx, dy) > 4) moved = true;
        var p = self._proj();
        if (self.mode === 'globe') {
          var degPerPx = 90 / p.R;
          self.view.lon = ((((drag.lon - dx * degPerPx) + 180) % 360) + 360) % 360 - 180;
          self.view.lat = util.clamp(drag.lat + dy * degPerPx, -75, 75);
        } else {
          var dLon = -(dx / p.s) * geo.DEG;
          var y0 = geo.mercY(drag.lat) + dy / p.s;
          self.view.lon = ((((drag.lon + dLon) + 180) % 360) + 360) % 360 - 180;
          self.view.lat = util.clamp(geo.mercLat(y0), -72, 76);
        }
        return;
      }
      var inv = self._proj().invert(sx, sy);
      self.cursorGeo = inv;
      var hit = self._hitTest(sx, sy);
      self.hoverItem = hit;
      self.hoverCountry = inv ? geo.countryAt(self.countries, inv[0], inv[1]) : null;
      cv.style.cursor = hit ? 'pointer' : 'grab';
      self.onHover({ geo: inv, country: self.hoverCountry, hit: hit, sx: sx, sy: sy });
    });

    cv.addEventListener('pointerup', function (e) {
      if (!drag) return;
      var wasMoved = moved;
      drag = null;
      if (!wasMoved) {
        var rect = cv.getBoundingClientRect();
        var hit = self._hitTest(e.clientX - rect.left, e.clientY - rect.top);
        if (hit) {
          if (hit.type === 'cluster') { self.selectedId = hit.id; self.onSelect(hit.id); }
          else if (hit.type === 'region') { self.onRegion(hit.id); }
        }
      }
    });

    cv.addEventListener('pointerleave', function () {
      drag = null; self.hoverItem = null; self.cursorGeo = null;
      self.onHover({ geo: null, country: null, hit: null });
    });

    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      var rect = cv.getBoundingClientRect();
      var sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      var before = self._proj().invert(sx, sy);
      var factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      var minZ = self.mode === 'globe' ? 0.85 : 1.0, maxZ = self.mode === 'globe' ? 3.5 : 16;
      self.view.zoom = util.clamp(self.view.zoom * factor, minZ, maxZ);
      self.target = null;
      if (self.mode === 'flat' && before) {
        var after = self._proj().invert(sx, sy);
        if (after) {
          self.view.lon = ((((self.view.lon + (before[0] - after[0])) + 180) % 360) + 360) % 360 - 180;
          self.view.lat = util.clamp(self.view.lat + (before[1] - after[1]), -72, 76);
        }
      }
    }, { passive: false });

    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(function () { self.resize(); });
      this._ro.observe(cv);
    }
  };

  WorldMap.prototype._hitTest = function (sx, sy) {
    for (var i = this.hits.length - 1; i >= 0; i--) {
      var h = this.hits[i];
      if (Math.hypot(sx - h.x, sy - h.y) <= h.r) return h;
    }
    return null;
  };

  WorldMap.prototype._loop = function () {
    var self = this;
    function frame() {
      if (self.target) {
        var dLon = self.target.lon - self.view.lon;
        if (dLon > 180) dLon -= 360; else if (dLon < -180) dLon += 360;
        self.view.lon += dLon * 0.16;
        self.view.lat += (self.target.lat - self.view.lat) * 0.16;
        self.view.zoom += (self.target.zoom - self.view.zoom) * 0.16;
        if (Math.abs(dLon) < 0.05 && Math.abs(self.target.lat - self.view.lat) < 0.05 && Math.abs(self.target.zoom - self.view.zoom) < 0.02) {
          self.view.lon = self.target.lon; self.view.lat = self.target.lat; self.view.zoom = self.target.zoom;
          self.target = null;
        }
      }
      self.render();
      self._raf = requestAnimationFrame(frame);
    }
    this._raf = requestAnimationFrame(frame);
  };

  WorldMap.prototype.destroy = function () {
    cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
  };

  /* ================= ÇİZİM ================= */
  var BASE_PALETTES = {
    topo:  { ocean: '#0A1016', ocean2: '#0E1722', land: '#17222D', landHover: '#1F2F3E', border: '#2A3B4C', grid: 'rgba(92,130,165,0.13)' },
    uydu:  { ocean: '#070D14', ocean2: '#0B1624', land: '#1B2820', landHover: '#26392D', border: 'rgba(180,210,195,0.22)', grid: 'rgba(140,180,200,0.11)' },
    radar: { ocean: '#07110F', ocean2: '#0B1B18', land: '#102420', landHover: '#17342E', border: 'rgba(52,211,153,0.28)', grid: 'rgba(52,211,153,0.14)' },
    ir:    { ocean: '#0B0D11', ocean2: '#12151C', land: '#1D2027', landHover: '#282C36', border: 'rgba(200,205,215,0.24)', grid: 'rgba(200,205,215,0.10)' },
  };

  WorldMap.prototype.render = function () {
    var ctx = this.ctx, w = this.w, h = this.h, dpr = this.dpr;
    if (!w || !h) return;
    var p = this._proj();
    var pal = BASE_PALETTES[this.base] || BASE_PALETTES.topo;
    var nowMs = performance.now() - this._t0;
    this.hits = [];

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Arka plan / okyanus
    var bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, pal.ocean2);
    bg.addColorStop(1, pal.ocean);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (this.mode === 'globe') this._drawGlobeBase(ctx, p, pal);
    else this._drawFlatBase(ctx, p, pal);

    // Radar tarama huzmesi
    if (this.base === 'radar') this._drawRadarSweep(ctx, w, h, nowMs);

    // Gece/gündüz terminatörü
    if (this.layers.terminator) this._drawTerminator(ctx, p);

    // Kızılötesi ısıl alanlar
    if (this.base === 'ir') this._drawThermalGlow(ctx, p);

    // GPS/RF Parazit altıgen ızgarası
    if (this.layers.jamming) this._drawJamming(ctx, p, nowMs);

    // Çelişki köprüleri
    if (this.layers.bridges) this._drawContradictionBridges(ctx, p, nowMs);

    // Gerilim / Risk İndeksi baloncukları
    if (this.layers.risk) this._drawRiskBubbles(ctx, p, nowMs);

    // Çift kodlamalı olay/küme işaretçileri
    this._drawClusters(ctx, p, nowMs);

    // Ölçek çubuğu + projeksiyon HUD
    this._drawHUD(ctx, p);
  };

  WorldMap.prototype._drawFlatBase = function (ctx, p, pal) {
    var dpr = this.dpr;
    // Graticule (enlem/boylam ızgarası)
    var step = this.view.zoom > 5 ? 5 : this.view.zoom > 2.4 ? 10 : 15;
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (var lon = -180; lon <= 180; lon += step) {
      var x = p.project(lon, 0)[0];
      if (x >= -20 && x <= this.w + 20) { ctx.moveTo(x, 0); ctx.lineTo(x, this.h); }
    }
    for (var lat = -75; lat <= 75; lat += step) {
      var y = p.project(0, lat)[1];
      if (y >= -20 && y <= this.h + 20) { ctx.moveTo(0, y); ctx.lineTo(this.w, y); }
    }
    ctx.stroke();

    // Ülkeler (-1, 0, +1 dünya sarımı)
    var tex = (this.base === 'topo' || this.base === 'uydu' || this.base === 'ir') ? geo.texture(this.base) : null;
    for (var copy = -1; copy <= 1; copy++) {
      var m = p.matrix(dpr, copy);
      ctx.save();
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.fillStyle = pal.land;
      ctx.fill(this.landPath);

      if (tex) {
        ctx.save();
        ctx.clip(this.landPath);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var pat = ctx.createPattern(tex, 'repeat');
        ctx.globalAlpha = this.base === 'uydu' ? 0.52 : this.base === 'ir' ? 0.45 : 0.35;
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, this.w, this.h);
        ctx.restore();
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      }

      // Üzerine gelinen ülke vurgusu
      if (this.hoverCountry) {
        var idx = this.countries.indexOf(this.hoverCountry);
        if (idx >= 0) {
          ctx.fillStyle = pal.landHover;
          ctx.fill(this.countryPaths[idx]);
        }
      }

      ctx.strokeStyle = pal.border;
      ctx.lineWidth = Math.max(0.55 / p.s, 0.0012);
      ctx.stroke(this.landPath);
      ctx.restore();
    }

    // Ülke etiketleri (büyük ülkeler veya yakınlaştırılmış görünüm)
    if (this.layers.labels) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var minArea = this.view.zoom > 5 ? 6 : this.view.zoom > 2.6 ? 24 : 90;
      for (var i = 0; i < this.countries.length; i++) {
        var c = this.countries[i];
        if (c.area < minArea && c.id !== '792' && c.id !== '196' && c.id !== '422' && c.id !== '376') continue;
        if (c.id === '010') continue;
        var cl = (c.bbox[0] + c.bbox[2]) / 2, ca = (c.bbox[1] + c.bbox[3]) / 2;
        if (c.id === '643') { cl = 92; ca = 61; } // Rusya merkezi
        if (c.id === '840') { cl = -98; ca = 39; }
        var pt = p.project(cl, ca);
        if (pt[0] < 10 || pt[0] > this.w - 10 || pt[1] < 10 || pt[1] > this.h - 10) continue;
        ctx.fillStyle = c === this.hoverCountry ? 'rgba(226,238,248,0.85)' : 'rgba(148,175,198,0.34)';
        ctx.fillText(c.tr.toLocaleUpperCase('tr-TR'), pt[0], pt[1]);
      }
    }
  };

  WorldMap.prototype._drawGlobeBase = function (ctx, p, pal) {
    // Atmosfer halesi
    var halo = ctx.createRadialGradient(p.cx, p.cy, p.R * 0.85, p.cx, p.cy, p.R * 1.18);
    halo.addColorStop(0, 'rgba(34, 211, 238, 0.14)');
    halo.addColorStop(0.6, 'rgba(34, 211, 238, 0.04)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(p.cx, p.cy, p.R * 1.18, 0, Math.PI * 2); ctx.fill();

    // Küre diski
    ctx.save();
    ctx.beginPath(); ctx.arc(p.cx, p.cy, p.R, 0, Math.PI * 2); ctx.clip();
    var g = ctx.createRadialGradient(p.cx - p.R * 0.25, p.cy - p.R * 0.25, p.R * 0.1, p.cx, p.cy, p.R);
    g.addColorStop(0, pal.ocean2);
    g.addColorStop(1, '#060A0E');
    ctx.fillStyle = g;
    ctx.fillRect(p.cx - p.R, p.cy - p.R, p.R * 2, p.R * 2);

    // Enlem/boylam ızgarası
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.7;
    for (var lon = -180; lon < 180; lon += 20) {
      ctx.beginPath();
      var started = false;
      for (var lat = -80; lat <= 80; lat += 4) {
        var pt = p.project(lon, lat);
        if (pt[2]) { if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; } else ctx.lineTo(pt[0], pt[1]); } else started = false;
      }
      ctx.stroke();
    }
    for (lat = -60; lat <= 60; lat += 20) {
      ctx.beginPath(); started = false;
      for (lon = -180; lon <= 180; lon += 4) {
        pt = p.project(lon, lat);
        if (pt[2]) { if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; } else ctx.lineTo(pt[0], pt[1]); } else started = false;
      }
      ctx.stroke();
    }

    // Ülkeler
    ctx.fillStyle = pal.land;
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 0.75;
    for (var i = 0; i < this.countries.length; i++) {
      var c = this.countries[i];
      var isHover = c === this.hoverCountry;
      ctx.beginPath();
      var anyVis = false;
      for (var k = 0; k < c.polys.length; k++) {
        var ring = c.polys[k][0];
        var visInRing = 0;
        for (var j = 0; j < ring.length; j += 2) {
          var q = p.project(ring[j], ring[j + 1]);
          if (q[2]) visInRing++;
          if (j === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
        }
        if (visInRing) { ctx.closePath(); anyVis = true; }
      }
      if (anyVis) {
        ctx.fillStyle = isHover ? pal.landHover : pal.land;
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    // Küre kenarlığı
    ctx.strokeStyle = 'rgba(79, 209, 232, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.cx, p.cy, p.R, 0, Math.PI * 2); ctx.stroke();
  };

  WorldMap.prototype._drawRadarSweep = function (ctx, w, h, nowMs) {
    var cx = w * 0.5, cy = h * 0.5, R = Math.min(w, h) * 0.46;
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.16)';
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75, 1].forEach(function (f) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();

    var ang = (nowMs / 3600) * Math.PI * 2;
    for (var i = 0; i < 16; i++) {
      var a0 = ang - i * 0.045, a1 = a0 + 0.05;
      ctx.fillStyle = 'rgba(52, 211, 153, ' + ((16 - i) / 16 * 0.11).toFixed(3) + ')';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); ctx.stroke();
    ctx.restore();
  };

  WorldMap.prototype._drawTerminator = function (ctx, p) {
    var term = geo.terminator(this.data.now || Date.now());
    ctx.save();
    ctx.fillStyle = 'rgba(4, 8, 14, 0.42)';
    ctx.beginPath();
    if (this.mode === 'globe') {
      ctx.arc(p.cx, p.cy, p.R, 0, Math.PI * 2); ctx.clip();
    }
    term.pts.forEach(function (pt, idx) {
      var s = p.project(pt[0], pt[1]);
      if (idx === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
    });
    if (this.mode === 'flat') {
      var edgeY = term.darkPole > 0 ? 0 : this.h;
      ctx.lineTo(p.project(180, term.pts[term.pts.length - 1][1])[0], edgeY);
      ctx.lineTo(p.project(-180, term.pts[0][1])[0], edgeY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  WorldMap.prototype._drawThermalGlow = function (ctx, p) {
    var self = this;
    (this.data.view || []).forEach(function (v) {
      var cl = v.cluster; if (cl.lat == null) return;
      var pt = p.project(cl.lon, cl.lat); if (!pt[2]) return;
      var rad = 22 + v.eval.severity * 10;
      var g = ctx.createRadialGradient(pt[0], pt[1], 2, pt[0], pt[1], rad);
      if (v.eval.severity >= 4) {
        g.addColorStop(0, 'rgba(255, 240, 170, 0.85)');
        g.addColorStop(0.35, 'rgba(239, 68, 68, 0.55)');
        g.addColorStop(0.7, 'rgba(180, 40, 120, 0.22)');
      } else {
        g.addColorStop(0, 'rgba(251, 191, 36, 0.65)');
        g.addColorStop(0.5, 'rgba(234, 88, 12, 0.24)');
      }
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(pt[0], pt[1], rad, 0, Math.PI * 2); ctx.fill();
    });
  };

  /* ---------- GPS/RF Parazit altıgen ızgaraları ---------- */
  function hexPath(ctx, cx, cy, r) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) {
      var a = (Math.PI / 3) * i - Math.PI / 6;
      var x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  WorldMap.prototype._drawJamming = function (ctx, p, nowMs) {
    var pulse = 0.78 + 0.22 * Math.sin(nowMs / 750);
    (this.data.jamming || []).forEach(function (j) {
      var pt = p.project(j.lon, j.lat); if (!pt[2]) return;
      var rPx = util.clamp(j.rKm / p.kmPerPx(j.lat), 14, 150);
      var hexR = util.clamp(rPx / 2.6, 8, 22);
      var dx = hexR * Math.sqrt(3), dy = hexR * 1.5;
      var rings = [
        [0, 0], [1, 0], [-1, 0], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1],
      ];
      rings.forEach(function (off, idx) {
        var hx = pt[0] + off[0] * dx, hy = pt[1] + off[1] * dy;
        var intense = idx === 0 ? j.level : j.level * 0.58;
        hexPath(ctx, hx, hy, hexR - 1.2);
        var high = intense > 0.65;
        ctx.fillStyle = high ? 'rgba(239, 68, 68, ' + (0.16 * intense * pulse).toFixed(3) + ')' : 'rgba(245, 158, 11, ' + (0.14 * intense * pulse).toFixed(3) + ')';
        ctx.fill();
        ctx.strokeStyle = high ? 'rgba(239, 68, 68, ' + (0.68 * pulse).toFixed(2) + ')' : 'rgba(197, 140, 255, ' + (0.52 * pulse).toFixed(2) + ')';
        ctx.lineWidth = idx === 0 ? 1.3 : 0.9;
        ctx.stroke();
      });
      if (rPx > 22) {
        ctx.font = '600 8.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = 'rgba(248, 180, 180, 0.85)';
        ctx.textAlign = 'center';
        ctx.fillText(j.label + ' ' + Math.round(j.level * 100) + '%', pt[0], pt[1] + hexR * 2.25);
      }
    });
  };

  /* ---------- Çelişki köprüleri ---------- */
  WorldMap.prototype._drawContradictionBridges = function (ctx, p, nowMs) {
    var self = this, dashOff = -(nowMs / 50) % 16;
    (this.data.view || []).forEach(function (v) {
      if (!v.eval.contradictions.length) return;
      var cl = v.cluster; if (cl.lat == null) return;
      var cPt = p.project(cl.lon, cl.lat); if (!cPt[2]) return;
      var repById = {}; v.reports.forEach(function (r) { repById[r.id] = r; });
      // En fazla 2 belirgin çelişki yayı çiz (görsel karmaşayı önle)
      var drawn = 0;
      v.eval.contradictions.slice(0, 2).forEach(function (co, idx) {
        var ra = repById[co.a], rb = repById[co.b];
        if (!ra || !rb) return;
        var pa = p.project(ra.lon != null ? ra.lon : cl.lon, ra.lat != null ? ra.lat : cl.lat);
        var pb = p.project(rb.lon != null ? rb.lon : cl.lon, rb.lat != null ? rb.lat : cl.lat);
        if (!pa[2] || !pb[2]) return;
        // Eğer iki rapor çok yakınsa küçük bir çelişki yayı oluştur (görünür köprü)
        var dist = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
        var x1 = pa[0], y1 = pa[1], x2 = pb[0], y2 = pb[1];
        if (dist < 24) {
          var ang = idx * 1.4 + 0.5;
          x1 = cPt[0] - Math.cos(ang) * 26; y1 = cPt[1] - Math.sin(ang) * 16;
          x2 = cPt[0] + Math.cos(ang) * 26; y2 = cPt[1] + Math.sin(ang) * 16;
        }
        var mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - 22;
        ctx.save();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.lineDashOffset = dashOff;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
        ctx.setLineDash([]);
        // Uç noktalar
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath(); ctx.arc(x1, y1, 3, 0, Math.PI * 2); ctx.arc(x2, y2, 3, 0, Math.PI * 2); ctx.fill();
        if (drawn === 0 && self.w >= 380 && (cl.id === self.selectedId || (self.hoverItem && self.hoverItem.id === cl.id))) {
          ctx.fillStyle = 'rgba(24, 18, 8, 0.88)';
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1;
          var lbl = '⚡ ÇELİŞKİ';
          ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
          var tw = ctx.measureText(lbl).width + 10;
          ctx.beginPath(); ctx.roundRect(mx - tw / 2, my - 8, tw, 15, 3); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#FBBF24'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(lbl, mx, my);
        }
        ctx.restore();
        drawn++;
      });
    });
  };

  /* ---------- Gerilim / Risk İndeksi baloncukları ---------- */
  WorldMap.prototype._drawRiskBubbles = function (ctx, p, nowMs) {
    var self = this, pulse = 0.5 + 0.5 * Math.sin(nowMs / 650);
    (this.data.regions || []).forEach(function (r) {
      var pt = p.project(r.lon, r.lat); if (!pt[2]) return;
      if (pt[0] < -30 || pt[0] > self.w + 30 || pt[1] < -30 || pt[1] > self.h + 30) return;
      var score = self.data.riskFn ? self.data.riskFn(r.id) : r.series[6];
      var col = score >= 75 ? '#EF4444' : score >= 60 ? '#F59E0B' : score >= 45 ? '#EAB308' : '#22D3EE';
      var rad = self.w < 360 ? 11 : (score >= 75 ? 16 : 14);
      var isHov = self.hoverItem && self.hoverItem.type === 'region' && self.hoverItem.id === r.id;
      // Dış halka
      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.25 + 0.25 * pulse;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(pt[0], pt[1], rad + 4 + (score >= 75 ? pulse * 5 : 0), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;

      // Daire
      ctx.fillStyle = 'rgba(12, 18, 24, 0.88)';
      ctx.beginPath(); ctx.arc(pt[0], pt[1], rad, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Sayı
      ctx.font = '700 ' + (self.w < 360 ? '9px' : '10.5px') + ' "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = '#F3F7FB';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(score), pt[0], pt[1] + 0.5);

      // Alt etiket (çakışmayı önlemek için yalnızca yüksek yakınlaştırmada veya üzerine gelince)
      if (self.w >= 380 && (self.view.zoom >= 4.4 || isHov)) {
        ctx.font = '600 8.5px "Inter", system-ui, sans-serif';
        ctx.fillStyle = 'rgba(214, 226, 238, 0.9)';
        ctx.fillText(r.name, pt[0], pt[1] + rad + 10);
      }
      ctx.restore();
      self.hits.push({ type: 'region', id: r.id, x: pt[0], y: pt[1], r: rad + 4, label: r.name + ' · Risk ' + score });
    });
  };

  /* ---------- Çift kodlamalı şekil çizici ---------- */
  function drawShape(ctx, shape, x, y, r) {
    ctx.beginPath();
    if (shape === 'triangle') { // HUMINT
      ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.05, y + r * 0.85); ctx.lineTo(x - r * 1.05, y + r * 0.85); ctx.closePath();
    } else if (shape === 'square') { // IMINT
      ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    } else if (shape === 'diamond') { // RF/İz
      ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 1.1, y); ctx.lineTo(x, y + r * 1.15); ctx.lineTo(x - r * 1.1, y); ctx.closePath();
    } else { // OSINT: circle
      ctx.arc(x, y, r * 0.92, 0, Math.PI * 2);
    }
  }

  WorldMap.prototype._drawClusters = function (ctx, p, nowMs) {
    var self = this, pulse = 0.5 + 0.5 * Math.sin(nowMs / 420);
    // Önce normal, en son seçili çizilsin
    var list = (this.data.view || []).slice().sort(function (a, b) {
      return (a.cluster.id === self.selectedId ? 1 : 0) - (b.cluster.id === self.selectedId ? 1 : 0);
    });

    list.forEach(function (v) {
      var cl = v.cluster; if (cl.lat == null) return;
      var pt = p.project(cl.lon, cl.lat); if (!pt[2]) return;
      if (pt[0] < -24 || pt[0] > self.w + 24 || pt[1] < -24 || pt[1] > self.h + 24) return;

      // Baskın kaynak türü (şekil + renk çift kodlaması)
      var dominant = 'OSINT', maxN = -1;
      Object.keys(v.eval.kinds).forEach(function (k) { if (v.eval.kinds[k].n > maxN) { maxN = v.eval.kinds[k].n; dominant = k; } });
      var meta = schema.KINDS[dominant] || schema.KINDS.OSINT;
      var isSel = cl.id === self.selectedId;
      var isHov = self.hoverItem && self.hoverItem.type === 'cluster' && self.hoverItem.id === cl.id;
      var r = isSel ? 9.5 : isHov ? 8.5 : 7;

      // Durum halkası (yüksek kontrastlı uyarı)
      var ringCol = cl.status === 'DOGRULANDI' ? '#22D3EE' : cl.status === 'CELISKILI' ? '#F59E0B' : v.eval.severity >= 5 ? '#EF4444' : null;
      if (ringCol || isSel) {
        ctx.save();
        ctx.strokeStyle = isSel ? '#FFFFFF' : ringCol;
        ctx.lineWidth = isSel ? 2.2 : 1.5;
        ctx.globalAlpha = v.eval.severity >= 5 || cl.status === 'CELISKILI' ? 0.55 + 0.45 * pulse : 0.85;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], r + (isSel ? 6 : 4.5 + (v.eval.severity >= 5 ? pulse * 3 : 0)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Şekil (HUMINT üçgen, IMINT kare, OSINT daire, RF elmas)
      ctx.save();
      drawShape(ctx, meta.shape, pt[0], pt[1], r);
      ctx.fillStyle = meta.color;
      ctx.fill();
      ctx.strokeStyle = '#0B1015';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Rapor sayısı rozeti (>1 ise)
      if (v.reports.length > 1) {
        ctx.fillStyle = '#0E1318';
        ctx.strokeStyle = ringCol || meta.color;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(pt[0] + r + 1, pt[1] - r, 6.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.font = '700 8px "JetBrains Mono", ui-monospace, monospace';
        ctx.fillStyle = '#F3F7FB'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(v.reports.length), pt[0] + r + 1, pt[1] - r + 0.5);
      }

      // Seçili veya üzerine gelinen olayın etiket etiketi
      if (isSel || isHov) {
        var tag = cl.id.toUpperCase() + ' · ' + v.eval.code + ' · ' + (cl.title.length > 34 ? cl.title.slice(0, 33) + '…' : cl.title);
        ctx.font = '600 10px "Inter", system-ui, sans-serif';
        var tw = ctx.measureText(tag).width + 14;
        var bx = util.clamp(pt[0] - tw / 2, 8, self.w - tw - 8);
        var by = pt[1] - r - 28;
        if (by < 8) by = pt[1] + r + 10;
        ctx.fillStyle = 'rgba(11, 16, 21, 0.94)';
        ctx.strokeStyle = ringCol || '#4FD1E8';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx, by, tw, 20, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#EDF3F8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + 7, by + 10);
      }
      ctx.restore();

      self.hits.push({ type: 'cluster', id: cl.id, x: pt[0], y: pt[1], r: r + 7, label: cl.title });
    });
  };

  WorldMap.prototype._drawHUD = function (ctx, p) {
    // Ölçek çubuğu (sol alt)
    var kmPx = p.kmPerPx(this.view.lat);
    var nice = [5, 10, 25, 50, 100, 250, 500, 1000, 2000];
    var km = nice[0];
    for (var i = 0; i < nice.length; i++) if (nice[i] / kmPx <= 110) km = nice[i];
    var px = Math.max(28, Math.round(km / kmPx));
    var x = 14, y = this.h - 14;
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 208, 226, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 4); ctx.stroke();
    ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = 'rgba(186, 208, 226, 0.85)';
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(km + ' km', x + px + 6, y + 1);

    // İmleç koordinatı + ülke (dar mini-haritalarda ölçek çubuğuyla çakışmasın)
    if (this.w >= 360) {
      var info = this.cursorGeo ? util.dms(this.cursorGeo[1], this.cursorGeo[0]) + (this.hoverCountry ? ' · ' + this.hoverCountry.tr : '') : util.dms(this.view.lat, this.view.lon) + ' · MERKEZ';
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(186, 208, 226, 0.78)';
      ctx.fillText(info, this.w - 14, y + 1);
    }
    ctx.restore();
  };

  HI.WorldMap = WorldMap;
  HI.drawShape = drawShape;
})(typeof globalThis !== 'undefined' ? globalThis : this);
