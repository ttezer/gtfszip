# gtfszip — önerilen iş planı

## Amaç

GTFS ZIP beslemeleri için projede ortak kullanılacak bağımsız bir Rust okuyucusu geliştirmek. ZIP kapsayıcı okuyucusunu ve DEFLATE çözücüsünü kendimiz yazacağız. Okuyucu, GTFS girdilerini akış olarak sunacak; tüm arşivin veya açılmış tabloların belleğe kopyalanmasını gerektirmeyecek.

Proje, `gtfs-analyzer` deposundan ayrı olarak GTFS çalışma klasöründeki `gtfszip/` dizininde başladı. 2026-12-08'de bağımsız Git deposu başlatıldı; yerel dal `main`, `origin` ise `ttezer/gtfszip` özel deposudur. Push yapılmadı.

## Tasarım ilkeleri

- Yalnızca GTFS için gereken ZIP okuma özellikleri; ZIP yazma ve genel amaçlı dosya çıkarma API'si yok.
- Üretim kodunun ZIP/DEFLATE bağımlılığı olmayacak. Geliştirme/test bağımlılıkları, yalnız diferansiyel doğrulama, manifest okuma ve fuzz hedefleri için kullanılabilir; son kullanıcı derlemelerine girmeyecek.
- Dosya, bayt dilimi ve ileride tarayıcı kaynakları aynı arşiv mantığına bağlanabilsin diye kaynak erişimi soyutlanır.
- Normal okuma sırasında girdiler diske çıkarılmaz.
- Girdi sırası korunur; aynı adlı dosyalar için davranış açıkça belirlenir.
- Her sınırda taşma denetimi, CRC, açılma sınırları ve sınırlı metadata kullanılır.
- Güvenli Rust kullanılır; desteklenmeyen ZIP özellikleri sessizce yanlış okunmak yerine açık hata verir.

## Karara bağlanan mimari ilkeler

- ZIP girdisi ve DEFLATE çözücüsü çağıranın parça parça ilerlettiği durum makineleri olacak. Çekirdek ihtiyaç duyduğu girdi aralığını (ofset ve uzunluk) bildirecek; çağıran bu aralığın baytlarını sağlayıp ilerlemeyi sürdürecek. Böylece tarayıcı `Blob` okumaları asenkron olarak JS tarafında yapılabilir ve tüm arşivin belleğe alınması gerekmez. Dosya/CLI için senkron sarmalayıcı aynı çekirdeğin üstünde çalışabilir.
- Kaynak arayüzü paylaşılan seek imleci kullanmayacak. Senkron kaynaklarda denetimli `read_at(offset, buffer)` benzeri ofsetli okuma kullanılacak; asenkron kaynak sürücüsü istenen aralığı çekirdekten alıp sonucu sonradan besleyecek. `Read + Seek` uyarlayıcısı varsa yalnız senkron kaynakların sarmalayıcısı olacak, çekirdeğin varsayımı olmayacak.
- Okuma sonucu iki ayrı kanal sunacak: okumayı durduran yapısal/işlemsel hatalar (`Err`) ve güvenle devam edilebilen arşiv teşhisleri. Teşhisler okuyucuda ham sinyal olarak kalacak; bunların ARC bulgularına ve önem düzeylerine eşlenmesi pipeline politikasında yapılacak. Yapısal sınırları veya belirlenmiş kaynak bütçesini aşan her durum `Err` olur; aşım gerçekleşmeden önce fark edilebilen anomali ayrıca teşhis olarak kaydedilir. Güvenli sınırlar içinde devam edilemiyorsa teşhis kaydı okumayı sürdürmez.
- Her ZIP girdisinin bağımsız okuyucu/durum makinesi olacak. Aynı arşiv kaynağından birden fazla girdi eşzamanlı okunabilecek; paylaşılan seek imleci ve girdiler arasında paylaşılan çözücü durumu olmayacak. Eşzamanlı okuyucu ve toplam tampon bütçeleri 0. aşamada sınırlandırılacak.
- Teşhis saklama alanı sınırlı olacak: her teşhis türü için ilk 8 örnek tutulacak, tüm olayların sayacı ayrıca doyumlu `u64` olarak artırılacak ve örneklerin toplam saklama bütçesi 256 KiB ile sınırlandırılacak. Sınıra sığmayan değişken uzunluklu örnek alanları kısaltılacak; örnek sınırı toplam sayacı etkilemeyecek.
- Kopya karşılaştırması `Identical`, `Different` veya `Incomplete { reason }` sonucu verecek. `Incomplete` arşiv oluşturma, girdi açma, veri okuma, CRC doğrulama veya limit aşımı gibi nedeni ayrı ayrı taşıyacak. İlk sürümün pipeline uyumluluk eşlemesi, mevcut davranış gibi her `Incomplete` sonucunu `Different`/ARC_038 sayacak; bu geçici rapor politikası sonraki bir kural/sözleşme kararıyla değiştirilebilir.
- Kopya karşılaştırmasının açtığı baytlar yalnız karşılaştırmaya özel sayaç ve limitlere yazılacak; normal doğrulamanın toplam açma bütçesinden düşülmeyecek. Eski davranışta her karşılaştırma kendi `left_total`/`right_total` sayaçlarını ve varsayılan decompression limitlerini kullanır. İlk sürüm bu limit değerlerinde `DEFAULT_DECOMPRESSION_LIMITS` ile birebir aynı kalacak; ölçüme dayalı farklı bir değer seçmek sonraki, ayrı bir davranış değişikliği olacak.
- İç içe ZIP girdileri açılmayacak veya özyinelemeli olarak okunmayacak. ARC_023 uyumluluğu için yalnızca ham girdi adı küçük harfli `.zip` ile bitiyorsa tespit sinyali üretilecek (`raw_name.ends_with(".zip")`; büyük/küçük harf duyarlı). GTFS tablo araması bu girdide `continue` ile atlayacak. Girdi aynı adlı kopya grubundaysa kopya karşılaştırması ve ARC_038/ARC_039 gruplaması yine yapılacak; tespit için içerik imzası okunmayacak. Büyük harf duyarsızlaştırması ayrı kural değişikliği olarak ele alınacak.
- Girdi adında UTF-8 bayrağı (bit 11) varsa ad UTF-8 olarak çözülür; bayrak yoksa ham baytlar korunur, ASCII dışı ad için teşhis üretilir ve CP437 yorumu yapılmaz. Büyük/küçük harf normalleştirilmez; GTFS tablo eşlemesi analyzer'ın mevcut davranışını aynen korur.
- CRC yalnız açık `finish()` işlemiyle doğrulanır. Girdi yarıda bırakılırsa `Unverified` kalır; `Drop` I/O veya CRC hesabı yapmaz.
- Anomali kapsamı v1 için ARC_036, ARC_038, ARC_039, ARC_023 ve ARC_024'tür. ZIP çekirdeği ham sinyalleri üretir; ARC eşlemesi pipeline adaptöründedir. ARC_017 CSV başlık kuralıdır ve ZIP çekirdeğinin kapsamına girmez. ZIP64 tanımlayıcı genişliği uyuşmazlığı teşhisi ilk sürümde ARC'ye bağlanmaz.

Performans eşiği ve tüm desteklenen ZIP özellikleri henüz karara bağlanmamıştır; bunlar aşağıdaki aşamalarda ölçüm ve korpus sayımıyla belirlenecek.

## Aşamalar

### 0. Desteklenen GTFS arşiv biçimini kararlaştır

Uygulamadan önce uyumluluk sözleşmesini yazılı hâle getir.

- `gtfs-analyzer/notgit/corpus/zips` içindeki arşivleri yalnız merkez dizinlerinden say. Bozuk adayları geçerli feed sayımından ayır ve kullandıkları metadata'yı raporla.
#### Korpus sayımı ve v1 destek matrisi

`gtfs-analyzer/notgit/corpus/zips` taraması 2026-12-08 tarihinde tamamlandı. 831 ZIP adayı bulundu; 829'u ayrıştırıldı, ikisi ZIP olmadığı için ayrı hata örneği olarak kaldı. Ayrıştırılan 829 arşivde 10.320 merkez dizini girdisi sayıldı.

| Özellik | Ölçüm | v1 kararı |
| --- | --- | --- |
| Stored (yöntem 0) | 127 girdi / 61 feed | Destekle |
| Deflate (yöntem 8) | 10.193 girdi / 823 feed | Destekle |
| Veri tanımlayıcısı (bit 3) | 4.080 girdi / 316 feed | Destekle; imzalı ve imzasız biçimleri kapsa |
| ZIP64 girdi ekstrası (`0x0001`) | 71 girdi / 7 feed | Destekle |
| ZIP64 EOCD ve yer göstericisi | `mdb-2607` arşivi | Destekle; bağımsız sentetik test ekle |
| Diğer sıkıştırma yöntemleri | Geçerli korpusta 0 | `Err`; hata yöntem kodunu içersin |
| ZIP olmayan girdiler | 2 aday: HTML (`mdb-1057`), XML (`mdb-874`) | `ZipUnreadable` fatal hata olarak eşle; mevcut CLI çıkış kodu 2 ile uyumlu kal |

Yöntem başına feed sayıları örtüşür. Korpus sayımı her feed'in merkez dizininden yapıldı; girdiler açılmadı.

**BODS teyidi:** BODS feed'i (sürüm `20261127_042338`; arşiv 2.155.595.192 bayt; ölçüm tarihi 2026-12-06) önceki ölçümdeki arşivle eşleşiyor. `shapes.txt` (açılmış 6.438.256.692, sıkıştırılmış 960.380.187 bayt) ve `stop_times.txt` (açılmış 6.438.256.721, sıkıştırılmış 1.101.521.655 bayt) yöntem 8, bit 3 açık ve ZIP64 `0x0001` girdileridir. ZIP64 ekstraları merkez dizininde bulunur, yerel başlıklarda bulunmaz. Her iki girdinin imzalı veri tanımlayıcısı 24 bayttır; CRC ve 64 bit boyutlar merkez dizini değerleriyle eşleşti. Bu nedenle yerel başlık genişlik sinyali klasik biçimi önceliklendirse de ZIP64 adayı merkez diziniyle eşleşir. Arşivde ZIP64 EOCD/yer göstericisi yok; klasik EOCD'nin sayısı, dizin boyutu ve ofseti klasik alanlara sığıyor. Sonuç: girdi düzeyinde ZIP64 kullanılıyor, arşiv düzeyinde kullanılmıyor.

- Bit 3 açık girdide veri tanımlayıcısı genişliği, yerel başlıktaki ZIP64 ek alanı sinyaliyle önceliklendirilir; sonra diğer genişlik de denenir. Her genişlikte imzalı/imzasız biçimlerin CRC ve boyutları merkez dizini değerleriyle karşılaştırılır; yalnız eşleşen aday kabul edilir, hiçbiri eşleşmezse `Err` verilir. Kabul edilen biçim yerel başlıktaki ek alan sinyaliyle uyuşmuyorsa ham teşhis kaydedilir. Bu teşhis ilk sürümde hiçbir ARC kuralına eşlenmez; ARC eşlemesi sonraki bir karar olarak kalır. Klasik biçimde imzalı 16/imzasız 12, ZIP64 biçiminde imzalı 24/imzasız 20 bayt kullanılır.
- Çok diskli arşivleri açıkça reddet. Şifreli girdi merkez dizini listesini engellemez; yalnız o girdiyi açma `Unsupported` döndürür. Analyzer uyarlaması, bugün tüm girdileri açarken oluşan `ZipUnreadable` davranışını geçiş aşamasında ayrıca korur.
- Besleme düzeni: kökteki GTFS dosyaları ve desteklenecek tek sarmal klasör düzeni.
- Girdi adlarında UTF-8 bayrağı, ham bayt saklama, ASCII dışı ad teşhisi ve tam eşleşme davranışını yukarıdaki karara göre uygula.
- Aynı adlı girdiler: merkez dizini sırasını koru; doğrulama ilk kopyayı okusun; ARC_038 karşılaştırma için diğer kopyaların bilgisini sunsun.
- EOCD aramasını dosya sonundan en fazla 65.557 bayt geriye sınırla; adayın yorum uzunluğu ve merkez dizini sınırlarıyla tutarlılığını doğrula. Başına ek veri konmuş (SFX) arşivlere uygulanacak ofset kuralını belirle.
- İç içe ZIP girdileri için mevcut ARC_023 davranışını destek matrisinde koru: yalnız `raw_name.ends_with(".zip")` ile (harf duyarlı) tespit et, iç arşivi açma; `.zip` girdisini tablo aramasında atla. Aynı adlı kopya grupları yine karşılaştırılır ve ARC_038/ARC_039'a dâhil edilir.
- Girdi sayısı, merkez dizini boyutu, tek girdinin açılmış boyutu, normal doğrulamanın toplam açılmış iş/bayt bütçesi, sıkıştırma oranı, ARC_038/039 için ayrı kopya karşılaştırma bütçesi, teşhis örnek bütçesi, eşzamanlı okuyucu sayısı ve toplam tampon bütçesi sınırlarını belirle. Kopya karşılaştırma baytları kendi karşılaştırma sayaçlarına yazılır ve normal doğrulamanın toplam bütçesini tüketmez.
- Her ZIP özelliği ve anomali için sonucu sınıflandır: yapısal fatal hata, okunabilir anomali sinyali veya desteklenmeyen özellik. ARC kurallarıyla eşlemesini de korpusa göre belgele.
- Üretim kodunda ZIP/DEFLATE bağımlılığı kullanma. Geliştirme/testte bağımsız çözücü, arşiv okuyucu veya fuzz aracı bağımlılığı kullanılabilir; bunlar üretim derlemesine eklenmez.
- Performans geçidini burada belirle: mevcut Rust ZIP/DEFLATE okuyucusuyla aynı makinede, aynı sıkıştırılmış girdiler üzerinde referans açılmış bayt/s ve tepe bellek ölçümünü al; büyük gerçek beslemede uçtan uca süre/belleği de kaydet. Bu başlangıç ölçümünden sonra, 3. aşama kodu yazılmadan önce kabul edilebilir gerileme eşiğine karar ver; yeni çözücü aynı yöntemle karşılaştırılır.

**Çıktı:** korpus sayımları, destek matrisi, tanı/fatal hata eşlemesi ve ölçülebilir performans kabul eşiği. Açık uyumluluk kararlarını ilk aşama kodundan önce ver.

**Aşama kapanış koşulu:** proje korpusundaki yöntem/ZIP64/veri tanımlayıcısı sayımları tamamlanmadan ve BODS merkez dizininden ZIP64 kullanımı teyit edilmeden 0. aşama kapanmış sayılmaz. Bu koşullar 2026-12-08 tarihinde karşılandı; 0. aşama kapatıldı.

**SFX ofset kararı:** ZIP ofsetleri fiziksel dosya başlangıcına göre yorumlanır; okuyucu başa eklenmiş öneki sezerek ofsetleri düzeltmez. Ofsetleri fiziksel dosya başlangıcına göre güncellenmiş SFX arşivleri normal sınır kontrollerinden geçebilir; önek ekleyip göreli ofsetleri değiştirmeyen arşivler `Err` olur.

### 1. Küçük ve bağımsız bir referans korpusu hazırla

829 geçerli proje korpus arşivini, iki ZIP olmayan adayı, BODS'u stres girdisi olarak ve aşağıdaki sentetik örnekleri kabul kümesine al. Küçük, tekrarlanabilir arşivler üret: Stored ve Deflate; sabit ve dinamik Huffman blokları; ZIP64 metadata ve ZIP64 EOCD/yer göstericisi; klasik ve ZIP64 veri tanımlayıcılarının imzalı/imzasız biçimleri (16/12 ve 24/20 bayt); ZIP64 ek alanı yalnız merkez dizininde olan girdi; sıfır girdili arşiv, sıfır baytlı girdi ve dizin girdisi; sarmal besleme klasörü; farklı sıralardaki aynı adlı girdiler; eşit boyut/CRC32'ye rağmen farklı baytlı kopyalar; kesilmiş veri; hatalı CRC; boyut/ofset taşması; kısmi tüketimli önden okuma; aynı kaynaktan eşzamanlı girdi okuma; teşhis örneği ve sayaç sınırları; merkez dizini kaydının iki parça arasına bölünmesi; EOCD kayıt sayısı/boyutu uyuşmazlığı; `.zip`/`.ZIP` ve aynı adlı `.zip` davranışları; bozuk kopya nedeniyle tamamlanmayan karşılaştırma; desteklenmeyen yöntem kodu; ZIP olmayan HTML/XML girdileri.

3. aşama DEFLATE çözücüsünün ZIP dışı test edilebilmesi için `tests/fixtures/deflate/` altında ham akışlar ve beklenen çıktı dosyaları da hazırla: 32 KiB pencere/mesafe sınırı ve sarma, 258 baytlık uzunluk, örtüşen kopya, stored/fixed/dynamic blokların tek akışta birleşimi, boş çıktı, BTYPE=3, aşırı dolu/eksik Huffman ağaçları, ayrılmış literal/mesafe sembolleri, çıktı başlangıcından önceye işaret eden mesafe, LEN/NLEN uyuşmazlığı ve akış ortasında kesilme. Bozuk Huffman örnekleri elle bit yazımıyla oluşturulur. Üretim araç zinciri sürüme bağlı olabileceğinden depodaki akışlar oracle'dır; CI üreticiyi çalıştırıp hash karşılaştırmaz.

ZIP64 yerel başlık örneği `zipfile` `force_zip64=True` ile üretilebilir; yalnız merkez dizininde ZIP64 ek alanı olan örnek ve arşiv düzeyinde ZIP64 EOCD örneği ayrıca hazırlanır. Her fixture'ın girdileri, beklenen baytları veya hata türü manifestte yazılı olur. Üretim/test dışında arşiv oluşturma aracı çağrılmaz; üretici betikleri yalnız geliştirme aracı kalır.

Geliştirme sırasında bağımsız sistem araçlarını veya başka bir uygulamayı karşılaştırma kaynağı olarak kullan; üretim kodu bunları çağırmasın.

**Çıktı:** beklenen girdi baytları ve hataları tanımlanmış test verisi listesi.

**Durum (2026-12-08):** 37 küçük deterministik ZIP/ZIP olmayan fixture, 25 ham DEFLATE akışı ve beklenen çıktıları/sonuçları açıklayan manifestler üretildi. ZIP manifesti araç zinciri için Python/zlib sürümünü kaydeder. Ham DEFLATE örnekleri `tests/fixtures/deflate/` altındadır; hatalı akışlar elle bit yazımıyla üretilir ve depodaki akışlar referanstır. Geçerli küme tek uzunluk-1 mesafe kodu ile mesafe kodu olmayan literal-only dinamik blok örneklerini de içerir. Manifestlerde arşiv dosyasından tek başına ifade edilemeyen kısmi tüketim/önden okuma, eşzamanlı okuyucu ve teşhis sınırı senaryoları da kayıtlı. Üretim betikleri yalnız geliştirme aracıdır; CI'da yeniden üretim/hash karşılaştırması yapılmaz. Bu aşamada Rust okuyucu kodu veya Cargo testi çalıştırılmadı.

**Aşama kapanışı:** küçük arşiv ve ham DEFLATE fixture kümesi Python zlib referansıyla karşılaştırıldı; bu turda 1. aşama kapatıldı.

### 2. Arşiv kaynağını ve ZIP dizin okuyucusunu yaz

- Uzunluk ve ofsetten denetimli okuma işlemi sunan rastgele erişim kaynak API'sini tanımla; eşzamanlı okuyucular ortak seek imlecini paylaşmasın.
- Her girdi için bağımsız okuyucu/durum makinesi oluştur; aynı kaynakta birden fazla girdinin eşzamanlı okunmasını ve kaynak bütçesine bağlı eşzamanlılık sınırını destekle.
- Merkez dizini ayrıştırıcısı bir ZIP kaydının alanları aralık yanıtı sınırında bölündüğünde durumunu koruyarak sürmeli; merkez dizini tüketim boyutu ve kayıt sayısının EOCD ile uyuşmaması `Err` üretmeli.
- Çekirdeğin istenen ofset aralığını bildirdiği ve çağıranın aralık baytlarını sağlayarak ilerlemeyi sürdürdüğü modeli uygula. Sıralı veri okuması için istek en az 256 KiB'lik hedef önden okumayı belirtir; kaynak sınırı ve ayarlanmış üst sınır nedeniyle daha kısa yanıt verilebilir. Bir yanıt en fazla 1 MiB olur. İlerleme sonucu tüketilen bayt sayısını açıkça bildirir; kalan baytlar çekirdekte gizlice kopyalanmaz, çağıranın toplam tampon bütçesi içindeki sınırlı kaynak önbelleğinde tutulabilir. Asenkron kaynak sonucu sonradan verebilir; çekirdeğin Rust `async` kullanması gerekmez.
- Önce bellek içi bayt ve dosya uyarlayıcılarını yaz. Tarayıcı `Blob`/URL prototipi JS tarafındaki aralık okuma ve çekirdeğe geri besleme akışını doğrulayan bir giriş uyarlayıcısıdır; bunu 7. aşamadaki tarayıcı entegrasyonuyla birlikte uygula.
- EOCD, ZIP64 kayıtları ve merkez dizini girdilerini ayrıştır.
- EOCD araması için dosyanın sonundaki en fazla 65.557 baytlık pencereyi ayrı bir metadata aralığı isteği olarak oku; bu pencereyi merkez dizini aralık istekleriyle birleştirme.
- Merkez dizinini 1 MiB'ı aşmayan ardışık metadata yanıtlarıyla durum makinesi olarak ayrıştır. Sabit veya değişken uzunluklu kayıt alanı yanıt sınırında bölünebilir; ayrıştırıcı sonraki parçayla devam etmeli ve tüketilen bayt sayısını bildirmeli. Metadata aralıkları için sıralı veri önden okuması kuralı uygulanmaz; okuma yine aynı sınırlı yanıt boyutuna uyar.
- EOCD adaylarını ters yönde ara; yorum uzunluğunun dosya sonuyla bitmesini ve dizin sınırlarını doğrula; birden çok geçerli aday için deterministik seçim kuralı uygula. Merkez dizininden tüketilen toplam bayt ve ayrıştırılan kayıt sayısı EOCD'deki boyut ve sayı alanlarıyla birebir uyuşmalı; uyuşmazlık `Err` olur.
- Her ofseti, uzunluğu, sayıyı ve toplama işlemini okumadan önce doğrula.
- Merkez dizini sırasını koru ve yalnız sınırlandırılmış girdi metadata'sını tut.

**Çıktı:** girdileri listeleme ve Stored girdiyi indeks/ad ile açma.

**Durum ve kapanış (2026-12-08):** Rastgele erişimli bellek/dosya kaynakları, çağıranın aralık yanıtlarıyla ilerleyen metadata ayrıştırıcısı (yanıt başına en çok 1 MiB), EOCD/ZIP64 EOCD ve parçalanabilir merkez dizini okuyucusu, girdi listeleme ve Stored girdiyi indeksle açma hazır. Klasik EOCD alanları dolu olsa da ZIP64 yer göstericisi kullanılır ve değer uyumu denetlenir; ofsetler istekten önce doğrulanır. `EntryInfo` sürüm üreticisi/gereken sürüm, DOS saat/tarih ve dış öznitelikleri saklar. Şifreli girdiler listelenebilir; açma hatası girdi açma aşamasına ertelenir. Hatalı fixture manifesti beklenen `ErrorKind` ve aşamayı tanımlar; Rust testleri indeksleme/açma aşamalarını eşler ve daha sonraki okuma/finish aşamalarının dizin açılışında hata vermediğini denetler. `serde_json` yalnız dev bağımlılığı olarak manifest okumada kullanılır. Başlangıç koruma sınırları merkez dizin için 100.000 girdi ve 256 MiB'dır; bunlar korpus verisiyle tekrar değerlendirilecek. Üretim bağımlılığı yok; `unsafe` yasak. Üretim kitaplığı Rust 1.56.0 ile scratch kopyada derlendi. `cargo fmt --all` ve `cargo test --workspace` geçti; elle çalıştırılan `python3 tools/compare_corpus.py` ile 831 dosyada Python `zipfile` sonucu ve ad sırası eşleşti. GTFS kökü/sarmal klasör keşfi 5. aşamaya taşındı. **2. aşama kapatıldı.**

### 3. DEFLATE çözücüsünü temelden yaz

- Çağıranın girdi ve çıktı dilimlerini verdiği `process(input, output, input_is_final)` durum makinesini uygula. Sonuç, bu çağrıda kabul edilen girdi baytını, üretilen çıktı baytını ve `NeedInput`, `NeedOutput`, blok sınırı, `Done` veya hata durumunu bildirir. Boş fakat henüz son olmayan girdi `NeedInput` demektir; `input_is_final=true` iken ihtiyaç duyulan bitler gelmediyse `UnexpectedEof` hatasıdır.
- Akışın son bit konumunu, çağıranın verdiği tampondan kabul edilmiş baytlardan ayrı izlenebilir tut. `Done` durumunda çözülen DEFLATE verisinin bit sonu ile ZIP merkez dizinindeki sıkıştırılmış bayt uzunluğu karşılaştırılabilsin; son bayttaki padding bitleri ile artakalan tam baytları ayırt et. Girdi kabulü, akışta tüketim ve artakalan veri aynı sayaç gibi kullanılmamalı.
- Çıktı tamponu dolduğunda literal veya eşleşme kopyasının ortasında durulabilsin; sonraki çağrıda kaldığı yerden sürsün. Her çağrıda kabul edilen ve üretilen miktarı açıkça ver.
- Kodlama sırasıyla ilerle: bit okuyucu ve EOF; Stored blok ve blok geçişi; sabit Huffman tabloları; dinamik ağaçların kanonik tablo kurucusu; kod uzunluğu tekrarları; literal/uzunluk/mesafe çözümü; sınırlandırılmış pencere kopyaları. Önceki bloğun 32 KiB geçmişi sonraki bloğun eşleşmelerinde kalır.
- Eksik Huffman ağacını otomatik olarak reddetme: tek kodlu, uzunluğu 1 olan mesafe ağacını kabul et; mesafe kodlarının tümü sıfırsa yalnız blokta uzunluk/mesafe eşleşmesi kullanılmadığında kabul et. Diğer eksik ve tüm aşırı dolu ağaçları reddet; EOB (256) sembolü bulunmayan literal/uzunluk ağacını reddet.
- Kod uzunluğu tekrar sembollerinin önceki kod uzunluğu gereksinimini ve `HLIT+HDIST` sınırını doğrula; ilk semboldeki 16 ile tablo sınırını aşan 16/17/18 tekrarlarını reddet.
- Tüm girdi için ara tampon oluşturmadan, çağıranın verdiği hedefe akış olarak yazma.
- Ayrılmış sembolleri, geçersiz ağaçları, imkânsız mesafeleri, kesilmiş blokları ve çıktı sınırı aşımını reddetme.
- Her geçerli ham DEFLATE fixture'ını ayrıca tek baytlık girdi parçalarıyla besle; blok başlığı, stored LEN/NLEN, Huffman tablosu ve sembol kodları parçalar arasında bölünebilir. Akış ortasında EOF'u başarı olarak değil hata olarak bildir.
- Geçerli akışlarda çıktı tamponunu da küçük boyutlarda ver; `NeedOutput` geçişini ve 258 baytlık eşleşmenin birkaç çağrı boyunca doğru sürmesini doğrula. Her fixture için tek seferdeki girdi ve bir baytlık girdi koşularının çıktısı aynı olmalı.
- Çıktı sınırı için `stream_boundary_distance_100` fixture'ı, önceki çağrının geçmişiyle o çağrıda üretilen öneki birleştiren eşleşmeyi ve 60 baytlık çıktı tamponunu sınar.
- Önce en basit doğru çözücüyü kur. Hız optimizasyonuna, tüm geçerli/hatalı fixture'lar tam girdi, 1 baytlık parçalar ve küçük çıktı tamponlarıyla beklenen sonucu verene kadar başlama. Fixture kümesi yeşil olduktan sonra tablo tabanlı Huffman çözümü, geniş bit tamponu ve pencere kopyası hızlı yollarını ölç; özellikle `distance == 1` ve kısa mesafeli örtüşen kopyalarda doldurma/blok kopyalamayı kıyasla. Hız kazanımı varsayma; kabul eşiği tutmazsa entegrasyonu durdurup optimize et.
- Hız ölçümünü doğruluk testlerinden ayır. Kalıcı ölçüm aracı `tools/deflate-bench/` altında bulunur ve aynı ham sıkıştırılmış aralıkları mevcut `flate2 1.1.11` (`rust_backend`, `miniz_oxide 0.9.1`) ile yeni çözücüye verir; açılmış çıktıyı `io::sink()`'e yazar, CSV ayrıştırması ve doğrulama çalıştırmaz. 3. aşamada yalnız açma süresi ölçülür; BODS ve orta boy iş yüklerinde yeni çözücünün açma verimi miniz_oxide'ın en az %80'i olmalıdır. Küçük beslemede girdi başına süre mikrosaniye olarak raporlanır ve sabit maliyet miniz_oxide referansının iki katını aşmamalıdır. Küçük besleme 1 MB'tan az açılmış veri ve 10'dan fazla girdi içerir. Üç girdi kullanılır: BODS `stop_times.txt`, korpustan orta boy tipik bir `stop_times.txt` ve küçük beslemenin tamamı. Dosya sistemi önbelleği ısıtılır, tek iş parçacığı kullanılır, her girdi en az 5 kez ölçülür; ortanca ve dağılım, `/usr/bin/time -l` tepe RSS'i, makine ve CPU modeli kaydedilir. Çözücü belleği girdi boyutuyla büyümemeli; 32 KiB pencere ve Huffman tabloları dâhil sabit durum için <64 KiB hedefi `size_of` ve tahsis ölçümüyle doğrulanır.
- CRC süresini çözücü ölçümüne katma. Güvenli yazılım CRC'si 4. aşamada ayrıca ölçülür; `crc32fast` donanım yoluyla referans olarak kaydedilir. Uçtan uca süre ise 8. aşamada değerlendirilir.

**Referans ölçüm kaydı (2026-12-08, Apple M5):** `results/minizoxide-baseline.jsonl`. Kabul kıyasının esas run ID'leri: BODS (5 tekrar) `1796731646823484000-1485`, orta boy feed (5 tekrar) `1796731762146988000-1575`, küçük feed (30 tekrar) `1796731897741830000-1713`. `miniz_oxide` açma ortancaları: BODS 6,694 s; orta boy feed 393,8 ms; küçük feed 204,6 µs (25 girdi, 256.593 açılmış bayt; 8,19 µs/girdi). BODS ve orta boy girdilerde donanım CRC ek maliyeti sırasıyla 97 ms ve 7,9 ms; güvenli slicing-by-8 CRC ek maliyeti 2,455 s ve 225 ms. Küçük beslemede slicing-by-8 toplamı 12,10 µs/girdi, `crc32fast` toplamı 8,32 µs/girdi. Süre ve SHA-256 kayıtlarının tamamı sonuç dosyasındadır. Referans ve benchmark `Cargo.toml` dosyalarında `[profile.release]` ayarı bulunmaz; ikisi de varsayılan release profili (`opt-level=3`) ile derlenir. Yeni çözücü bu ölçüm aracıyla aynı makinede, aynı arşiv aralıklarında, aynı tamponlarla ve sıcak dosya önbelleğinde mevcut okuyucuyla dönüşümlü ölçülür; karşılaştırma oturumunun `run_id` değeri yeni kayda yazılır. Bu ölçümden sonra eşikler şu şekilde ayrıldı: 3. aşama yalnız çözücü verimi; 4. aşama güvenli CRC verimi; 8. aşama uçtan uca süre.

**İlk çözücü ölçümü (2026-12-08, Apple M5):** `results/deflate-decoder-comparison.jsonl`. İlk doğru sürümde miniz verimi orta boy feed'de %31,6, BODS'ta %31,1 civarındaydı. Hızlı döngü, 8 baytlık bit doldurma, blok kopyası, paketli uzunluk girdileri, çağrı başına çıktı sayacı, sıralamasız kanonik sembol yerleştirme ve decoder başına sabit ağaç önbelleği eklendikten sonraki son eşleştirilmiş koşular: orta boy feed %70,0 (`run_id` `1796735719828754000-8062`; 561,95 ms / 393,10 ms), BODS %70,7 (`run_id` `1796735737672251000-8188`; 9,714 s / 6,819 s), küçük besleme %79,4 (`run_id` `1796735921554063000-8390`; eşleştirilmiş ortancalar 337,56 µs / 261,13 µs). Küçük feed'in referans kaydına göre girdi başına maliyeti yaklaşık 1,65 kattır ve 2 kat sınırını karşılar. İki seviyeli Huffman alt tablosu ile iki literal'i bir kerede çözme adayları orta boy iş yükünde daha yavaş çıktığı için kaldırıldı. Ölçüm kaydı her denemeyi ayrı satır ve `run_id` ile içerir.

İlk optimizasyon turundan sonra üç iş yükünün tamamı %80 verim eşiğinin altında kalmıştı; profil örneklerinde baskın sıcak yol `copy_match` içindeki eşleşme kopyaları, ardından Huffman çözmeydi. `size_of` ve Huffman vektör kapasitelerini kullanan sınır testi, modellenmiş ağaç kurulumunu ve sabit durumu 64 KiB altında doğrular; allocator metadata'sı ve gerçek çalışma zamanı tahsis tepe değeri bu hesapta yoktur. Süreç RSS'i çözücü belleğinin kanıtı olarak kullanılmamıştır. Güncel performans ölçümleri aşağıda kayıtlıdır.

**Tampon boyutu teşhisi ve eşleşme kopyası optimizasyonu (2026-12-08, Apple M5):** `tools/deflate-bench` artık 64 KiB giriş tamponunu sabit tutup `--write-buffer-size` ile çıkış tamponunu seçebilir; iki çözücü aynı tamponu kullanır ve JSONL kaydı boyutu içerir. Kod değişmeden alınan 5'er eşleştirilmiş koşuda 64 KiB → 256 KiB → 1 MiB çıkış tamponları BODS'ta sırasıyla %70,18 / %72,14 / %72,74, orta boy girdide %72,20 / %73,07 / %72,63 verim verdi. Daha büyük çağıran tamponu tek başına ana darboğazı çözmedi; 1 MiB tampon orta boy iş yükünü iyileştirmedi. Kayıt: `results/gtfszip-output-buffer-diagnostic.jsonl`.

Sonraki denemede hızlı çözücü yoluna taşmalı sabit adımlı eşleşme kopyası eklendi. Hızlı yola giriş, 258 baytlık azami eşleşmenin ardından en fazla 7 baytlık taşmayı güvenle tutacak 16 baytlık ek boşluğu da şart koşar; çağıranın mantıksal çıktı konumu yalnız gerçek eşleşme uzunluğu kadar ilerler. Mesafe 1 `fill` ile, mesafe 2–7 başlangıç örüntüsünü ikiye katlayan küçük kopyalarla, mesafe ≥8 sabit 8 baytlık `copy_within` adımlarıyla ele alınır. Önceki çağrının geçmiş penceresinden veri gerektiren eşleşmeler mevcut kesin kopya yoluna döner. Mesafe 1–16 ve uzunluk 3–258 kombinasyonlarını, mantıksal çıktı uzunluğunun korunmasını doğrulayan birim testi eklendi; bu test ilk taslaktaki kısa örtüşme hatasını yakaladı.

Taşmalı kopyadan sonraki 5'er eşleştirilmiş koşular (`results/gtfszip-fastcopy-diagnostic.jsonl`): 64 KiB tamponla BODS %82,36 (`run_id` `1796738301436090000-10207`; 8,241 s / 6,787 s), orta boy %87,95 (`1796738378935255000-10329`; 458,98 ms / 402,66 ms). 256 KiB'de BODS %87,74, orta boy %90,45; 1 MiB'de BODS %88,07, orta boy %87,93. 30 tekrarlı küçük beslemede 64 KiB koşusu (`1796742971016076000-10876`) eşleştirilmiş verimde %78,76 gösterdi; küçük beslemenin miniz referans kaydına göre girdi başı maliyeti 11,69 µs / 8,19 µs = 1,43 kattır ve 2 kat sınırını karşılar. Bu nedenle 64 KiB varsayılan tamponla iki büyük iş yükü %80 eşiğini, küçük iş yükü sabit maliyet eşiğini karşılıyor. Süreç tepe RSS'i tampon boyutları arasında yaklaşık 41,5 MiB düzeyinde kaldı. Bitişik dahili çalışma tamponu bu sonuçlarla gerekli görünmüyor. Bu ölçümler performans kapısını karşıladı; korpus eşitliği aşağıda doğrulanmıştır.

**Kabul ölçümü (2026-12-08, AC gücü, 10 eşleştirilmiş tekrar, 256 KiB çıkış tamponu):** BODS ortanca verimi %86,86 (`run_id` `1796745302978219000-11770`, miniz 6,713 s; gtfszip 7,725 s); eşleştirilmiş oran aralığı %83,59–%87,69. Orta boy girdi ortanca verimi %89,13 (`run_id` `1796745449812442000-11847`, miniz 396,83 ms; gtfszip 445,33 ms); oran aralığı %88,77–%89,32. Bu koşudaki miniz BODS örnekleri 6,683–6,752 s aralığında kaldı; önceki 1 MiB ölçümündeki geniş dağılım kabul koşusunda tekrarlanmadı. 10 tekrar kayıtları `results/gtfszip-acceptance-diagnostic.jsonl` içindedir.

**Küçük besleme kabul kuralı:** %80 verim koşulu BODS ve orta boy büyük girdiler için geçerlidir. Küçük beslemede yalnız girdi başı maliyetin miniz referansının en fazla 2 katı olması aranır; %78,76 eşleştirilmiş verim bu ayrı koşulu değiştirmez. Bu karar, 30 tekrarlı ölçümde 11,69 µs/girdi aday süresi ile 8,19 µs/girdi sabit referansa göre 1,43 kat maliyete dayanır.

**Korpus eşitliği (2026-12-08):** `tools/deflate-bench/src/bin/verify_corpus.rs`, korpustaki 829 geçerli ZIP arşivinin 10.193 Deflate girdisini miniz ve gtfszip ile açtı. Her iki çözücüye aynı, girdi başına belirlenmiş 1–8.192 baytlık değişken çıktı parçaları verildi; her girdide açılmış bayt sayısı, CRC32 ve SHA-256 karşılaştırıldı. Çözücü özeti farkı 0, merkez dizini CRC'siyle fark 0. `mdb-1057.zip` ve `mdb-874.zip` EOCD içermeyen ZIP olmayan adaylar oldukları için atlandı. Tam kayıt `results/deflate-corpus-verification.jsonl` içindedir.

Bu kanıtlarla 3. aşama kapatıldı: büyük iş yükleri %80 verim eşiğini geçti, küçük besleme kendi girdi başı maliyet eşiğini geçti, tüm geçerli korpus Deflate girdilerinde 10.193/10.193 çıktı özeti eşleşti.

**Çıktı:** referans korpusuyla bayt bayt eşleşen akış çözücü.

### 4. ZIP girdisi akışını ve bütünlük denetimlerini ekle

- Yerel başlığı ayrıştır ve merkez dizini metadata'sıyla tutarlılığını denetle.
- Stored veya Deflate verisini sınırlandırılmış okuyucuya akıt.
- Sıkıştırılmış baytları, açılmış baytları ve CRC32'yi okuma sırasında hesapla.
- CRC32 tüm girdilerde zorunlu ve `unsafe` kullanmayan yazılım uygulamasıyla hesaplanır; CRC doğrulamasını kapatma veya isteğe bağlı yapma yoktur. Güvenli slicing-by-16 uygulaması seçildi; Apple M5'te BODS `stop_times.txt` için yaklaşık 4,25 GB/s, orta boy girdi için 4,28 GB/s ölçüldü. Ölçüm kaydı `results/phase4-crc-slice16.jsonl` içindedir. Bu sonuç güvenli slicing-by-8 taban ölçümündeki yaklaşık 2,6 GB/s'nin üzerindedir. Üretim bağımlılığı ve `unsafe` yasağı değişmez.
- ZIP64 boyutları ve veri tanımlayıcısı kullanan girdiler dâhil son boyutu ve CRC'yi doğrula.
- `finish()` ile kalan girdiyi tüketip son boyut/CRC doğrulaması yap; okuyucu yarıda bırakılmışsa sonuç açıkça `Unverified` olsun.
- `Drop` sırasında otomatik tüketim veya CRC iddiası olmasın.

**Çıktı:** ayrı fatal hata ve devam edilebilir teşhis kanalları ile açık kaynak sınırları olan `open_entry` okuyucu API'si.

**Aşama kapanışı:** tüm fixture'lar manifestteki beklenen aşama ve `ErrorKind` sonucunu doğrular. Okuma veya `finish()` aşamasında doğrulanması gereken fixture'ların bekleme listesi boş olmalıdır; özellikle `crc_mismatch` `finish()` aşamasında, `broken_deflate` ise manifestte yazan okuma/`finish()` aşamasında doğru hatayla sonuçlanmalı, daha önceki aşamada ilgisiz bir hatayla geçmemelidir.

**Aşama 4 sonucu (2026-12-08):** `open_entry` Stored ve Deflate girdilerini akış olarak sunuyor; `finish()` kalan baytları tüketip boyut, CRC ve veri tanımlayıcısını doğruluyor. Yarım bırakılan okuyucular `Unverified` kalıyor ve `Drop` sırasında okuma yapılmıyor. Yerel/merkez metadata uyuşmazlığı ile tanımlayıcı genişliği uyuşmazlığı ham teşhis olarak tutuluyor; genişlik teşhisi ilk sürümde ARC'ye bağlanmıyor. Klasik/ZIP64 ve imzalı/imzasız tanımlayıcılar merkez dizini değerleriyle eşleştirilerek seçiliyor. Fixture manifesti hata türü ve aşamasını denetliyor: `crc_mismatch` `finish`/`InvalidEntry`, `broken_deflate` `read`/`InvalidEntry`; `duplicate_broken_copy` içindeki bozuk kopya da `finish`/`InvalidEntry` veriyor. Fixture testlerinde bekleyen okuma/`finish()` durumu kalmadı. `cargo test --workspace`, `cargo clippy --workspace -- -D warnings` ve benchmark aracı için `cargo clippy --manifest-path tools/deflate-bench/Cargo.toml --all-targets -- -D warnings` geçti.

**İlk korpus doğrulaması (2026-12-08):** üretim `open_entry` okuyucusu 829 geçerli arşivdeki 10.193 Deflate girdisini miniz referansıyla karşılaştırdı. Kaynak aralıkları da çıktı parçaları da deterministik 1–8.192 baytlık parçalarla verildi; her girdide açılmış uzunluk, CRC32 ve SHA-256 eşleşti. Sonraki Stored doğrulama bu koşunun kapsamını tamamladı.

**Tam korpus doğrulaması (2026-12-08):** `tools/deflate-bench/src/bin/verify_corpus.rs` Stored ve Deflate girdilerini, ZIP dizin girdileri dâhil, `open_entry` → parçalı `read_chunk` → `finish()` yolundan geçirdi. 829 geçerli arşivde 10.193 Deflate ve 127 Stored girdi (116 dosya ve 11 dizin), toplam 10.320 girdi doğrulandı; iki ZIP olmayan aday atlandı. Kaynak ve çıktı parçaları deterministik 1–8.192 bayt aralığındaydı. Miniz/ham Stored referansına karşı uzunluk, CRC32 ve SHA-256 uyuşmazlığı sıfır; merkez dizini CRC uyuşmazlığı sıfırdır. Kayıt `results/phase4-all-method-corpus-verification-final.jsonl` içindedir.

**BODS ZIP64 tanımlayıcı doğrulaması (2026-12-08):** BODS `latest.zip` (2.155.595.192 bayt) gerçek arşivi `open_entry` ve `finish()` ile tamamen okundu. `shapes.txt` için 6.438.256.692, `stop_times.txt` için 6.438.256.721 bayt açıldı; iki girdide de hesaplanan CRC32 merkez diziniyle eşleşti ve SHA-256 referans çıktısıyla aynı. İkisinde de 24 baytlık imzalı ZIP64 tanımlayıcısı başarıyla doğrulandı ve yerel başlıkta ZIP64 ipucu bulunmadığı için `DataDescriptorWidthMismatch` ham teşhisi kaydedildi; okuma hatasız tamamlandı. Aynı arşivdeki diğer desteklenen girdiler de tarandı; genel fark sayısı sıfır. Kayıt `results/phase4-bods-zip64-entry-verification.jsonl` içindedir.

Bu ek kanıtlarla 4. aşama kapatıldı: fixture hata türü/aşaması kontrolleri ve bekleme listesi koşulu sağlandı; slicing-by-16 CRC taban hızını geçti; 10.320 korpus girdisinde ve gerçek BODS ZIP64 tanımlayıcı örneklerinde fark görülmedi.

### 5. GTFS'ye özel girdi politikasını ekle

- Güvenli arşiv yollarını normalleştir; kararlaştırılan kurala göre ilgisiz girdileri atla.
- GTFS kökünü veya desteklenen sarmal klasörü, dosyaları çıkarmadan belirle.
- Besleme kökünü ve desteklenen sarmal klasörü bul.
- Gerekli/isteğe bağlı tablolar ve desteklenen GeoJSON girdileri için kararlı arama sun.
- Aynı adlı girdi gruplarını merkez dizini sırasıyla sun.
- Önce boyut ve CRC ile, eşleşirse bayt bayt karşılaştır; doğrulama için ilk kopyayı oku. Karşılaştırma sonucu `Identical`, `Different` veya `Incomplete { reason }` olur. Arşiv oluşturma, girdi açma, okuma/CRC ya da karşılaştırmaya özel limit hataları `Incomplete` sonucunda ayrı nedenlerle korunur. `Incomplete` olduğunda ilk kopyanın normal doğrulaması sürer; karşılaştırma tamamlanmadı diye doğrulama durdurulmaz.
- Bu sürümde `Incomplete` sonuçları dış raporda mevcut davranışı korumak için `Different`/ARC_038 olarak eşlenir; yeni bildirim veya ARC_038/ARC_039 sözleşme değişikliği yapılmaz. Daha sonra bu ham nedenlere göre raporlama kararı ayrıca alınır.

**Çıktı:** doğrulama pipeline'ından bağımsız `GtfsArchive` API'si.

**Aşama 5 sonucu (2026-12-08):** `GtfsArchive` politikası ham ZIP okuyucusunun üzerine eklendi: gerçek ve mantıksal adlar, ayraç normalleştirmesi, yalnız tek desteklenen sarmal klasörün seçimi, zorunlu tablo listesi, ilk merkez-dizin kopyasıyla tam ad eşleşmesi, küçük harfli `.zip` için case-sensitive atlama, alt klasörde `.txt` işareti ve çıkarma yapmadan güvensiz yol sınıflaması. Aynı ham ad baytlarına sahip kopyalar merkez-dizin sırasıyla gruplanıyor. Boyut/CRC ön kontrolünden sonra bayt bayt karşılaştırılıyor; hata ve limit sonuçları ham `Incomplete { reason }` olarak kalıyor. Bu API ARC kodu veya severity bilmiyor. Özellikle `DataDescriptorWidthMismatch` teşhisi politika katmanında hiçbir ARC'ye eşlenmiyor.

`tests/gtfs_policy.rs` beş politika testi içeriyor; sarmal kök, lower-case `.zip` / upper-case `.ZIP`, ARC_024 adayı, kopya merkez sırası, aynı içerik, CRC çakışması ve bozuk akışta `Incomplete` durumlarını kapsıyor. Sarmal klasördeki `.txt` girdilerinin ARC_024 adayı sayılması da mevcut analyzer davranışıyla aynı tutuldu. Yeni `wrapped_feed.zip`, `unsafe_path.zip` ve `duplicate_broken_stream.zip` örnekleri fixture üreticisine eklendi; manifest hata aşamalarını da yeniden üretilebilir biçimde kaydediyor.

**Analyzer seçim eşitliği (2026-12-08):** `tools/deflate-bench/src/bin/compare_gtfs_policy.rs`, analyzer'ın `main` @ `7e9088e98` kaynağındaki mevcut ad/kök/tablo/kopya politikasıyla yeni API'yi korpusta karşılaştırdı. 829 arşiv kontrol edildi, iki ZIP olmayan aday atlandı; kök seçimi, 36 bilinen tablo ve `locations.geojson` seçimi, ARC_024 dosya işaretleri, nested `.zip` ve duplicate gruplarında fark sıfır. JSONL kaydı `results/phase5-policy-corpus-comparison-verified.jsonl` içindedir. Bu karşılaştırma yalnız girdi seçimi/politika eşitliğidir; analyzer notice/CLI uçtan uca entegrasyonu 7–8. aşamalarda ölçülecek.

Bu kanıtlarla 5. aşama kapatıldı. `cargo test --workspace`, `cargo clippy --workspace -- -D warnings` ve benchmark yardımcılarının `cargo clippy --manifest-path tools/deflate-bench/Cargo.toml --all-targets -- -D warnings` kontrolleri geçti.

### 6. Sınırlandırılmış davranışı ve sağlamlığı kanıtla

- Bit ayrıştırma, Huffman ağacı kurma, ZIP metadata'sı ve girdi akışları için özellik tabanlı test veya fuzz hedefleri ekle.
- Ham DEFLATE referans akışlarında çıktı baytlarını ve hatalı akış reddini doğrula; ZIP çözücüsünden bağımsız çalıştır.
- Üretim bağımlılığı sıfır kalırken testte bağımsız çözücüyle karşılaştırma yapılıp yapılamayacağını 0. aşamadaki karara göre uygula.
- Kötü niyetli girdileri yalnızca küçük örnekler ve açık bellek sınırı altında çalıştır.
- Hatalı boyut/ofset/oran girdilerinin sınırsız tahsis veya çıktıdan önce reddedildiğini doğrula.
- Profil çıkarma için açma sayaçlarını gözlemlenebilir tut.

**Çıktı:** güvenlik kanıtı ve belgelenmiş destek sınırı.

**Fuzz koşusu (2026-12-08):** `cargo-fuzz` 0.13.2 ve nightly ile dört hedef derlendi ve her biri seed fixture'larıyla 60 saniye çalıştırıldı. Komut bayrakları `-rss_limit_mb=512 -malloc_limit_mb=256 -max_len=65536 -timeout=10 -max_total_time=60`; macOS AddressSanitizer karantinası `ASAN_OPTIONS=quarantine_size_mb=64:thread_local_quarantine_size_kb=256` ile sınırlandı. `central_directory`, `raw_deflate`, `open_entry_finish` ve `gtfs_archive` hedeflerinin hiçbiri çökmedi veya zaman aşımına uğramadı; son iki hedef yalnızca açılmış boyutu 256 KiB'a kadar olan girdileri tüketti. Herhangi bir fuzz hatası/artifact'ı oluşmadı. Seed corpus'ları `fuzz/corpus/<target>/` altında; fuzz `target/` ve artifact klasörleri `.gitignore` kapsamındadır. Korpuslar dışarı verilmiş bağımsız mutasyon sonuçları değil, yalnız depodaki seed fixture'lardır.

**Okuyucu bellek ön ölçümü (2026-12-08):** `examples/bods_stream.rs` `FileSource`/`ZipArchive` ile BODS `shapes.txt` ve `stop_times.txt` girdilerini 64 KiB çıkış tamponuyla akış olarak okur; satır ve bayt sayar, ardından `finish()` ile CRC/boyut doğrular. `/usr/bin/time -l` ile tek koşu 20,39 sn sürdü; toplam 12.876.513.413 açılmış baytın CRC ve satır sayımı doğrulandı. macOS `time -l` tepe RSS değeri 2.342.912 bayt (2,23 MiB), peak memory footprint 1.687.960 bayt olarak kaydedildi. Koşu Apple M5 ve rustc 1.98.1 üzerinde yapıldı; kayıt `results/phase6-bods-reader-memory.json` dosyasındadır. Bu ölçüm yalnız okuyucunun kendi bellek tabanını gösterir; analyzer karşılaştırması veya entegrasyon kazancı değildir.

**6. aşama sonucu (2026-12-08):** Dört libFuzzer hedefi 60'ar saniye, `-rss_limit_mb=512 -malloc_limit_mb=256 -max_len=65536 -timeout=10` ile çalıştırıldı; her hedefte çökme ve timeout sayısı sıfır. macOS ASAN karantinası `quarantine_size_mb=64:thread_local_quarantine_size_kb=256` ile ayarlandı. Seed corpus'ları `fuzz/corpus/` altındadır; her iki ZIP tüketim hedefi 256 KiB'tan büyük açılmış girdileri atlar. Fuzz özeti `results/phase6-fuzz-summary.json` dosyasındadır. Hatalı girdi veya kalıcılaştırılacak crash fixture'ı bulunmadı.

### 7. Tüm proje giriş yollarına aşamalı bağla

- Bağımsız crate'in paket adı `gtfszip` olarak kalır. Cargo bağımlılık anahtarı `gtfszip_core` (veya eşdeğer, açık bir alias) olur.
- Analyzer içindeki `crates/pipeline/src/gtfszip/` modülü, yeni crate'in ZIP çekirdeğini analyzer'ın pipeline/notice türlerine bağlayan ince adaptöre dönüşür; eski `zip` crate tabanlı okuyucu uygulaması geçiş tamamlanınca kaldırılır. Tek bir etkin ZIP okuyucu kaynağı kalır.

1. Küçük dosya ve bellek içi API davranış eşitliği.
2. Seek edilebilir dosya kaynağı kullanan CLI yolu.
3. Arşiv çıkarmadan K1/K2 girdi akışı.
4. SDK ve WASM bayt kaynağı uyarlayıcısı.
5. Tarayıcı `File`/`Blob` ve URL kaynakları; asenkron erişim ile okuyucu arayüzü arasındaki sınır dâhil.

Tarayıcı/SDK adımına geçmeden önce CLI dosya kaynağı ve K1/K2 akışı bağlanır; BODS üzerinde önce/sonra süreç RSS ve süre ölçümü alınır. Bu CLI geçidinin sonucu, sonraki WASM işine geçmeden incelenir.

Her aşamada, ilgili giriş yolunu değiştirmeden önce proje korpusundaki doğrulama çıktısını mevcut uygulamayla karşılaştır.

**Çıktı:** her proje giriş yolunun kullandığı tek GTFS okuyucu API'si; rapor ve CLI sözleşmelerinde değişiklik yok.

### 8. Ölçüm ve kabul

- 829 geçerli arşiv, iki ZIP olmayan arşiv, sentetik fixture'lar ve BODS stres girdisini çalıştır; analyzer entegrasyonunda notice çıktısı ve CLI sonucu mevcut sürümle eşleşsin.
- Raporların ve aynı adlı dosyalardaki seçme politikasının eşleşmesini şart koş.
- Duvar saati süresini, süreç RSS/footprint'ini, WASM kapasitesini, JS tamponlarını ve takası ayrı ayrı ölç.
- BODS'u tek kabul beslemesi değil, büyük girdi stres senaryosu olarak kullan.
- Kontrollü makine durumunda tekrarlı koşular yap; ortanca ve dağılımı kaydet.
- Yalnız WASM kapasitesinden hareketle bellek kazancı iddia etme.
- Peak RSS/bellek kazancı okuyucu çözücüsüne değil, 7. aşamadaki akış entegrasyonuna ve bu aşamadaki uçtan uca ölçüme bağlanır. %50 daha düşük RSS yalnızca ölçüm sonrası değerlendirilecek adaydır; 3. aşamanın çözücü performans eşiği değildir.
- Tam GTFS doğrulamasının toplam süre artışı için hedef %5, üst sınır en çok %10'dur; kesin kabul eşiğini kontrollü önce/sonra ölçümleriyle 8. aşamada netleştir. Süre karşılaştırması CSV ayrıştırması ve kurallar dâhil kullanıcıya görünen uçtan uca işi kapsar.

**Çıktı:** küçük, tipik ve büyük beslemeler ile tüm giriş yolları için önce/sonra raporu.

## Açık karar

- 8. aşamada tam GTFS doğrulaması için %5 hedef / %10 üst sınır aralığından kesin kabul değerini seç.
- Çözücü başına <64 KiB sabit durum hedefini `size_of` ve tahsis sayacıyla doğrula; ölçüm bu sınırı tutturmazsa tablo/pencere temsili üzerinden yeniden değerlendir.
- 7–8. aşamalarda bütün uygulama yolunda hedeflenecek RSS kazancı. %50 azalma yalnız adaydır; bu oran açma mikro ölçümünden değil, akış entegrasyonu ve uçtan uca ölçümlerden sonra kararlaştırılır.
- Donanım CRC'si (ve `unsafe` istisnası) yalnız 8. aşamanın uçtan uca üst sınırı aşıldığında yeniden değerlendirilir. CRC'nin kapatılması/isteğe bağlı yapılması kapsam dışıdır.

## İlk kapsam dışında

- ZIP oluşturma, arşiv değiştirme, dosya sistemine çıkarma, şifreleme ve çok diskli ZIP.
- GTFS için anlamlılığı olmayan her ZIP uzantısını desteklemek.
- Doğrulama kurallarını, rapor biçimlerini, CLI bayraklarını veya kullanıcı sözleşmelerini değiştirmek.

## 7W. Tarayıcı (WASM) Blob okuma ölçümü (2026-12-09)

Ayrıntı: `results/wasm-gece-raporu.md`. Analyzer dalı `gtfszip-wasm-measurement` (yerel). CLI 831 arşiv
JSON+exit 0 fark; BODS tarayıcı JSON bayt bayt aynı; K2 sonu WASM belleği −2,16 GB ama tepe K7'de
oluştuğu için tepe düşmedi; orta feed +%3 süre. Fuzz 4×30 dk temiz. Sıradaki hedef K7/sonuç belleği.
