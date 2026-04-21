@echo off
setlocal
cd /d "%~dp0\.."
powershell -ExecutionPolicy Bypass -File ".\tools\run-e2e-tests.ps1"
set EXITCODE=%ERRORLEVEL%
exit /b %EXITCODE%