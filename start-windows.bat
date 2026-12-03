@echo off
setlocal
set "ROOT=%~dp0"

where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Windows PowerShell is required but was not found.
  pause
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%ROOT%tools\start-windows.ps1"
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo Startup stopped with an error. See the message above and docs\WINDOWS_QUICKSTART.md.
  pause
)
exit /b %EXIT_CODE%
