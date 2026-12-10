@echo off
rem CamSpire NVR unter Windows installieren / aktualisieren - einfach doppelklicken.
rem Fuer die Firewall-Freigabe: Rechtsklick -> "Als Administrator ausfuehren".
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0camspire-windows.ps1" %*
