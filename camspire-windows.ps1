﻿<#
  CamSpire NVR unter Windows einrichten, prüfen und aktualisieren – mit Systemcheck und Empfehlung.

  Einfach camspire-windows.cmd doppelklicken – oder in PowerShell:
      .\camspire-windows.ps1                    # geführte Einrichtung (auch zum Wechseln der Variante)
      .\camspire-windows.ps1 -Check             # nur prüfen und empfehlen, nichts ändern
      .\camspire-windows.ps1 -Variant cpu       # ohne Rückfrage: gpu | cpu | lite
      .\camspire-windows.ps1 -Variant gpu -Ki   # zusätzlich lokale KI (Ollama) einrichten
      .\camspire-windows.ps1 -Cpu               # wie -Variant cpu (älterer Schalter)

  Voraussetzung: Docker Desktop mit WSL 2 (Linux-Container) und – für die Grafikkarte –
  ein aktueller NVIDIA-Treiber unter Windows. Im WSL-Linux selbst wird KEIN NVIDIA-Treiber installiert.
#>
param([switch]$Cpu, [switch]$Check, [ValidateSet('', 'gpu', 'cpu', 'lite')][string]$Variant = '', [switch]$Ki, [switch]$NoKi, [switch]$AfterReboot)

$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath $PSScriptRoot
$Utf8 = New-Object System.Text.UTF8Encoding $false
if ($Cpu -and -not $Variant) { $Variant = 'cpu' }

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
function Ask($q, $def) { $a = Read-Host "$q"; if ([string]::IsNullOrWhiteSpace($a)) { return "$def" } return $a.Trim() }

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
Write-Host "  CamSpire NVR – Einrichtung unter Windows" -ForegroundColor White
Write-Host ""

# ---------- 1. Docker Desktop ----------
Info 'Systemcheck: Docker Desktop'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Stop-With 'Docker ist nicht installiert. Docker Desktop installieren: https://www.docker.com/products/docker-desktop/'
}
if ($AfterReboot) { Write-Host '  Weiter nach dem Neustart: Docker Desktop ist installiert, jetzt wird CamSpire eingerichtet.'; Write-Host '' }
$fmt = '{{.OSType}}|{{.KernelVersion}}|{{.ServerVersion}}|{{.NCPU}}|{{.MemTotal}}'
$r = Docker-Run @('info', '--format', $fmt)
if ($r.Code -ne 0) {
  # Docker Desktop installiert, aber nicht gestartet -> starten und warten
  $dd = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
  if (Test-Path $dd) {
    Write-Host '    Docker Desktop wird gestartet – das kann beim ersten Mal ein paar Minuten dauern …'
    Start-Process $dd | Out-Null
    $limit = if ($AfterReboot) { 420 } else { 240 }
    for ($s = 0; $s -lt $limit; $s += 5) {
      Start-Sleep 5
      $r = Docker-Run @('info', '--format', $fmt)
      if ($r.Code -eq 0) { break }
      Write-Host '.' -NoNewline
    }
    Write-Host ''
  }
}
if ($r.Code -ne 0) {
  Stop-With "Docker Desktop läuft nicht (oder startet noch). Docker Desktop öffnen, warten bis unten links 'Engine running' steht, dann erneut starten.`n$($r.Out)"
}
$ostype, $kernel, $dver, $dcpu, $dmem = $r.Out.Split('|')
if ($ostype -ne 'linux') {
  Stop-With "Docker steht auf Windows-Containern. Im Docker-Symbol in der Taskleiste 'Switch to Linux containers…' wählen."
}
Ok "Docker $dver (Linux-Container)"
$wsl2 = $kernel -match 'WSL2|microsoft'
if ($wsl2) { Ok 'WSL 2 aktiv' }
else { Warn 'Docker Desktop läuft nicht mit WSL 2 (sondern Hyper-V). Die Grafikkarte geht NUR mit WSL 2: Docker Desktop -> Settings -> General -> "Use the WSL 2 based engine" einschalten.' }

# ---------- 2. Prozessor, Arbeitsspeicher, Festplatte ----------
Info 'Systemcheck: Leistung und Speicherplatz'
$cpuName = ''; try { $cpuName = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name.Trim() } catch {}
[int]$cores = 0; [int]::TryParse($dcpu, [ref]$cores) | Out-Null
[double]$memB = 0; [double]::TryParse($dmem, [ref]$memB) | Out-Null
$ram = [int][math]::Floor($memB / 1GB)
$hostRam = 0; try { $hostRam = [int][math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB) } catch {}
Ok "Prozessor: $cpuName ($cores Kerne für Docker)"
Ok "Arbeitsspeicher für Docker: $ram GB (PC gesamt: $hostRam GB)"
if ($hostRam -gt 0 -and $ram -lt [math]::Min(8, $hostRam - 2)) {
  Warn "Docker darf nur $ram GB nutzen – das Limit steht in %USERPROFILE%\.wslconfig (memory=…)."
}
$drive = (Split-Path -Qualifier $env:LOCALAPPDATA)   # dort liegt die WSL-Festplatte von Docker Desktop
$free = 0; try { $free = [int][math]::Floor((Get-PSDrive ($drive.TrimEnd(':'))).Free / 1GB) } catch {}
Ok "Freier Platz auf ${drive}: $free GB (Images und Aufnahmen)"

# ---------- 3. NVIDIA unter Windows ----------
Info 'Systemcheck: NVIDIA-Grafikkarte'
$gpuName = ''; [double]$drv = 0; [int]$vram = 0
$smi = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
if (-not $smi -and (Test-Path "$env:SystemRoot\System32\nvidia-smi.exe")) { $smi = "$env:SystemRoot\System32\nvidia-smi.exe" }
if ($smi) {
  $q = & $smi --query-gpu=name,driver_version,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1
  if ($q) {
    $gpuName, $drvText, $vramText = ($q -split ',') | ForEach-Object { $_.Trim() }
    [double]::TryParse(($drvText -split '\.')[0], [ref]$drv) | Out-Null
    [int]::TryParse($vramText, [ref]$vram) | Out-Null
    Ok "$gpuName, $([math]::Round($vram / 1024)) GB Grafikspeicher, Treiber $drvText"
    if ($drv -lt 525) { Warn "Treiber zu alt für CamSpire (mindestens 525, besser aktuell). Neuen Treiber von nvidia.com/de-de/drivers installieren." }
  }
}
if (-not $gpuName) { Warn 'Keine NVIDIA-Grafikkarte bzw. kein NVIDIA-Treiber unter Windows gefunden.' }

# Grafikkarte im Container testen – mit einem kleinen Test-Image, BEVOR das große CamSpire-Image geladen wird
$gpuOk = $false
if ($gpuName -and $wsl2 -and $Variant -ne 'cpu' -and $Variant -ne 'lite') {
  Info 'Grafikkarte im Container testen (kleines Test-Image, ca. 50 MB)'
  # Prüft genau das, was CamSpire braucht: CUDA-Treiber im Container laden und Grafikkarten zählen
  $py = "import ctypes;c=ctypes.CDLL('libcuda.so.1');n=ctypes.c_int();r=c.cuInit(0);c.cuDeviceGetCount(ctypes.byref(n));print('CUDA',r,n.value)"
  $t = Docker-Run @('run', '--rm', '--gpus', 'all', 'python:3.12-slim', 'python3', '-c', $py)
  if ($t.Code -eq 0 -and $t.Out -match 'CUDA 0 [1-9]') {
    Ok 'Container kann die Grafikkarte nutzen (CUDA)'
    $gpuOk = $true
  } else {
    Warn 'Die Grafikkarte ist im Container NICHT nutzbar. Meldung von Docker:'
    Write-Host ($t.Out -replace '(?m)^', '        ') -ForegroundColor DarkYellow
    Warn 'Häufige Ursachen:'
    Warn ' - NVIDIA-Treiber unter Windows veraltet -> aktuellen Game-Ready/Studio-Treiber installieren, neu starten'
    Warn ' - im WSL-Linux wurde ein NVIDIA-Linux-Treiber oder nvidia-container-toolkit installiert -> dort wieder entfernen'
    Warn ' - Docker Desktop veraltet -> aktualisieren; danach in PowerShell "wsl --update" und "wsl --shutdown"'
    Warn ' - Laptop mit zwei Grafikkarten: Energiesparmodus der NVIDIA-Karte / Standard-GPU in den Windows-Grafikeinstellungen'
  }
}

# ---------- 4. Empfehlung ----------
$cur = Get-EnvValue 'CAMSPIRE_VARIANT'
[int]$cams = 4
if (-not $Variant -or $Check) {
  [int]::TryParse((Ask '    Wie viele Kameras möchtest du ungefähr anschließen? [4]' 4), [ref]$cams) | Out-Null
  if ($cams -le 0) { $cams = 4 }
}
$rec = 'lite'; $why = New-Object System.Collections.Generic.List[string]
if ($gpuOk) {
  $rec = 'gpu'; $why.Add('NVIDIA-Grafikkarte ist nutzbar: Erkennung und Video-Dekodierung laufen dort – der Prozessor bleibt frei.')
  if ($vram -lt 3000) { $why.Add("Mit $([math]::Round($vram / 1024)) GB Grafikspeicher wird es knapp – lokale KI-Beschreibungen eher nicht.") }
} elseif ($ram -ge 6 -and $cores -ge 4) {
  $rec = 'cpu'; $why.Add("Keine nutzbare Grafikkarte, aber genug Leistung ($cores Kerne, $ram GB) für alle Funktionen auf dem Prozessor.")
} else {
  $why.Add("Keine nutzbare Grafikkarte und eher wenig Leistung ($cores Kerne, $ram GB): die schlanke Variante schont das System.")
}
if (-not $gpuOk -and $cams -gt 6) {
  $why.Add("$cams Kameras ohne Grafikkarte: Erkennung nur bei Bewegung (Standard) und pro Kamera eine niedrige Erkennungs-Bildrate einstellen.")
  if ($rec -eq 'cpu' -and $cores -lt 8) { $rec = 'lite'; $why.Add("Für so viele Kameras auf $cores Kernen ist Lite die bessere Wahl.") }
}
$sizes = @{ gpu = 9; cpu = 3; lite = 2 }
if ($free -gt 0 -and $free -lt $sizes[$rec] + 5) {
  $why.Add("Nur $free GB frei – das reicht knapp. Erst Platz schaffen (Docker Desktop -> Troubleshoot -> Clean / Purge data).")
  if ($rec -eq 'gpu' -and $free -ge 8) { $rec = 'cpu'; $why.Add('Deshalb empfohlen: Prozessor-Variante.') }
}
if ($free -gt 0 -and $free -lt $cams * 20) { $why.Add("Für Aufnahmen von $cams Kameras ist $free GB wenig – später ein NAS unter Einstellungen -> Speicher einbinden.") }

$names = @{ gpu = 'Grafikkarte'; cpu = 'Prozessor'; lite = 'Lite' }
Write-Host ""
Write-Host "  Varianten (Größe auf der Festplatte, ca.)" -ForegroundColor White
$rows = @(
  @('gpu', '1', 'Grafikkarte   ~9 GB', 'alle Funktionen, KI + Video auf der NVIDIA-Karte'),
  @('cpu', '2', 'Prozessor     ~3 GB', 'alle Funktionen, KI auf dem Prozessor (ohne CUDA)'),
  @('lite', '3', 'Lite          ~2 GB', 'Objekte, Gesichter, Kennzeichen; ohne Bildsuche + Geräusche'))
foreach ($x in $rows) {
  $mark = if ($x[0] -eq $rec) { ' * ' } else { '   ' }
  $line = "$mark$($x[1])) $($x[2])   $($x[3])"
  if ($x[0] -eq $cur) { $line += '  (installiert)' }
  if ($x[0] -eq $rec) { Write-Host $line -ForegroundColor Green } else { Write-Host $line }
}
Write-Host ""
Write-Host "  Empfehlung: $($names[$rec])" -ForegroundColor Green
foreach ($w in $why) { Write-Host "   - $w" }
Write-Host ""

if ($Check) {
  Write-Host '  Nur geprüft – nichts geändert. Einrichten: camspire-windows.cmd doppelklicken.'
  Read-Host "Enter zum Beenden" | Out-Null
  exit 0
}

if (-not $Variant) {
  $def = @{ gpu = '1'; cpu = '2'; lite = '3' }[$rec]
  switch (Ask "  Welche Variante installieren? [1/2/3, Enter = $def]" $def) {
    '1' { $Variant = 'gpu' } '2' { $Variant = 'cpu' } '3' { $Variant = 'lite' } default { $Variant = $rec }
  }
}
if ($Variant -eq 'gpu' -and -not $gpuOk) {
  Warn 'Die Grafikkarten-Variante braucht eine im Container nutzbare NVIDIA-Karte – nehme stattdessen „Prozessor“.'
  $Variant = 'cpu'
}

# ---------- 5. Zusatz: lokale KI (Ollama) ----------
$useKi = $false; $model = ''
$otherOllama = (& docker ps -a --format '{{.Names}}' 2>$null) | Where-Object { $_ -match 'ollama' -and $_ -ne 'camspire-ollama' } | Select-Object -First 1
if ($Variant -eq 'gpu') {
  $model = if ($vram -ge 10000) { 'qwen3-vl:8b-instruct' } elseif ($vram -ge 6000) { 'qwen3-vl:4b-instruct' } else { 'qwen3-vl:2b-instruct' }
  if ($Ki) { $useKi = $true }
  elseif (-not $NoKi) {
    Write-Host ""
    Write-Host "  Zusatz: lokale KI-Beschreibungen (optional)" -ForegroundColor White
    Write-Host "   Beschreibt Ereignisse in einem Satz („Person mit Paket am Vordereingang“) und filtert Fehlalarme."
    Write-Host "   Läuft komplett lokal auf der Grafikkarte. Empfohlenes Modell für $([math]::Round($vram / 1024)) GB: $model"
    if ($otherOllama) { Write-Host "   Hinweis: Es gibt schon einen Ollama-Container ($otherOllama) – den kannst du auch in den Einstellungen eintragen." }
    $d = if (-not $otherOllama -and $vram -ge 6000) { 'j' } else { 'n' }
    $useKi = (Ask "   Einrichten? [j/n, Enter = $d]" $d) -match '^(j|ja|y|yes)$'
  }
} elseif ($Ki) {
  Warn 'Lokale KI gibt es nur mit der Grafikkarten-Variante (auf dem Prozessor viel zu langsam) – übersprungen.'
}

# ---------- 6. Einstellungen (.env) ----------
$webPort = Get-EnvValue 'CAMSPIRE_WEB_PORT'; if (-not $webPort) { $webPort = '5080' }
Info 'Einstellungen schreiben (.env)'
if ((Get-EnvValue 'UPDATE_TOKEN').Length -lt 10) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  Set-EnvValue 'UPDATE_TOKEN' (($bytes | ForEach-Object { $_.ToString('x2') }) -join '') 'Geheimes Token für den Updater (Update aus der App)'
  Ok 'Updater-Token erzeugt'
}
$tag = @{ gpu = 'latest'; cpu = 'cpu'; lite = 'lite' }[$Variant]
Set-EnvValue 'CAMSPIRE_VARIANT' $Variant 'Image-Variante (gesetzt von camspire-windows.ps1): gpu | cpu | lite'
Set-EnvValue 'CAMSPIRE_IMAGE_TAG' $tag
$files = 'docker-compose.windows.yml'
if ($Variant -eq 'gpu') { $files += ';docker-compose.windows-gpu.yml' }
Set-EnvValue 'COMPOSE_FILE' $files 'Welche Compose-Dateien Docker verwendet (gesetzt von camspire-windows.ps1)'
if ($useKi) { Set-EnvValue 'COMPOSE_PROFILES' 'ki' 'Zusätze: ki = lokale KI (Ollama)' }
elseif (Get-EnvValue 'COMPOSE_PROFILES') { Set-EnvValue 'COMPOSE_PROFILES' '' }
if (-not (Get-EnvValue 'CAMSPIRE_MEM_LIMIT')) {
  # Arbeitsspeicher begrenzen (Docker Desktop hat ohnehin nur einen Teil des PCs) – CamSpire räumt darunter selbst auf
  $ml = [math]::Max(3, [int][math]::Floor($ram * 0.8))
  Set-EnvValue 'CAMSPIRE_MEM_LIMIT' "${ml}g" 'Obergrenze Arbeitsspeicher für CamSpire (0 = keine)'
  Ok "Arbeitsspeicher-Grenze: $ml GB – änderbar in .env (CAMSPIRE_MEM_LIMIT)"
}
Save-Env
Ok "Variante: $($names[$Variant]) (Image :$tag)$(if ($useKi) { ', mit lokaler KI' })"

# ---------- 7. Erste Konfiguration: WebRTC-Adresse des PCs, ggf. KI ----------
$ip = ''; $lan = ''
try {
  $nic = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
  $ip = $nic.IPv4Address.IPAddress
  # Heimnetz für die Kamerasuche (Docker Desktop sieht es nicht selbst), höchstens /22
  $pl = [int]$nic.IPv4Address.PrefixLength; if ($pl -lt 22) { $pl = 24 }
  $b = ([System.Net.IPAddress]::Parse($ip)).GetAddressBytes(); [array]::Reverse($b)
  $mask = [uint32]([math]::Pow(2, 32) - [math]::Pow(2, 32 - $pl))
  $n = [uint32]([BitConverter]::ToUInt32($b, 0) -band $mask)
  $nb = [BitConverter]::GetBytes([uint32]$n); [array]::Reverse($nb)
  $lan = "$(([System.Net.IPAddress]::new($nb)).ToString())/$pl"
} catch {}
if ($lan) {
  Set-EnvValue 'CAMSPIRE_LAN' $lan 'Heimnetz für die Kamerasuche (gesetzt von camspire-windows.ps1)'; Save-Env
  Ok "Heimnetz für die Kamerasuche: $lan"
}
New-Item -ItemType Directory -Force -Path (Join-Path $PSScriptRoot 'config') | Out-Null
$cfg = Join-Path $PSScriptRoot 'config\config.yml'
if (-not (Test-Path $cfg)) {
  $lines = New-Object System.Collections.Generic.List[string]
  if ($ip) {
    # Docker Desktop leitet die Ports über Windows weiter – damit das Live-Bild per WebRTC auch von
    # Handy/Tablet im Heimnetz klappt, muss go2rtc die Windows-Adresse nennen.
    $port = Get-EnvValue 'CAMSPIRE_WEBRTC_PORT'; if (-not $port) { $port = '8555' }
    $lines.AddRange([string[]]@('webrtc:', '  candidates:', "    - `"${ip}:$port`""))
    Ok "WebRTC-Adresse auf ${ip}:$port gesetzt (änderbar unter Einstellungen -> Netzwerk)"
  }
  if ($useKi) {
    $lines.AddRange([string[]]@('genai:', '  enabled: true', '  url: http://ollama:11434', "  model: $model"))
    Ok "KI-Beschreibung vorkonfiguriert ($model)"
  }
  if ($lines.Count) { [System.IO.File]::WriteAllLines($cfg, $lines, $Utf8) }
} elseif ($useKi -and -not (Select-String -Path $cfg -Pattern "model: $model" -Quiet)) {
  Warn "In CamSpire unter Einstellungen -> KI einschalten: Adresse http://ollama:11434, Modell $model"
}

# ---------- 8. Laden + Starten ----------
Info "Images laden (beim ersten Mal ca. $($sizes[$Variant]) GB – bitte warten)"
& docker compose pull
if ($LASTEXITCODE -ne 0) { Stop-With 'Images konnten nicht geladen werden (Internetverbindung?).' }
Info 'CamSpire starten'
& docker compose up -d --remove-orphans
if ($LASTEXITCODE -ne 0) {
  Stop-With "CamSpire konnte nicht gestartet werden. Details: docker compose logs camspire`nFalls noch ein alter Container aus einem früheren Versuch existiert: docker rm -f camspire camspire-updater – dann dieses Skript erneut starten."
}
& docker image prune -f | Out-Null

if ($useKi) {
  Info "KI-Modell $model laden"
  for ($i = 0; $i -lt 20; $i++) { & docker exec camspire-ollama ollama list *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 2 }
  & docker exec camspire-ollama ollama pull $model
  if ($LASTEXITCODE -eq 0) { Ok 'Modell bereit' } else { Warn "Modell konnte nicht geladen werden – später: docker exec camspire-ollama ollama pull $model" }
}

# ---------- 9. Firewall + Hinweise ----------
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
Write-Host "   - Updates: in der App (Einstellungen -> Updates). Variante wechseln: dieses Skript erneut starten."
Write-Host ""
Start-Process "http://localhost:$webPort" | Out-Null
Read-Host "Enter zum Beenden" | Out-Null
