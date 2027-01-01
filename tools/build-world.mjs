#!/usr/bin/env node
/**
 * HAREKÂT-İZ — Dünya haritası üretim aracı
 * -----------------------------------------
 * Natural Earth (kamu malı) 1:50m ülke sınırlarını TopoJSON olarak alır,
 * kendi çözücümüzle (harici bağımlılık YOK) GeoJSON halkalarına açar,
 * Douglas–Peucker ile sadeleştirir, 0.01° tamsayı delta kodlamasıyla
 * sıkıştırır ve uygulamanın çevrimdışı kullandığı `js/data/world-data.js`
 * dosyasını üretir. Çalışma zamanında hiçbir harita sunucusuna/CDN'e
 * ihtiyaç yoktur (DDIL uyumlu).
 *
 * Kullanım:
 *   node tools/build-world.mjs                # jsDelivr'den indirir
 *   node tools/build-world.mjs ./countries-50m.json   # yerel dosyadan
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json';
const TOLERANCE = 0.06; // derece — sadeleştirme eşiği
const Q = 100; // 0.01° hassasiyet

// ISO 3166-1 sayısal kod → Türkçe ad (görünen etiketler)
const TR = {
  '792': 'Türkiye', '760': 'Suriye', '368': 'Irak', '364': 'İran', '268': 'Gürcistan',
  '051': 'Ermenistan', '031': 'Azerbaycan', '300': 'Yunanistan', '100': 'Bulgaristan',
  '196': 'Kıbrıs', '422': 'Lübnan', '376': 'İsrail', '400': 'Ürdün', '682': 'Suudi Arabistan',
  '887': 'Yemen', '512': 'Umman', '784': 'BAE', '634': 'Katar', '414': 'Kuveyt', '048': 'Bahreyn',
  '818': 'Mısır', '434': 'Libya', '788': 'Tunus', '012': 'Cezayir', '504': 'Fas', '729': 'Sudan',
  '728': 'Güney Sudan', '231': 'Etiyopya', '706': 'Somali', '232': 'Eritre', '262': 'Cibuti',
  '404': 'Kenya', '566': 'Nijerya', '562': 'Nijer', '466': 'Mali', '148': 'Çad',
  '643': 'Rusya', '804': 'Ukrayna', '112': 'Belarus', '498': 'Moldova', '642': 'Romanya',
  '616': 'Polonya', '276': 'Almanya', '250': 'Fransa', '380': 'İtalya', '724': 'İspanya',
  '620': 'Portekiz', '826': 'Birleşik Krallık', '372': 'İrlanda', '528': 'Hollanda', '056': 'Belçika',
  '756': 'İsviçre', '040': 'Avusturya', '348': 'Macaristan', '203': 'Çekya', '703': 'Slovakya',
  '688': 'Sırbistan', '191': 'Hırvatistan', '070': 'Bosna-Hersek', '008': 'Arnavutluk',
  '807': 'Kuzey Makedonya', '499': 'Karadağ', '705': 'Slovenya', '578': 'Norveç', '752': 'İsveç',
  '246': 'Finlandiya', '208': 'Danimarka', '233': 'Estonya', '428': 'Letonya', '440': 'Litvanya',
  '398': 'Kazakistan', '860': 'Özbekistan', '795': 'Türkmenistan', '417': 'Kırgızistan',
  '762': 'Tacikistan', '004': 'Afganistan', '586': 'Pakistan', '356': 'Hindistan', '156': 'Çin',
  '496': 'Moğolistan', '392': 'Japonya', '410': 'Güney Kore', '408': 'Kuzey Kore', '158': 'Tayvan',
  '704': 'Vietnam', '764': 'Tayland', '104': 'Myanmar', '050': 'Bangladeş', '360': 'Endonezya',
  '458': 'Malezya', '608': 'Filipinler', '036': 'Avustralya', '554': 'Yeni Zelanda',
  '840': 'ABD', '124': 'Kanada', '484': 'Meksika', '076': 'Brezilya', '032': 'Arjantin',
  '152': 'Şili', '170': 'Kolombiya', '604': 'Peru', '862': 'Venezuela', '192': 'Küba',
  '710': 'Güney Afrika', '024': 'Angola', '180': 'Kongo DC', '834': 'Tanzanya', '800': 'Uganda',
  '304': 'Grönland', '352': 'İzlanda', '275': 'Filistin', '010': 'Antarktika',
};

function decodeTopo(topo) {
  const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
  const arcCoords = (i) => (i < 0 ? arcs[~i].slice().reverse() : arcs[i]);
  const ring = (idxs) => {
    const out = [];
    idxs.forEach((i, k) => { const c = arcCoords(i); out.push(...(k ? c.slice(1) : c)); });
    return out;
  };
  return topo.objects.countries.geometries.map((g) => {
    let polys = [];
    if (g.type === 'Polygon') polys = [g.arcs.map(ring)];
    else if (g.type === 'MultiPolygon') polys = g.arcs.map((p) => p.map(ring));
    return { id: g.id ?? '', name: g.properties?.name ?? '', polys };
  });
}

// Douglas–Peucker (iteratif)
function simplify(pts, tol) {
  if (pts.length <= 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]]; const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop(); const [ax, ay] = pts[a]; const [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay; const len2 = dx * dx + dy * dy || 1e-12;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let t = ((px - ax) * dx + (py - ay) * dy) / len2; t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py; const d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > t2 && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function ringArea(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(s / 2); }

function encodeRing(r) {
  // 0.01° tamsayı, ilk nokta mutlak, sonrakiler delta
  const out = []; let px = 0, py = 0;
  for (const [x, y] of r) { const qx = Math.round(x * Q), qy = Math.round(y * Q); if (out.length && qx === px && qy === py) continue; out.push(qx - px, qy - py); px = qx; py = qy; }
  return out;
}

async function main() {
  const arg = process.argv[2];
  const topo = arg ? JSON.parse(await readFile(arg, 'utf8')) : await (await fetch(SRC_URL)).json();
  const countries = decodeTopo(topo);
  let pointCount = 0;
  const out = countries.map((c) => {
    const polys = [];
    let minx = 180, miny = 90, maxx = -180, maxy = -90;
    for (const poly of c.polys) {
      const rings = [];
      for (let ri = 0; ri < poly.length; ri++) {
        const s = simplify(poly[ri], TOLERANCE);
        if (s.length < 4 || (ri === 0 && ringArea(s) < 0.02)) { if (ri === 0) break; else continue; }
        for (const [x, y] of s) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
        pointCount += s.length; rings.push(encodeRing(s));
      }
      if (rings.length) polys.push(rings);
    }
    return { id: c.id, n: c.name, tr: TR[c.id] || c.name, b: [minx, miny, maxx, maxy].map((v) => Math.round(v * 100) / 100), p: polys };
  }).filter((c) => c.p.length);

  const banner = `/* OTOMATİK ÜRETİLDİ — tools/build-world.mjs
 * Kaynak: Natural Earth 1:50m (kamu malı) / world-atlas TopoJSON
 * ${out.length} ülke, ${pointCount} nokta, tolerans ${TOLERANCE}°, kodlama: 0.01° delta tamsayı
 * Çalışma zamanında ağ erişimi gerektirmez. */\n`;
  const js = `${banner}(function (root) {\n  var d = ${JSON.stringify({ v: 1, q: Q, countries: out })};\n  root.HI = root.HI || {};\n  root.HI.WORLD = d;\n  if (typeof module !== 'undefined') module.exports = d;\n})(typeof globalThis !== 'undefined' ? globalThis : this);\n`;
  const dest = path.join(ROOT, 'js', 'data', 'world-data.js');
  await writeFile(dest, js);
  console.log(`✓ ${dest} — ${out.length} ülke, ${pointCount} nokta, ${(js.length / 1024).toFixed(0)} KB`);
}

main().catch((e) => { console.error(e); process.exit(1); });
