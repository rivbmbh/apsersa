import { $, $$, setupDrop, download, toast, fmtBytes, baseName, extOf, escapeHtml } from '../util.js';
import { zipSync } from 'fflate';
import { openPdf, renderPage, canvasToBlob, freeCanvas, loadPdfLib, jpegOrientation, hasAlpha } from '../lib/pdf.js';

const MODES = {
  img2pdf: {
    exts: ['jpg', 'jpeg', 'png', 'webp', 'avif'],
    accept: '.jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif',
    title: 'Tarik &amp; lepas gambar di sini',
    hint: 'atau <u>pilih file</u> · JPG, PNG, WEBP, AVIF · urutan bisa diatur · digabung jadi satu PDF',
    reject: 'hanya JPG, PNG, WEBP, AVIF',
  },
  word2pdf: {
    exts: ['docx'],
    accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    title: 'Tarik &amp; lepas dokumen Word di sini',
    hint: 'atau <u>pilih file</u> · .DOCX (Word 2007 ke atas)',
    reject: 'hanya .DOCX',
  },
  pdf2word: {
    exts: ['pdf'],
    accept: '.pdf,application/pdf',
    title: 'Tarik &amp; lepas PDF di sini',
    hint: 'atau <u>pilih file</u> · PDF · bisa banyak sekaligus',
    reject: 'hanya PDF',
  },
};
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'application/pdf': 'pdf' };
const PAGE = { a4: [595.28, 841.89], letter: [612, 792], f4: [609.45, 935.43], legal: [612, 1008] };
const MM = 72 / 25.4;

export function initDocs() {
  const drop = $('#dDrop'), input = drop.querySelector('input');
  const startBtn = $('#dStart'), zipBtn = $('#dZip'), clearBtn = $('#dClear'), result = $('#dResult');
  const lists = { img2pdf: $('#dListImg'), word2pdf: $('#dListWord'), pdf2word: $('#dListPdf') };
  const store = { img2pdf: [], word2pdf: [], pdf2word: [] };
  let seq = 0, running = false;
  let mergedUrl = null;

  const mode = () => $('input[name=dMode]:checked').value;
  const items = () => store[mode()];
  const p2wMode = () => $('input[name=dP2W]:checked').value;
  const outKey = () => (mode() === 'pdf2word' ? p2wMode() : mode());

  // ---------- mode ----------
  function syncMode() {
    const m = mode(), cfg = MODES[m];
    input.accept = cfg.accept;
    drop.querySelector('.drop__title').innerHTML = cfg.title;
    drop.querySelector('.drop__hint').innerHTML = cfg.hint;
    for (const [k, ul] of Object.entries(lists)) ul.hidden = k !== m;
    $('#dOptImg').hidden = m !== 'img2pdf';
    $('#dOptWord').hidden = m !== 'word2pdf';
    $('#dOptPdf').hidden = m !== 'pdf2word';
    zipBtn.hidden = m !== 'pdf2word';
    drop.classList.toggle('drop--compact', items().length > 0);
    result.hidden = m !== 'img2pdf' || !mergedUrl;
    store.pdf2word.forEach(refresh);
    updateButtons();
  }
  $$('input[name=dMode]').forEach(r => r.addEventListener('change', syncMode));
  $$('input[name=dP2W]').forEach(r => r.addEventListener('change', syncMode));
  ['#dPage', '#dMargin', '#dFit'].forEach(s => $(s).addEventListener('change', invalidateMerged));

  // ---------- list ----------
  function addFiles(files) {
    const m = mode(), cfg = MODES[m];
    const ext = f => MIME_EXT[f.type] || extOf(f.name);
    const ok = files.filter(f => cfg.exts.includes(ext(f)));
    const docOld = files.some(f => extOf(f.name) === 'doc');
    for (const file of ok) {
      const e = ext(file);
      const item = { id: ++seq, file, ext: e === 'jpeg' ? 'jpg' : e, mode: m, thumb: m === 'img2pdf' ? URL.createObjectURL(file) : null, out: null };
      item.el = row(item);
      lists[m].append(item.el);
      store[m].push(item);
      refresh(item);
    }
    if (docOld && m === 'word2pdf') toast('File .DOC lama belum didukung — buka di Word lalu "Simpan Sebagai" .DOCX.', 5000);
    else if (files.length > ok.length) toast(`${files.length - ok.length} file dilewati (${cfg.reject}).`);
    if (ok.length) { drop.classList.add('drop--compact'); if (m === 'img2pdf') invalidateMerged(); }
    updateButtons();
  }

  function row(item) {
    const li = document.createElement('li');
    li.className = 'fitem';
    const thumb = item.thumb
      ? `<img class="fitem__thumb" alt="" src="${item.thumb}" loading="lazy" decoding="async" />`
      : `<span class="fitem__thumb fitem__thumb--icon" aria-hidden="true"><svg class="ic"><use href="#i-file"/></svg></span>`;
    const actions = item.mode === 'img2pdf'
      ? `<button class="iconbtn" data-act="up" type="button" aria-label="Pindah ke atas"><svg class="ic"><use href="#i-up"/></svg></button>
         <button class="iconbtn" data-act="down" type="button" aria-label="Pindah ke bawah"><svg class="ic"><use href="#i-down"/></svg></button>`
      : `<button class="btn btn--sm" data-act="dl" type="button" hidden><svg class="ic"><use href="#i-download"/></svg>Unduh</button>`;
    li.innerHTML = `${thumb}
      <div style="min-width:0">
        <div class="fitem__name">${escapeHtml(item.file.name)}</div>
        <div class="fitem__meta"><span class="badge">${item.ext.toUpperCase()}</span><span>${fmtBytes(item.file.size)}</span><span class="st"></span></div>
        <div class="bar" hidden><div class="bar__fill"></div></div>
        <div class="fitem__note help" hidden></div>
      </div>
      <div class="fitem__actions">${actions}
        <button class="iconbtn" data-act="rm" type="button" aria-label="Hapus ${escapeHtml(item.file.name)}"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>`;
    li.addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act || running) return;
      if (act === 'dl' && item.out) download(item.out.blob, item.out.name);
      if (act === 'rm') removeItem(item);
      if (act === 'up' || act === 'down') move(item, act === 'up' ? -1 : 1);
    });
    return li;
  }

  function move(item, d) {
    const arr = store[item.mode], i = arr.indexOf(item), j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    if (d < 0) arr[j + 1].el.before(item.el); else arr[j - 1].el.after(item.el);
    item.el.querySelector(`[data-act=${d < 0 ? 'up' : 'down'}]`)?.focus();
    renumber(); invalidateMerged();
  }
  function renumber() { store.img2pdf.forEach((it, i) => setStatus(it, `Halaman ${i + 1}`)); }

  const setStatus = (item, html) => (item.el.querySelector('.st').innerHTML = html);
  function setNote(item, text) { const n = item.el.querySelector('.fitem__note'); n.hidden = !text; n.textContent = text || ''; }
  function setProg(item, frac) {
    const bar = item.el.querySelector('.bar');
    bar.hidden = frac == null;
    if (frac != null) bar.firstElementChild.style.width = `${Math.round(frac * 100)}%`;
  }

  function refresh(item) {
    if (item.busy) return;
    if (item.mode === 'img2pdf') return renumber();
    const dl = item.el.querySelector('[data-act=dl]');
    if (item.mode === 'pdf2word' && item.out && item.out.key === p2wMode()) {
      dl.hidden = false;
      setStatus(item, `→ <span class="badge">DOCX</span><b>${fmtBytes(item.out.blob.size)}</b><span class="badge badge--ok">Selesai</span>`);
      setNote(item, item.out.note || '');
      return;
    }
    if (item.mode === 'word2pdf' && item.printed) { setStatus(item, '<span class="badge badge--ok">Dialog cetak sudah dibuka</span>'); return; }
    dl.hidden = true; setNote(item, '');
    setStatus(item, item.mode === 'pdf2word' ? '→ <span class="badge">DOCX</span>' : '→ <span class="badge">PDF</span>');
  }

  function removeItem(item) {
    const arr = store[item.mode];
    arr.splice(arr.indexOf(item), 1);
    if (item.thumb) URL.revokeObjectURL(item.thumb);
    item.el.remove();
    if (item.mode === 'img2pdf') { renumber(); invalidateMerged(); }
    if (!arr.length) drop.classList.remove('drop--compact');
    updateButtons();
  }

  function invalidateMerged() {
    if (mergedUrl) URL.revokeObjectURL(mergedUrl);
    mergedUrl = null; result.hidden = true;
    updateButtons();
  }

  function updateButtons() {
    const m = mode(), list = items();
    let todo = list.length, label;
    if (m === 'img2pdf') label = list.length ? `Buat PDF (${list.length} halaman)` : 'Buat PDF';
    else if (m === 'word2pdf') label = list.length > 1 ? `Simpan ${list.length} dokumen sebagai PDF` : 'Simpan sebagai PDF';
    else { todo = list.filter(i => !(i.out && i.out.key === p2wMode())).length; label = todo ? `Ubah ${todo} PDF ke Word` : 'Ubah ke Word'; }
    startBtn.disabled = running || !todo;
    startBtn.lastChild.textContent = label;
    zipBtn.disabled = running || !store.pdf2word.some(i => i.out && i.out.key === p2wMode());
    clearBtn.disabled = running || !list.length;
  }

  // ---------- run ----------
  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true; updateButtons();
    const m = mode();
    try {
      if (m === 'img2pdf') await runImg2Pdf();
      else if (m === 'word2pdf') await runWord2Pdf();
      else await runPdf2Word();
    } finally { running = false; updateButtons(); }
  });

  async function runImg2Pdf() {
    const list = [...store.img2pdf];
    const opts = { page: $('#dPage').value, margin: +$('#dMargin').value * MM, fit: $('#dFit').value };
    try {
      const { PDFDocument } = await loadPdfLib();
      const pdf = await PDFDocument.create();
      pdf.setCreator('Apsersa'); pdf.setProducer('Apsersa');
      for (const [i, item] of list.entries()) {
        setStatus(item, `Halaman ${i + 1} · memproses…`); setProg(item, null);
        const img = await embedImage(pdf, item);
        placeImage(pdf, img, opts);
        setStatus(item, `Halaman ${i + 1} <span class="badge badge--ok">OK</span>`);
      }
      const bytes = await pdf.save({ useObjectStreams: true });
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const name = list.length === 1 ? `${baseName(list[0].file.name)}.pdf` : 'apsersa-gambar.pdf';
      if (mergedUrl) URL.revokeObjectURL(mergedUrl);
      mergedUrl = URL.createObjectURL(blob);
      result.hidden = false;
      $('#dResName').textContent = name;
      $('#dResMeta').textContent = `${list.length} halaman · ${fmtBytes(blob.size)}`;
      const a = $('#dResDl'); a.href = mergedUrl; a.download = name;
      $('#dResOpen').href = mergedUrl;
      download(blob, name);
      toast('PDF selesai dibuat.');
    } catch (e) {
      console.error(e);
      toast(`Gagal membuat PDF: ${e?.message || e}`, 5000);
      renumber();
    }
  }

  async function runWord2Pdf() {
    for (const item of [...store.word2pdf]) {
      item.busy = true;
      setStatus(item, 'Membaca dokumen…'); setProg(item, null);
      try {
        await printDocx(item.file, msg => setStatus(item, escapeHtml(msg)));
        item.printed = true;
        setNote(item, 'Di dialog cetak, pilih Tujuan/Printer: "Simpan sebagai PDF" (Save as PDF), lalu klik Simpan.');
      } catch (e) {
        console.error(e);
        setStatus(item, `<span class="badge badge--err">Gagal: ${escapeHtml(e?.message || e)}</span>`);
      }
      item.busy = false;
      refresh(item);
    }
  }

  async function runPdf2Word() {
    const key = p2wMode();
    const todo = store.pdf2word.filter(i => !(i.out && i.out.key === key));
    const t0 = performance.now();
    for (const item of todo) {
      if (!store.pdf2word.includes(item)) continue;
      item.busy = true; setProg(item, 0); setNote(item, '');
      try {
        const res = await pdfToDocx(item.file, key, (msg, f) => { setStatus(item, escapeHtml(msg)); if (f != null) setProg(item, f); });
        item.out = { ...res, key, name: `${baseName(item.file.name)}.docx` };
      } catch (e) {
        console.error(e);
        setStatus(item, `<span class="badge badge--err">Gagal: ${escapeHtml(e?.message || e)}</span>`);
      }
      item.busy = false; setProg(item, null);
      if (item.out) refresh(item);
    }
    toast(`Selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} detik.`);
  }

  zipBtn.addEventListener('click', async () => {
    const files = {};
    for (const it of store.pdf2word.filter(i => i.out && i.out.key === p2wMode())) {
      let name = it.out.name, k = 1;
      while (files[name]) name = it.out.name.replace(/(\.\w+)$/, `-${++k}$1`);
      files[name] = [new Uint8Array(await it.out.blob.arrayBuffer()), { level: 0 }];
    }
    download(new Blob([zipSync(files)], { type: 'application/zip' }), 'apsersa-word.zip');
  });
  clearBtn.addEventListener('click', () => { [...items()].forEach(removeItem); });

  setupDrop(drop, addFiles);
  syncMode();
  return { addFiles };
}

// =====================================================================
// Gambar → PDF
// =====================================================================
async function embedImage(pdf, item) {
  const buf = await item.file.arrayBuffer();
  // JPEG & PNG disisipkan apa adanya (tanpa kompres ulang) bila orientasinya normal.
  if (item.ext === 'jpg' && jpegOrientation(buf) === 1) { try { return await pdf.embedJpg(buf); } catch {} }
  if (item.ext === 'png') { try { return await pdf.embedPng(buf); } catch {} }
  const bmp = await createImageBitmap(item.file);
  try {
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const alpha = item.ext !== 'jpg' && hasAlpha(bmp);
    const ctx = c.getContext('2d');
    if (!alpha) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(bmp, 0, 0);
    const blob = await canvasToBlob(c, alpha ? 'image/png' : 'image/jpeg', 0.92);
    freeCanvas(c);
    const b = await blob.arrayBuffer();
    return alpha ? pdf.embedPng(b) : pdf.embedJpg(b);
  } finally { bmp.close(); }
}

function placeImage(pdf, img, { page, margin, fit }) {
  const iw = img.width, ih = img.height;
  let pw, ph;
  if (page === 'fit') {
    // Ukuran halaman mengikuti rasio gambar; sisi terpanjang = sisi panjang A4.
    const k = 841.89 / Math.max(iw, ih);
    pw = iw * k + 2 * margin; ph = ih * k + 2 * margin;
  } else {
    [pw, ph] = PAGE[page];
    if (iw > ih) [pw, ph] = [ph, pw];
  }
  const aw = pw - 2 * margin, ah = ph - 2 * margin;
  // "contain": gambar diperbesar/diperkecil memenuhi area halaman.
  // "original": ukuran asli (96 DPI), hanya diperkecil bila tidak muat.
  let k = Math.min(aw / iw, ah / ih);
  if (page !== 'fit' && fit === 'original') k = Math.min(k, 0.75);
  const w = iw * k, h = ih * k;
  const p = pdf.addPage([pw, ph]);
  p.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
}

// =====================================================================
// Word (.docx) → PDF: dirender dengan docx-preview lalu dicetak
// lewat dialog cetak browser ("Simpan sebagai PDF") agar teks tetap
// tajam & bisa diseleksi.
// =====================================================================
async function printDocx(file, onStep) {
  const { renderAsync } = await import('docx-preview');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:1400px;border:0;';
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write('<!doctype html><html><head><meta charset="utf-8"><title></title></head><body></body></html>');
  doc.close();
  const title = baseName(file.name);
  doc.title = title;
  try {
    onStep('Menata halaman…');
    await renderAsync(await file.arrayBuffer(), doc.body, doc.head, {
      className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false,
      ignoreWidth: false, ignoreHeight: false, ignoreFonts: false,
      renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true,
      useBase64URL: true, experimental: true,
    });
    // docx-preview mengosongkan <head>; judul dipasang ulang (dipakai sebagai nama file PDF default)
    doc.title = title;
    const sec = doc.querySelector('section.docx');
    if (!sec) throw new Error('Dokumen kosong atau tidak bisa dibaca');
    const w = sec.style.width || '210mm';
    const h = sec.style.minHeight || sec.style.height || '297mm';
    const st = doc.createElement('style');
    st.textContent = `
      @page { size: ${w} ${h}; margin: 0; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      @media print {
        html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
        .docx-wrapper { background: none !important; padding: 0 !important; display: block !important; }
        .docx-wrapper > section.docx { box-shadow: none !important; margin: 0 !important; min-height: calc(${h} - 2px) !important; break-after: page; page-break-after: always; }
        .docx-wrapper > section.docx:last-child { break-after: auto; page-break-after: auto; }
      }`;
    doc.head.append(st);
    onStep('Menyiapkan cetak…');
    await doc.fonts?.ready;
    await Promise.all([...doc.images].map(i => i.decode?.().catch(() => {})));
    const oldTitle = document.title;
    document.title = title;
    frame.contentWindow.focus();
    frame.contentWindow.print();
    // print() memblokir hingga dialog ditutup di Chrome/Edge; beri jeda untuk browser lain.
    await new Promise(r => setTimeout(r, 800));
    document.title = oldTitle;
  } finally {
    setTimeout(() => frame.remove(), 1500);
  }
}

// =====================================================================
// PDF → Word (.docx)
//  - "text": teks disusun ulang menjadi paragraf yang bisa diedit
//  - "image": tiap halaman menjadi gambar (tampilan persis, tidak bisa diedit)
// =====================================================================
async function pdfToDocx(file, mode, onStep) {
  onStep('Memuat PDF…', 0.02);
  const [D, pdf] = await Promise.all([import('docx'), openPdf(new Uint8Array(await file.arrayBuffer()), { fontExtraProperties: mode === 'text' })]);
  try {
    const n = pdf.numPages;
    let note = '';
    if (mode === 'text') {
      const pages = [];
      let chars = 0;
      for (let p = 1; p <= n; p++) {
        onStep(`Membaca teks halaman ${p}/${n}…`, 0.05 + 0.75 * (p / n));
        const page = await pdf.getPage(p);
        const pg = await extractPage(page);
        chars += pg.chars;
        pages.push(pg);
        page.cleanup();
      }
      if (chars >= Math.max(20, n * 15)) {
        onStep('Menyusun dokumen Word…', 0.9);
        const doc = buildTextDocx(D, pages);
        return { blob: await D.Packer.toBlob(doc), note: 'Teks bisa diedit. Gambar, tabel kompleks & tata letak kolom mungkin tidak 100% sama — pakai mode "Tampilan persis" bila perlu.' };
      }
      note = 'PDF ini hasil scan / tanpa lapisan teks, jadi dibuat dalam mode "Tampilan persis" (halaman sebagai gambar).';
    }
    const sections = [];
    for (let p = 1; p <= n; p++) {
      onStep(`Merender halaman ${p}/${n}…`, 0.05 + 0.85 * (p / n));
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const canvas = await renderPage(page, 150 / 72);
      const jpg = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      freeCanvas(canvas); page.cleanup();
      const twW = Math.round(vp.width * 20), twH = Math.round(vp.height * 20);
      sections.push({
        properties: { page: { size: { width: twW, height: twH }, margin: { top: 0, right: 0, bottom: 0, left: 0, header: 0, footer: 0, gutter: 0 } } },
        children: [new D.Paragraph({
          spacing: { before: 0, after: 0, line: 240 },
          children: [new D.ImageRun({ type: 'jpg', data: new Uint8Array(await jpg.arrayBuffer()), transformation: { width: Math.floor(vp.width * 96 / 72 * 0.985), height: Math.floor(vp.height * 96 / 72 * 0.985) } })],
        })],
      });
    }
    onStep('Menyusun dokumen Word…', 0.95);
    const doc = new D.Document({ creator: 'Apsersa', sections });
    return { blob: await D.Packer.toBlob(doc), note: note || 'Tampilan sama persis dengan PDF; setiap halaman berupa gambar (teks tidak bisa diedit).' };
  } finally { pdf.loadingTask.destroy(); }
}

const FONT_MAP = [
  ['timesnewroman', 'Times New Roman'], ['times', 'Times New Roman'], ['arial', 'Arial'], ['helvetica', 'Arial'],
  ['calibri', 'Calibri'], ['cambria', 'Cambria'], ['georgia', 'Georgia'], ['verdana', 'Verdana'], ['tahoma', 'Tahoma'],
  ['garamond', 'Garamond'], ['bookantiqua', 'Book Antiqua'], ['bookman', 'Bookman Old Style'], ['segoe', 'Segoe UI'],
  ['couriernew', 'Courier New'], ['courier', 'Courier New'], ['consolas', 'Consolas'], ['trebuchet', 'Trebuchet MS'],
  ['centurygothic', 'Century Gothic'], ['century', 'Century'], ['roboto', 'Roboto'], ['opensans', 'Open Sans'],
  ['montserrat', 'Montserrat'], ['poppins', 'Poppins'], ['lato', 'Lato'], ['candara', 'Candara'], ['corbel', 'Corbel'],
  ['constantia', 'Constantia'], ['palatino', 'Palatino Linotype'], ['symbol', 'Symbol'], ['wingdings', 'Wingdings'],
];
function fontFamily(name, generic) {
  const n = name.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[\s_,-]/g, '');
  for (const [k, v] of FONT_MAP) if (n.includes(k)) return v;
  return generic === 'serif' ? 'Times New Roman' : generic === 'monospace' ? 'Courier New' : 'Calibri';
}

async function extractPage(page) {
  await page.getOperatorList(); // memastikan data font termuat (nama font → tebal/miring)
  const tc = await page.getTextContent();
  const [vx0, vy0, vx1, vy1] = page.view;
  const W = vx1 - vx0, H = vy1 - vy0;
  const fonts = new Map();
  const fontInfo = id => {
    if (fonts.has(id)) return fonts.get(id);
    let f = null;
    try { f = page.commonObjs.get(id); } catch {}
    const name = f?.name || '';
    const generic = tc.styles[id]?.fontFamily || '';
    const info = {
      family: fontFamily(name, generic),
      bold: !!f?.bold || !!f?.black || /bold|black|heavy|semibold|demi/i.test(name),
      italic: !!f?.italic || /italic|oblique/i.test(name),
    };
    fonts.set(id, info);
    return info;
  };
  const items = [];
  let chars = 0;
  for (const it of tc.items) {
    if (!('str' in it) || !it.str) continue;
    const t = it.transform;
    const size = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]) || 10;
    const f = fontInfo(it.fontName);
    items.push({ s: it.str, x: t[4] - vx0, y: t[5] - vy0, w: it.width, size, ...f });
    chars += it.str.trim().length;
  }
  // Kelompokkan menjadi baris
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    if (!it.s.trim() && !lines.length) continue;
    let L = null;
    for (let k = lines.length - 1; k >= Math.max(0, lines.length - 3); k--) {
      if (Math.abs(lines[k].y - it.y) < Math.min(lines[k].size, it.size) * 0.5) { L = lines[k]; break; }
    }
    if (L) { L.items.push(it); L.size = Math.max(L.size, it.size); }
    else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const L of lines) {
    L.items.sort((a, b) => a.x - b.x);
    L.x0 = L.items[0].x;
    L.x1 = Math.max(...L.items.map(i => i.x + i.w));
    L.text = L.items.map(i => i.s).join('');
    L.hasTab = L.items.some((it, i) => i && it.x - (L.items[i - 1].x + L.items[i - 1].w) > it.size * 2.5);
  }
  return { W, H, lines: lines.filter(L => L.text.trim()), chars };
}

const BULLET = /^\s*([•●▪■◦○\-–—*]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])\s/;

function buildTextDocx(D, pages) {
  // Ukuran huruf badan teks (paling sering muncul)
  const freq = new Map();
  for (const pg of pages) for (const L of pg.lines) { const k = Math.round(L.size * 2) / 2; freq.set(k, (freq.get(k) || 0) + L.text.length); }
  const body = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;

  const first = pages[0] || { W: 595.28, H: 841.89, lines: [] };
  const allX0 = pages.flatMap(p => p.lines.map(L => L.x0)).sort((a, b) => a - b);
  const allX1 = pages.flatMap(p => p.lines.map(L => L.x1)).sort((a, b) => a - b);
  const pick = (arr, q, d) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] : d);
  const left = Math.min(Math.max(pick(allX0, 0.1, 72), 18), first.W / 3);
  const right = Math.max(Math.min(pick(allX1, 0.9, first.W - 72), first.W - 18), first.W * 2 / 3);
  const topY = Math.max(...first.lines.slice(0, 1).map(L => L.y + L.size), first.H - 72);
  const marginTop = Math.min(Math.max(first.H - topY, 18), 108);

  const children = [];
  pages.forEach((pg, pi) => {
    const paras = [];
    let cur = null, prev = null;
    for (const L of pg.lines) {
      const gap = prev ? prev.y - L.y : 0;
      const lh = prev ? Math.max(prev.size, L.size) : L.size;
      const brk = !cur || gap > lh * 1.55 || gap < 0 || Math.abs(L.size - prev.size) > 1.2
        || prev.x1 < right - body * 5 || L.hasTab || prev.hasTab || BULLET.test(L.text)
        || Math.abs(L.x0 - prev.x0) > body * 3;
      if (brk) { cur = { lines: [L], before: prev ? Math.max(0, gap - lh * 1.2) : 0 }; paras.push(cur); }
      else cur.lines.push(L);
      prev = L;
    }
    if (!paras.length) { children.push(new D.Paragraph({ pageBreakBefore: pi > 0, children: [] })); return; }

    paras.forEach((P, k) => {
      const x0 = Math.min(...P.lines.map(L => L.x0)), x1 = Math.max(...P.lines.map(L => L.x1));
      const mid = (x0 + x1) / 2, pageMid = (left + right) / 2;
      let alignment = D.AlignmentType.LEFT;
      if (Math.abs(mid - pageMid) < body * 1.5 && x0 > left + body * 2) alignment = D.AlignmentType.CENTER;
      else if (Math.abs(x1 - right) < body && x0 > left + (right - left) * 0.35) alignment = D.AlignmentType.RIGHT;
      else if (P.lines.length > 1 && P.lines.slice(0, -1).every(L => L.x1 > right - body * 1.5)) alignment = D.AlignmentType.JUSTIFIED;
      const indentPt = alignment === D.AlignmentType.LEFT || alignment === D.AlignmentType.JUSTIFIED ? Math.max(0, x0 - left) : 0;

      const runs = [];
      let last = null;
      const push = (text, it) => {
        if (last && !last.tab && last.bold === it.bold && last.italic === it.italic && last.family === it.family && Math.abs(last.size - it.size) < 0.6) { last.text += text; return; }
        last = { text, bold: it.bold, italic: it.italic, family: it.family, size: it.size };
        runs.push(last);
      };
      P.lines.forEach((L, li) => {
        if (li) {
          const prevRun = runs[runs.length - 1];
          if (prevRun && /[A-Za-z]-$/.test(prevRun.text) && /^[a-z]/.test(L.text.trimStart())) prevRun.text = prevRun.text.slice(0, -1);
          else if (prevRun && !/\s$/.test(prevRun.text)) prevRun.text += ' ';
        }
        L.items.forEach((it, i) => {
          if (i) {
            const p = L.items[i - 1], g = it.x - (p.x + p.w);
            if (g > it.size * 2.5) { last = { tab: true, size: it.size }; runs.push(last); }
            else if (g > it.size * 0.18 && !/\s$/.test(p.s) && !/^\s/.test(it.s)) push(' ', it);
          }
          push(it.s, it);
        });
      });

      children.push(new D.Paragraph({
        alignment,
        pageBreakBefore: pi > 0 && k === 0,
        indent: indentPt > body ? { left: Math.round(indentPt * 20) } : undefined,
        spacing: { before: Math.round(Math.min(P.before, 40) * 20), after: 0, line: Math.round(Math.min(1.6, Math.max(1, avgLeading(P))) * 240) },
        children: runs.map(r => r.tab
          ? new D.TextRun({ children: [new D.Tab()], size: Math.round(r.size * 2) })
          : new D.TextRun({ text: r.text, bold: r.bold, italics: r.italic, font: r.family, size: Math.max(2, Math.round(r.size * 2)) })),
      }));
    });
  });

  return new D.Document({
    creator: 'Apsersa',
    styles: { default: { document: { run: { font: 'Calibri', size: Math.round(body * 2) } } } },
    sections: [{
      properties: { page: {
        size: { width: Math.round(first.W * 20), height: Math.round(first.H * 20) },
        margin: { top: Math.round(marginTop * 20), bottom: 1080, left: Math.round(left * 20), right: Math.round(Math.max(18, first.W - right) * 20) },
      } },
      children,
    }],
  });
}

function avgLeading(P) {
  if (P.lines.length < 2) return 1.15;
  let s = 0;
  for (let i = 1; i < P.lines.length; i++) s += (P.lines[i - 1].y - P.lines[i].y) / P.lines[i].size;
  return s / (P.lines.length - 1) / 1.17; // Word: 1.0 ≈ 1.17 × ukuran huruf
}
