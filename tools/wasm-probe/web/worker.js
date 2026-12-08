// mode=blob: pull model over the Blob. mode=bytes: today's model (Blob → Uint8Array → Vec<u8>).
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'blob';
const arch = params.get('arch') || '64';
const mod = await import(`./pkg${arch}/gtfszip_wasm_probe.js`);
const exports = await mod.default();
const mem = () => exports.memory.buffer.byteLength;

async function readBlob(blob, chunk = 256 * 1024 * 1024) {
  const bytes = new Uint8Array(blob.size);
  for (let at = 0; at < blob.size; at += chunk) {
    bytes.set(new Uint8Array(await blob.slice(at, at + chunk).arrayBuffer()), at);
  }
  return bytes;
}

self.onmessage = async (event) => {
  const file = event.data;
  const t0 = performance.now();
  try {
    let json;
    if (mode === 'blob') {
      globalThis.__gtfszipBlob = file;
      json = mod.verify_blob();
    } else {
      let bytes = await readBlob(file);
      postMessage({ stage: 'js-copy-ready', ms: performance.now() - t0, wasm_memory: mem() });
      json = mod.verify_bytes(bytes);
      bytes = null;
    }
    postMessage({ ok: true, mode, arch, ms: performance.now() - t0, wasm_memory: mem(), entries: JSON.parse(json) });
  } catch (error) {
    postMessage({ ok: false, mode, arch, ms: performance.now() - t0, wasm_memory: mem(), error: String(error) });
  }
};
postMessage({ stage: 'ready', wasm_memory: mem() });
