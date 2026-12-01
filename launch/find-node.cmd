@echo off
set "TWIST_NODE="
set "TWIST_PORTABLE=%CD%\data\runtime\node-v24.13.0-win-x64\node.exe"
if exist "%TWIST_PORTABLE%" set "TWIST_NODE=%TWIST_PORTABLE%"
if not defined TWIST_NODE if exist "%ProgramFiles%\nodejs\node.exe" set "TWIST_NODE=%ProgramFiles%\nodejs\node.exe"
if not defined TWIST_NODE for /f "delims=" %%P in ('where.exe node.exe 2^>nul') do if not defined TWIST_NODE set "TWIST_NODE=%%P"
