<#
  CamSpire NVR unter Windows installieren, prüfen und aktualisieren.

  Einfach camspire-windows.cmd doppelklicken – oder in PowerShell:
      .\camspire-windows.ps1            # installieren bzw. aktualisieren (Grafikkarte automatisch)
      .\camspire-windows.ps1 -Cpu       # ohne Grafikkarte betreiben
      .\camspire-windows.ps1 -Check     # nur prüfen, nichts ändern

  Voraussetzung: Docker Desktop mit WSL 2 (Linux-Container) und – für die Grafikkarte –
  ein aktueller NVIDIA-Treiber unter Windows. Im WSL-Linux selbst wird KEIN NVIDIA-Treiber installiert.
#>
param([switch]$Cpu, [switch]$Check)

$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath $PSScriptRoot
$Image = 'ghcr.io/rhineworks-code/camspire-nvr:latest'
$Utf8 = New-Object System.Text.UTF8Encoding $false

function Info($m) { Write-Host "==> $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "    OK  $m" -ForegroundColor Green }
function Warn($m) { Write-Host "    !!  $m" -ForegroundColor Yellow }
function Stop-With($m) {
  Write-Host ""
  Write-Host "ABBRUCH: $m" -ForegroundColor Red
  Read-Host "Enter zum Beenden" | Out-Null
  exit 1
}
function Docker-Run([string[]]$A) {
  $out = & docker @A 2>&1 | Out-String
  return [pscustomobject]@{ Code = $LASTEXITCODE; Out = $out.Trim() }
}

# ---------- .env lesen/schreiben (ohne BOM, sonst liest Docker die erste Zeile falsch) ----------
$EnvFile = Join-Path $PSScriptRoot '.env'
$EnvLines = New-Object System.Collections.Generic.List[string]
if (Test-Path $EnvFile) { [System.IO.File]::ReadAllLines($EnvFile) | ForEach-Object { $EnvLines.Add($_) } }
function Get-EnvValue($key) {
  foreach ($l in $EnvLines) { if ($l -match "^$key=(.*)$") { return $Matches[1] } }
  return ''
}
function Set-EnvValue($key, $value, $comment) {
  for ($i = 0; $i -lt $EnvLines.Count; $i++) {
    if ($EnvLines[$i] -match "^$key=") { $EnvLines[$i] = "$key=$value"; return }
  }
  if ($comment) { $EnvLines.Add(''); $EnvLines.Add("# $comment") }
  $EnvLines.Add("$key=$value")
}
function Save-Env { [System.IO.File]::WriteAllLines($EnvFile, $EnvLines, $Utf8) }

Write-Host ""
Write-Host "  CamSpire NVR – Windows-Installation" -ForegroundColor White
Write-Host ""

# ---------- 1. Docker Desktop ----------
Info 'Docker Desktop prüfen'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Stop-With 'Docker ist nicht installiert. Docker Desktop installieren: https://www.docker.com/products/docker-desktop/'
}
$r = Docker-Run @('info', '--format', '{{.OSType}}|{{.KernelVersion}}|{{.ServerVersion}}')
if ($r.Code -ne 0) {
  Stop-With "Docker Desktop läuft nicht (oder startet noch). Docker Desktop öffnen, warten bis unten links 'Engine running' steht, dann erneut starten.`n$($r.Out)"
}
$ostype, $kernel, $dver = $r.Out.Split('|')
if ($ostype -ne 'linux') {
  Stop-With "Docker steht auf Windows-Containern. Im Docker-Symbol in der Taskleiste 'Switch to Linux containers…' wählen."
}
Ok "Docker $dver (Linux-Container)"
$wsl2 = $kernel -match 'WSL2|microsoft'
if ($wsl2) { Ok 'WSL 2 aktiv' }
else { Warn 'Docker Desktop läuft nicht mit WSL 2 (sondern Hyper-V). Die Grafikkarte geht NUR mit WSL 2: Docker Desktop -> Settings -> General -> "Use the WSL 2 based engine" einschalten.' }

# ---------- 2. NVIDIA unter Windows ----------
Info 'NVIDIA-Grafikkarte unter Windows prüfen'
$gpuName = ''; [double]$drv = 0
$smi = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
if (-not $smi -and (Test-Path "$env:SystemRoot\System32\nvidia-smi.exe")) { $smi = "$env:SystemRoot\System32\nvidia-smi.exe" }
if ($smi) {
  $q = & $smi --query-gpu=name,driver_version --format=csv,noheader 2>$null | Select-Object -First 1
  if ($q) {
    $gpuName, $drvText = ($q -split ',') | ForEach-Object { $_.Trim() }
    [double]::TryParse(($drvText -split '\.')[0], [ref]$drv) | Out-Null
    Ok "$gpuName, Treiber $drvText"
    if ($drv -lt 525) { Warn "Treiber zu alt für CamSpire (mindestens 525, besser aktuell). Neuen Treiber von nvidia.com/de-de/drivers installieren." }
  }
}
if (-not $gpuName) { Warn 'Keine NVIDIA-Grafikkarte bzw. kein NVIDIA-Treiber unter Windows gefunden – CamSpire läuft dann auf dem Prozessor.' }

# ---------- 3. Image laden ----------
if (-not $Check) {
  Info 'CamSpire-Image laden (beim ersten Mal einige GB, bitte warten)'
  & docker pull $Image
  if ($LASTEXITCODE -ne 0) { Stop-With 'Image konnte nicht geladen werden (Internetverbindung?).' }
}

# ---------- 4. Grafikkarte im Container testen ----------
$useGpu = $false
if ($Cpu) {
  Info 'Grafikkarte: per -Cpu abgeschaltet'
} elseif ($gpuName -and $wsl2) {
  Info 'Grafikkarte im Container testen'
  # Prüft genau das, was CamSpire braucht: CUDA-Treiber im Container laden und Grafikkarten zählen
  $py = "import ctypes;c=ctypes.CDLL('libcuda.so.1');n=ctypes.c_int();r=c.cuInit(0);c.cuDeviceGetCount(ctypes.byref(n));print('CUDA',r,n.value)"
  $t = Docker-Run @('run', '--rm', '--gpus', 'all', '--entrypoint', 'python3', $Image, '-c', $py)
  if ($t.Code -eq 0 -and $t.Out -match 'CUDA 0 [1-9]') {
    Ok 'Container kann die Grafikkarte nutzen (CUDA)'
    $useGpu = $true
  } else {
    Warn 'Die Grafikkarte ist im Container NICHT nutzbar. Meldung von Docker:'
    Write-Host ($t.Out -replace '(?m)^', '        ') -ForegroundColor DarkYellow
    Warn 'Häufige Ursachen:'
    Warn ' - NVIDIA-Treiber unter Windows veraltet -> aktuellen Game-Ready/Studio-Treiber installieren, neu starten'
    Warn ' - im WSL-Linux wurde ein NVIDIA-Linux-Treiber oder nvidia-container-toolkit installiert -> dort wieder entfernen'
    Warn ' - Docker Desktop veraltet -> aktualisieren; danach in PowerShell "wsl --update" und "wsl --shutdown"'
    Warn ' - Laptop mit zwei Grafikkarten: Energiesparmodus der NVIDIA-Karte / Standard-GPU in den Windows-Grafikeinstellungen'
    Warn 'CamSpire wird jetzt OHNE Grafikkarte eingerichtet. Nach dem Beheben dieses Skript einfach erneut starten.'
  }
}

if ($Check) {
  Write-Host ""
  if ($useGpu) { Ok 'Prüfung abgeschlossen: Grafikkarte nutzbar.' } else { Warn 'Prüfung abgeschlossen: CamSpire würde auf dem Prozessor laufen.' }
  Read-Host "Enter zum Beenden" | Out-Null
  exit 0
}

# ---------- 5. Einstellungen (.env) ----------
$webPort = Get-EnvValue 'CAMSPIRE_WEB_PORT'; if (-not $webPort) { $webPort = '5080' }
Info 'Einstellungen schreiben (.env)'
if ((Get-EnvValue 'UPDATE_TOKEN').Length -lt 10) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  Set-EnvValue 'UPDATE_TOKEN' (($bytes | ForEach-Object { $_.ToString('x2') }) -join '') 'Geheimes Token für den Updater (Update aus der App)'
  Ok 'Updater-Token erzeugt'
}
$files = 'docker-compose.windows.yml'
if ($useGpu) { $files += ';docker-compose.windows-gpu.yml' }
Set-EnvValue 'COMPOSE_FILE' $files 'Welche Compose-Dateien Docker verwendet (gesetzt von camspire-windows.ps1)'
Save-Env
if ($useGpu) { Ok 'Modus: mit Grafikkarte (CUDA + NVDEC, falls verfügbar)' } else { Ok 'Modus: Prozessor' }

# ---------- 6. Erste Konfiguration: WebRTC-Adresse des PCs ----------
$ip = ''
try {
  $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
         Select-Object -First 1).IPv4Address.IPAddress
} catch {}
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'config') | Out-Null
$cfg = Join-Path $PSScriptRoot 'config\config.yml'
if ($ip -and -not (Test-Path $cfg)) {
  # Docker Desktop leitet die Ports über Windows weiter – damit das Live-Bild per WebRTC auch von
  # Handy/Tablet im Heimnetz klappt, muss go2rtc die Windows-Adresse nennen.
  $port = Get-EnvValue 'CAMSPIRE_WEBRTC_PORT'; if (-not $port) { $port = '8555' }
  [System.IO.File]::WriteAllLines($cfg, @('webrtc:', '  candidates:', "    - `"${ip}:$port`""), $Utf8)
  Ok "WebRTC-Adresse auf ${ip}:$port gesetzt (änderbar unter Einstellungen -> Netzwerk)"
}

# ---------- 7. Starten ----------
Info 'CamSpire starten'
& docker compose up -d --remove-orphans
if ($LASTEXITCODE -ne 0) {
  if ($useGpu) {
    Warn 'Start mit Grafikkarte fehlgeschlagen – versuche es ohne.'
    Set-EnvValue 'COMPOSE_FILE' 'docker-compose.windows.yml'; Save-Env
    & docker compose up -d --remove-orphans
  }
  if ($LASTEXITCODE -ne 0) { Stop-With "CamSpire konnte nicht gestartet werden. Details: docker compose logs camspire`nFalls noch ein alter Container aus einem früheren Versuch existiert: docker rm -f camspire camspire-updater – dann dieses Skript erneut starten." }
}
& docker image prune -f | Out-Null

# ---------- 8. Firewall + Hinweise ----------
Info 'Windows-Firewall'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
  $web = $webPort
  $rtsp = Get-EnvValue 'CAMSPIRE_RTSP_PORT'; if (-not $rtsp) { $rtsp = '8554' }
  $rtc = Get-EnvValue 'CAMSPIRE_WEBRTC_PORT'; if (-not $rtc) { $rtc = '8555' }
  if (-not (Get-NetFirewallRule -DisplayName 'CamSpire NVR (TCP)' -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName 'CamSpire NVR (TCP)' -Direction Inbound -Protocol TCP -LocalPort $web, $rtsp, $rtc -Action Allow -Profile Private, Domain | Out-Null
    New-NetFirewallRule -DisplayName 'CamSpire NVR (UDP)' -Direction Inbound -Protocol UDP -LocalPort $rtc -Action Allow -Profile Private, Domain | Out-Null
    Ok "Ports $web, $rtsp, $rtc im privaten Netz freigegeben"
  } else { Ok 'Freigaben sind schon vorhanden' }
} else {
  Warn 'Für den Zugriff von Handy/Tablet die Ports in der Firewall freigeben: dieses Skript einmal "Als Administrator ausführen".'
}

try {
  $ds = Get-Content "$env:APPDATA\Docker\settings-store.json" -Raw -ErrorAction Stop | ConvertFrom-Json
  if ($ds.AutoStart -ne $true) { Warn 'Docker Desktop startet nicht automatisch: Settings -> General -> "Start Docker Desktop when you sign in to your computer" einschalten.' }
} catch {}

Write-Host ""
Write-Host "  Fertig! CamSpire läuft." -ForegroundColor Green
Write-Host "  Auf diesem PC:   http://localhost:$webPort"
if ($ip) { Write-Host "  Im Heimnetz:     http://${ip}:$webPort" }
Write-Host ""
Write-Host "  Wichtig für den Dauerbetrieb unter Windows:" -ForegroundColor White
Write-Host "   - Docker Desktop läuft erst nach der Windows-Anmeldung -> PC nicht abmelden, nur sperren."
Write-Host "   - Energiesparmodus/Ruhezustand im Netzbetrieb abschalten, sonst stoppt die Aufnahme."
Write-Host "   - Updates: in der App (Einstellungen -> Updates) oder dieses Skript erneut starten."
Write-Host ""
Start-Process "http://localhost:$webPort" | Out-Null
Read-Host "Enter zum Beenden" | Out-Null
