/* HAREKÂT-İZ — Erken uyarı, tehdit matrisi ve alarm kuralları */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util;

  var CATEGORIES = [
    { id: 'kinetik', label: 'Kinetik', events: ['patlama', 'hava', 'sevkiyat'] },
    { id: 'ew', label: 'EH / RF', events: ['parazit'] },
    { id: 'siber', label: 'Siber', events: ['siber'] },
    { id: 'lojistik', label: 'Lojistik / Altyapı', events: ['enerji', 'altyapi', 'deniz'] },
    { id: 'bilgi', label: 'Bilgi Ortamı', events: [] }, // çelişki/yalanlama yoğunluğu
  ];

  var DEFAULT_RULES = [
    { id: 'al-1', name: 'Kritik — tüm sektörler', regionIds: ['*'], minSeverity: 5, notify: 'ikisi', feed: 'ikisi', enabled: true },
    { id: 'al-2', name: 'Güney Sınır Hattı', regionIds: ['guney'], minSeverity: 3, notify: 'gorsel', feed: 'ikisi', enabled: true },
    { id: 'al-3', name: 'Doğu Akdeniz', regionIds: ['dakdeniz'], minSeverity: 4, notify: 'gorsel', feed: 'akis', enabled: true },
  ];

  var CRED_W = { 1: 1, 2: 0.9, 3: 0.75, 4: 0.6, 5: 0.3, 6: 0.5 };

  function threatMatrix(view, regions) {
    var rows = CATEGORIES.map(function (cat) {
      var cells = regions.map(function (r) {
        var lvl = 0, n = 0;
        view.forEach(function (v) {
          if (v.cluster.regionId !== r.id) return;
          var match = cat.id === 'bilgi' ? v.eval.contradictions.length > 0 || v.eval.deniers.length > 0 : v.cluster.events.some(function (e) { return cat.events.indexOf(e) >= 0; });
          if (!match) return; n++;
          var l = cat.id === 'bilgi' ? util.clamp(1 + v.eval.contradictions.length, 1, 5) : Math.round(v.eval.severity * CRED_W[v.eval.credibility]);
          lvl = Math.max(lvl, util.clamp(l, 1, 5));
        });
        return { regionId: r.id, level: lvl, n: n };
      });
      return { cat: cat, cells: cells };
    });
    return rows;
  }

  function matches(rule, cluster) {
    if (!rule.enabled) return false;
    if (rule.regionIds.indexOf('*') < 0 && rule.regionIds.indexOf(cluster.regionId) < 0) return false;
    return (cluster.severity || 0) >= rule.minSeverity;
  }

  /** Kümeyi kurallara göre değerlendirir; yeni tetiklenen alarmları döndürür. fired: {ruleId+clusterId+sev: true} */
  function evaluate(cluster, rules, fired, now) {
    var out = [];
    rules.forEach(function (rule) {
      if (!matches(rule, cluster)) return;
      var key = rule.id + '|' + cluster.id + '|' + cluster.severity;
      if (fired[key]) return; fired[key] = true;
      out.push({ id: util.uid('alm'), key: key, ruleId: rule.id, ruleName: rule.name, clusterId: cluster.id, severity: cluster.severity, regionId: cluster.regionId, title: cluster.title, ts: now || Date.now(), notify: rule.notify, ack: false });
    });
    return out;
  }

  function validateRule(rule) {
    var errs = [];
    if (!rule.name || !rule.name.trim()) errs.push('Kural adı gerekli');
    if (!rule.regionIds || !rule.regionIds.length) errs.push('En az bir bölge seçin');
    if (!(rule.minSeverity >= 1 && rule.minSeverity <= 5)) errs.push('Şiddet eşiği 1–5 olmalı');
    if (['gorsel', 'sesli', 'ikisi'].indexOf(rule.notify) < 0) errs.push('Geçersiz bildirim tipi');
    return errs;
  }

  HI.alerts = { CATEGORIES: CATEGORIES, DEFAULT_RULES: DEFAULT_RULES, threatMatrix: threatMatrix, evaluate: evaluate, matches: matches, validateRule: validateRule };
  if (typeof module !== 'undefined') module.exports = HI.alerts;
})(typeof globalThis !== 'undefined' ? globalThis : this);
