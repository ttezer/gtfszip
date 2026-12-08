//! Browser probe: read a GTFS ZIP from a `Blob` with range requests, or from one
//! in-memory copy, decode every entry and verify CRC. Used to measure peak WASM memory.

use std::io;
use std::sync::Mutex;

use gtfszip::{MemorySource, RandomAccessSource, ZipArchive};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(inline_js = r#"
export function gz_blob_len() { return globalThis.__gtfszipBlob.size; }
export function gz_blob_read(offset, dst) {
  const blob = globalThis.__gtfszipBlob;
  const end = Math.min(blob.size, offset + dst.length);
  if (offset >= end) return 0;
  const buffer = new FileReaderSync().readAsArrayBuffer(blob.slice(offset, end));
  dst.set(new Uint8Array(buffer));
  return buffer.byteLength;
}
"#)]
extern "C" {
    fn gz_blob_len() -> f64;
    fn gz_blob_read(offset: f64, dst: &mut [u8]) -> f64;
}

const BLOCK: usize = 1024 * 1024;

/// Reads `globalThis.__gtfszipBlob` synchronously (worker only) through a 1 MiB block cache.
struct BlobSource {
    len: u64,
    cache: Mutex<(u64, Vec<u8>)>,
    reads: Mutex<u64>,
}

impl BlobSource {
    fn new() -> Self {
        Self { len: gz_blob_len() as u64, cache: Mutex::new((u64::MAX, Vec::new())), reads: Mutex::new(0) }
    }
}

impl RandomAccessSource for BlobSource {
    fn len(&self) -> u64 {
        self.len
    }

    fn read_at(&self, offset: u64, buffer: &mut [u8]) -> io::Result<usize> {
        if buffer.is_empty() || offset >= self.len {
            return Ok(0);
        }
        if buffer.len() >= BLOCK {
            *self.reads.lock().unwrap() += 1;
            return Ok(gz_blob_read(offset as f64, buffer) as usize);
        }
        let mut cache = self.cache.lock().unwrap();
        let (start, data) = &mut *cache;
        let hit = *start != u64::MAX && offset >= *start && offset < *start + data.len() as u64;
        if !hit {
            let want = (self.len - offset).min(BLOCK as u64) as usize;
            data.resize(want, 0);
            let got = gz_blob_read(offset as f64, data) as usize;
            data.truncate(got);
            *start = offset;
            *self.reads.lock().unwrap() += 1;
        }
        let from = (offset - *start) as usize;
        let count = buffer.len().min(data.len() - from);
        buffer[..count].copy_from_slice(&data[from..from + count]);
        Ok(count)
    }
}

fn verify<S: RandomAccessSource>(archive: ZipArchive<S>) -> Result<String, String> {
    let mut out = String::from("[");
    let mut buffer = vec![0u8; 256 * 1024];
    for (index, entry) in archive.entries().iter().enumerate() {
        let name = String::from_utf8_lossy(&entry.raw_name).into_owned();
        let mut reader = archive.open_entry(index).map_err(|e| format!("{name}: {e}"))?;
        loop {
            match reader.read_chunk(&mut buffer) {
                Ok(0) => break,
                Ok(_) => {}
                Err(e) => return Err(format!("{name}: {e}")),
            }
        }
        let v = reader.finish().map_err(|e| format!("{name}: {e}"))?;
        if index > 0 {
            out.push(',');
        }
        out.push_str(&format!(
            "{{\"name\":{:?},\"bytes\":{},\"crc32\":\"{:08x}\"}}",
            name, v.uncompressed_bytes, v.crc32
        ));
    }
    out.push(']');
    Ok(out)
}

/// Pull model: the ZIP never enters WASM memory as a whole.
#[wasm_bindgen]
pub fn verify_blob() -> Result<String, JsValue> {
    let source = BlobSource::new();
    let archive = ZipArchive::open(source).map_err(|e| JsValue::from_str(&e.to_string()))?;
    verify(archive).map_err(|e| JsValue::from_str(&e))
}

/// Today's analyzer model: the whole ZIP is copied into WASM memory first.
#[wasm_bindgen]
pub fn verify_bytes(bytes: Vec<u8>) -> Result<String, JsValue> {
    let archive =
        ZipArchive::open(MemorySource::new(bytes)).map_err(|e| JsValue::from_str(&e.to_string()))?;
    verify(archive).map_err(|e| JsValue::from_str(&e))
}
