@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 18+: https://nodejs.org/
  pause
  exit /b 1
)
echo.
echo ============================================
echo   Huasheng Studio starting...
echo   Dir : %cd%
echo   URL : http://localhost:3456
echo   Keep this window open while using.
echo ============================================
echo.
start "" /b cmd /c "ping -n 2 127.0.0.1 >nul && start http://localhost:3456"
node server\index.mjs
pause
