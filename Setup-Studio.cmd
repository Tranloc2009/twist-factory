@echo off
setlocal
cd /d "%~dp0"
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto portable
"%TWIST_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=23?0:1)" >nul 2>&1
if errorlevel 1 goto portable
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
rem npm chay script cai dat cua goi (vd: esbuild chay "node install.js") nen thu muc chua node.exe phai co trong PATH, neu khong se bao "node is not recognized".
for %%D in ("%TWIST_NODE%") do set "PATH=%%~dpD;%PATH%"
"%TWIST_NODE%" "%TWIST_NPM%" ci --no-audit --no-fund
if errorlevel 1 goto error
"%TWIST_NODE%" "node_modules\typescript\bin\tsc" --noEmit
if errorlevel 1 goto error
"%TWIST_NODE%" "node_modules\vite\bin\vite.js" build
if errorlevel 1 goto error
echo.
echo Kiem tra may truoc khi xong...
set "TWIST_BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "TWIST_BROWSER=Edge"
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "TWIST_BROWSER=Edge"
if defined TWIST_BROWSER (echo Da thay trinh duyet de dung phim: %TWIST_BROWSER%.) else (echo CANH BAO: Chua thay Chrome hay Edge. Studio can Chrome hoac Edge de dung MP4 - cai Chrome tai google.com/chrome hoac dung Edge co san tren Windows 10/11, roi chay lai Setup-Studio.cmd.)
where powershell >nul 2>&1
if not errorlevel 1 powershell -NoProfile -Command "try { if ((Get-PSDrive %SystemDrive:~0,1%).Free -lt 10GB) { exit 2 } } catch { exit 0 }" >nul 2>&1
if errorlevel 2 echo CANH BAO: O %SystemDrive% con it hon 10 GB trong. Phim Full HD + cache segment co the lam day o - don bot file hoac giam TWIST_CACHE_MAX_GB roi chay lai.
echo Nho: dong ho Windows phai dung gio (Cai dat ^> Time ^& language) thi giong Edge TTS moi doc duoc; sai gio qua 5 phut co the bi tu choi.
echo Cai dat xong. Bam Start-Studio.cmd de mo.
exit /b 0
:error
echo Cai dat that bai. Kiem tra ket noi va chay lai Setup-Studio.cmd.
if /i not "%~1"=="--no-pause" pause
exit /b 1
