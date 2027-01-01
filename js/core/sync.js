/* HAREKÂT-İZ — Düşük bant genişliği senkronizasyon taslağı (DDIL)
 *
 * İlkeler:
 *  - Yerel-önce: tüm işlemler önce yerel deposuna yazılır, "giden kutusu"na (outbox) op olarak düşer.
 *  - HLC (Hybrid Logical Clock) ile sıralama: saat kaymasına dayanıklı, nedensellik korunur.
 *  - Öncelik sınıfları: P0 alarm/kritik · P1 doğrulama kararları · P2 rapor/analiz · P3 ek/medya özeti
 *  - Sözlük kodlamalı kompakt paket + (varsa) deflate; bağlantı bütçesi (bayt/sn) aşılmaz.
 *  - Birleştirme: alan bazında LWW(HLC); durum alanında EŞZAMANLI düzenlemede "ihtiyatlı" kural
 *    (ÇELİŞKİLİ > DOĞRULAMADA > REDDEDİLDİ > DOĞRULANDI > YENİ); rapor kümeleri OR-Set birleşimi.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util;

  /* ---------- HLC ---------- */
  function HLC(node, now) { this.node = node; this.l = 0; this.c = 0; this.now = now || function () { return Date.now(); }; }
  HLC.prototype.tick = function () { var pt = this.now(); if (pt > this.l) { this.l = pt; this.c = 0; } else this.c++; return this.stamp(); };
  HLC.prototype.recv = function (remote) {
    var r = HLC.parse(remote), pt = this.now(), l0 = this.l;
    this.l = Math.max(l0, r.l, pt);
    if (this.l === l0 && this.l === r.l) this.c = Math.max(this.c, r.c) + 1;
    else if (this.l === l0) this.c++;
    else if (this.l === r.l) this.c = r.c + 1;
    else this.c = 0;
    return this.stamp();
  };
  HLC.prototype.stamp = function () { return this.l.toString(36).padStart(9, '0') + ':' + this.c.toString(36).padStart(3, '0') + ':' + this.node; };
  HLC.parse = function (s) { var p = String(s).split(':'); return { l: parseInt(p[0], 36), c: parseInt(p[1], 36), node: p[2] }; };
  HLC.compare = function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }; // sabit genişlik → sözlük sırası = zaman sırası

  /* ---------- Bağlantı profilleri ---------- */
  var LINKS = {
    hf: { id: 'hf', label: 'HF Veri · 300 bps', bps: 300 },
    vhf: { id: 'vhf', label: 'VHF Taktik · 2.4 kbps', bps: 2400 },
    satl: { id: 'satl', label: 'SATCOM-L · 9.6 kbps', bps: 9600 },
    lan: { id: 'lan', label: 'Taktik LAN · 1 Mbps', bps: 1e6 },
  };

  var PRIORITY = { 'alarm': 0, 'cluster.status': 1, 'verify.request': 1, 'snapshot': 1, 'report.new': 2, 'analysis.note': 2, 'alarm.rule': 2, 'media.thumb': 3 };

  /* ---------- Kompakt kodlama ---------- */
  var KEYS = ['id', 'hlc', 'type', 'entityId', 'patch', 'base', 'status', 'note', 'prio', 'title', 'sev', 'regionId', 'ts', 'sourceId', 'lat', 'lon', 'code'];
  function pack(obj) {
    if (Array.isArray(obj)) return obj.map(pack);
    if (obj && typeof obj === 'object') { var o = {}; Object.keys(obj).forEach(function (k) { var i = KEYS.indexOf(k); o[i >= 0 ? '~' + i.toString(36) : k] = pack(obj[k]); }); return o; }
    if (typeof obj === 'number' && !Number.isInteger(obj)) return Math.round(obj * 1e4) / 1e4; // koordinat ≈ 11 m
    return obj;
  }
  function unpack(obj) {
    if (Array.isArray(obj)) return obj.map(unpack);
    if (obj && typeof obj === 'object') { var o = {}; Object.keys(obj).forEach(function (k) { o[k[0] === '~' ? KEYS[parseInt(k.slice(1), 36)] : k] = unpack(obj[k]); }); return o; }
    return obj;
  }
  function encodeBatch(ops) { return JSON.stringify({ v: 1, o: pack(ops) }); }
  function decodeBatch(str) { return unpack(JSON.parse(str).o); }

  /** Tarayıcıda CompressionStream varsa deflate boyutunu ölçer (Promise<number>) */
  function deflatedSize(str) {
    if (typeof CompressionStream === 'undefined' || typeof Blob === 'undefined') return Promise.resolve(null);
    var cs = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Response(cs).arrayBuffer().then(function (b) { return b.byteLength; });
  }

  /* ---------- Giden kutusu ---------- */
  function Outbox(node, now) { this.hlc = new HLC(node, now); this.ops = []; this.sent = []; this.bytesSent = 0; this.inflight = null; this.credit = 0; }
  Outbox.prototype.push = function (type, entityId, patch, base) {
    var op = { id: util.uid('op'), hlc: this.hlc.tick(), type: type, entityId: entityId, patch: patch, base: base || null, prio: PRIORITY[type] != null ? PRIORITY[type] : 2 };
    op.bytes = util.byteLen(encodeBatch([op]));
    this.ops.push(op); return op;
  };
  Outbox.prototype.pending = function () { return this.ops.slice().sort(function (a, b) { return a.prio - b.prio || HLC.compare(a.hlc, b.hlc); }); };
  Outbox.prototype.pendingBytes = function () { return this.ops.reduce(function (s, o) { return s + o.bytes; }, 0); };
  /** dtSec süre boyunca bağlantı bütçesiyle gönderim yapar. Bütçe birikir (kredi). */
  Outbox.prototype.drain = function (link, dtSec) {
    this.credit += (link.bps / 8) * dtSec;
    var sent = [], q = this.pending();
    for (var i = 0; i < q.length; i++) {
      var op = q[i], cost = op.bytes + 12; // çerçeve ek yükü
      if (cost > this.credit) break;
      this.credit -= cost; this.bytesSent += cost; sent.push(op);
    }
    if (!q.length) this.credit = Math.min(this.credit, link.bps / 8 * 2); // boşta kredi sınırsız birikmesin
    var ids = {}; sent.forEach(function (o) { ids[o.id] = 1; });
    this.ops = this.ops.filter(function (o) { return !ids[o.id]; });
    this.sent = sent.concat(this.sent).slice(0, 200);
    return sent;
  };
  /** Bekleyen işin bu bağlantıda tahmini süresi (sn) */
  Outbox.prototype.eta = function (link) { return Math.max(0, (this.pendingBytes() + this.ops.length * 12 - this.credit) / (link.bps / 8)); };

  /* ---------- Birleştirme (çakışma çözümü) ---------- */
  var STATUS_RANK = { CELISKILI: 5, DOGRULAMADA: 4, REDDEDILDI: 3, DOGRULANDI: 2, YENI: 1 };

  /**
   * a, b: { hlc, base, fields:{...}, reportIds:[...] }  (aynı varlığın iki sürümü)
   * Eşzamanlılık: her iki düzenleme aynı 'base' sürümünden türetildiyse eşzamanlıdır.
   */
  function merge(a, b) {
    var concurrent = a.base && a.base === b.base;
    var newer = HLC.compare(a.hlc, b.hlc) >= 0 ? a : b, older = newer === a ? b : a;
    var fields = Object.assign({}, older.fields, newer.fields);
    if (concurrent && a.fields.status && b.fields.status && a.fields.status !== b.fields.status) {
      fields.status = STATUS_RANK[a.fields.status] >= STATUS_RANK[b.fields.status] ? a.fields.status : b.fields.status;
      fields.conflict = { kind: 'eşzamanlı-durum', a: a.fields.status, b: b.fields.status, resolved: fields.status };
    }
    var set = {}; (a.reportIds || []).concat(b.reportIds || []).forEach(function (r) { set[r] = 1; });
    return { hlc: newer.hlc, base: newer.hlc, fields: fields, reportIds: Object.keys(set).sort(), concurrent: !!concurrent };
  }

  HI.sync = { HLC: HLC, LINKS: LINKS, PRIORITY: PRIORITY, pack: pack, unpack: unpack, encodeBatch: encodeBatch, decodeBatch: decodeBatch, deflatedSize: deflatedSize, Outbox: Outbox, merge: merge, STATUS_RANK: STATUS_RANK };
  if (typeof module !== 'undefined') module.exports = HI.sync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
