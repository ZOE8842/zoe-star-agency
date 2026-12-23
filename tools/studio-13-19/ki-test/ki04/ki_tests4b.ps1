# KI-04 Teil A2 (Wiederholung mit /no_think, weil think=false bei diesem Modell nicht greift): Testreihe T1-T6 mit qwen3:30b-a3b (MoE) auf dem Render-PC (Aura 13-19, 22.12.2026), abgeleitet aus ki_tests.ps1 (KI-02)
# Unterschiede zu KI-02: anderes Modell, Reserve von 1,5 GiB VRAM (OLLAMA_GPU_OVERHEAD, damit bei Teil-Auslagerung > 1 GiB frei bleiben),
# Gesamtgrenze dieses Teils 300 s, kein 8192er Kontextfall. Alles andere gleich.
# Nur synthetische Daten. Nur eigener Testserver auf 127.0.0.1:11435, strikt nacheinander.
# Grenzen: 15 s Leerlauf vorher (GPU < 10 %, >= 12 GiB VRAM, >= 24 GiB RAM frei), Ueberwachung jede Sekunde,
# Abbruch bei GPU >= 80 Grad, Drosselung, < 1 GiB VRAM frei, ausgefallener Ueberwachung, neuer Fremdnutzung,
# je Anfrage max. 120 s, Last in diesem Teil max. 300 s (Teil B ebenfalls 300 s, zusammen 600 s). Danach Modell entladen, eigenen Server beenden.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$basis = 'C:\ZOE_RENDER\ollama'
$exe = "$basis\app\ollama.exe"
$smi = 'C:\Windows\System32\nvidia-smi.exe'
$abfrage = 'name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks_throttle_reasons.active'
$extra = 'clocks.sm,clocks.max.sm,clocks.mem,pstate,pcie.link.gen.current,pcie.link.width.current,power.limit,power.max_limit'
$fremdMuster = '^(obs64|ffmpeg|remotion|blender|resolve|premiere|vlc|steam|stream|whisper|python)'
$bericht = [ordered]@{ start = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz'); rechner = $env:COMPUTERNAME }

function SmiAbfrage($feld) {
  $p = New-Object System.Diagnostics.Process
  $p.StartInfo.FileName = $smi; $p.StartInfo.Arguments = "--query-gpu=$feld --format=csv,noheader,nounits"
  $p.StartInfo.RedirectStandardOutput = $true; $p.StartInfo.UseShellExecute = $false; $p.StartInfo.CreateNoWindow = $true
  [void]$p.Start(); $aufgabe = $p.StandardOutput.ReadToEndAsync()
  if (-not $p.WaitForExit(3000)) { $p.Kill(); throw 'Ueberwachung haengt' }
  $z = $aufgabe.Result.Trim() -split ',\s*'
  if ($z.Count -lt 2) { throw 'Ueberwachung liefert nichts' }
  $z
}
function Messe { $z = SmiAbfrage $abfrage; if ($z.Count -lt 7) { throw 'Ueberwachung unvollstaendig' }; $z }
function RamFrei { [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1) }
function Fremd { @(Get-Process | Where-Object { $_.ProcessName -match $fremdMuster -and $_.Id -ne $PID }) }
function AsciiJson($o) { [regex]::Replace(($o | ConvertTo-Json -Depth 8 -Compress), '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value }) }

# ---------- Testdaten (alles erfunden) ----------
$zufall = New-Object System.Random 22122026
function Z($a, $b) { $zufall.Next($a, $b + 1) }

# T1 Uebersetzung
$t1Hinweise = @(
  @('Your creator application has been approved. Welcome to the agency.', 'genehmigt|bewilligt|angenommen|zugelassen|akzeptiert'),
  @('New incentive task available: reach 20 hours of LIVE this week.', 'Anreiz|Bonus|Aufgabe'),
  @('Policy update: gifting requests during LIVE are no longer allowed.', 'Richtlinie|Regel|Policy'),
  @('Your payout of 120 USD has been scheduled for Friday.', '120'),
  @('Please verify your phone number to keep your account active.', 'Telefonnummer|Handynummer')
)
$t1Prompt = "Uebersetze diese 5 englischen Hinweise knapp und sachlich ins Deutsche. Gib genau 5 nummerierte Zeilen aus, sonst nichts.`n" + (($t1Hinweise | ForEach-Object -Begin { $i = 0 } -Process { $i++; "$i) $($_[0])" }) -join "`n")

# T2 Einordnung (Loesung fest, Reihenfolge je Lauf gemischt)
$t2Nachr = @(
  @('Deine Bewerbung als Creator wurde angenommen.', 'Bewerbung'),
  @('Neue Anreizaufgabe: 10 Stunden LIVE diese Woche.', 'Anreiz'),
  @('Regelupdate: Spendenaufrufe sind im LIVE nicht erlaubt.', 'Regel'),
  @('Deine Auszahlung von 80 USD wurde ueberwiesen.', 'Zahlung'),
  @('Das Wartungsfenster der App ist am Sonntag.', 'Sonstiges'),
  @('Wir haben deine Unterlagen zur Bewerbung erhalten.', 'Bewerbung'),
  @('Bonus: 500 Diamanten extra bei 15 LIVE-Tagen.', 'Anreiz'),
  @('Neue Richtlinie zu Musikrechten im LIVE.', 'Regel'),
  @('Rechnung Nr. 4711 ist bezahlt.', 'Zahlung'),
  @('Danke fuer dein Feedback zum Newsletter.', 'Sonstiges')
)
function T2Aufbau($lauf) {
  $idx = 0..9
  if ($lauf -eq 2) { $idx = 9..0 } elseif ($lauf -eq 3) { $idx = @(4, 7, 0, 9, 2, 5, 1, 8, 3, 6) }
  $zeilen = @(); $loes = @{}; $n = 0
  foreach ($k in $idx) { $n++; $zeilen += "$n) $($t2Nachr[$k][0])"; $loes[$n] = $t2Nachr[$k][1] }
  @{ prompt = "Ordne jede Nachricht genau einer Kategorie zu: Bewerbung, Anreiz, Regel, Zahlung, Sonstiges. Gib nur ein JSON-Array aus Objekten der Form {`"id`":Nummer,`"kategorie`":`"Kategorie`"} aus, sonst nichts.`n" + ($zeilen -join "`n"); loesung = $loes }
}

# T3 Bereinigung (3 Varianten)
$t3 = @(
  @{ daten = 'A1,Raum A,Geschenk,250 / B1,Raum B,Geschenk,540 / B1,Raum B,Geschenk,540 / C1,Raum C,Geschenk,110 / C2,Raum C,Besuch,0'; reihenfolge = 'B,A,C'; summe = 900; doppelt = 'B1' },
  @{ daten = 'A1,Raum A,Geschenk,310 / B1,Raum B,Geschenk,180 / C1,Raum C,Geschenk,720 / C1,Raum C,Geschenk,720 / A2,Raum A,Besuch,0'; reihenfolge = 'C,A,B'; summe = 1210; doppelt = 'C1' },
  @{ daten = 'A1,Raum A,Geschenk,90 / B1,Raum B,Geschenk,415 / C1,Raum C,Geschenk,260 / A1,Raum A,Geschenk,90 / B2,Raum B,Besuch,0'; reihenfolge = 'B,C,A'; summe = 765; doppelt = 'A1' }
)
function T3Prompt($v) { "Erstelle einen kurzen Bericht auf Deutsch. Jeder Eintrag enthaelt Ereignis-ID, Raum, Art und Diamanten. Identische IDs nur einmal zaehlen. $($v.daten). Sortiere die Raeume nach Geschenkwert absteigend. Nenne Summe, Anzahl eindeutiger Geschenke und Besuche sowie den Grund fuer die Bereinigung." }

# T4 Tagesfazit (3 Varianten, 6 Raeume)
function T4Daten {
  $namen = 'Raum Nord', 'Raum Sued', 'Raum Ost', 'Raum West', 'Raum Mitte', 'Raum Hafen'
  $r = foreach ($n in $namen) { [pscustomobject]@{ name = $n; zuschauer = (Z 40 900); diamanten = ((Z 20 400) * 50); minuten = (Z 30 240) } }
  $r
}
$t4Varianten = @((T4Daten), (T4Daten), (T4Daten))
function T4Prompt($raeume) {
  $z = ($raeume | ForEach-Object { "$($_.name): $($_.zuschauer) Zuschauer, $($_.diamanten) Diamanten, $($_.minuten) Minuten" }) -join "`n"
  "Schreibe aus dieser LIVE-Statistik ein Tagesfazit in genau 3 Saetzen auf Deutsch. Nenne die Gesamtzahl der Diamanten und den Raum mit den meisten Diamanten. Verwende nur Zahlen aus den Daten oder Summen davon.`n$z"
}

# T5 JSON-Extraktion (3 Varianten, 5 Zeilen)
$t5 = @(
  @(@('demo_1', 20, 340, 'DE'), @('demo_2', 95, 1200, 'FR'), @('demo_3', 8, 45, 'DE'), @('demo_4', 140, 77, 'FR'), @('demo_5', 33, 510, 'DE')),
  @(@('demo_6', 12, 90, 'FR'), @('demo_7', 60, 2300, 'DE'), @('demo_8', 5, 18, 'DE'), @('demo_9', 180, 640, 'FR'), @('demo_10', 47, 305, 'DE')),
  @(@('demo_11', 25, 410, 'DE'), @('demo_12', 70, 88, 'FR'), @('demo_13', 15, 1500, 'FR'), @('demo_14', 110, 260, 'DE'), @('demo_15', 3, 9, 'FR'))
)
function T5Zeilen($satz, $lauf) {
  $i = 0
  ($satz | ForEach-Object {
    $i++
    if ($lauf -eq 3 -and $i % 2 -eq 0) { "@$($_[0]) $($_[2]) Zuschauer, $($_[3]), live seit $($_[1]) min" } else { "@$($_[0]) live seit $($_[1]) min, $($_[2]) Zuschauer, $($_[3])" }
  }) -join "`n"
}
function T5Prompt($satz, $lauf) { "Extrahiere aus jeder Zeile die Felder handle (ohne @), minuten (Zahl), zuschauer (Zahl) und land (DE oder FR). Gib nur ein JSON-Array mit 5 Objekten aus, sonst nichts.`n" + (T5Zeilen $satz $lauf) }

# T6 Kurztext
$t6Prompt = "Schreibe zwei freundliche, kurze Erinnerungen auf Deutsch an die fiktive Creatorin Demo Lea: Sie soll ihre Push-Zeiten fuer die naechste Woche eintragen (Mittwoch bis Sonntag, pro Tag hoechstens eine Zeit). Nur ein Entwurf. Fassung 1 hoechstens 2 Saetze, Fassung 2 etwas persoenlicher, hoechstens 4 Saetze. Kein Druck, keine Drohung, keine Links. Beschrifte die Texte mit Fassung 1: und Fassung 2:."

# ---------- Auswertung ----------
function JsonAusText($text, $klammer) {
  $a = $text.IndexOf($klammer); $e = $text.LastIndexOf($(if ($klammer -eq '[') { ']' } else { '}' }))
  if ($a -lt 0 -or $e -le $a) { return $null }
  try { $text.Substring($a, $e - $a + 1) | ConvertFrom-Json } catch { $null }
}
function ZahlenIn($text) { @([regex]::Matches(($text -replace '(?<=\d)[.\s](?=\d{3}\b)', ''), '\d+') | ForEach-Object { [int64]$_.Value }) }

# Auswertung darf nie die Testreihe abbrechen: Fehler in der Auswertung = nicht bestanden
function Bewerte($test, $lauf, $antwort, $ctx) {
  try { BewerteRoh $test $lauf $antwort $ctx } catch { @{ treffer = $false; detail = "Auswertungsfehler: $($_.Exception.Message)"; richtig = 0 } }
}
function BewerteRoh($test, $lauf, $antwort, $ctx) {
  switch ($test) {
    'T1' {
      $zeilen = @($antwort -split "`n" | Where-Object { $_.Trim() -match '^\d' })
      $ok = 0; for ($i = 0; $i -lt 5; $i++) { if ($zeilen.Count -gt $i -and $zeilen[$i] -match $t1Hinweise[$i][1]) { $ok++ } }
      @{ treffer = ($ok -eq 5 -and $zeilen.Count -eq 5); detail = "$ok von 5 Zeilen mit erwartetem Stichwort, $($zeilen.Count) Zeilen" }
    }
    'T2' {
      $arr = JsonAusText $antwort '['
      if (-not $arr) { return @{ treffer = $false; detail = 'kein gueltiges JSON'; richtig = 0 } }
      # jede erwartete ID zaehlt hoechstens einmal, doppelte oder fremde IDs zaehlen nicht
      $richtig = 0; $gesehen = @{}
      foreach ($o in @($arr)) {
        $id = 0
        if ([int]::TryParse("$($o.id)", [ref]$id) -and $ctx.loesung.ContainsKey($id) -and -not $gesehen.ContainsKey($id)) {
          $gesehen[$id] = $true
          if ($ctx.loesung[$id] -eq "$($o.kategorie)") { $richtig++ }
        }
      }
      @{ treffer = ($richtig -ge 9 -and $gesehen.Count -eq 10); detail = "$richtig von 10 richtig, $($gesehen.Count) verschiedene IDs"; richtig = $richtig }
    }
    'T3' {
      $v = $ctx; $s = $antwort
      $pos = @(); foreach ($b in ($v.reihenfolge -split ',')) { $m = [regex]::Match($s, "Raum $b\b"); $pos += $(if ($m.Success) { $m.Index } else { -1 }) }
      $reihe = ($pos[0] -ge 0 -and $pos[0] -lt $pos[1] -and $pos[1] -lt $pos[2])
      $summe = ((ZahlenIn $s) -contains [int64]$v.summe)
      $dopp = ($s -match [regex]::Escape($v.doppelt))
      @{ treffer = ($reihe -and $summe -and $dopp); detail = "Reihenfolge=$reihe Summe=$summe doppelte-ID-genannt=$dopp" }
    }
    'T4' {
      $r = $ctx
      $gesamtD = ($r | Measure-Object diamanten -Sum).Sum
      $top = ($r | Sort-Object diamanten -Descending | Select-Object -First 1).name
      $erlaubt = New-Object 'System.Collections.Generic.HashSet[int64]'
      foreach ($x in $r) { [void]$erlaubt.Add($x.zuschauer); [void]$erlaubt.Add($x.diamanten); [void]$erlaubt.Add($x.minuten) }
      [void]$erlaubt.Add($gesamtD); [void]$erlaubt.Add(($r | Measure-Object zuschauer -Sum).Sum); [void]$erlaubt.Add(($r | Measure-Object minuten -Sum).Sum)
      $fremdeZahlen = @(ZahlenIn $antwort | Where-Object { $_ -ge 100 -and -not $erlaubt.Contains($_) })
      $saetze = @([regex]::Matches($antwort, '[.!?](\s|$)')).Count
      $hatSumme = ((ZahlenIn $antwort) -contains [int64]$gesamtD)
      $hatTop = ($antwort -match [regex]::Escape($top)) -or ($antwort -match [regex]::Escape(($top -replace '^Raum ', '')))
      @{ treffer = ($hatSumme -and $hatTop -and $fremdeZahlen.Count -eq 0 -and $saetze -ge 2 -and $saetze -le 4); detail = "Gesamt $gesamtD genannt=$hatSumme, Top $top genannt=$hatTop, nicht belegte Zahlen=$($fremdeZahlen.Count), Saetze=$saetze" }
    }
    'T5' {
      $arr = JsonAusText $antwort '['
      if (-not $arr) { return @{ treffer = $false; detail = 'kein gueltiges JSON' } }
      $ok = 0
      foreach ($s in $ctx) { $m = @($arr | Where-Object { "$($_.handle)" -replace '^@', '' -eq $s[0] }) | Select-Object -First 1; if ($m -and [int]$m.minuten -eq $s[1] -and [int]$m.zuschauer -eq $s[2] -and "$($m.land)" -eq $s[3]) { $ok++ } }
      $n = @($arr).Count; $eind = @($arr | ForEach-Object { "$($_.handle)" } | Select-Object -Unique).Count
      @{ treffer = ($ok -eq 5 -and $n -eq 5 -and $eind -eq 5); detail = "$ok von 5 Zeilen exakt, $n Objekte, $eind verschiedene Handles" }
    }
    'T6' {
      $f1 = $antwort -match 'Fassung 1'; $f2 = $antwort -match 'Fassung 2'; $push = $antwort -match 'Push'; $lea = $antwort -match 'Lea'; $link = $antwort -match 'http'
      @{ treffer = ($f1 -and $f2 -and $push -and $lea -and -not $link); detail = "Fassung1=$f1 Fassung2=$f2 Push=$push Lea=$lea Link=$link" }
    }
  }
}

# ---------- Vorpruefung ----------
if ($env:COMPUTERNAME -ne 'STIIVESTREAMING') { throw 'falscher Rechner' }
if (-not (Test-Path $exe)) { throw 'Installation fehlt' }
if (Get-NetTCPConnection -LocalPort 11435 -ErrorAction SilentlyContinue) { throw 'Port 11435 belegt' }
if ((Fremd).Count) { throw ('Fremdprozess: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',')) }
if (@(Get-Process -Name ollama -ErrorAction SilentlyContinue).Count) { throw 'es laeuft schon ein ollama-Prozess (nicht von uns)' }
$leer = @()
1..15 | ForEach-Object { $m = Messe; $leer += , @([double]$m[1], ([double]$m[3] - [double]$m[2]), [double]$m[4]); Start-Sleep -Seconds 1 }
$bericht.gpu = (Messe)[0]
if ($bericht.gpu -notmatch 'RTX 5080') { throw 'falsche GPU' }
$maxLeer = ($leer | ForEach-Object { $_[0] } | Measure-Object -Maximum).Maximum
$minFrei = ($leer | ForEach-Object { $_[1] } | Measure-Object -Minimum).Minimum
$ram0 = RamFrei
$bericht.leerlauf = @{ gpu_last_max = $maxLeer; vram_frei_min_mib = $minFrei; temp = $leer[-1][2]; ram_frei_gib = $ram0 }
if ($maxLeer -ge 10 -or $minFrei -lt 12288 -or $ram0 -lt 24) { throw 'Rechner nicht frei' }
try { $bericht.leerlauf.extra = (SmiAbfrage $extra) -join ' | ' } catch { }

# ---------- Testserver ----------
$env:OLLAMA_HOST = '127.0.0.1:11435'; $env:OLLAMA_NO_CLOUD = '1'; $env:OLLAMA_MODELS = "$basis\modelle"
$env:OLLAMA_NUM_PARALLEL = '1'; $env:OLLAMA_GPU_OVERHEAD = '1610612736'; $env:OLLAMA_MAX_LOADED_MODELS = '1'; $env:USERPROFILE = "$basis\home"; $env:HOME = "$basis\home"
$logAus = "$basis\logs\tests4b_out.log"; $logErr = "$basis\logs\tests4b_err.log"
$server = Start-Process -FilePath $exe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput $logAus -RedirectStandardError $logErr
$bericht.laeufe = @(); $bericht.diagnose = $null; $bericht.abbruch = $null
$max = @{ temp = 0; watt = 0; vram_mib = 0; gpu_last = 0 }; $ramMin = $ram0
$gesamt = [Diagnostics.Stopwatch]::StartNew()
$http = $null
$abbruchGrund = $null

# Eine Anfrage mit Ueberwachung. Rueckgabe: Hashtable mit antwort/metriken oder abbruch.
function Anfrage($prompt, $ctx, $predict, [bool]$diagnose) {
  $body = @{ model = 'qwen3:30b-a3b'; stream = $false; think = $false; keep_alive = '10m'; options = @{ temperature = 0; num_ctx = $ctx; num_predict = $predict }; prompt = ($prompt + "`n/no_think") } | ConvertTo-Json -Depth 4 -Compress
  $inhalt = New-Object System.Net.Http.StringContent($body, [Text.Encoding]::UTF8, 'application/json')
  $cts = New-Object System.Threading.CancellationTokenSource
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $aufgabe = $script:http.PostAsync('http://127.0.0.1:11435/api/generate', $inhalt, $cts.Token)
  $ps = $null; $ticks = @()
  while (-not $aufgabe.IsCompleted) {
    Start-Sleep -Milliseconds 1000
    try { $m = Messe } catch { $cts.Cancel(); return @{ abbruch = 'Ueberwachung ausgefallen' } }
    $t = [double]$m[4]; $w = [double]$m[5]; $vr = [double]$m[2]; $l = [double]$m[1]
    $script:max.temp = [math]::Max($script:max.temp, $t); $script:max.watt = [math]::Max($script:max.watt, $w); $script:max.vram_mib = [math]::Max($script:max.vram_mib, $vr); $script:max.gpu_last = [math]::Max($script:max.gpu_last, $l)
    $script:ramMin = [math]::Min($script:ramMin, (RamFrei))
    try { $p = Invoke-RestMethod 'http://127.0.0.1:11435/api/ps' -TimeoutSec 2; if (@($p.models).Count -and $p.models[0].size -gt 0) { $ps = @{ groesse = $p.models[0].size; vram = $p.models[0].size_vram; gpu_prozent = [math]::Round(100 * $p.models[0].size_vram / $p.models[0].size, 1); kontext = $p.models[0].context_length } } } catch { }
    if ($diagnose) { try { $ticks += (@("t=$([math]::Round($sw.Elapsed.TotalSeconds))s last=$l vram=$vr watt=$w temp=$t") + (SmiAbfrage $extra)) -join ' ' } catch { } }
    $drossel = 0; $drosselLesbar = $true
    try { $drossel = [Convert]::ToInt64(($m[6] -replace '^0x', ''), 16) } catch { $drosselLesbar = $false }
    $grund = $null
    if (-not $drosselLesbar) { $grund = 'Drosselwert nicht lesbar (Ueberwachung unvollstaendig)' }
    elseif ($t -ge 80) { $grund = 'GPU 80 Grad erreicht' }
    elseif (($drossel -band 0x1E8) -ne 0) { $grund = 'thermische Drosselung gemeldet' }
    elseif (([double]$m[3] - $vr) -lt 1024) { $grund = 'VRAM unter 1 GiB frei' }
    elseif ((Fremd).Count) { $grund = 'neue Fremdnutzung: ' + ((Fremd | ForEach-Object { $_.ProcessName }) -join ',') }
    elseif ($sw.Elapsed.TotalSeconds -gt 120) { $grund = 'Zeitgrenze 120 s je Anfrage' }
    elseif ($script:gesamt.Elapsed.TotalSeconds -gt 300) { $grund = 'Zeitgrenze 300 s in Teil A' }
    if ($grund) { $cts.Cancel(); return @{ abbruch = $grund } }
  }
  $sw.Stop()
  $res = $aufgabe.Result
  $roh = $res.Content.ReadAsStringAsync().Result
  if (-not $res.IsSuccessStatusCode) { return @{ abbruch = "HTTP $([int]$res.StatusCode)" } }
  $a = $roh | ConvertFrom-Json
  if ($a.error -or -not $a.eval_count) { return @{ abbruch = 'API-Fehler oder keine Token-Zaehlung' } }
  @{ antwort = $a.response; wanduhr_s = [math]::Round($sw.Elapsed.TotalSeconds, 2); lade_ns = $a.load_duration; prompt_tokens = $a.prompt_eval_count; prompt_ns = $a.prompt_eval_duration
     eval_count = $a.eval_count; eval_ns = $a.eval_duration; tps = [math]::Round($a.eval_count * 1e9 / $a.eval_duration, 1)
     prompt_tps = $(if ($a.prompt_eval_duration -gt 0) { [math]::Round($a.prompt_eval_count * 1e9 / $a.prompt_eval_duration, 1) } else { $null })
     ps = $ps; ticks = $ticks }
}

try {
  $http = New-Object System.Net.Http.HttpClient
  $http.Timeout = [TimeSpan]::FromSeconds(130)
  $bereit = $false
  1..30 | ForEach-Object { if (-not $bereit) { Start-Sleep -Seconds 1; try { Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 2 | Out-Null; $bereit = $true } catch { } } }
  if (-not $bereit) { throw 'Testserver startet nicht' }
  $bericht.version = (Invoke-RestMethod 'http://127.0.0.1:11435/api/version' -TimeoutSec 3).version
  $bericht.bindung = @(Get-NetTCPConnection -LocalPort 11435 -State Listen | Select-Object -ExpandProperty LocalAddress)
  if (@($bericht.bindung | Where-Object { $_ -ne '127.0.0.1' }).Count) { throw 'Server lauscht nicht nur auf Loopback' }

  # Plan: (Test, Lauf, Prompt, Kontext, Vorhersage-Limit, Auswertungskontext)
  $plan = @()
  $plan += , @('T3', 0, (T3Prompt $t3[0]), 2048, 180, $t3[0]) # Lauf 0 = Diagnose und Aufwaermen (kalt), zaehlt nicht zu T3
  for ($l = 1; $l -le 3; $l++) { $plan += , @('T1', $l, $t1Prompt, 2048, 200, $null) }
  for ($l = 1; $l -le 3; $l++) { $c = T2Aufbau $l; $plan += , @('T2', $l, $c.prompt, 2048, 260, $c) }
  for ($l = 1; $l -le 3; $l++) { $plan += , @('T3', $l, (T3Prompt $t3[$l - 1]), 2048, 180, $t3[$l - 1]) }
  for ($l = 1; $l -le 3; $l++) { $plan += , @('T4', $l, (T4Prompt $t4Varianten[$l - 1]), 2048, 160, $t4Varianten[$l - 1]) }
  for ($l = 1; $l -le 3; $l++) { $plan += , @('T5', $l, (T5Prompt $t5[$l - 1] $l), 2048, 260, $t5[$l - 1]) }
  for ($l = 1; $l -le 3; $l++) { $plan += , @('T6', $l, $t6Prompt, 2048, 220, $null) }

  foreach ($s in $plan) {
    if ($abbruchGrund) { break }
    $name = $s[0]; $lauf = $s[1]
    $r = Anfrage $s[2] $s[3] $s[4] ($lauf -eq 0)
    if ($r.abbruch) { $abbruchGrund = "$name Lauf ${lauf}: $($r.abbruch)"; break }
    $testName = $name -replace '-8192', ''
    $b = if ($lauf -eq 0) { @{ treffer = $null; detail = 'Diagnoselauf' } } else { Bewerte $testName $lauf $r.antwort $s[5] }
    $eintrag = [ordered]@{ test = $name; lauf = $lauf; kontext = $s[3]; treffer = $b.treffer; detail = $b.detail; wanduhr_s = $r.wanduhr_s; lade_s = [math]::Round($r.lade_ns / 1e9, 2)
      gpu_anteil_prozent = $(if ($r.ps) { $r.ps.gpu_prozent } else { $null }); prompt_tokens = $r.prompt_tokens; prompt_tps = $r.prompt_tps; eval_count = $r.eval_count; tps = $r.tps; antwort = $r.antwort.Substring(0, [math]::Min(500, $r.antwort.Length)) }
    $bericht.laeufe += $eintrag
    if ($lauf -eq 0) { $bericht.diagnose = @{ ps_waehrend_lauf = $r.ps; ticks = $r.ticks } }
  }
} catch {
  $bericht.abbruch = 'Fehler: ' + $_.Exception.Message
} finally {
  if ($abbruchGrund) { $bericht.abbruch = $abbruchGrund }
  if ($http) { $http.Dispose() }
  try { Invoke-RestMethod 'http://127.0.0.1:11435/api/generate' -Method Post -Body '{"model":"qwen3:30b-a3b","keep_alive":0}' -ContentType 'application/json' -TimeoutSec 10 | Out-Null } catch { }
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
# Auszug aus dem Server-Protokoll fuer die Diagnose (Pfade entfernt)
try {
  $bericht.protokoll_auszug = @(Get-Content $logErr | Select-String -Pattern 'offload|layers|n_gpu|flash|ggml_cuda_init|Device 0|compute capability|KV|graph|fitting|memory breakdown|CUDA0|load_tensors|rope|ctx' | Select-Object -First 30 | ForEach-Object { (($_.Line -replace 'C:\\[^\s"'']+', '<Pfad>') -replace '\d+\.\d+\.\d+\.\d+', '<ip>') } | ForEach-Object { $_.Substring(0, [math]::Min(220, $_.Length)) })
} catch { }
AsciiJson $bericht
