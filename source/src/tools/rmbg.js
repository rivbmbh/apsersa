// RMBG-1.4 inference on the page thread.
// Why not in a worker: ONNX Runtime's multi-threaded WASM deadlocks when started inside a worker,
// and WebGPU is most reliable from the page. WebGPU inference is async (UI stays responsive);
// the CPU fallback uses all cores and only blocks the UI ~1–3 s per image.
import * as ort from 'onnxruntime-web/webgpu';

const S = 1024;
let session = null;
let backend = '';
let loading = null;

async function fetchWithProgress(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 404
    ? 'Model AI belum terpasang. Jalankan Unduh-Model.bat (Windows) / ./unduh-model.sh (macOS/Linux), lalu muat ulang halaman.'
    : `Model gagal dimuat (${res.status}).`);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const buf = new Uint8Array(total);
  const reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf.set(value, got); got += value.length;
    onProgress?.(got / total);
  }
  return buf;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function create({ iso, forceCpu, onProgress, onStage }) {
  const base = new URL('ort/', document.baseURI).href;
  ort.env.wasm.wasmPaths = { mjs: base + 'ort-wasm-simd-threaded.jsep.mjs', wasm: base + 'ort-wasm-simd-threaded.jsep.wasm' };
  const threads = iso ? Math.min(8, navigator.hardwareConcurrency || 4) : 1;
  ort.env.wasm.numThreads = threads;
  ort.env.logLevel = 'error';
  const model = await fetchWithProgress(new URL('models/rmbg-1.4.onnx', document.baseURI).href, onProgress);
  onStage?.('init');
  let gpu = false;
  if (!forceCpu) try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch {}
  if (gpu) {
    try {
      session = await withTimeout(ort.InferenceSession.create(model, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }), 60000);
      backend = 'WebGPU';
    } catch (e) { console.warn('WebGPU tidak dapat dipakai, beralih ke CPU:', e); session = null; }
  }
  if (!session) {
    session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    backend = `CPU · ${threads} thread`;
  }
  return backend;
}

export function loadModel(opts) {
  loading ||= create(opts).catch(e => { loading = null; throw e; });
  return loading;
}

/** Returns a Float32Array(1024*1024) foreground probability mask in [0,1]. */
export async function predictMask(bitmap) {
  const c = new OffscreenCanvas(S, S);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(bitmap, 0, 0, S, S);
  const px = x.getImageData(0, 0, S, S).data;
  const N = S * S;
  const input = new Float32Array(3 * N);
  for (let i = 0; i < N; i++) {
    input[i] = px[i * 4] / 255 - 0.5;
    input[N + i] = px[i * 4 + 1] / 255 - 0.5;
    input[2 * N + i] = px[i * 4 + 2] / 255 - 0.5;
  }
  // Yield a frame so the "processing" UI paints before a CPU run blocks the thread.
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, S, S]) });
  const t = out[session.outputNames[0]];
  const raw = t.data;
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < N; i++) { const v = raw[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const rng = mx - mn || 1;
  const mask = new Float32Array(N);
  for (let i = 0; i < N; i++) mask[i] = (raw[i] - mn) / rng;
  t.dispose?.();
  return mask;
}

export const getBackend = () => backend;
