@echo off
rem usage: start.bat [data file]   (default: roll.txt)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\common\start.ps1" -Dir "%~dp0." %1
if errorlevel 1 (
  pause
  exit /b 1
)
timeout /t 5 >nul
