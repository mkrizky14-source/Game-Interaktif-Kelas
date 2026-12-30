@echo off
title Quiz Picker - Python Camera Gesture Controller
echo ===================================================
echo 🖐️ Memulai AI Hand Gesture Controller (Kamera Guru)...
echo ===================================================
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] Python belum terdeteksi di komputer ini.
    echo Silakan install Python 3.10+ dari https://www.python.org/
    echo atau gunakan fitur Hand Tracking AI langsung di browser laptop guru (host.html)!
    pause
    exit /b
)

echo Memeriksa dependensi Python...
pip install -r requirements.txt

echo.
set /p ROOM_INPUT="Masukkan Kode Room Kuis (Contoh QUIZ-1234 atau tekan ENTER untuk default): "
if "%ROOM_INPUT%"=="" (
    set ROOM_INPUT=QUIZ-DEMO
)

echo.
echo Menjalankan modul kamera AI untuk room %ROOM_INPUT%...
python gesture_detector.py %ROOM_INPUT%
pause
