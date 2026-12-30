@echo off
title Quiz Picker - Server Kuis Kelas
echo ===================================================
echo 🎯 Memulai Quiz Picker Server...
echo ===================================================
cd /d "%~dp0\quiz-picker"
if not exist node_modules (
    echo Menginstall dependencies...
    npm install
)
echo Menjalankan server...
npm start
pause
