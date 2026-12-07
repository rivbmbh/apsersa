// Satu instans ffmpeg.wasm dipakai bersama oleh "Kompres Video" & "Ubah Format Video".
// Versi multi-thread dicoba dulu (lebih cepat); sebagian browser macet saat menyalakan thread,
// jadi setelah batas waktu dipakai versi single-thread.
import { FFmpeg } from '@ffmpeg/ffmpeg';

let ff = null;
let ffKind = '';
let loading = null;

async function loadCore(kind) {
  const inst = new FFmpeg();
  const base = new URL(kind === 'mt' ? 'ffmpeg/' : 'ffmpeg-st/', document.baseURI).href;
  const cfg = { coreURL: base + 'ffmpeg-core.js', wasmURL: base + 'ffmpeg-core.wasm' };
  if (kind === 'mt') cfg.workerURL = base + 'ffmpeg-core.worker.js';
  let timer;
  try {
    await Promise.race([inst.load(cfg), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('timeout')), 15000)))]);
    return inst;
  } catch (e) {
    try { inst.terminate(); } catch {}
    throw e;
  } finally { clearTimeout(timer); }
}

/** Ambil (dan bila perlu muat) ffmpeg; `onLog` menggantikan pendengar log sebelumnya. */
export async function getFF(iso, onLog) {
  if (!ff) {
    loading ||= (async () => {
      let mtBroken = false;
      try { mtBroken = localStorage.getItem('sl-ffmpeg-mt') === 'broken'; } catch {}
      if (iso && !mtBroken) {
        try { ff = await loadCore('mt'); ffKind = 'multi-thread'; }
        catch (e) { console.warn('ffmpeg multi-thread gagal dimuat, beralih ke single-thread', e); try { localStorage.setItem('sl-ffmpeg-mt', 'broken'); } catch {} }
      }
      if (!ff) { ff = await loadCore('st'); ffKind = 'single-thread'; }
    })().finally(() => { loading = null; });
    await loading;
  }
  if (ff._sl_log) ff.off('log', ff._sl_log);
  ff._sl_log = onLog;
  if (onLog) ff.on('log', onLog);
  return ff;
}

export const ffKindName = () => ffKind;
export const currentFF = () => ff;

/** Hentikan paksa (untuk tombol Batalkan); instans baru dimuat saat dibutuhkan lagi. */
export function killFF() {
  try { ff?.terminate(); } catch {}
  ff = null;
}

export const ffThreads = () => (ffKind === 'multi-thread' ? String(Math.min(8, navigator.hardwareConcurrency || 4)) : '1');
