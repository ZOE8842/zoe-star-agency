# KI-03: Grenztest lokale KI, Ausfuehrung unter externer Ueberwachung (Aura 13-19, 22.12.2026)
# Startet NUR die gepruefte zoe_test.py / mock_test.py / slots_test.py aus dem eigenen Testordner und den eigenen Ollama-Testserver
# (127.0.0.1:11435, Cloud aus). Die Python-Skripte sprechen nur diesen Loopback-Port an, nur synthetische Daten.
# Ueberwachung jede Sekunde. Abbruch (nur eigene Prozesse): GPU >= 80 Grad, Drosselung, < 1 GiB VRAM frei,
# Ueberwachung ausgefallen/unlesbar, neue Fremdnutzung, Gesamtlast > 600 s.
$ErrorActionPreference = 'Stop'
$basis = 'C:\ZOE_RENDER\ollama'
$ki = "$basis\ki03"
$exe = "$basis\app\ollama.exe"
$py = 'C:\Python315\python.exe'
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
$fremdMuster = '^(obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper|python)'
$eigenePids = New-Object System.Collections.ArrayList # nur unsere eigenen Python-Prozesse zaehlen nicht als Fremdnutzung
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }

function Messe {
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $smi; $p.StartInfo.Arguments = "--query-gpu=$abfrage --format=csv,noheader,nounits"
  $p.StartInfo.RedirectStandardOutput = $true; $p.StartInfo.UseShellExecute = $false; $p.StartInfo.CreateNoWindow = $true
  [void]$p.Start(); $aufgabe = $p.StandardOutput.ReadToEndAsync()
  if (-not $p.WaitForExit(3000)) { $p.Kill(); throw 'Ueberwachung haengt' }
  $z = $aufgabe.Result.Trim() -split ',\s*'
  if ($z.Count -lt 7) { throw 'Ueberwachung liefert nichts' }
  $z
}
function RamFrei { [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1) }
function Fremd { @(Get-Process | Where-Object { $_.ProcessName -match $fremdMuster -and $_.Id -ne $PID -and -not $script:eigenePids.Contains($_.Id) }) }
function AsciiJson($o) { [regex]::Replace(($o | ConvertTo-Json -Depth 8 -Compress), '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }) }
function LetzteZeile($pfad) {
  try {
    $fs = [IO.File]::Open($pfad, 'Open', 'Read', 'ReadWrite'); $sr = New-Object IO.StreamReader($fs)
    $text = $sr.ReadToEnd(); $sr.Close(); $fs.Close()
    $z = @($text -split "`n" | Where-Object { $_.Trim() }); if ($z.Count) { $z[-1] } else { $null }
  } catch { $null }
}

# ---------- Vorpruefung ----------
if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
foreach ($f in 'zoe_test.py', 'mock_test.py', 'slots_test.py') { if (-not (Test-Path "$ki\$f")) { throw "Datei fehlt: $f" } }
$bericht.dateien = @('zoe_test.py', 'mock_test.py', 'slots_test.py' | ForEach-Object { @{ name = $_; sha256 = (Get-FileHash "$ki\$_" -Algorithm SHA256).Hash.ToLower() } })
if (Test-Path "$ki\zoe_live.log") { throw 'KI-03 wurde hier schon ausgefuehrt (zoe_live.log existiert)' }
if (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue) { throw 'Port 11435 belegt' }
if ((Fremd).Count) { throw ('Fremdprozess: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
if (@(Get-Process -Name ollama, python -ErrorAction SilentlyContinue).Count) { throw 'es laeuft schon ollama oder python (nicht von uns)' }
$leer = @()
1..15 | ForEach-Object { $m = Messe; $leer += , @([double]$m[1], ([double]$m[3] - [double]$m[2]), [double]$m[4]); Start-Sleep -Seconds 1 }
$bericht.gpu = (Messe)[0]
if ($bericht.gpu -notmatch 'RTX 5080') { throw 'falsche GPU' }
$maxLeer = ($leer | ForEach-Object { $_[0] } | Measure-Object -Maximum).Maximum
$minFrei = ($leer | ForEach-Object { $_[1] } | Measure-Object -Minimum).Minimum
$ram0 = RamFrei
$bericht.leerlauf = @{ gpu_last_max = $maxLeer; vram_frei_min_mib = $minFrei; temp = $leer[-1][2]; ram_frei_gib = $ram0 }
if ($maxLeer -ge 10 -or $minFrei -lt 12288 -or $ram0 -lt 24) { throw 'Rechner nicht frei' }

# ---------- Phase A: Offline-Tests (kein Netz, keine GPU) ----------
$bericht.offline = @{}
foreach ($t in 'zoe_test.py', 'mock_test.py') {
  $pa = Start-Process -FilePath $py -ArgumentList '-B', $t -WorkingDirectory $ki -WindowStyle Hidden -PassThru -RedirectStandardOutput "$ki\offline_$t.out.log" -RedirectStandardError "$ki\offline_$t.err.log"
  [void]$eigenePids.Add($pa.Id)
  $null = $pa.Handle # Prozess-Handle merken, sonst liefert Windows PowerShell 5.1 keinen ExitCode
  if (-not $pa.WaitForExit(90000)) { Stop-Process -Id $pa.Id -Force; $bericht.offline[$t] = 'Zeitueberschreitung' } else {
    $bericht.offline[$t] = @{ exitcode = $pa.ExitCode; ausgabe = ((Get-Content "$ki\offline_$t.out.log" -Raw) -replace '\s+$', ''); fehler = ((Get-Content "$ki\offline_$t.err.log" -Raw) -replace '\s+$', '') }
  }
}

# Offline-Tests muessen beide bestehen, sonst keine Live-Phase
$offlineOk = $true
foreach ($t in 'zoe_test.py', 'mock_test.py') { $r = $bericht.offline[$t]; if ($r -isnot [hashtable] -or $r.exitcode -ne 0) { $offlineOk = $false } }
if (-not $offlineOk) { $bericht.abbruch = 'Offline-Test nicht bestanden: keine Live-Phase'; $bericht.server_beendet = (-not (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue)); AsciiJson $bericht; return }
# ---------- Server und Ueberwachung ----------
$env:OLLAMA_HOST = '127.0.0.1:11435'; $env:OLLAMA_NO_CLOUD = '1'; $env:OLLAMA_MODELS = "$basis\modelle"
$env:OLLAMA_MAX_LOADED_MODELS = '1'; $env:USERPROFILE = "$basis\home"; $env:HOME = "$basis\home"
$gesamt = [Diagnostics.Stopwatch]::StartNew()
$proben = New-Object System.Collections.ArrayList
$abbruch = $null
$ramMin = $ram0

function ServerStart($parallel, $logName) {
  $env:OLLAMA_NUM_PARALLEL = "$parallel"
  $s = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$ki\$logName.out.log" -RedirectStandardError "$ki\$logName.err.log"
  $bereit = $false
  1..30 | ForEach-Object { if (-not $bereit) { Start-Sleep -Seconds 1; try { Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 2 | Out-Null; $bereit = $true } catch { } } }
  if (-not $bereit) { if (-not $s.HasExited) { Stop-Process -Id $s.Id -Force }; throw 'Testserver startet nicht' }
  $lausch = @(Get-NetTCPConnection -LocalPort 11435 -State Listen | Select-Object -ExpandProperty LocalAddress)
  if (@($lausch | Where-Object { $_ -ne '127.0.0.1' }).Count) { if (-not $s.HasExited) { Stop-Process -Id $s.Id -Force }; throw 'Server lauscht nicht nur auf Loopback' }
  $s
}
function ServerStop($s) {
  try { Invoke-RestMethod 'http://127.0.0.1:11435/api/generate' -Method Post -Body '{"model":"qwen3:14b","keep_alive":0}' -ContentType 'application/json' -TimeoutSec 10 | Out-Null } catch { }
  Start-Sleep -Seconds 2
  if ($s -and -not $s.HasExited) { Stop-Process -Id $s.Id -Force }
  Start-Sleep -Seconds 2
}

# Fuehrt einen Python-Lauf unter Ueberwachung aus. Rueckgabe: $true wenn ohne Abbruch beendet.
function UeberwachterLauf($skript, $argumente, $logName, $phase) {
  $pp = Start-Process -FilePath $py -ArgumentList (@('-B', $skript) + $argumente) -WorkingDirectory $ki -WindowStyle Hidden -PassThru -RedirectStandardOutput "$ki\$logName.log" -RedirectStandardError "$ki\$logName.err"
  [void]$script:eigenePids.Add($pp.Id)
  $null = $pp.Handle # Prozess-Handle merken, sonst liefert Windows PowerShell 5.1 keinen ExitCode
  $beendetDurchUns = $false
  try {
    while (-not $pp.HasExited) {
      Start-Sleep -Milliseconds 1000
      try { $m = Messe } catch { $script:abbruch = "$phase`: Ueberwachung ausgefallen"; break }
      $t = [double]$m[4]; $vr = [double]$m[2]
      $drossel = 0; $lesbar = $true
      try { $drossel = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $lesbar = $false }
      $cpu = $null; try { $cpu = [double](Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average } catch { }
      $script:ramMin = [math]::Min($script:ramMin, (RamFrei))
      $zeile = LetzteZeile "$ki\$logName.log"; $clients = $null
      if ($zeile -and $zeile.StartsWith('{')) { try { $clients = (ConvertFrom-Json $zeile).clients } catch { } }
      [void]$script:proben.Add([pscustomobject]@{ phase = $phase; clients = $clients; s = [math]::Round($script:gesamt.Elapsed.TotalSeconds, 1); gpu = [double]$m[1]; vram = $vr; temp = $t; watt = [double]$m[5]; cpu = $cpu })
      if (-not $lesbar) { $script:abbruch = "$phase`: Drosselwert nicht lesbar" }
      elseif ($t -ge 80) { $script:abbruch = "$phase`: GPU 80 Grad erreicht" }
      elseif (($drossel -band 0x1E8) -ne 0) { $script:abbruch = "$phase`: thermische Drosselung gemeldet" }
      elseif (([double]$m[3] - $vr) -lt 1024) { $script:abbruch = "$phase`: VRAM unter 1 GiB frei" }
      elseif ((Fremd).Count) { $script:abbruch = "$phase`: neue Fremdnutzung " + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',') }
      elseif ($script:gesamt.Elapsed.TotalSeconds -gt 600) { $script:abbruch = "$phase`: Zeitgrenze 600 s gesamt" }
      if ($script:abbruch) { break }
    }
  } finally {
    if (-not $pp.HasExited) { $beendetDurchUns = $true; Stop-Process -Id $pp.Id -Force } # nur der eigene Python-Prozess
    [void]$pp.WaitForExit(5000)
  }
  $bericht[$phase + '_exitcode'] = $pp.ExitCode
  # Python-Fehler (HTTP, Timeout, Pruefung fehlgeschlagen) ist ein Abbruch der Phase
  if (-not $script:abbruch -and -not $beendetDurchUns -and $null -ne $pp.ExitCode -and $pp.ExitCode -ne 0) { $script:abbruch = "$phase`: Python-Prozess endete mit Fehlercode $($pp.ExitCode)" }
  -not $script:abbruch
}

$server = $null
try {
  # ---------- Phase B: --local-ollama mit NUM_PARALLEL=1 (Warteschlange) ----------
  $server = ServerStart 1 'server_b'
  $bericht.version = (Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 3).version
  $okB = UeberwachterLauf 'zoe_test.py' @('--local-ollama') 'zoe_live' 'B'
  $bericht.phase_b_sekunden = [math]::Round($gesamt.Elapsed.TotalSeconds, 1)
  ServerStop $server; $server = $null
  # ---------- Phase C: zwei echte Slots (NUM_PARALLEL=2), eigener Server und Prozess ----------
  if ($okB -and $gesamt.Elapsed.TotalSeconds -lt 400) {
    $server = ServerStart 2 'server_c'
    [void](UeberwachterLauf 'slots_test.py' @() 'slots_live' 'C')
  } else { $bericht.phase_c = 'ausgelassen: ' + $(if ($abbruch) { "Abbruch in B: $abbruch" } else { 'Zeitrahmen' }) }
} catch {
  $abbruch = if ($abbruch) { $abbruch } else { 'Fehler: ' + $_.Exception.Message }
} finally {
  if ($server) { ServerStop $server }
}
$bericht.abbruch = $abbruch
$bericht.last_gesamt_s = [math]::Round($gesamt.Elapsed.TotalSeconds, 1)
$bericht.ram_frei_min_gib = $ramMin
$bericht.server_beendet = (-not (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue))
$bericht.eigene_prozesse_aktiv = @(Get-Process -Name ollama, python -ErrorAction SilentlyContinue).Count
try { $n = Messe; $bericht.nachher = @{ gpu_last = $n[1]; vram_belegt_mib = $n[2]; temp = $n[4]; watt = $n[5] } } catch { $bericht.nachher = 'Messung nicht moeglich' }
$bericht.ram_frei_nachher_gib = RamFrei
$bericht.frei_gib_c = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
# Zusammenfassung der Proben je Phase und Client-Zahl
$bericht.proben_gesamt = $proben.Count
$bericht.proben_je_gruppe = @($proben | Group-Object phase, clients | ForEach-Object {
  $g = $_.Group
  [ordered]@{ gruppe = $_.Name; proben = $g.Count; gpu_mittel = [math]::Round(($g | Measure-Object gpu -Average).Average, 1); gpu_max = ($g | Measure-Object gpu -Maximum).Maximum
    vram_max_mib = ($g | Measure-Object vram -Maximum).Maximum; temp_max = ($g | Measure-Object temp -Maximum).Maximum; watt_max = ($g | Measure-Object watt -Maximum).Maximum; watt_mittel = [math]::Round(($g | Measure-Object watt -Average).Average, 0)
    cpu_mittel = [math]::Round(($g | Where-Object { $null -ne $_.cpu } | Measure-Object cpu -Average).Average, 1) }
})
$bericht.maximum = @{ temp = ($proben | Measure-Object temp -Maximum).Maximum; watt = ($proben | Measure-Object watt -Maximum).Maximum; vram_mib = ($proben | Measure-Object vram -Maximum).Maximum }
# Server-Protokoll: Kontext und Slots (ohne Pfade)
foreach ($n in 'server_b', 'server_c') {
  if (Test-Path "$ki\$n.err.log") {
    $bericht["protokoll_$n"] = @(Get-Content "$ki\$n.err.log" | Select-String -Pattern 'parallel|n_ctx|-np |KV|truncat|slot.*n_ctx|memory breakdown|CUDA0 \(RTX' | Select-Object -First 12 | ForEach-Object { (($_.Line -replace 'C:\\[^\s"'']+', '<Pfad>') -replace '\d+\.\d+\.\d+\.\d+', '<ip>') } | ForEach-Object { $_.Substring(0, [math]::Min(220, $_.Length)) })
    $bericht["abgeschnitten_$n"] = @(Get-Content "$ki\$n.err.log" | Select-String -Pattern 'truncat' ).Count
  }
}
AsciiJson $bericht
