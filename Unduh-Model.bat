@echo off
title Apsersa - Unduh Model AI
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "server\unduh-model.ps1"
echo.
pause
