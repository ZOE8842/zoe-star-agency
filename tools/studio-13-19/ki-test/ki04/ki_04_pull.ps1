# KI-04 Teil 0: genau ein zusaetzliches Modell (qwen3:30b-a3b) aus der offiziellen Ollama-Registry holen (Aura 13-19, 22.12.2026)
# Nur eigener Testserver auf 127.0.0.1:11435, Cloud aus, eigener Modellordner. Keine weiteren Downloads, keine Systemaenderung.
$ErrorActionPreference = 'Stop'
$basis = 'C:\ZOE_RENDER\ollama'
$exe = "$basis\app\ollama.exe"
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }
if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
$gpu = (& $smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits) -split ',\s*'
$bericht.gpu = $gpu[0]
if ($gpu[0] -notmatch 'RTX 5080' -or [double]$gpu[1] -ge 10) { throw 'GPU nicht frei oder falsch' }
$fremd = @(Get-Process | Where-Object { $_.ProcessName -match '^(ollama|python|obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper)' })
if ($fremd.Count) { throw ('Fremdprozess: ' + (($fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
if (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue) { throw 'Port 11435 belegt' }
$frei = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht.frei_gib_vorher = $frei
if ($frei -lt 30) { throw "zu wenig Platz: $frei GiB" }
$vorhanden = Test-Path "$basis\modelle\manifests\registry.ollama.ai\library\qwen3\30b-a3b"
$bericht.schon_vorhanden = $vorhanden
$env:OLLAMA_HOST = '127.0.0.1:11435'; $env:OLLAMA_NO_CLOUD = '1'; $env:OLLAMA_MODELS = "$basis\modelle"
$env:OLLAMA_NUM_PARALLEL = '1'; $env:OLLAMA_MAX_LOADED_MODELS = '1'; $env:USERPROFILE = "$basis\home"; $env:HOME = "$basis\home"
$server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$basis\logs\pull30_out.log" -RedirectStandardError "$basis\logs\pull30_err.log"
try {
  $bereit = $false
  1..30 | ForEach-Object { if (-not $bereit) { Start-Sleep -Seconds 1; try { Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 2 | Out-Null; $bereit = $true } catch { } } }
  if (-not $bereit) { throw 'Testserver startet nicht' }
  $bericht.bindung = @(Get-NetTCPConnection -LocalPort 11435 -State Listen | Select-Object -ExpandProperty LocalAddress)
  if (@($bericht.bindung | Where-Object { $_ -ne '127.0.0.1' }).Count) { throw 'Server lauscht nicht nur auf Loopback' }
  if (-not $vorhanden) {
    $t1 = Get-Date
    $pull = Start-Process -FilePath $exe -ArgumentList 'pull', 'qwen3:30b-a3b' -WindowStyle Hidden -PassThru -RedirectStandardOutput "$basis\logs\pull30_cli_out.log" -RedirectStandardError "$basis\logs\pull30_cli_err.log"
    $null = $pull.Handle
    if (-not $pull.WaitForExit(1500000)) { Stop-Process -Id $pull.Id -Force; throw 'Download dauert laenger als 25 min, abgebrochen' }
    $bericht.pull_exitcode = $pull.ExitCode
    $bericht.pull_sekunden = [math]::Round(((Get-Date) - $t1).TotalSeconds)
    if ($null -ne $pull.ExitCode -and $pull.ExitCode -ne 0) { throw "Download fehlgeschlagen, Exitcode $($pull.ExitCode)" }
  }
  $tags = Invoke-RestMethod 'http://127.0.0.1:11435/api/tags'
  if (-not (@($tags.models) | Where-Object { $_.name -eq 'qwen3:30b-a3b' })) { throw 'Modell qwen3:30b-a3b fehlt nach dem Download' }
  $bericht.modelle = @($tags.models | ForEach-Object { @{ name = $_.name; digest = $_.digest; groesse_bytes = $_.size; quant = $_.details.quantization_level; parameter = $_.details.parameter_size; familie = $_.details.family } })
} finally {
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  Start-Sleep -Seconds 2
}
$bericht.server_beendet = (-not (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue))
$bericht.frei_gib_nachher = [math]::Round((Get-PSDrive C).Free / 1GB, 1)
$bericht.ordner_gib = [math]::Round(((Get-ChildItem $basis -Recurse -File | Measure-Object Length -Sum).Sum) / 1GB, 1)
$bericht.ende = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz')
[regex]::Replace(($bericht | ConvertTo-Json -Depth 4 -Compress), '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
