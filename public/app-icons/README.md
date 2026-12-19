# ZOE Star App-Icons

Dieser Ordner enthaelt die Icons fuer den PWA-Homescreen-Install
(iPhone "Zum Home-Bildschirm" + Android "Installieren").

## Erwartete Dateien

| Datei | Format | Groesse | Verwendung |
|---|---|---|---|
| `icon-192.png` | PNG | 192x192 | Android Homescreen (Standard) |
| `icon-512.png` | PNG | 512x512 | Android Splash + Hi-Res |
| `maskable-icon-192.png` | PNG | 192x192 | Android adaptive Icon (Safe Zone 80%) |
| `maskable-icon-512.png` | PNG | 512x512 | Android adaptive Icon Hi-Res |
| `apple-touch-icon.png` | PNG | 180x180 (oder 512) | iOS Homescreen |

## Maskable-Icons (Safe Zone)

Maskable Icons werden von Android in unterschiedlichen Formen
(Kreis / Squircle / Rechteck) zugeschnitten. Wichtige Bildbereiche
muessen innerhalb der inneren 80% (Safe Zone) liegen, sonst werden
sie beschnitten. Hintergrund sollte den ganzen Frame fuellen
(z.B. Ink #0A0A0A) und das Logo zentral, mit Padding.

Tool zum Testen: https://maskable.app

## Aktueller Stand (ZOE 1.4, 20.12.2026)

Alle Icons und `public/favicon.ico` sind aus dem Original `public/brand/zoe-de.webp`
(Update 1.1, bytegleich) nur verkleinert (Lanczos), ohne Umfaerbung, Filter oder Beschnitt.
Maskable-Icons: Original unveraendert auf 80 % (Safe Zone), Rand in der Eckfarbe des
Originals (#000000). Erzeugt mit `_zoe_dash14/icons.py` (nicht im Repo). Die alten Icons
(kursives Z mit Ring) liegen in der Git-Historie.

## Plattformgrenzen (dokumentiert, nicht loesbar ueber die Web-App)

- **Ein Icon fuer beide Maerkte.** Ein installiertes App-Icon (Homescreen) und das Manifest
  sind pro Domain fest. Der Landwechsel DE/FR in der App aendert das installierte Icon nicht.
  Installiert wird immer das DE-Original. Ein FR-Icon braeuchte eine eigene Domain oder ein
  eigenes Manifest mit eigener start_url und eigener id.
- **iOS** rundet `apple-touch-icon.png` selbst ab und ignoriert das Manifest-Icon. Die
  Ecken des Originals werden dabei abgeschnitten (Systemverhalten, kein Beschnitt durch uns).
- **Android** schneidet Maskable-Icons je nach Launcher (Kreis, Squircle). Deshalb liegt das
  Original dort mit 10 % Rand je Seite.
- **Cache:** Browser und Homescreen halten alte Icons oft Tage. Nach der Veroeffentlichung
  zeigt ein bereits installiertes Icon erst nach Neuinstallation das neue Bild.
- **Favicon im Tab** ist 16-32 px gross. Das detailreiche Original ist dort nur grob
  erkennbar. Eine vereinfachte Fassung waere eine neue Grafik und ist nach Update 1.1 nicht erlaubt.
