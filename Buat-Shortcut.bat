@echo off
title Apsersa - Buat Shortcut
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "server\buat-shortcut.ps1"
echo.
pause
