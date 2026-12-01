@echo off
setlocal
cd /d "%~dp0"
echo ============================================
echo  TWIST FACTORY - Chay 1 click
echo  Chi can double-click file nay, khong can
echo  mo PowerShell hay go lenh gi ca.
echo ============================================
echo.
if not exist "%~dp0Setup-Studio.cmd" goto notextracted
if not exist "%~dp0launchind-node.cmd" goto notextracted
goto extracted
:notextracted
echo.
echo ============================================
echo  File nay dang chay tai:
echo  %~dp0
echo  (thu muc tam - co nghia la ban dang mo file
echo  trong file ZIP chua giai nen.)
echo.
echo  Dang tim ban da giai nen tren may...
set "TWIST_FOUND="
for %%C in ("%USERPROFILE%\Desktop\twist-factory-offline-production-upgrade" "%USERPROFILE%\Desktop\twist-factory" "%USERPROFILE%\Downloads\twist-factory-offline-production-upgrade" "C:\twist-factory" "C:\twist-factory-offline-production-upgrade" "C:\loc\twist-factory-offline-production-upgrade" "C:\loc\twist-factory") do if not defined TWIST_FOUND if exist "%%~C\Setup-Studio.cmd" if exist "%%~C\launch\find-node.cmd" set "TWIST_FOUND=%%~C"
if defined TWIST_FOUND goto foundcopy
echo  Khong tim thay ban da giai nen.
echo.
echo  Lam theo cac buoc sau:
echo  1. Dong cua so nay lai.
echo  2. Chuot phai vao file ZIP twist-factory,
echo     chon Extract All, chon Desktop.
echo  3. Mo thu muc vua giai nen tren Desktop,
echo     double-click lai file nay.
echo ============================================
pause
exit /b 1
:foundcopy
echo.
echo  Tim thay ban da giai nen tai:
echo  %TWIST_FOUND%
echo  Dang mo lai tu do, cua so nay se tat.
echo ============================================
start "" "%TWIST_FOUND%\Chay-Twist-Factory.cmd"
exit /b 0
:extracted
echo [Buoc 1/4] Kiem tra Node.js...
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto needsetup
"%TWIST_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=23?0:1)" >nul 2>&1
if errorlevel 1 goto needsetup
goto nodeok
:needsetup
echo Chua co Node.js 23 tro len. Dang cai dat (can mang de tai Node neu may chua co)...
call "%~dp0Setup-Studio.cmd" --no-pause
if errorlevel 1 goto error
call "%~dp0launch\find-node.cmd"
if not defined TWIST_NODE goto error
"%TWIST_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=23?0:1)" >nul 2>&1
if errorlevel 1 goto error
:nodeok
echo Da co Node.js.
echo.
echo [Buoc 2/4] Kiem tra trinh duyet de dung phim...
set "TWIST_BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "TWIST_BROWSER=Chrome"
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "TWIST_BROWSER=Edge"
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "TWIST_BROWSER=Edge"
if defined TWIST_BROWSER (echo Da thay trinh duyet de dung phim: %TWIST_BROWSER%.) else (echo CANH BAO: Chua thay Chrome hay Edge. Studio can Chrome hoac Edge de dung MP4 - cai Chrome tai google.com/chrome hoac dung Edge co san tren Windows 10/11. Van mo duoc Studio, nhung dung phim se loi.)
echo.
echo [Buoc 3/4] Kiem tra goi cai dat...
if exist "node_modules\@remotion\renderer\package.json" if exist "dist\index.html" goto installok
echo Chua cai dat du - dang cai dat (lan dau co the mat vai phut, dung tat cua so)...
call "%~dp0Setup-Studio.cmd" --no-pause
if errorlevel 1 goto error
if not exist "node_modules\@remotion\renderer\package.json" goto error
if not exist "dist\index.html" goto error
:installok
echo Da cai dat day du.
echo.
echo [Buoc 4/4] Dang mo Studio...
"%TWIST_NODE%" "launch\studio.mjs" start
if errorlevel 1 goto error
echo.
echo ============================================
echo  Studio dang chay tai http://127.0.0.1:4177
echo  Trinh duyet se tu mo.
echo  De cua so nay mo trong luc xai. Khi xai xong,
echo  bam phim bat ky de tat Studio.
echo  Neu dong cua so bang nut X thi Studio van
echo  chay nen - chay Stop-Studio.cmd de tat han.
echo  Nho: dong ho Windows phai dung gio thi giong
echo  Edge TTS moi doc duoc.
echo ============================================
pause >nul
echo Dang tat Studio...
"%TWIST_NODE%" "launch\studio.mjs" stop
echo Da tat Studio. Dong cua so nay lai.
pause
exit /b 0
:error
echo.
echo ============================================
echo  Gap loi roi. Doc thong bao loi o tren truoc
echo  khi dong cua so nay.
echo  - Loi mang (tai Node/goi npm that bai): kiem
echo    tra wifi roi chay lai file nay.
echo  - Loi cong 4177 dang co Studio khac: tat
echo    Studio kia hoac chay Stop-Studio.cmd roi
echo    chay lai file nay.
echo  - Van loi: chup man hinh cua so nay gui lai.
echo ============================================
pause
exit /b 1
