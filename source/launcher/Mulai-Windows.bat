@echo off
title Apsersa
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  node "server\server.mjs"
) else (
  echo Node.js tidak ditemukan - memakai server PowerShell bawaan Windows...
  powershell -NoProfile -ExecutionPolicy Bypass -File "server\server.ps1"
)
if errorlevel 1 pause
