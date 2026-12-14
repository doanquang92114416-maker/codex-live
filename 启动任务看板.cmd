@echo off
setlocal
cd /d "%~dp0"
title Codex Live
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 20 or newer from https://nodejs.org/
  pause
  exit /b 1
)
node.exe server.js --open
if errorlevel 1 pause
