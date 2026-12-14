@echo off
cd /d "%~dp0"
echo.
echo ============================================
echo   Updating Huasheng Studio from GitHub...
echo ============================================
echo.
where git >nul 2>nul
if not errorlevel 1 (
  if exist .git (
    echo [Mode] Git fast pull...
    git fetch origin main
    git reset --hard origin/main
    goto :done
  )
)
echo [Mode] Direct ZIP sync from GitHub (no Git needed)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$u='https://github.com/yeweiwei820-collab/huasheng-studio/archive/refs/heads/main.zip'; $z=Join-Path $env:TEMP 'hs_update.zip'; $d=Join-Path $env:TEMP 'hs_update_dir'; Invoke-WebRequest -Uri $u -OutFile $z; if(Test-Path $d){Remove-Item $d -Recurse -Force}; Expand-Archive -Path $z -DestinationPath $d -Force; Copy-Item -Path (Join-Path $d 'huasheng-studio-main\*') -Destination (Get-Location) -Recurse -Force; Remove-Item $z -Force; Remove-Item $d -Recurse -Force"
if errorlevel 1 (
  echo.
  echo [ERROR] Update failed. Please check network access to github.com.
  pause
  exit /b 1
)
:done
echo.
echo ============================================
echo   Update complete! Re-run start to launch.
echo ============================================
pause
