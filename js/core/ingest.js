/* HAREKÂT-İZ — Alım (ingest) motoru
 * RSS / JSON Feed / düz metin bülten → normalize → tekilleştir → kümele → çapraz doğrula
 * Her rapor ve küme, şema katmanındaki dört zorunlu alanla doğrulanmadan kabul edilmez.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema, dedup = HI.dedup, scoring = HI.scoring;

  /* ================= Ayrıştırıcılar ================= */
  function tag(xml, name) { var m = new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>', 'i').exec(xml); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim() : ''; }
  function attr(xml, name, attrName) {
    var m = new RegExp('<' + name + '\\b[^>]*\\b' + attrName + '\\s*=\\s*[\\x22\\x27]([^\\x22\\x27]+)[\\x22\\x27]', 'i').exec(xml);
    return m ? m[1] : '';
  }

  /** RSS 2.0 / Atom (georss:point desteği). DOMParser gerektirmez → Node/Worker uyumlu. */
  function parseRSS(xml, sourceId) {
    var items = [], re = /<(item|entry)\b[\s\S]*?<\/\1>/gi, m;
    while ((m = re.exec(xml))) {
      var x = m[0], point = tag(x, 'georss:point').split(/\s+/);
      var date = tag(x, 'pubDate') || tag(x, 'updated') || tag(x, 'dc:date');
      var link = tag(x, 'link') || attr(x, 'link', 'href');
      var body = tag(x, 'description') || tag(x, 'summary') || tag(x, 'content');
      body = body.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      items.push({ sourceId: sourceId, title: tag(x, 'title'), body: body, ts: date ? Date.parse(date) : Date.now(), lat: point.length === 2 ? +point[0] : null, lon: point.length === 2 ? +point[1] : null, link: link });
    }
    return items;
  }

  /** JSON Feed 1.1 veya düz dizi. _geo: {lat, lon, precisionKm} uzantısı. */
  function parseJSONFeed(obj, sourceId) {
    var arr = Array.isArray(obj) ? obj : obj.items || [];
    return arr.map(function (it) {
      var g = it._geo || it.geo || {};
      return { sourceId: sourceId, title: it.title || '', body: it.content_text || it.summary || it.body || '', ts: Date.parse(it.date_published || it.ts || it.date) || Date.now(), lat: g.lat != null ? +g.lat : null, lon: g.lon != null ? +g.lon : null, precisionKm: g.precisionKm, link: it.url };
    });
  }

  /** Saha bülteni: boş satırla ayrılmış bloklar.
   *  Başlık satırı örn: "ZAMAN: 2027-01-01T14:05Z | KONUM: 36.9,38.0 | HASSASİYET: 1 | BAŞLIK: ..." */
  function parseBulletin(text, sourceId) {
    return String(text).split(/\n\s*\n/).map(function (block) {
      var lines = block.trim().split('\n'); if (!lines[0]) return null;
      var head = {}; lines[0].split('|').forEach(function (p) { var kv = p.split(':'); if (kv.length >= 2) head[kv[0].trim().toLocaleUpperCase('tr-TR')] = kv.slice(1).join(':').trim(); });
      var loc = (head['KONUM'] || '').split(',');
      return { sourceId: sourceId, title: head['BAŞLIK'] || lines[1] || lines[0], body: lines.slice(1).join(' ').trim() || lines[0], ts: Date.parse(head['ZAMAN']) || Date.now(), lat: loc.length === 2 ? +loc[0] : null, lon: loc.length === 2 ? +loc[1] : null, precisionKm: head['HASSASİYET'] ? +head['HASSASİYET'] : null };
    }).filter(Boolean);
  }

  /* ================= Motor ================= */
  function Engine(opts) {
    opts = opts || {};
    this.now = opts.now || function () { return Date.now(); };
    this.bus = util.bus();
    this.sources = {}; this.reports = {}; this.clusters = {}; this.regions = {}; this.order = [];
    this.index = new dedup.DedupIndex(0.55);
    this.stats = { ingested: 0, duplicates: 0, rejected: 0, clustered: 0 };
    this.seq = 0;
  }

  Engine.prototype.addSource = function (s) {
    var now = this.now();
    this.sources[s.id] = Object.assign({ lastOk: now - (s.staleH ? s.staleH * util.HOUR : Math.random() * s.heartbeatSec * 1000), lastAttempt: now, okCount: 0, errCount: 0 }, s);
  };
  Engine.prototype.addRegion = function (r) { this.regions[r.id] = Object.assign({}, r); };

  Engine.prototype.sourceHealth = function (s, t) {
    var age = ((t || this.now()) - s.lastOk) / 1000;
    var state = age < s.heartbeatSec * 3 ? 'ok' : age < s.heartbeatSec * 10 ? 'gecikmeli' : 'kopuk';
    return { state: state, ageSec: Math.max(0, age) };
  };

  Engine.prototype.nearestRegion = function (lat, lon) {
    var best = null, bd = 1e9, self = this;
    Object.keys(this.regions).forEach(function (id) { var r = self.regions[id]; var d = util.haversineKm(lat, lon, r.lat, r.lon); if (d < bd) { bd = d; best = id; } });
    return best;
  };

  function reportAnalysis(rep, src) {
    var unknowns = [];
    if (rep.precisionKm == null || rep.precisionKm > 5) unknowns.push('Kesin konum bilinmiyor' + (rep.precisionKm ? ' (±' + rep.precisionKm + ' km)' : ''));
    if (src.kind === 'OSINT' && src.reliability >= 'D') unknowns.push('Hesap/kaynak kimliği ve özgünlüğü doğrulanmadı');
    if (src.kind === 'IMINT') unknowns.push('Görüntüdeki faaliyetin niyeti yorumlanamaz');
    if (src.kind === 'RF') unknowns.push('Yayının platformu / sahibi belirlenemedi');
    if (src.kind === 'HUMINT') unknowns.push('Kaynağın doğrudan gözlem mi aktarım mı yaptığı');
    if (rep.stance === 'yalanlama') unknowns.push('Yalanlayan tarafın çıkar ilişkisi');
    if (!unknowns.length) unknowns.push('Olayın nedeni ve faili');
    var verb = rep.stance === 'teyit' ? 'olayı bildiriyor' : rep.stance === 'yalanlama' ? 'olayı yalanlıyor / farklı açıklıyor' : 'olayı doğrulanmamış iddia olarak aktarıyor';
    var cik = schema.KINDS[src.kind].desc + ' kaynağı (' + src.name + ', ' + src.reliability + ') ' + verb + '. Tek rapor; küme düzeyinde çapraz doğrulama bekleniyor.';
    var cred = rep.stance === 'belirsiz' ? 6 : src.reliability <= 'B' ? 3 : src.reliability <= 'C' ? 3 : 6;
    return schema.analysis(rep.body || rep.title, cik, src.reliability, cred, unknowns);
  }

  /** Tek bir ham öğeyi işler. Dönüş: { report, cluster, dup } */
  Engine.prototype.ingest = function (item) {
    var src = this.sources[item.sourceId];
    if (!src) { this.stats.rejected++; throw new Error('Bilinmeyen kaynak: ' + item.sourceId); }
    var sig = dedup.signature(item.title, item.body);
    var id = 'r' + (++this.seq).toString(36) + '-' + (sig.exact % 1e6).toString(36);
    var dup = this.index.check(id, sig);
    if (dup && this.reports[dup.dupOf] && this.reports[dup.dupOf].sourceId === item.sourceId && dup.kind === 'kesin') {
      this.stats.duplicates++; this.reports[dup.dupOf].dupCount = (this.reports[dup.dupOf].dupCount || 0) + 1; // aynı kaynak tekrar → tamamen at
      src.lastOk = Math.max(src.lastOk, item.ts || this.now());
      this.bus.emit('duplicate', { of: dup.dupOf, item: item });
      return { dup: dup, report: this.reports[dup.dupOf], cluster: this.clusters[this.reports[dup.dupOf].clusterId] };
    }
    var rep = {
      id: id, sourceId: src.id, kind: src.kind, ts: item.ts || this.now(), ingestedAt: this.now(), title: item.title, body: item.body || '',
      lat: item.lat, lon: item.lon, precisionKm: item.precisionKm, claim: { count: item.count || null, metric: item.metric || null, severity: item.severity || null },
      stance: item.stance || scoring.detectStance(item.title + ' ' + (item.body || '')), sig: sig, dupOf: dup ? dup.dupOf : null, dupSim: dup ? dup.similarity : null, link: item.link || null,
    };
    rep.analysis = reportAnalysis(rep, src);
    schema.assertValid('report', rep);
    this.index.add(id, sig);

    var cl = null;
    if (rep.dupOf && this.reports[rep.dupOf]) { cl = this.clusters[this.reports[rep.dupOf].clusterId]; this.stats.duplicates++; this.reports[rep.dupOf].dupCount = (this.reports[rep.dupOf].dupCount || 0) + 1; }
    if (!cl) {
      var geo = rep.lat != null ? rep : (item.regionId && this.regions[item.regionId]) || null;
      var probe = { sig: sig, ts: rep.ts, lat: geo ? geo.lat : null, lon: geo ? geo.lon : null };
      var all = this.order.map(function (cid) { return this.clusters[cid]; }, this);
      var hit = item.clusterHint === 'new' ? null : item.clusterHint && this.clusters[item.clusterHint] ? { cluster: this.clusters[item.clusterHint] } : dedup.bestCluster(probe, all);
      if (hit) cl = hit.cluster;
    }
    if (!cl) {
      var lat = rep.lat != null ? rep.lat : item.regionId ? this.regions[item.regionId].lat : null;
      var lon = rep.lon != null ? rep.lon : item.regionId ? this.regions[item.regionId].lon : null;
      cl = { id: 'k' + (this.order.length + 1).toString().padStart(3, '0'), title: rep.title, reportIds: [], stems: [], events: [], lat: lat, lon: lon, firstTs: rep.ts, lastTs: rep.ts, regionId: item.regionId || (lat != null ? this.nearestRegion(lat, lon) : null), status: item.status || 'YENI', statusLocked: false, openQuestions: item.openQuestions || [], history: [] };
      this.clusters[cl.id] = cl; this.order.push(cl.id);
    } else this.stats.clustered++;
    if (rep.lat == null) { rep.lat = cl.lat; rep.lon = cl.lon; rep.precisionKm = rep.precisionKm || 50; rep.geoInferred = true; }
    rep.claim.severity = rep.claim.severity || item.severity;
    rep.clusterId = cl.id; this.reports[rep.id] = rep;
    cl.reportIds.push(rep.id);
    this.mergeIntoCluster(cl, rep, item);
    src.lastOk = Math.max(src.lastOk, rep.ts); src.okCount++;
    this.stats.ingested++;
    this.bus.emit('report', { report: rep, cluster: cl });
    return { report: rep, cluster: cl, dup: dup };
  };

  Engine.prototype.mergeIntoCluster = function (cl, rep, item) {
    var set = {}; cl.stems.concat(rep.sig.stems).forEach(function (s) { set[s] = 1; }); cl.stems = Object.keys(set).slice(0, 160);
    var ev = {}; cl.events.concat(rep.sig.events).forEach(function (s) { ev[s] = 1; }); cl.events = Object.keys(ev);
    cl.firstTs = Math.min(cl.firstTs, rep.ts); cl.lastTs = Math.max(cl.lastTs, rep.ts);
    // Ağırlıklı ağırlık merkezi (hassas konum daha ağır, yalanlamalar hariç)
    var wsum = 0, la = 0, lo = 0, self = this;
    cl.reportIds.forEach(function (rid) { var r = self.reports[rid]; if (r.stance === 'yalanlama' || r.geoInferred || r.lat == null) return; var w = 1 / Math.max(0.3, r.precisionKm || 10); wsum += w; la += r.lat * w; lo += r.lon * w; });
    if (wsum) { cl.lat = la / wsum; cl.lon = lo / wsum; }
    if (item && item.openQuestions) item.openQuestions.forEach(function (q) { if (cl.openQuestions.indexOf(q) < 0) cl.openQuestions.push(q); });
    // En yüksek güvenilirlikli teyit eden kaynağın başlığı küme başlığı olur
    var best = cl.reportIds.map(function (rid) { return self.reports[rid]; }).filter(function (r) { return r.stance !== 'yalanlama'; })
      .sort(function (a, b) { return self.sources[a.sourceId].reliability.localeCompare(self.sources[b.sourceId].reliability) || a.ts - b.ts; })[0];
    if (best) cl.title = best.title;
    this.recompute(cl);
  };

  Engine.prototype.recompute = function (cl) {
    var reps = cl.reportIds.map(function (rid) { return this.reports[rid]; }, this);
    var ev = scoring.evaluate(cl, reps, this.sources);
    cl.eval = ev; cl.analysis = ev.analysis; cl.severity = ev.severity;
    if (!cl.statusLocked) { if (ev.contradictions.length) cl.status = 'CELISKILI'; else if (cl.status === 'CELISKILI') cl.status = 'DOGRULAMADA'; }
    schema.assertValid('cluster', cl);
    this.bus.emit('cluster', cl);
    return ev;
  };

  /** Zaman kaydırıcı: t anındaki durum (t'den sonraki raporlar yokmuş gibi yeniden değerlendirilir) */
  Engine.prototype.viewAt = function (t) {
    var live = !t || t >= this.now() - 30e3, self = this, out = [];
    this.order.forEach(function (cid) {
      var cl = self.clusters[cid];
      if (live) { out.push({ cluster: cl, reports: cl.reportIds.map(function (r) { return self.reports[r]; }), eval: cl.eval }); return; }
      var reps = cl.reportIds.map(function (r) { return self.reports[r]; }).filter(function (r) { return r.ts <= t; });
      if (!reps.length) return;
      var ev = scoring.evaluate(cl, reps, self.sources);
      out.push({ cluster: cl, reports: reps, eval: ev, past: true });
    });
    return out;
  };

  /** Bölge gerilim/risk indeksi (0–99) */
  var CRED_W = { 1: 1, 2: 0.9, 3: 0.7, 4: 0.5, 5: 0.2, 6: 0.4 };
  Engine.prototype.regionRisk = function (regionId, t, view) {
    var r = this.regions[regionId]; if (!r) return 0;
    t = t || this.now(); view = view || this.viewAt(t);
    var add = 0;
    view.forEach(function (v) {
      if (v.cluster.regionId !== regionId) return;
      var age = (t - v.cluster.lastTs) / util.HOUR; if (age > 48) return;
      add += v.eval.severity * 3.2 * CRED_W[v.eval.credibility] * (1 - age / 60);
    });
    return Math.round(util.clamp(r.series[6] * 0.78 + add, 0, 99));
  };

  /* ================= Senaryo yükleyici ve simülatör ================= */
  function loadSeed(engine, seed) {
    var now = engine.now();
    seed.SOURCES.forEach(function (s) { engine.addSource(s); });
    seed.REGIONS.forEach(function (r) { engine.addRegion(r); });
    var items = [];
    seed.TEMPLATES.forEach(function (tp) {
      var base = now - tp.agoH * util.HOUR;
      tp.v.forEach(function (v) {
        var ex = v[4] || {};
        var jitter = ex.precisionKm ? Math.min(ex.precisionKm, 20) / 111 : 0;
        var rr = util.rng(util.fnv1a(tp.key + v[1]));
        items.push({ sourceId: v[0], title: v[1], body: v[2], ts: Math.min(now - 60e3, base + v[3] * util.MIN), lat: ex.precisionKm ? tp.lat + (rr() - 0.5) * jitter : null, lon: ex.precisionKm ? tp.lon + (rr() - 0.5) * jitter : null, precisionKm: ex.precisionKm, count: ex.count, metric: ex.metric, severity: tp.sev, regionId: tp.region, openQuestions: tp.open, status: tp.status, _tpl: tp.key });
      });
    });
    items.sort(function (a, b) { return a.ts - b.ts; });
    var tplCluster = {};
    items.forEach(function (it) {
      it.clusterHint = tplCluster[it._tpl] || 'new'; // senaryo tutarlılığı: şablon içi raporlar aynı hikâye
      var res = engine.ingest(it);
      if (res.cluster) { tplCluster[it._tpl] = res.cluster.id; if (it.status && !res.cluster._seeded) { res.cluster.status = it.status; res.cluster._seeded = true; engine.recompute(res.cluster); } }
    });
    engine.order.forEach(function (cid) { var c = engine.clusters[cid]; if (c.status === 'DOGRULANDI' || c.status === 'DOGRULAMADA') c.statusLocked = c.status === 'DOGRULANDI'; });
    return items.length;
  }

  var FOLLOWUPS = [
    ['s4', 'bölgeden yeni görüntüler paylaşılıyor iddiası', 'Doğrulanmamış hesaplardan yeni görseller dolaşımda.'],
    ['s3', 'bölgede güvenlik önlemleri artırıldı', 'Yerel bülten: ek kontrol noktaları kuruldu.'],
    ['s8', 'bölgede sinyal aktivitesi sürüyor', 'S-4: ilgili bantta aktivite olağan seviyenin üzerinde.'],
    ['s6', 'saha gözlemi: hareketlilik devam ediyor', 'Tim-3: bölgede araç ve personel hareketliliği sürüyor.'],
  ];

  function Simulator(engine, seed) {
    this.engine = engine; this.queue = []; this.rand = util.rng(1907);
    var self = this;
    seed.LIVE_POOL.forEach(function (tp, ti) {
      tp.v.forEach(function (v, vi) { self.queue.push({ order: ti * 2 + vi * 3 + self.rand(), tp: tp, v: v }); });
    });
    this.queue.sort(function (a, b) { return a.order - b.order; });
  }
  Simulator.prototype.tick = function () {
    var e = this.engine, now = e.now();
    // Sensör kalp atışları
    ['s8', 's9', 's1', 's4'].forEach(function (sid) { if (e.sources[sid]) e.sources[sid].lastOk = now - Math.random() * 20e3; });
    if (this.rand() < 0.22) {
      // Sendikasyon yankısı: son bir AJANS-A haberini mobil kanaldan tekrar gönder (tekilleştirme demo)
      var recent = Object.keys(e.reports).map(function (k) { return e.reports[k]; }).filter(function (r) { return r.sourceId === 's1'; }).sort(function (a, b) { return b.ts - a.ts; })[0];
      if (recent) return e.ingest({ sourceId: 's2', title: recent.title, body: recent.body, ts: now });
    }
    var next = this.queue.shift();
    if (!next) {
      // Senaryo havuzu bitti → son hikâyelere takip raporları (akış hiç durmasın)
      var recentCl = e.order.slice(-8).map(function (id) { return e.clusters[id]; }).filter(function (c) { return c.status !== 'REDDEDILDI'; });
      var cl = recentCl[Math.floor(this.rand() * recentCl.length)]; if (!cl) return null;
      var f = FOLLOWUPS[Math.floor(this.rand() * FOLLOWUPS.length)];
      return e.ingest({ sourceId: f[0], title: (e.regions[cl.regionId] ? e.regions[cl.regionId].name + ': ' : '') + f[1], body: f[2] + ' (Bağlam: ' + cl.title + ')', ts: now, regionId: cl.regionId, clusterHint: cl.id, severity: cl.severity });
    }
    var tp = next.tp, v = next.v, ex = v[4] || {};
    return e.ingest({ sourceId: v[0], title: v[1], body: v[2], ts: now, lat: ex.precisionKm ? tp.lat + (this.rand() - 0.5) * 0.05 : null, lon: ex.precisionKm ? tp.lon + (this.rand() - 0.5) * 0.05 : null, precisionKm: ex.precisionKm, count: ex.count, metric: ex.metric, severity: tp.sev, regionId: tp.region, openQuestions: tp.open });
  };
  Simulator.prototype.remaining = function () { return this.queue.length; };

  HI.ingest = { parseRSS: parseRSS, parseJSONFeed: parseJSONFeed, parseBulletin: parseBulletin, Engine: Engine, loadSeed: loadSeed, Simulator: Simulator };
  if (typeof module !== 'undefined') module.exports = HI.ingest;
})(typeof globalThis !== 'undefined' ? globalThis : this);
