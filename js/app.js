/* HAREKÂT-İZ — Ana uygulama denetleyicisi
 * Tek ekranda senkronize 4 bileşen + modüller + çevrimdışı yerel depo + düşük bant senkronizasyon.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema, ingest = HI.ingest, alertsMod = HI.alerts, syncMod = HI.sync, icons = HI.icons;

  var state = {
    mode: 'akis', // 'akis' | 'dogrulama' | 'brifing' | 'uyari' | 'senkron' | 'kolaj'
    net: 'izole', // 'izole' | 'offline' | 'senkron'
    linkId: 'vhf',
    now: Date.now(),
    sliderHours: 0, // -48 .. 0 (0 = canlı)
    timeAt: null,
    playing: false,
    flowTab: 'tumu',
    kindFilter: '',
    regionFilter: '',
    search: '',
    readLock: false,
    queuedNew: 0,
    selectedId: null,
    mobilePane: 'map',
    engine: null,
    store: null,
    sim: null,
    outbox: null,
    map: null,
    rules: alertsMod.DEFAULT_RULES.slice(),
    alarms: [],
    firedAlarms: {},
    view: [],
    lastMergeDemo: '',
    liveCollector: null,
  };

  function $(id) { return document.getElementById(id); }

  function toast(msg, tone) {
    var stack = $('toastStack'); if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (tone || '');
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () { el.remove(); }, 4200);
  }

  function beep() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      var ctx = new AC(), osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'triangle'; osc.frequency.value = 880; g.gain.value = 0.04;
      osc.connect(g); g.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.14);
    } catch (_) {}
  }

  function refreshView() {
    state.timeAt = state.sliderHours < 0 ? state.now + state.sliderHours * util.HOUR : null;
    state.view = state.engine.viewAt(state.timeAt);
    if (!state.selectedId || !state.view.some(function (v) { return v.cluster.id === state.selectedId; })) {
      var preferred = state.view.filter(function (v) { return v.eval.contradictions.length > 0; }).sort(function (a, b) {
        return Object.keys(b.eval.kinds).length - Object.keys(a.eval.kinds).length || b.reports.length - a.reports.length;
      })[0] || state.view[0];
      state.selectedId = preferred ? preferred.cluster.id : null;
    }
  }

  function evaluateAlarmsForCluster(cl) {
    var newly = alertsMod.evaluate(cl, state.rules, state.firedAlarms, state.now);
    if (newly.length) {
      newly.forEach(function (a) {
        state.alarms.unshift(a);
        state.outbox.push('alarm', a.clusterId, { sev: a.severity, rule: a.ruleName, title: a.title });
        state.store.appendAudit('ALARM', a.clusterId, { rule: a.ruleName, sev: a.severity });
        if (a.notify === 'sesli' || a.notify === 'ikisi') beep();
      });
      toast('▲ ALARM: ' + newly[0].title + ' (Ş' + newly[0].severity + ')', newly[0].severity >= 5 ? 'red' : 'amber');
    }
  }

  function renderTopbar() {
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode') === state.mode);
    });
    var unack = state.alarms.filter(function (a) { return !a.ack; }).length;
    var ab = $('alarmCountBadge');
    if (ab) { ab.textContent = String(unack); ab.classList.toggle('hidden', !unack); }

    // Ağ durumu
    var netBtn = $('btnNetState');
    var netMap = {
      izole: ['net-izole', 'İZOLE AĞ (DDIL)'],
      offline: ['net-offline', 'OFFLINE'],
      senkron: ['net-senkron', 'SENKRON (' + syncMod.LINKS[state.linkId].label.split(' · ')[0] + ')'],
    };
    var cfg = netMap[state.net];
    netBtn.className = 'net-pill ' + cfg[0];
    var pend = state.outbox.ops.length;
    netBtn.innerHTML = '<span class="dot"></span><span>' + cfg[1] + (pend ? ' · ' + pend + ' kuyruk' : '') + '</span>';

    // Zaman kaydırıcı
    var dot = $('timeDot'), readout = $('timeReadout'), slider = $('timeSlider');
    slider.value = String(state.sliderHours);
    if (state.sliderHours === 0) {
      dot.classList.remove('past');
      readout.textContent = 'CANLI · ' + util.zulu(state.now);
    } else {
      dot.classList.add('past');
      readout.textContent = state.sliderHours + 'sa · ' + util.zulu(state.timeAt);
    }
    $('btnTimePlay').classList.toggle('active', state.playing);
  }

  function renderTensionBar() {
    var regs = Object.keys(state.engine.regions).map(function (id) {
      var r = state.engine.regions[id];
      return { r: r, score: state.engine.regionRisk(id, state.timeAt, state.view) };
    }).sort(function (a, b) { return b.score - a.score; });
    var avg = Math.round(regs.slice(0, 5).reduce(function (s, x) { return s + x.score; }, 0) / Math.max(1, Math.min(5, regs.length)));
    $('tensionGlobal').textContent = avg + '/100';
    $('tensionGlobal').style.color = icons.riskColor(avg);
    $('sectorChips').innerHTML = regs.map(function (x) {
      var col = icons.riskColor(x.score);
      var act = state.regionFilter === x.r.id ? 'border-color:var(--cyan);background:#182634;' : '';
      return '<button class="sector-chip" data-sector="' + x.r.id + '" style="' + act + '">' +
        '<span>' + util.esc(x.r.name) + '</span>' +
        '<span class="sector-score" style="color:' + col + '">' + x.score + '</span>' +
      '</button>';
    }).join('');
    $('sectorChips').querySelectorAll('[data-sector]').forEach(function (b) {
      b.onclick = function () { actions.jumpRegion(b.getAttribute('data-sector')); };
    });
  }

  function renderMapPip() {
    var pip = $('mapPip');
    var item = state.view.filter(function (v) { return v.cluster.id === state.selectedId; })[0];
    if (!item || !pip) { if (pip) pip.classList.add('hidden'); return; }
    pip.classList.remove('hidden');
    var cl = item.cluster, ev = item.eval;
    $('pipTitle').textContent = cl.id.toUpperCase() + ' · ' + ev.code + ' · ' + (ev.contradictions.length ? 'ÇELİŞKİLİ' : schema.STATUS[cl.status].label);
    $('pipCoords').textContent = cl.lat != null ? util.dms(cl.lat, cl.lon) : '—';
    $('pipStatus').textContent = item.reports.length + ' rapor · Ş' + ev.severity;
    icons.drawTacticalPip($('pipCanvas'), cl, ev, state.map ? state.map.base : 'topo');
  }

  function renderWorkspace() {
    var ws = $('workspace'), modHost = $('moduleHost');
    var isSplit = state.mode === 'akis' || state.mode === 'dogrulama';
    ws.className = 'workspace mode-' + state.mode;
    ws.setAttribute('data-mobile-pane', state.mobilePane);
    $('paneLeft').classList.toggle('hidden', !isSplit);
    $('paneCenter').classList.toggle('hidden', !isSplit);
    $('paneRight').classList.toggle('hidden', !isSplit);
    modHost.classList.toggle('hidden', isSplit);

    if (state.mode !== 'kolaj') HI.uiModules.destroyCollageMap();

    renderTopbar();

    if (isSplit) {
      HI.uiFlow.render({
        tabs: $('flowTabs'), kinds: $('kindFilters'), list: $('flowList'),
        lockBtn: $('btnReadLock'), lockBanner: $('lockBanner'), stats: $('flowStats'), health: $('sourceHealth'),
      }, state, actions);

      HI.uiEvidence.render({ body: $('evidenceBody'), wf: $('evidenceWf') }, state, actions);

      if (state.map) {
        state.map.setSelected(state.selectedId);
        state.map.setData({
          view: state.view,
          regions: Object.keys(state.engine.regions).map(function (id) { return state.engine.regions[id]; }),
          jamming: HI.seed.JAMMING,
          riskFn: function (id) { return state.engine.regionRisk(id, state.timeAt, state.view); },
          now: state.timeAt || state.now,
        });
        state.map.resize();
      }
      renderTensionBar();
      renderMapPip();
    } else if (state.mode === 'uyari') {
      HI.uiModules.renderWarnings(modHost, state, actions);
    } else if (state.mode === 'brifing') {
      HI.uiModules.renderBriefing(modHost, state, actions);
    } else if (state.mode === 'senkron') {
      HI.uiModules.renderSync(modHost, state, actions);
    } else if (state.mode === 'kolaj') {
      HI.uiModules.renderCollage(modHost, state, actions);
    }

    document.querySelectorAll('#mobileNav [data-mpane]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mpane') === state.mobilePane && isSplit);
    });
  }

  /* ================= MODALLAR (Snapshot/Denetim, Kaynak Sağlığı, RSS/JSON İçe Aktar) ================= */
  function openModal(title, html, onBind) {
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = html;
    $('modalBackdrop').classList.remove('hidden');
    if (onBind) onBind($('modalBody'));
  }
  function closeModal() { $('modalBackdrop').classList.add('hidden'); }

  function showAuditModal() {
    var snaps = state.store._snaps || [];
    var check = state.store.verifyAudit();
    var html =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<span class="pill ' + (check.ok ? 'pill-green' : 'pill-red') + '">' + (check.ok ? '✓ SHA-256 Zinciri Sağlam (' + check.length + ' kayıt)' : '✕ Zincir Kırık') + '</span>' +
        '<button class="icon-btn primary" id="mTakeSnap">📷 Yeni Anlık Görüntü Al</button>' +
      '</div>' +
      '<div class="ev-sec-head" style="margin-top:6px">ANLIK GÖRÜNTÜLER (SNAPSHOTS · ' + snaps.length + ')</div>' +
      (snaps.length ? snaps.slice(0, 6).map(function (s) {
        return '<div class="rep-row"><div class="rep-head"><strong>' + util.esc(s.label) + '</strong><span class="mono muted">' + util.zulu(s.ts) + '</span></div>' +
          '<div class="mono muted" style="font-size:10px">' + s.clusters + ' küme · ' + s.reports + ' rapor · SHA-256: ' + s.hash.slice(0, 28) + '…</div></div>';
      }).join('') : '<div class="muted">Henüz anlık görüntü alınmadı.</div>') +
      '<div class="ev-sec-head" style="margin-top:6px">DENETİM İZİ (SON 15 İŞLEM)</div>' +
      state.store.audit.slice(-15).reverse().map(function (a) {
        return '<div class="rep-row"><div class="rep-head"><span>#' + a.seq + ' <strong>' + util.esc(a.action) + '</strong> · ' + util.esc(a.target) + '</span><span class="mono muted">' + util.hhmm(a.ts) + ' · ' + a.hash.slice(0, 12) + '</span></div>' +
          '<div class="mono muted" style="font-size:10px">' + util.esc(a.actor + ' · ' + (typeof a.detail === 'string' ? a.detail : JSON.stringify(a.detail))) + '</div></div>';
      }).join('');
    openModal('Anlık Görüntü & SHA-256 Denetim İzi', html, function (body) {
      var b = body.querySelector('#mTakeSnap');
      if (b) b.onclick = function () { actions.takeSnapshot(); showAuditModal(); };
    });
  }

  function showHealthModal() {
    var sources = state.liveCollector ? state.liveCollector.sources : [];
    var liveRows = sources.map(function (s) {
      var live = state.engine.sources[s.id] || s;
      var h = live.lastError ? 'kopuk' : live.lastOk ? 'ok' : 'gecikmeli';
      var cls = h === 'ok' ? 'pill-green' : h === 'gecikmeli' ? 'pill-amber' : 'pill-red';
      var status = live.lastErrorText ? 'Hata: ' + live.lastErrorText : (live.lastOk ? 'Son başarılı: ' + util.ago(live.lastOk, state.now) : 'Henüz çekilmedi');
      return '<div class="rep-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        '<div style="min-width:0"><div><strong>' + util.esc(s.name) + '</strong> <span class="pill mono">' + util.esc(s.type || 'rss') + '</span> <span class="pill mono">' + util.esc(s.reliability || 'C') + '</span></div>' +
        '<div class="mono muted" style="font-size:10px;overflow-wrap:anywhere">' + util.esc(s.feedUrl) + '</div>' +
        '<div class="mono muted" style="font-size:10px">' + util.esc(status) + '</div></div>' +
        '<div style="display:flex;gap:5px;align-items:center;flex-shrink:0"><span class="pill ' + cls + '">' + (h === 'ok' ? 'ERİŞİM OK' : h === 'gecikmeli' ? 'BEKLİYOR' : 'HATA') + '</span>' +
        '<button class="icon-btn" data-toggle-live-source="' + s.id + '">' + (s.active === false ? 'PASİF' : 'AKTİF') + '</button>' +
        '<button class="icon-btn" data-delete-live-source="' + s.id + '">SİL</button></div>' +
      '</div>';
    }).join('');
    var seedRows = Object.keys(state.engine.sources).filter(function (id) { return id.indexOf('live-') !== 0; }).map(function (id) {
      var s = state.engine.sources[id], h = state.engine.sourceHealth(s, state.now);
      var cls = h.state === 'ok' ? 'pill-green' : h.state === 'gecikmeli' ? 'pill-amber' : 'pill-red';
      return '<div class="rep-row" style="display:flex;justify-content:space-between;align-items:center"><div><div>' +
        icons.kindIcon(s.kind, 11) + ' <strong>' + util.esc(s.name) + '</strong> <span class="pill mono">' + s.channel + '</span> <span class="pill mono">' + s.reliability + '</span></div>' +
        '<div class="mono muted" style="font-size:10px">Köken: ' + util.esc(s.origin) + ' · Son başarılı çekim: ' + util.ago(s.lastOk, state.now) + ' · Alınan: ' + s.okCount + '</div></div>' +
        '<span class="pill ' + cls + '">' + h.state.toUpperCase() + '</span></div>';
    }).join('');
    var html =
      '<form id="liveSourceForm" class="form-grid">' +
        '<label class="field">Kaynak adı<input name="name" placeholder="Örnek: NATO News"/></label>' +
        '<label class="field">RSS/API adresi<input name="feedUrl" placeholder="https://.../rss.xml"/></label>' +
        '<label class="field">Ana URL<input name="url" placeholder="https://..."/></label>' +
        '<label class="field">Tür<select name="type"><option value="rss">RSS 2.0 / Atom</option><option value="json">JSON Feed</option><option value="api">Resmî API</option></select></label>' +
        '<label class="field">Ülke<input name="country" placeholder="INT"/></label>' +
        '<label class="field">Dil<input name="language" placeholder="en"/></label>' +
        '<label class="field">Kategori<input name="category" placeholder="Jeopolitik"/></label>' +
        '<label class="field">Güvenilirlik<select name="reliability"><option>A</option><option selected>B</option><option>C</option><option>D</option><option>E</option></select></label>' +
        '<label class="field">Kontrol aralığı (sn)<input name="heartbeatSec" type="number" min="60" value="300"/></label>' +
        '<div style="grid-column:1/-1;display:flex;justify-content:flex-end;gap:6px"><button type="submit" class="icon-btn primary">+ KAYNAK EKLE</button><button type="button" class="icon-btn" id="btnCollectLive">ŞİMDİ ÇEK</button></div>' +
      '</form>' +
      '<div class="ev-sec-head" style="margin-top:10px">GERÇEK RSS KAYNAKLARI (' + sources.length + ')</div>' +
      (liveRows || '<div class="muted">Kaynak yok.</div>') +
      '<div class="ev-sec-head" style="margin-top:10px">TATBİKAT / İÇE AKTARMA KAYNAKLARI</div>' + seedRows;
    openModal('Gerçek Kaynaklar & Kaynak Yönetimi', html, function (body) {
      body.querySelector('#btnCollectLive').onclick = function () { actions.collectLiveFeeds(); showHealthModal(); };
      body.querySelector('#liveSourceForm').onsubmit = function (e) {
        e.preventDefault();
        var fd = new FormData(e.target);
        var source = { name: fd.get('name'), feedUrl: fd.get('feedUrl'), url: fd.get('url') || fd.get('feedUrl'), type: fd.get('type'), country: fd.get('country'), language: fd.get('language'), category: fd.get('category'), reliability: fd.get('reliability'), heartbeatSec: +fd.get('heartbeatSec') || 300, active: true };
        if (!source.name || !/^https?:\/\//i.test(source.feedUrl || '')) { toast('Kaynak adı ve geçerli http(s) adresi gerekli', 'red'); return; }
        state.liveCollector.add(source);
        state.store.kvSet('liveSources', state.liveCollector.sources);
        toast('Kaynak eklendi: ' + source.name);
        showHealthModal();
      };
      body.querySelectorAll('[data-toggle-live-source]').forEach(function (button) {
        button.onclick = function () {
          var id = button.getAttribute('data-toggle-live-source'), s = state.liveCollector.sources.find(function (x) { return x.id === id; });
          if (s) state.liveCollector.update(id, { active: s.active === false });
          state.store.kvSet('liveSources', state.liveCollector.sources);
          showHealthModal();
        };
      });
      body.querySelectorAll('[data-delete-live-source]').forEach(function (button) {
        button.onclick = function () {
          var id = button.getAttribute('data-delete-live-source');
          if (!window.confirm('Bu kaynağı silmek istiyor musunuz?')) return;
          state.liveCollector.remove(id); state.store.kvSet('liveSources', state.liveCollector.sources); showHealthModal();
        };
      });
    });
  }

  function showImportModal() {
    var sampleBulletin = 'ZAMAN: ' + new Date(state.now).toISOString() + ' | KONUM: 35.33,35.89 | HASSASİYET: 1 | BAŞLIK: Liman güney kapısında yeni yakıt dumanı\nSaha gözlem ekibi rıhtım 3 güneyinde ikinci bir duman sütunu raporladı.';
    var html =
      '<form id="formImport" style="display:flex;flex-direction:column;gap:10px">' +
        '<div class="form-grid">' +
          '<label class="field">Format<select name="fmt" id="impFmt"><option value="bulletin">Saha Bülteni (Metin)</option><option value="rss">RSS 2.0 / Atom XML</option><option value="json">JSON Feed 1.1</option></select></label>' +
          '<label class="field">Kaynak<select name="src">' +
            Object.keys(state.engine.sources).map(function (id) { var s = state.engine.sources[id]; return '<option value="' + id + '">' + util.esc(s.name) + ' (' + s.kind + ' · ' + s.reliability + ')</option>'; }).join('') +
          '</select></label>' +
        '</div>' +
        '<label class="field">İçerik (Tekilleştirme ve kümeleme boru hattından geçirilir)<textarea name="raw" id="impRaw" rows="7" class="mono" style="font-size:11px">' + util.esc(sampleBulletin) + '</textarea></label>' +
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<span class="muted" style="font-size:11px">Bilgi hijyeni şeması tüm yeni raporlara otomatik uygulanır.</span>' +
          '<button type="submit" class="icon-btn primary">İÇE AKTAR VE İŞLE</button>' +
        '</div>' +
      '</form>';
    openModal('RSS / JSON Feed / Saha Bülteni İçe Aktar', html, function (body) {
      var fmtSel = body.querySelector('#impFmt'), ta = body.querySelector('#impRaw');
      fmtSel.onchange = function () {
        if (fmtSel.value === 'rss') ta.value = '<rss><channel><item><title>Doğu Akdeniz liman bölgesinde duman</title><description>Yerel muhabir rıhtımda yoğun duman bildirdi.</description><georss:point>35.31 35.91</georss:point></item></channel></rss>';
        else if (fmtSel.value === 'json') ta.value = JSON.stringify({ items: [{ title: 'Güney sınır hattında telsiz trafiği artışı', content_text: 'Taktik VHF bandında 2.5x yoğunluk tespit edildi.', _geo: { lat: 36.81, lon: 38.1, precisionKm: 4 } }] }, null, 2);
        else ta.value = sampleBulletin;
      };
      body.querySelector('#formImport').onsubmit = function (e) {
        e.preventDefault();
        var fd = new FormData(e.target), fmt = fd.get('fmt'), src = fd.get('src'), raw = fd.get('raw');
        try {
          var items = fmt === 'rss' ? ingest.parseRSS(raw, src) : fmt === 'json' ? ingest.parseJSONFeed(JSON.parse(raw), src) : ingest.parseBulletin(raw, src);
          if (!items.length) throw new Error('Geçerli kayıt bulunamadı');
          var lastCl = null;
          items.forEach(function (it) {
            var res = state.engine.ingest(it);
            lastCl = res.cluster;
            if (res.cluster) {
              evaluateAlarmsForCluster(res.cluster);
              state.outbox.push('report.new', res.report.id, { title: res.report.title, sourceId: src });
              state.store.appendAudit('INGEST', res.report.id, { fmt: fmt, cluster: res.cluster.id, dup: !!res.dup });
            }
          });
          state.store.flush(state.engine);
          refreshView();
          if (lastCl) state.selectedId = lastCl.id;
          closeModal();
          renderWorkspace();
          toast('✓ ' + items.length + ' kayıt işlendi ve kümeye bağlandı');
        } catch (err) {
          toast('Hata: ' + err.message, 'red');
        }
      };
    });
  }

  /* ================= EYLEMLER ================= */
  var actions = {
    setMode: function (m) { state.mode = m; renderWorkspace(); },
    selectCluster: function (id, switchToMap) {
      state.selectedId = id;
      if (switchToMap) state.mode = 'akis';
      var cl = state.engine.clusters[id];
      if (cl && cl.lat != null && state.map) state.map.flyTo(cl.lon, cl.lat, state.map.mode === 'globe' ? 1.55 : 5.4);
      if (window.innerWidth <= 980 && !switchToMap) state.mobilePane = 'evidence';
      renderWorkspace();
    },
    jumpRegion: function (regId) {
      var r = state.engine.regions[regId]; if (!r) return;
      state.regionFilter = state.regionFilter === regId ? '' : regId;
      state.mode = 'akis';
      if (state.map) state.map.flyTo(r.lon, r.lat, state.map.mode === 'globe' ? 1.5 : 4.8);
      renderWorkspace();
    },
    flushLock: function () {
      state.readLock = false; state.queuedNew = 0;
      refreshView(); renderWorkspace();
    },
    setStatus: function (clusterId, nextStatus, gate) {
      var cl = state.engine.clusters[clusterId]; if (!cl) return;
      var note = '';
      if (nextStatus === 'DOGRULANDI' && gate && !gate.ok) {
        note = window.prompt('Doğrulama kapısı eksik (' + gate.reasons.join('; ') + '). Yine de DOĞRULANDI işaretlemek için komuta gerekçesi girin:');
        if (!note || !note.trim()) return;
      }
      var prev = cl.status;
      cl.status = nextStatus;
      cl.statusLocked = nextStatus === 'DOGRULANDI' || nextStatus === 'REDDEDILDI';
      cl.history.push({ ts: Date.now(), from: prev, to: nextStatus, note: note });
      state.engine.recompute(cl);
      state.outbox.push(nextStatus === 'DOGRULAMADA' ? 'verify.request' : 'cluster.status', cl.id, { status: nextStatus, note: note });
      state.store.appendAudit('STATUS_' + nextStatus, cl.id, { from: prev, to: nextStatus, note: note });
      state.store.flush(state.engine);
      refreshView();
      renderWorkspace();
      toast('✓ ' + cl.id.toUpperCase() + ' → ' + schema.STATUS[nextStatus].label + ' (denetim izine ve giden kutusuna işlendi)');
    },
    addUnknown: function (clusterId) {
      var cl = state.engine.clusters[clusterId]; if (!cl) return;
      var txt = window.prompt('Bu küme için yeni bir "Bilinmeyen" maddesi ekleyin:');
      if (!txt || !txt.trim()) return;
      cl.openQuestions.push(txt.trim());
      state.engine.recompute(cl);
      state.outbox.push('analysis.note', cl.id, { note: 'Bilinmeyen: ' + txt.trim() });
      state.store.appendAudit('ADD_UNKNOWN', cl.id, txt.trim());
      state.store.flush(state.engine);
      refreshView();
      renderWorkspace();
      toast('✓ Bilinmeyen eklendi');
    },
    takeSnapshot: function () {
      var snap = state.store.snapshot(state.engine, 'Komuta Kesiti (' + (state.sliderHours ? state.sliderHours + 'sa' : 'CANLI') + ')', state.timeAt);
      state.outbox.push('snapshot', snap.id, { hash: snap.hash.slice(0, 16), clusters: snap.clusters });
      toast('📷 Anlık görüntü alındı · SHA-256: ' + snap.hash.slice(0, 14) + '…');
      renderTopbar();
    },
    exportBriefJSON: function () {
      var payload = {
        app: 'HAREKÂT-İZ', classification: 'HİZMETE ÖZEL · SENTETİK TATBİKAT', generatedAt: new Date(state.now).toISOString(),
        auditHead: state.store.verifyAudit().head,
        items: state.view.map(function (v) { return { id: v.cluster.id, title: v.cluster.title, status: v.cluster.status, severity: v.eval.severity, analysis: v.eval.analysis }; }),
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'harekat-iz-brifing.json'; a.click();
      toast('⬇ Brifing JSON olarak indirildi');
    },
    addRule: function (rule) {
      var errs = alertsMod.validateRule(rule);
      if (errs.length) { toast(errs.join('; '), 'red'); return; }
      rule.id = util.uid('al');
      state.rules.push(rule);
      state.outbox.push('alarm.rule', rule.id, rule);
      state.store.appendAudit('RULE_ADD', rule.id, rule.name);
      state.store.kvSet('rules', state.rules);
      state.view.forEach(function (v) { evaluateAlarmsForCluster(v.cluster); });
      renderWorkspace();
      toast('✓ Alarm kuralı eklendi: ' + rule.name);
    },
    toggleRule: function (id) {
      state.rules.forEach(function (r) { if (r.id === id) r.enabled = !r.enabled; });
      state.store.kvSet('rules', state.rules);
      renderWorkspace();
    },
    deleteRule: function (id) {
      state.rules = state.rules.filter(function (r) { return r.id !== id; });
      state.store.kvSet('rules', state.rules);
      renderWorkspace();
    },
    ackAlarm: function (id) {
      state.alarms.forEach(function (a) { if (a.id === id) a.ack = true; });
      renderWorkspace();
    },
    ackAllAlarms: function () {
      state.alarms.forEach(function (a) { a.ack = true; });
      renderWorkspace();
    },
    collectLiveFeeds: function () {
      if (!state.liveCollector) return;
      toast('Gerçek kaynaklara bağlanılıyor…');
      state.liveCollector.collectAll().then(function (results) {
        var ok = results.filter(function (r) { return r.ingested || r.notModified; }).length;
        var errors = results.filter(function (r) { return r.error; }).length;
        state.store.flush(state.engine);
        refreshView();
        renderWorkspace();
        toast(ok ? 'Gerçek kaynak kontrolü: ' + ok + ' başarılı, ' + errors + ' hata' : 'Gerçek kaynaklara erişilemedi · ' + errors + ' hata', ok ? '' : 'amber');
      });
    },
    injectLiveTick: function () {
      state.now = Date.now();
      var res = state.sim.tick();
      if (!res) return;
      if (res.cluster) evaluateAlarmsForCluster(res.cluster);
      state.store.flush(state.engine);
      if (state.readLock) {
        state.queuedNew++;
        renderTopbar();
        HI.uiFlow.render({ tabs: $('flowTabs'), kinds: $('kindFilters'), list: $('flowList'), lockBtn: $('btnReadLock'), lockBanner: $('lockBanner'), stats: $('flowStats'), health: $('sourceHealth') }, state, actions);
      } else {
        refreshView();
        renderWorkspace();
      }
      if (res.dup) toast('Tekilleştirme: sendikasyon kopyası elendi → ' + res.cluster.id.toUpperCase());
      else toast('Yeni rapor: ' + res.report.title.slice(0, 52));
    },
    setLink: function (id) { state.linkId = id; renderWorkspace(); },
    drainSync: function () {
      var link = syncMod.LINKS[state.linkId];
      var sent = state.outbox.drain(link, 5);
      state.store.appendAudit('SYNC_DRAIN', link.id, { count: sent.length, remaining: state.outbox.ops.length });
      toast(sent.length ? '▲ ' + sent.length + ' paket ' + link.label + ' üzerinden aktarıldı' : 'Bütçe yetersiz veya kuyruk boş', sent.length ? '' : 'amber');
      renderWorkspace();
    },
    simConflict: function () {
      var base = '000base01:000:hq';
      var a = { hlc: state.outbox.hlc.tick(), base: base, fields: { status: 'DOGRULANDI', note: 'Tim-A teyidi' }, reportIds: ['r1', 'r2'] };
      var b = { hlc: state.outbox.hlc.tick(), base: base, fields: { status: 'CELISKILI', note: 'Tim-B yalanlama tespit etti' }, reportIds: ['r2', 'r3'] };
      var m = syncMod.merge(a, b);
      state.lastMergeDemo = 'Düğüm-A (DOĞRULANDI) + Düğüm-B (ÇELİŞKİLİ) ⇒ Sonuç: ' + m.fields.status + ' · Rapor kümesi (OR-Set): [' + m.reportIds.join(', ') + ']';
      state.store.appendAudit('SYNC_MERGE_TEST', 'sim', m.fields.conflict);
      renderWorkspace();
      toast('⚡ Eşzamanlı çakışma ihtiyatlı kuralla çözüldü: ' + m.fields.status, 'amber');
    },
  };

  /* ================= BAŞLATMA ================= */
  function bindStaticControls() {
    // Üst mod sekmeleri
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.onclick = function () { actions.setMode(b.getAttribute('data-mode')); };
    });

    // Ağ durumu döngüsü (İzole → Offline → Senkron)
    $('btnNetState').onclick = function () {
      var order = ['izole', 'offline', 'senkron'];
      state.net = order[(order.indexOf(state.net) + 1) % order.length];
      if (state.net === 'senkron' && state.outbox.ops.length) {
        var sent = state.outbox.drain(syncMod.LINKS[state.linkId], 10);
        if (sent.length) toast('▲ Senkron açık: ' + sent.length + ' bekleyen işlem aktarıldı');
      }
      renderTopbar();
    };

    // Zaman kaydırıcı
    $('timeSlider').oninput = function (e) {
      state.sliderHours = +e.target.value;
      state.playing = false;
      refreshView(); renderWorkspace();
    };
    $('btnTimeLive').onclick = function () {
      state.sliderHours = 0; state.playing = false;
      refreshView(); renderWorkspace();
    };
    $('btnTimePlay').onclick = function () {
      if (state.sliderHours === 0) state.sliderHours = -36;
      state.playing = !state.playing;
      renderTopbar();
    };

    // Akış sekmeleri & filtreler (delegasyon)
    $('flowTabs').onclick = function (e) {
      var b = e.target.closest('[data-tab]'); if (!b) return;
      state.flowTab = b.getAttribute('data-tab'); renderWorkspace();
    };
    $('kindFilters').onclick = function (e) {
      var clr = e.target.closest('[data-clear-region]');
      if (clr) { state.regionFilter = ''; renderWorkspace(); return; }
      var b = e.target.closest('[data-kind]'); if (!b) return;
      state.kindFilter = b.getAttribute('data-kind'); renderWorkspace();
    };
    $('flowSearch').oninput = function (e) { state.search = e.target.value; renderWorkspace(); };
    $('btnReadLock').onclick = function () {
      state.readLock = !state.readLock;
      if (!state.readLock && state.queuedNew) { state.queuedNew = 0; refreshView(); }
      renderWorkspace();
    };
    $('flowList').onclick = function (e) {
      var card = e.target.closest('[data-cluster]'); if (!card) return;
      actions.selectCluster(card.getAttribute('data-cluster'));
    };

    // Alt akış araçları
    $('btnHealthModal').onclick = showHealthModal;
    $('btnAuditModal').onclick = showAuditModal;
    $('btnImportModal').onclick = showImportModal;
    $('btnLivePulse').onclick = actions.injectLiveTick;
    $('modalClose').onclick = closeModal;
    $('modalBackdrop').onclick = function (e) { if (e.target === $('modalBackdrop')) closeModal(); };

    // Harita araç çubuğu
    document.querySelectorAll('[data-proj]').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('[data-proj]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.map.setMode(b.getAttribute('data-proj'));
      };
    });
    document.querySelectorAll('[data-base]').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('[data-base]').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        state.map.setBase(b.getAttribute('data-base'));
        renderMapPip();
      };
    });
    document.querySelectorAll('[data-layer]').forEach(function (b) {
      b.onclick = function () {
        var l = b.getAttribute('data-layer');
        var next = !state.map.layers[l];
        state.map.setLayer(l, next);
        b.classList.toggle(l === 'bridges' ? 'active-amber' : 'active', next);
      };
    });
    $('btnZoomIn').onclick = function () { state.map.zoomBy(1.35); };
    $('btnZoomOut').onclick = function () { state.map.zoomBy(1 / 1.35); };
    $('btnZoomReset').onclick = function () { state.map.resetView(); };

    // Mobil alt menü
    document.querySelectorAll('#mobileNav button').forEach(function (b) {
      b.onclick = function () {
        var mp = b.getAttribute('data-mpane'), mm = b.getAttribute('data-mmode');
        if (mp) { state.mode = 'akis'; state.mobilePane = mp; renderWorkspace(); }
        else if (mm) { state.mode = mm; renderWorkspace(); }
      };
    });

    // Klavye kısayolları
    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if (e.key === 'l' || e.key === 'L') $('btnReadLock').click();
      if (e.key === 's' || e.key === 'S') actions.takeSnapshot();
    });
  }

  function boot() {
    state.engine = new ingest.Engine({ now: function () { return state.now; } });
    state.store = new HI.Store({ actor: 'Analist-07' });
    state.outbox = new syncMod.Outbox('hq-07');
    state.sim = new ingest.Simulator(state.engine, HI.seed);

    state.store.open().then(function () {
      return state.store.hydrate(state.engine, HI.seed);
    }).catch(function (err) {
      console.warn('[boot] depo açılışı/yüklemesi başarısız, bellek moduna geçiliyor:', err);
      state.store.memory = true;
      return false;
    }).then(function (hydrated) {
      state.store.track(state.engine);
      if (!hydrated) {
        ingest.loadSeed(state.engine, HI.seed);
        state.store.appendAudit('INIT_SCENARIO', 'seed', 'Sentetik tatbikat senaryosu yüklendi');
        state.store.flush(state.engine);
      }
      state.store.kvGet('liveSources', HI.DEFAULT_LIVE_SOURCES).then(function (liveSources) {
        state.liveCollector = new HI.LiveFeeds(state.engine, { sources: liveSources });
        state.liveCollector.register();
        actions.collectLiveFeeds();
      }).catch(function () {
        state.liveCollector = new HI.LiveFeeds(state.engine);
        state.liveCollector.register();
      });
      // İlk alarm değerlendirmesi
      state.engine.order.forEach(function (id) {
        var cl = state.engine.clusters[id]; if (!cl) return;
        var res = alertsMod.evaluate(cl, state.rules, state.firedAlarms, cl.lastTs);
        res.forEach(function (a) { state.alarms.push(a); });
      });
      state.alarms.sort(function (a, b) { return b.ts - a.ts; });

      // Dünya haritasını başlat
      state.map = new HI.WorldMap($('worldCanvas'), {
        mode: 'flat', base: 'topo',
        view: { lon: 36.5, lat: 36.2, zoom: 3.1 },
        onSelect: function (id) { actions.selectCluster(id); },
        onRegion: function (id) { actions.jumpRegion(id); },
      });

      // Çift kodlama harita efsanesi
      $('mapLegend').innerHTML = Object.keys(schema.KINDS).map(function (k) {
        return '<span class="leg-item">' + icons.kindIcon(k, 10) + ' ' + schema.KINDS[k].label + '</span>';
      }).join('');

      bindStaticControls();
      refreshView();
      renderWorkspace();

      // Canlı akış zamanlayıcısı
      setInterval(function () {
        if (state.playing) {
          state.sliderHours = Math.min(0, state.sliderHours + 2);
          if (state.sliderHours === 0) state.playing = false;
          refreshView(); renderWorkspace();
          return;
        }
        if (state.net === 'senkron' && state.outbox.ops.length) {
          state.outbox.drain(syncMod.LINKS[state.linkId], 1);
          renderTopbar();
        }
      }, 1000);

      setInterval(function () {
        if (state.net === 'offline' || state.sliderHours < 0) return;
        actions.injectLiveTick();
      }, 24000);

      setInterval(function () {
        if (state.net === 'offline' || state.sliderHours < 0) return;
        actions.collectLiveFeeds();
      }, 5 * 60 * 1000);

      // Çevrimdışı PWA Service Worker
      if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      }
    }).catch(function (err) {
      console.error('[boot] kritik başlatma hatası:', err);
    });
  }

  HI.app = { state: state, actions: actions, boot: boot };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
