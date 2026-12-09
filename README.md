# gtfszip

> **Archived (2026-12-09).** gtfszip now lives in the GTFS Analyzer workspace as
> [`crates/gtfszip`](https://github.com/ttezer/gtfs-analyzer/tree/main/crates/gtfszip) and is
> published as the `gtfszip` crate from the next analyzer release on. Changes go there. This repository keeps the design plan
> (`PLAN.md`), the measurement results (`results/`) and the history up to the move.

GTFS odaklı ZIP okuyucusu ve yerel DEFLATE çözücüsü için bağımsız Rust projesi. Bu depo `gtfs-analyzer` deposundan ayrıdır. Güncel tasarım, aşamalar ve kabul ölçütleri [PLAN.md](PLAN.md) içindedir.

## Başlangıç ilkeleri

- GTFS arşivlerini okur; ZIP oluşturma ve genel amaçlı arşiv çıkarma kapsam dışıdır.
- Genel amaçlı ZIP veya DEFLATE crate'lerine bağımlı olmaz.
- Tam arşivi belleğe almaya zorlamayan bir kaynak arayüzü kullanır.
- Güvenli Rust ile yazılır; `unsafe` kullanılmaz.
- Desteklenen ZIP özellikleri ve kaynak sınırları açıkça tanımlanır.

## Geliştirme kontrolleri

- `cargo test --workspace`: fixture manifestleri, DEFLATE ve GTFS politika testleri.
- `cargo clippy --workspace -- -D warnings`: workspace lint kontrolü.
- `cargo +nightly fuzz build`: dört libFuzzer hedefini derler; fuzz yalnızca geliştirme aracıdır.

## Fuzz koşusu

Seed corpus'ları `fuzz/corpus/` altında depolanır. Her hedef 60 saniye, küçük girdiler ve libFuzzer sınırlarıyla koşturulur. macOS AddressSanitizer karantinasının RSS sınırını erken tüketmemesi için örnek komut:

```sh
ASAN_OPTIONS=quarantine_size_mb=64:thread_local_quarantine_size_kb=256 \
  cargo +nightly fuzz run central_directory fuzz/corpus/central_directory -- \
  -rss_limit_mb=512 -malloc_limit_mb=256 -max_len=65536 -timeout=10 -max_total_time=60
```

Aynı komut `raw_deflate`, `open_entry_finish` ve `gtfs_archive` hedefleri ile ilgili seed dizinleri için de kullanılır. ZIP'i açıp girdi tüketen iki hedef, açılmış boyutu 256 KiB'ı aşan girdileri atlar; bu, fuzz koşularını küçük ve sınırlı tutar. Bulunan hata girdileri kalıcı fixture'a taşınır. Fuzz `target/` ve artifact çıktıları Git dışında kalır.

## Korpus kayıtları

`results/` içindeki özetler ve kabul kayıtları depolanır. Tam, girdi başına JSONL korpus koşuları yüzlerce KB veya MB olabildiği için `.gitignore` ile dışarıda tutulur. Analyzer korpusu (`gtfs-analyzer/notgit/corpus/zips`) ayrı depodadır ve yeniden üretim sırasında bu klasör yoluna verilmelidir. Referans çözücü karşılaştırmalarını `tools/deflate-bench/` içindeki araçlarla yeniden üretin; örneğin:

```sh
cargo run --release --manifest-path tools/deflate-bench/Cargo.toml --bin verify_corpus -- \
  ../gtfs-analyzer/notgit/corpus/zips results/phase4-all-method-corpus-verification.jsonl
```

Korpus kayıtlarının tamamı CI'a eklenmez; `PLAN.md` hangi özetin hangi koşudan geldiğini ve hariç tutulan ZIP olmayan adayları açıklar.

## Okuyucu bellek ön ölçümü

`examples/bods_stream.rs`, BODS arşivindeki büyük iki tabloyu 64 KiB tamponla akış olarak okur, satır/bayt sayar ve `finish()` ile CRC/boyut doğrulaması yapar. Derleyip macOS'ta çalıştırın:

```sh
cargo build --release --example bods_stream
/usr/bin/time -l target/release/examples/bods_stream "$HOME/Downloads/latest (4).zip"
```

Bu, bağımsız okuyucunun ve fixture/index verilerinin **okuyucu tarafı bellek ön ölçümüdür**. Analyzer entegrasyonu olmadan eski/yeni analyzer RSS kazancını göstermez.
