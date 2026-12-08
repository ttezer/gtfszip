# gtfszip → WASM gece raporu (2026-12-09)

Kapsam: gtfszip `wasm-browser` dalı ve analyzer `gtfszip-wasm-measurement` dalı (diğer AI'ın
`gtfszip-cli-measurement` dalı üstüne). Tümü yerel commit; **push, merge, yayın yok**.
Analyzer çalışma ağacı sabah `main`'e geri alındı.

## Özet

| Soru | Sonuç |
|---|---|
| Doğruluk (CLI) | 831 arşiv: JSON birebir aynı (`engine_commit` hariç), exit kodları aynı (829×1, 2×2). 0 fark. |
| Doğruluk (tarayıcı) | BODS 287 MB JSON bayt bayt aynı; orta feed 3/3 aynı; küçük feed aynı. |
| Testler | analyzer `cargo test --workspace` 1.529 geçti / 0 kaldı; clippy `-D warnings` native + wasm32 temiz. gtfszip test/clippy/wasm32/wasm64 temiz. |
| gtfszip korpus | compare_corpus 831 / 0 fark · verify_corpus 10.320 girdi / 0 fark · politika 829 / 0 fark. |
| Fuzz | 4 hedef × 30 dk paralel: ~379 milyon deneme, 0 çökme, 0 artifact. |
| BODS tepe WASM belleği | **düşmedi**: 12,99 GB (main) → 13,14 GB (blob). |
| BODS K2 sonu WASM belleği | **11,53 → 9,37 GB (−2,16 GB)**. |
| BODS JS tarafı | main'de worker'da 2,15 GB'lık ikinci kopya (`readBlob` Uint8Array) vardı; blob yolunda yok. |
| Süre | BODS 387,8 → 363,1 sn (tek koşu, gürültülü). Orta feed (mdb-3358, 120 MB) ABAB 3'er: 19,4 → 20,1 sn (**+%3, tutarlı**). |

## En önemli bulgu [Kesin, ölçüm]

ZIP'i WASM'a hiç kopyalamamak K1–K6 boyunca 2,16 GB kazandırıyor, ama BODS'un **tepe** belleği
K7/sonuç aşamasında oluşuyor (blob: K6 10,87 → K7 13,14 GB). Eski yolda ZIP'in boşalttığı 2,15 GB
WASM belleği o aşamada yeniden kullanılıyordu; WASM belleği küçülmediği için tepe aynı kaldı.
Yani **tarayıcıda tepe belleği düşürmek için bir sonraki hedef K7 + sonuç serileştirmesi**
(287 MB JSON ve `to_js`), okuyucu değil. Okuyucu tarafı artık tepeyi belirlemiyor.

Tarayıcı süreç RSS'i ve takas ölçümleri bu gece güvenilir değil: koşular arasında sistem takası
9,5 → 20 GB'a birikti (macOS geri vermiyor); RSS bu yüzden karşılaştırılamaz. Sağlam karşılaştırma
WASM doğrusal belleği üzerinden yapıldı.

## gtfszip bağımsız deney (tools/wasm-probe)

BODS'un 10 girdisi tarayıcıda açılıp CRC'si doğrulandı:
- Blob pull-modeli: WASM belleği **2,75 MiB**, 26,4 sn.
- Tümü-belleğe: WASM 4,31 GB (bunun yarısı probe'un `Vec→Arc` ikinci kopyası; analyzer'da yok), takas +6 GB, 28,6 sn.
Girdi bayt/CRC değerleri native ölçümle aynı (shapes 6.438.256.692 B `6af01e05`, stop_times 6.438.256.721 B `40a3bf10`).

## Analyzer değişikliği (dal `gtfszip-wasm-measurement`)

- `pipeline::gtfszip::ZipInput` = `Bytes(&[u8])` | `Source(&dyn RandomAccessSource)`; K1 ve K2'deki
  bütün `Option<&[u8]>` ZIP parametreleri buna geçti. Bayt yolunun davranışı değişmedi (CLI 831/0).
- Nadir yollar (açılamayan ZIP teşhisi, aynı adlı girdilerin yeniden yazımı) kaynak girdiyi bütünüyle
  okur; hata metni bayt yoluyla aynı kalsın diye `open` da bunu yapar (birim testiyle bulundu ve düzeltildi).
- WASM: `list_zip_files_blob`, `prepare_blob_with_today`; `FileReaderSync` + 1 MiB blok önbellekli
  Blob kaynağı. UI yalnız `?gtfszip-blob=1` ve `wasm64-serial` motorunda kullanır; varsayılan davranış
  değişmedi. SDK paketine dokunulmadı (UI motor sözleşmesine boş yer tutucu verilir).
- Testler: Source-vs-Bytes K1+K2 eşitliği (kısa okumalı kaynakla) ve açılamayan ZIP teşhis eşitliği.

## Açık riskler / yapılmayanlar

- Orta feed'de +%3 süre: `FileReaderSync` çağrı maliyeti [Olası]. Blok boyutu (1 MiB) büyütülerek denenebilir; ölçülmedi.
- BODS'ta tek koşu; süre farkı (−%6) gürültü içinde.
- Blob kaynağı threaded (wasm32-threaded) motorda kullanılamaz (rayon worker'larında global Blob yok); bilinçli olarak kapalı.
- `wasm-bindgen-test` ile gtfszip fixture'larının WASM içinde koşulması yapılmadı; yerine tarayıcı probe + analyzer tarayıcı eşitliği kullanıldı.
- Blob kaynağı için ayrı fuzz hedefi yazılmadı (JS'e bağlı); native Source yolu birim testle kapsandı.

## Sonraki adım önerisi

1. K7/sonuç serileştirmesinin tepe belleği (BODS'ta +2,27 GB) — tarayıcıda asıl tepe burada.
2. Blob yolunu varsayılan yapmadan önce: blok boyutu deneyi + birkaç büyük feed'de tekrar.

## Kayıtlar

- `~/GTFS/gtfszip-wasm-bench/`: `bods-{base,blob}.log`, `abab.log`, `cli-parity.jsonl`, `cli-exit.tsv`, `fuzz/*.log`, `olcum2.mjs`.
- gtfszip `results/wasm-probe-bods-*.log`, `results/w7-*.jsonl` (git dışı).
- Not: ilerleme dosyasındaki ilk saat damgaları tahminiydi; gerçek bitiş ~02:00.
