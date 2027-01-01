/* HAREKÂT-İZ — Çapraz doğrulama motoru
 *
 * İki parçalı değerlendirme (NATO/STANAG 2511 "Admiralty" sistemi):
 *   Kaynak Güvenilirliği  A–F  (kaynağın geçmiş performansı)
 *   Bilgi Doğruluğu       1–6  (bu bilginin başka bağımsız kaynaklarca teyidi)
 * Bağımsızlık: Aynı "köken"den (origin) beslenen kaynaklar tek kaynak sayılır
 * (dairesel raporlama / sendikasyon tuzağına karşı).
 * Şeytanın Avukatı: Rakip Hipotezler Analizi (ACH, Heuer) — en az tutarsız kanıta
 * sahip hipotez öne çıkar; "en çok destekleneni" değil.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema;

  var DENY = ['yalanla', 'asılsız', 'asilsiz', 'doğru değil', 'dogru degil', 'gerçeği yansıtm', 'reddetti', 'iddialarını red', 'gerçek dışı'];
  var HEDGE = ['iddia', 'doğrulanmad', 'teyit edilmed', 'söyleniyor', 'belirsiz', 'iddiası', 'olduğu öne'];

  function detectStance(text) {
    var t = HI.dedup.normalize(text);
    if (DENY.some(function (w) { return t.indexOf(HI.dedup.normalize(w)) >= 0; })) return 'yalanlama';
    if (HEDGE.some(function (w) { return t.indexOf(HI.dedup.normalize(w)) >= 0; })) return 'belirsiz';
    return 'teyit';
  }

  function relIdx(r) { var i = 'ABCDEF'.indexOf(r); return i < 0 ? 5 : i; }
  function bestRel(list) { var b = 'F'; list.forEach(function (r) { if (relIdx(r) < relIdx(b)) b = r; }); return b; }

  function contradictions(reports) {
    var out = [];
    for (var i = 0; i < reports.length; i++) for (var j = i + 1; j < reports.length; j++) {
      var a = reports[i], b = reports[j], why = null;
      if ((a.stance === 'teyit' && b.stance === 'yalanlama') || (a.stance === 'yalanlama' && b.stance === 'teyit')) why = 'Olay gerçekleşti ↔ yalanlandı';
      else if (a.claim && b.claim && a.claim.count && b.claim.count && a.claim.metric === b.claim.metric && Math.abs(a.claim.count - b.claim.count) / Math.max(a.claim.count, b.claim.count) > 0.5) why = 'Sayısal çelişki (' + (a.claim.metric || 'adet') + '): ' + a.claim.count + ' ↔ ' + b.claim.count;
      else if (a.lat != null && b.lat != null && !a.geoInferred && !b.geoInferred && a.stance !== 'yalanlama' && b.stance !== 'yalanlama' && util.haversineKm(a.lat, a.lon, b.lat, b.lon) > 45) why = 'Konum çelişkisi: ' + Math.round(util.haversineKm(a.lat, a.lon, b.lat, b.lon)) + ' km';
      if (why) out.push({ a: a.id, b: b.id, why: why });
    }
    return out;
  }

  /** Bir kümeyi değerlendirir. sources: {id: source} */
  function evaluate(cluster, reports, sources) {
    var src = function (r) { return sources[r.sourceId] || { reliability: 'F', origin: r.sourceId, name: r.sourceId }; };
    var supporters = reports.filter(function (r) { return r.stance === 'teyit'; });
    var deniers = reports.filter(function (r) { return r.stance === 'yalanlama'; });
    var hedged = reports.filter(function (r) { return r.stance === 'belirsiz'; });
    var origins = {}; supporters.forEach(function (r) { origins[src(r).origin || r.sourceId] = 1; });
    var indep = Object.keys(origins).length;
    var kindsSup = {}; supporters.forEach(function (r) { kindsSup[r.kind] = 1; });
    var nKinds = Object.keys(kindsSup).length;
    var relSup = bestRel(supporters.map(function (r) { return src(r).reliability; }));
    var relDen = bestRel(deniers.map(function (r) { return src(r).reliability; }));
    var contra = contradictions(reports);

    var cred;
    if (!supporters.length && deniers.length) cred = 5;
    else if (deniers.length) cred = relIdx(relDen) < relIdx(relSup) ? 5 : 4;
    else if (indep >= 3 && nKinds >= 2) cred = 1;
    else if (indep >= 2) cred = 2;
    else if (indep === 1) cred = relIdx(relSup) <= 2 ? 3 : relIdx(relSup) <= 4 ? 4 : 6;
    else cred = 6;
    if (contra.length && cred < 4) cred = 4;
    var rel = supporters.length ? relSup : bestRel(reports.map(function (r) { return src(r).reliability; }));

    // Tür kırılımı
    var kinds = {}; reports.forEach(function (r) { var k = (kinds[r.kind] = kinds[r.kind] || { n: 0, sup: 0 }); k.n++; if (r.stance === 'teyit') k.sup++; });
    Object.keys(kinds).forEach(function (k) { kinds[k].pct = Math.round((kinds[k].n / reports.length) * 100); kinds[k].supPct = Math.round((kinds[k].sup / kinds[k].n) * 100); });

    var missing = missingData(cluster, reports, sources, indep);
    var sevBase = reports.reduce(function (m, r) { return Math.max(m, (r.claim && r.claim.severity) || 2); }, 1);
    var severity = util.clamp(sevBase + (cred <= 2 && sevBase >= 3 ? 1 : 0) - (cred >= 5 ? 1 : 0), 1, 5);

    var result = {
      reliability: rel, credibility: cred, code: rel + cred, level: schema.confidenceLevel(rel, cred),
      independent: indep, supporters: supporters.map(function (r) { return r.id; }), deniers: deniers.map(function (r) { return r.id; }), hedged: hedged.map(function (r) { return r.id; }),
      contradictions: contra, kinds: kinds, missing: missing, severity: severity,
      circular: supporters.length - indep,
    };
    result.alternatives = devilsAdvocate(cluster, reports, result);
    result.analysis = buildAnalysis(cluster, reports, sources, result);
    return result;
  }

  function missingData(cluster, reports, sources, indep) {
    var has = function (fn) { return reports.some(fn); };
    var ev = cluster.events || [];
    var items = [
      { k: 'indep', label: 'Bağımsız ikinci kaynak', ok: indep >= 2 },
      { k: 'imint', label: 'Görüntü teyidi (IMINT)', ok: has(function (r) { return r.kind === 'IMINT'; }) },
      { k: 'humint', label: 'Birinci el tanık / saha raporu (HUMINT)', ok: has(function (r) { return r.kind === 'HUMINT'; }) },
      { k: 'coord', label: 'Kesin koordinat (≤1 km)', ok: has(function (r) { return r.precisionKm != null && r.precisionKm <= 1; }) },
      { k: 'official', label: 'Resmî açıklama', ok: has(function (r) { var s = sources[r.sourceId]; return s && s.official; }) },
      { k: 'time', label: 'Zaman tutarlılığı (±2 sa)', ok: reports.length < 2 || (Math.max.apply(null, reports.map(function (r) { return r.ts; })) - Math.min.apply(null, reports.map(function (r) { return r.ts; }))) < 2 * util.HOUR },
    ];
    if (ev.indexOf('hava') >= 0 || ev.indexOf('parazit') >= 0 || ev.indexOf('sevkiyat') >= 0) items.push({ k: 'rf', label: 'Sinyal / RF izi', ok: has(function (r) { return r.kind === 'RF'; }) });
    return { items: items, count: items.filter(function (i) { return !i.ok; }).length };
  }

  var ALT = {
    patlama: [
      ['Endüstriyel kaza / yangın', 'Liman/tesis altyapısında kaza ikincil patlamalara yol açabilir.'],
      ['Planlı imha veya tatbikat', 'Önceden duyurulmuş tatbikat/imha faaliyeti yanlış yorumlanmış olabilir.'],
    ],
    sevkiyat: [
      ['Rutin rotasyon / lojistik ikmal', 'Birlik değişimi veya ikmal hareketi saldırı hazırlığı gibi görünebilir.'],
      ['Aldatma (maskirovka) hareketi', 'Görünür hareket asıl niyeti gizlemek için kasıtlı olabilir.'],
    ],
    parazit: [
      ['Sivil/ticari kaynaklı girişim', 'Arızalı verici, radar ya da uydu bağlantısı bölgesel GNSS bozulmasına yol açabilir.'],
      ['İyonosferik / uzay havası etkisi', 'Jeomanyetik fırtınalar GNSS doğruluğunu geniş alanda düşürür.'],
    ],
    hava: [
      ['Sivil hava trafiği / yanlış tanımlama', 'Transponder kapalı sivil uçuş ya da kuş sürüsü yanlış sınıflandırılmış olabilir.'],
      ['Duyurulmuş tatbikat (NOTAM)', 'NOTAM kapsamında planlı uçuş faaliyeti olabilir.'],
    ],
    deniz: [
      ['AIS veri hatası / sahte AIS', 'AIS sinyalleri kasıtlı ya da teknik olarak yanlış konum verebilir.'],
      ['Rutin ticari trafik', 'Mevsimsel ticari yoğunluk anormallik gibi yorumlanabilir.'],
    ],
    enerji: [['Teknik arıza / aşırı yük', 'Sabotaj yerine şebeke arızası olası.']],
    ateskes: [['Diplomatik sinyal (bağlayıcı değil)', 'Açıklama niyet beyanı olup sahada karşılığı olmayabilir.']],
    siber: [['Teknik kesinti / bakım', 'Hizmet kesintisi saldırıdan bağımsız bakım kaynaklı olabilir.']],
    sinir: [['Rutin sınır devriyesi', 'Olağan devriye faaliyeti ihlal olarak raporlanmış olabilir.']],
  };

  function devilsAdvocate(cluster, reports, ev) {
    var hyps = [{ h: 'Ana tez: olay raporlandığı gibi gerçekleşti', main: true }];
    (cluster.events || []).forEach(function (e) { (ALT[e] || []).forEach(function (a) { hyps.push({ h: a[0], why: a[1] }); }); });
    hyps.push({ h: 'Dezenformasyon / eski görüntü geri dönüşümü', why: 'Önceki bir olayın görsel ya da metni yeniden dolaşıma sokulmuş olabilir.' });
    if (ev.circular > 0) hyps.push({ h: 'Dairesel raporlama', why: ev.circular + ' rapor aynı kökenden beslenen kaynaklardan geliyor; bağımsız teyit sanılabilir.' });

    var hasImint = !ev.missing.items.filter(function (i) { return i.k === 'imint'; })[0].ok ? false : true;
    hyps.forEach(function (h) {
      var lehine = [], aleyhine = [];
      if (h.main) {
        lehine.push(ev.supporters.length + ' teyit eden rapor');
        if (hasImint) lehine.push('Görüntü teyidi mevcut');
        if (ev.deniers.length) aleyhine.push(ev.deniers.length + ' yalanlama');
        if (ev.independent < 2) aleyhine.push('Tek bağımsız köken');
      } else if (/Dezenformasyon/.test(h.h)) {
        if (!hasImint) lehine.push('Bağımsız görüntü yok'); else aleyhine.push('Güncel görüntü teyidi var');
        if (ev.independent >= 3) aleyhine.push(ev.independent + ' bağımsız köken');
      } else if (/Dairesel/.test(h.h)) {
        lehine.push(ev.circular + ' kopya-köken rapor');
        if (ev.independent >= 2) aleyhine.push(ev.independent + ' bağımsız köken yine de var');
      } else {
        if (ev.deniers.length) lehine.push('Yalanlama bu açıklamayla uyumlu');
        if (ev.contradictions.length) lehine.push(ev.contradictions.length + ' çelişki ana tezi zayıflatıyor');
        if (ev.independent >= 3 && hasImint) aleyhine.push('Çok kaynaklı + görüntü teyidi');
        if (!lehine.length) lehine.push('Dışlayan kanıt yok');
      }
      h.lehine = lehine; h.aleyhine = aleyhine; h.tutarsizlik = aleyhine.length;
    });
    return hyps.sort(function (a, b) { return a.tutarsizlik - b.tutarsizlik || (b.lehine.length - a.lehine.length); });
  }

  function buildAnalysis(cluster, reports, sources, ev) {
    var sorted = reports.slice().sort(function (a, b) { return a.ts - b.ts; });
    var ham = sorted.slice(0, 3).map(function (r) { var s = sources[r.sourceId]; return '[' + util.hhmm(r.ts) + ' · ' + (s ? s.name : r.sourceId) + '] “' + (r.body || r.title) + '”'; }).join('\n');
    var parts = [];
    parts.push(reports.length + ' rapordan ' + ev.supporters.length + '’i olayı teyit ediyor (' + ev.independent + ' bağımsız köken).');
    if (ev.deniers.length) parts.push(ev.deniers.length + ' rapor yalanlıyor; ' + ev.contradictions.length + ' çelişki köprüsü var.');
    if (ev.circular > 0) parts.push(ev.circular + ' rapor dairesel (aynı kökenli) — bağımsız sayılmadı.');
    var lead = ev.alternatives[0];
    parts.push(lead.main ? 'En az tutarsız hipotez ana tezdir.' : 'Dikkat: en az tutarsız hipotez “' + lead.h + '”.');
    var unknowns = ev.missing.items.filter(function (i) { return !i.ok; }).map(function (i) { return i.label + ' yok'; });
    (cluster.openQuestions || []).forEach(function (q) { unknowns.push(q); });
    if (!unknowns.length) unknowns.push('Faillik ve niyet doğrulanmadı');
    return schema.analysis(ham, parts.join(' '), ev.reliability, ev.credibility, unknowns);
  }

  function canMarkVerified(ev) {
    var reasons = [];
    if (ev.credibility > 2) reasons.push('Bilgi doğruluğu ' + ev.credibility + ' — en az 2 (muhtemelen doğru) gerekli');
    if (ev.contradictions.length) reasons.push(ev.contradictions.length + ' çözülmemiş çelişki');
    if (ev.independent < 2) reasons.push('En az 2 bağımsız köken gerekli');
    return { ok: !reasons.length, reasons: reasons };
  }

  HI.scoring = { detectStance: detectStance, evaluate: evaluate, contradictions: contradictions, devilsAdvocate: devilsAdvocate, canMarkVerified: canMarkVerified, bestRel: bestRel };
  if (typeof module !== 'undefined') module.exports = HI.scoring;
})(typeof globalThis !== 'undefined' ? globalThis : this);
