@echo off
setlocal
if not exist "%~dp0Foxium.exe" (
  echo Foxium.exe is missing from this directory.
  exit /b 2
)
icacls.exe "%~dp0." /grant "*S-1-15-3-1024-3424233489-972189580-2057154623-747635277-1604371224-316187997-3786583170-1043257646:(OI)(CI)(RX)" "*S-1-15-3-1024-2302894289-466761758-1166120688-1039016420-2430351297-4240214049-4028510897-3317428798:(OI)(CI)(RX)" >nul
if errorlevel 1 (
  echo Unable to prepare Foxium sandbox permissions. Check folder ownership.
  exit /b 1
)
if /i "%~1"=="--prepare-only" exit /b 0
start "" "%~dp0Foxium.exe"
exit /b %errorlevel%
