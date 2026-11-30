@echo off
cd /d "%~dp0"
echo Green Travel v2 requires trusted TLS for network access.
echo Configure certificates and independent administrators first.
echo See docs\DEPLOYMENT_V2.md and use npm run start:secure.
pause
exit /b 1
