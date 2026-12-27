@echo off
title AJAIRA
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this file again.
  goto :end
)
if not exist package.json (
  echo Extract the zip file first: right-click it, choose "Extract All", then run this file.
  goto :end
)
if not exist node_modules\mysql2 (
  echo Installing, this happens only the first time...
  call npm install
  if errorlevel 1 goto :end
)
node backend\scripts\setup.js
if errorlevel 1 goto :end
set OPEN_BROWSER=1
node backend\server.js
:end
echo.
pause
