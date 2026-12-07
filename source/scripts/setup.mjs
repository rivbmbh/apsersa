// Menyiapkan aset runtime besar ke folder public/ (dijalankan sekali setelah `npm install`).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); console.log('  ✓', path.relative(root, to)); };
const nm = p => path.join(root, 'node_modules', p);
const pub = p => path.join(root, 'public', p);

for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) copy(nm('onnxruntime-web/dist/' + f), pub('ort/' + f));
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm', 'ffmpeg-core.worker.js']) copy(nm('@ffmpeg/core-mt/dist/esm/' + f), pub('ffmpeg/' + f));
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) copy(nm('@ffmpeg/core/dist/esm/' + f), pub('ffmpeg-st/' + f));
// pdf.js: font standar, CMap (teks CJK dsb.) & decoder WASM (JPEG2000)
for (const d of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) {
  const src = nm('pdfjs-dist/' + d);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, pub('pdfjs/' + d), { recursive: true });
  console.log('  ✓', path.relative(root, pub('pdfjs/' + d)));
}

const model = pub('models/rmbg-1.4.onnx');
if (fs.existsSync(model)) console.log('  ✓ model sudah ada');
else {
  console.log('  ↓ mengunduh model RMBG-1.4 (± 168 MB)…');
  const res = await fetch('https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx');
  if (!res.ok) throw new Error('Gagal mengunduh model: ' + res.status);
  fs.mkdirSync(path.dirname(model), { recursive: true });
  fs.writeFileSync(model, Buffer.from(await res.arrayBuffer()));
  console.log('  ✓ public/models/rmbg-1.4.onnx');
}
console.log('Selesai. Jalankan `npm run dev`.');
