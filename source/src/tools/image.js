import { $, $$, setupDrop, download, toast, fmtBytes, baseName, extOf, escapeHtml } from '../util.js';
import { zipSync } from 'fflate';

// Allowed conversions (input ext → output formats)
const ALLOWED = { jpg: ['webp', 'avif'], jpeg: ['webp', 'avif'], png: ['webp', 'avif'], webp: ['avif'], avif: ['webp'] };
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
const DEFAULT_Q = { webp: 82, avif: 62 };

export function initImage({ iso }) {
  const drop = $('#iDrop');
  const list = $('#iList');
  const summary = $('#iSummary');
  const startBtn = $('#iStart'), zipBtn = $('#iZip'), clearBtn = $('#iClear');
  const q = $('#iQuality'), qOut = $('#iQualityOut');
  const items = [];
  let seq = 0;
  let running = false;

  const opt = () => ({
    format: $('input[name=iFormat]:checked').value,
    quality: +q.value,
    lossless: $('#iLossless').checked,
    speed: +$('#iSpeed').value,
  });

  // ---------- worker pool ----------
  // One encoder per worker; run several workers in parallel (bounded by CPU cores & memory).
  const cores = navigator.hardwareConcurrency || 4;
  const poolSize = () => Math.max(1, Math.min(6, cores - 1));
  const pool = [];
  const waiters = new Map();
  function makeWorker() {
    const w = new Worker(new URL('../workers/image.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { waiters.get(data.id)?.(data); waiters.delete(data.id); };
    w.onerror = e => console.error('image worker', e);
    return w;
  }
  function getWorker(i) { return (pool[i] ||= makeWorker()); }

  // ---------- settings ----------
  function syncSettings() {
    const { format, lossless } = opt();
    $('#iSpeedField').hidden = format !== 'avif';
    q.disabled = lossless;
    $('#iFormatHelp').textContent = format === 'webp'
      ? 'Dari JPG, JPEG, PNG, dan AVIF. Didukung semua browser modern.'
      : 'Dari JPG, JPEG, PNG, dan WEBP. Ukuran paling kecil; encode lebih lambat.';
    items.forEach(refreshItemState);
    updateButtons();
  }
  $$('input[name=iFormat]').forEach(r => r.addEventListener('change', () => { q.value = DEFAULT_Q[opt().format]; qOut.textContent = q.value; syncSettings(); }));
  q.addEventListener('input', () => (qOut.textContent = q.value));
  $('#iLossless').addEventListener('change', syncSettings);

  // ---------- items ----------
  function inExt(file) { return MIME_EXT[file.type] || extOf(file.name); }

  function addFiles(files) {
    const ok = files.filter(f => ALLOWED[inExt(f)]);
    const rejected = files.length - ok.length;
    for (const file of ok) {
      const item = { id: ++seq, file, ext: inExt(file), thumb: URL.createObjectURL(file), out: null };
      item.el = row(item);
      list.append(item.el);
      items.push(item);
      refreshItemState(item);
    }
    if (rejected) toast(`${rejected} file dilewati (hanya JPG, JPEG, PNG, WEBP, AVIF).`);
    if (ok.length) drop.classList.add('drop--compact');
    updateButtons();
  }

  function row(item) {
    const li = document.createElement('li');
    li.className = 'fitem';
    li.innerHTML = `
      <img class="fitem__thumb" alt="" src="${item.thumb}" loading="lazy" decoding="async" />
      <div style="min-width:0">
        <div class="fitem__name">${escapeHtml(item.file.name)}</div>
        <div class="fitem__meta"><span class="badge">${item.ext.toUpperCase()}</span><span>${fmtBytes(item.file.size)}</span><span class="st"></span></div>
        <div class="bar bar--ind" hidden><div class="bar__fill"></div></div>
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

  function convertible(item) { return ALLOWED[item.ext].includes(opt().format); }

  function setStatus(item, html) { item.el.querySelector('.st').innerHTML = html; }
  function refreshItemState(item) {
    if (item.busy) return;
    const { format } = opt();
    if (item.out && item.out.format === format && item.out.key === settingsKey()) return renderDone(item);
    item.el.querySelector('[data-act=dl]').hidden = true;
    if (!convertible(item)) setStatus(item, `<span class="badge badge--warn">Lewati · sudah ${format.toUpperCase()}</span>`);
    else setStatus(item, `→ <span class="badge">${format.toUpperCase()}</span>`);
  }
  function renderDone(item) {
    const { blob, format } = item.out;
    const saved = 1 - blob.size / item.file.size;
    const cls = saved >= 0 ? 'badge--ok' : 'badge--warn';
    setStatus(item, `→ <span class="badge">${format.toUpperCase()}</span><b>${fmtBytes(blob.size)}</b><span class="badge ${cls}">${saved >= 0 ? '−' : '+'}${Math.abs(Math.round(saved * 100))}%</span>`);
    item.el.querySelector('[data-act=dl]').hidden = false;
  }

  function removeItem(item) {
    items.splice(items.indexOf(item), 1);
    URL.revokeObjectURL(item.thumb);
    item.el.remove();
    if (!items.length) drop.classList.remove('drop--compact');
    updateSummary();
    updateButtons();
  }

  const settingsKey = () => { const o = opt(); return `${o.format}|${o.lossless ? 'L' : o.quality}|${o.format === 'avif' ? o.speed : ''}`; };

  function updateButtons() {
    const todo = items.filter(i => convertible(i) && !(i.out && i.out.key === settingsKey()));
    startBtn.disabled = running || !todo.length;
    startBtn.lastChild.textContent = todo.length ? `Konversi ${todo.length} gambar` : 'Konversi';
    zipBtn.disabled = running || !items.some(i => i.out && i.out.key === settingsKey());
    clearBtn.disabled = running || !items.length;
  }

  function updateSummary() {
    const done = items.filter(i => i.out && i.out.key === settingsKey());
    if (!done.length) { summary.hidden = true; return; }
    const a = done.reduce((s, i) => s + i.file.size, 0), b = done.reduce((s, i) => s + i.out.blob.size, 0);
    summary.hidden = false;
    summary.innerHTML = `<span><svg class="ic" style="vertical-align:-3px;color:var(--ok)"><use href="#i-check"/></svg> ${done.length} gambar selesai</span>
      <span>Total <b>${fmtBytes(a)}</b> → <b>${fmtBytes(b)}</b></span>
      <span>Hemat <b>${Math.max(0, Math.round((1 - b / a) * 100))}%</b></span>`;
  }

  // ---------- conversion ----------
  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true; updateButtons();
    const o = opt();
    const key = settingsKey();
    const todo = items.filter(i => convertible(i) && !(i.out && i.out.key === key));
    todo.forEach(i => { setStatus(i, 'Menunggu…'); });
    let next = 0;
    const t0 = performance.now();
    const lane = async idx => {
      while (next < todo.length) {
        const item = todo[next++];
        if (!items.includes(item)) continue;
        item.busy = true;
        const bar = item.el.querySelector('.bar');
        bar.hidden = false;
        setStatus(item, `Mengonversi ke ${o.format.toUpperCase()}…`);
        const res = await new Promise(resolve => {
          waiters.set(item.id, resolve);
          getWorker(idx).postMessage({ id: item.id, file: item.file, ...o, quality: o.quality });
        });
        item.busy = false;
        bar.hidden = true;
        if (!res.ok) { setStatus(item, `<span class="badge badge--err">Gagal: ${escapeHtml(res.message)}</span>`); continue; }
        const blob = new Blob([res.buf], { type: `image/${o.format}` });
        item.out = { blob, format: o.format, key, name: `${baseName(item.file.name)}.${o.format}` };
        renderDone(item);
        updateSummary();
      }
    };
    await Promise.all(Array.from({ length: Math.min(poolSize(), todo.length) }, (_, i) => lane(i)));
    running = false;
    updateButtons();
    toast(`Selesai dalam ${((performance.now() - t0) / 1000).toFixed(1)} detik.`);
  });

  zipBtn.addEventListener('click', async () => {
    const key = settingsKey();
    const files = {};
    for (const it of items.filter(i => i.out && i.out.key === key)) {
      let name = it.out.name, k = 1;
      while (files[name]) name = it.out.name.replace(/(\.\w+)$/, `-${++k}$1`);
      files[name] = [new Uint8Array(await it.out.blob.arrayBuffer()), { level: 0 }];
    }
    download(new Blob([zipSync(files)], { type: 'application/zip' }), `apsersa-${opt().format}.zip`);
  });

  clearBtn.addEventListener('click', () => [...items].forEach(removeItem));

  syncSettings();
  setupDrop(drop, addFiles);
  return { addFiles };
}
