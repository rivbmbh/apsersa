import { $, $$, setupDrop, toast, fmtBytes, fmtTime, fmtKbps, baseName, escapeHtml } from '../util.js';
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, canEncodeAudio, canEncodeVideo } from 'mediabunny';
import { getFF, killFF, currentFF, ffKindName } from '../lib/ffmpeg.js';

const MB = 1024 * 1024;
const SAFETY = 0.965;          // keep ~3.5% headroom for container overhead & rate-control drift
const RES_STEPS = [2160, 1440, 1080, 720, 540, 480, 360];

export function initVideo({ iso }) {
  const drop = $('#vDrop');
  const els = {
    info: $('#vInfo'), name: $('#vName'), stats: $('#vStats'), remove: $('#vRemove'),
    target: $('#vTarget'), presets: $('#vPresets'), targetHelp: $('#vTargetHelp'),
    res: $('#vRes'), audio: $('#vAudio'), start: $('#vStart'),
    quality: $('#vQuality'), bitrate: $('#vBitrate'), outRes: $('#vOutRes'), meter: $('#vMeter'), verdict: $('#vVerdict'),
    out: $('#vOut'), prog: $('#vProg'), progLabel: $('#vProgLabel'), progPct: $('#vProgPct'), progSub: $('#vProgSub'), bar: $('#vBar'), cancel: $('#vCancel'),
    result: $('#vResult'), player: $('#vPlayer'), resSize: $('#vResSize'), resFrom: $('#vResFrom'), resMeta: $('#vResMeta'), dl: $('#vDownload'),
  };
  const x264Radio = $('input[name=vMode][value=x264]');

  let meta = null;     // {file, duration, width, height, fps, bitrate, vcodec, acodec, hasAudio, canParse}
  let job = null;      // {cancel()}
  let resultUrl = null;

  const mode = () => $('input[name=vMode]:checked').value;

  // ---------- planning ----------
  function plan() {
    if (!meta) return null;
    const targetBytes = Math.max(0.1, parseFloat(els.target.value) || 0) * MB;
    const audioBps = meta.hasAudio ? (+els.audio.value) * 1000 : 0;
    let videoBps = (targetBytes * 8 * SAFETY) / meta.duration - audioBps;
    const srcVideoBps = meta.bitrate ? Math.max(0, meta.bitrate - (meta.hasAudio ? 128e3 : 0)) : Infinity;
    let capped = false;
    if (videoBps > srcVideoBps) { videoBps = srcVideoBps; capped = true; }
    const shortSide = Math.min(meta.width, meta.height);
    const fps = meta.fps || 30;
    const minBpp = mode() === 'x264' ? 0.045 : 0.06; // x264 2-pass is more efficient than HW encoders
    let outShort = shortSide;
    const sel = els.res.value;
    if (sel === 'auto') {
      const cands = [shortSide, ...RES_STEPS.filter(r => r < shortSide)];
      outShort = cands.find(s => videoBps / (pixels(s) * fps) >= minBpp) || cands[cands.length - 1];
    } else if (sel !== '0') {
      outShort = Math.min(shortSide, +sel);
    }
    const [ow, oh] = dims(outShort);
    videoBps = Math.max(1, Math.round(videoBps));
    const bpp = videoBps / (ow * oh * fps);
    return { targetBytes, audioBps, videoBps, capped, outW: ow, outH: oh, bpp, tooSmall: videoBps < 50e3 };

    function pixels(s) { const [w, h] = dims(s); return w * h; }
    function dims(s) {
      const k = s / shortSide;
      const even = v => Math.max(2, Math.round(v / 2) * 2);
      return [even(meta.width * k), even(meta.height * k)];
    }
  }

  function renderPlan() {
    const p = plan();
    if (!p) { els.quality.hidden = true; els.start.disabled = true; return; }
    els.quality.hidden = false;
    els.bitrate.textContent = fmtKbps(p.videoBps);
    els.outRes.textContent = `${p.outW}×${p.outH}`;
    let level, label, color;
    if (p.tooSmall) { level = 0.05; label = 'Target terlalu kecil untuk durasi video ini.'; color = 'var(--err)'; }
    else if (p.capped) { level = 1; label = 'Kualitas asli dipertahankan — target lebih besar dari kebutuhan, hasil akan lebih kecil dari target.'; color = 'var(--ok)'; }
    else if (p.bpp >= 0.1) { level = 1; label = 'Sangat baik — nyaris identik dengan aslinya.'; color = 'var(--ok)'; }
    else if (p.bpp >= 0.06) { level = 0.75; label = 'Baik — perbedaan sulit terlihat.'; color = 'var(--ok)'; }
    else if (p.bpp >= 0.035) { level = 0.5; label = 'Cukup — mungkin ada sedikit artefak di adegan cepat.'; color = 'var(--warn)'; }
    else { level = 0.25; label = 'Rendah — perbesar target atau turunkan resolusi.'; color = 'var(--err)'; }
    els.meter.style.width = `${level * 100}%`;
    els.meter.style.background = color;
    els.verdict.textContent = label;
    els.verdict.style.color = color;
    const ratio = p.targetBytes / meta.file.size;
    els.targetHelp.textContent = ratio >= 1
      ? `Target ≥ ukuran asli (${fmtBytes(meta.file.size)}). Kualitas tetap dijaga.`
      : `${Math.round((1 - ratio) * 100)}% lebih kecil dari asli (${fmtBytes(meta.file.size)}).`;
    els.start.disabled = !!job || p.tooSmall || (mode() === 'fast' && !meta.canParse);
    $$('#vPresets button').forEach(b => b.classList.toggle('is-on', +b.dataset.mb === +els.target.value));
  }

  [els.target, els.res, els.audio].forEach(e => e.addEventListener('input', renderPlan));
  $$('input[name=vMode]').forEach(r => r.addEventListener('change', renderPlan));
  els.presets.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    els.target.value = b.dataset.mb; renderPlan();
  });

  // ---------- probing ----------
  async function probe(file) {
    const m = { file, canParse: false, hasAudio: false };
    try {
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      const vt = await input.getPrimaryVideoTrack();
      if (!vt) throw new Error('Tidak ada track video');
      const at = await input.getPrimaryAudioTrack();
      m.duration = await input.computeDuration();
      m.width = vt.displayWidth; m.height = vt.displayHeight;
      const st = await vt.computePacketStats(120);
      m.fps = st.averagePacketRate;
      m.vcodec = vt.codec || '?';
      m.hasAudio = !!at;
      m.acodec = at?.codec || '—';
      m.canParse = !!(await vt.canDecode());
      input.dispose?.();
    } catch (e) {
      console.warn('mediabunny probe failed, falling back to <video>', e);
      const v = document.createElement('video');
      v.preload = 'metadata'; v.muted = true;
      const url = URL.createObjectURL(file);
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Format video tidak dikenali browser')); v.src = url; });
      m.duration = v.duration; m.width = v.videoWidth; m.height = v.videoHeight; m.fps = 30; m.vcodec = '?'; m.hasAudio = true; m.acodec = '?';
      URL.revokeObjectURL(url);
    }
    if (!m.duration || !m.width) throw new Error('Durasi/resolusi video tidak terbaca');
    m.bitrate = (file.size * 8) / m.duration;
    return m;
  }

  async function addFiles(files) {
    const file = files.find(f => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name));
    if (!file) return toast('Pilih file video (MP4, MOV, WEBM, MKV).');
    if (job) return toast('Tunggu proses saat ini selesai atau batalkan dulu.');
    els.name.textContent = file.name;
    els.stats.innerHTML = '<div><dt>Status</dt><dd>Membaca…</dd></div>';
    els.info.hidden = false;
    drop.classList.add('drop--compact');
    try {
      meta = await probe(file);
    } catch (e) {
      meta = null; els.info.hidden = true; drop.classList.remove('drop--compact');
      return toast('Gagal membaca video: ' + e.message);
    }
    const stat = (k, v) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`;
    els.stats.innerHTML = stat('Ukuran', fmtBytes(file.size)) + stat('Durasi', fmtTime(meta.duration)) +
      stat('Resolusi', `${meta.width}×${meta.height}`) + stat('Frame rate', `${(meta.fps || 0).toFixed(meta.fps % 1 ? 2 : 0)} fps`) +
      stat('Bitrate', fmtKbps(meta.bitrate)) + stat('Codec', `${meta.vcodec} / ${meta.acodec}`);
    if (!meta.canParse) { x264Radio.checked = true; toast('Format ini diproses dengan mesin x264 (kualitas maks).'); }
    // Suggest a sensible default target: ~40% of the original, rounded.
    if (file.size / MB > 30 && +els.target.value * MB >= file.size) els.target.value = Math.max(8, Math.round(file.size / MB * 0.4));
    els.out.hidden = true;
    renderPlan();
  }

  els.remove.addEventListener('click', () => {
    if (job) return toast('Batalkan proses terlebih dahulu.');
    meta = null; els.info.hidden = true; els.out.hidden = true; drop.classList.remove('drop--compact'); renderPlan();
  });

  // ---------- progress ----------
  function progress(p, label, sub) {
    els.bar.parentElement.classList.toggle('bar--ind', p == null);
    if (p != null) { els.bar.style.width = `${(p * 100).toFixed(1)}%`; els.progPct.textContent = `${Math.floor(p * 100)}%`; }
    else els.progPct.textContent = '';
    if (label) els.progLabel.textContent = label;
    if (sub != null) els.progSub.textContent = sub;
  }

  // ---------- engine: fast (WebCodecs via mediabunny) ----------
  async function encodeFast(p, onProg, signal) {
    const audioCodec = (await canEncodeAudio('aac')) ? 'aac' : 'opus';
    const videoCodec = (await canEncodeVideo('avc', { width: p.outW, height: p.outH, bitrate: p.videoBps })) ? 'avc' : 'hevc';
    let vbps = p.videoBps;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const input = new Input({ source: new BlobSource(meta.file), formats: ALL_FORMATS });
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const landscape = meta.width >= meta.height;
      const conv = await Conversion.init({
        input, output,
        video: {
          codec: videoCodec, bitrate: Math.round(vbps), forceTranscode: true,
          ...(landscape ? { height: p.outH } : { width: p.outW }),
          hardwareAcceleration: 'no-preference', keyFrameInterval: 4,
        },
        audio: p.audioBps ? { codec: audioCodec, bitrate: p.audioBps, forceTranscode: true } : { discard: true },
      });
      if (!conv.isValid) throw new Error('Browser tidak bisa meng-encode video ini: ' + conv.discardedTracks.map(d => d.reason).join(', '));
      const abort = () => conv.cancel();
      signal.addEventListener('abort', abort);
      conv.onProgress = pr => onProg(pr, attempt);
      await conv.execute();
      signal.removeEventListener('abort', abort);
      const buf = output.target.buffer;
      if (buf.byteLength <= p.targetBytes || attempt === 3 || p.capped) return { data: buf, codec: videoCodec, vbps };
      vbps *= (p.targetBytes / buf.byteLength) * 0.96; // overshoot → correct bitrate and retry
    }
  }

  // ---------- engine: x264 2-pass (ffmpeg.wasm, dipakai bersama — lihat lib/ffmpeg.js) ----------
  async function encodeX264(p, onProg, signal) {
    let pass = 0;
    const tre = /time=\s*(\d+):(\d+):(\d+(?:\.\d+)?)/;
    const tail = [];
    const onLog = ({ message }) => {
      tail.push(message); if (tail.length > 12) tail.shift();
      const m = tre.exec(message);
      if (m) onProg(Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / meta.duration), pass);
    };
    onProg(null, 0);
    const f = await getFF(iso, onLog);
    const ffKind = ffKindName();
    const abort = () => killFF();
    signal.addEventListener('abort', abort);
    try {
      try { await f.createDir('/in'); } catch {}
      await f.mount('WORKERFS', { files: [meta.file] }, '/in');
      const src = '/in/' + meta.file.name;
      const short = Math.min(p.outW, p.outH);
      const needScale = short < Math.min(meta.width, meta.height);
      const vf = needScale ? ['-vf', `scale='if(gt(iw,ih),-2,${short})':'if(gt(iw,ih),${short},-2)':flags=lanczos`] : [];
      const threads = ffKind === 'multi-thread' ? String(Math.min(8, navigator.hardwareConcurrency || 4)) : '1';
      const common = ['-i', src, ...vf, '-c:v', 'libx264', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-threads', threads, '-passlogfile', '/tmp/x264'];
      let vbps = p.videoBps;
      const run1 = ['-y', ...common, '-b:v', `${Math.round(vbps / 1000)}k`, '-pass', '1', '-an', '-f', 'null', '/dev/null'];
      pass = 1;
      if (await f.exec(run1) !== 0) { console.error(tail.join(' | ')); throw new Error('Pass 1 gagal — ' + tail.slice(-2).join(' ')); };
      let data;
      for (let attempt = 0; attempt < 2; attempt++) {
        pass = 2 + attempt;
        const audio = p.audioBps ? ['-c:a', 'aac', '-b:a', `${p.audioBps / 1000}k`] : ['-an'];
        const run2 = ['-y', ...common, '-b:v', `${Math.round(vbps / 1000)}k`, '-pass', '2', ...audio, '/tmp/out.mp4'];
        if (await f.exec(run2) !== 0) { console.error(tail.join(' | ')); throw new Error('Pass 2 gagal — ' + tail.slice(-2).join(' ')); };
        data = await f.readFile('/tmp/out.mp4');
        await f.deleteFile('/tmp/out.mp4');
        if (data.byteLength <= p.targetBytes || p.capped) break;
        vbps *= (p.targetBytes / data.byteLength) * 0.97;
      }
      return { data: data.buffer, codec: `H.264 (x264 2-pass, ${ffKind})`, vbps };
    } finally {
      signal.removeEventListener('abort', abort);
      if (currentFF()) { try { await currentFF().unmount('/in'); } catch {} }
    }
  }

  // ---------- run ----------
  els.start.addEventListener('click', async () => {
    const p = plan();
    if (!p || job) return;
    const ctrl = new AbortController();
    job = { ctrl };
    els.start.disabled = true;
    els.out.hidden = false; els.prog.hidden = false; els.result.hidden = true;
    if (resultUrl) { URL.revokeObjectURL(resultUrl); resultUrl = null; els.player.removeAttribute('src'); }
    const t0 = performance.now();
    const m = mode();
    const fmtEta = pr => {
      if (!pr || pr < 0.02) return '';
      const el = (performance.now() - t0) / 1000;
      return `· sisa ± ${fmtTime(el / pr - el)}`;
    };
    progress(0, m === 'x264' ? 'Memuat mesin x264…' : 'Menyiapkan encoder GPU…', `${p.outW}×${p.outH} · ${fmtKbps(p.videoBps)}`);
    try {
      let res;
      if (m === 'fast') {
        res = await encodeFast(p, (pr, attempt) => {
          progress(pr, attempt > 1 ? `Menyesuaikan ukuran (percobaan ${attempt})…` : 'Meng-encode video…', `${p.outW}×${p.outH} · ${fmtKbps(p.videoBps)} ${fmtEta(pr)}`);
        }, ctrl.signal);
      } else {
        res = await encodeX264(p, (pr, pass) => {
          if (pr == null) return progress(null, 'Memuat mesin x264… (pertama kali bisa ±15 dtk)');
          const total = pass === 1 ? pr * 0.4 : 0.4 + pr * 0.6;
          progress(total, pass === 1 ? 'Pass 1/2 · menganalisis video…' : pass === 2 ? 'Pass 2/2 · meng-encode…' : 'Menyesuaikan ukuran…', `${p.outW}×${p.outH} · ${fmtKbps(p.videoBps)} ${fmtEta(total)}`);
        }, ctrl.signal);
      }
      const blob = new Blob([res.data], { type: 'video/mp4' });
      resultUrl = URL.createObjectURL(blob);
      els.player.src = resultUrl;
      els.resSize.textContent = fmtBytes(blob.size);
      els.resFrom.textContent = `dari ${fmtBytes(meta.file.size)} · −${Math.max(0, Math.round((1 - blob.size / meta.file.size) * 100))}%`;
      els.resMeta.textContent = `${p.outW}×${p.outH} · ${fmtKbps(res.vbps)} · ${res.codec} · selesai dalam ${fmtTime((performance.now() - t0) / 1000)}` +
        (blob.size > p.targetBytes ? ' · sedikit di atas target' : ' · sesuai target');
      els.dl.href = resultUrl;
      els.dl.download = `${baseName(meta.file.name)}-${Math.round(blob.size / MB * 10) / 10}MB.mp4`;
      els.prog.hidden = true; els.result.hidden = false;
    } catch (e) {
      els.prog.hidden = true;
      if (ctrl.signal.aborted) toast('Proses dibatalkan.');
      else { console.error(e); toast('Gagal mengompres: ' + (e.message || e)); }
      els.out.hidden = !els.player.src;
    } finally {
      job = null;
      renderPlan();
    }
  });
  els.cancel.addEventListener('click', () => job?.ctrl.abort());

  setupDrop(drop, addFiles);
  return { addFiles };
}
