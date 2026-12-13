@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -Practice
set "duoquestExitCode=%errorlevel%"
if not "%duoquestExitCode%"=="0" (
    echo.
    echo DuoQuest practice could not start. Keep the error above for troubleshooting.
    pause
)
exit /b %duoquestExitCode%
