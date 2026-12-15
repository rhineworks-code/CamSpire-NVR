@echo off
rem CamSpire NVR unter Windows einrichten / aktualisieren - einfach doppelklicken.
rem Holt sich selbst Administratorrechte (fuer die Firewall-Freigabe), Windows fragt einmal nach.
net session >nul 2>&1
if %errorlevel% neq 0 (
  if "%~1"=="" (
    powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  ) else (
    powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
  )
  exit /b
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0camspire-windows.ps1" %*
