# Quiz Picker

Aplikasi kuis kelas interaktif berbasis web dengan undian kamera ponsel peserta, soal pilihan ganda A sampai D, deteksi gestur jari di kamera guru, impor/ekspor soal lewat dokumen (`.docx`, `.txt`, `.md`) atau teks, serta penilaian otomatis tanpa API key.

Mendukung dua mode jalankan tanpa ubah kode:
1. **Cloudflare Workers + SQLite Durable Objects** (siap deploy langsung dari repo ini, paket gratis tanpa kartu kredit).
2. **Server Node.js Lokal / Docker / Google Cloud Run** (`quiz-picker/server.js`).

## Struktur Proyek

```text
.
├── worker/
│   ├── index.js              # Cloudflare Worker + Durable Object (QuizRoom SQLite + WebSocket)
│   └── quiz-core.js          # Logika penilaian otomatis & ekspor/impor .docx/.txt (ESM)
├── wrangler.jsonc            # Konfigurasi Cloudflare Workers + Static Assets + Durable Object
├── quiz-picker/              # Server Node.js / Docker (LAN kelas & Cloud Run)
│   ├── server.js             # Express + Socket.IO + auth host + HTTPS lokal
│   ├── lib/question-io.js    # Parser & pembuat file soal .docx / .txt (CommonJS)
│   ├── public/               # Frontend (index.html, host.html, join.html, js/realtime.js)
│   ├── Dockerfile            # Konfigurasi container Google Cloud Run
│   └── .env.example          # Contoh variabel environment produksi
├── gesture_tracker_python/   # Skrip opsional deteksi gestur Python (khusus mode lokal Node.js)
├── package.json              # Script root (lokal & Cloudflare Wrangler)
└── start.bat                 # Pintasan menjalankan server lokal di Windows
```

## Deploy ke Cloudflare Workers (Dari Repo Root)

Repo ini sudah memiliki `wrangler.jsonc` dan `worker/index.js` di root.

### Lewat Dashboard Cloudflare
1. Buka **Cloudflare Dashboard > Workers & Pages > Create > Workers > Connect GitHub** (pilih repo `Game-Interaktif-Kelas`).
2. Pengaturan build:
   - **Root directory:** biarkan kosong (root repo `/`)
   - **Build command:** *(kosongkan)*
   - **Deploy command:** `npx wrangler deploy`
3. Klik **Save and Deploy**.
4. Setelah aktif, masuk ke **Settings > Variables and Secrets**, lalu tambahkan secret:
   - `HOST_ACCESS_CODE` = kode rahasia panjang khusus guru (disarankan agar hanya guru yang dapat membuat room baru).
   - *(Opsional)* `PUBLIC_URL` = URL resmi Worker Anda tanpa garis miring di akhir.

### Lewat CLI (Lokal)

```bash
npm install
npx wrangler login
npx wrangler secret put HOST_ACCESS_CODE
npm run cf:deploy
```

Catatan penting Cloudflare Workers Free Plan:
- Menggunakan **SQLite-backed Durable Objects** (`new_sqlite_classes`) yang tersedia di Workers Free plan (`100.000` request/pesan WebSocket per hari).
- Agar hemat kuota pesan, mode Cloudflare otomatis menurunkan laju kirim frame kamera mahasiswa (`2.5 detik` saat menunggu di lobby, `0.45 detik` saat mahasiswa sedang terpilih).
- Deteksi gestur jari **di browser guru** (`host.html`) bekerja penuh di Cloudflare. Skrip opsional `gesture_tracker_python/` hanya untuk mode lokal Node.js (`Socket.IO`).

## Fitur Utama

- **Roulette Kamera Peserta**: Mahasiswa bergabung lewat QR Code atau kode room, lalu guru memutar undian kamera peserta yang aktif.
- **Swipe ke Kamera Guru & Gestur Jari**: Setelah peserta terpilih, layar bergeser ke kamera guru dengan deteksi 1 sampai 4 jari langsung di browser (MediaPipe Hands dimuat saat kamera dibuka):
  - `1 jari` = A
  - `2 jari` = B
  - `3 jari` = C
  - `4 atau 5 jari` = D
- **Bank Soal Dokumen & Teks**: Dimulai kosong (`0` soal) agar langsung sesuai mata kuliah. Mendukung **Unduh Template (.TXT)**, **Ekspor** (`.docx`, `.txt`, salin teks; dengan opsi tanpa kunci jawaban), serta **Impor** (`.docx`, `.txt`, `.md`, tempel teks, atau tambah manual).
- **Penilaian Otomatis Tanpa API Key**: Memeriksa jawaban pilihan ganda A sampai D secara deterministik (huruf opsi, isyarat jari, angka `"satu"` sampai `"empat"`, atau kata kunci pembeda).
- **Ekspor Hasil Skor CSV**: Hasil nilai peserta dapat diunduh sebagai file CSV (UTF-8 BOM, aman terhadap formula injection).

## Cara Menjalankan di Lokal (Node.js LAN)

Pastikan Node.js `>= 20` sudah terpasang.

```bash
cd quiz-picker
npm install
npm start
```

Di Windows, Anda juga dapat menjalankan `start.bat` dari folder root.

- **Layar Guru (Laptop/Proyektor):** `http://127.0.0.1:3000/host.html` (pakai `127.0.0.1` bila `localhost:3000` dipakai aplikasi lain, atau jalankan dengan `PORT=3050 npm start`)
- **Ponsel Mahasiswa (HTTPS lokal untuk izin kamera):** `https://<IP-LAPTOP>:3443/join.html`

## Keamanan

- **Otorisasi host**: Semua aksi guru dan endpoint dokumen dilindungi `hostToken` SHA-256 (perbandingan constant-time).
- **Kunci akses guru**: Env/secret `HOST_ACCESS_CODE` mengunci pembuatan room baru pada server publik.
- **Kunci jawaban tersembunyi**: `keyAnswer` dan `explanation` dihapus dari seluruh data yang dikirim ke HP mahasiswa hingga jawaban selesai dinilai.
- **Privasi kamera**: Frame kamera mahasiswa hanya diteruskan ke layar guru (tidak dikirim ke sesama mahasiswa dan tidak direkam).
- **Header & validasi**: CSP ketat, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, validasi origin WebSocket, validasi URL QR, batas ukuran frame/dokumen, serta TTL room 6 jam.
