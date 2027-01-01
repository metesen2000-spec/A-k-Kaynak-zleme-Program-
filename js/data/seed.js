/* HAREKÂT-İZ — Tatbikat senaryosu (SENTETİK VERİ)
 * Tüm olaylar, kaynak adları ve sayılar KURGUSALDIR; eğitim/gösterim amaçlıdır.
 * Coğrafya gerçek dünya haritası üzerinde yalnızca konumlandırma içindir.
 */
(function (root) {
  'use strict';
  var HI = (root.HI = root.HI || {});

  var SOURCES = [
    { id: 's1', name: 'AJANS-A', kind: 'OSINT', channel: 'RSS', reliability: 'B', origin: 'ajans-a', heartbeatSec: 300 },
    { id: 's2', name: 'AJANS-A Mobil', kind: 'OSINT', channel: 'JSON', reliability: 'B', origin: 'ajans-a', heartbeatSec: 300 },
    { id: 's3', name: 'Yerel Basın Bülteni', kind: 'OSINT', channel: 'BÜLTEN', reliability: 'C', origin: 'yerel', heartbeatSec: 900 },
    { id: 's4', name: 'Sosyal Medya Akışı', kind: 'OSINT', channel: 'JSON', reliability: 'E', origin: 'sosyal', heartbeatSec: 120 },
    { id: 's5', name: 'Uydu Görüntü Servisi', kind: 'IMINT', channel: 'JSON', reliability: 'B', origin: 'uydu', heartbeatSec: 1800 },
    { id: 's6', name: 'Saha Raporu · Tim-3', kind: 'HUMINT', channel: 'BÜLTEN', reliability: 'B', origin: 'tim3', heartbeatSec: 3600 },
    { id: 's7', name: 'Muhbir Ağı K-12', kind: 'HUMINT', channel: 'BÜLTEN', reliability: 'D', origin: 'k12', heartbeatSec: 3600, staleH: 3.4 },
    { id: 's8', name: 'RF Spektrum Sensörü S-4', kind: 'RF', channel: 'SENSÖR', reliability: 'A', origin: 's4', heartbeatSec: 60 },
    { id: 's9', name: 'GNSS Parazit Monitörü', kind: 'RF', channel: 'SENSÖR', reliability: 'A', origin: 'gnss', heartbeatSec: 60 },
    { id: 's10', name: 'Resmî Açıklama Bülteni', kind: 'OSINT', channel: 'RSS', reliability: 'C', origin: 'resmi', official: true, heartbeatSec: 1800 },
    { id: 's11', name: 'Denizcilik AIS Akışı', kind: 'RF', channel: 'JSON', reliability: 'C', origin: 'ais', heartbeatSec: 180, staleH: 0.9 },
    { id: 's12', name: 'NOTAM / Havacılık', kind: 'OSINT', channel: 'RSS', reliability: 'B', origin: 'notam', official: true, heartbeatSec: 900 },
  ];

  var REGIONS = [
    { id: 'guney', name: 'Güney Sınır Hattı', code: 'SEKTÖR-G', lat: 36.85, lon: 38.4, series: [41, 44, 43, 52, 58, 63, 71] },
    { id: 'dakdeniz', name: 'Doğu Akdeniz', code: 'SEKTÖR-DA', lat: 35.2, lon: 34.6, series: [38, 40, 39, 45, 49, 61, 78] },
    { id: 'kafkas', name: 'Kafkasya Koridoru', code: 'SEKTÖR-K', lat: 40.9, lon: 45.2, series: [30, 29, 33, 35, 34, 38, 40] },
    { id: 'karadeniz', name: 'Kuzey Karadeniz', code: 'SEKTÖR-KK', lat: 44.9, lon: 32.9, series: [55, 57, 60, 58, 62, 66, 68] },
    { id: 'kirak', name: 'Dağlık Kuşak (Doğu)', code: 'SEKTÖR-D', lat: 37.25, lon: 43.9, series: [47, 45, 50, 49, 53, 55, 57] },
    { id: 'hurmuz', name: 'Hürmüz Boğazı', code: 'SEKTÖR-H', lat: 26.55, lon: 56.35, series: [50, 52, 55, 61, 66, 70, 72] },
    { id: 'babul', name: 'Babülmendep', code: 'SEKTÖR-B', lat: 12.9, lon: 43.35, series: [60, 63, 66, 64, 70, 74, 77] },
    { id: 'dogueu', name: 'Doğu Avrupa Cephesi', code: 'SEKTÖR-DE', lat: 48.4, lon: 37.6, series: [70, 72, 74, 73, 76, 79, 82] },
    { id: 'sahel', name: 'Sahel Kuşağı', code: 'SEKTÖR-S', lat: 15.2, lon: 1.6, series: [33, 35, 36, 38, 37, 41, 47] },
    { id: 'ege', name: 'Ege Hava Sahası', code: 'SEKTÖR-E', lat: 38.6, lon: 25.4, series: [22, 24, 23, 25, 28, 31, 34] },
  ];

  // GNSS/RF parazit bölgeleri (hex ızgara katmanı için)
  var JAMMING = [
    { id: 'j1', lat: 44.6, lon: 33.4, rKm: 260, level: 0.95, label: 'GNSS-KK' },
    { id: 'j2', lat: 36.9, lon: 38.2, rKm: 150, level: 0.7, label: 'GNSS-G' },
    { id: 'j3', lat: 35.0, lon: 35.3, rKm: 180, level: 0.55, label: 'GNSS-DA' },
    { id: 'j4', lat: 48.0, lon: 38.5, rKm: 320, level: 0.85, label: 'GNSS-DE' },
    { id: 'j5', lat: 26.8, lon: 55.8, rKm: 160, level: 0.5, label: 'GNSS-H' },
  ];

  /* Şablon: her biri bir "hikâye". variants: [kaynak, başlık, gövde, dakika-ofset, ek] */
  var TEMPLATES = [
    {
      key: 'liman', region: 'dakdeniz', lat: 35.32, lon: 35.9, agoH: 2.2, sev: 4, status: 'CELISKILI',
      open: ['Patlamanın nedeni (saldırı mı kaza mı)', 'Yaralı sayısı'],
      v: [
        ['s4', 'Liman tarafında büyük patlama sesi, yoğun duman görülüyor', 'Sahil yolundan çekildiği öne sürülen videoda liman yönünde duman sütunu var.', 0, { precisionKm: 8 }],
        ['s1', 'Liman yakınında patlama: bölgede yoğun duman yükseliyor', 'AJANS-A muhabiri liman çevresinde iki ayrı duman kaynağı bildirdi.', 7, { precisionKm: 3 }],
        ['s2', 'Liman yakınında patlama: bölgede yoğun duman yükseliyor', 'AJANS-A muhabiri liman çevresinde iki ayrı duman kaynağı bildirdi.', 9, { precisionKm: 3 }],
        ['s6', 'Liman yakınında iki ardışık patlama duyuldu', 'Tim-3: 14:02 ve 14:05 arasında iki patlama sesi; ambulans hareketliliği gözlendi.', 12, { precisionKm: 1.5, count: 2, metric: 'patlama' }],
        ['s3', 'Limanda patlama sonrası 5 yaralı', 'Yerel hastane kaynaklarına göre 5 yaralı kaldırıldı.', 21, { count: 5, metric: 'yaralı' }],
        ['s4', 'Limandaki patlamada 20 yaralı iddiası', 'Sosyal medyada 20’den fazla yaralı olduğu iddia ediliyor.', 26, { count: 20, metric: 'yaralı' }],
        ['s10', 'Liman idaresi: patlama iddiaları asılsız, endüstriyel yangın kontrol altında', 'Resmî açıklama: depo alanında çıkan yangın söndürüldü, sabotaj bulgusu yok.', 40, {}],
        ['s5', 'Liman rıhtımında ısıl iz ve yanık alan tespit edildi', 'Görüntü: rıhtım 3 numaralı depo çevresinde ~1.2 ha yanık alan, iki yüksek ısıl nokta.', 63, { precisionKm: 0.4 }],
      ],
    },
    {
      key: 'sevkiyat', region: 'guney', lat: 36.78, lon: 38.05, agoH: 5.5, sev: 4, status: 'CELISKILI',
      open: ['Birliklerin niyeti (konuşlanma mı rotasyon mu)'],
      v: [
        ['s7', 'Sınıra 30 araçlık zırhlı konvoy intikal etti', 'K-12: gece boyunca sınır hattına 30 civarı zırhlı araç geldi.', 0, { count: 30, metric: 'zırhlı araç', precisionKm: 10 }],
        ['s4', 'Sınıra doğru uzun askeri konvoy görüntüsü', 'Gece çekildiği öne sürülen video: karayolunda uzun araç kolu.', 18, { precisionKm: 25 }],
        ['s8', 'Sınır hattında taktik telsiz trafiğinde belirgin artış', 'S-4: VHF taktik bantta son 6 saatte trafik yoğunluğu 3.1 kat arttı.', 45, { precisionKm: 5 }],
        ['s5', 'Sınır hattına 12 km mesafede 14 zırhlı araç konuşlanması görüldü', 'Görüntü: açık alanda 14 zırhlı araç ve 3 lojistik kamyonu; kamuflaj ağı yok.', 150, { count: 14, metric: 'zırhlı araç', precisionKm: 0.5 }],
      ],
    },
    {
      key: 'gnss', region: 'karadeniz', lat: 44.7, lon: 33.2, agoH: 9, sev: 3, status: 'DOGRULANDI',
      open: ['Parazitin kaynağı ve platformu'],
      v: [
        ['s9', 'Kuzey Karadeniz’de GNSS parazit seviyesi kritik', 'Monitör: L1 bandında 40 km yarıçapta C/N0 düşüşü, konum hatası >300 m.', 0, { precisionKm: 2 }],
        ['s11', 'Birden fazla geminin AIS konumunda sıçrama: GPS aldatma şüphesi', 'AIS: 7 geminin konumu aynı kara noktasına sıçradı (dairesel desen).', 14, { precisionKm: 5 }],
        ['s12', 'Bölgede GPS parazitine karşı havacılara uyarı yayımlandı', 'NOTAM: GNSS güvenilmez, alternatif seyrüsefer kullanın.', 50, { precisionKm: 30 }],
        ['s1', 'Karadeniz’de GPS karışması gemi trafiğini etkiliyor', 'Denizcilik kaynakları seyir aksaklıkları bildiriyor.', 95, {}],
      ],
    },
    {
      key: 'iha', region: 'kirak', lat: 37.3, lon: 43.7, agoH: 3.6, sev: 3, status: 'DOGRULAMADA',
      open: ['İHA tipi ve kalkış noktası'],
      v: [
        ['s8', 'Dağlık kuşakta İHA kontrol bağlantısı frekansı tespit edildi', 'S-4: 2.4 GHz bandında sıçramalı kontrol bağlantısı, 38 dk süre.', 0, { precisionKm: 4 }],
        ['s6', 'Bölge üzerinde alçak irtifada İHA sesi duyuldu', 'Tim-3: köy doğusunda 20 dk boyunca pervane sesi, görsel temas yok.', 11, { precisionKm: 2 }],
        ['s4', 'Köy üzerinde dron uçtuğu iddia ediliyor', 'Yerel hesaplar gece boyunca dron gördüklerini iddia ediyor.', 30, {}],
      ],
    },
    {
      key: 'tanker', region: 'hurmuz', lat: 26.5, lon: 56.5, agoH: 14, sev: 3, status: 'YENI',
      open: ['Bekleme nedeni (sigorta, tehdit, ticari)'],
      v: [
        ['s11', 'Hürmüz’de tanker AIS sinyalini kapattı, rota dışı seyir', 'AIS: tanker 3 saat sinyal vermedi, yeniden göründüğünde 18 nm sapma.', 0, { precisionKm: 3 }],
        ['s1', 'Hürmüz Boğazı’nda tanker trafiğinde yavaşlama', 'Denizcilik takip verilerine göre geçişler %22 azaldı.', 40, {}],
        ['s5', 'Boğaz girişinde 3 tanker demirli, olağan dışı bekleme', 'Görüntü: demir sahası dışında 3 tanker, refakat botu görülmedi.', 200, { count: 3, metric: 'tanker', precisionKm: 0.6 }],
      ],
    },
    {
      key: 'kizildeniz', region: 'babul', lat: 13.1, lon: 43.1, agoH: 1.1, sev: 5, status: 'DOGRULAMADA',
      open: ['Yaklaşan teknelerin kimliği', 'Gemiye hasar olup olmadığı'],
      v: [
        ['s4', 'Kızıldeniz’de ticari gemiye hızlı teknelerle yaklaşma', 'Mürettebat olduğu öne sürülen kişi iki hızlı tekne bildiriyor.', 0, { precisionKm: 20 }],
        ['s11', 'Babülmendep’te ticari gemi ani rota değişikliği yaptı', 'AIS: gemi 2 dk içinde 70° dönüş ve hız artışı.', 6, { precisionKm: 2 }],
        ['s1', 'Kızıldeniz’de deniz güvenliği uyarısı: gemiye yaklaşma', 'Deniz güvenlik merkezi bölgedeki gemilere uyarı yayımladı.', 22, {}],
        ['s12', 'Babülmendep açıklarında deniz güvenliği uyarısı', 'Denizcilere yönelik uyarı: şüpheli tekne faaliyeti.', 31, { precisionKm: 40 }],
      ],
    },
    {
      key: 'enerji', region: 'dogueu', lat: 48.6, lon: 37.2, agoH: 20, sev: 3, status: 'CELISKILI',
      open: ['Kesintinin nedeni'],
      v: [
        ['s3', 'Cephe gerisinde enerji hattında kesinti', 'Yerel bülten: üç ilçede elektrik kesintisi, trafo merkezinde hasar.', 0, { precisionKm: 6 }],
        ['s1', 'Enerji hattında kesinti: trafo merkezi devre dışı', 'AJANS-A: trafo merkezi çevresinde patlama sesi duyulduğu bildirildi.', 25, {}],
        ['s10', 'Enerji idaresi: kesinti teknik arıza kaynaklı, saldırı iddiası asılsız', 'Aşırı yük nedeniyle koruma devreye girdi.', 70, {}],
      ],
    },
    {
      key: 'ateskes', region: 'kafkas', lat: 40.8, lon: 45.5, agoH: 26, sev: 2, status: 'YENI',
      open: ['Sahada uygulamaya yansıyıp yansımadığı'],
      v: [
        ['s10', 'Ateşkes görüşmesinin yeni turu açıklandı', 'Resmî bülten: taraflar haftaya teknik heyet görüşmesi yapacak.', 0, {}],
        ['s1', 'Kafkasya’da ateşkes görüşmesi için yeni tur', 'AJANS-A: teknik heyetler önümüzdeki hafta bir araya gelecek.', 15, {}],
        ['s2', 'Kafkasya’da ateşkes görüşmesi için yeni tur', 'AJANS-A: teknik heyetler önümüzdeki hafta bir araya gelecek.', 16, {}],
      ],
    },
    {
      key: 'notam', region: 'ege', lat: 38.4, lon: 25.2, agoH: 31, sev: 2, status: 'DOGRULANDI',
      open: ['Tatbikata katılan unsurlar'],
      v: [
        ['s12', 'Ege’de geniş alan NOTAM ilanı: planlı hava tatbikatı', 'NOTAM: 3 gün süreli, FL000–FL450 arası rezervasyon.', 0, { precisionKm: 15 }],
        ['s8', 'Ege’de yoğun radar ve hava faaliyeti sinyali', 'S-4: X-bant radar emisyonlarında artış, NOTAM alanıyla örtüşüyor.', 35, { precisionKm: 10 }],
        ['s1', 'Ege’de hava tatbikatı başladı', 'AJANS-A: tatbikat planlandığı şekilde başladı.', 80, {}],
      ],
    },
    {
      key: 'pusu', region: 'sahel', lat: 15.4, lon: 1.2, agoH: 7.5, sev: 3, status: 'YENI',
      open: ['Olayın gerçekliği', 'Görüntünün tarihi'],
      v: [
        ['s4', 'Sahel’de konvoya pusu kurulduğu iddiası', 'Tek hesaptan paylaşılan görüntü; konum etiketi yok, yorumlar tarih tutarsızlığına işaret ediyor.', 0, { precisionKm: 60 }],
      ],
    },
    {
      key: 'siber', region: 'kafkas', lat: 41.7, lon: 44.8, agoH: 11, sev: 2, status: 'YENI',
      open: ['Saldırgan atfı'],
      v: [
        ['s4', 'Bölgesel telekom altyapısına DDoS saldırısı', 'Kullanıcılar mobil veri kesintisi bildiriyor.', 0, {}],
        ['s1', 'Telekom şirketi siber saldırı altında', 'AJANS-A: şirket DDoS saldırısını doğruladı.', 50, {}],
      ],
    },
    {
      key: 'gnss-g', region: 'guney', lat: 36.95, lon: 38.6, agoH: 16, sev: 3, status: 'DOGRULAMADA',
      open: ['Parazitin kasıtlı olup olmadığı'],
      v: [
        ['s9', 'Güney sınır hattında GPS parazit bildirimi', 'Monitör: 25 km yarıçapta GNSS bozulması, 4 saattir sürüyor.', 0, { precisionKm: 3 }],
        ['s6', 'Birlik GPS cihazlarında konum kayması', 'Tim-3: el cihazlarında 150–400 m sapma, yedek seyrüsefere geçildi.', 40, { precisionKm: 1 }],
      ],
    },
  ];

  // Canlı akışta sonradan ortaya çıkacak yeni hikâyeler (simülatör havuzu)
  var LIVE_POOL = [
    { key: 'kopru', region: 'dogueu', lat: 47.9, lon: 36.6, sev: 4, open: ['Köprünün kullanılabilirliği'], v: [
      ['s4', 'Nehir üzerindeki köprüde patlama iddiası', 'Gece paylaşılan videoda köprü yönünde parlama.', 0, { precisionKm: 15 }],
      ['s8', 'Köprü bölgesinde taktik telsiz yoğunluğunda ani artış', 'S-4: olay saatiyle örtüşen trafik sıçraması.', 3, { precisionKm: 6 }],
      ['s3', 'Köprü trafiğe kapatıldı', 'Yerel bülten: köprü geçişleri durduruldu.', 6, {}],
      ['s5', 'Köprü ayağında hasar izi görüldü', 'Görüntü: güney ayakta ~15 m hasarlı bölüm.', 11, { precisionKm: 0.3 }],
    ] },
    { key: 'havaalani', region: 'dakdeniz', lat: 34.9, lon: 33.6, sev: 3, open: ['Kapanışın süresi'], v: [
      ['s12', 'Bölge havaalanında uçuşlar geçici olarak durduruldu', 'NOTAM: 4 saat süreyle kalkış/iniş yok.', 0, { precisionKm: 2 }],
      ['s4', 'Havaalanında uçuşlar durdu, yolcular tahliye ediliyor iddiası', 'Yolcu paylaşımları.', 2, {}],
      ['s10', 'Havaalanı yönetimi: kapanış planlı bakım nedeniyle, tahliye iddiası asılsız', 'Resmî açıklama.', 7, {}],
    ] },
    { key: 'kafile', region: 'kirak', lat: 37.0, lon: 44.2, sev: 3, open: ['Kafilenin rotası'], v: [
      ['s6', 'Dağ geçidinde 6 araçlık kafile gözlendi', 'Tim-3: doğuya ilerleyen 6 pikap.', 0, { count: 6, metric: 'araç', precisionKm: 1 }],
      ['s8', 'Geçit bölgesinde el telsizi trafiği', 'S-4: UHF bantta kısa yayınlar.', 4, { precisionKm: 5 }],
    ] },
  ];

  HI.seed = { SOURCES: SOURCES, REGIONS: REGIONS, JAMMING: JAMMING, TEMPLATES: TEMPLATES, LIVE_POOL: LIVE_POOL };
  if (typeof module !== 'undefined') module.exports = HI.seed;
})(typeof globalThis !== 'undefined' ? globalThis : this);
