/* HAREKÂT-İZ — Tekilleştirme (deduplication) ve hikâye kümeleme (story clustering)
 *
 * Boru hattı:
 *   1) Normalizasyon: Türkçe'ye duyarlı küçük harf (İ/ı), noktalama/URL/emoji temizliği
 *   2) Kesin kopya: normalize metnin FNV-1a özeti (aynı bülten farklı kanaldan)
 *   3) Yakın kopya: 4-karakter shingle + MinHash(64) + LSH (16 bant × 4 satır)
 *      → Jaccard tahmini ≥ 0.55 ise "sendikasyon kopyası" kabul edilir, kart çoğaltılmaz
 *   4) Kümeleme: F5-kök (Türkçe için ilk 5 harf kesme; Can vd., 2008) anahtar kelimeler,
 *      olay türü sözlüğü, coğrafi yakınlık ve zaman penceresi birleşik skoru
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util;

  var STOP = ('ve veya ile bir bu şu o da de ki mi mu mü mı için gibi kadar daha çok az en ama fakat ancak hem ise ya' +
    ' olarak olan oldu olduğu olduğunu göre sonra önce üzere yeni son tarafından iddia edilen bildirildi açıklandı' +
    ' saat dk sa bugün dün yakın yakınında bölgesinde bölge hattında hattı her tüm').split(' ');
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[w] = 1; });

  // Olay türü sözlüğü (F5 kökleriyle eşleşir) — kümelemede güçlü özellik
  var EVENT_LEXICON = {
    patlama: ['patla', 'infil', 'bomba', 'paty'],
    sevkiyat: ['sevki', 'konvo', 'intik', 'kafil', 'yığın', 'zırhl'],
    altyapi: ['köprü', 'kopru', 'tünel', 'baraj', 'demir', 'havaa', 'havaal'],
    parazit: ['paraz', 'karış', 'jammi', 'gnss', 'gps', 'spoof', 'aldat'],
    hava: ['iha', 'siha', 'drone', 'dron', 'füze', 'fuze', 'roket', 'uçak', 'uçuş', 'notam', 'radar'],
    deniz: ['deniz', 'gemi', 'liman', 'ais', 'tanke', 'boğaz'],
    enerji: ['enerj', 'elekt', 'trafo', 'boru', 'kesin'],
    ateskes: ['ateşk', 'ateks', 'müzak', 'görüş', 'anlaş'],
    siber: ['siber', 'saldı', 'ddos', 'fidye', 'sızma'],
    sinir: ['sınır', 'sinir', 'geçiş', 'kapı', 'ihlal'],
  };

  function normalize(text) {
    return String(text || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/İ/g, 'i').replace(/I/g, 'ı')
      .toLocaleLowerCase('tr-TR')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stems(text) {
    var out = [];
    normalize(text).split(' ').forEach(function (w) {
      if (w.length < 2 || STOPSET[w] || /^\d+$/.test(w)) return;
      var st = w.length > 5 ? w.slice(0, 5) : w;
      // Ünsüz yumuşaması normalizasyonu (geçidinde/geçit, kitabı/kitap): b→p, c→ç, d→t, ğ→k
      st = st.replace(/[bcdğ]$/, function (c) { return { b: 'p', c: 'ç', d: 't', 'ğ': 'k' }[c]; });
      out.push(st);
    });
    return out;
  }

  function eventTypes(stemList) {
    var found = {};
    stemList.forEach(function (s) {
      Object.keys(EVENT_LEXICON).forEach(function (k) {
        EVENT_LEXICON[k].forEach(function (p) { if (s.indexOf(p) === 0 || p.indexOf(s) === 0 && s.length >= 4) found[k] = 1; });
      });
    });
    return Object.keys(found);
  }

  /* ---------- MinHash ---------- */
  var NPERM = 64, BANDS = 16, ROWS = 4;
  var PERM_A = [], PERM_B = [];
  (function () { var r = util.rng(0xC0FFEE); for (var i = 0; i < NPERM; i++) { PERM_A.push((Math.floor(r() * 0x7fffffff) | 1) >>> 0); PERM_B.push(Math.floor(r() * 0x7fffffff) >>> 0); } })();

  function shingles(norm, k) {
    k = k || 4; var set = {}; var s = norm.replace(/ /g, '_');
    if (s.length <= k) { set[s] = 1; return Object.keys(set); }
    for (var i = 0; i <= s.length - k; i++) set[s.substr(i, k)] = 1;
    return Object.keys(set);
  }

  function minhash(norm) {
    var sig = new Uint32Array(NPERM).fill(0xffffffff);
    shingles(norm).forEach(function (sh) {
      var h = util.fnv1a(sh);
      for (var i = 0; i < NPERM; i++) {
        var v = (Math.imul(PERM_A[i], h) + PERM_B[i]) >>> 0;
        if (v < sig[i]) sig[i] = v;
      }
    });
    return sig;
  }

  function estJaccard(a, b) { var eq = 0; for (var i = 0; i < NPERM; i++) if (a[i] === b[i]) eq++; return eq / NPERM; }

  function jaccard(a, b) {
    var A = {}, inter = 0, uni = 0; a.forEach(function (x) { A[x] = 1; });
    var B = {}; b.forEach(function (x) { B[x] = 1; });
    Object.keys(A).forEach(function (x) { uni++; if (B[x]) inter++; });
    Object.keys(B).forEach(function (x) { if (!A[x]) uni++; });
    return uni ? inter / uni : 0;
  }

  function signature(title, body) {
    var text = (title || '') + ' ' + (body || '');
    var norm = normalize(text);
    var st = stems(text);
    return { exact: util.fnv1a(normalize(title) + '|' + normalize(body)), minhash: minhash(normalize(title)), stems: st, events: eventTypes(st) };
  }

  /* ---------- LSH tekilleştirme indeksi ---------- */
  function DedupIndex(threshold) {
    this.threshold = threshold || 0.55;
    this.exact = {}; this.buckets = {}; this.sigs = {};
  }
  DedupIndex.prototype.check = function (id, sig) {
    if (this.exact[sig.exact]) return { dupOf: this.exact[sig.exact], similarity: 1, kind: 'kesin' };
    var cands = {};
    for (var b = 0; b < BANDS; b++) {
      var key = b + ':' + Array.prototype.slice.call(sig.minhash, b * ROWS, b * ROWS + ROWS).join(',');
      (this.buckets[key] || []).forEach(function (cid) { cands[cid] = 1; });
    }
    var best = null, bestSim = 0, self = this;
    Object.keys(cands).forEach(function (cid) { var s = estJaccard(sig.minhash, self.sigs[cid]); if (s > bestSim) { bestSim = s; best = cid; } });
    if (best && bestSim >= this.threshold) return { dupOf: best, similarity: bestSim, kind: 'yakın' };
    return null;
  };
  DedupIndex.prototype.add = function (id, sig) {
    this.exact[sig.exact] = this.exact[sig.exact] || id;
    this.sigs[id] = sig.minhash;
    for (var b = 0; b < BANDS; b++) {
      var key = b + ':' + Array.prototype.slice.call(sig.minhash, b * ROWS, b * ROWS + ROWS).join(',');
      (this.buckets[key] = this.buckets[key] || []).push(id);
    }
  };

  /* ---------- Hikâye kümeleme ---------- */
  var DEFAULTS = { threshold: 0.36, geoKm: 180, windowH: 18 };

  function clusterScore(rep, cl, opts) {
    opts = opts || DEFAULTS;
    var text = jaccard(rep.sig.stems, cl.stems);
    var ev = rep.sig.events.some(function (e) { return e !== 'sinir' && cl.events.indexOf(e) >= 0; }) ? 1 : 0;
    if (text < 0.08 && !ev) return 0; // ne metin ne olay türü ortak → farklı hikâye
    var geo = 0;
    if (rep.lat != null && cl.lat != null) { var d = util.haversineKm(rep.lat, rep.lon, cl.lat, cl.lon); geo = Math.max(0, 1 - d / opts.geoKm); }
    var dtH = Math.abs(rep.ts - cl.lastTs) / util.HOUR;
    var time = Math.max(0, 1 - dtH / opts.windowH);
    if (geo === 0 || time === 0) return 0; // farklı yer ya da çok eski → asla aynı hikâye değil
    return 0.40 * text + 0.25 * ev + 0.20 * geo + 0.15 * time;
  }

  function bestCluster(rep, clusters, opts) {
    opts = opts || DEFAULTS; var best = null, bestS = 0;
    clusters.forEach(function (cl) { var s = clusterScore(rep, cl, opts); if (s > bestS) { bestS = s; best = cl; } });
    return bestS >= opts.threshold ? { cluster: best, score: bestS } : null;
  }

  HI.dedup = { normalize: normalize, stems: stems, eventTypes: eventTypes, signature: signature, minhash: minhash, estJaccard: estJaccard, jaccard: jaccard, DedupIndex: DedupIndex, clusterScore: clusterScore, bestCluster: bestCluster, DEFAULTS: DEFAULTS, EVENT_LEXICON: EVENT_LEXICON };
  if (typeof module !== 'undefined') module.exports = HI.dedup;
})(typeof globalThis !== 'undefined' ? globalThis : this);
