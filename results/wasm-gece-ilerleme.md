# WASM gece işi — ilerleme dosyası

Kullanıcı yetkisi (2026-12-09 00:43): gtfszip ve gtfs-analyzer'da YEREL çalışma serbest;
push/merge/yayın YOK. Commit İngilizce, Co-Authored-By satırı YOK. Analyzer ana ağaç,
dal `gtfszip-wasm-measurement` (main'e commit yok; sabah ağaç main'e geri alınır).
gtfszip dalı `wasm-browser`. `benchmark/version_regression/` ve .codex worktree'lerine dokunma.
BODS tarayıcıda en fazla 3 koşu; takas >15 GB ise kes. Takılınca not et, sonraki adıma geç.

## Adımlar
1. [ ] Baseline: analyzer worker yapısı + main BODS tarayıcı ölçümü (tepe wasm bellek, süre)
2. [ ] gtfszip WASM hedefi + Blob (FileReaderSync) kaynağı + bağımsız tarayıcı deneyi
3. [ ] Analyzer entegrasyonu: validate_blob giriş noktası, validate(Vec<u8>) aynen kalır
4. [ ] Doğrulama: gtfszip tam tur (test, clippy, korpus 829, wasm testleri, fuzz 30 dk/hedef), analyzer test+clippy+CLI korpus parite
5. [ ] Ölçümler (BODS yeni yol 1 kez; orta feed ABAB 3'er) + results/wasm-gece-raporu.md + PLAN.md 7W

## Günlük
- 00:43 başladı; gtfszip `wasm-browser` dalı açıldı.
