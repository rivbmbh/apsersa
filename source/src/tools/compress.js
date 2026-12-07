import { $, $$, setupDrop, download, toast, fmtBytes, baseName, extOf, escapeHtml } from '../util.js';
import { zipSync } from 'fflate';
import { openPdf, renderPage, canvasToBlob, freeCanvas, loadPdfLib, hasAlpha } from '../lib/pdf.js';

const KB = 1024, MB = 1024 * 1024;
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'application/pdf': 'pdf' };
const SUPPORTED = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'pdf'];
const OUT_EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };

// Apakah browser bisa meng-encode WEBP lewat canvas (Chrome/Edge/Firefox: ya)
const webpOK = (() => { try { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL('image/webp').startsWith('data:image/webp'); } catch { return false; } })();

export function initCompress() {
  const drop = $('#cDrop'), list = $('#cList'), summary = $('#cSummary');
  const startBtn = $('#cStart'), zipBtn = $('#cZip'), clearBtn = $('#cClear');
  const tInput = $('#cTarget'), unitSel = $('#cUnit');
  const items = [];
  let seq = 0, running = false;

  const opt = () => ({
    target: Math.max(1, parseFloat(tInput.value) || 0) * (unitSel.value === 'MB' ? MB : KB),
    imgFmt: $('#cImgFmt').value,
    allowScale: $('#cScale').checked,
  });
  const settingsKey = () => { const o = opt(); return `${o.target}|${o.imgFmt}|${o.allowScale}`; };
  const inExt = f => { const e = MIME_EXT[f.type] || extOf(f.name); return e === 'jpeg' ? 'jpg' : e; };

  // ---------- target & preset ----------
  function syncPresets() {
    $$('#cPresets button').forEach(b => b.classList.toggle('is-on', +b.dataset.v === +tInput.value && b.dataset.u === unitSel.value));
    $('#cTargetHelp').textContent = `Setiap file dikompres hingga ≤ ${fmtBytes(opt().target)}.`;
    items.forEach(refresh);
    updateButtons();
  }
  $('#cPresets').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    tInput.value = b.dataset.v; unitSel.value = b.dataset.u; syncPresets();
  });
  tInput.addEventListener('input', syncPresets);
  unitSel.addEventListener('change', syncPresets);
  $('#cImgFmt').addEventListener('change', syncPresets);
  $('#cScale').addEventListener('change', syncPresets);

  // ---------- list ----------
  function addFiles(files) {
    const ok = files.filter(f => SUPPORTED.includes(inExt(f)));
    for (const file of ok) {
      const ext = inExt(file);
      const item = { id: ++seq, file, ext, isPdf: ext === 'pdf', thumb: ext === 'pdf' ? null : URL.createObjectURL(file), out: null };
      item.el = row(item);
      list.append(item.el);
      items.push(item);
      refresh(item);
    }
    if (files.length > ok.length) toast(`${files.length - ok.length} file dilewati (hanya JPG, PNG, WEBP, AVIF, PDF).`);
    if (ok.length) drop.classList.add('drop--compact');
    updateButtons();
  }

  function row(item) {
    const li = document.createElement('li');
    li.className = 'fitem';
    const thumb = item.thumb
      ? `<img class="fitem__thumb" alt="" src="${item.thumb}" loading="lazy" decoding="async" />`
      : `<span class="fitem__thumb fitem__thumb--icon" aria-hidden="true"><svg class="ic"><use href="#i-file"/></svg></span>`;
    li.innerHTML = `${thumb}
      <div style="min-width:0">
        <div class="fitem__name">${escapeHtml(item.file.name)}</div>
        <div class="fitem__meta"><span class="badge">${item.ext.toUpperCase()}</span><span>${fmtBytes(item.file.size)}</span><span class="st"></span></div>
        <div class="bar" hidden><div class="bar__fill"></div></div>
        <div class="fitem__note help" hidden></div>
      </div>
      <div class="fitem__actions">
        <button class="btn btn--sm" data-act="dl" type="button" hidden><svg class="ic"><use href="#i-download"/></svg>Unduh</button>
        <button class="iconbtn" data-act="rm" type="button" aria-label="Hapus ${escapeHtml(item.file.name)}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>`;
    li.addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'dl' && item.out) download(item.out.blob, item.out.name);
      if (act === 'rm' && !item.busy) removeItem(item);
    });
    return li;
  }

  const setStatus = (item, html) => (item.el.querySelector('.st').innerHTML = html);
  function setNote(item, text) { const n = item.el.querySelector('.fitem__note'); n.hidden = !text; n.textContent = text || ''; }
  function setProg(item, frac) {
    const bar = item.el.querySelector('.bar');
    bar.hidden = frac == null;
    if (frac != null) bar.firstElementChild.style.width = `${Math.round(frac * 100)}%`;
  }

  function refresh(item) {
    if (item.busy) return;
    if (item.out && item.out.key === settingsKey()) return renderDone(item);
    item.el.querySelector('[data-act=dl]').hidden = true;
    setNote(item, '');
    setStatus(item, `→ ≤ <b>${fmtBytes(opt().target)}</b>`);
  }

  function renderDone(item) {
    const { blob, missed, note, ext } = item.out;
    const saved = 1 - blob.size / item.file.size;
    const cls = missed ? 'badge--warn' : 'badge--ok';
    setStatus(item, `→ <span class="badge">${ext.toUpperCase()}</span><b>${fmtBytes(blob.size)}</b><span class="badge ${cls}">${saved >= 0 ? '−' : '+'}${Math.abs(Math.round(saved * 100))}%</span>`);
    setNote(item, note || '');
    item.el.querySelector('[data-act=dl]').hidden = false;
  }

  function removeItem(item) {
    items.splice(items.indexOf(item), 1);
    if (item.thumb) URL.revokeObjectURL(item.thumb);
    item.el.remove();
    if (!items.length) drop.classList.remove('drop--compact');
    updateSummary(); updateButtons();
  }

  function updateButtons() {
    const key = settingsKey();
    const todo = items.filter(i => !(i.out && i.out.key === key));
    startBtn.disabled = running || !todo.length;
    startBtn.lastChild.textContent = todo.length ? `Kompres ${todo.length} file` : 'Kompres';
    zipBtn.disabled = running || !items.some(i => i.out && i.out.key === key);
    clearBtn.disabled = running || !items.length;
  }

  function updateSummary() {
    const done = items.filter(i => i.out && i.out.key === settingsKey());
    if (!done.length) { summary.hidden = true; return; }
    const a = done.reduce((s, i) => s + i.file.size, 0), b = done.reduce((s, i) => s + i.out.blob.size, 0);
    summary.hidden = false;
    summary.innerHTML = `<span><svg class="ic" style="vertical-align:-3px;color:var(--ok)"><use href="#i-check"/></svg> ${done.length} file selesai</span>
      <span>Total <b>${fmtBytes(a)}</b> → <b>${fmtBytes(b)}</b></span>
      <span>Hemat <b>${Math.max(0, Math.round((1 - b / a) * 100))}%</b></span>`;
  }

  // ---------- run ----------
  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true; updateButtons();
    const o = opt(), key = settingsKey();
    const todo = items.filter(i => !(i.out && i.out.key === key));
    todo.forEach(i => setStatus(i, 'Menunggu…'));
    const t0 = performance.now();
    for (const item of todo) {
      if (!items.includes(item)) continue;
      item.busy = true; setProg(item, 0); setNote(item, '');
      try {
        const onStep = (label, frac) => { setStatus(item, escapeHtml(label)); if (frac != null) setProg(item, frac); };
        let res;
        if (item.file.size <= o.target) {
          res = { blob: item.file, ext: item.ext, note: 'Sudah di bawah target — file asli dipertahankan.' };
        } else if (item.isPdf) {
          res = await compressPdf(item.file, o.target, o.allowScale, onStep);
        } else {
          res = await compressImage(item.file, item.ext, o.target, o.imgFmt, o.allowScale, onStep);
        }
        item.out = { ...res, key, name: `${baseName(item.file.name)}${res.blob === item.file ? '' : '-kompres'}.${res.ext}` };
        renderDone(item);
      } catch (e) {
        console.error(e);
        setStatus(item, `<span class="badge badge--err">Gagal: ${escapeHtml(e?.message || e)}</span>`);
      }
      item.busy = false; setProg(item, null);
      updateSummary();
    }
    running = false; updateButtons();
    toast(`Selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} detik.`);
  });

  zipBtn.addEventListener('click', async () => {
    const key = settingsKey(), files = {};
    for (const it of items.filter(i => i.out && i.out.key === key)) {
      let name = it.out.name, k = 1;
      while (files[name]) name = it.out.name.replace(/(\.\w+)$/, `-${++k}$1`);
      files[name] = [new Uint8Array(await it.out.blob.arrayBuffer()), { level: 0 }];
    }
    download(new Blob([zipSync(files)], { type: 'application/zip' }), 'apsersa-kompres.zip');
  });
  clearBtn.addEventListener('click', () => [...items].forEach(removeItem));

  syncPresets();
  setupDrop(drop, addFiles);
  return { addFiles };
}

// =====================================================================
// Gambar: cari kualitas tertinggi yang muat; bila perlu perkecil resolusi.
// =====================================================================
async function compressImage(file, ext, target, fmtSel, allowScale, onStep) {
  onStep('Membaca gambar…', 0.02);
  const bmp = await createImageBitmap(file);
  try {
    const alpha = ext !== 'jpg' && hasAlpha(bmp);
    let type;
    if (fmtSel === 'jpg') type = 'image/jpeg';
    else if (fmtSel === 'webp') type = 'image/webp';
    else type = ext === 'jpg' || (ext === 'png' && !alpha) ? 'image/jpeg' : 'image/webp';
    if (type === 'image/webp' && !webpOK) type = 'image/jpeg';

    const W = bmp.width, H = bmp.height;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let drawnScale = -1;
    const encode = async (scale, q) => {
      if (scale !== drawnScale) {
        canvas.width = Math.max(1, Math.round(W * scale));
        canvas.height = Math.max(1, Math.round(H * scale));
        ctx.imageSmoothingQuality = 'high';
        if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        else ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        drawnScale = scale;
      }
      return canvasToBlob(canvas, type, q);
    };

    const qMax = 0.92, qMin = allowScale ? 0.5 : 0.04;
    let scale = 1, best = null;
    for (let step = 0; step < 10; step++) {
      const pct = Math.round(scale * 100);
      onStep(`Mencari kualitas terbaik${pct < 100 ? ` · resolusi ${pct}%` : ''}…`, Math.min(0.95, 0.08 + step * 0.1));
      const hi = await encode(scale, qMax);
      if (hi.size <= target) return done(hi, qMax, scale);
      const lo = await encode(scale, qMin);
      if (lo.size <= target) {
        let a = qMin, b = qMax, good = lo, gq = qMin;
        for (let i = 0; i < 6; i++) {
          const m = (a + b) / 2;
          const r = await encode(scale, m);
          if (r.size <= target) { good = r; gq = m; a = m; } else b = m;
        }
        return done(good, gq, scale);
      }
      if (!best || lo.size < best.blob.size) best = { blob: lo, q: qMin, scale };
      if (!allowScale || Math.min(W, H) * scale < 16) break;
      scale *= Math.max(0.3, Math.min(0.9, Math.sqrt(target / lo.size) * 0.95));
    }
    return { ...done(best.blob, best.q, best.scale), missed: true,
      note: allowScale ? 'Target terlalu kecil — ini hasil terkecil yang bisa dicapai.' : 'Belum mencapai target. Aktifkan "Boleh perkecil resolusi" untuk hasil lebih kecil.' };

    function done(blob, q, s) {
      const parts = [`Kualitas ${Math.round(q * 100)}`];
      if (s < 0.999) parts.push(`resolusi ${Math.round(W * s)}×${Math.round(H * s)} (asli ${W}×${H})`);
      if (alpha && type === 'image/jpeg') parts.push('latar transparan diganti putih');
      return { blob, ext: OUT_EXT[type], note: parts.join(' · ') };
    }
  } finally { bmp.close(); }
}

// =====================================================================
// PDF: (1) optimasi tanpa rugi; (2) bila belum cukup, setiap halaman
// dirender ulang sebagai JPEG dengan DPI & kualitas yang dihitung.
// =====================================================================
async function compressPdf(file, target, allowScale, onStep) {
  const bytes = new Uint8Array(await file.arrayBuffer());

  onStep('Optimasi struktur PDF (tanpa mengurangi kualitas)…', 0.03);
  // Versi terkecil yang masih "tanpa rugi" (file asli atau hasil optimasi struktur)
  let lossless = { blob: file, note: 'Tidak bisa diperkecil lagi tanpa membuatnya lebih besar — file asli dipertahankan.' };
  try {
    const { PDFDocument } = await loadPdfLib();
    const d = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const out = await d.save({ useObjectStreams: true });
    if (out.length < bytes.length) {
      lossless = { blob: new Blob([out], { type: 'application/pdf' }), note: 'Dioptimasi tanpa mengurangi kualitas — teks tetap bisa diseleksi.' };
      if (out.length <= target) return { ...lossless, ext: 'pdf' };
    }
  } catch (e) { console.warn('pdf-lib optimize', e); }

  const pdf = await openPdf(bytes);
  try {
    const n = pdf.numPages;
    const QS = [0.85, 0.72, 0.6, 0.5, 0.4, 0.3, 0.2, 0.12];
    const BASE = 150;
    const DPIS = allowScale ? [150, 130, 110, 96, 85, 72, 60, 50, 40] : [150];
    const sum = new Array(QS.length).fill(0);

    // Tahap 1: ukur ukuran JPEG tiap halaman pada 150 DPI untuk beberapa kualitas.
    for (let p = 1; p <= n; p++) {
      onStep(`Menganalisis halaman ${p}/${n}…`, 0.05 + 0.4 * (p / n));
      const page = await pdf.getPage(p);
      const canvas = await renderPage(page, BASE / 72);
      for (let j = 0; j < QS.length; j++) sum[j] += (await canvasToBlob(canvas, 'image/jpeg', QS[j])).size;
      freeCanvas(canvas); page.cleanup();
    }
    const overhead = 2000 + n * 700;
    const est = (dpi, j) => sum[j] * Math.pow(dpi / BASE, 1.85) + overhead;
    const all = [];
    for (const dpi of DPIS) QS.forEach((q, j) => all.push({ dpi, q, est: est(dpi, j) }));
    // Utamakan kualitas JPEG ≥ 0.5 dengan DPI setinggi mungkin; baru setelah itu kualitas lebih rendah.
    const cands = [...all.filter(c => c.q >= 0.5), ...all.filter(c => c.q < 0.5)];
    let idx = cands.findIndex(c => c.est <= target * 0.96);
    let missed = idx < 0;
    if (idx < 0) idx = cands.reduce((m, c, i) => (c.est < cands[m].est ? i : m), 0);

    // Tahap 2: bangun PDF baru; ulangi dengan setelan lebih kecil bila masih melebihi target.
    let result = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const c = cands[idx];
      const blob = await build(c, attempt);
      result = { blob, c };
      if (blob.size <= target || missed) break;
      const need = c.est * (target / blob.size) * 0.97;
      const next = cands.findIndex((x, i) => i > idx && x.est <= need);
      if (next < 0) { missed = true; break; }
      idx = next;
    }
    const { blob, c } = result;
    if (blob.size >= lossless.blob.size) {
      return { blob: lossless.blob, ext: 'pdf', missed: true, note: `Target terlalu kecil. ${lossless.note}` };
    }
    return {
      blob, ext: 'pdf', missed: missed && blob.size > target,
      note: `Halaman dirender ulang: ${c.dpi} DPI · kualitas ${Math.round(c.q * 100)} — teks menjadi gambar (tidak bisa diseleksi).`
        + (blob.size > target ? ' Target terlalu kecil; ini hasil terkecil.' : ''),
    };

    async function build(c, attempt) {
      const { PDFDocument } = await loadPdfLib();
      const out = await PDFDocument.create();
      for (let p = 1; p <= n; p++) {
        onStep(`Menyusun halaman ${p}/${n}${attempt ? ` (percobaan ${attempt + 1})` : ''}…`, 0.45 + 0.55 * (p / n));
        const page = await pdf.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const canvas = await renderPage(page, c.dpi / 72);
        const jpg = await canvasToBlob(canvas, 'image/jpeg', c.q);
        freeCanvas(canvas); page.cleanup();
        const img = await out.embedJpg(await jpg.arrayBuffer());
        out.addPage([vp.width, vp.height]).drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
      }
      return new Blob([await out.save({ useObjectStreams: true })], { type: 'application/pdf' });
    }
  } finally { pdf.loadingTask.destroy(); }
}
