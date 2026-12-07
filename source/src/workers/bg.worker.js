// HD refinement worker: receives the 1024² AI mask, refines edges with a guided filter at high
// resolution, decontaminates edge colours and composes the cut-out at FULL original resolution.
const S = 1024; // model mask size
const post = (msg, transfer) => self.postMessage(msg, transfer || []);

// ---------- image helpers ----------
function ctx2d(w, h) {
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  return [c, x];
}

// Separable box mean filter with border-normalisation. O(N) regardless of radius.
function boxMean(src, w, h, r, out, tmp) {
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let sum = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += src[o + x];
    for (let x = 0; x < w; x++) {
      const lo = x - r - 1, hi = x + r;
      if (hi < w && x > 0) sum += src[o + hi];
      if (lo >= 0) sum -= src[o + lo];
      const cnt = Math.min(hi, w - 1) - Math.max(x - r, 0) + 1;
      tmp[o + x] = sum / cnt;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) sum += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const lo = y - r - 1, hi = y + r;
      if (hi < h && y > 0) sum += tmp[hi * w + x];
      if (lo >= 0) sum -= tmp[lo * w + x];
      const cnt = Math.min(hi, h - 1) - Math.max(y - r, 0) + 1;
      out[y * w + x] = sum / cnt;
    }
  }
  return out;
}

// Bilinear sample of a w×h float map at (fx, fy) in map coordinates.
function sample(map, w, h, fx, fy) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const dx = Math.min(1, Math.max(0, fx - x0)), dy = Math.min(1, Math.max(0, fy - y0));
  const a = map[y0 * w + x0], b = map[y0 * w + x1], c = map[y1 * w + x0], d = map[y1 * w + x1];
  return (a * (1 - dx) + b * dx) * (1 - dy) + (c * (1 - dx) + d * dx) * dy;
}

async function run({ bitmap, mask, refine }) {
  const W = bitmap.width, H = bitmap.height;
  const t0 = performance.now();
  post({ type: 'progress', stage: 'refine', p: 0.55 });

  // Working resolution for refinement
  const cap = refine === 2 ? 4096 : 2560;
  const scale = Math.min(1, cap / Math.max(W, H));
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const n = w * h;

  // Guide image (grayscale) and RGB at working res
  const [, gx] = ctx2d(w, h);
  gx.drawImage(bitmap, 0, 0, w, h);
  const wpx = gx.getImageData(0, 0, w, h).data;
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (0.299 * wpx[i * 4] + 0.587 * wpx[i * 4 + 1] + 0.114 * wpx[i * 4 + 2]) / 255;

  // Upsample mask to working res (bilinear)
  const p = new Float32Array(n);
  const sx = S / w, sy = S / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p[y * w + x] = sample(mask, S, S, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5);

  let alpha = p;
  if (refine > 0) {
    const f = Math.max(w, h) / S;
    const r = refine === 2 ? Math.max(2, Math.round(f * 1.6)) : Math.max(3, Math.round(f * 2.4));
    const eps = refine === 2 ? 2e-4 : 1e-3;
    const tmp = new Float32Array(n);
    const meanI = boxMean(I, w, h, r, new Float32Array(n), tmp);
    const meanP = boxMean(p, w, h, r, new Float32Array(n), tmp);
    const A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) { A[i] = I[i] * p[i]; B[i] = I[i] * I[i]; }
    boxMean(A, w, h, r, A, tmp); // corr(I,p)
    boxMean(B, w, h, r, B, tmp); // corr(I,I)
    for (let i = 0; i < n; i++) {
      const varI = B[i] - meanI[i] * meanI[i];
      const cov = A[i] - meanI[i] * meanP[i];
      const a = cov / (varI + eps);
      A[i] = a; B[i] = meanP[i] - a * meanI[i];
    }
    post({ type: 'progress', stage: 'refine', p: 0.7 });
    boxMean(A, w, h, r, A, tmp);
    boxMean(B, w, h, r, B, tmp);
    alpha = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const band = meanP[i];
      let q = A[i] * I[i] + B[i];
      // Only trust the guided result inside the uncertain edge band; keep solid interior/exterior clean.
      const wgt = band <= 0.005 || band >= 0.995 ? 0 : 1;
      let v = wgt ? q : p[i];
      v = (v - 0.03) / 0.94; // cut faint haze, fill near-solid
      alpha[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  } else {
    for (let i = 0; i < n; i++) { const v = (p[i] - 0.02) / 0.96; p[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  }
  post({ type: 'progress', stage: 'compose', p: 0.82 });

  // Background colour estimate for decontaminating semi-transparent edge pixels (matting equation).
  let bgR, bgG, bgB;
  if (refine > 0) {
    const rb = Math.max(4, Math.round(Math.max(w, h) / 160));
    const tmp = new Float32Array(n);
    const wB = new Float32Array(n);
    bgR = new Float32Array(n); bgG = new Float32Array(n); bgB = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const b = 1 - alpha[i];
      wB[i] = b; bgR[i] = wpx[i * 4] * b; bgG[i] = wpx[i * 4 + 1] * b; bgB[i] = wpx[i * 4 + 2] * b;
    }
    boxMean(wB, w, h, rb, wB, tmp);
    boxMean(bgR, w, h, rb, bgR, tmp); boxMean(bgG, w, h, rb, bgG, tmp); boxMean(bgB, w, h, rb, bgB, tmp);
    for (let i = 0; i < n; i++) { const d = wB[i] > 1e-4 ? wB[i] : 1; bgR[i] /= d; bgG[i] /= d; bgB[i] /= d; }
  }

  // Compose at FULL original resolution
  const [oc, ox] = ctx2d(W, H);
  ox.drawImage(bitmap, 0, 0);
  const img = ox.getImageData(0, 0, W, H);
  const d = img.data;
  const full = scale === 1;
  const ix = w / W, iy = h / H;
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) * iy - 0.5;
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const fx = (x + 0.5) * ix - 0.5;
      const a = full ? alpha[k] : sample(alpha, w, h, fx, fy);
      const o = k * 4;
      if (bgR && a > 0.02 && a < 0.98) {
        const br = full ? bgR[k] : sample(bgR, w, h, fx, fy);
        const bgc = full ? bgG[k] : sample(bgG, w, h, fx, fy);
        const bb = full ? bgB[k] : sample(bgB, w, h, fx, fy);
        const inv = 1 - a;
        d[o] = Math.max(0, Math.min(255, (d[o] - inv * br) / a));
        d[o + 1] = Math.max(0, Math.min(255, (d[o + 1] - inv * bgc) / a));
        d[o + 2] = Math.max(0, Math.min(255, (d[o + 2] - inv * bb) / a));
      }
      d[o + 3] = Math.round(a * 255);
    }
  }
  ox.putImageData(img, 0, 0);
  post({ type: 'progress', stage: 'encode', p: 0.93 });
  const blob = await oc.convertToBlob({ type: 'image/png' });
  bitmap.close?.();
  return { blob, width: W, height: H, ms: performance.now() - t0 };
}

self.onmessage = async ({ data }) => {
  try {
    const res = await run(data);
    post({ type: 'done', id: data.id, ...res });
  } catch (e) {
    console.error(e);
    post({ type: 'error', id: data.id, message: e?.message || String(e) });
  }
};
