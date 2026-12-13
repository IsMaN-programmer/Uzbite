@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [UzBite] Node.js not found in PATH. Install Node.js 22.12+ and try again.
  if /i not "%~1"=="--no-pause" pause
  exit /b 1
)

if exist "..\scripts\dev-all.mjs" (
  cd /d "%~dp0.."
  node scripts\dev-all.mjs --open
) else (
  node scripts\start-all.mjs
)
if errorlevel 1 (
  echo.
  echo [UzBite] Startup failed. Check the messages above.
  if /i not "%~1"=="--no-pause" pause
  exit /b 1
)

if /i not "%~1"=="--no-pause" pause
