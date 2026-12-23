# Render-Test 01, Teil 2 (Diagnoselauf): ffmpeg h264_nvenc mit synthetischem Testbild (nullsrc) (Aura 13-19, 22.12.2026)
# Einmalig, hoechstens 20 s, nur eigener ffmpeg-Prozess, Nullausgabe, keine Dateien, keine Aenderung.
# Abbruch (nur eigener Prozess) bei GPU >= 80 Grad, thermischer Drosselung, Fremdlast, VRAM-Rest unter 1 GiB
# oder ausfallender Ueberwachung.
$ErrorActionPreference = 'Stop'
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$exe = (Get-ChildItem 'C:\ZOE_RENDER\*\node_modules\@remotion\compositor-win32-x64-msvc\ffmpeg.exe' | Select-Object -First 1).FullName
if (-not $exe) { throw 'ffmpeg nicht gefunden' }
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
# Abfrage mit eigener Zeitgrenze (3 s): haengt nvidia-smi, wird nur dieser Abfrageprozess beendet und die Ueberwachung gilt als ausgefallen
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
$gesamtStart = Get-Date
# Vorbedingung noch einmal pruefen
$v = Messe
if ($v[0] -notmatch 'RTX 5080') { throw 'falsche GPU' }
if ([double]$v[1] -ge 10 -or ([double]$v[3] - [double]$v[2]) -lt 12288) { throw 'nicht frei' }
$ramFrei = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
if ($ramFrei -lt 24) { throw "RAM nicht frei: $ramFrei GiB" }
$proz = New-Object System.Diagnostics.Process
$proz.StartInfo.FileName = $exe
$proz.StartInfo.Arguments = '-hide_banner -nostdin -benchmark -f lavfi -i nullsrc=s=1080x1920:r=30 -vf format=yuv420p -frames:v 300 -c:v h264_nvenc -preset p4 -an -f null -'
$proz.StartInfo.RedirectStandardError = $true
$proz.StartInfo.UseShellExecute = $false
$proz.StartInfo.CreateNoWindow = $true
$sw = [Diagnostics.Stopwatch]::StartNew()
[void]$proz.Start()
$fehlerTask = $proz.StandardError.ReadToEndAsync()
$maxTemp = 0; $maxLast = 0; $maxVram = 0; $maxWatt = 0; $abbruch = $null; $verlauf = @()
try {
while (-not $proz.HasExited) {
  Start-Sleep -Milliseconds 1000
  try { $m = Messe } catch { $abbruch = 'Ueberwachung ausgefallen'; break }
  $t = [double]$m[4]; $l = [double]$m[1]; $vr = [double]$m[2]; $w = [double]$m[5]
  $maxTemp = [math]::Max($maxTemp, $t); $maxLast = [math]::Max($maxLast, $l); $maxVram = [math]::Max($maxVram, $vr); $maxWatt = [math]::Max($maxWatt, $w)
  $verlauf += "t=$([math]::Round($sw.Elapsed.TotalSeconds,1))s temp=$t last=$l vram=$vr watt=$w drossel=$($m[6])"
  $drossel = 0; try { $drossel = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { }
  if ($t -ge 80) { $abbruch = 'GPU 80 Grad erreicht' }
  elseif (($drossel -band 0x1E8) -ne 0) { $abbruch = 'thermische Drosselung gemeldet' }
  elseif (([double]$m[3] - $vr) -lt 1024) { $abbruch = 'VRAM unter 1 GiB frei' }
  elseif ($sw.Elapsed.TotalSeconds -gt 20) { $abbruch = 'Zeitgrenze 20 s' }
  if ($abbruch) { break }
}
} finally {
  # Egal was passiert: nur der eigene ffmpeg-Prozess wird beendet, nie ein fremder
  if (-not $proz.HasExited) { $proz.Kill() }
  [void]$proz.WaitForExit(5000)
}
$sw.Stop()
$fehler = $fehlerTask.Result
# Letzte Fortschrittszeile zaehlt, nicht die erste
$mf = [regex]::Matches($fehler, 'frame=\s*(\d+)'); $frames = if ($mf.Count) { [int]$mf[$mf.Count - 1].Groups[1].Value } else { 0 }
$mp = [regex]::Matches($fehler, 'fps=\s*([\d.]+)'); $fps = if ($mp.Count) { $mp[$mp.Count - 1].Groups[1].Value } else { $null }
$bench = $null; $rt = $null
if ($fehler -match 'bench: utime=(\S+) stime=(\S+) rtime=([\d.]+)s?') { $bench = "utime=$($Matches[1]) stime=$($Matches[2]) rtime=$($Matches[3])"; $rt = [double]$Matches[3] }
$nach = try { Messe } catch { @($null,$null,$null,$null,$null,$null,$null) }
[ordered]@{
  rechner = $env:COMPUTERNAME; gpu = $v[0]; start = $gesamtStart.ToString('yyyy-MM-dd HH:mm:ss zzz')
  vorher = @{ gpu_last = $v[1]; vram_belegt_mib = $v[2]; temp = $v[4]; watt = $v[5]; ram_frei_gib = $ramFrei }
  abbruch = $abbruch; frames = $frames; dauer_s = [math]::Round($sw.Elapsed.TotalSeconds, 2)
  fps_ffmpeg = $fps; fps_wanduhr_mit_ueberwachung = if ($sw.Elapsed.TotalSeconds -gt 0) { [math]::Round($frames / $sw.Elapsed.TotalSeconds, 1) } else { $null }; fps_aus_ffmpeg_rtime = if ($rt -gt 0) { [math]::Round($frames / $rt, 1) } else { $null }
  bench = $bench; exitcode = $proz.ExitCode
  maximum = @{ temp = $maxTemp; gpu_last = $maxLast; vram_mib = $maxVram; watt = $maxWatt }
  nachher = @{ gpu_last = $nach[1]; vram_belegt_mib = $nach[2]; temp = $nach[4]; watt = $nach[5] }
  eigener_prozess_beendet = $proz.HasExited
  ffmpeg_meldung_ende = ((($fehler -replace "C:\\\S+", "<Pfad>") -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 14) -join " | ")
  verlauf = $verlauf
  hinweis = 'Quelle nullsrc (schwarze Bilder, die Remotion-ffmpeg-Kopie hat keine testsrc/color-Filter), Abweichung von testsrc2. Bilder werden auf der CPU erzeugt, h264_nvenc encodiert auf der GPU. Misst nur Videoencoding, keine KI. Schwarze Bilder sind leichter zu encodieren als echtes Material.'
} | ConvertTo-Json -Depth 4 -Compress
