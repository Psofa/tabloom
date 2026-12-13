@echo off
setlocal
set "bin=%~dp0bin\tabloom-windows-amd64.exe"
if "%~1"=="install" goto register
if "%~1"=="uninstall" goto register
if "%~1"=="demo" goto demo
if "%~1"=="query" goto request
if "%~1"=="call" goto request
echo Usage: tabloom.cmd install / demo / query NAME [INPUT] / call NAME / uninstall
exit /b 1
:register
"%bin%" "%~1" @ID@
if errorlevel 1 exit /b 1
echo Tabloom %~1 OK
exit /b 0
:demo
"%bin%" query demo
exit /b %errorlevel%
:request
"%bin%" %*
exit /b %errorlevel%
