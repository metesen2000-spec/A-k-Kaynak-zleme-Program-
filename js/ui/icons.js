/* HAREKÂT-İZ — Çift kodlama SVG simgeleri, sparkline ve temsili taktik sensör PiP çizici */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});
  var schema = HI.schema, util = HI.util;

  function kindIcon(kind, size) {
    size = size || 12;
    var k = schema.KINDS[kind] || schema.KINDS.OSINT;
    var s = '';
    if (k.shape === 'triangle') s = '<polygon points="6,1.2 11,10.6 1,10.6" fill="' + k.color + '"/>';
    else if (k.shape === 'square') s = '<rect x="1.8" y="1.8" width="8.4" height="8.4" rx="1" fill="' + k.color + '"/>';
    else if (k.shape === 'diamond') s = '<polygon points="6,1 11,6 6,11 1,6" fill="' + k.color + '"/>';
    else s = '<circle cx="6" cy="6" r="4.4" fill="' + k.color + '"/>';
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 12 12" aria-label="' + k.label + '" style="flex-shrink:0;vertical-align:middle">' + s + '</svg>';
  }

  function sparkline(series, color, w, h) {
    w = w || 80; h = h || 24;
    if (!series || !series.length) return '';
    var min = Math.min.apply(null, series) - 5, max = Math.max.apply(null, series) + 5;
    var span = Math.max(10, max - min);
    var pts = series.map(function (v, i) {
      var x = (i / Math.max(1, series.length - 1)) * (w - 4) + 2;
      var y = h - 3 - ((v - min) / span) * (h - 6);
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    var gid = 'g' + util.fnv1a(pts.join('') + color).toString(36);
    var area = pts.join(' ') + ' ' + (w - 2) + ',' + h + ' 2,' + h;
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + color + '" stop-opacity="0.35"/><stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
      '<polygon points="' + area + '" fill="url(#' + gid + ')"/>' +
      '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
  }

  function riskColor(score) {
    return score >= 75 ? '#EF4444' : score >= 60 ? '#F59E0B' : score >= 45 ? '#EAB308' : '#22D3EE';
  }

  function statusPill(status) {
    var s = schema.STATUS[status] || schema.STATUS.YENI;
    var cls = s.tone === 'cyan' ? 'pill-cyan' : s.tone === 'amber' ? 'pill-amber' : s.tone === 'info' ? 'pill-green' : '';
    return '<span class="pill ' + cls + '">' + s.label + '</span>';
  }

  function sevPill(sev) {
    var cls = sev >= 5 ? 'pill-red' : sev >= 4 ? 'pill-amber' : sev >= 3 ? 'pill-cyan' : '';
    return '<span class="pill ' + cls + '">Ş' + sev + ' · ' + (schema.SEVERITY[sev] || '') + '</span>';
  }

  /** Seçili iz için çevrimdışı temsili uydu/termal/RF sensör önizlemesi */
  function drawTacticalPip(canvas, cluster, ev, base) {
    if (!canvas) return;
    var ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    var r = util.rng(util.fnv1a((cluster ? cluster.id : 'x') + (base || 'topo')));
    var isIR = base === 'ir' || (cluster && cluster.events && cluster.events.indexOf('patlama') >= 0);

    // Zemin dokusu
    ctx.fillStyle = isIR ? '#111419' : '#0E171D';
    ctx.fillRect(0, 0, w, h);
    for (var i = 0; i < 42; i++) {
      ctx.fillStyle = isIR ? 'rgba(180,190,200,' + (0.04 + r() * 0.08).toFixed(2) + ')' : 'rgba(65,110,95,' + (0.08 + r() * 0.12).toFixed(2) + ')';
      ctx.fillRect(r() * w, r() * h, 14 + r() * 44, 6 + r() * 22);
    }
    // Yollar / yapılar
    ctx.strokeStyle = isIR ? 'rgba(200,210,220,0.22)' : 'rgba(120,170,165,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * (0.25 + r() * 0.5)); ctx.lineTo(w, h * (0.25 + r() * 0.5));
    ctx.moveTo(w * (0.2 + r() * 0.5), 0); ctx.lineTo(w * (0.3 + r() * 0.4), h);
    ctx.stroke();

    // Termal / anomali izi
    var cx = w * (0.36 + r() * 0.28), cy = h * (0.34 + r() * 0.3);
    var g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
    if (isIR || (ev && ev.severity >= 4)) {
      g.addColorStop(0, 'rgba(255, 245, 190, 0.92)');
      g.addColorStop(0.32, 'rgba(239, 68, 68, 0.65)');
      g.addColorStop(0.7, 'rgba(245, 158, 11, 0.25)');
    } else {
      g.addColorStop(0, 'rgba(79, 209, 232, 0.85)');
      g.addColorStop(0.5, 'rgba(34, 211, 238, 0.25)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill();

    // Nişangâh + ızgara
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 16, cy - 12, 32, 24);
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy); ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy); ctx.lineTo(cx + 22, cy);
    ctx.moveTo(cx, cy - 18); ctx.lineTo(cx, cy - 8);
    ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 18);
    ctx.stroke();

    // Etiket
    ctx.fillStyle = 'rgba(9,13,18,0.72)';
    ctx.fillRect(4, h - 16, w - 8, 13);
    ctx.font = '600 8px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillStyle = '#A5B8CA';
    ctx.fillText('TEMSİLİ GÖRÜNTÜ · ' + (isIR ? 'TERMAL/IR' : 'OPTİK/SAR') + ' · SENTETİK', 7, h - 7);
  }

  HI.icons = { kindIcon: kindIcon, sparkline: sparkline, riskColor: riskColor, statusPill: statusPill, sevPill: sevPill, drawTacticalPip: drawTacticalPip };
})(typeof globalThis !== 'undefined' ? globalThis : this);
