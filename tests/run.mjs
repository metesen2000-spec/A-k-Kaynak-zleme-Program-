#!/usr/bin/env node
/**
 * HAREKÂT-İZ — Otomatik birim ve entegrasyon test paketi (bağımlılıksız)
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
for (const m of ['util', 'schema', 'dedup', 'scoring', 'ingest', 'alerts', 'sync', 'store']) {
  require(`../js/core/${m}.js`);
}
require('../js/data/world-data.js');
require('../js/data/seed.js');
require('../js/map/geo.js');

const { util, schema, dedup, scoring, ingest, alerts, sync, Store, WORLD, seed, geo } = globalThis.HI;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✕ ${name}\n   `, e.message);
    process.exitCode = 1;
  }
}

console.log('HAREKÂT-İZ Test Paketi');

test('Bilgi hijyeni: 4 zorunlu alan eksik veya ham==çıkarım ise reddedilir', () => {
  assert.throws(() => schema.assertValid('cluster', { id: 'x', analysis: { ham: '', cikarim: 'a', guven: { kaynak: 'A', bilgi: 1, seviye: 'YÜKSEK' }, bilinmeyenler: ['u'] } }));
  assert.throws(() => schema.assertValid('cluster', { id: 'x', analysis: { ham: 'aynı', cikarim: 'aynı', guven: { kaynak: 'A', bilgi: 1, seviye: 'YÜKSEK' }, bilinmeyenler: ['u'] } }));
  assert.throws(() => schema.assertValid('cluster', { id: 'x', analysis: { ham: 'a', cikarim: 'b', guven: { kaynak: 'A', bilgi: 1, seviye: 'YÜKSEK' }, bilinmeyenler: [] } }));
  const ok = schema.analysis('Ham rapor metni', 'Ayrıştırılmış analist yorumu', 'B', 2, ['Faili bilinmiyor']);
  assert.equal(schema.validateAnalysis(ok).length, 0);
});

test('Tekilleştirme: kesin ve yakın kopyalar yakalanır (Türkçe İ/ı duyarlı)', () => {
  const idx = new dedup.DedupIndex(0.55);
  const s1 = dedup.signature('Liman yakınında patlama: bölgede yoğun duman yükseliyor', 'İki duman kaynağı bildirildi.');
  idx.add('r1', s1);
  const sExact = dedup.signature('LİMAN YAKININDA PATLAMA: BÖLGEDE YOĞUN DUMAN YÜKSELİYOR', 'İki duman kaynağı bildirildi.');
  assert.equal(idx.check('r2', sExact).kind, 'kesin');
  const sNear = dedup.signature('Liman yakınında patlama bölgede yoğun duman yükseliyor son dakika', 'Farklı gövde');
  assert.ok(idx.check('r3', sNear), 'yakın başlık MinHash ile yakalanmalı');
});

test('Alım + Kümeleme + Çapraz Doğrulama: tüm senaryo geçerli, çelişkiler ve dairesel raporlama ayrışır', () => {
  const engine = new ingest.Engine();
  const n = ingest.loadSeed(engine, seed);
  assert.equal(n, 40);
  assert.equal(engine.order.length, 12);
  assert.ok(engine.stats.duplicates >= 2, 'sendikasyon kopyaları tespit edilmeli');
  const liman = engine.order.map((id) => engine.clusters[id]).find((c) => /Liman/i.test(c.title));
  assert.ok(liman, 'liman kümesi olmalı');
  assert.equal(liman.status, 'CELISKILI');
  assert.ok(liman.eval.contradictions.length >= 2, 'yalanlama ve sayısal çelişki yakalanmalı');
  assert.ok(liman.eval.circular >= 1, 'AJANS-A / AJANS-A Mobil dairesel sayılmalı');
  assert.ok(liman.eval.alternatives.length >= 3, 'Şeytanın avukatı alternatif üretmeli');
  assert.equal(scoring.canMarkVerified(liman.eval).ok, false, 'çelişkili küme kapıyı geçememeli');
});

test('RSS / JSON Feed / Bülten ayrıştırıcıları çalışır ve bilgi hijyeninden geçer', () => {
  const engine = new ingest.Engine();
  ingest.loadSeed(engine, seed);
  const rss = ingest.parseRSS('<rss><channel><item><title>Ege açıklarında radar aktivitesi</title><description>Yüksek bant emisyonu</description><georss:point>38.5 25.3</georss:point></item></channel></rss>', 's1');
  const js = ingest.parseJSONFeed({ items: [{ title: 'Güney sınırda araç hareketi', content_text: '6 araç gözlendi', _geo: { lat: 36.8, lon: 38.2, precisionKm: 2 } }] }, 's5');
  const bul = ingest.parseBulletin('ZAMAN: 2027-01-01T14:00Z | KONUM: 35.3,35.9 | HASSASİYET: 1 | BAŞLIK: Rıhtım gözlemi\nİkinci depo çevresinde duman azaldı.', 's6');
  assert.equal(rss.length + js.length + bul.length, 3);
  [...rss, ...js, ...bul].forEach((it) => {
    const res = engine.ingest(it);
    assert.equal(schema.validateReport(res.report).length, 0);
    assert.equal(schema.validateAnalysis(res.cluster.analysis).length, 0);
  });
});

test('Zaman kaydırıcı (-48s .. canlı): geçmiş kesit gelecekteki raporları dışlar', () => {
  const now = Date.now();
  const engine = new ingest.Engine({ now: () => now });
  ingest.loadSeed(engine, seed);
  const liveCount = engine.viewAt(null).reduce((s, v) => s + v.reports.length, 0);
  const pastCount = engine.viewAt(now - 24 * util.HOUR).reduce((s, v) => s + v.reports.length, 0);
  assert.ok(pastCount < liveCount && pastCount > 0, '24 saat öncesinde daha az rapor olmalı');
});

test('Erken Uyarı & Tehdit Matrisi: eşik eşleşmesi ve tekrar önleme', () => {
  const engine = new ingest.Engine();
  ingest.loadSeed(engine, seed);
  const regs = Object.values(engine.regions);
  const mat = alerts.threatMatrix(engine.viewAt(null), regs);
  assert.equal(mat.length, 5);
  const fired = {};
  const crit = Object.values(engine.clusters).find((c) => c.severity >= 5);
  const first = alerts.evaluate(crit, alerts.DEFAULT_RULES, fired);
  const second = alerts.evaluate(crit, alerts.DEFAULT_RULES, fired);
  assert.ok(first.length >= 1);
  assert.equal(second.length, 0, 'aynı alarm tekrar tetiklenmemeli');
});

test('DDIL Senkronizasyon: HLC, sözlük paketleme, öncelikli bütçe ve ihtiyatlı çakışma çözümü', () => {
  const out = new sync.Outbox('n1');
  out.push('analysis.note', 'k001', { note: 'düşük öncelik' });
  out.push('alarm', 'k002', { sev: 5, title: 'kritik' });
  const pend = out.pending();
  assert.equal(pend[0].type, 'alarm', 'P0 alarm önce gönderilmeli');
  const enc = sync.encodeBatch(pend);
  const dec = sync.decodeBatch(enc);
  assert.equal(dec.length, 2);
  assert.equal(dec[0].entityId, 'k002');
  const sentHF = out.drain(sync.LINKS.hf, 0.5); // 18.75 B → henüz paket gönderemez
  assert.equal(sentHF.length, 0);
  const sentLAN = out.drain(sync.LINKS.lan, 1);
  assert.equal(sentLAN.length, 2);

  const m = sync.merge(
    { hlc: out.hlc.tick(), base: 'b1', fields: { status: 'DOGRULANDI' }, reportIds: ['r1'] },
    { hlc: out.hlc.tick(), base: 'b1', fields: { status: 'CELISKILI' }, reportIds: ['r2'] },
  );
  assert.equal(m.fields.status, 'CELISKILI', 'eşzamanlı çakışmada ihtiyatlı durum kazanmalı');
  assert.deepEqual(m.reportIds, ['r1', 'r2'], 'OR-Set birleşimi her iki raporu korumalı');
});

test('SHA-256 Denetim Zinciri kurcalamayı tespit eder', () => {
  const store = new Store({ memory: true });
  store.appendAudit('A1', 'k1', 'ok');
  store.appendAudit('A2', 'k2', 'ok');
  assert.equal(store.verifyAudit().ok, true);
  store.audit[0].detail = 'kurcalandı';
  const bad = store.verifyAudit();
  assert.equal(bad.ok, false);
  assert.equal(bad.brokenAt, 1);
});

test('Yerel Dünya Haritası: 202 ülke çözülür, Mercator/Küre ters dönüşüm ve Türkiye sınır tespiti doğru', () => {
  const countries = geo.decodeWorld(WORLD);
  assert.equal(countries.length, 202);
  const tr = geo.countryAt(countries, 32.85, 39.93); // Ankara
  assert.ok(tr && tr.id === '792' && tr.tr === 'Türkiye', 'Ankara Türkiye içinde bulunmalı');
  const flat = new geo.Flat(1000, 600, { lon: 35, lat: 38, zoom: 3 });
  const pt = flat.project(32.85, 39.93);
  const inv = flat.invert(pt[0], pt[1]);
  assert.ok(Math.abs(inv[0] - 32.85) < 0.01 && Math.abs(inv[1] - 39.93) < 0.01);
  const globe = new geo.Globe(1000, 600, { lon: 35, lat: 38, zoom: 1.2 });
  const gpt = globe.project(32.85, 39.93);
  assert.equal(gpt[2], true);
  const ginv = globe.invert(gpt[0], gpt[1]);
  assert.ok(Math.abs(ginv[0] - 32.85) < 0.05 && Math.abs(ginv[1] - 39.93) < 0.05);
});

console.log(`\nToplam ${passed} test geçti.`);
