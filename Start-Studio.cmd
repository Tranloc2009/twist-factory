@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto error
"%TWIST_NODE%" "launch\studio.mjs" start %1
if errorlevel 1 goto error
exit /b 0
:error
echo Chay Setup-Studio.cmd neu Studio chua duoc cai dat.
if /i not "%~1"=="--no-browser" pause
exit /b 1
