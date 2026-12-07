import { $, $$, setupDrop, download, toast, fmtBytes, baseName, escapeHtml } from '../util.js';
import { zipSync } from 'fflate';
import { loadModel, predictMask, getBackend } from './rmbg.js';

const STAGES = { model: 'Memuat model AI', init: 'Menyiapkan mesin AI', infer: 'Mendeteksi objek', refine: 'Menyempurnakan tepi HD', compose: 'Menyusun hasil resolusi penuh', encode: 'Menyimpan PNG' };

export function initBg({ iso }) {
  const drop = $('#bgDrop');
  const list = $('#bgResults');
  const zipBtn = $('#bgZip');
  const clearBtn = $('#bgClear');
  const engineNote = $('#bgEngine');
  const items = []; // {id, file, srcUrl, result:{blob,url,width,height}, el}
  const queue = [];
  let busy = false;
  let worker = null;
  let seq = 0;
  const pending = new Map();

  const opt = () => ({
    refine: +$('input[name=bgRefine]:checked').value,
    fill: $('input[name=bgFill]:checked').value,
    color: $('#bgColor').value,
    format: $('input[name=bgFormat]:checked').value,
  });

  // --- settings UI
  $$('input[name=bgFill]').forEach(r => r.addEventListener('change', () => { $('#bgColorRow').hidden = opt().fill !== 'color'; refreshPreviews(); }));
  $('#bgColor').addEventListener('input', refreshPreviews);
  $$('.swatches button').forEach(b => b.addEventListener('click', () => { $('#bgColor').value = b.dataset.c; refreshPreviews(); }));

  function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('../workers/bg.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        const cur = items.find(i => i.id === current);
        if (cur) setBusy(cur, STAGES[data.stage] + '…', data.p, true);
      } else if (data.type === 'done' || data.type === 'error') {
        pending.get(data.id)?.(data);
        pending.delete(data.id);
      }
    };
    worker.onerror = e => { console.error(e); toast('Worker gagal dimuat: ' + (e.message || 'cek konsol')); };
    return worker;
  }

  let current = null;
  async function runOne(item) {
    current = item.id;
    const t0 = performance.now();
    await loadModel({
      iso, forceCpu: new URLSearchParams(location.search).has('cpu'),
      onProgress: p => { setBusy(item, `${STAGES.model} · ${Math.round(p * 100)}%`, p, true); engineNote.textContent = `Memuat model AI… ${Math.round(p * 100)}%`; },
      onStage: () => setBusy(item, STAGES.init + '…', 0, false),
    });
    engineNote.textContent = `Model siap · berjalan di ${getBackend()}.`;
    setBusy(item, STAGES.infer + '…', 0.2, true);
    const bitmap = await createImageBitmap(item.file);
    const mask = await predictMask(bitmap);
    const res = await new Promise(resolve => {
      pending.set(item.id, resolve);
      getWorker().postMessage({ id: item.id, bitmap, mask, refine: item.refine }, [bitmap, mask.buffer]);
    });
    if (res.type === 'done') res.ms = performance.now() - t0;
    return res;
  }

  async function pump() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const item = queue.shift();
      if (!items.includes(item)) continue;
      setBusy(item, 'Menunggu mesin AI…', 0, true);
      let res;
      try { res = await runOne(item); } catch (e) { res = { type: 'error', message: e.message }; }
      if (!items.includes(item)) continue;
      if (res.type === 'error') { setError(item, res.message); continue; }
      item.result = { blob: res.blob, url: URL.createObjectURL(res.blob), width: res.width, height: res.height, ms: res.ms };
      renderResult(item);
    }
    busy = false;
    current = null;
    updateButtons();
  }

  function addFiles(files) {
    const imgs = files.filter(f => /^image\/(png|jpe?g|webp|avif)$/.test(f.type) || /\.(png|jpe?g|webp|avif)$/i.test(f.name));
    if (!imgs.length) return toast('Format tidak didukung. Gunakan JPG, PNG, WEBP, atau AVIF.');
    const { refine } = opt();
    for (const file of imgs) {
      const item = { id: ++seq, file, refine, srcUrl: URL.createObjectURL(file) };
      item.el = card(item);
      list.prepend(item.el);
      items.push(item);
      queue.push(item);
    }
    drop.classList.add('drop--compact');
    updateButtons();
    pump();
  }

  function card(item) {
    const el = document.createElement('article');
    el.className = 'card rcard';
    el.innerHTML = `
      <div class="rcard__stage">
        <img class="after" alt="Hasil tanpa background: ${escapeHtml(item.file.name)}" hidden />
        <img class="before" alt="Foto asli" src="${item.srcUrl}" />
        <span class="rcard__tag rcard__tag--l" hidden>Asli</span><span class="rcard__tag rcard__tag--r" hidden>Hasil</span>
        <div class="rcard__handle" hidden></div>
        <input class="rcard__range" type="range" min="0" max="100" value="50" aria-label="Geser untuk membandingkan asli dan hasil" hidden />
        <div class="rcard__busy"><div><div class="spinner"></div><span class="busy__label">Mengantre…</span><div class="bar" style="width:100%"><div class="bar__fill"></div></div></div></div>
      </div>
      <div class="rcard__foot">
        <div style="min-width:0">
          <div class="rcard__name">${escapeHtml(item.file.name)}</div>
          <div class="rcard__meta">${fmtBytes(item.file.size)}</div>
        </div>
        <div class="rcard__actions">
          <button class="btn btn--text btn--sm" data-act="retry" type="button" hidden>Proses ulang</button>
          <button class="iconbtn" data-act="remove" type="button" aria-label="Hapus"><svg class="ic"><use href="#i-x"/></svg></button>
          <button class="btn btn--sm" data-act="dl" type="button" disabled><svg class="ic"><use href="#i-download"/></svg>Unduh</button>
        </div>
      </div>`;
    const before = el.querySelector('.before');
    before.onload = () => el.querySelector('.rcard__stage').style.setProperty('--ar', `${before.naturalWidth}/${before.naturalHeight}`);
    el.querySelector('.rcard__stage').style.setProperty('--pos', '100%');
    const range = el.querySelector('.rcard__range');
    range.addEventListener('input', () => el.querySelector('.rcard__stage').style.setProperty('--pos', range.value + '%'));
    el.addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'dl') downloadItem(item);
      else if (act === 'remove') removeItem(item);
      else if (act === 'retry') { item.refine = opt().refine; resetCard(item); queue.push(item); pump(); }
    });
    return el;
  }

  function setBusy(item, label, p, determinate) {
    const b = item.el.querySelector('.rcard__busy');
    b.hidden = false;
    b.querySelector('.busy__label').textContent = label;
    const bar = b.querySelector('.bar');
    bar.classList.toggle('bar--ind', !determinate);
    bar.querySelector('.bar__fill').style.width = `${Math.round((p || 0) * 100)}%`;
  }
  function setError(item, msg) {
    const b = item.el.querySelector('.rcard__busy');
    b.innerHTML = `<div><svg class="ic" style="color:var(--err);width:26px;height:26px"><use href="#i-alert"/></svg><span>Gagal: ${escapeHtml(msg)}</span></div>`;
    item.el.querySelector('[data-act=retry]').hidden = false;
  }
  function resetCard(item) {
    const fresh = card(item);
    item.el.replaceWith(fresh); item.el = fresh;
    if (item.result) { URL.revokeObjectURL(item.result.url); item.result = null; }
  }

  function renderResult(item) {
    const el = item.el;
    el.querySelector('.rcard__busy').hidden = true;
    const after = el.querySelector('.after');
    after.src = item.result.url; after.hidden = false;
    el.querySelector('.rcard__stage').style.setProperty('--pos', '50%');
    ['.rcard__handle', '.rcard__range', '.rcard__tag--l', '.rcard__tag--r'].forEach(s => (el.querySelector(s).hidden = false));
    el.querySelector('[data-act=dl]').disabled = false;
    el.querySelector('[data-act=retry]').hidden = false;
    el.querySelector('.rcard__meta').textContent = `${item.result.width}×${item.result.height}px · ${fmtBytes(item.result.blob.size)} PNG · ${(item.result.ms / 1000).toFixed(1)} dtk`;
    applyFill(item);
  }

  function applyFill(item) {
    const { fill, color } = opt();
    const stage = item.el.querySelector('.rcard__stage');
    stage.style.backgroundColor = fill === 'color' ? color : '';
    stage.style.backgroundImage = fill === 'color' ? 'none' : '';
  }
  function refreshPreviews() { items.filter(i => i.result).forEach(applyFill); }

  async function exportBlob(item) {
    const { fill, color, format } = opt();
    if (fill === 'transparent' && format === 'png') return item.result.blob;
    const bmp = await createImageBitmap(item.result.blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const x = c.getContext('2d');
    if (fill === 'color') { x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); }
    x.drawImage(bmp, 0, 0);
    bmp.close();
    return c.convertToBlob(format === 'webp' ? { type: 'image/webp', quality: 0.95 } : { type: 'image/png' });
  }
  const outName = item => `${baseName(item.file.name)}-tanpa-bg.${opt().format}`;

  async function downloadItem(item) {
    if (!item.result) return;
    download(await exportBlob(item), outName(item));
  }

  function removeItem(item) {
    const i = items.indexOf(item);
    if (i >= 0) items.splice(i, 1);
    URL.revokeObjectURL(item.srcUrl);
    if (item.result) URL.revokeObjectURL(item.result.url);
    item.el.remove();
    if (!items.length) drop.classList.remove('drop--compact');
    updateButtons();
  }

  function updateButtons() {
    zipBtn.disabled = !items.some(i => i.result) || busy;
    clearBtn.disabled = !items.length;
  }

  zipBtn.addEventListener('click', async () => {
    zipBtn.disabled = true;
    const files = {};
    const used = new Set();
    for (const it of items.filter(i => i.result)) {
      let name = outName(it), k = 1;
      while (used.has(name)) name = outName(it).replace(/(\.\w+)$/, `-${++k}$1`);
      used.add(name);
      files[name] = [new Uint8Array(await (await exportBlob(it)).arrayBuffer()), { level: 0 }];
    }
    download(new Blob([zipSync(files)], { type: 'application/zip' }), 'apsersa-tanpa-background.zip');
    updateButtons();
  });
  clearBtn.addEventListener('click', () => { [...items].forEach(removeItem); queue.length = 0; });

  // Model AI tidak disertakan di repo GitHub (> 100 MB) — beri petunjuk bila belum diunduh.
  fetch(new URL('models/rmbg-1.4.onnx', document.baseURI), { method: 'HEAD' })
    .then(r => { if (!r.ok) showModelMissing(); })
    .catch(() => {});
  function showModelMissing() {
    const panel = $('#panel-bg');
    if (panel.querySelector('.banner')) return;
    const b = document.createElement('div');
    b.className = 'banner';
    b.style.marginTop = '0';
    b.style.marginBottom = '20px';
    b.innerHTML = `<svg class="ic"><use href="#i-alert"/></svg><div><strong>Model AI belum terpasang.</strong> Jalankan <code>Unduh-Model.bat</code> (Windows) atau <code>./unduh-model.sh</code> (macOS/Linux) di folder Apsersa — sekali saja, ± 168 MB, butuh internet. Setelah itu muat ulang halaman ini. Fitur lain tetap bisa dipakai tanpa model.</div>`;
    panel.querySelector('.grid').before(b);
    engineNote.textContent = 'Model belum terpasang — jalankan Unduh-Model.bat.';
  }

  setupDrop(drop, addFiles);
  return { addFiles };
}
