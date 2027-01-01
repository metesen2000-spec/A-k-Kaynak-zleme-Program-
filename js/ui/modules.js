/* HAREKÂT-İZ — Modül ekranları:
 *  1) Erken Uyarı, Tehdit Matrisi & Alarm Yapılandırması
 *  2) Brifing Modu (4 zorunlu bilgi hijyeni alanıyla)
 *  3) DDIL Yerel Veri & Düşük Bant Genişliği Senkronizasyon Merkezi
 *  4) Mobil / Saha Tableti App Store Tanıtım Kolajı (4 dikey telefon + üst başlık / alt açıklama)
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var util = HI.util, schema = HI.schema, alertsMod = HI.alerts, syncMod = HI.sync, icons = HI.icons;

  /* ================= 1. ERKEN UYARI, TEHDİT MATRİSİ & ALARM YAPILANDIRMASI ================= */
  function renderWarnings(container, state, actions) {
    var regs = Object.keys(state.engine.regions).map(function (id) { return state.engine.regions[id]; });
    var matrix = alertsMod.threatMatrix(state.view, regs);
    var rankedRegs = regs.map(function (r) {
      var score = state.engine.regionRisk(r.id, state.timeAt, state.view);
      var diff = score - r.series[5];
      return { r: r, score: score, diff: diff };
    }).sort(function (a, b) { return b.score - a.score; });

    var activeAlarms = state.alarms.slice(0, 12);

    container.innerHTML = '<div class="module-wrap">' +
      '<div class="mod-head">' +
        '<div><h1 class="mod-h1">Erken Uyarı, Tehdit Matrisi &amp; Alarm Yapılandırması</h1>' +
        '<p class="mod-sub">Bölgesel gerilim skorları, 5×' + regs.length + ' tehdit matrisi ve özelleştirilebilir eşik (1–5) kuralları.</p></div>' +
        '<div style="display:flex;gap:8px"><button class="icon-btn primary" id="btnTestAlarm">⚡ Örnek Anomali Tetikle</button><button class="icon-btn" id="btnBackToMap">← Komuta Merkezine Dön</button></div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div style="display:flex;flex-direction:column;gap:14px">' +
          // Tehdit Matrisi
          '<div class="ev-card">' +
            '<div class="ev-sec-head"><span>TEHDİT MATRİSİ (KATEGORİ × SEKTÖR · 0–5)</span><span class="mono">Hücreye tıkla → haritada odakla</span></div>' +
            '<div style="overflow-x:auto"><table class="matrix-table"><thead><tr><th>KATEGORİ</th>' +
              regs.map(function (r) { return '<th title="' + util.esc(r.name) + '">' + util.esc(r.code.replace('SEKTÖR-', '')) + '</th>'; }).join('') +
            '</tr></thead><tbody>' +
              matrix.map(function (row) {
                return '<tr><td class="mono" style="color:var(--ink-1);font-weight:700;padding-right:8px">' + util.esc(row.cat.label) + '</td>' +
                  row.cells.map(function (c) {
                    return '<td class="matrix-cell m-' + c.level + '" data-jump-region="' + c.regionId + '" title="' + util.esc(row.cat.label) + ' · ' + c.n + ' küme · Seviye ' + c.level + '">' + (c.level || '·') + '</td>';
                  }).join('') + '</tr>';
              }).join('') +
            '</tbody></table></div>' +
          '</div>' +

          // Aktif Alarmlar
          '<div class="ev-card">' +
            '<div class="ev-sec-head"><span>TETİKLENEN ALARMLAR (' + state.alarms.filter(function (a) { return !a.ack; }).length + ' ONAYSIZ)</span>' +
            '<button class="mono" style="color:var(--cyan)" id="btnAckAll">TÜMÜNÜ ONAYLA</button></div>' +
            (activeAlarms.length ? activeAlarms.map(function (a) {
              var r = state.engine.regions[a.regionId];
              return '<div class="rep-row ' + (a.severity >= 5 ? 'yalanlama' : 'teyit') + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;opacity:' + (a.ack ? '0.55' : '1') + '">' +
                '<div style="min-width:0">' +
                  '<div class="sc-badges" style="margin-bottom:3px">' + icons.sevPill(a.severity) + '<span class="pill">' + util.esc(a.ruleName) + '</span><span class="pill mono">' + util.esc(a.notify.toUpperCase()) + '</span><span class="mono muted">' + util.hhmm(a.ts) + '</span></div>' +
                  '<div style="font-weight:600;color:var(--ink-1)">' + util.esc(a.title) + '</div>' +
                  '<div class="muted mono" style="font-size:10px">' + util.esc(r ? r.name : 'GENEL') + '</div>' +
                '</div>' +
                '<div style="display:flex;gap:5px;flex-shrink:0">' +
                  '<button class="icon-btn primary" data-open-cluster="' + a.clusterId + '">İNCELE</button>' +
                  (!a.ack ? '<button class="icon-btn" data-ack-alarm="' + a.id + '">✓</button>' : '') +
                '</div>' +
              '</div>';
            }).join('') : '<div class="muted">Aktif alarm yok.</div>') +
          '</div>' +

          // Alarm Yapılandırması (Bölge, Şiddet 1-5, Bildirim Tipi)
          '<div class="ev-card">' +
            '<div class="ev-sec-head"><span>ALARM YAPILANDIRMASI</span><span class="mono">' + state.rules.length + ' kural</span></div>' +
            '<form id="formNewRule" class="form-grid" style="margin-bottom:12px">' +
              '<label class="field">Kural Adı<input name="name" required placeholder="Örn: Doğu Akdeniz Kritik"/></label>' +
              '<label class="field">İzlenen Bölge<select name="region"><option value="*">Tüm Sektörler (*)</option>' +
                regs.map(function (r) { return '<option value="' + r.id + '">' + util.esc(r.name) + ' (' + r.code + ')</option>'; }).join('') +
              '</select></label>' +
              '<label class="field">Minimum Şiddet Eşiği: <strong class="mono" id="sevSliderOut" style="color:var(--amber)">4 · YÜKSEK</strong>' +
                '<input type="range" name="minSeverity" min="1" max="5" value="4" id="sevSliderInput" style="accent-color:var(--amber)"/></label>' +
              '<label class="field">Bildirim Tipi<select name="notify"><option value="gorsel">Görsel Uyarı</option><option value="sesli">Sesli Uyarı (Taktik Ton)</option><option value="ikisi" selected>Görsel + Sesli</option></select></label>' +
              '<div style="grid-column:1/-1;display:flex;justify-content:flex-end"><button type="submit" class="icon-btn primary">+ KURAL EKLE VE DENETİM İZİNE KAYDET</button></div>' +
            '</form>' +
            state.rules.map(function (ru) {
              var regLbl = ru.regionIds[0] === '*' ? 'Tüm Sektörler' : (state.engine.regions[ru.regionIds[0]] ? state.engine.regions[ru.regionIds[0]].name : ru.regionIds.join(', '));
              return '<div class="rep-row" style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
                '<div><strong>' + util.esc(ru.name) + '</strong><div class="mono muted" style="font-size:10px">' + util.esc(regLbl) + ' · Eşik ≥ Ş' + ru.minSeverity + ' (' + schema.SEVERITY[ru.minSeverity] + ') · ' + ru.notify.toUpperCase() + '</div></div>' +
                '<div style="display:flex;gap:6px;align-items:center">' +
                  '<button class="icon-btn ' + (ru.enabled ? 'primary' : '') + '" data-toggle-rule="' + ru.id + '">' + (ru.enabled ? 'AÇIK' : 'KAPALI') + '</button>' +
                  '<button class="icon-btn" data-del-rule="' + ru.id + '">SİL</button>' +
                '</div></div>';
            }).join('') +
          '</div>' +
        '</div>' +

        // Sağ sütun: Bölgesel Gerilim & Risk İndeksi (photo-5 esintili)
        '<div class="ev-card">' +
          '<div class="ev-sec-head"><span>BÖLGESEL GERİLİM / RİSK İNDEKSİ</span><span class="mono">7 GÜNLÜK EĞİLİM</span></div>' +
          rankedRegs.map(function (x) {
            var col = icons.riskColor(x.score);
            var lvl = x.score >= 75 ? 'KRİTİK' : x.score >= 60 ? 'YÜKSEK' : x.score >= 45 ? 'ORTA' : 'DÜŞÜK';
            return '<div class="region-row" data-jump-region="' + x.r.id + '">' +
              '<div><div style="font-weight:700;color:var(--ink-1)">' + util.esc(x.r.name) + '</div>' +
              '<div class="mono" style="font-size:10px;color:' + col + '">' + lvl + ' <span class="muted">· ' + x.r.code + ' · düne göre ' + (x.diff >= 0 ? '+' : '') + x.diff + '</span></div></div>' +
              '<div>' + icons.sparkline(x.r.series.concat([x.score]), col, 84, 26) + '</div>' +
              '<div class="region-score" style="color:' + col + '">' + x.score + '</div>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div></div>';

    // Bağlantılar
    var sl = container.querySelector('#sevSliderInput'), out = container.querySelector('#sevSliderOut');
    if (sl && out) sl.oninput = function () { out.textContent = sl.value + ' · ' + schema.SEVERITY[sl.value]; };
    var form = container.querySelector('#formNewRule');
    if (form) form.onsubmit = function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      actions.addRule({ name: fd.get('name'), regionIds: [fd.get('region')], minSeverity: +fd.get('minSeverity'), notify: fd.get('notify'), feed: 'ikisi', enabled: true });
    };
    var bBack = container.querySelector('#btnBackToMap'); if (bBack) bBack.onclick = function () { actions.setMode('akis'); };
    var bTest = container.querySelector('#btnTestAlarm'); if (bTest) bTest.onclick = actions.injectLiveTick;
    var bAck = container.querySelector('#btnAckAll'); if (bAck) bAck.onclick = actions.ackAllAlarms;
    container.querySelectorAll('[data-jump-region]').forEach(function (n) { n.onclick = function () { actions.jumpRegion(n.getAttribute('data-jump-region')); }; });
    container.querySelectorAll('[data-open-cluster]').forEach(function (n) { n.onclick = function () { actions.selectCluster(n.getAttribute('data-open-cluster'), true); }; });
    container.querySelectorAll('[data-ack-alarm]').forEach(function (n) { n.onclick = function () { actions.ackAlarm(n.getAttribute('data-ack-alarm')); }; });
    container.querySelectorAll('[data-toggle-rule]').forEach(function (n) { n.onclick = function () { actions.toggleRule(n.getAttribute('data-toggle-rule')); }; });
    container.querySelectorAll('[data-del-rule]').forEach(function (n) { n.onclick = function () { actions.deleteRule(n.getAttribute('data-del-rule')); }; });
  }

  /* ================= 2. BRİFİNG MODU (ZORUNLU 4 ALAN) ================= */
  function renderBriefing(container, state, actions) {
    var topItems = state.view.slice().sort(function (a, b) { return b.eval.severity - a.eval.severity || b.cluster.lastTs - a.cluster.lastTs; });
    var critN = topItems.filter(function (v) { return v.eval.severity >= 4; }).length;
    var contraN = topItems.filter(function (v) { return v.eval.contradictions.length > 0; }).length;
    var verN = topItems.filter(function (v) { return v.cluster.status === 'DOGRULANDI'; }).length;

    container.innerHTML = '<div class="module-wrap">' +
      '<div class="mod-head">' +
        '<div><span class="pill pill-amber mono" style="margin-bottom:6px">HİZMETE ÖZEL · SENTETİK TATBİKAT BRİFİNGİ · ' + util.zulu(state.timeAt || state.now) + '</span>' +
        '<h1 class="mod-h1">Harekât Durum Brifingi (Bilgi Hijyeni Uyumlu)</h1>' +
        '<p class="mod-sub">Her madde zorunlu 4 bölüm içerir: Ham Veri, Çıkarım/Yorum, Güven Seviyesi ve Bilinmeyenler.</p></div>' +
        '<div style="display:flex;gap:8px"><button class="icon-btn primary" id="btnSnapBrief">📷 Anlık Görüntü Al</button><button class="icon-btn" id="btnExportBrief">⬇ JSON Dışa Aktar</button><button class="icon-btn" id="btnBriefBack">← Komuta Merkezi</button></div>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:16px">' +
        '<div class="ev-card"><div class="ev-sec-head">AKTİF KÜME</div><div class="mono" style="font-size:26px;font-weight:800">' + topItems.length + '</div><div class="muted">' + state.engine.stats.ingested + ' ham rapor tekilleştirildi</div></div>' +
        '<div class="ev-card"><div class="ev-sec-head">KRİTİK / YÜKSEK</div><div class="mono" style="font-size:26px;font-weight:800;color:var(--red)">' + critN + '</div><div class="muted">' + verN + ' doğrulanmış küme</div></div>' +
        '<div class="ev-card"><div class="ev-sec-head">ÇELİŞKİLİ RAPORLAMA</div><div class="mono" style="font-size:26px;font-weight:800;color:var(--amber)">' + contraN + '</div><div class="muted">Çapraz doğrulama bekleyen</div></div>' +
      '</div>' +

      topItems.map(function (v) {
        var cl = v.cluster, ev = v.eval, an = ev.analysis;
        var reg = state.engine.regions[cl.regionId];
        return '<div class="ev-card" style="margin-bottom:12px">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
            '<div class="sc-badges"><span class="pill mono">' + cl.id.toUpperCase() + '</span>' + icons.statusPill(cl.status) + icons.sevPill(ev.severity) + '<span class="pill">' + util.esc(reg ? reg.name : 'GENEL') + '</span></div>' +
            '<button class="icon-btn" data-open-cluster="' + cl.id + '">Haritada / Kanıt Panelinde Aç →</button>' +
          '</div>' +
          '<h3 style="margin:0 0 10px;font-size:15px">' + util.esc(cl.title) + '</h3>' +
          '<div class="grid-2">' +
            '<div class="hyg-box ham"><div class="hyg-lbl"><span>HAM VERİ</span></div><p class="hyg-txt">' + util.esc(an.ham) + '</p></div>' +
            '<div class="hyg-box cikarim"><div class="hyg-lbl"><span>ÇIKARIM / YORUM</span></div><p class="hyg-txt">' + util.esc(an.cikarim) + '</p></div>' +
            '<div class="hyg-box guven"><div class="hyg-lbl"><span>GÜVEN SEVİYESİ</span><span class="mono">' + an.guven.kaynak + an.guven.bilgi + ' · ' + an.guven.seviye + '</span></div><p class="hyg-txt">' + schema.RELIABILITY[an.guven.kaynak] + ' / ' + schema.CREDIBILITY[an.guven.bilgi] + ' (' + ev.independent + ' bağımsız köken)</p></div>' +
            '<div class="hyg-box bilinmeyen"><div class="hyg-lbl"><span>BİLİNMEYENLER</span></div><ul class="hyg-list">' + an.bilinmeyenler.map(function (u) { return '<li>' + util.esc(u) + '</li>'; }).join('') + '</ul></div>' +
          '</div></div>';
      }).join('') + '</div>';

    var bBack = container.querySelector('#btnBriefBack'); if (bBack) bBack.onclick = function () { actions.setMode('akis'); };
    var bSnap = container.querySelector('#btnSnapBrief'); if (bSnap) bSnap.onclick = actions.takeSnapshot;
    var bExp = container.querySelector('#btnExportBrief'); if (bExp) bExp.onclick = actions.exportBriefJSON;
    container.querySelectorAll('[data-open-cluster]').forEach(function (n) { n.onclick = function () { actions.selectCluster(n.getAttribute('data-open-cluster'), true); }; });
  }

  /* ================= 3. DDIL YEREL VERİ & SENKRONİZASYON MERKEZİ ================= */
  function renderSync(container, state, actions) {
    var link = syncMod.LINKS[state.linkId] || syncMod.LINKS.vhf;
    var pending = state.outbox.pending();
    var rawJson = JSON.stringify(pending);
    var packed = syncMod.encodeBatch(pending);
    var rawBytes = util.byteLen(rawJson), packBytes = util.byteLen(packed);
    var saving = rawBytes ? Math.round((1 - packBytes / rawBytes) * 100) : 0;
    var auditCheck = state.store.verifyAudit();

    container.innerHTML = '<div class="module-wrap">' +
      '<div class="mod-head">' +
        '<div><h1 class="mod-h1">DDIL Yerel-Önce Veri Modeli &amp; Düşük Bant Genişliği Senkronizasyonu</h1>' +
        '<p class="mod-sub">Kesintili, kısıtlı ve izole ağlar (HF 300 bps · VHF 2.4 kbps · SATCOM 9.6 kbps) için HLC + öncelikli giden kutusu ve ihtiyatlı çakışma çözümü.</p></div>' +
        '<div style="display:flex;gap:8px"><button class="icon-btn primary" id="btnDrainSync">▲ 5 sn Senkron Penceresi Çalıştır</button><button class="icon-btn" id="btnSimConflict">⚡ Eşzamanlı Çakışma Testi</button><button class="icon-btn" id="btnSyncBack">← Komuta Merkezi</button></div>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:14px">' +
        '<div class="ev-card"><div class="ev-sec-head">BAĞLANTI PROFİLİ</div>' +
          '<select id="selLinkProfile" style="width:100%;background:var(--bg-1);border:1px solid var(--line-2);padding:7px;border-radius:4px;font-family:var(--font-mono)">' +
            Object.keys(syncMod.LINKS).map(function (id) { var l = syncMod.LINKS[id]; return '<option value="' + id + '"' + (id === state.linkId ? ' selected' : '') + '>' + util.esc(l.label) + '</option>'; }).join('') +
          '</select>' +
          '<div class="mono muted" style="font-size:10.5px;margin-top:6px">Tahmini aktarım süresi: <strong style="color:var(--cyan)">' + state.outbox.eta(link).toFixed(1) + ' sn</strong></div>' +
        '</div>' +
        '<div class="ev-card"><div class="ev-sec-head">GİDEN KUTUSU (OUTBOX)</div>' +
          '<div class="mono" style="font-size:22px;font-weight:800">' + pending.length + ' <span style="font-size:12px;color:var(--ink-3)">işlem · ' + packBytes + ' B</span></div>' +
          '<div class="mono muted" style="font-size:10.5px">Ham JSON: ' + rawBytes + ' B → Sözlük paketi %' + Math.max(0, saving) + ' tasarruf · Gönderilen: ' + state.outbox.bytesSent + ' B</div>' +
        '</div>' +
        '<div class="ev-card"><div class="ev-sec-head">DENETİM ZİNCİRİ (SHA-256)</div>' +
          '<div class="mono" style="font-size:16px;font-weight:800;color:' + (auditCheck.ok ? 'var(--green)' : 'var(--red)') + '">' + (auditCheck.ok ? '✓ BÜTÜNLÜK DOĞRULANDI' : '✕ ZİNCİR KIRIK #' + auditCheck.brokenAt) + '</div>' +
          '<div class="mono muted" style="font-size:10px;margin-top:4px">' + auditCheck.length + ' kayıt · Baş: ' + (auditCheck.head || '').slice(0, 20) + '…</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="ev-card">' +
          '<div class="ev-sec-head"><span>ÖNCELİKLİ GİDEN KUTUSU (P0 → P3)</span><span class="mono">HLC sıralı</span></div>' +
          (pending.length ? pending.map(function (op) {
            return '<div class="rep-row"><div class="rep-head"><span><span class="pill ' + (op.prio === 0 ? 'pill-red' : op.prio === 1 ? 'pill-amber' : 'pill-cyan') + '">P' + op.prio + '</span> <strong>' + util.esc(op.type) + '</strong> · ' + util.esc(op.entityId) + '</span><span class="mono muted">' + op.bytes + ' B</span></div>' +
              '<div class="mono muted" style="font-size:10px">HLC: ' + util.esc(op.hlc) + ' · ' + util.esc(JSON.stringify(op.patch)) + '</div></div>';
          }).join('') : '<div class="muted">Giden kutusu boş. Bir kümeyi doğrulamaya gönderin veya kural ekleyin.</div>') +
        '</div>' +

        '<div class="ev-card">' +
          '<div class="ev-sec-head"><span>ÇAKIŞMA ÇÖZÜMÜ &amp; DENETİM İZİ</span><span class="mono">İhtiyatlı kural</span></div>' +
          (state.lastMergeDemo ? '<div class="vs-box"><div class="vs-why">Eşzamanlı Düzenleme Birleştirme Sonucu</div><div class="mono" style="font-size:10.5px;color:var(--ink-1)">' + util.esc(state.lastMergeDemo) + '</div></div>' : '<div class="muted" style="font-size:11.5px;margin-bottom:8px">Kural: İki düğüm çevrimdışıyken aynı kümeyi farklı durumlara (örn. DOĞRULANDI vs ÇELİŞKİLİ) çekerse sistem asla tehlikeyi örtmez; <strong>ÇELİŞKİLİ &gt; DOĞRULAMADA &gt; REDDEDİLDİ &gt; DOĞRULANDI &gt; YENİ</strong> sırasıyla birleştirir ve rapor kümelerini OR-Set birleşimiyle korur.</div>') +
          '<div class="ev-sec-head" style="margin-top:10px">SON DENETİM KAYITLARI</div>' +
          state.store.audit.slice(-8).reverse().map(function (a) {
            return '<div class="rep-row"><div class="rep-head"><span>#' + a.seq + ' <strong>' + util.esc(a.action) + '</strong> · ' + util.esc(a.target) + '</span><span class="mono muted">' + util.hhmm(a.ts) + ' · ' + a.hash.slice(0, 10) + '</span></div>' +
              '<div class="muted mono" style="font-size:10px">' + util.esc(a.actor + ' · ' + (typeof a.detail === 'string' ? a.detail : JSON.stringify(a.detail))) + '</div></div>';
          }).join('') +
        '</div>' +
      '</div></div>';

    var sel = container.querySelector('#selLinkProfile'); if (sel) sel.onchange = function () { actions.setLink(sel.value); };
    var bDr = container.querySelector('#btnDrainSync'); if (bDr) bDr.onclick = actions.drainSync;
    var bCf = container.querySelector('#btnSimConflict'); if (bCf) bCf.onclick = actions.simConflict;
    var bBk = container.querySelector('#btnSyncBack'); if (bBk) bBk.onclick = function () { actions.setMode('akis'); };
  }

  /* ================= 4. MOBİL / SAHA TABLETİ APP STORE TANITIM KOLAJI (4 DİKEY TELEFON) ================= */
  var collageMapInst = null;
  function destroyCollageMap() { if (collageMapInst) { collageMapInst.destroy(); collageMapInst = null; } }

  function renderCollage(container, state, actions) {
    destroyCollageMap();
    var topStories = state.view.slice().sort(function (a, b) { return b.cluster.lastTs - a.cluster.lastTs; }).slice(0, 4);
    var conflictCl = state.view.filter(function (v) { return v.eval.contradictions.length > 0; }).sort(function (a, b) {
      return Object.keys(b.eval.kinds).length - Object.keys(a.eval.kinds).length || b.reports.length - a.reports.length;
    })[0] || state.view[0];
    var regs = Object.keys(state.engine.regions).map(function (id) {
      var r = state.engine.regions[id];
      return { r: r, score: state.engine.regionRisk(r.id, state.timeAt, state.view) };
    }).sort(function (a, b) { return b.score - a.score; });
    var topReg = regs[0];

    var phone1Cards = topStories.map(function (v) {
      var k = Object.keys(v.eval.kinds)[0] || 'OSINT';
      var reg = state.engine.regions[v.cluster.regionId];
      return '<div style="background:var(--bg-3);border:1px solid var(--line-1);border-left:2px solid ' + (v.eval.contradictions.length ? 'var(--amber)' : v.eval.severity >= 5 ? 'var(--red)' : 'var(--cyan)') + ';border-radius:6px;padding:6px 7px">' +
        '<div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:8px;color:var(--ink-3);margin-bottom:2px"><span>' + icons.kindIcon(k, 8) + ' ' + schema.KINDS[k].label + ' · ' + v.eval.code + '</span><span>' + util.hhmm(v.cluster.lastTs) + '</span></div>' +
        '<div style="font-weight:700;font-size:9.8px;color:var(--ink-1);line-height:1.25;margin-bottom:3px">' + util.esc(v.cluster.title.slice(0, 56)) + '</div>' +
        '<div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:8px;color:var(--ink-3)"><span>' + util.esc(reg ? reg.code : '') + '</span><span style="color:var(--cyan)">' + v.reports.length + ' rapor</span></div>' +
      '</div>';
    }).join('');

    var cEv = conflictCl ? conflictCl.eval : null;
    var phone2Body = conflictCl ? (
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;font-family:var(--font-mono);font-size:8px;text-align:center">' +
        '<div style="padding:3px;border-radius:3px;background:var(--bg-3);color:var(--ink-3)">TÜMÜ</div>' +
        '<div style="padding:3px;border-radius:3px;background:var(--bg-3);color:var(--ink-3)">KRİTİK</div>' +
        '<div style="padding:3px;border-radius:3px;background:var(--amber-dim);border:1px solid var(--amber);color:#FCD34D;font-weight:700">ÇELİŞKİLİ</div>' +
      '</div>' +
      '<div style="background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.45);border-radius:6px;padding:6px">' +
        '<div style="font-family:var(--font-mono);font-size:8.5px;font-weight:700;color:#FCD34D;margin-bottom:4px">⚡ ÇELİŞKİ TESPİTİ · ' + conflictCl.cluster.id.toUpperCase() + '</div>' +
        '<div style="display:grid;grid-template-columns:1fr auto 1fr;gap:4px;align-items:center">' +
          '<div style="background:var(--bg-2);border:1px solid rgba(34,211,238,0.35);border-radius:4px;padding:4px"><div class="mono" style="font-size:7.5px;color:var(--cyan)">SAHA/AJANS</div><div class="mono" style="font-size:13px;font-weight:800;color:var(--cyan)">' + cEv.reliability + '2</div></div>' +
          '<div class="mono" style="font-size:8px;color:var(--amber);font-weight:700">VS</div>' +
          '<div style="background:var(--bg-2);border:1px solid rgba(245,158,11,0.45);border-radius:4px;padding:4px"><div class="mono" style="font-size:7.5px;color:var(--amber)">YALANLAMA</div><div class="mono" style="font-size:13px;font-weight:800;color:var(--amber)">' + cEv.code + '</div></div>' +
        '</div>' +
      '</div>' +
      Object.keys(schema.KINDS).map(function (k) {
        var p = cEv.kinds[k] ? cEv.kinds[k].pct : 0;
        return '<div><div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:8.5px;margin-bottom:2px"><span>' + icons.kindIcon(k, 8) + ' ' + schema.KINDS[k].label + '</span><span>' + p + '%</span></div>' +
          '<div class="bar-track" style="height:4px"><div class="bar-fill" style="width:' + p + '%;background:' + schema.KINDS[k].color + '"></div></div></div>';
      }).join('') +
      '<div style="background:var(--amber-dim);border:1px solid rgba(245,158,11,0.4);border-radius:5px;padding:5px;font-family:var(--font-mono);font-size:8.5px;color:#FCD34D;text-align:center">' +
        '▲ ' + cEv.supporters.length + ' Rapor Uyumlu · ' + cEv.contradictions.length + ' Çelişki · ' + cEv.missing.count + ' Eksik' +
      '</div>' +
      '<div style="background:var(--bg-3);border:1px solid var(--line-1);border-radius:5px;padding:5px;font-size:8.5px;color:var(--ink-2)">' +
        '<div class="mono" style="font-size:7.5px;color:var(--cyan)">ŞEYTANIN AVUKATI (ACH)</div>' +
        util.esc(cEv.alternatives[0].h) +
      '</div>'
    ) : '';

    var phone4Body =
      '<div style="background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.4);border-radius:6px;padding:6px">' +
        '<div class="mono" style="font-size:8px;font-weight:700;color:#FCA5A5;margin-bottom:4px">▲ KRİTİK RİSK BÖLGELERİ</div>' +
        regs.slice(0, 3).map(function (x) {
          var col = icons.riskColor(x.score);
          return '<div style="margin-bottom:4px"><div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:8.5px"><span>' + util.esc(x.r.name) + '</span><strong style="color:' + col + '">' + x.score + '</strong></div>' +
            '<div class="bar-track" style="height:4px"><div class="bar-fill" style="width:' + x.score + '%;background:' + col + '"></div></div></div>';
        }).join('') +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">' +
        regs.slice(0, 2).map(function (x) {
          return '<div style="background:var(--bg-3);border:1px solid rgba(245,158,11,0.35);border-radius:5px;padding:5px"><div class="mono" style="font-size:7.5px;color:var(--amber)">' + x.r.code + '</div><div style="font-weight:700;font-size:9px">' + util.esc(x.r.name.split(' ')[0]) + '</div>' + icons.sparkline(x.r.series, icons.riskColor(x.score), 92, 18) + '</div>';
        }).join('') +
      '</div>' +
      '<div style="background:var(--bg-3);border:1px solid var(--line-1);border-radius:6px;padding:6px;margin-top:auto">' +
        '<div class="mono" style="font-size:8px;color:var(--cyan);font-weight:700;margin-bottom:4px">ALARM YAPILANDIRMASI</div>' +
        '<div style="display:flex;justify-content:space-between;font-size:8.5px;margin-bottom:4px"><span>İzlenen Bölgeler</span><span class="mono" style="color:var(--cyan)">' + state.rules.length + ' kural</span></div>' +
        '<div style="display:flex;justify-content:space-between;font-size:8.5px;margin-bottom:4px"><span>Anomali Tetikleyici</span><span class="pill pill-green" style="font-size:7.5px">AÇIK</span></div>' +
        '<div style="font-size:8px;color:var(--ink-3);margin-bottom:2px">Minimum Şiddet Eşiği: <strong style="color:var(--amber)">Ş4 / 5</strong></div>' +
        '<div class="bar-track" style="height:4px"><div class="bar-fill amber" style="width:80%"></div></div>' +
      '</div>';

    container.innerHTML = '<div class="collage-stage">' +
      '<div class="collage-top">' +
        '<div><span class="pill pill-cyan mono">MOBİL / SAHA TABLETİ · APP STORE TANITIM KOLAJI</span>' +
        '<h1 class="mod-h1" style="margin-top:4px">HAREKÂT-İZ — 4 Dikey Ekran Sunum Düzeni</h1></div>' +
        '<div style="display:flex;gap:8px"><button class="icon-btn primary" id="btnColToDesktop">← 3 Sütunlu Komuta Merkezine Dön</button></div>' +
      '</div>' +

      '<div class="collage-grid">' +
        // 1. Telefon
        '<div class="poster-card">' +
          '<div class="poster-kicker">KARA KUVVETLERİ · OSINT KARAR DESTEK</div>' +
          '<h2 class="poster-h">Saha İstihbarat<br/>Akışı</h2>' +
          '<p class="poster-sub">Canlı OSINT, haber ve saha raporları tekilleştirilmiş tek akışta</p>' +
          '<div class="phone-frame"><div class="phone-screen">' +
            '<div class="phone-status"><span>09:41</span><div class="phone-notch"></div><span>DDIL · 100%</span></div>' +
            '<div class="phone-appbar"><span>HAREKÂT-İZ</span><span style="color:var(--cyan)">CANLI AKIŞ</span></div>' +
            '<div class="phone-body">' +
              '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;font-family:var(--font-mono);font-size:8px;text-align:center">' +
                '<div style="padding:3px;border-radius:3px;background:var(--cyan-dim);border:1px solid var(--cyan);color:var(--cyan);font-weight:700">TÜMÜ</div>' +
                '<div style="padding:3px;border-radius:3px;background:var(--bg-3);color:var(--ink-3)">KRİTİK</div>' +
                '<div style="padding:3px;border-radius:3px;background:var(--bg-3);color:var(--ink-3)">ÇELİŞKİLİ</div>' +
              '</div>' +
              phone1Cards +
            '</div>' +
            '<div class="phone-nav"><span class="act">Akış</span><span>Doğrula</span><span>Harita</span><span>Uyarı</span></div>' +
          '</div></div>' +
          '<div class="poster-foot">MinHash tekilleştirme, hikâye kümeleme, okuma kilidi ve kaynak kalp atışı.</div>' +
        '</div>' +

        // 2. Telefon
        '<div class="poster-card">' +
          '<div class="poster-kicker">ADMIRALTY A1–F6 · BİLGİ HİJYENİ</div>' +
          '<h2 class="poster-h">Çapraz Doğrulama<br/>Motoru</h2>' +
          '<p class="poster-sub">Farklı kaynakları eşleştir, çelişkileri ve kör noktaları yakala</p>' +
          '<div class="phone-frame"><div class="phone-screen">' +
            '<div class="phone-status"><span>09:41</span><div class="phone-notch"></div><span>İZOLE AĞ</span></div>' +
            '<div class="phone-appbar"><span>HAREKÂT-İZ</span><span style="color:var(--amber)">CROSS-CHECK</span></div>' +
            '<div class="phone-body">' + phone2Body + '</div>' +
            '<div class="phone-nav"><span>Akış</span><span class="act">Doğrula</span><span>Harita</span><span>Uyarı</span></div>' +
          '</div></div>' +
          '<div class="poster-foot">İki parçalı güven puanı, eksik veri sayacı ve Şeytanın Avukatı (ACH).</div>' +
        '</div>' +

        // 3. Telefon (CANLI MİNİ DÜNYA HARİTASI!)
        '<div class="poster-card">' +
          '<div class="poster-kicker">ÇEVRİMDIŞI VEKTÖR GIS · WORLDWAR MAP</div>' +
          '<h2 class="poster-h">Durumsal<br/>Farkındalık Haritası</h2>' +
          '<p class="poster-sub">Sinyal, uydu, RF parazit ızgarası ve çelişki köprüleri bir arada</p>' +
          '<div class="phone-frame"><div class="phone-screen">' +
            '<div class="phone-status"><span>09:41</span><div class="phone-notch"></div><span>GPS · RF</span></div>' +
            '<div class="phone-appbar"><span>DURUMSAL HARİTA</span><span style="color:var(--cyan)">KATMAN</span></div>' +
            '<div class="phone-body" style="padding:5px">' +
              '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;font-family:var(--font-mono);font-size:7.5px;text-align:center">' +
                '<div style="padding:3px;border-radius:3px;background:var(--cyan-dim);border:1px solid var(--cyan);color:var(--cyan)">UYDU</div>' +
                '<div style="padding:3px;border-radius:3px;background:var(--amber-dim);border:1px solid var(--amber);color:#FCD34D">RF PARAZİT</div>' +
                '<div style="padding:3px;border-radius:3px;background:var(--bg-3);color:var(--ink-2)">ANOMALİ</div>' +
              '</div>' +
              '<div style="position:relative;flex:1;border-radius:6px;overflow:hidden;border:1px solid var(--line-2);background:#0A1016"><canvas id="collageMiniMap" style="width:100%;height:100%;display:block"></canvas></div>' +
              '<div style="background:var(--bg-3);border:1px solid var(--line-1);border-radius:5px;padding:5px">' +
                '<div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:8px;margin-bottom:2px"><span style="color:var(--ink-2)">Gerilim İndeksi · ' + util.esc(topReg.r.name) + '</span><strong style="color:var(--red)">' + topReg.score + '%</strong></div>' +
                icons.sparkline(topReg.r.series.concat([topReg.score]), '#EF4444', 216, 20) +
              '</div>' +
            '</div>' +
            '<div class="phone-nav"><span>Akış</span><span>Doğrula</span><span class="act">Harita</span><span>Uyarı</span></div>' +
          '</div></div>' +
          '<div class="poster-foot">202 ülke yerel vektör harita, 2B/3B küre, GNSS parazit ve risk indeksleri.</div>' +
        '</div>' +

        // 4. Telefon
        '<div class="poster-card">' +
          '<div class="poster-kicker">ERKEN UYARI · EŞİK 1–5</div>' +
          '<h2 class="poster-h">Erken Uyarı &amp;<br/>Tehdit Matrisi</h2>' +
          '<p class="poster-sub">Kritik risk bölgeleri ve otomatik anomali alarmları</p>' +
          '<div class="phone-frame"><div class="phone-screen">' +
            '<div class="phone-status"><span>09:41</span><div class="phone-notch"></div><span>ALARM</span></div>' +
            '<div class="phone-appbar"><span>KRİTİK UYARILAR</span><span style="color:var(--red)">● ' + state.alarms.length + '</span></div>' +
            '<div class="phone-body">' + phone4Body + '</div>' +
            '<div class="phone-nav"><span>Akış</span><span>Doğrula</span><span>Harita</span><span class="act">Uyarı</span></div>' +
          '</div></div>' +
          '<div class="poster-foot">Bölge bazlı şiddet eşiği, sesli/görsel bildirim ve 5 kategori tehdit matrisi.</div>' +
        '</div>' +
      '</div>' +

      '<div class="collage-caption">' +
        '<div><strong>HAREKÂT-İZ (Saha İstihbarat Akışı)</strong> — Kara kuvvetleri odaklı, çevrimdışı/izole ağ (DDIL) uyumlu, harita merkezli OSINT ve istihbarat karar destek platformu.</div>' +
        '<div class="mono muted">Düşük parlaklık #0E1318–#161D24 · Çift kodlama (▲ ■ ● ◆) · Zorunlu 4 alan bilgi hijyeni · SHA-256 denetim zinciri</div>' +
      '</div>' +
    '</div>';

    var btnBack = container.querySelector('#btnColToDesktop');
    if (btnBack) btnBack.onclick = function () { actions.setMode('akis'); };

    // 3. telefonda gerçek etkileşimli mini dünya haritası başlat
    var cv = container.querySelector('#collageMiniMap');
    if (cv && HI.WorldMap) {
      collageMapInst = new HI.WorldMap(cv, {
        mode: 'flat', base: 'topo',
        view: { lon: 36.2, lat: 37.5, zoom: 3.4 },
        layers: { jamming: true, risk: true, bridges: true, terminator: false, labels: false },
      });
      collageMapInst.setData({
        view: state.view,
        regions: Object.keys(state.engine.regions).map(function (id) { return state.engine.regions[id]; }),
        jamming: HI.seed.JAMMING,
        riskFn: function (id) { return state.engine.regionRisk(id, state.timeAt, state.view); },
        now: state.timeAt || state.now,
      });
    }
  }

  HI.uiModules = { renderWarnings: renderWarnings, renderBriefing: renderBriefing, renderSync: renderSync, renderCollage: renderCollage, destroyCollageMap: destroyCollageMap };
})(typeof globalThis !== 'undefined' ? globalThis : this);
