// Image conversion worker: decode (native) → encode WEBP (libwebp) / AVIF (libavif) via jSquash WASM.
import encodeWebp from '@jsquash/webp/encode';
// AVIF: use the single-threaded libavif build. (The multi-threaded build deadlocks when started
// inside a worker; parallelism comes from running several of these workers at once instead.)
import avifFactory from '@jsquash/avif/codec/enc/avif_enc.js';
import { initEmscriptenModule } from '@jsquash/avif/utils.js';
import { defaultOptions as avifDefaults } from '@jsquash/avif/meta.js';

let avifModule;
async function encodeAvif(img, options) {
  avifModule ||= initEmscriptenModule(avifFactory);
  const m = await avifModule;
  const o = { ...avifDefaults, ...options };
  if (o.lossless) { o.quality = 100; o.qualityAlpha = -1; o.subsample = 3; }
  const out = m.encode(new Uint8Array(img.data.buffer), img.width, img.height, o);
  if (!out) throw new Error('Encode AVIF gagal');
  return out.buffer;
}

async function decode(file) {
  const bmp = await createImageBitmap(file);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  bmp.close();
  return x.getImageData(0, 0, c.width, c.height);
}

function hasAlpha(img) {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

self.onmessage = async ({ data }) => {
  const { id, file, format, quality, lossless, speed } = data;
  try {
    const img = await decode(file);
    let buf;
    if (format === 'webp') {
      buf = await encodeWebp(img, lossless
        ? { lossless: 1, quality: 100, method: 4, exact: 1 }
        : { quality, method: 5, use_sharp_yuv: 1, alpha_quality: 100 });
    } else {
      const alpha = hasAlpha(img);
      buf = await encodeAvif(img, lossless
        ? { lossless: true, speed }
        : { quality, qualityAlpha: alpha ? Math.min(100, quality + 15) : -1, speed, subsample: quality >= 90 ? 3 : 1, enableSharpYUV: true });
    }
    self.postMessage({ id, ok: true, buf, width: img.width, height: img.height }, [buf]);
  } catch (e) {
    self.postMessage({ id, ok: false, message: e?.message || String(e) });
  }
};
