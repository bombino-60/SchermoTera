@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERRORE] Node.js non trovato nel PATH.
  echo Installa Node.js da https://nodejs.org e riprova.
  pause
  exit /b 1
)

title SchermoTera
echo Avvio SchermoTera...
echo.
node "server.mjs" %*
if errorlevel 1 (
  echo.
  echo [ERRORE] SchermoTera si e' chiuso in modo anomalo.
  pause
)
endlocal
