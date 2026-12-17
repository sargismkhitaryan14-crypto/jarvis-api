@echo off
echo [JARVIS] Очистка старых процессов...
taskkill /F /IM node.exe >nul 2>&1
taskkill /F /IM electron.exe >nul 2>&1

echo [JARVIS] Переход в директорию проекта...
cd /d C:\JARVIS-OS

echo [JARVIS] Запуск системы...
npm start