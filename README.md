# Apsersa — Aplikasi Serba Bisa

**Apsersa** adalah toolkit media & dokumen **offline** yang berjalan sepenuhnya di browser Anda. Tidak perlu hosting, tidak perlu internet, dan **tidak ada file yang diunggah ke mana pun** — semua foto, video, dan dokumen diproses di komputer Anda sendiri.

| Fitur | Keterangan |
|---|---|
| **Hapus Background (HD)** | AI RMBG-1.4 + penyempurnaan tepi (*guided filter*) + pembersihan warna tepi. Hasil tetap di **resolusi asli**. |
| **Kompres Video ke ukuran target** | Tulis ukuran akhir (mis. 25 MB) → bitrate dihitung otomatis dari durasi, video di-encode ulang dengan kualitas setinggi mungkin untuk ukuran itu. |
| **Ubah Format Video** | MOV, MKV, WEBM, AVI, WMV, FLV, 3GP, MPEG, TS → **MP4**, dan MP4 → **WMV**. Video yang sudah H.264/AAC dikemas ulang tanpa encode (instan, kualitas identik). |
| **Konversi Gambar** | JPG/JPEG/PNG → **WEBP** atau **AVIF**, WEBP → AVIF, AVIF → WEBP. Bisa banyak file / satu folder sekaligus. |
| **Kompres File ke ukuran target** | Foto (JPG, PNG, WEBP, AVIF) & **PDF** diperkecil hingga ≤ ukuran yang Anda tentukan (mis. 200 KB untuk upload formulir). |
| **Konversi Dokumen** | **Gambar → PDF** (digabung, urutan bisa diatur), **Word (.docx) → PDF**, **PDF → Word (.docx)**. |

---

## 1. Cara menjalankan

> Kenapa tidak cukup klik dua kali `index.html`? Browser memblokir mesin AI & encoder (WebAssembly multi-thread) bila dibuka lewat `file://`. Karena itu disediakan **server mini lokal** — hanya berjalan di komputer Anda (`localhost`), bukan hosting.

### Pasang model AI (sekali saja — bila mengambil dari GitHub)
Model **RMBG-1.4** untuk *Hapus Background* berukuran ± 168 MB sehingga **tidak disimpan di repo GitHub** (batas 100 MB per file). Setelah `git clone` / unduh ZIP dari GitHub, jalankan sekali (butuh internet):

- **Windows:** klik dua kali **`Unduh-Model.bat`**
- **macOS / Linux:**
  ```bash
  chmod +x unduh-model.sh
  ./unduh-model.sh
  ```

Model diunduh dari [Hugging Face – briaai/RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) ke `app/models/rmbg-1.4.onnx` lalu diperiksa keasliannya (SHA-256). Unduhan yang terputus bisa dilanjutkan dengan menjalankan skrip lagi. Tanpa model, semua fitur lain tetap berfungsi; tab *Hapus Background* akan menampilkan petunjuk ini.

### Windows
1. Ekstrak ZIP ini ke folder mana saja (mis. `Documents\Apsersa`).
2. Klik dua kali **`Mulai-Windows.bat`**.
3. Browser terbuka otomatis di `http://localhost:5177/`.
4. Biarkan jendela hitam (server) terbuka selama dipakai. Tutup jendela itu untuk berhenti.

Tidak perlu memasang apa pun: bila Node.js tidak ada, otomatis memakai PowerShell bawaan Windows.

#### Ikon di Desktop & Start Menu (sekali saja)
Klik dua kali **`Buat-Shortcut.bat`**. Ikon **Apsersa** akan muncul di Desktop dan bisa dicari di Start Menu, jadi Anda tidak perlu membuka folder ini lagi.
- Jendela server terbuka dalam keadaan diminimalkan (di taskbar). Tutup jendela itu untuk menghentikan Apsersa.
- Klik ikon saat Apsersa sudah berjalan → cukup membuka tab browser baru, tidak menjalankan server kedua.
- Jika folder ini dipindahkan, jalankan `Buat-Shortcut.bat` lagi.

Jika muncul peringatan *Windows protected your PC* → **More info → Run anyway** (skripnya bisa Anda baca sendiri di folder `server/`).

### macOS / Linux
```bash
cd Apsersa
chmod +x mulai.sh
./mulai.sh
```
Membutuhkan **Node.js** atau **Python 3** (macOS & sebagian besar Linux sudah punya Python 3).

### Browser yang didukung
Chrome / Edge terbaru (disarankan — WebGPU & encoder video tercepat). Firefox & Safari terbaru juga bisa, namun mode **Cepat** di kompres video dan WebGPU bisa tidak tersedia.

---

## 2. Cara memakai

### A. Hapus Background
1. Buka tab **Hapus Background**.
2. Tarik & lepas foto (JPG, PNG, WEBP, AVIF) — bisa banyak sekaligus, atau tempel dengan **Ctrl+V**.
3. Pemakaian pertama memuat model AI (± 170 MB, dari disk lokal, beberapa detik).
4. Geser garis di tengah gambar untuk membandingkan **Asli ↔ Hasil**.
5. Pilih pengaturan lalu klik **Unduh** (atau **Unduh semua (ZIP)**).

| Pengaturan | Pilihan |
|---|---|
| Kehalusan tepi | **Mentah** (mask AI langsung) · **HD** (disarankan) · **Ultra** (rambut/bulu paling detail, sedikit lebih lambat) |
| Latar hasil | Transparan, atau warna solid (putih, hitam, dsb.) |
| Format unduhan | PNG (transparan, tanpa kompresi kualitas) · WEBP (ukuran lebih kecil) |

Ubah pengaturan *Kehalusan tepi* lalu klik **Proses ulang** pada kartu untuk menerapkannya ke foto yang sudah diproses.

### B. Kompres Video
1. Buka tab **Kompres Video**, tarik & lepas video (MP4, MOV, WEBM, MKV).
2. Isi **Ukuran akhir** dalam MB, atau klik preset (8 / 10 / 16 / 25 / 50 / 100).
3. Panel estimasi menunjukkan bitrate, resolusi keluaran, dan perkiraan kualitas.
4. Pilih **Mesin encode**:
   - **Cepat** — memakai GPU (WebCodecs). Sangat cepat, cocok untuk video panjang.
   - **Kualitas maks** — x264 2-pass. Lebih lambat (± 1–3× durasi video), kualitas terbaik di ukuran yang sama dan ukuran paling presisi.
5. **Resolusi: Otomatis** akan menurunkan resolusi hanya bila bitrate terlalu kecil untuk resolusi asli (resolusi lebih kecil yang tajam terlihat jauh lebih baik daripada resolusi besar yang pecah). Pilih **Asli** untuk memaksa resolusi tetap.
6. Klik **Kompres sekarang** → putar hasil di halaman → **Unduh video**.

Catatan:
- Hasil selalu ≤ target (diberi ruang ± 3,5% untuk overhead kontainer; bila meleset, aplikasi otomatis encode ulang dengan bitrate terkoreksi).
- Jika target lebih besar dari kebutuhan video, bitrate dibatasi ke bitrate asli → **kualitas asli dipertahankan** dan file justru lebih kecil dari target.
- Keluaran: MP4 (H.264 + AAC) — bisa diputar di semua perangkat & diunggah ke WhatsApp, Discord, Instagram, dsb.

### B2. Ubah Format Video (→ MP4, MP4 → WMV)
1. Buka tab **Ubah Format Video**, tarik & lepas satu atau beberapa video (MP4, MOV, MKV, WEBM, AVI, WMV, FLV, 3GP, MPEG, TS, …).
2. Pilih format tujuan **MP4** atau **WMV**, dan **Kualitas** (Tinggi / Seimbang / Hemat — hanya berlaku bila video perlu di-encode ulang).
3. Klik **Ubah … video**. Video diproses satu per satu; tombol **Batalkan** menghentikan proses.
4. Klik **Unduh** pada tiap video.

Cara kerjanya:
- **Ke MP4** (H.264 + AAC, bisa diputar di mana saja):
  - Video yang sudah H.264/AAC (mis. MOV dari iPhone, MKV) cukup **dikemas ulang tanpa encode** — selesai dalam hitungan detik dan kualitasnya 100% sama.
  - Selain itu (WEBM, HEVC, dsb.) di-encode memakai GPU (WebCodecs) bila tersedia — cepat.
  - Format yang tidak bisa dibaca browser (AVI, WMV, FLV, MPEG, …) di-encode dengan ffmpeg/x264 di CPU — lebih lambat.
- **Ke WMV** (Windows Media Video 8 + WMA): untuk Windows Media Player, PowerPoint lama, dan perangkat lama. Selalu di-encode ulang dengan ffmpeg (CPU).

### C. Konversi Gambar
1. Buka tab **Konversi Gambar**, tarik & lepas gambar atau satu folder.
2. Pilih format keluaran **WEBP** atau **AVIF**.
   File yang sudah berformat sama ditandai *Lewati* (mis. WEBP → WEBP).
3. Atur **Kualitas** (WEBP 80–85 / AVIF 60–70 disarankan) atau aktifkan **Lossless**.
4. Klik **Konversi**, lalu **Unduh** per file atau **Unduh semua (ZIP)**.

| Konversi yang didukung | |
|---|---|
| JPG → WEBP · PNG → WEBP · JPEG → WEBP | ✔ |
| WEBP → AVIF · PNG → AVIF · JPG → AVIF · JPEG → AVIF | ✔ |
| AVIF → WEBP | ✔ |

Transparansi PNG/WEBP/AVIF tetap terjaga.

### D. Kompres File (foto & PDF ke ukuran target)
1. Buka tab **Kompres File**, tarik & lepas foto atau PDF (bisa banyak sekaligus).
2. Isi **Ukuran maksimal per file** dalam KB/MB, atau klik preset (100 KB … 5 MB).
3. Klik **Kompres**, lalu **Unduh** per file atau **Unduh semua (ZIP)**.

Cara kerjanya:
- **Foto** — dicari kualitas JPEG/WEBP tertinggi yang masih muat. Bila kualitas sudah terlalu rendah, resolusi diperkecil sedikit demi sedikit (bisa dimatikan lewat *Boleh perkecil resolusi bila perlu*). Format: *Otomatis* (JPG tetap JPG, PNG tanpa transparansi → JPG, PNG transparan → WEBP), atau paksa JPG / WEBP.
- **PDF** — pertama dioptimasi **tanpa mengurangi kualitas** (teks tetap bisa diseleksi). Bila masih terlalu besar, setiap halaman dirender ulang sebagai gambar JPEG dengan DPI & kualitas yang dihitung agar muat — hasilnya tajam dibaca, tetapi **teks tidak bisa diseleksi/dicari lagi**.
- File yang sudah di bawah target tidak diubah. Bila target mustahil dicapai, ditampilkan hasil terkecil yang bisa dibuat (ditandai kuning).

### E. Konversi Dokumen
Pilih jenis konversi di panel kanan:

**Gambar → PDF**
1. Tarik & lepas gambar (JPG, PNG, WEBP, AVIF). Atur urutan halaman dengan tombol **▲ ▼**.
2. Pilih ukuran halaman (Sesuai gambar, A4, F4/Folio, Letter, Legal), posisi gambar, dan margin. Orientasi (tegak/mendatar) otomatis mengikuti gambar.
3. Klik **Buat PDF** → semua gambar digabung jadi satu PDF. JPG & PNG disisipkan **tanpa kompres ulang** (kualitas asli).

**Word → PDF**
1. Tarik & lepas file **.docx** (file `.doc` lama: buka di Word → *Simpan Sebagai* → `.docx`).
2. Klik **Simpan sebagai PDF** → dialog cetak terbuka.
3. Pada *Tujuan/Printer* pilih **Simpan sebagai PDF** (*Save as PDF*), lalu klik **Simpan**. Teks hasilnya tetap tajam & bisa diseleksi.
   Agar tampilan sama persis, font yang dipakai dokumen sebaiknya terpasang di komputer ini.

**PDF → Word**
1. Tarik & lepas PDF (bisa banyak), pilih mode:
   - **Bisa diedit** — teks, ukuran huruf, tebal/miring, perataan, dan jarak paragraf disusun ulang menjadi dokumen Word yang bisa diedit. Gambar & tabel rumit tidak ikut / bisa bergeser.
   - **Tampilan persis** — setiap halaman menjadi gambar di Word (sama persis, tetapi tidak bisa diedit). PDF hasil scan otomatis memakai mode ini.
2. Klik **Ubah ke Word**, lalu **Unduh** per file atau **Unduh semua (ZIP)**.

---

## 3. Isi folder

```
Apsersa/
├── Mulai-Windows.bat     ← jalankan ini (Windows)
├── Buat-Shortcut.bat     ← buat ikon di Desktop & Start Menu (sekali)
├── Unduh-Model.bat       ← unduh model AI Hapus Background (sekali, Windows)
├── mulai.sh              ← jalankan ini (macOS/Linux)
├── unduh-model.sh        ← unduh model AI (sekali, macOS/Linux)
├── README.md
├── app/                  ← aplikasi siap pakai (statis)
│   ├── index.html
│   ├── assets/           ← kode + encoder WEBP/AVIF (WASM)
│   ├── models/           ← model AI RMBG-1.4 (ONNX, 168 MB — diunduh terpisah, tidak ada di GitHub)
│   ├── ort/              ← ONNX Runtime Web (mesin AI)
│   ├── ffmpeg/           ← ffmpeg.wasm multi-thread (x264)
│   ├── ffmpeg-st/        ← ffmpeg.wasm single-thread (cadangan otomatis)
│   └── pdfjs/            ← font & data pendukung pembaca PDF
├── server/               ← server mini lokal (Node / PowerShell / Python) + ikon & pembuat shortcut
└── source/               ← kode sumber untuk dikembangkan
```

---

## 4. Teknologi

| Bagian | Teknologi |
|---|---|
| UI | HTML + CSS + JavaScript murni (tanpa framework), dibundel Vite. Tema terang/gelap otomatis, responsif, tanpa font/CDN eksternal. |
| Hapus background | [RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) via [ONNX Runtime Web](https://onnxruntime.ai) (WebGPU → otomatis ke CPU multi-thread). Penyempurnaan tepi *guided filter* & dekontaminasi warna di Web Worker. |
| Kompres video – Cepat | [Mediabunny](https://mediabunny.dev) + WebCodecs (akselerasi GPU) |
| Kompres video – Kualitas maks | [ffmpeg.wasm](https://ffmpegwasm.netlify.app) (libx264 2-pass + AAC) |
| Ubah format video | Mediabunny + WebCodecs (salin stream / encode GPU) · ffmpeg.wasm (x264, WMV2/WMA2) — mesin ffmpeg dipakai bersama dengan Kompres Video |
| WEBP / AVIF | [jSquash](https://github.com/jamsinclair/jSquash) (libwebp & libavif WASM), paralel di beberapa Web Worker |
| Kompres foto | Canvas bawaan browser (JPEG/WEBP) dengan pencarian kualitas biner |
| PDF | [pdf.js](https://mozilla.github.io/pdf.js/) (membaca & merender) + [pdf-lib](https://pdf-lib.js.org) (membuat & mengoptimasi) |
| Word | [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) (Word → PDF) · [docx](https://docx.js.org) (PDF → Word) |
| ZIP | [fflate](https://github.com/101arrowz/fflate) |

Library PDF & Word dimuat hanya saat fitur itu dipakai, sehingga halaman awal tetap ringan.

### Mengembangkan dari kode sumber
```bash
cd source
npm install
npm run setup     # menyalin runtime ORT/ffmpeg ke public/ & mengunduh model AI (sekali, butuh internet)
npm run dev       # mode pengembangan  → http://localhost:5173
npm run build     # hasil build di source/dist  (salin isinya ke folder app/)
```

---

## 5. Pemecahan masalah

| Gejala | Solusi |
|---|---|
| "Model AI belum terpasang" | Jalankan `Unduh-Model.bat` (Windows) / `./unduh-model.sh` (macOS/Linux) sekali, lalu muat ulang halaman. |
| Banner kuning "Mode terbatas" | Halaman tidak dibuka lewat server lokal. Tutup, lalu jalankan `Mulai-Windows.bat` / `mulai.sh`. |
| Port sudah dipakai | Server otomatis mencoba port berikutnya (5178, 5179, …). Lihat alamat di jendela server. |
| Hapus background lambat | Berarti WebGPU tidak tersedia & berjalan di CPU (lihat chip di kanan atas). Perbarui Chrome/Edge dan driver GPU. Untuk memaksa CPU (mis. GPU bermasalah), buka `http://localhost:5177/?cpu`. |
| Mode **Cepat** video gagal | Browser tidak punya encoder WebCodecs untuk video ini → pakai **Kualitas maks**. |
| "Kualitas maks" lama di awal | Pemuatan pertama mencoba versi multi-thread; bila browser tidak mendukung, otomatis beralih ke single-thread (± 15 dtk sekali saja). |
| Video sangat besar (> 2 GB) gagal | Batas memori WebAssembly di browser. Potong video terlebih dahulu atau pakai mode **Cepat**. |
| Hasil video "Rendah" | Target terlalu kecil untuk durasinya — perbesar target atau pilih resolusi lebih kecil. |
| Ubah format video lambat | Video perlu di-encode ulang di CPU (AVI/WMV/FLV → MP4, atau apa pun → WMV). Pilih kualitas **Hemat**, atau pastikan dibuka lewat server lokal agar ffmpeg multi-thread aktif. |
| Kompres PDF: teks tidak bisa diseleksi | PDF dirender ulang sebagai gambar karena optimasi tanpa rugi belum cukup. Perbesar target bila teks harus tetap bisa diseleksi. |
| Word → PDF: dialog cetak tidak muncul | Izinkan pop-up/cetak untuk `localhost`, lalu klik lagi. Di Firefox pilih printer "Microsoft Print to PDF"/"Save to PDF". |
| PDF → Word: "PDF dikunci kata sandi" | Buka kunci PDF terlebih dahulu (mis. buka di browser lalu cetak ulang ke PDF). |

---

## 6. Lisensi & catatan

- Kode aplikasi Apsersa: bebas Anda pakai & ubah.
- **Model RMBG-1.4** oleh BRIA AI berlisensi *bria-rmbg-1.4* — **gratis untuk penggunaan non-komersial**. Untuk penggunaan komersial, hubungi BRIA AI atau ganti model di `app/models/` dengan model ber-lisensi komersial.
- ffmpeg.wasm / x264: GPL/LGPL · ONNX Runtime: MIT · jSquash: Apache-2.0 · Mediabunny: MPL-2.0 · fflate: MIT · pdf.js: Apache-2.0 · pdf-lib: MIT · docx: MIT · docx-preview: Apache-2.0.
