@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto error
if not exist "dist\index.html" goto notinstalled
if not exist "node_modules\@remotion\renderer\package.json" goto notinstalled
echo Dang mo Studio tai http://127.0.0.1:4177 ...
"%TWIST_NODE%" "launch\studio.mjs" start %1
if errorlevel 1 goto error
exit /b 0
:notinstalled
echo Chua cai dat xong: thieu giao dien hoac goi dung phim. Chay Setup-Studio.cmd truoc.
if /i not "%~1"=="--no-browser" pause
exit /b 1
:error
echo Chay Setup-Studio.cmd neu Studio chua duoc cai dat.
if /i not "%~1"=="--no-browser" pause
exit /b 1
