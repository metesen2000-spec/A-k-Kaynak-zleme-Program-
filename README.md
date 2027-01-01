# HAREKÂT-İZ — Saha İstihbarat Akışı

Kara kuvvetleri odaklı, çevrimdışı/izole ağ (**DDIL**) uyumlu, harita merkezli (**GIS / WorldWar Map**) açık kaynak istihbarat (**OSINT**) ve karar destek uygulaması.

## Öne Çıkan Özellikler

- **Gerçek RSS/Atom/JSON Feed Katmanı:** RSS 2.0, Atom ve JSON Feed kaynakları periyodik olarak toplanır; ETag/Last-Modified ve Retry-After dikkate alınır. Tarayıcıda kaynak erişimi başarısız olursa salt okunur proxy fallback denenir.
- **Kaynak Yönetimi:** Kaynak ekleme, aktif/pasif yapma, silme ve son erişim/hata durumları kaynak panelinden izlenebilir.
- **Sürekli Güncelleme:** Aktif gerçek kaynaklar 5 dakikalık periyotla kontrol edilir; sentetik tatbikat akışı ayrı tutulur.
- **Kendi Ürettiğimiz Çevrimdışı Dünya Haritası:** 202 ülke sınırını barındıran yerel vektör dünya haritası (`js/data/world-data.js`, ~178 KB). Çalışma zamanında hiçbir dış harita sunucusu veya CDN kullanmaz. **2B Web-Mercator** ve **3B Ortografik Küre** görünümleri arasında anında geçiş.
- **Katmanlı Durumsal Harita:** Topografya, Uydu, Radar ve Kızılötesi taban katmanları; GPS/RF parazit altıgen ızgaraları, bölgesel Gerilim/Risk İndeksi baloncukları, Çelişki Köprüleri ve Gece/Gündüz terminatörü.
- **Renk ve Şekil Çift Kodlaması:** `HUMINT` (▲ üçgen), `IMINT` (■ kare), `OSINT` (● daire), `RF/İz` (◆ elmas) + yüksek kontrastlı uyarılar (camgöbeği/doğrulanmış, kehribar/çelişki, kırmızı/kritik).
- **Tek Ekranda Senkronize 4 Komuta Bileşeni:**
  1. **Üst Durum Bandı:** Aktif mod (`Akış / Doğrulama / Brifing`), ağ durumu (`İzole / Offline / Senkron`), zaman kaydırıcı (`-48s .. CANLI`), yetki/filigran göstergesi.
  2. **Canlı Haber Akışı (Flow):** RSS/JSON/Bülten alımı, MinHash/LSH tekilleştirme, hikâye kümeleme, `Tümü / Kritik / Çelişkili` sekmeleri, okuma kilidi, kaynak sağlığı kalp atışı ve SHA-256 snapshot/denetim izi.
  3. **Katmanlı Durumsal Harita:** Etkileşimli harita, seçili iz için temsili taktik PiP sensör önizlemesi ve bölgesel gerilim şeridi.
  4. **Çapraz Doğrulama & Kanıt Paneli:** İki parçalı Admiralty puanı (`A–F` + `1–6`), uyumlu/çelişen raporlar, eksik veri sayacı, Şeytanın Avukatı (ACH) ve `Doğrulama'ya Gönder` akışı.
- **Zorunlu 4 Alanlı Bilgi Hijyeni:** Her kart, küme ve brifing çıktısı `Ham Veri`, `Çıkarım/Yorum`, `Güven Seviyesi` ve `Bilinmeyenler` alanlarını şema düzeyinde zorunlu kılar.
- **Ek Modüller & Mobil Tanıtım Kolajı:** Erken Uyarı + Tehdit Matrisi + Alarm Yapılandırması (bölge, şiddet eşiği 1–5, bildirim tipi), DDIL Senkronizasyon Merkezi ve **App Store / Saha Tableti 4 Dikey Telefon Tanıtım Kolajı** (`Mobil Kolaj (4)` sekmesi).

## Çalıştırma

Herhangi bir derleme adımı gerekmez. Statik bir yerel sunucu ile açabilirsiniz:

```bash
python3 -m http.server 8080
# Tarayıcıda: http://localhost:8080
```

## Testler ve Harita Yeniden Üretimi

```bash
# Birim ve entegrasyon testlerini çalıştır
node tests/run.mjs

# (İsteğe bağlı) Dünya haritası vektör dosyasını Natural Earth'ten yeniden üret
node tools/build-world.mjs
```

## Dizin Yapısı

```text
├── index.html                  # Komuta merkezi 3 sütunlu yerleşim + modüller
├── manifest.webmanifest        # Çevrimdışı PWA bildirimi
├── sw.js                       # DDIL önbellekleme Service Worker'ı
├── css/
│   ├── tokens.css              # #0E1318–#161D24 tema ve renk belirteçleri
│   └── app.css                 # Masaüstü 3 sütun, mobil görünüm ve 4 telefonlu kolaj
├── js/
│   ├── core/                   # util, schema, dedup, scoring, ingest, alerts, sync, store
│   ├── data/                   # world-data.js (202 ülke vektör), seed.js (sentetik senaryo)
│   ├── map/                    # geo.js (projeksiyon/doku), worldmap.js (Canvas 2D GIS)
│   ├── ui/                     # icons.js, flow.js, evidence.js, modules.js
│   └── app.js                  # Ana durum ve olay denetleyicisi
├── tools/build-world.mjs       # Natural Earth TopoJSON → yerel vektör dönüştürücü
├── tests/run.mjs               # Otomatik doğrulama testleri
└── docs/ARGE-VE-MIMARI.md      # Ayrıntılı Ar-Ge, algoritma ve DDIL senkron taslağı
```

> **Not:** Uygulama içindeki tüm başlangıç istihbarat senaryoları ve sensör önizlemeleri **sentetik/temsilidir**.