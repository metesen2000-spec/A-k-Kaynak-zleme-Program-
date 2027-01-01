/* HAREKÂT-İZ — Veri şeması ve bilgi hijyeni kuralları
 *
 * Kural: Her kart (rapor) ve her analiz çıktısı (küme, brifing maddesi)
 * aşağıdaki DÖRT alanı ZORUNLU olarak taşır. Eksikse kayıt reddedilir.
 *   ham           — Ham Veri: kaynağın ne dediği, değiştirilmeden (alıntı)
 *   cikarim       — Çıkarım/Yorum: analistin/motorun yorumu (ham veriden ayrı)
 *   guven         — Güven Seviyesi: { kaynak:'A'..'F', bilgi:1..6, seviye:'DÜŞÜK'|'ORTA'|'YÜKSEK' }
 *   bilinmeyenler — Bilinmeyenler: en az bir madde (açıkça "bilinmeyen" yazmak zorunlu)
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});

  var KINDS = {
    HUMINT: { label: 'HUMINT', shape: 'triangle', color: '#F2B84B', desc: 'İnsan kaynaklı' },
    IMINT: { label: 'IMINT', shape: 'square', color: '#4FD1E8', desc: 'Görüntü istihbaratı' },
    OSINT: { label: 'OSINT', shape: 'circle', color: '#9AA7FF', desc: 'Açık kaynak' },
    RF: { label: 'RF/İZ', shape: 'diamond', color: '#C58CFF', desc: 'Sinyal / elektronik iz' },
  };
  var RELIABILITY = {
    A: 'Tamamen güvenilir', B: 'Genellikle güvenilir', C: 'Oldukça güvenilir',
    D: 'Genellikle güvenilmez', E: 'Güvenilmez', F: 'Güvenilirlik değerlendirilemez',
  };
  var CREDIBILITY = {
    1: 'Teyit edildi', 2: 'Muhtemelen doğru', 3: 'Olası doğru',
    4: 'Şüpheli', 5: 'Olasılık dışı', 6: 'Doğruluğu değerlendirilemez',
  };
  var STATUS = {
    YENI: { label: 'YENİ', tone: 'neutral' },
    DOGRULAMADA: { label: 'DOĞRULAMADA', tone: 'info' },
    CELISKILI: { label: 'ÇELİŞKİLİ', tone: 'amber' },
    DOGRULANDI: { label: 'DOĞRULANDI', tone: 'cyan' },
    REDDEDILDI: { label: 'REDDEDİLDİ', tone: 'muted' },
  };
  var SEVERITY = { 1: 'DÜŞÜK', 2: 'SINIRLI', 3: 'ORTA', 4: 'YÜKSEK', 5: 'KRİTİK' };
  var LEVELS = ['DÜŞÜK', 'ORTA', 'YÜKSEK'];

  function confidenceLevel(rel, cred) {
    var r = 'ABCDEF'.indexOf(rel); if (r < 0) r = 5;
    var c = (cred | 0) || 6;
    if (c === 6 || r === 5) return 'DÜŞÜK';
    var score = (5 - r) * 1.0 + (6 - c) * 1.2; // 0..11
    return score >= 8 ? 'YÜKSEK' : score >= 5 ? 'ORTA' : 'DÜŞÜK';
  }

  function analysis(ham, cikarim, rel, cred, bilinmeyenler) {
    return {
      ham: ham, cikarim: cikarim,
      guven: { kaynak: rel, bilgi: cred, seviye: confidenceLevel(rel, cred) },
      bilinmeyenler: bilinmeyenler && bilinmeyenler.length ? bilinmeyenler : ['Belirtilmedi — analist tarafından doldurulmalı'],
    };
  }

  /** Dört zorunlu alanı denetler. Dönüş: hata listesi (boşsa geçerli). */
  function validateAnalysis(a) {
    var errs = [];
    if (!a || typeof a !== 'object') return ['analiz nesnesi yok'];
    if (!a.ham || !String(a.ham).trim()) errs.push('Ham Veri boş');
    if (!a.cikarim || !String(a.cikarim).trim()) errs.push('Çıkarım/Yorum boş');
    if (a.ham && a.cikarim && String(a.ham).trim() === String(a.cikarim).trim()) errs.push('Çıkarım ham veriyle aynı — yorum ayrıştırılmalı');
    if (!a.guven || 'ABCDEF'.indexOf(a.guven.kaynak) < 0 || !(a.guven.bilgi >= 1 && a.guven.bilgi <= 6) || LEVELS.indexOf(a.guven.seviye) < 0) errs.push('Güven Seviyesi geçersiz');
    if (!Array.isArray(a.bilinmeyenler) || !a.bilinmeyenler.length || a.bilinmeyenler.some(function (x) { return !String(x).trim(); })) errs.push('Bilinmeyenler en az bir madde içermeli');
    return errs;
  }

  function validateReport(r) {
    var errs = [];
    if (!r.id) errs.push('id yok');
    if (!r.sourceId) errs.push('sourceId yok');
    if (!KINDS[r.kind]) errs.push('geçersiz tür: ' + r.kind);
    if (!(r.ts > 0)) errs.push('zaman damgası yok');
    if (!r.title) errs.push('başlık yok');
    return errs.concat(validateAnalysis(r.analysis));
  }

  function assertValid(kind, rec) {
    var errs = kind === 'report' ? validateReport(rec) : validateAnalysis(rec.analysis);
    if (errs.length) { var e = new Error('Bilgi hijyeni ihlali (' + kind + ' ' + (rec.id || '?') + '): ' + errs.join('; ')); e.errors = errs; throw e; }
    return rec;
  }

  HI.schema = { KINDS: KINDS, RELIABILITY: RELIABILITY, CREDIBILITY: CREDIBILITY, STATUS: STATUS, SEVERITY: SEVERITY, LEVELS: LEVELS, confidenceLevel: confidenceLevel, analysis: analysis, validateAnalysis: validateAnalysis, validateReport: validateReport, assertValid: assertValid };
  if (typeof module !== 'undefined') module.exports = HI.schema;
})(typeof globalThis !== 'undefined' ? globalThis : this);
