@echo off
title SVGA Converter - Offline
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js was not found.
  echo Install Node.js LTS once from https://nodejs.org then double-click this file again.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo First-time build not found - building the app now. This may take a few minutes...
  if exist "node_modules" (
    call npm run build
  ) else (
    echo node_modules is missing. Run these two commands once first:
    echo   npm install
    echo   npm run build
    pause
    exit /b 1
  )
)

start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:30001"
node server-offline.cjs
pause
