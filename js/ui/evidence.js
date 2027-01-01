/* HAREKÂT-İZ — Sağ Sütun: Çapraz Doğrulama & Kanıt Paneli */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema, scoring = HI.scoring, icons = HI.icons;

  function renderEvidence(el, state, actions) {
    var item = state.view.filter(function (v) { return v.cluster.id === state.selectedId; })[0] || state.view[0];
    if (!item) {
      el.body.innerHTML = '<div class="ev-card muted">Seçili iz yok. Sol akıştan veya haritadan bir küme seçin.</div>';
      el.wf.innerHTML = '';
      return;
    }

    var cl = item.cluster, ev = item.eval, an = ev.analysis;
    var reg = state.engine.regions[cl.regionId];
    var relPct = Math.round(((5 - Math.max(0, 'ABCDEF'.indexOf(ev.reliability))) / 5) * 100);
    var credPct = Math.round(((6 - ev.credibility) / 5) * 100);
    var codeCol = ev.credibility <= 2 ? 'var(--cyan)' : ev.contradictions.length ? 'var(--amber)' : ev.credibility >= 5 ? 'var(--red)' : 'var(--ink-1)';

    // Tür dağılımı (HUMINT/IMINT/OSINT/RF)
    var kindBars = Object.keys(schema.KINDS).map(function (k) {
      var stat = ev.kinds[k] || { n: 0, pct: 0 };
      var meta = schema.KINDS[k];
      return '<div class="adm-row">' +
        '<div class="adm-row-h"><span>' + icons.kindIcon(k, 10) + ' ' + meta.label + ' (' + stat.n + ')</span><span class="mono">' + stat.pct + '%</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + stat.pct + '%;background:' + meta.color + '"></div></div>' +
      '</div>';
    }).join('');

    // Çelişki VS kutuları
    var repMap = {}; item.reports.forEach(function (r) { repMap[r.id] = r; });
    var contraHtml = '';
    if (ev.contradictions.length) {
      contraHtml = '<div class="ev-card" style="border-color:rgba(245,158,11,0.45)">' +
        '<div class="ev-sec-head"><span style="color:#FCD34D">⚡ ÇELİŞKİ TESPİTİ (' + ev.contradictions.length + ')</span><span class="pill pill-amber">İNCELEME GEREKLİ</span></div>' +
        ev.contradictions.slice(0, 3).map(function (c) {
          var ra = repMap[c.a], rb = repMap[c.b];
          var sa = ra ? state.engine.sources[ra.sourceId] : null, sb = rb ? state.engine.sources[rb.sourceId] : null;
          return '<div class="vs-box">' +
            '<div class="vs-why">' + util.esc(c.why) + '</div>' +
            '<div class="vs-cols">' +
              '<div class="vs-side"><div class="mono" style="font-size:9.5px;color:var(--cyan)">' + util.esc(sa ? sa.name : '') + ' (' + (sa ? sa.reliability : '?') + ')</div><div>' + util.esc(ra ? ra.title : '') + '</div></div>' +
              '<div class="vs-tag">VS</div>' +
              '<div class="vs-side"><div class="mono" style="font-size:9.5px;color:var(--amber)">' + util.esc(sb ? sb.name : '') + ' (' + (sb ? sb.reliability : '?') + ')</div><div>' + util.esc(rb ? rb.title : '') + '</div></div>' +
            '</div></div>';
        }).join('') +
      '</div>';
    }

    // Dairesel raporlama uyarısı
    var circHtml = ev.circular > 0
      ? '<div class="hyg-box bilinmeyen" style="margin-top:6px"><div class="hyg-lbl"><span>DAİRESEL RAPORLAMA UYARISI</span><span class="mono">-' + ev.circular + '</span></div><p class="hyg-txt" style="font-size:11px">' + ev.circular + ' rapor aynı kökenden (sendikasyon) geliyor; bağımsız kaynak sayısına eklenmedi.</p></div>'
      : '';

    // Rapor kronolojisi
    var reportsHtml = item.reports.slice().sort(function (a, b) { return a.ts - b.ts; }).map(function (r) {
      var s = state.engine.sources[r.sourceId] || {};
      var stanceLabel = r.stance === 'teyit' ? 'UYUMLU' : r.stance === 'yalanlama' ? 'ÇELİŞEN / YALANLAMA' : 'BELİRSİZ İDDİA';
      var stanceCls = r.stance === 'teyit' ? 'pill-cyan' : r.stance === 'yalanlama' ? 'pill-amber' : '';
      return '<div class="rep-row ' + r.stance + '">' +
        '<div class="rep-head">' +
          '<span>' + icons.kindIcon(r.kind, 10) + ' <strong>' + util.esc(s.name || r.sourceId) + '</strong> · ' + (s.reliability || '?') + ' · ' + util.hhmm(r.ts) + '</span>' +
          '<span class="pill ' + stanceCls + '">' + stanceLabel + '</span>' +
        '</div>' +
        '<div style="color:var(--ink-1);font-weight:600;margin-bottom:2px">' + util.esc(r.title) + '</div>' +
        '<div class="muted" style="font-size:11px">“' + util.esc(r.analysis.ham) + '”</div>' +
      '</div>';
    }).join('');

    // Eksik veri sayacı
    var missHtml = '<div class="miss-grid">' + ev.missing.items.map(function (m) {
      return '<div class="miss-item ' + (m.ok ? 'ok' : 'no') + '"><span>' + (m.ok ? '✓' : '✕') + '</span><span>' + util.esc(m.label) + '</span></div>';
    }).join('') + '</div>';

    // Şeytanın Avukatı (ACH)
    var achHtml = ev.alternatives.map(function (a, idx) {
      return '<div class="ach-row ' + (idx === 0 ? 'lead' : '') + '">' +
        '<div class="ach-h"><span>' + (idx === 0 ? '★ ' : '') + util.esc(a.h) + '</span><span class="pill ' + (a.tutarsizlik === 0 ? 'pill-cyan' : 'pill-amber') + '">' + a.tutarsizlik + ' tutarsızlık</span></div>' +
        (a.why ? '<div class="ach-why">' + util.esc(a.why) + '</div>' : '') +
        '<div class="ach-tags">' +
          a.lehine.map(function (x) { return '<span class="pill pill-green">+ ' + util.esc(x) + '</span>'; }).join('') +
          a.aleyhine.map(function (x) { return '<span class="pill pill-red">− ' + util.esc(x) + '</span>'; }).join('') +
        '</div></div>';
    }).join('');

    el.body.innerHTML =
      // Başlık + İki parçalı değerlendirme
      '<div class="ev-card">' +
        '<div class="sc-badges" style="margin-bottom:4px">' +
          '<span class="pill mono">' + cl.id.toUpperCase() + '</span>' +
          icons.statusPill(cl.status) +
          icons.sevPill(ev.severity) +
          (reg ? '<span class="pill">' + util.esc(reg.name) + '</span>' : '') +
          (item.past ? '<span class="pill pill-amber">GEÇMİŞ KESİT</span>' : '') +
        '</div>' +
        '<h2 class="ev-title">' + util.esc(cl.title) + '</h2>' +
        '<div class="mono muted" style="font-size:10px;margin-bottom:10px">' +
          (cl.lat != null ? util.dms(cl.lat, cl.lon) : 'Konum yok') + ' · İlk: ' + util.hhmm(cl.firstTs) + ' · Son: ' + util.hhmm(cl.lastTs) +
        '</div>' +
        '<div class="admiralty-grid">' +
          '<div class="adm-code-box">' +
            '<div class="adm-code" style="color:' + codeCol + '">' + ev.code + '</div>' +
            '<div class="adm-lvl" style="color:' + codeCol + '">' + ev.level + '</div>' +
          '</div>' +
          '<div class="adm-parts">' +
            '<div class="adm-row">' +
              '<div class="adm-row-h"><span>Kaynak Güvenilirliği (' + ev.reliability + ')</span><span class="mono">' + schema.RELIABILITY[ev.reliability] + '</span></div>' +
              '<div class="bar-track"><div class="bar-fill green" style="width:' + relPct + '%"></div></div>' +
            '</div>' +
            '<div class="adm-row">' +
              '<div class="adm-row-h"><span>Bilgi Doğruluğu (' + ev.credibility + ')</span><span class="mono">' + schema.CREDIBILITY[ev.credibility] + '</span></div>' +
              '<div class="bar-track"><div class="bar-fill ' + (ev.credibility >= 4 ? 'amber' : '') + '" style="width:' + credPct + '%"></div></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        circHtml +
      '</div>' +

      // ZORUNLU BİLGİ HİJYENİ 4 ALANI
      '<div class="ev-card">' +
        '<div class="ev-sec-head"><span>BİLGİ HİJYENİ · ZORUNLU 4 ALAN</span><span class="pill pill-green">DOĞRULANDI</span></div>' +
        '<div class="hygiene-grid">' +
          '<div class="hyg-box ham"><div class="hyg-lbl"><span>1. HAM VERİ (DOĞRUDAN ALINTI)</span><span class="mono">' + item.reports.length + ' kayıt</span></div><p class="hyg-txt">' + util.esc(an.ham) + '</p></div>' +
          '<div class="hyg-box cikarim"><div class="hyg-lbl"><span>2. ÇIKARIM / YORUM</span><span>AYRIŞTIRILMIŞ</span></div><p class="hyg-txt">' + util.esc(an.cikarim) + '</p></div>' +
          '<div class="hyg-box guven"><div class="hyg-lbl"><span>3. GÜVEN SEVİYESİ</span><span class="mono">' + an.guven.kaynak + an.guven.bilgi + ' · ' + an.guven.seviye + '</span></div><p class="hyg-txt">Kaynak: ' + schema.RELIABILITY[an.guven.kaynak] + ' · Bilgi: ' + schema.CREDIBILITY[an.guven.bilgi] + ' (' + ev.independent + ' bağımsız köken)</p></div>' +
          '<div class="hyg-box bilinmeyen"><div class="hyg-lbl"><span>4. BİLİNMEYENLER</span><button id="btnAddUnknown" class="mono" style="color:var(--amber);text-decoration:underline">+ EKLE</button></div><ul class="hyg-list">' +
            an.bilinmeyenler.map(function (u) { return '<li>' + util.esc(u) + '</li>'; }).join('') +
          '</ul></div>' +
        '</div>' +
      '</div>' +

      contraHtml +

      // Kaynak türleri + Raporlar
      '<div class="ev-card">' +
        '<div class="ev-sec-head"><span>UYUMLU / ÇELİŞEN RAPORLAR</span><span class="mono">' + ev.supporters.length + ' uyumlu · ' + ev.deniers.length + ' çelişen</span></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:9px">' + kindBars + '</div>' +
        reportsHtml +
      '</div>' +

      // Eksik veri sayacı
      '<div class="ev-card">' +
        '<div class="ev-sec-head"><span>EKSİK VERİ SAYACI</span><span class="pill ' + (ev.missing.count ? 'pill-amber' : 'pill-cyan') + '">' + ev.missing.count + ' EKSİK</span></div>' +
        missHtml +
      '</div>' +

      // Şeytanın Avukatı (ACH)
      '<div class="ev-card">' +
        '<div class="ev-sec-head"><span>ŞEYTANIN AVUKATI · ALTERNATİF AÇIKLAMALAR (ACH)</span><span class="mono">En az tutarsız üstte</span></div>' +
        achHtml +
      '</div>';

    // Bilinmeyen ekle düğmesi
    var btnAddU = el.body.querySelector('#btnAddUnknown');
    if (btnAddU) btnAddU.onclick = function () { actions.addUnknown(cl.id); };

    // Alt Doğrulama İş Akışı çubuğu
    var gate = scoring.canMarkVerified(ev);
    el.wf.innerHTML =
      (!gate.ok ? '<div class="wf-gate">⚠ Doğrulama kapısı: ' + util.esc(gate.reasons[0]) + '</div>' : '<div class="wf-gate" style="color:var(--cyan)">✓ Doğrulama kriterleri sağlandı</div>') +
      '<div class="wf-btns">' +
        '<button class="wf-btn send" data-wf="DOGRULAMADA">→ DOĞRULAMA’YA GÖNDER</button>' +
        '<button class="wf-btn verify" data-wf="DOGRULANDI">' + (gate.ok ? '✓ DOĞRULANDI' : '✓ DOĞRULANDI (GEREKÇELİ)') + '</button>' +
        '<button class="wf-btn conflict" data-wf="CELISKILI">⚡ ÇELİŞKİLİ İŞARETLE</button>' +
        '<button class="wf-btn reject" data-wf="REDDEDILDI">✕ REDDET / YANLIŞ ALARM</button>' +
      '</div>';

    el.wf.querySelectorAll('[data-wf]').forEach(function (b) {
      b.onclick = function () { actions.setStatus(cl.id, b.getAttribute('data-wf'), gate); };
    });
  }

  HI.uiEvidence = { render: renderEvidence };
})(typeof globalThis !== 'undefined' ? globalThis : this);
