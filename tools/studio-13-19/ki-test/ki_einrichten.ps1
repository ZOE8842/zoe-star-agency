# KI-01 Phase 1: Ollama (offizielle Standalone-ZIP) und qwen3:14b einrichten (Aura 13-19, 22.12.2026)
# Freigabe Nesip 22.12. ~04:35 ("Ollama und Qwen3 auf dem Render-PC installieren").
# Eigener Ordner, keine Adminrechte, kein Autostart, keine Firewall-/Treiber-/Kontenaenderung, kein Dienst.
# Der Testserver lauscht nur auf 127.0.0.1:11435 und wird am Ende dieses Skripts wieder beendet.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$basis = 'C:\ZOE_RENDER\ollama'
$zipUrl = 'https://github.com/ollama/ollama/releases/download/v0.40.25/ollama-windows-amd64.zip'
$erwartet = '200af8fb0c11526e1f35fff6302edd18908e571da77d30a228eeed49a73b0ec1' # GitHub-Digest und sha256sum.txt des Releases stimmen ueberein
$erwartetGroesse = 1808745969
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }
$smi = 'C:\Windows\System32\nvidia-smi.exe'

# --- 1. Vorpruefung (nur lesen) ---
$gpu = (& $smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits) -split ',\s*'
$bericht.gpu = $gpu[0]
if ($env:COMPUTERNAME -ne 'STIIVESTREAMING' -or $gpu[0] -notmatch 'RTX 5080') { throw 'falscher Rechner oder falsche GPU' }
if ([double]$gpu[1] -ge 10) { throw 'GPU nicht frei' }
$fremd = @(Get-Process | Where-Object { $_.ProcessName -match '^(ollama|obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream)' })
if ($fremd.Count) { throw ('Fremdprozess laeuft: ' + (($fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
if (Test-Path $basis) { throw 'Ordner C:\ZOE_RENDER\ollama existiert schon: bestehende Installation, nichts ueberschrieben' }
$frei = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht.frei_gib_vorher = $frei
if ($frei -lt 30) { throw "zu wenig Platz: $frei GiB" }
if (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue) { throw 'Port 11435 belegt' }
$bericht.port_11435_frei = $true

# --- 2. Download und Pruefsumme ---
New-Item -ItemType Directory -Path $basis, "$basis\download", "$basis\modelle", "$basis\home", "$basis\logs" | Out-Null
$zip = "$basis\download\ollama-windows-amd64.zip"
$t0 = Get-Date
Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing
$bericht.download_sekunden = [math]::Round(((Get-Date) - $t0).TotalSeconds)
$groesse = (Get-Item $zip).Length
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
$bericht.zip_bytes = $groesse
$bericht.zip_sha256 = $hash
$bericht.pruefsumme_ok = ($hash -eq $erwartet -and $groesse -eq $erwartetGroesse)
if (-not $bericht.pruefsumme_ok) { Remove-Item $zip -Force; throw 'Pruefsumme stimmt nicht, ZIP geloescht' }

# --- 3. Entpacken ---
Expand-Archive -Path $zip -DestinationPath "$basis\app"
$exe = "$basis\app\ollama.exe"
if (-not (Test-Path $exe)) { throw 'ollama.exe fehlt nach dem Entpacken' }
# Version spaeter ueber die Server-API (die Kommandozeile warnt ohne Server auf stderr)
Remove-Item $zip -Force # ZIP nach der Pruefung nicht behalten (1,8 GB)

# --- 4. Testserver nur fuer diesen Lauf: Umgebung nur im eigenen Prozess ---
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_MODELS = "$basis\modelle"
$env:OLLAMA_NUM_PARALLEL = '1'
$env:OLLAMA_MAX_LOADED_MODELS = '1'
$env:USERPROFILE = "$basis\home" # Schluessel und Verlauf von Ollama bleiben im eigenen Ordner
$env:HOME = "$basis\home"
$server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$basis\logs\serve_out.log" -RedirectStandardError "$basis\logs\serve_err.log"
try {
  $bereit = $false
  1..30 | ForEach-Object { if (-not $bereit) { Start-Sleep -Seconds 1; try { Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 2 | Out-Null; $bereit = $true } catch { } } }
  if (-not $bereit) { throw 'Testserver startet nicht' }
  $bericht.version = (Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 3).version
  $lausch = @(Get-NetTCPConnection -LocalPort 11435 -State Listen | Select-Object -ExpandProperty LocalAddress)
  $bericht.bindung = $lausch
  if (($lausch | Where-Object { $_ -ne '127.0.0.1' }).Count) { throw 'Server lauscht nicht nur auf Loopback' }
  # --- 5. Modell holen (genau eines) ---
  $t1 = Get-Date
  $pull = Start-Process -FilePath $exe -ArgumentList 'pull', 'qwen3:14b' -WindowStyle Hidden -PassThru -Wait -RedirectStandardOutput "$basis\logs\pull_out.log" -RedirectStandardError "$basis\logs\pull_err.log"
  $bericht.pull_exitcode = $pull.ExitCode
  $bericht.pull_sekunden = [math]::Round(((Get-Date) - $t1).TotalSeconds)
  $tags = Invoke-RestMethod 'http://127.0.0.1:11435/api/tags'
  $bericht.modelle = @($tags.models | ForEach-Object { @{ name = $_.name; digest = $_.digest; groesse_bytes = $_.size; quant = $_.details.quantization_level; parameter = $_.details.parameter_size; familie = $_.details.family } })
} finally {
  # Nur den eigenen Testserver beenden
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  Start-Sleep -Seconds 2
}
$bericht.server_beendet = (-not (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue))
$bericht.frei_gib_nachher = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht.ordner_gib = [math]::Round(((Get-ChildItem $basis -Recurse -File | Measure-Object Length -Sum).Sum) / 1GB, 1)
$bericht.ende = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz')
$bericht | ConvertTo-Json -Depth 4 -Compress
