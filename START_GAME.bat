@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 18 or newer is required.
  echo Install Node.js LTS from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)
echo Starting IRON FRONT: DOMINION...
start "IRON FRONT SERVER" cmd /k "node server.mjs"
timeout /t 2 /nobreak >nul
start "" "http://localhost:4173"
exit /b 0
