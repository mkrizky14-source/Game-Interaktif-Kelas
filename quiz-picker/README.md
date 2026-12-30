# Quiz Picker

Aplikasi kuis kelas interaktif dengan undian kamera ponsel peserta, pilihan ganda A sampai D, pelacakan gestur jari di kamera guru, impor/ekspor soal lewat dokumen (`.docx`, `.txt`, `.md`) atau teks, serta penilaian otomatis tanpa API key.

## Lokasi & Menjalankan Secara Lokal

```bash
cd "E:\CODE\Game Kuis Interaktif Kelas\quiz-picker"
npm install
npm start
```

- Layar Guru: `http://127.0.0.1:3000/host.html` (pakai `127.0.0.1` jika port `::1:3000` dipakai aplikasi lain, atau jalankan dengan `PORT=3050 npm start`)
- Ponsel Mahasiswa (HTTPS lokal untuk izin kamera): `https://<IP-LAPTOP>:3443/join.html`

## Bank Soal (Dokumen & Teks)

Bank soal dimulai kosong (`0` soal) agar langsung sesuai mata kuliah Anda. Pada modal **Bank Soal**, guru dapat:
- **Unduh Template (.TXT)**: Contoh format siap edit di Word atau Notepad.
- **Ekspor**: Unduh `.DOCX` (Word), unduh `.TXT`, atau salin teks langsung. Hilangkan centang **Sertakan kunci & pembahasan** untuk mencetak lembar soal siswa.
- **Impor**: Unggah file `.docx`, `.txt`, atau `.md` (maks 2 MB), tempel teks soal langsung, atau tambah soal manual.

Contoh format teks soal:

```text
1. Ibu kota Provinsi Jawa Barat adalah?
A. Bandung
B. Surabaya
C. Medan
D. Makassar
Kunci: A
Kategori: Umum
Poin: 10
Penjelasan: Bandung adalah ibu kota Provinsi Jawa Barat.
```

## Penilaian Otomatis & Gestur Jari

- **Tanpa API key berbayar**: Pilihan ganda A sampai D dinilai otomatis secara deterministik (mencocokkan huruf opsi, gestur 1 sampai 4 jari, ucapan angka `"satu"` sampai `"empat"`, atau kata kunci pembeda).
- **Deteksi gestur di browser**: MediaPipe Hands berjalan lokal di browser guru saat kamera guru dibuka.

## Kontroler Gestur Python (Opsional)

Ambil **Token host** dari tombol **Token Python** di layar guru, lalu jalankan:

```bash
cd "E:\CODE\Game Kuis Interaktif Kelas\gesture_tracker_python"
python gesture_detector.py <KODE_ROOM> <URL_SERVER> <HOST_TOKEN>
```

## Deploy ke Google Cloud Run

Aplikasi sudah dilengkapi `Dockerfile`, `.dockerignore`, proteksi token host, penyembunyian kunci jawaban dari socket mahasiswa, isolasi frame kamera hanya ke host, header keamanan (`helmet`), dan rate limiting.

1. Deploy satu instance (wajib karena state room disimpan di memori):

```bash
gcloud run deploy quiz-picker \
  --source . \
  --region asia-southeast2 \
  --allow-unauthenticated \
  --max-instances=1 \
  --session-affinity \
  --timeout=3600 \
  --set-env-vars="NODE_ENV=production,HOST_ACCESS_CODE=GANTI_DENGAN_KODE_RAHASIA_PANJANG"
```

2. (Opsional) Setelah mendapat URL Cloud Run, set `PUBLIC_URL=https://<nama-service>.run.app` agar tautan QR dan validasi origin selalu terkunci ke domain resmi Anda.

3. Catatan arsitektur: Dengan `--max-instances=1`, restart container akan mengosongkan room di memori. Jika nanti membutuhkan multi-instance atau riwayat permanen, tambahkan Firestore / Redis adapter.

## Keamanan yang Aktif

- **Otorisasi host**: Setiap aksi `host_*` dan endpoint dokumen membutuhkan `hostToken` SHA-256 (`crypto.timingSafeEqual`).
- **Kunci akses guru**: Env `HOST_ACCESS_CODE` mengunci pembuatan room baru pada server publik.
- **Tanpa API key**: Tidak ada kunci AI eksternal yang bisa bocor atau menguras kuota.
- **Anti bocor kunci jawaban**: `keyAnswer` dan `explanation` dihapus dari seluruh payload soal yang dikirim ke mahasiswa sebelum evaluasi selesai.
- **Privasi kamera**: Frame webcam mahasiswa hanya diteruskan ke socket host (tidak dibagikan ke sesama mahasiswa), dengan batas ukuran dan throttling 120 ms.
- **Header & batas trafik**: `helmet` (CSP, `frame-ancestors 'none'`), `express-rate-limit`, validasi URL QR, TTL room 6 jam, dan `npm audit --omit=dev` 0 vulnerability.
