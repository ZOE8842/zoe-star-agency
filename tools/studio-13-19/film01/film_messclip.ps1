# FILM-01 Schritt 1: Messclip-Test (pruefen.py) auf dem Render-PC unter Ueberwachung (Aura 13-19, 22.12.2026)
# Nur im eigenen Ordner C:\ZOE_RENDER\film01\. Vollstaendiges ffmpeg/ffprobe aus C:\ZOE_RENDER\tools\ (vorhanden, nicht veraendert).
# Ueberwachung jede Sekunde; Abbruch (nur eigene Prozesse) bei 80 Grad, Drosselung, < 1 GiB VRAM, Fremdnutzung, Ausfall, > 120 s.
$ErrorActionPreference = 'Stop'
$ordner = 'C:\ZOE_RENDER\film01'
$py = 'C:\Python315\python.exe'
$ff = 'C:\ZOE_RENDER\tools\ffmpeg.exe'; $fp = 'C:\ZOE_RENDER\tools\ffprobe.exe'
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
$fremdMuster = '^(obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper|ollama)'
$eigene = New-Object System.Collections.ArrayList
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }
function Messe {
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $smi; $p.StartInfo.Arguments = "--query-gpu=$abfrage --format=csv,noheader,nounits"
  $p.StartInfo.RedirectStandardOutput = $true; $p.StartInfo.UseShellExecute = $false; $p.StartInfo.CreateNoWindow = $true
  [void]$p.Start(); $a = $p.StandardOutput.ReadToEndAsync()
  if (-not $p.WaitForExit(3000)) { $p.Kill(); throw 'Ueberwachung haengt' }
  $z = $a.Result.Trim() -split ',\s*'; if ($z.Count -lt 7) { throw 'Ueberwachung liefert nichts' }; $z
}
# Alle Nachkommen unserer eigenen Prozesse (z. B. ffmpeg unter python) zaehlen als eigen
function EigenBaum {
  $ids = New-Object System.Collections.Generic.HashSet[int]
  foreach ($e in $script:eigene) { [void]$ids.Add([int]$e) }
  $alle = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)
  do { $neu = 0; foreach ($p in $alle) { if ($ids.Contains([int]$p.ParentProcessId) -and $ids.Add([int]$p.ProcessId)) { $neu++ } } } while ($neu -gt 0)
  return , $ids
}
function Fremd { $baum = EigenBaum; @(Get-Process | Where-Object { $_.ProcessName -match $fremdMuster -and $_.Id -ne $PID -and -not $baum.Contains($_.Id) }) }
if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
foreach ($f in $py, $ff, $fp, "$ordner\pruefen.py", "$ordner\Messclip.mp4") { if (-not (Test-Path $f)) { throw "fehlt: $f" } }
$bericht.ffmpeg_version = ((& $ff -version 2>&1 | Select-Object -First 1) -replace 'Copyright.*', '').Trim()
$bericht.nvenc_im_ffmpeg = @(& $ff -hide_banner -encoders 2>&1 | Select-String 'nvenc' | ForEach-Object { ($_.Line.Trim() -split '\s+')[1] })
$bericht.filter_testsrc2 = [bool](& $ff -hide_banner -filters 2>&1 | Select-String ' testsrc2 ')
if ((Fremd).Count) { throw ('Fremdprozess: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
$m = Messe
if ($m[0] -notmatch 'RTX 5080' -or [double]$m[1] -ge 10) { throw 'GPU nicht frei' }
if ([double]$m[4] -ge 70) { throw "GPU zu warm: $($m[4])" }
if (([double]$m[3] - [double]$m[2]) -lt 12288) { throw 'zu wenig freier VRAM' }
$drosselVorher = 0; $lesbarVorher = $true; try { $drosselVorher = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $lesbarVorher = $false }
if (-not $lesbarVorher -or ($drosselVorher -band 0x1E8) -ne 0) { throw 'Drosselung aktiv oder Wert nicht lesbar' }
$bericht.vorher = @{ gpu_last = $m[1]; vram_mib = $m[2]; temp = $m[4]; watt = $m[5] }
$gesamt = [Diagnostics.Stopwatch]::StartNew(); $abbruch = $null; $max = @{ temp = 0; watt = 0; vram = 0 }
function Lauf($name, $argumente) {
  $pp = Start-Process -FilePath $py -ArgumentList $argumente -WorkingDirectory $ordner -WindowStyle Hidden -PassThru -RedirectStandardOutput "$ordner\$name.out.txt" -RedirectStandardError "$ordner\$name.err.txt"
  [void]$script:eigene.Add($pp.Id); $null = $pp.Handle
  try {
    while (-not $pp.HasExited) {
      Start-Sleep -Milliseconds 1000
      try { $m = Messe } catch { $script:abbruch = "$name`: Ueberwachung ausgefallen"; break }
      $t = [double]$m[4]; $vr = [double]$m[2]
      $script:max.temp = [math]::Max($script:max.temp, $t); $script:max.watt = [math]::Max($script:max.watt, [double]$m[5]); $script:max.vram = [math]::Max($script:max.vram, $vr)
      $dr = 0; $lesbar = $true; try { $dr = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $lesbar = $false }
      if (-not $lesbar) { $script:abbruch = "$name`: Drosselwert nicht lesbar" }
      elseif ($t -ge 80) { $script:abbruch = "$name`: 80 Grad" }
      elseif (($dr -band 0x1E8) -ne 0) { $script:abbruch = "$name`: Drosselung" }
      elseif (([double]$m[3] - $vr) -lt 1024) { $script:abbruch = "$name`: VRAM unter 1 GiB frei" }
      elseif ((Fremd).Count) { $script:abbruch = "$name`: Fremdnutzung" }
      elseif ($script:gesamt.Elapsed.TotalSeconds -gt 120) { $script:abbruch = "$name`: Zeitgrenze 120 s" }
      if ($script:abbruch) { break }
    }
  } finally {
    # eigenen Prozessbaum beenden (python und dessen ffmpeg), nichts anderes
    if (-not $pp.HasExited) { & taskkill.exe /PID $pp.Id /T /F 2>&1 | Out-Null }
    [void]$pp.WaitForExit(5000)
  }
  @{ exitcode = $pp.ExitCode; ausgabe = ((Get-Content "$ordner\$name.out.txt" -Raw) -replace '\s+$', ''); fehler = (((Get-Content "$ordner\$name.err.txt" -Raw) -replace '\s+$', '') -replace 'C:\\[^\s"'']+', '<Pfad>') }
}
try {
  $bericht.nvenc_probe = Lauf 'nvenc' @('pruefen.py', '--ffmpeg', $ff, '--ffprobe', $fp)
  if (-not $abbruch) { $bericht.cpu_referenz = Lauf 'cpu' @('pruefen.py', '--ffmpeg', $ff, '--ffprobe', $fp, '--cpu-reference') }
} catch { $abbruch = if ($abbruch) { $abbruch } else { 'Fehler: ' + $_.Exception.Message } }
$bericht.abbruch = $abbruch; $bericht.maximum = $max; $bericht.last_s = [math]::Round($gesamt.Elapsed.TotalSeconds, 1)
$bericht.dateien = @(Get-ChildItem $ordner -File | ForEach-Object { "$($_.Name) $($_.Length)" })
try { $n = Messe; $bericht.nachher = @{ gpu_last = $n[1]; vram_mib = $n[2]; temp = $n[4]; watt = $n[5] } } catch { }
$bericht.eigene_python_prozesse = @(Get-Process -Name python -ErrorAction SilentlyContinue | Where-Object { $script:eigene.Contains($_.Id) }).Count
[regex]::Replace(($bericht | ConvertTo-Json -Depth 6 -Compress), '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
