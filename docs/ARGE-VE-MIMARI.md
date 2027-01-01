# HAREKÂT-İZ — Ar-Ge, Sistem Mimarisi ve DDIL Senkronizasyon Taslağı

> **Uyarı:** Uygulamadaki tüm başlangıç verileri, olaylar ve kaynak adları eğitim/gösterim amaçlı **sentetiktir**.

## 1. Harekât Gereksinimi ve Tasarım İlkeleri
Kara kuvvetleri sahasında komuta merkezi ve ileri unsurlar sıklıkla **DDIL** (*Denied, Disrupted, Intermittent, Limited* — reddedilen, kesintili, aralıklı, kısıtlı) ağ koşullarında çalışır. Bu nedenle **HAREKÂT-İZ** üç sert mimari karara dayanır:

1. **Sıfır Harici Bağımlılık (100% Çevrimdışı):** Çalışma zamanında hiçbir harita sunucusuna, CDN'e, yazı tipine veya dış API'ye istek atılmaz. 202 ülkelik dünya haritası `tools/build-world.mjs` ile Natural Earth 1:50m (kamu malı) verisinden 0.01° tamsayı delta kodlamasıyla `js/data/world-data.js` (~178 KB) içine gömülmüştür. Topografya, uydu ve kızılötesi zemin dokuları istemci tarafında prosedürel fBm gürültüsüyle üretilir.
2. **Düşük Parlaklık & Çift Kodlama (Renk + Şekil):** Gece/sığınak kullanımına uygun `#0E1318–#161D24` koyu zemin; renk körlüğü ve düşük kontrastlı ekranlarda ayrımı korumak için tüm kaynak türlerinde çift kodlama:
   - **HUMINT:** Üçgen (`▲`, `#F2B84B`)
   - **IMINT:** Kare (`■`, `#4FD1E8`)
   - **OSINT:** Daire (`●`, `#9AA7FF`)
   - **RF / İz:** Elmas (`◆`, `#C58CFF`)
   - **Yüksek Kontrastlı Durumlar:** Camgöbeği (`#22D3EE` doğrulanmış), Kehribar (`#F59E0B` çelişki), Kırmızı (`#EF4444` kritik/alarm).
3. **Zorunlu Bilgi Hijyeni (4 Alan Kuralı):** `js/core/schema.js` içinde `assertValid` her rapor, küme ve brifing çıktısında şu dört alanı **programatik olarak zorunlu** tutar:
   - `ham` (**Ham Veri**): Kaynağın doğrudan ifadesi (yorumsuz).
   - `cikarim` (**Çıkarım / Yorum**): Analist/motor yorumu (`ham` ile birebir aynı olamaz).
   - `guven` (**Güven Seviyesi**): İki parçalı NATO/STANAG 2511 (Admiralty) kodu (`A–F` kaynak güvenilirliği + `1–6` bilgi doğruluğu) ve türetilmiş seviye (`DÜŞÜK` / `ORTA` / `YÜKSEK`).
   - `bilinmeyenler` (**Bilinmeyenler**): En az bir açık belirsizlik maddesi.

---

## 2. Veri Boru Hattı ve Algoritmalar

### 2.1 Alım, Tekilleştirme (Deduplication) ve Hikâye Kümeleme (`js/core/dedup.js`, `js/core/ingest.js`)
- **Biçimler:** RSS 2.0 / Atom (`georss:point` destekli), JSON Feed 1.1 (`_geo` uzantılı) ve yapısal saha bülteni ayrıştırıcıları.
- **Türkçe Normalizasyon & F5 Kök:** Türkçe `İ/ı` duyarlı küçük harfe çevirme, ünsüz yumuşaması normalizasyonu (`b→p, c→ç, d→t, ğ→k`) ve ilk 5 harf kesme (Can vd., 2008).
- **2 Aşamalı Tekilleştirme:**
  1. *Kesin kopya:* Normalize metin üzerinde FNV-1a 32-bit özet. Aynı kaynaktan gelen kesin tekrar yeni kart oluşturmaz, `dupCount` artırılır.
  2. *Yakın kopya:* 4-karakter shingle + **MinHash (64 permütasyon)** + **LSH (16 bant × 4 satır)**. Tahmini Jaccard benzerliği `≥ 0.55` ise sendikasyon yankısı olarak işaretlenir ve mevcut kümeye bağlanır.
- **Hikâye Kümeleme Skoru:**
  $$\text{Skor} = 0.40 \cdot \text{Jaccard}(\text{kök}) + 0.25 \cdot \text{OlaySözlüğü} + 0.20 \cdot \max\left(0, 1 - \frac{d_{\text{km}}}{180}\right) + 0.15 \cdot \max\left(0, 1 - \frac{\Delta t}{18\text{sa}}\right)$$
  Coğrafi veya zamansal pencere dışındaysa (`0` ise) skor sıfırlanır; farklı yerdeki olaylar yanlışlıkla birleştirilmez.

### 2.2 Çapraz Doğrulama & Şeytanın Avukatı (`js/core/scoring.js`)
- **Dairesel Raporlama Koruması:** Her kaynak bir `origin` (köken) kimliği taşır (örn. `AJANS-A` ve `AJANS-A Mobil` aynı `ajans-a` kökenindedir). Bağımsız teyit sayılırken farklı `origin` sayısı esas alınır.
- **Çelişki Tespiti:** (a) Teyit ↔ yalanlama tutum çatışması, (b) aynı metrikte `>%50` sayısal fark (örn. `5 ↔ 20 yaralı`, `30 ↔ 14 zırhlı araç`), (c) doğrulanmış konumlar arasında `>45 km` fark.
- **Şeytanın Avukatı (ACH — Rakip Hipotezler Analizi):** Richards Heuer yöntemine uygun olarak ana tez ve olaya özgü alternatif açıklamalar (endüstriyel kaza, rutin rotasyon, maskirovka, sivil RF girişimi, eski görüntü geri dönüşümü, dairesel raporlama) **en az tutarsızlık** sırasıyla listelenir.
- **Doğrulama Kapısı (`canMarkVerified`):** Bilgi doğruluğu `≤ 2`, çözülmemiş çelişki `0` ve bağımsız köken `≥ 2` olmadan `DOĞRULANDI` geçişi uyarı verir ve gerekçe talep eder.

---

## 3. Yerel-Önce Veri Modeli ve DDIL Senkronizasyon Taslağı (`js/core/store.js`, `js/core/sync.js`)

### 3.1 Yerel Depolama (IndexedDB + Service Worker)
| Nesne Deposu | Anahtar | İçerik |
|---|---|---|
| `sources` | `id` | Kaynak tanımı, güvenilirlik (`A–F`), `origin`, kalp atışı (`lastOk`) |
| `reports` | `id` | Ham rapor, MinHash imzası, tutum, zorunlu 4 alan |
| `clusters` | `id` | Hikâye kümesi, ağırlıklı konum, değerlendirme, durum geçmişi |
| `audit` | `seq` | **SHA-256 hash zincirli** denetim kaydı (`prev` + `hash`) |
| `kv` | `k` | Motor sırası, anlık görüntüler (`snapshots`), alarm kuralları |

### 3.2 Düşük Bant Genişliği Senkronizasyon Protokolü
- **Sıralama (HLC):** *Hybrid Logical Clock* (`<mantıksal_zaman>:<sayaç>:<düğüm>`) ile cihaz saat kaymalarına karşı nedensel sıralama.
- **Öncelik Kuyruğu (`Outbox`):**
  - `P0`: Erken uyarı / kritik alarmlar
  - `P1`: Doğrulama durum geçişleri, `Doğrulama'ya Gönder` talepleri, anlık görüntü özetleri
  - `P2`: Yeni raporlar, analist notları, alarm kuralları
  - `P3`: Medya/küçük resim özetleri (düşük bantta ötelenir)
- **Bağlantı Profilleri ve Kredi Bütçesi:**
  - `HF Veri` (300 bps ≈ 37.5 B/sn) · `VHF Taktik` (2.4 kbps ≈ 300 B/sn) · `SATCOM-L` (9.6 kbps ≈ 1.2 KB/sn) · `Taktik LAN` (1 Mbps)
  - Sözlük tabanlı anahtar sıkıştırması (`~0..~g`) ve koordinat 10⁻⁴° (~11 m) yuvarlaması paket boyutunu tipik olarak **%25–40** azaltır; tarayıcıda `CompressionStream('deflate-raw')` ile ek sıkıştırma ölçülebilir.
- **Eşzamanlı Çakışma Çözümü (`sync.merge`):**
  - İki düğüm aynı `base` sürümden çevrimdışı dallanıp durum değiştirirse **ihtiyatlı kural** uygulanır (tehlike veya çelişki asla sessizce örtülmez):
    $$\text{ÇELİŞKİLİ} > \text{DOĞRULAMADA} > \text{REDDEDİLDİ} > \text{DOĞRULANDI} > \text{YENİ}$$
  - Kümeye ait rapor listeleri **OR-Set birleşimi** ile birleştirilir; hiçbir rapor kaybolmaz.

---

## 4. Dünya Haritası Mimarisi (`tools/build-world.mjs`, `js/map/geo.js`, `js/map/worldmap.js`)
- **Üretim:** `node tools/build-world.mjs` Natural Earth TopoJSON verisini kendi çözücümüzle GeoJSON halkalarına açar, iteratif Douglas–Peucker (`0.06°`) ile sadeleştirir ve 0.01° delta tamsayı dizisine sıkıştırır.
- **Çift Projeksiyon:** Düz Web-Mercator (Path2D önbelleğiyle akıcı yakınlaştırma/sürükleme) ve 3B Ortografik Küre (atmosfer halesi + ufuk kırpması).
- **Katmanlar:** Topografya (tepe gölgelemesi + kontur), Uydu mozaiği, Radar taraması, Kızılötesi (ısıl yoğunluk), GPS/RF Parazit altıgen ızgaraları, Gerilim/Risk İndeksi baloncukları, Çelişki Köprüleri ve güneş terminatörü.
