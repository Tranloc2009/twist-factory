@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE exit /b 1
"%TWIST_NODE%" "launch\studio.mjs" stop
if errorlevel 1 pause
