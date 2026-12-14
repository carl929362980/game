@echo off
title EmberWorld Helper
cd /d "%~dp0app"
if not exist "node_modules\playwright-core" (
  echo Installing playwright-core...
  call npm install --no-audit --no-fund
)
echo Starting EmberWorld Desktop Helper...
node bot.js
pause
