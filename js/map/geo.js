/* HAREKÂT-İZ — Harita çekirdeği: TopoJSON'suz yerel dünya verisi çözücü, projeksiyonlar ve prosedürel dokular */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var RAD = Math.PI / 180, DEG = 180 / Math.PI, MAXLAT = 82;

  /* ---------- Dünya verisini çöz (0.01° delta tamsayı → Float32Array halkalar) ---------- */
  function decodeWorld(W) {
    var q = W.q || 100;
    return W.countries.map(function (c) {
      var polys = c.p.map(function (poly) {
        return poly.map(function (enc) {
          var out = new Float32Array(enc.length), x = 0, y = 0;
          for (var i = 0; i < enc.length; i += 2) { x += enc[i]; y += enc[i + 1]; out[i] = x / q; out[i + 1] = y / q; }
          return out;
        });
      });
      return { id: c.id, name: c.n, tr: c.tr, bbox: c.b, polys: polys, area: (c.b[2] - c.b[0]) * (c.b[3] - c.b[1]) };
    });
  }

  function pointInRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      var xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function countryAt(countries, lon, lat) {
    for (var k = 0; k < countries.length; k++) {
      var c = countries[k], b = c.bbox;
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      for (var p = 0; p < c.polys.length; p++) {
        if (pointInRing(lon, lat, c.polys[p][0])) {
          var hole = false; for (var h = 1; h < c.polys[p].length; h++) if (pointInRing(lon, lat, c.polys[p][h])) hole = true;
          if (!hole) return c;
        }
      }
    }
    return null;
  }

  /* ---------- Projeksiyonlar ---------- */
  // Web-Mercator birim uzayı: x = λ (rad), y = ln(tan(π/4 + φ/2))
  function mercY(lat) { lat = Math.max(-MAXLAT, Math.min(MAXLAT, lat)); return Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)); }
  function mercLat(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * DEG; }

  function Flat(w, h, view) { // view: {lon, lat, zoom}
    this.type = 'flat'; this.w = w; this.h = h;
    this.s = (view.zoom * w) / (2 * Math.PI); this.x0 = view.lon * RAD; this.y0 = mercY(view.lat);
    this.worldW = 2 * Math.PI * this.s;
  }
  Flat.prototype.project = function (lon, lat) { return [(lon * RAD - this.x0) * this.s + this.w / 2, (this.y0 - mercY(lat)) * this.s + this.h / 2, true]; };
  Flat.prototype.invert = function (x, y) { var lon = ((x - this.w / 2) / this.s + this.x0) * DEG; lon = ((((lon + 180) % 360) + 360) % 360) - 180; return [lon, mercLat(this.y0 - (y - this.h / 2) / this.s)]; };
  /** birim uzaydan ekrana dönüşüm matrisi (Path2D önbelleği için) */
  Flat.prototype.matrix = function (dpr, copy) { var s = this.s * dpr; return [s, 0, 0, -s, (this.w / 2 - this.x0 * this.s + copy * this.worldW) * dpr, (this.h / 2 + this.y0 * this.s) * dpr]; };
  Flat.prototype.kmPerPx = function (lat) { return (6371 * Math.cos(lat * RAD)) / this.s; };

  function Globe(w, h, view) { // view: {lon, lat, zoom}
    this.type = 'globe'; this.w = w; this.h = h;
    this.R = Math.min(w, h) * 0.42 * view.zoom; this.l0 = view.lon * RAD; this.p0 = view.lat * RAD;
    this.sp0 = Math.sin(this.p0); this.cp0 = Math.cos(this.p0); this.cx = w / 2; this.cy = h / 2;
  }
  Globe.prototype.project = function (lon, lat) {
    var l = lon * RAD - this.l0, p = lat * RAD, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l);
    var cosc = this.sp0 * sp + this.cp0 * cp * cl;
    var x = this.R * cp * Math.sin(l), y = this.R * (this.cp0 * sp - this.sp0 * cp * cl);
    if (cosc < 0) { var n = Math.sqrt(x * x + y * y) || 1; x = (x / n) * this.R; y = (y / n) * this.R; } // ufuk çizgisine sıkıştır
    return [this.cx + x, this.cy - y, cosc >= 0];
  };
  Globe.prototype.invert = function (sx, sy) {
    var x = sx - this.cx, y = this.cy - sy, rho = Math.sqrt(x * x + y * y);
    if (rho > this.R) return null; if (rho < 1e-9) return [this.l0 * DEG, this.p0 * DEG];
    var c = Math.asin(rho / this.R), sc = Math.sin(c), cc = Math.cos(c);
    var lat = Math.asin(cc * this.sp0 + (y * sc * this.cp0) / rho);
    var lon = this.l0 + Math.atan2(x * sc, rho * cc * this.cp0 - y * sc * this.sp0);
    return [((((lon * DEG + 180) % 360) + 360) % 360) - 180, lat * DEG];
  };
  Globe.prototype.kmPerPx = function () { return 6371 / this.R; };

  /* ---------- Prosedürel dokular (ağ gerektirmez) ---------- */
  function valueNoise(size, period, seed) {
    var r = HI.util.rng(seed), grid = new Float32Array(period * period);
    for (var i = 0; i < grid.length; i++) grid[i] = r();
    var out = new Float32Array(size * size);
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var fx = (x / size) * period, fy = (y / size) * period, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      var a = grid[(y0 % period) * period + (x0 % period)], b = grid[(y0 % period) * period + ((x0 + 1) % period)];
      var c = grid[((y0 + 1) % period) * period + (x0 % period)], d = grid[((y0 + 1) % period) * period + ((x0 + 1) % period)];
      out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    }
    return out;
  }
  function fbm(size, seed, octaves) {
    var acc = new Float32Array(size * size), amp = 1, tot = 0;
    for (var o = 0; o < octaves; o++) { var n = valueNoise(size, 4 << o, seed + o * 31); for (var i = 0; i < acc.length; i++) acc[i] += n[i] * amp; tot += amp; amp *= 0.52; }
    for (i = 0; i < acc.length; i++) acc[i] /= tot;
    return acc;
  }
  var texCache = {};
  function texture(kind) {
    if (texCache[kind]) return texCache[kind];
    if (typeof document === 'undefined') return null;
    var size = 256, cv = document.createElement('canvas'); cv.width = cv.height = size;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(size, size), h = fbm(size, kind === 'topo' ? 11 : kind === 'uydu' ? 23 : 37, 6);
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var i = y * size + x, v = h[i], k = i * 4;
      if (kind === 'topo') { // tepe gölgelemesi (kuzeybatı ışık)
        var dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)], dy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
        var shade = 0.5 + (-dx - dy) * 6; shade = Math.max(0, Math.min(1, shade));
        var contour = Math.abs(((v * 18) % 1) - 0.5) < 0.04 ? 1 : 0;
        img.data[k] = 60 + shade * 70 + contour * 40; img.data[k + 1] = 80 + shade * 70 + contour * 50; img.data[k + 2] = 90 + shade * 60 + contour * 40; img.data[k + 3] = 46 + contour * 50;
      } else if (kind === 'uydu') { // temsili uydu mozaiği
        var veg = h[(y * 7 % size) * size + (x * 3 % size)];
        img.data[k] = 40 + v * 70 + veg * 20; img.data[k + 1] = 44 + v * 60 + (1 - veg) * 28; img.data[k + 2] = 30 + v * 38; img.data[k + 3] = 235;
      } else { // ir — gri tonlu ısıl zemin
        var g = 30 + v * 55; img.data[k] = g; img.data[k + 1] = g; img.data[k + 2] = g + 4; img.data[k + 3] = 230;
      }
    }
    ctx.putImageData(img, 0, 0);
    texCache[kind] = cv;
    return cv;
  }

  /* ---------- Gece/gündüz sınırı (terminatör) ---------- */
  function sunPosition(ts) {
    var d = new Date(ts), start = Date.UTC(d.getUTCFullYear(), 0, 0), day = (ts - start) / 864e5;
    var decl = -23.44 * Math.cos((2 * Math.PI / 365) * (day + 10));
    var hours = d.getUTCHours() + d.getUTCMinutes() / 60;
    return { lat: decl, lon: (12 - hours) * 15 };
  }
  function terminator(ts) {
    var s = sunPosition(ts), pts = [], tanD = Math.tan(s.lat * RAD);
    for (var lon = -180; lon <= 180; lon += 3) pts.push([lon, Math.atan(-Math.cos((lon - s.lon) * RAD) / (tanD || 1e-6)) * DEG]);
    return { pts: pts, darkPole: s.lat < 0 ? 90 : -90, sun: s };
  }

  HI.geo = { decodeWorld: decodeWorld, countryAt: countryAt, pointInRing: pointInRing, Flat: Flat, Globe: Globe, mercY: mercY, mercLat: mercLat, texture: texture, terminator: terminator, sunPosition: sunPosition, RAD: RAD, DEG: DEG };
  if (typeof module !== 'undefined') module.exports = HI.geo;
})(typeof globalThis !== 'undefined' ? globalThis : this);
