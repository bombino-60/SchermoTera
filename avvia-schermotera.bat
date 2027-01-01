@echo off
setlocal
cd /d "%~dp0"

rem Preferisce il Node.js portatile incluso nel pacchetto (cartella runtime).
set "NODE_EXE=%~dp0runtime\node.exe"
if exist "%NODE_EXE%" goto run

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Node.js non trovato.
  echo Usa il pacchetto con runtime\node.exe oppure installa Node.js da https://nodejs.org
  pause
  exit /b 1
)
set "NODE_EXE=node"

:run
title SchermoTera
echo Avvio SchermoTera...
echo.
"%NODE_EXE%" "server.mjs" %*
if errorlevel 1 (
  echo.
  echo [ERRORE] SchermoTera si e' chiuso in modo anomalo.
  pause
)
endlocal
