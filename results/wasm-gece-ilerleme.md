# WASM gece işi — ilerleme dosyası

Kullanıcı yetkisi (2026-12-09 00:43): gtfszip ve gtfs-analyzer'da YEREL çalışma serbest;
push/merge/yayın YOK. Commit İngilizce, Co-Authored-By satırı YOK. Analyzer ana ağaç,
dal `gtfszip-wasm-measurement` (main'e commit yok; sabah ağaç main'e geri alınır).
gtfszip dalı `wasm-browser`. `benchmark/version_regression/` ve .codex worktree'lerine dokunma.
BODS tarayıcıda en fazla 3 koşu; takas >15 GB ise kes. Takılınca not et, sonraki adıma geç.

## Adımlar
1. [ ] Baseline: analyzer worker yapısı + main BODS tarayıcı ölçümü (tepe wasm bellek, süre)
2. [x] gtfszip WASM hedefi + Blob (FileReaderSync) kaynağı + bağımsız tarayıcı deneyi
3. [ ] Analyzer entegrasyonu: validate_blob giriş noktası, validate(Vec<u8>) aynen kalır
4. [ ] Doğrulama: gtfszip tam tur (test, clippy, korpus 829, wasm testleri, fuzz 30 dk/hedef), analyzer test+clippy+CLI korpus parite
5. [ ] Ölçümler (BODS yeni yol 1 kez; orta feed ABAB 3'er) + results/wasm-gece-raporu.md + PLAN.md 7W

## Günlük
- 00:43 başladı; gtfszip `wasm-browser` dalı açıldı.
- 01:00 analyzer dalı `gtfszip-wasm-measurement` (CLI dalı tabanlı) açıldı; Cargo.toml yolu ../gtfszip. Baseline dist (main 7e9088e98): ~/GTFS/gtfszip-wasm-bench/baseline/dist.
- 01:25 gtfszip wasm probe (tools/wasm-probe) BODS: blob modu wasm bellek 2,75 MiB, 26,4 sn, 10 girdi CRC doğru; bytes modu wasm 4,31 GB (Vec→Arc ikinci kopya probe artefaktı), takas +6 GB. Loglar results/wasm-probe-bods-*.log.
- 01:30 analyzer pipeline: ZipInput (Bytes|Source) gtfszip/mod.rs + k1_parse.rs yapıldı; SIRADA k2 imzaları + wasm validate_blob.
- 01:55 analyzer `297570749`: ZipInput tüm K1/K2'ye yayıldı; wasm `list_zip_files_blob` + `prepare_blob_with_today` (FileReaderSync Blob kaynağı); UI `?gtfszip-blob=1` bayrağı (yalnız wasm64-serial). Küçük feed'de main / blob / dal-bytes JSON BİREBİR aynı.
- 01:58 BODS tarayıcı koşuları başladı: ~/GTFS/gtfszip-wasm-bench/bods-{base,blob}.log (olcum2.mjs). Sıradaki: analyzer test+clippy, CLI korpus paritesi, gtfszip tam tur + fuzz.
