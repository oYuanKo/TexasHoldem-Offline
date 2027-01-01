@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "TexasHoldem.html" (
  node ".\scripts\build-table.mjs"
  if errorlevel 1 (
    echo Open the bundled TexasHoldem.html or rebuild with Node.js 22.11 or newer.
    pause
    popd
    exit /b 1
  )
)
start "" "%CD%\TexasHoldem.html"
popd
endlocal
