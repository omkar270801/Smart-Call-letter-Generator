@echo off
setlocal
title Smart Call Letter Generator
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found in PATH.
  echo Install or restore Node.js, then run this file again.
  pause
  exit /b 1
)

if not exist "client\node_modules\.bin\tsc.cmd" goto :missing_dependencies
if not exist "client\node_modules\.bin\vite.cmd" goto :missing_dependencies
if not exist "server\node_modules\.bin\tsc.cmd" goto :missing_dependencies
if not exist "server\node_modules\.bin\prisma.cmd" goto :missing_dependencies

rem An old server keeps the previous API routes in memory, which can cause
rem browser 404 errors after the project has been updated.
set "PORT_PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /r /c:":5000 .*LISTENING"') do set "PORT_PID=%%P"
if defined PORT_PID (
  echo.
  echo A program is already using http://localhost:5000 ^(process %PORT_PID%^).
  choice /C YN /N /M "Stop it and start the updated Call Letter Generator"
  if errorlevel 2 (
    echo Startup cancelled. Close the existing server and run this file again.
    pause
    exit /b 1
  )
  taskkill /PID %PORT_PID% /T /F >nul 2>&1
  if errorlevel 1 (
    echo Unable to stop the existing server. Close it manually and run this file again.
    pause
    exit /b 1
  )
  timeout /t 1 /nobreak >nul
)

echo Building the client...
pushd client
call node_modules\.bin\tsc.cmd -b
if errorlevel 1 goto :build_failed
call node_modules\.bin\vite.cmd build
if errorlevel 1 goto :build_failed
popd

echo Building the server...
pushd server
call node_modules\.bin\prisma.cmd generate --schema prisma\schema.prisma
if errorlevel 1 goto :build_failed
call node_modules\.bin\tsc.cmd
if errorlevel 1 goto :build_failed
popd

set "NODE_ENV=production"
echo.
echo Starting Smart Call Letter Generator at http://localhost:5000
start "" http://localhost:5000
node server\dist\index.js
set "exit_code=%errorlevel%"
echo.
echo The server stopped with exit code %exit_code%.
pause
exit /b %exit_code%

:missing_dependencies
echo Required local project dependencies are missing.
echo This launcher does not install anything. Restore the node_modules folders and try again.
pause
exit /b 1

:build_failed
popd
echo.
echo Build failed. See the error above.
pause
exit /b 1
