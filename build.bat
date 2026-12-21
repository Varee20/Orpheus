@echo off
cd /d "%~dp0"
echo ==============================================
echo   Orpheus: building the Windows app
echo   This takes a few minutes the first time.
echo ==============================================
echo.

if not exist "build\icon.ico" (
  echo Missing build\icon.ico - the app icon. Put icon.ico and logo.png in the build folder first.
  pause
  exit /b 1
)

call npm install
if errorlevel 1 (
  echo.
  echo npm install failed. Check your internet connection, then run this again.
  pause
  exit /b 1
)

call npm run dist
if errorlevel 1 (
  echo.
  echo The first try failed. Trying again in simple mode, without the icon-in-file step...
  echo.
  call npm run dist:plain
  if errorlevel 1 (
    echo.
    echo Build failed. Copy the red text above and send it to Claude.
    pause
    exit /b 1
  )
)

echo.
echo ==============================================
echo   Done! Your files are in the "dist" folder:
echo     Orpheus-Setup-0.4.0.exe     installer
echo     Orpheus-Portable-0.4.0.exe  no install needed
echo ==============================================
explorer dist
pause
