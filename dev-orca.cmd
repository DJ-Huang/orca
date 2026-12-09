@echo off
setlocal
title Orca dev

rem Launch the Orca dev build from this checkout. Keep the window open; closing it stops Orca dev.

cd /d "%~dp0"

if not exist "package.json" goto :no_repo

rem pnpm's corepack shim in Program Files is broken on this machine, so prefer the npm-installed binary.
set "PNPM=%APPDATA%\npm\node_modules\pnpm\pnpm.exe"
if exist "%PNPM%" goto :have_pnpm
set "PNPM=pnpm"

:have_pnpm
echo.
echo   repo   : %CD%
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD 2^>nul') do echo   branch : %%b
echo   pnpm   : %PNPM%
echo.
echo Starting Electron in dev mode. Keep this window open; closing it stops Orca dev.
echo.

"%PNPM%" dev %*
set "CODE=%ERRORLEVEL%"

echo.
echo Orca dev exited with code %CODE%.
pause
exit /b %CODE%

:no_repo
echo.
echo No package.json next to this script (%CD%).
pause
exit /b 1
