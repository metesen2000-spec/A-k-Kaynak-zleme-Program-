/* HAREKÂT-İZ — Sol Sütun: Canlı Haber Akışı (Flow) */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema, icons = HI.icons;

  function renderFlow(el, state, actions) {
    var view = state.view;
    var counts = {
      tumu: view.length,
      kritik: view.filter(function (v) { return v.eval.severity >= 4; }).length,
      celiskili: view.filter(function (v) { return v.eval.contradictions.length > 0 || v.cluster.status === 'CELISKILI'; }).length,
    };

    var filtered = view.filter(function (v) {
      if (state.flowTab === 'kritik' && v.eval.severity < 4) return false;
      if (state.flowTab === 'celiskili' && !v.eval.contradictions.length && v.cluster.status !== 'CELISKILI') return false;
      if (state.kindFilter && !v.eval.kinds[state.kindFilter]) return false;
      if (state.regionFilter && v.cluster.regionId !== state.regionFilter) return false;
      if (state.search) {
        var q = state.search.toLocaleLowerCase('tr-TR');
        var reg = state.engine.regions[v.cluster.regionId];
        var hay = (v.cluster.title + ' ' + v.cluster.id + ' ' + (reg ? reg.name : '') + ' ' + v.eval.analysis.cikarim).toLocaleLowerCase('tr-TR');
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) {
      return b.cluster.lastTs - a.cluster.lastTs;
    });

    // Sekme sayıları
    el.tabs.innerHTML = [
      ['tumu', 'TÜMÜ', counts.tumu],
      ['kritik', 'KRİTİK', counts.kritik],
      ['celiskili', 'ÇELİŞKİLİ', counts.celiskili],
    ].map(function (t) {
      return '<button class="flow-tab ' + (state.flowTab === t[0] ? 'active' : '') + '" data-tab="' + t[0] + '">' +
        t[1] + ' <span class="mono">(' + t[2] + ')</span></button>';
    }).join('');

    // Kaynak türü filtreleri (çift kodlama)
    var kindChips = '<button class="kind-chip ' + (!state.kindFilter ? 'active' : '') + '" data-kind="">TÜM TÜRLER</button>' +
      Object.keys(schema.KINDS).map(function (k) {
        return '<button class="kind-chip ' + (state.kindFilter === k ? 'active' : '') + '" data-kind="' + k + '">' +
          icons.kindIcon(k, 10) + ' ' + schema.KINDS[k].label + '</button>';
      }).join('');
    if (state.regionFilter && state.engine.regions[state.regionFilter]) {
      kindChips += '<button class="kind-chip active" data-clear-region="1" style="border-color:var(--cyan);color:var(--cyan)">✕ ' + util.esc(state.engine.regions[state.regionFilter].name) + '</button>';
    }
    el.kinds.innerHTML = kindChips;

    // Okuma kilidi durumu
    el.lockBtn.classList.toggle('active', state.readLock);
    el.lockBtn.innerHTML = state.readLock ? '🔒 KİLİTLİ' : '🔓 KİLİT';
    if (state.readLock && state.queuedNew > 0) {
      el.lockBanner.classList.remove('hidden');
      el.lockBanner.innerHTML = '<span>Okuma kilidi aktif · +' + state.queuedNew + ' yeni rapor kuyrukta</span><button id="btnFlushLock">AKTAR</button>';
      var flushBtn = el.lockBanner.querySelector('#btnFlushLock');
      if (flushBtn) flushBtn.onclick = actions.flushLock;
    } else {
      el.lockBanner.classList.add('hidden');
    }

    // İstatistik özeti
    var st = state.engine.stats;
    el.stats.textContent = filtered.length + ' küme · ' + st.ingested + ' rapor · ' + st.duplicates + ' kopya elendi';

    // Kart listesi (CSS haber akışı stili + zorunlu 4 alan özeti)
    if (!filtered.length) {
      el.list.innerHTML = '<div class="ev-card muted" style="text-align:center;padding:24px 12px">Seçili filtrelere uyan istihbarat kümesi yok.</div>';
    } else {
      el.list.innerHTML = filtered.map(function (v) {
        var cl = v.cluster, ev = v.eval, an = ev.analysis;
        var reg = state.engine.regions[cl.regionId];
        var tone = ev.severity >= 5 ? 'tone-red' : (ev.contradictions.length || cl.status === 'CELISKILI') ? 'tone-amber' : cl.status === 'DOGRULANDI' ? 'tone-cyan' : '';
        var dups = v.reports.reduce(function (s, r) { return s + (r.dupCount || 0); }, 0);
        var kindsHtml = Object.keys(ev.kinds).map(function (k) {
          return '<span title="' + schema.KINDS[k].label + ' (' + ev.kinds[k].n + ')">' + icons.kindIcon(k, 11) + '</span>';
        }).join('');
        var codeCls = ev.credibility <= 2 ? 'pill-cyan' : ev.contradictions.length ? 'pill-amber' : ev.credibility >= 5 ? 'pill-red' : '';
        var firstHam = an.ham.split('\n')[0];

        return '<article class="story-card ' + tone + (cl.id === state.selectedId ? ' selected' : '') + '" data-cluster="' + cl.id + '">' +
          '<div class="sc-top">' +
            '<div class="sc-badges">' +
              icons.statusPill(cl.status) +
              '<span class="pill ' + codeCls + '" title="Kaynak Güvenilirliği + Bilgi Doğruluğu">' + ev.code + '</span>' +
              icons.sevPill(ev.severity) +
            '</div>' +
            '<span class="sc-time">' + util.hhmm(cl.lastTs) + ' · ' + util.ago(cl.lastTs, state.now) + '</span>' +
          '</div>' +
          '<h3 class="sc-title">' + util.esc(cl.title) + '</h3>' +
          '<p class="sc-summary">' + util.esc(an.cikarim) + '</p>' +
          '<div class="sc-meta">' +
            '<span class="sc-kinds">' + kindsHtml + '<span>' + v.reports.length + ' rapor · ' + ev.independent + ' bağımsız' + (dups ? ' · ' + dups + ' kopya' : '') + '</span></span>' +
            '<span>' + util.esc(reg ? reg.code : 'GENEL') + '</span>' +
          '</div>' +
          '<div class="sc-hygiene">' +
            '<div class="sc-hyg-item"><span class="sc-hyg-k">Ham Veri</span><span class="sc-hyg-v">' + util.esc(firstHam) + '</span></div>' +
            '<div class="sc-hyg-item"><span class="sc-hyg-k">Bilinmeyenler (' + an.bilinmeyenler.length + ')</span><span class="sc-hyg-v">' + util.esc(an.bilinmeyenler[0]) + '</span></div>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    // Kaynak sağlığı kalp atışı şeridi
    var srcs = Object.keys(state.engine.sources).map(function (id) { return state.engine.sources[id]; });
    var okN = 0, warnN = 0, badN = 0;
    var dots = srcs.map(function (s) {
      var h = state.engine.sourceHealth(s, state.now);
      if (h.state === 'ok') okN++; else if (h.state === 'gecikmeli') warnN++; else badN++;
      return '<span class="hdot ' + h.state + '" title="' + util.esc(s.name) + ' (' + s.channel + ') · son çekim: ' + util.ago(s.lastOk, state.now) + '"></span>';
    }).join('');
    el.health.innerHTML =
      '<span class="muted">KAYNAK SAĞLIĞI: <strong style="color:var(--ink-1)">' + okN + '/' + srcs.length + '</strong>' +
      (warnN ? ' <span style="color:var(--amber)">· ' + warnN + ' gecikmeli</span>' : '') +
      (badN ? ' <span style="color:var(--red)">· ' + badN + ' kopuk</span>' : '') + '</span>' +
      '<div class="health-dots">' + dots + '</div>';
  }

  HI.uiFlow = { render: renderFlow };
})(typeof globalThis !== 'undefined' ? globalThis : this);
