@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  pause
  exit /b 1
)
if not exist "node_modules\vite\bin\vite.js" (
  echo Installing dependencies. Internet is required for the first launch.
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node scripts\launch.mjs %*
set "GREEN_EXIT=%ERRORLEVEL%"
if not "%GREEN_EXIT%"=="0" echo Startup failed. Please keep this window open and share the message above.
if /I "%~1"=="--no-open" exit /b %GREEN_EXIT%
echo.
echo If the browser did not open, copy the http://127.0.0.1 address above into Chrome.
echo Press any key to close this launcher window.
pause >nul
exit /b %GREEN_EXIT%
