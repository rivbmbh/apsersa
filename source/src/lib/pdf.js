// Helper PDF bersama. Semua library besar dimuat malas (lazy) supaya halaman awal tetap ringan.
let pdfjsP;
export function loadPdfjs() {
  return (pdfjsP ||= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  })());
}

export const loadPdfLib = () => import('pdf-lib');

/** Membuka PDF dengan pdf.js. `data` disalin karena pdf.js memindahkan buffer ke worker. */
export async function openPdf(data, extra = {}) {
  const pdfjs = await loadPdfjs();
  const base = new URL('./pdfjs/', location.href).href;
  try {
    return await pdfjs.getDocument({
      data: data.slice(),
      standardFontDataUrl: base + 'standard_fonts/',
      cMapUrl: base + 'cmaps/',
      cMapPacked: true,
      wasmUrl: base + 'wasm/',
      iccUrl: base + 'iccs/',
      isEvalSupported: false,
      ...extra,
    }).promise;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new Error('PDF dikunci kata sandi');
    if (e?.name === 'InvalidPDFException') throw new Error('File PDF rusak / tidak valid');
    throw e;
  }
}

const MAX_SIDE = 6000; // batas aman ukuran kanvas

/** Render satu halaman ke kanvas berlatar putih. scale = dpi / 72. */
export async function renderPage(page, scale) {
  let vp = page.getViewport({ scale });
  const k = Math.min(1, MAX_SIDE / Math.max(vp.width, vp.height));
  if (k < 1) vp = page.getViewport({ scale: scale * k });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, background: 'rgb(255,255,255)' }).promise;
  return canvas;
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Gagal meng-encode gambar'))), type, quality));
}

export function freeCanvas(c) { c.width = c.height = 0; }

/** Orientasi EXIF JPEG (1 = normal). */
export function jpegOrientation(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
      const t = off + 10;
      const le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le);
      const n = v.getUint16(ifd, le);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (e + 10 > v.byteLength) break;
        if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    off += 2 + len;
  }
  return 1;
}

/** Apakah gambar punya piksel transparan (dicek pada versi kecil). */
export function hasAlpha(bmp) {
  const s = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
