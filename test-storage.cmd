@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (echo Install Node.js 24 or newer first. & pause & exit /b 1)
node --test tests/privacy.unit.test.js tests/trip-store.test.js tests/calendar.test.js
if errorlevel 1 (pause & exit /b 1)
node scripts/inventory-check.mjs
if errorlevel 1 (pause & exit /b 1)
node scripts/benchmark-storage.mjs
if errorlevel 1 (pause & exit /b 1)
start "" "benchmark-results\存取效率实测报告.html"
pause
