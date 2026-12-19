# ZOE 1.5 · Logo-Motive ohne schwarzen Außenrahmen (Nesip 20.12.2026, Design 20).
# Aufruf: python -I motiv.py <projektordner> <schwelle>
#
# Verfahren (Motiv bleibt pixelgleich):
#   1. Außenbereich = alle dunklen Pixel (hellster Kanal < Schwelle), die zusammenhängend
#      mit dem Bildrand verbunden sind. Das ist der schwarze Außenrahmen.
#   2. Nur dort wird Schwarz zu Transparenz (alpha = hellster Kanal, Farbe = Kanal / alpha),
#      damit weiche Glanzausläufer ohne harte Kante enden.
#   3. Alles andere (Ring, Z, Stern, Schrift, auch das Schwarz INNERHALB des Rings) bleibt
#      unverändert und deckend. Kein Beschnitt, keine Umfärbung.
# Die Originale public/brand/zoe-de.webp und zoe-fr.webp bleiben bytegleich liegen.
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

root = Path(sys.argv[1]) / "public" / "brand"
t = int(sys.argv[2]) if len(sys.argv) > 2 else 40
for m in ("de", "fr"):
    src = np.asarray(Image.open(root / f"zoe-{m}.webp").convert("RGB")).astype(np.float64)
    mx = src.max(axis=2)
    # Kern des Motivs: helle Pixel, Lücken (Ring, Schrift) per Schließen überbrückt, Löcher gefüllt.
    # So bleibt das Schwarz INNERHALB des Rings und zwischen den Buchstaben erhalten.
    core = mx >= t
    disk = np.hypot(*np.mgrid[-12:13, -12:13]) <= 12
    core = ndimage.binary_closing(core, structure=disk, iterations=2)
    core = ndimage.binary_fill_holes(core)
    # nur die größte zusammenhängende Fläche plus alles Helle bleibt Kern (einzelne Funken nicht)
    lab, n = ndimage.label(core)
    if n > 1:
        sizes = ndimage.sum(core, lab, range(1, n + 1))
        core = lab == (1 + int(np.argmax(sizes)))
    # Rand glätten (Funken-Zacken weg) und weich ausblenden.
    # Über Schwarz bleibt jedes Pixel exakt wie im Original: vormultiplizierte Farbe = Original,
    # nur die Deckkraft wird außerhalb des Kerns bis auf den hellsten Kanal abgesenkt.
    core = ndimage.binary_opening(core, structure=disk, iterations=1)
    w = ndimage.gaussian_filter(core.astype(np.float64), sigma=8)
    w = np.clip((w - 0.5) * 2 + 0.5, 0, 1)  # innen voll deckend, Übergang ca. 10 px
    a = np.maximum(w * 255.0, mx)
    a[(w < 0.01) & (mx < 6)] = 0
    outside = w < 0.99
    safe = np.where(a > 0, a, 1)
    rgb = np.clip(src * 255.0 / safe[..., None], 0, 255)
    out = np.dstack([rgb, a]).round().astype(np.uint8)
    img = Image.fromarray(out, "RGBA").resize((512, 512), Image.LANCZOS)
    dst = root / f"zoe-{m}-motiv.webp"
    img.save(dst, quality=95, alpha_quality=100, method=6)
    print(m, "Außenanteil", round(float(outside.mean()) * 100, 1), "%", "Datei", dst.stat().st_size // 1024, "KB")
