# FILM-01 allgemeiner ueberwachter Auftrag (Aura 13-19, 22.12.2026)
# Erwartet $Job (vom Aufrufer davorgesetzt): name, exe, args (Liste), cwd, max_s, gpu (bool), vorab_frei (bool, Standard true), env (Objekt, optional)
# Startet genau einen Prozess, ueberwacht jede Sekunde und beendet bei Gefahr nur den EIGENEN Prozessbaum.
# Abbruch: GPU >= 80 Grad, Drosselung (oder Wert nicht lesbar), < 1 GiB VRAM frei, RAM frei < 4 GiB, Ueberwachung ausgefallen,
# neue Fremdnutzung (bekannte Programme oder neuer schwerer Prozess), Zeitgrenze. Kein Admin, keine Systemaenderung.
$ErrorActionPreference = 'Stop'
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
$fremdMuster = '^(obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper|ollama|python)'
$logDir = 'C:\ZOE_RENDER\film01\logs'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$bericht = [ordered]@{ job = $Job.name; start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }

function Messe {
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $smi; $p.StartInfo.Arguments = "--query-gpu=$abfrage --format=csv,noheader,nounits"
  $p.StartInfo.RedirectStandardOutput = $true; $p.StartInfo.UseShellExecute = $false; $p.StartInfo.CreateNoWindow = $true
  [void]$p.Start(); $a = $p.StandardOutput.ReadToEndAsync()
  if (-not $p.WaitForExit(3000)) { $p.Kill(); throw 'Ueberwachung haengt' }
  $z = $a.Result.Trim() -split ',\s*'; if ($z.Count -lt 7) { throw 'Ueberwachung liefert nichts' }; $z
}
function RamFrei { [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1) }
$eigene = New-Object System.Collections.ArrayList
function EigenBaum {
  $ids = New-Object System.Collections.Generic.HashSet[int]
  foreach ($e in $script:eigene) { [void]$ids.Add([int]$e) }
  $alle = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
  do { $neu = 0; foreach ($p in $alle) { if ($ids.Contains([int]$p.ParentProcessId) -and $ids.Add([int]$p.ProcessId)) { $neu++ } } } while ($neu -gt 0)
  return , $ids # Komma: Menge nicht in eine Liste aufloesen
}
# Ausgangsbestand der Prozessnamen: ein neuer schwerer Prozess (> 300 MB) ausserhalb unseres Baums gilt als Fremdnutzung
$basisNamen = New-Object System.Collections.Generic.HashSet[string]
foreach ($p in Get-Process) { [void]$basisNamen.Add($p.ProcessName) }
function Fremd {
  $baum = EigenBaum
  @(Get-Process | Where-Object { $_.Id -ne $PID -and -not $baum.Contains($_.Id) -and (($_.ProcessName -match $fremdMuster) -or (-not $script:basisNamen.Contains($_.ProcessName) -and $_.WorkingSet64 -gt 300MB)) })
}

if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
# --- Vorpruefung ---
$vorab = if ($null -ne $Job.vorab_frei) { [bool]$Job.vorab_frei } else { $true }
if ($vorab) {
  if (@(Fremd).Count) { throw ('Fremdprozess: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
  $m = Messe
  if ($m[0] -notmatch 'RTX 5080') { throw 'falsche GPU' }
  if ([double]$m[4] -ge 70) { throw "GPU zu warm: $($m[4])" }
  $dr0 = 0; $lesbar0 = $true; try { $dr0 = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $lesbar0 = $false }
  if (-not $lesbar0) { throw 'Drosselwert nicht lesbar' }
  if (($dr0 -band 0x1E8) -ne 0) { throw 'Drosselung aktiv' }
  if ($Job.gpu -and ([double]$m[1] -ge 10 -or ([double]$m[3] - [double]$m[2]) -lt 12288)) { throw 'GPU nicht frei (Last oder VRAM)' }
  if ((RamFrei) -lt 24) { throw 'zu wenig freier RAM' }
  $bericht.vorher = @{ gpu_last = $m[1]; vram_mib = $m[2]; temp = $m[4]; ram_frei_gib = (RamFrei); platz_c_gib = [math]::Round((Get-PSDrive C).Free / 1GB, 1) }
}

# --- Prozess starten (Umgebung nur im eigenen Prozess) ---
if ($Job.env) { foreach ($k in $Job.env.PSObject.Properties) { Set-Item -Path "Env:$($k.Name)" -Value "$($k.Value)" } }
# Argumente mit Leerzeichen oder Anfuehrungszeichen korrekt als je ein Argument uebergeben
function ArgQuote($a) {
  $a = "$a"
  if ($a -eq '') { return '""' }
  if ($a -notmatch '[\s"]') { return $a }
  $s = [regex]::Replace($a, '(\\*)"', '$1$1\"')      # Backslashes vor Anfuehrungszeichen verdoppeln
  $s = [regex]::Replace($s, '(\\+)$', '$1$1')          # Backslashes am Ende verdoppeln (vor dem schliessenden Anfuehrungszeichen)
  '"' + $s + '"'
}
$argZeile = (@($Job.args) | ForEach-Object { ArgQuote $_ }) -join ' '
$pp = Start-Process -FilePath $Job.exe -ArgumentList $argZeile -WorkingDirectory $Job.cwd -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logDir\$($Job.name).out.txt" -RedirectStandardError "$logDir\$($Job.name).err.txt"
[void]$eigene.Add($pp.Id); $null = $pp.Handle
$sw = [Diagnostics.Stopwatch]::StartNew(); $abbruch = $null
$max = @{ temp = 0; watt = 0; vram_mib = 0; gpu_last = 0 }; $ramMin = 999
$bekannt = New-Object System.Collections.Generic.HashSet[int]
function LebendeKinder { $b = EigenBaum; foreach ($i in $b) { [void]$script:bekannt.Add($i) }; @($script:bekannt | Where-Object { $_ -ne $pp.Id -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) }) }
try {
  # solange der Hauptprozess oder einer seiner Nachkommen laeuft, weiter ueberwachen
  while ((-not $pp.HasExited) -or (@(LebendeKinder).Count -gt 0)) {
    Start-Sleep -Milliseconds 1000
    $null = LebendeKinder # Nachkommen in jedem Durchlauf festhalten, auch solange der Hauptprozess laeuft
    try { $m = Messe } catch { $abbruch = 'Ueberwachung ausgefallen'; break }
    $t = [double]$m[4]; $vr = [double]$m[2]
    $max.temp = [math]::Max($max.temp, $t); $max.watt = [math]::Max($max.watt, [double]$m[5]); $max.vram_mib = [math]::Max($max.vram_mib, $vr); $max.gpu_last = [math]::Max($max.gpu_last, [double]$m[1])
    $rf = RamFrei; $ramMin = [math]::Min($ramMin, $rf)
    $dr = 0; $lesbar = $true; try { $dr = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $lesbar = $false }
    if (-not $lesbar) { $abbruch = 'Drosselwert nicht lesbar' }
    elseif ($t -ge 80) { $abbruch = 'GPU 80 Grad erreicht' }
    elseif (($dr -band 0x1E8) -ne 0) { $abbruch = 'thermische Drosselung gemeldet' }
    elseif ($Job.gpu -and ([double]$m[3] - $vr) -lt 1024) { $abbruch = 'VRAM unter 1 GiB frei' }
    elseif ($rf -lt 4) { $abbruch = "Speicherdruck: RAM frei $rf GiB" }
    elseif (@(Fremd).Count) { $abbruch = 'neue Fremdnutzung: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',') }
    elseif ($sw.Elapsed.TotalSeconds -gt [double]$Job.max_s) { $abbruch = "Zeitgrenze $($Job.max_s) s" }
    if ($abbruch) { break }
  }
} finally {
  # Hauptprozess samt Baum und uebrig gebliebene Nachkommen beenden (nur eigene)
  if (-not $pp.HasExited) { & taskkill.exe /PID $pp.Id /T /F 2>&1 | Out-Null }
  foreach ($i in @($bekannt)) { if ($i -ne $PID -and (Get-Process -Id $i -ErrorAction SilentlyContinue)) { & taskkill.exe /PID $i /T /F 2>&1 | Out-Null } }
  [void]$pp.WaitForExit(8000)
}
$bericht.abbruch = $abbruch
$bericht.exitcode = $pp.ExitCode
$bericht.dauer_s = [math]::Round($sw.Elapsed.TotalSeconds, 1)
$bericht.maximum = $max; $bericht.ram_frei_min_gib = $ramMin
function Ende($datei) { try { @(Get-Content $datei -Tail 14 -ErrorAction Stop | ForEach-Object { ($_ -replace 'C:\\[^\s"'']+', '<Pfad>') } | ForEach-Object { $_.Substring(0, [math]::Min(240, $_.Length)) }) } catch { @() } }
$bericht.ausgabe_ende = Ende "$logDir\$($Job.name).out.txt"
$bericht.fehler_ende = Ende "$logDir\$($Job.name).err.txt"
try { $n = Messe; $bericht.nachher = @{ gpu_last = $n[1]; vram_mib = $n[2]; temp = $n[4]; watt = $n[5] } } catch { }
$bericht.platz_c_gib_nachher = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht.eigene_prozesse_aktiv = @($bekannt | Where-Object { $_ -ne $PID -and (Get-Process -Id $_ -ErrorAction SilentlyContinue) }).Count + $(if ($pp.HasExited) { 0 } else { 1 })
[regex]::Replace(($bericht | ConvertTo-Json -Depth 6 -Compress), '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
