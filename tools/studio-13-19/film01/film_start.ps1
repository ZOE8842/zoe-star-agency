# FILM-01 lokaler Startweg "ZOE Eventstudio" (Aura 13-19, 22.12.2026). Ablauf, Status, Fehler- und Abbruchpfad sind mit -Trocken getestet (tests/studio-13-19.test.mjs);
# der echte Lauf aller Schritte hintereinander wurde NICHT ausgefuehrt, die Schritte liefen einzeln ueber film_job.ps1.
# Aufruf auf STIIVESTREAMING (nur im Leerlauf): powershell -File film_start.ps1 -Event "Vor dem ersten Ton" -Sprache DE -Modus Entwurf
# Steuerung: seriell, Status je Schritt in <Arbeit>\status.json, Fehlerprotokoll <Arbeit>\fehler.txt, Ergebnis <Arbeit>\out.
# Abbruch des eigenen Auftrags: Datei <Arbeit>\STOP.txt anlegen (wirkt zwischen den Schritten) oder das Fenster schliessen;
# laufende Schritte werden von film_job.ps1 bei Hitze/Drosselung/Fremdnutzung selbst beendet. Kein Upload, kein Versand.
param(
  [string]$Event = 'Vor dem ersten Ton',
  [ValidateSet('DE', 'FR')][string]$Sprache = 'DE',
  [ValidateSet('Entwurf', 'Final')][string]$Modus = 'Entwurf',   # Entwurf = nur Fassung A, Final = A und B
  [string]$Logo = '',                                            # nur eine bestaetigte Originaldatei (.webp/.png), sonst bleibt das vorhandene Logo
  [string]$Arbeit = 'C:\ZOE_RENDER\film01\arbeit',
  [switch]$Trocken                                                # Probelauf: prueft Ablauf, Status, Abbruch (STOP.txt) ohne etwas zu rechnen
)
$ErrorActionPreference = 'Stop'
$ordner = if ($Trocken) { $PSScriptRoot } else { 'C:\ZOE_RENDER\film01' }
$venvFilm = 'C:\ZOE_RENDER\venv_film\Scripts\python.exe'
New-Item -ItemType Directory -Path "$Arbeit\logo" -Force | Out-Null
# Update 7.2 (Codex-P2): nur .webp/.png. Erst in eine Zwischendatei kopieren (die Quelle darf die
# bisherige Kopie selbst sein), dann alte Kopien beider Endungen ersetzen. Mit neuem Logo werden der
# Logo-Zwischenschnitt verworfen und fertige Videos dieser Sprache nach out\alt_<Zeit> verschoben
# (nicht geloescht), damit kein Video mit altem Logo als "schon vorhanden" stehen bleibt.
if ($Logo) {
  if (-not (Test-Path $Logo)) { throw 'Logo-Datei nicht gefunden' }
  $endung = [IO.Path]::GetExtension($Logo).ToLower()
  if ($endung -notin @('.webp', '.png')) { throw 'Logo nur als .webp oder .png' }
  $basis = "$Arbeit\logo\zoe-$($Sprache.ToLower())"
  $zwischen = "$Arbeit\logo\_neu$endung"
  Copy-Item -LiteralPath $Logo -Destination $zwischen -Force
  Remove-Item -LiteralPath "$basis.webp", "$basis.png" -ErrorAction SilentlyContinue
  Move-Item -LiteralPath $zwischen -Destination "$basis$endung" -Force
  Remove-Item -LiteralPath "$Arbeit\zwischen\logo_$Sprache.mp4" -ErrorAction SilentlyContinue
  $fertig = @(Get-ChildItem -LiteralPath "$Arbeit\out" -Filter "ZOE_VorDemErstenTon_*_$Sprache.mp4" -ErrorAction SilentlyContinue)
  if ($fertig.Count) {
    $alt = "$Arbeit\out\alt_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
    New-Item -ItemType Directory -Path $alt -Force | Out-Null
    $fertig | Move-Item -Destination $alt
  }
}
$versionen = if ($Modus -eq 'Final') { @('A', 'B') } else { @('A') }
$schritte = @(
  @{ name = 'text'; exe = $venvFilm; args = @('film_text.py', $Arbeit, $Event); gpu = $true; max = 300 },
  @{ name = 'clips'; exe = $venvFilm; args = @('film_clips.py', $Arbeit, ($versionen -join '')); gpu = $true; max = 4200 },
  @{ name = 'stimme'; exe = 'C:\ZOE_RENDER\venv_voxcpm\Scripts\python.exe'; args = @('film_stimme.py', $Arbeit); gpu = $true; max = 600 },
  @{ name = 'musik'; exe = 'C:\ZOE_RENDER\venv_acestep\Scripts\python.exe'; args = @('film_musik.py', $Arbeit); gpu = $true; max = 900 }
)
foreach ($v in $versionen) { $schritte += @{ name = "schnitt_$v"; exe = $venvFilm; args = @('film_schnitt.py', $Arbeit, $v, $Sprache); gpu = $false; max = 900 } }
function Status($name, $zustand, $info = '') { $s = @{}; if (Test-Path "$Arbeit\status.json") { (Get-Content "$Arbeit\status.json" -Raw | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $s[$_.Name] = $_.Value } }; $s[$name] = @{ zustand = $zustand; zeit = (Get-Date).ToString('HH:mm:ss'); info = $info }; $s | ConvertTo-Json -Depth 4 | Set-Content "$Arbeit\status.json" -Encoding UTF8; Write-Host "$name : $zustand $info" }
foreach ($s in $schritte) {
  if (Test-Path "$Arbeit\STOP.txt") { Status $s.name 'abgebrochen' 'STOP.txt'; break }
  Status $s.name 'laeuft'
  $Job = [pscustomobject]@{ name = $s.name; exe = $s.exe; args = $s.args; cwd = $ordner; max_s = $s.max; gpu = $s.gpu }
  if ($Trocken) { $ergebnis = [pscustomobject]@{ abbruch = $null; exitcode = 0; dauer_s = 0; fehler_ende = @() } }   # Probelauf: nichts wird gestartet
  else { $ergebnis = . "$ordner\film_job.ps1" | ConvertFrom-Json }   # ueberwachter Lauf, liefert eine JSON-Zeile
  if ($ergebnis.abbruch -or $ergebnis.exitcode -ne 0) {
    Status $s.name 'fehler' "$($ergebnis.abbruch) exit=$($ergebnis.exitcode)"
    "$($s.name): abbruch=$($ergebnis.abbruch) exit=$($ergebnis.exitcode) $($ergebnis.fehler_ende -join ' | ')" | Add-Content "$Arbeit\fehler.txt"
    break
  }
  Status $s.name 'fertig' "$($ergebnis.dauer_s) s"
}
