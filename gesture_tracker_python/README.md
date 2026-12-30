# 🖐️ Quiz Picker - Python Camera Hand Gesture Controller

Modul Python mandiri untuk mendeteksi isyarat bahasa tangan (Hand Gesture Tracking) menggunakan **OpenCV** dan **Google MediaPipe**, lalu mengirimkan pilihan jawaban secara otomatis ke server kuis kelas via **Socket.IO**.

---

## 🎯 Aturan Bahasa Tangan untuk Menjawab:

| Gestur Tangan | Jari Terangkat | Opsi Pilihan | Keterangan |
| :---: | :---: | :---: | :--- |
| ☝️ | **1 Jari** | **Pilihan A** | Telunjuk diangkat ke atas |
| ✌️ | **2 Jari** | **Pilihan B** | Jari telunjuk & tengah (Peace / V-sign) |
| 🤟 / 3️⃣ | **3 Jari** | **Pilihan C** | Telunjuk, tengah, dan jari manis terangkat |
| 🖖 / 4️⃣ | **4 Jari** | **Pilihan D** | 4 jari terangkat tegak |
| ✋ | **5 Jari** | **Opsi D / Standby** | Telapak terbuka |

> **Catatan:** Tahan isyarat tangan selama **1.5 detik** hingga *progress bar* di layar mencapai 100% untuk mengunci (*Lock-in*) jawaban secara otomatis.

---

## 🚀 Cara Menjalankan

### Cara 1: Menggunakan File Batch (Otomatis)
1. Pastikan server utama kuis sudah berjalan (`start.bat`).
2. Klik dua kali file **`run_gesture_ai.bat`**.
3. Masukkan kode room yang tampil di proyektor TV (misal: `QUIZ-XXXX`).
4. Jendela kamera OpenCV akan muncul dengan HUD cyberpunk dan pelacakan tulang sendi tangan neon.

### Cara 2: Menjalankan via Terminal
```bash
cd "e:\Game for SPM\gesture_tracker_python"
pip install -r requirements.txt
python gesture_detector.py QUIZ-XXXX
```
*(Ganti `QUIZ-XXXX` dengan kode room Anda)*

---

## 💡 Fitur Unggulan
1. **Neon Cyberpunk HUD:** Garis kerangka sendi tangan (21 landmarks) digambar secara real-time di atas video webcam.
2. **Hold-to-Lock Stabilization:** Jawaban tidak akan salah terkirim saat tangan bergerak, harus ditahan stabil 1.5 detik.
3. **Pintasan Keyboard Manual:** Anda juga bisa menekan tombol `1`, `2`, `3`, atau `4` pada keyboard sebagai alternatif cepat.
4. **Dual System:** Jika tidak ingin menginstall Python, sistem juga sudah dilengkapi fitur **Hand Tracking AI langsung di browser laptop guru (`host.html`)**!
