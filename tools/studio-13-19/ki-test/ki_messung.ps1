# KI-01 Phase 2: Messung qwen3:14b kalt und warm (Aura 13-19, 22.12.2026)
# Zwei sequenzielle POST /api/generate mit identischem synthetischem Prompt, nur eigener Testserver auf 127.0.0.1:11435.
# Grenzen: 15 s Leerlaufpruefung vorher (GPU < 10 %, >= 12 GiB VRAM, >= 24 GiB RAM frei), Ueberwachung jede Sekunde,
# Abbruch bei GPU >= 80 Grad, Drosselung, < 1 GiB VRAM frei, ausgefallener Ueberwachung, neuer Fremdnutzung,
# je Anfrage max. 60 s, Last insgesamt max. 180 s. Danach Modell entladen und eigenen Testserver beenden.
$ErrorActionPreference = 'Stop'
$basis = 'C:\ZOE_RENDER\ollama'
$exe = "$basis\app\ollama.exe"
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
$fremdMuster = '^(obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper|python)'
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }

# Abfrage mit eigener Zeitgrenze (3 s): haengt nvidia-smi, gilt die Ueberwachung als ausgefallen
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
function Fremd { @(Get-Process | Where-Object { $_.ProcessName -match $fremdMuster -and $_.Id -ne $PID }) }

if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
if (-not (Test-Path $exe)) { throw 'Installation fehlt' }
if (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue) { throw 'Port 11435 belegt' }
if ((Fremd).Count) { throw ('Fremdprozess: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
# bereits laufende fremde ollama-Prozesse nicht anfassen, aber auch nicht starten
if (@(Get-Process -Name ollama -ErrorAction SilentlyContinue).Count) { throw 'es laeuft schon ein ollama-Prozess (nicht von uns)' }

Add-Type -AssemblyName System.Net.Http # in frischem Windows PowerShell 5.1 noetig, bevor der Server startet
# --- 15 s Leerlauf ---
$leer = @()
1..15 | ForEach-Object { $m = Messe; $leer += , @([double]$m[1], ([double]$m[3] - [double]$m[2]), [double]$m[4]); Start-Sleep -Seconds 1 }
$bericht.gpu = (Messe)[0]
if ($bericht.gpu -notmatch 'RTX 5080') { throw 'falsche GPU' }
$maxLeer = ($leer | ForEach-Object { $_[0] } | Measure-Object -Maximum).Maximum
$minFrei = ($leer | ForEach-Object { $_[1] } | Measure-Object -Minimum).Minimum
$ram0 = RamFrei
$bericht.leerlauf = @{ gpu_last_max = $maxLeer; vram_frei_min_mib = $minFrei; temp = $leer[-1][2]; ram_frei_gib = $ram0 }
if ($maxLeer -ge 10 -or $minFrei -lt 12288 -or $ram0 -lt 24) { throw 'Rechner nicht frei' }

# --- Testserver ---
$env:OLLAMA_HOST = '127.0.0.1:11435'; $env:OLLAMA_NO_CLOUD = '1'; $env:OLLAMA_MODELS = "$basis\modelle"
$env:OLLAMA_NUM_PARALLEL = '1'; $env:OLLAMA_MAX_LOADED_MODELS = '1'; $env:USERPROFILE = "$basis\home"; $env:HOME = "$basis\home"
$server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$basis\logs\messung_out.log" -RedirectStandardError "$basis\logs\messung_err.log"
$prompt = 'Erstelle einen kurzen Bericht auf Deutsch. Jeder Eintrag enthält Ereignis-ID, Raum, Art und Diamanten. Identische IDs nur einmal zählen. A1,Raum A,Geschenk,250 / B1,Raum B,Geschenk,540 / B1,Raum B,Geschenk,540 / C1,Raum C,Geschenk,110 / C2,Raum C,Besuch,0. Sortiere die Räume nach Geschenkwert absteigend. Nenne Summe, Anzahl eindeutiger Geschenke und Besuche sowie den Grund für die Bereinigung.'
$bericht.laeufe = @()
$bericht.abbruch = $null
$max = @{ temp = 0; watt = 0; vram_mib = 0; gpu_last = 0 }; $ramMin = $ram0
$gesamt = [Diagnostics.Stopwatch]::StartNew()
$http = $null
try {
  $http = New-Object System.Net.Http.HttpClient
  $http.Timeout = [TimeSpan]::FromSeconds(75)
  $bereit = $false
  1..30 | ForEach-Object { if (-not $bereit) { Start-Sleep -Seconds 1; try { Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 2 | Out-Null; $bereit = $true } catch { } } }
  if (-not $bereit) { throw 'Testserver startet nicht' }
  $bericht.bindung = @(Get-NetTCPConnection -LocalPort 11435 -State Listen | Select-Object -ExpandProperty LocalAddress)
  if (@($bericht.bindung | Where-Object { $_ -ne '127.0.0.1' }).Count) { throw 'Server lauscht nicht nur auf Loopback' }

  foreach ($art in @(@{ name = 'kalt'; keep = '2m' }, @{ name = 'warm'; keep = 0 })) {
    if ($bericht.abbruch) { break }
    $body = @{ model = 'qwen3:14b'; stream = $false; think = $false; keep_alive = $art.keep; options = @{ temperature = 0; num_ctx = 2048; num_predict = 180 }; prompt = $prompt } | ConvertTo-Json -Depth 4 -Compress
    $inhalt = New-Object System.Net.Http.StringContent($body, [Text.Encoding]::UTF8, 'application/json')
    $cts = New-Object System.Threading.CancellationTokenSource
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $aufgabe = $http.PostAsync('http://127.0.0.1:11435/api/generate', $inhalt, $cts.Token)
    $gpuAnteil = $null; $abbruchHier = $null
    while (-not $aufgabe.IsCompleted) {
      Start-Sleep -Milliseconds 1000
      try { $m = Messe } catch { $abbruchHier = 'Ueberwachung ausgefallen'; break }
      $t = [double]$m[4]; $w = [double]$m[5]; $vr = [double]$m[2]; $l = [double]$m[1]
      $max.temp = [math]::Max($max.temp, $t); $max.watt = [math]::Max($max.watt, $w); $max.vram_mib = [math]::Max($max.vram_mib, $vr); $max.gpu_last = [math]::Max($max.gpu_last, $l)
      $ramMin = [math]::Min($ramMin, (RamFrei))
      try { $ps = Invoke-RestMethod 'http://127.0.0.1:11435/api/ps' -TimeoutSec 2; if ($ps.models.Count -and $ps.models[0].size -gt 0) { $gpuAnteil = [math]::Round(100 * $ps.models[0].size_vram / $ps.models[0].size, 1) } } catch { }
      $drossel = 0; $drosselLesbar = $true; try { $drossel = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $drosselLesbar = $false }
      if (-not $drosselLesbar) { $abbruchHier = 'Drosselwert nicht lesbar' }
      elseif ($t -ge 80) { $abbruchHier = 'GPU 80 Grad erreicht' }
      elseif (($drossel -band 0x1E8) -ne 0) { $abbruchHier = 'thermische Drosselung gemeldet' }
      elseif (([double]$m[3] - $vr) -lt 1024) { $abbruchHier = 'VRAM unter 1 GiB frei' }
      elseif ((Fremd).Count) { $abbruchHier = 'neue Fremdnutzung: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',') }
      elseif ($sw.Elapsed.TotalSeconds -gt 60) { $abbruchHier = 'Zeitgrenze 60 s je Anfrage' }
      elseif ($gesamt.Elapsed.TotalSeconds -gt 180) { $abbruchHier = 'Zeitgrenze 180 s gesamt' }
      if ($abbruchHier) { break }
    }
    if ($abbruchHier) { $cts.Cancel(); $bericht.abbruch = "$($art.name): $abbruchHier"; break }
    $sw.Stop()
    $roh = $aufgabe.Result.Content.ReadAsStringAsync().Result
    # HTTP-Fehler oder API-Fehler ist ein Abbruch, keine Messung
    if (-not $aufgabe.Result.IsSuccessStatusCode) { $bericht.abbruch = "$($art.name): HTTP $([int]$aufgabe.Result.StatusCode)"; break }
    $antwort = $roh | ConvertFrom-Json
    if ($antwort.error -or -not $antwort.eval_count) { $bericht.abbruch = "$($art.name): API-Fehler oder keine Token-Zaehlung"; break }
    $tps = if ($antwort.eval_duration -gt 0) { [math]::Round($antwort.eval_count * 1e9 / $antwort.eval_duration, 1) } else { $null }
    $bericht.laeufe += [ordered]@{
      art = $art.name; wanduhr_s = [math]::Round($sw.Elapsed.TotalSeconds, 2)
      gesamt_ns = $antwort.total_duration; lade_ns = $antwort.load_duration
      prompt_tokens = $antwort.prompt_eval_count; prompt_ns = $antwort.prompt_eval_duration
      eval_count = $antwort.eval_count; eval_duration_ns = $antwort.eval_duration; tokens_pro_s = $tps
      gpu_anteil_prozent_laut_ps = $gpuAnteil; done_reason = $antwort.done_reason; antwort = $antwort.response
    }
  }
} catch {
  $bericht.abbruch = if ($bericht.abbruch) { $bericht.abbruch } else { 'Fehler: ' + $_.Exception.Message }
} finally {
  if ($http) { $http.Dispose() }
  # Modell entladen (nur eigener Server) und eigenen Testserver beenden
  try { Invoke-RestMethod 'http://127.0.0.1:11435/api/generate' -Method Post -Body '{"model":"qwen3:14b","keep_alive":0}' -ContentType 'application/json' -TimeoutSec 10 | Out-Null } catch { }
  Start-Sleep -Seconds 2
  try { $bericht.nach_entladen_modelle = @((Invoke-RestMethod 'http://127.0.0.1:11435/api/ps' -TimeoutSec 3).models).Count } catch { $bericht.nach_entladen_modelle = 'unbekannt' }
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  Start-Sleep -Seconds 2
}
$bericht.maximum = $max
$bericht.ram_frei_min_gib = $ramMin
$bericht.last_gesamt_s = [math]::Round($gesamt.Elapsed.TotalSeconds, 1)
$bericht.server_beendet = (-not (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue))
try { $n = Messe; $bericht.nachher = @{ gpu_last = $n[1]; vram_belegt_mib = $n[2]; temp = $n[4]; watt = $n[5] } } catch { $bericht.nachher = 'Messung nicht moeglich' }
$bericht.ram_frei_nachher_gib = RamFrei
$bericht.frei_gib_c = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht | ConvertTo-Json -Depth 5 -Compress
