import { $, $$ } from './util.js';
import { initBg } from './tools/bg.js';
import { initVideo } from './tools/video.js';
import { initImage } from './tools/image.js';
import { initVideoConv } from './tools/videoconv.js';
import { initCompress } from './tools/compress.js';
import { initDocs } from './tools/docs.js';

// ---------- Theme ----------
const root = document.documentElement;
const themeBtn = $('#themeBtn');
function applyTheme(t) {
  root.dataset.theme = t;
  themeBtn.querySelector('use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
}
let saved = null;
try { saved = localStorage.getItem('sl-theme'); } catch {}
applyTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
themeBtn.addEventListener('click', () => {
  const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(t);
  try { localStorage.setItem('sl-theme', t); } catch {}
});

// ---------- Tabs (with deep link via #hash) ----------
const tabs = $$('[role=tab]');
function selectTab(tab, focus = false) {
  tabs.forEach(t => {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $('#' + t.getAttribute('aria-controls')).hidden = !on;
  });
  if (focus) tab.focus();
  history.replaceState(null, '', '#' + tab.id.replace('tab-', ''));
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
  });
});
const initial = $('#tab-' + location.hash.slice(1));
if (initial) selectTab(initial);

// ---------- Capability detection ----------
const iso = self.crossOriginIsolated === true;
if (!iso) $('#isoBanner').hidden = false;
(async () => {
  let gpu = false;
  try { gpu = !!(navigator.gpu && await navigator.gpu.requestAdapter()); } catch {}
  const chip = $('#engineChip');
  const parts = [];
  parts.push(gpu ? 'WebGPU' : 'CPU');
  if (iso) parts.push(`${navigator.hardwareConcurrency || 1} thread`);
  chip.querySelector('span').textContent = parts.join(' · ');
  chip.classList.toggle('chip--ok', gpu || iso);
  chip.title = `WebGPU: ${gpu ? 'aktif' : 'tidak tersedia'} · Multi-thread: ${iso ? 'aktif' : 'nonaktif'}`;
})();

// ---------- Paste support (routes to active tool) ----------
const handlers = { bg: initBg({ iso }), video: initVideo({ iso }), vconv: initVideoConv({ iso }),img: initImage({ iso }), comp: initCompress(), doc: initDocs() };
window.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length) return;
  const active = tabs.find(t => t.getAttribute('aria-selected') === 'true').id.replace('tab-', '');
  handlers[active]?.addFiles?.(files);
});
