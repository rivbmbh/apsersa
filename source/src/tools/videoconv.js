import { $, $$, setupDrop, download, toast, fmtBytes, fmtTime, baseName, extOf, escapeHtml } from '../util.js';
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, canEncodeAudio, canEncodeVideo, QUALITY_VERY_HIGH, QUALITY_HIGH, QUALITY_MEDIUM } from 'mediabunny';
import { getFF, killFF, currentFF, ffKindName, ffThreads } from '../lib/ffmpeg.js';

const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'wmv', 'asf', 'flv', '3gp', '3g2', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', 'vob', 'ogv', 'divx', 'f4v'];
const Q = {
  high: { label: 'Tinggi', mb: QUALITY_VERY_HIGH, crf: 18, wmvQ: 2, abr: 192 },
  med: { label: 'Seimbang', mb: QUALITY_HIGH, crf: 23, wmvQ: 4, abr: 160 },
  low: { label: 'Hemat', mb: QUALITY_MEDIUM, crf: 28, wmvQ: 7, abr: 128 },
};
const EVEN = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

export function initVideoConv({ iso }) {
  const drop = $('#vcDrop'), list = $('#vcList');
  const startBtn = $('#vcStart'), cancelBtn = $('#vcCancel'), clearBtn = $('#vcClear');
  const items = [];
  let seq = 0, running = false, cancelCurrent = null, cancelled = false;

  const opt = () => ({ format: $('input[name=vcFormat]:checked').value, quality: $('#vcQuality').value });
  const key = () => { const o = opt(); return `${o.format}|${o.quality}`; };

  function syncSettings() {
    const { format } = opt();
    $('#vcFormatHelp').innerHTML = format === 'mp4'
      ? 'H.264 + AAC — bisa diputar di semua HP, TV, WhatsApp, YouTube. Bila video sudah H.264/AAC, cukup <b>dikemas ulang tanpa encode</b> (instan &amp; kualitas 100% sama).'
      : 'WMV (Windows Media Video 8 + WMA) — untuk Windows Media Player, PowerPoint lama, dan perangkat lama. Selalu di-encode ulang (lebih lambat).';
    items.forEach(refresh);
    updateButtons();
  }
  $$('input[name=vcFormat]').forEach(r => r.addEventListener('change', syncSettings));
  $('#vcQuality').addEventListener('change', syncSettings);

  // ---------- list ----------
  function addFiles(files) {
    const ok = files.filter(f => f.type.startsWith('video/') || VIDEO_EXT.includes(extOf(f.name)));
    for (const file of ok) {
      const item = { id: ++seq, file, ext: extOf(file.name) || 'video', out: null };
      item.el = row(item);
      list.append(item.el);
      items.push(item);
      refresh(item);
      thumbnail(file).then(url => { if (url) { const t = item.el.querySelector('.fitem__thumb'); t.outerHTML = `<img class="fitem__thumb" alt="" src="${url}" />`; } });
    }
    if (files.length > ok.length) toast(`${files.length - ok.length} file dilewati (bukan video).`);
    if (ok.length) drop.classList.add('drop--compact');
    updateButtons();
  }

  function row(item) {
    const li = document.createElement('li');
    li.className = 'fitem';
    li.innerHTML = `<span class="fitem__thumb fitem__thumb--icon" aria-hidden="true"><svg class="ic"><use href="#i-film"/></svg></span>
      <div style="min-width:0">
        <div class="fitem__name">${escapeHtml(item.file.name)}</div>
        <div class="fitem__meta"><span class="badge">${escapeHtml(item.ext.toUpperCase())}</span><span>${fmtBytes(item.file.size)}</span><span class="st"></span></div>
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
    bar.hidden = frac === undefined;
    bar.classList.toggle('bar--ind', frac === null);
    if (frac != null) bar.firstElementChild.style.width = `${Math.round(frac * 100)}%`;
  }

  function refresh(item) {
    if (item.busy) return;
    const dl = item.el.querySelector('[data-act=dl]');
    if (item.out && item.out.key === key()) {
      dl.hidden = false;
      setStatus(item, `→ <span class="badge">${item.out.ext.toUpperCase()}</span><b>${fmtBytes(item.out.blob.size)}</b><span class="badge badge--ok">Selesai</span>`);
      setNote(item, item.out.note);
      return;
    }
    dl.hidden = true; setNote(item, '');
    setStatus(item, `→ <span class="badge">${opt().format.toUpperCase()}</span>`);
  }

  function removeItem(item) {
    items.splice(items.indexOf(item), 1);
    const img = item.el.querySelector('img'); if (img) URL.revokeObjectURL(img.src);
    item.el.remove();
    if (!items.length) drop.classList.remove('drop--compact');
    updateButtons();
  }

  function updateButtons() {
    const todo = items.filter(i => !(i.out && i.out.key === key())).length;
    startBtn.disabled = running || !todo;
    startBtn.lastChild.textContent = todo ? `Ubah ${todo} video ke ${opt().format.toUpperCase()}` : 'Ubah format';
    startBtn.hidden = running;
    cancelBtn.hidden = !running;
    clearBtn.disabled = running || !items.length;
  }

  // ---------- run ----------
  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true; cancelled = false; updateButtons();
    const o = opt(), k = key();
    const todo = items.filter(i => !(i.out && i.out.key === k));
    todo.forEach(i => setStatus(i, 'Menunggu…'));
    for (const item of todo) {
      if (cancelled) { refresh(item); continue; }
      if (!items.includes(item)) continue;
      item.busy = true; setProg(item, null); setNote(item, '');
      const t0 = performance.now();
      const onProg = (label, frac) => {
        if (frac != null && frac > 0.02) {
          const el = (performance.now() - t0) / 1000;
          label += ` · ${Math.floor(frac * 100)}% · sisa ± ${fmtTime(el / frac - el)}`;
        }
        setStatus(item, escapeHtml(label)); setProg(item, frac);
      };
      try {
        const res = o.format === 'mp4' ? await toMp4(item.file, o.quality, onProg) : await toWmv(item.file, o.quality, onProg);
        const sameExt = extOf(item.file.name) === o.format;
        item.out = { ...res, key: k, ext: o.format, name: `${baseName(item.file.name)}${sameExt ? '-konversi' : ''}.${o.format}`,
          note: `${res.note} · selesai dalam ${fmtTime((performance.now() - t0) / 1000)}` };
      } catch (e) {
        if (cancelled) setStatus(item, '<span class="badge badge--warn">Dibatalkan</span>');
        else { console.error(e); setStatus(item, `<span class="badge badge--err">Gagal: ${escapeHtml(e?.message || e)}</span>`); }
      }
      item.busy = false; setProg(item, undefined);
      if (item.out?.key === k) refresh(item);
    }
    running = false; cancelCurrent = null; updateButtons();
    if (!cancelled) toast('Konversi video selesai.');
  });

  cancelBtn.addEventListener('click', () => { cancelled = true; cancelCurrent?.(); });
  clearBtn.addEventListener('click', () => [...items].forEach(removeItem));

  // ---------- ke MP4 ----------
  async function toMp4(file, quality, onProg) {
    const q = Q[quality];
    onProg('Membaca video…', null);
    // 1) Jalur cepat: Mediabunny + WebCodecs (GPU). Stream H.264/AAC disalin tanpa encode ulang.
    const fast = await tryMediabunny(file, q, onProg);
    if (fast) return fast;
    // 2) Cadangan: ffmpeg (AVI, WMV, FLV, MPEG, codec yang tidak didukung browser, dll.)
    return ffmpegConvert(file, 'mp4', q, onProg);
  }

  async function tryMediabunny(file, q, onProg) {
    let input;
    try {
      input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      const vt = await input.getPrimaryVideoTrack();
      if (!vt) return null;
      const at = await input.getPrimaryAudioTrack();
      const vCopy = vt.codec === 'avc';
      const aCopy = !at || at.codec === 'aac' || at.codec === 'mp3';
      if (!vCopy && !(await vt.canDecode())) return null;
      if (!vCopy && !(await canEncodeVideo('avc', { width: vt.displayWidth, height: vt.displayHeight }))) return null;
      if (!aCopy && (!(await at.canDecode()) || !(await canEncodeAudio('aac')))) return null;
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conv = await Conversion.init({
        input, output,
        video: { codec: 'avc', bitrate: q.mb, hardwareAcceleration: 'no-preference', keyFrameInterval: 2 },
        audio: at ? (aCopy ? {} : { codec: 'aac', bitrate: q.abr * 1000 }) : { discard: true },
      });
      // Jangan diam-diam membuang track (mis. audio yang tidak bisa dibaca) — serahkan ke ffmpeg.
      if (!conv.isValid || conv.discardedTracks.some(d => d.reason !== 'discarded_by_user')) return null;
      const copied = vCopy && aCopy;
      cancelCurrent = () => conv.cancel();
      conv.onProgress = p => onProg(copied ? 'Mengemas ulang ke MP4 (tanpa encode)…' : 'Meng-encode ke H.264 (GPU)…', p);
      await conv.execute();
      const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
      return { blob, note: copied ? 'Dikemas ulang tanpa encode — kualitas 100% sama dengan aslinya' : `H.264/AAC · kualitas ${q.label} · GPU (WebCodecs)` };
    } catch (e) {
      if (cancelled) throw e;
      console.warn('mediabunny → ffmpeg', e);
      return null;
    } finally { input?.dispose?.(); }
  }

  // ---------- ke WMV ----------
  function toWmv(file, quality, onProg) { return ffmpegConvert(file, 'wmv', Q[quality], onProg); }

  // ---------- ffmpeg ----------
  async function ffmpegConvert(file, format, q, onProg) {
    let duration = 0;
    const log = [];
    const tre = /time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/;
    let label = '';
    const onLog = ({ message }) => {
      log.push(message); if (log.length > 400) log.shift();
      const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message);
      if (d && !duration) duration = +d[1] * 3600 + +d[2] * 60 + +d[3];
      const m = tre.exec(message);
      if (m && label && duration) onProg(label, Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duration));
    };
    onProg('Memuat mesin ffmpeg… (pertama kali bisa ±15 dtk)', null);
    const f = await getFF(iso, onLog);
    cancelCurrent = () => killFF();
    const out = `/tmp/out.${format}`;
    try {
      try { await f.createDir('/in'); } catch {}
      await f.mount('WORKERFS', { files: [file] }, '/in');
      const src = '/in/' + file.name;

      // Baca info stream (ffmpeg -i tanpa output → keluar dengan kode ≠ 0, itu normal)
      log.length = 0;
      await f.exec(['-hide_banner', '-i', src]);
      const info = log.join('\n');
      if (!/Stream #\d+:\d+.*Video:/.test(info)) throw new Error('Tidak ada track video / format tidak dikenali');
      const vcodec = /Video:\s*(\w+)/.exec(info)?.[1] || '';
      const acodec = /Audio:\s*(\w+)/.exec(info)?.[1] || '';
      const map = ['-map', '0:v:0', '-map', '0:a:0?'];

      if (format === 'mp4' && vcodec === 'h264' && (!acodec || acodec === 'aac' || acodec === 'mp3')) {
        label = 'Mengemas ulang ke MP4 (tanpa encode)…';
        const rc = await f.exec(['-y', '-i', src, ...map, '-c', 'copy', out]);
        if (rc === 0) return { blob: await readOut(f, out, 'video/mp4'), note: 'Dikemas ulang tanpa encode — kualitas 100% sama dengan aslinya' };
      }

      const threads = ffThreads();
      let args;
      if (format === 'mp4') {
        label = 'Meng-encode ke H.264 (x264)…';
        args = ['-y', '-i', src, ...map, '-vf', EVEN, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q.crf), '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', `${q.abr}k`, '-ac', '2', '-threads', threads, out];
      } else {
        label = 'Meng-encode ke WMV…';
        args = ['-y', '-i', src, ...map, '-vf', EVEN, '-c:v', 'wmv2', '-q:v', String(q.wmvQ), '-pix_fmt', 'yuv420p',
          '-c:a', 'wmav2', '-b:a', `${q.abr}k`, '-ac', '2', '-ar', '44100', '-threads', threads, out];
      }
      onProg(label, duration ? 0 : null);
      if (await f.exec(args) !== 0) { console.error(log.slice(-15).join('\n')); throw new Error('ffmpeg gagal — ' + log.slice(-2).join(' ')); }
      const type = format === 'mp4' ? 'video/mp4' : 'video/x-ms-wmv';
      const what = format === 'mp4' ? 'H.264/AAC · x264' : 'WMV2/WMA2';
      return { blob: await readOut(f, out, type), note: `${what} · kualitas ${q.label} · ffmpeg ${ffKindName()}` };
    } finally {
      const cur = currentFF();
      if (cur) { try { await cur.unmount('/in'); } catch {} try { await cur.deleteFile(out); } catch {} }
    }
  }

  async function readOut(f, path, type) {
    const data = await f.readFile(path);
    return new Blob([data.buffer], { type });
  }

  syncSettings();
  setupDrop(drop, addFiles);
  return { addFiles };
}

/** Thumbnail kecil dari detik ke-1 (hanya untuk format yang bisa diputar browser). */
function thumbnail(file) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = res => { if (done) return; done = true; URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(res); };
    setTimeout(() => finish(null), 6000);
    v.muted = true; v.preload = 'metadata'; v.playsInline = true;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
    v.onseeked = () => {
      try {
        const s = 104 / Math.max(v.videoWidth, v.videoHeight, 1);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * s)); c.height = Math.max(1, Math.round(v.videoHeight * s));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => finish(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.8);
      } catch { finish(null); }
    };
    v.onerror = () => finish(null);
    v.src = url;
  });
}
