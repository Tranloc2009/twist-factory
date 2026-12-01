@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto portable
for %%D in ("%TWIST_NODE%") do set "TWIST_NPM=%%~dpDnode_modules\npm\bin\npm-cli.js"
if exist "%TWIST_NPM%" goto install
:portable
set "DIST=node-v24.13.0-win-x64"
if not exist "data\runtime" mkdir "data\runtime"
echo Dang tai Node.js tu nodejs.org...
curl.exe -fLsS --max-time 120 "https://nodejs.org/dist/v24.13.0/%DIST%.zip" -o "data\runtime\%DIST%.zip"
if errorlevel 1 goto error
certutil -hashfile "data\runtime\%DIST%.zip" SHA256 | findstr /i "ca2742695be8de44027d71b3f53a4bdb36009b95575fe1ae6f7f0b5ce091cb88" >nul
if errorlevel 1 goto error
tar.exe -xf "data\runtime\%DIST%.zip" -C "data\runtime"
if errorlevel 1 goto error
set "TWIST_NODE=%CD%\data\runtime\%DIST%\node.exe"
set "TWIST_NPM=%CD%\data\runtime\%DIST%\node_modules\npm\bin\npm-cli.js"
:install
"%TWIST_NODE%" "%TWIST_NPM%" ci --no-audit --no-fund
if errorlevel 1 goto error
"%TWIST_NODE%" "node_modules\typescript\bin\tsc" --noEmit
if errorlevel 1 goto error
"%TWIST_NODE%" "node_modules\vite\bin\vite.js" build
if errorlevel 1 goto error
echo Cai dat xong. Bam Start-Studio.cmd de mo.
exit /b 0
:error
echo Cai dat that bai. Kiem tra ket noi va chay lai Setup-Studio.cmd.
if /i not "%~1"=="--no-pause" pause
exit /b 1
