/* HAREKÂT-İZ — Yerel-önce (offline-first) depo
 * IndexedDB (tarayıcı) veya bellek (Node/test/gömülü önizleme).
 * Nesne depoları: sources · reports · clusters · audit · kv
 * Denetim izi: her kayıt bir önceki kaydın SHA-256 özetini içerir (hash zinciri) → kurcalama tespit edilir.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util;
  var DB_NAME = 'harekat-iz', DB_VER = 1, STORES = ['sources', 'reports', 'clusters', 'audit', 'kv'];

  function Store(opts) {
    opts = opts || {};
    this.memory = opts.memory || typeof indexedDB === 'undefined';
    this.db = null; this.mem = {}; STORES.forEach(function (s) { this.mem[s] = {}; }, this);
    this.audit = []; this.dirty = { reports: {}, clusters: {}, sources: {} };
    this.actor = opts.actor || 'Analist-07';
  }

  Store.prototype.open = function () {
    var self = this;
    if (this.memory) return Promise.resolve(this);
    return new Promise(function (resolve) {
      var done = false;
      function finish(fallback) {
        if (done) return; done = true;
        if (fallback) { console.warn('[depo] IndexedDB kullanılamadı, bellek moduna geçiliyor'); self.memory = true; }
        resolve(self);
      }
      var timer = setTimeout(function () { finish(true); }, 2500);
      try {
        var req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = function () {
          var db = req.result;
          STORES.forEach(function (s) {
            if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: s === 'kv' ? 'k' : s === 'audit' ? 'seq' : 'id' });
          });
        };
        req.onsuccess = function () { clearTimeout(timer); self.db = req.result; finish(false); };
        req.onerror = function () { clearTimeout(timer); finish(true); };
        req.onblocked = function () { clearTimeout(timer); finish(true); };
      } catch (_) {
        clearTimeout(timer); finish(true);
      }
    });
  };

  Store.prototype._tx = function (store, mode, fn) {
    var self = this;
    if (this.memory || !this.db) return Promise.resolve(fn(null));
    return new Promise(function (resolve, reject) {
      try {
        var tx = self.db.transaction(store, mode), os = tx.objectStore(store), req = fn(os), val;
        if (req && typeof req === 'object' && 'onsuccess' in req) {
          req.onsuccess = function () { val = req.result; };
        }
        tx.oncomplete = function () { resolve(req && 'onsuccess' in req ? val : req); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB tx error')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB tx aborted')); };
      } catch (e) {
        reject(e);
      }
    });
  };

  Store.prototype.putMany = function (store, items) {
    var self = this;
    if (!items || !items.length) return Promise.resolve();
    if (this.memory || !this.db) { items.forEach(function (it) { self.mem[store][it.id || it.k || it.seq] = it; }); return Promise.resolve(); }
    return this._tx(store, 'readwrite', function (os) { items.forEach(function (it) { os.put(it); }); });
  };

  Store.prototype.getAll = function (store) {
    var self = this;
    if (this.memory || !this.db) return Promise.resolve(Object.keys(this.mem[store]).map(function (k) { return self.mem[store][k]; }));
    return this._tx(store, 'readonly', function (os) { return os.getAll(); }).then(function (arr) { return Array.isArray(arr) ? arr : []; });
  };

  Store.prototype.kvGet = function (k, dflt) {
    var self = this;
    if (this.memory || !this.db) return Promise.resolve(this.mem.kv[k] ? this.mem.kv[k].v : dflt);
    return this._tx('kv', 'readonly', function (os) { return os.get(k); }).then(function (r) { return r && 'v' in r ? r.v : dflt; }).catch(function () { return dflt; });
  };

  Store.prototype.kvSet = function (k, v) { return this.putMany('kv', [{ k: k, v: v }]); };

  Store.prototype.clear = function () {
    var self = this; this.audit = [];
    if (this.memory || !this.db) { STORES.forEach(function (s) { self.mem[s] = {}; }); return Promise.resolve(); }
    return Promise.all(STORES.map(function (s) { return self._tx(s, 'readwrite', function (os) { os.clear(); }); }));
  };

  /* ---------- Motor kalıcılığı ---------- */
  function serReport(r) {
    if (!r) return null;
    var o = Object.assign({}, r);
    if (r.sig) o.sig = Object.assign({}, r.sig, { minhash: Array.from(r.sig.minhash || []) });
    return o;
  }

  Store.prototype.track = function (engine) {
    var d = this.dirty;
    engine.bus.on('report', function (e) { d.reports[e.report.id] = 1; d.clusters[e.cluster.id] = 1; d.sources[e.report.sourceId] = 1; });
    engine.bus.on('cluster', function (c) { d.clusters[c.id] = 1; });
  };

  Store.prototype.flush = function (engine) {
    var d = this.dirty, self = this;
    var reps = Object.keys(d.reports).map(function (id) { return serReport(engine.reports[id]); }).filter(Boolean);
    var cls = Object.keys(d.clusters).map(function (id) { return engine.clusters[id]; }).filter(Boolean);
    var srcs = Object.keys(engine.sources).map(function (id) { return engine.sources[id]; }).filter(Boolean);
    this.dirty = { reports: {}, clusters: {}, sources: {} };
    return Promise.all([
      this.putMany('reports', reps), this.putMany('clusters', cls), this.putMany('sources', srcs),
      this.kvSet('engine', { order: engine.order, stats: engine.stats, seq: engine.seq, savedAt: Date.now() }),
    ]).then(function () { return reps.length + cls.length; }).catch(function (e) { console.warn('[depo] yazma hatası', e); self.dirty = d; });
  };

  Store.prototype.hydrate = function (engine, seed) {
    var self = this;
    return Promise.all([this.getAll('sources'), this.getAll('reports'), this.getAll('clusters'), this.kvGet('engine', null), this.getAll('audit'), this.kvGet('snapshots', [])]).then(function (res) {
      var srcs = res[0], reps = res[1], cls = res[2], meta = res[3], audits = res[4], snaps = res[5];
      if (!meta || !Array.isArray(meta.order) || !meta.order.length || !reps.length || !cls.length) return false;
      var clMap = {}, repMap = {};
      cls.forEach(function (c) { if (c && c.id) clMap[c.id] = c; });
      reps.forEach(function (r) { if (r && r.id) repMap[r.id] = r; });
      // Bütünlük kontrolü: eksik küme veya rapor varsa temiz senaryoya dön
      var validOrder = meta.order.filter(function (cid) {
        var c = clMap[cid];
        return c && Array.isArray(c.reportIds) && c.reportIds.length && c.reportIds.every(function (rid) { return !!repMap[rid]; });
      });
      if (!validOrder.length) return false;

      seed.REGIONS.forEach(function (r) { engine.addRegion(r); });
      srcs.forEach(function (s) { if (s && s.id) engine.sources[s.id] = s; });
      reps.sort(function (a, b) { return (a.ingestedAt || 0) - (b.ingestedAt || 0); }).forEach(function (r) {
        engine.reports[r.id] = r;
        if (r.sig && r.sig.minhash) engine.index.add(r.id, r.sig);
      });
      validOrder.forEach(function (cid) { engine.clusters[cid] = clMap[cid]; });
      engine.order = validOrder;
      engine.stats = meta.stats || engine.stats;
      engine.seq = meta.seq || reps.length;
      self.audit = audits.sort(function (a, b) { return a.seq - b.seq; });
      self._snaps = Array.isArray(snaps) ? snaps : [];
      return true;
    }).catch(function (e) {
      console.warn('[depo] hydrate hatası, senaryo yeniden yüklenecek:', e);
      return false;
    });
  };

  /* ---------- Denetim izi (hash zinciri) ---------- */
  Store.prototype.appendAudit = function (action, target, detail, actor) {
    var prev = this.audit.length ? this.audit[this.audit.length - 1].hash : '0'.repeat(64);
    var e = { seq: this.audit.length + 1, ts: Date.now(), actor: actor || this.actor, action: action, target: target || '', detail: detail || '', prev: prev };
    e.hash = util.sha256([e.seq, e.ts, e.actor, e.action, e.target, JSON.stringify(e.detail), e.prev].join('|'));
    this.audit.push(e); this.putMany('audit', [e]).catch(function () {});
    return e;
  };
  Store.prototype.verifyAudit = function () {
    var prev = '0'.repeat(64);
    for (var i = 0; i < this.audit.length; i++) {
      var e = this.audit[i];
      var h = util.sha256([e.seq, e.ts, e.actor, e.action, e.target, JSON.stringify(e.detail), e.prev].join('|'));
      if (e.prev !== prev || h !== e.hash) return { ok: false, brokenAt: e.seq };
      prev = e.hash;
    }
    return { ok: true, length: this.audit.length, head: prev };
  };

  /* ---------- Anlık görüntü (snapshot) ---------- */
  Store.prototype.snapshot = function (engine, label, t) {
    var view = engine.viewAt(t);
    var digest = view.map(function (v) { return [v.cluster.id, v.cluster.status, v.eval.code, v.reports.map(function (r) { return r.id; }).join(',')].join(':'); }).join('|');
    var snap = { id: util.uid('snp'), ts: Date.now(), at: t || Date.now(), label: label || 'Anlık görüntü', clusters: view.length, reports: view.reduce(function (s, v) { return s + v.reports.length; }, 0), hash: util.sha256(digest) };
    var list = (this._snaps = this._snaps || []); list.unshift(snap);
    this.kvSet('snapshots', list.slice(0, 50)).catch(function () {});
    this.appendAudit('SNAPSHOT', snap.id, { hash: snap.hash.slice(0, 16), label: snap.label });
    return snap;
  };

  HI.Store = Store;
  if (typeof module !== 'undefined') module.exports = Store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
