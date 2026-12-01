@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto setup
"%TWIST_NODE%" "launch\setup-voice.mjs"
if errorlevel 1 goto error
exit /b 0
:setup
echo Chay Setup-Studio.cmd truoc khi cai giong Viet.
:error
if /i not "%~1"=="--no-pause" pause
exit /b 1
