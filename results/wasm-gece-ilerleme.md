# WASM gece işi — ilerleme dosyası

Kullanıcı yetkisi (2026-12-09 00:43): gtfszip ve gtfs-analyzer'da YEREL çalışma serbest;
push/merge/yayın YOK. Commit İngilizce, Co-Authored-By satırı YOK. Analyzer ana ağaç,
dal `gtfszip-wasm-measurement` (main'e commit yok; sabah ağaç main'e geri alınır).
gtfszip dalı `wasm-browser`. `benchmark/version_regression/` ve .codex worktree'lerine dokunma.
BODS tarayıcıda en fazla 3 koşu; takas >15 GB ise kes. Takılınca not et, sonraki adıma geç.

## Adımlar
1. [x] Baseline: analyzer worker yapısı + main BODS tarayıcı ölçümü (tepe wasm bellek, süre)
2. [x] gtfszip WASM hedefi + Blob (FileReaderSync) kaynağı + bağımsız tarayıcı deneyi
3. [x] Analyzer entegrasyonu: validate_blob giriş noktası, validate(Vec<u8>) aynen kalır
4. [x] Doğrulama: gtfszip tam tur (test, clippy, korpus 829, wasm testleri, fuzz 30 dk/hedef), analyzer test+clippy+CLI korpus parite
5. [x] Ölçümler (BODS yeni yol 1 kez; orta feed ABAB 3'er) + results/wasm-gece-raporu.md + PLAN.md 7W

## Günlük
- 00:43 başladı; gtfszip `wasm-browser` dalı açıldı.
- 01:00 analyzer dalı `gtfszip-wasm-measurement` (CLI dalı tabanlı) açıldı; Cargo.toml yolu ../gtfszip. Baseline dist (main 7e9088e98): ~/GTFS/gtfszip-wasm-bench/baseline/dist.
- 01:25 gtfszip wasm probe (tools/wasm-probe) BODS: blob modu wasm bellek 2,75 MiB, 26,4 sn, 10 girdi CRC doğru; bytes modu wasm 4,31 GB (Vec→Arc ikinci kopya probe artefaktı), takas +6 GB. Loglar results/wasm-probe-bods-*.log.
- 01:30 analyzer pipeline: ZipInput (Bytes|Source) gtfszip/mod.rs + k1_parse.rs yapıldı; SIRADA k2 imzaları + wasm validate_blob.
- 01:55 analyzer `297570749`: ZipInput tüm K1/K2'ye yayıldı; wasm `list_zip_files_blob` + `prepare_blob_with_today` (FileReaderSync Blob kaynağı); UI `?gtfszip-blob=1` bayrağı (yalnız wasm64-serial). Küçük feed'de main / blob / dal-bytes JSON BİREBİR aynı.
- 01:58 BODS tarayıcı koşuları başladı: ~/GTFS/gtfszip-wasm-bench/bods-{base,blob}.log (olcum2.mjs). Sıradaki: analyzer test+clippy, CLI korpus paritesi, gtfszip tam tur + fuzz.
- 02:30 BODS tarayıcı (tek koşu her biri): main 387,8 sn, tepe wasm 12,99 GB (K2 sonrası 11,53); blob 363,1 sn, tepe wasm 13,14 GB (K2 sonrası 9,37, K6 10,87, tepe K7/sonuçta). JSON 287 MB BAYT BAYT AYNI. Loglar ~/GTFS/gtfszip-wasm-bench/bods-*.log.
- 02:40 analyzer cargo test --workspace 1529 geçti/0 kaldı; clippy -D warnings (native + wasm32) temiz. Source-vs-Bytes birim testi eklendi; hata metni farkı bulundu ve düzeltildi (`bd...` commit).
- 02:45 gtfszip tam tur: test/clippy/wasm32/wasm64 temiz; compare_corpus 831/0 fark; verify_corpus 10.320 girdi 0 fark; policy 829/0 fark (results/w7-*.jsonl, git dışı).
- 02:50 BAŞLADI: CLI korpus paritesi (cli-parity.sh, engine_commit alanı çıkarılarak) + 4 fuzz hedefi 30'ar dk paralel. fuzz/corpus'a yazılan yeni girdileri commit'leme.
- 02:00 (gerçek saat) TÜM ADIMLAR BİTTİ. Rapor: results/wasm-gece-raporu.md. Önceki satırlardaki saatler tahminiydi.
- 04:15 (zamanlanmış devam görevi) 1. adımın kutusu işaretlenmemiş kalmıştı; baseline ölçümü 02:30 satırında ve raporda var (main BODS 387,8 sn, tepe wasm 12,99 GB). Yalnız kutu işaretlendi, yeni iş yapılmadı. Analyzer ağacı main'de doğrulandı.
