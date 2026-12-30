# Quiz Picker

Aplikasi kuis kelas interaktif berbasis web dengan undian kamera ponsel peserta, soal pilihan ganda A sampai D, deteksi gestur jari di kamera guru, impor/ekspor soal lewat dokumen (`.docx`, `.txt`, `.md`) atau teks, serta penilaian otomatis tanpa API key.

## Struktur Proyek

```text
.
├── quiz-picker/              # Aplikasi web utama (Express + Socket.IO)
│   ├── server.js             # Server HTTP/HTTPS, Socket.IO, auth host, penilaian
│   ├── lib/question-io.js    # Parser & pembuat file soal .docx / .txt
│   ├── public/               # Halaman web (index.html, host.html, join.html)
│   ├── Dockerfile            # Konfigurasi container untuk Google Cloud Run
│   └── .env.example          # Contoh variabel environment produksi
├── gesture_tracker_python/   # Skrip opsional deteksi gestur Python (OpenCV + MediaPipe)
├── package.json              # Runner dari folder root
└── start.bat                 # Pintasan menjalankan server di Windows
```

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
- **Kontroler Gestur Python (Opsional)**: Alternatif deteksi jari desktop di `gesture_tracker_python/`.

## Cara Menjalankan di Lokal

Pastikan Node.js `>= 20` sudah terpasang.

```bash
cd quiz-picker
npm install
npm start
```

Di Windows, Anda juga dapat menjalankan `start.bat` dari folder root.

- **Layar Guru (Laptop/Proyektor):** `http://127.0.0.1:3000/host.html` (pakai `127.0.0.1` bila `localhost:3000` dipakai aplikasi lain, atau jalankan dengan `PORT=3050 npm start`)
- **Ponsel Mahasiswa (HTTPS lokal untuk izin kamera):** `https://<IP-LAPTOP>:3443/join.html`

> Pada HTTPS lokal dengan sertifikat self-signed, browser ponsel biasanya menampilkan peringatan sertifikat sekali. Pilih **Lanjutan** lalu **Lanjutkan ke situs** agar izin kamera dapat dibuka.

## Kontroler Gestur Python (Opsional)

Salin **Token host** dari tombol **Token Python** di layar guru, lalu jalankan:

```bash
cd gesture_tracker_python
pip install -r requirements.txt
python gesture_detector.py <KODE_ROOM> <URL_SERVER> <HOST_TOKEN>
```

## Deploy ke Google Cloud Run

Detail konfigurasi produksi tersedia di [quiz-picker/README.md](quiz-picker/README.md). Ringkasan perintah deploy:

```bash
gcloud run deploy quiz-picker \
  --source ./quiz-picker \
  --region asia-southeast2 \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=1 \
  --cpu=1 \
  --memory=512Mi \
  --session-affinity \
  --timeout=3600 \
  --set-env-vars="NODE_ENV=production,HOST_ACCESS_CODE=GANTI_DENGAN_KODE_RAHASIA_PANJANG"
```

Catatan penting untuk produksi:
- Wajib isi `HOST_ACCESS_CODE` agar hanya guru yang dapat membuat room baru.
- Gunakan `--max-instances=1` karena data sesi disimpan di memori server (restart container mereset room aktif).
- Google Cloud Run tetap mewajibkan Billing Account meskipun memiliki kuota gratis bulanan; aktifkan Budget Alert (misalnya pada $1) dan tutup tab sesi setelah kelas selesai.

## Keamanan

- **Otorisasi host**: Semua aksi guru dan endpoint dokumen dilindungi `hostToken` SHA-256 (`crypto.timingSafeEqual`).
- **Kunci jawaban tersembunyi**: `keyAnswer` dan `explanation` dihapus dari seluruh data yang dikirim ke HP mahasiswa hingga jawaban selesai dinilai.
- **Privasi kamera**: Frame kamera mahasiswa hanya diteruskan ke layar guru (tidak dikirim ke sesama mahasiswa dan tidak direkam).
- **Proteksi web**: `helmet` (CSP, `frame-ancestors 'none'`), `express-rate-limit`, validasi origin WebSocket, validasi URL QR, serta TTL room 6 jam.
