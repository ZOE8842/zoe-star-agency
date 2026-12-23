"""FILM-01 Schritt Schnitt: Szenen zu 1080x1920, 30 fps zusammensetzen, Logo-Abspann, Erzaehler + Musik (automatische Absenkung unter Sprache)
+ selbst erzeugte Geraeusche, SRT. Nur lokal, nur FFmpeg (C:\\ZOE_RENDER\\tools). Originale (Rohbilder, Audio) bleiben unveraendert.
Aufruf: python film_schnitt.py <arbeitsordner> <A|B> <DE|FR>
Ergebnis: <arbeit>/out/ZOE_VorDemErstenTon_<version>_<sprache>.mp4 und .srt"""
import json
import re
import subprocess
import sys
from pathlib import Path

FF = r'C:\ZOE_RENDER\tools\ffmpeg.exe'
FP = r'C:\ZOE_RENDER\tools\ffprobe.exe'
DAUER = [4.0, 5.0, 4.0]  # Szene 1 bis 3; danach 2 s Logo = 15 s
SPRECHER_START = 1.0
SPRECHER_ENDE_MAX = 13.4


def run(cmd, timeout=900):
    p = subprocess.run([str(c) for c in cmd], capture_output=True, encoding='utf8', errors='replace', timeout=timeout)
    if p.returncode:
        raise RuntimeError(p.stderr[-700:])
    return p.stdout, p.stderr


def laenge(datei):
    return float(run([FP, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', datei])[0].strip())


def atomar(ziel, bauen):
    '''Erst in eine .tmp-Datei schreiben, nach Erfolg umbenennen: eine unterbrochene Datei gilt nie als fertig.'''
    tmp = ziel.with_name(ziel.stem + '.tmp' + ziel.suffix)
    if tmp.exists():
        tmp.unlink()
    bauen(tmp)
    tmp.replace(ziel)


def szenen_clip(arbeit, v, nr, dauer):
    ziel = arbeit / 'zwischen' / f'{v}_szene{nr}.mp4'
    if not ziel.exists():
        atomar(ziel, lambda t: run([FF, '-nostdin', '-v', 'error', '-y', '-framerate', 16, '-i', arbeit / 'roh' / f'{v}_szene{nr}' / '%03d.png',
             '-vf', 'scale=1080:1920:flags=lanczos,setsar=1,framerate=fps=30,format=yuv420p', '-t', dauer, '-r', 30,
             '-c:v', 'libx264', '-crf', 12, '-preset', 'medium', '-an', t]))
    return ziel


def logo_clip(arbeit, sprache):
    # Update 7.2 (Codex-P2): Start-Skript erlaubt .webp und .png; bei beiden gilt die neueste Datei
    kandidaten = [p for p in (arbeit / 'logo' / f'zoe-{sprache.lower()}.webp', arbeit / 'logo' / f'zoe-{sprache.lower()}.png') if p.exists()]
    if not kandidaten:
        raise FileNotFoundError('Originallogo fehlt: zoe-' + sprache.lower() + '.webp/.png')
    logo = max(kandidaten, key=lambda p: p.stat().st_mtime)
    ziel = arbeit / 'zwischen' / f'logo_{sprache}.mp4'
    if not ziel.exists():
        # Logo unveraendert (nur skaliert), leichte Zoomfahrt, damit das Bild nicht als eingefroren gilt
        atomar(ziel, lambda t: run([FF, '-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x000000:s=1080x1920:r=30:d=2', '-loop', 1, '-framerate', 30, '-t', 2, '-i', logo,
             '-filter_complex', "[1:v]format=rgba,scale=w='trunc(860*(1+0.012*t)/2)*2':h=-2:eval=frame:flags=lanczos,fade=t=in:st=0.1:d=0.7:alpha=1[l];"
                                "[0:v][l]overlay=x=(W-w)/2:y=(H-h)/2:eval=frame:format=auto,format=yuv420p,setsar=1[v]",
             '-map', '[v]', '-t', 2, '-r', 30, '-c:v', 'libx264', '-crf', 12, '-an', t]))
    return ziel


def srt(text, start, ende, ziel):
    saetze = [s.strip() for s in re.split(r'(?<=[.!?])\s+', text.strip()) if s.strip()]
    teile = []
    for s in saetze:  # lange Saetze an Kommas teilen, Zeilen kurz halten
        teile += [t.strip() for t in re.split(r'(?<=,)\s+', s) if t.strip()] if len(s) > 52 else [s]
    gesamt = sum(len(t) for t in teile)
    zeit, zeilen = start, []

    def f(t):
        h, rest = divmod(t, 3600)
        m, s = divmod(rest, 60)
        return f'{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}'
    for i, t in enumerate(teile, 1):
        d = (ende - start) * len(t) / gesamt
        zeilen.append(f'{i}\n{f(zeit)} --> {f(zeit + d)}\n{t}\n')
        zeit += d
    ziel.write_text('\n'.join(zeilen), encoding='utf-8')


def main(arbeit, v, sprache):
    arbeit = Path(arbeit).resolve()
    sprache = sprache.upper()
    (arbeit / 'zwischen').mkdir(exist_ok=True)
    (arbeit / 'out').mkdir(exist_ok=True)
    daten = json.loads((arbeit / 'skript.json').read_text(encoding='utf-8'))
    stimme = arbeit / 'audio' / f'sprecher_{sprache.lower()}.wav'
    musik = next((arbeit / 'audio').glob('musik.*'))
    sdauer = laenge(stimme)
    tempo = 1.0
    if SPRECHER_START + sdauer > SPRECHER_ENDE_MAX:
        tempo = round(sdauer / (SPRECHER_ENDE_MAX - SPRECHER_START), 3)
        if tempo > 1.2:
            print(json.dumps(dict(schritt='schnitt', status='fehler', grund=f'Sprecher zu lang ({sdauer:.1f} s), Tempo {tempo} ueber 1,2')))
            return 2
    sende = SPRECHER_START + sdauer / tempo
    name = f'ZOE_VorDemErstenTon_{v}_{sprache}'
    ziel = arbeit / 'out' / f'{name}.mp4'
    if ziel.exists():
        print(json.dumps(dict(schritt='schnitt', status='schon vorhanden', datei=ziel.name)))
        return 0
    clips = [szenen_clip(arbeit, v, i + 1, d) for i, d in enumerate(DAUER)] + [logo_clip(arbeit, sprache)]
    # Videospur: vier Teile zusammen, kurzer Einblendanfang aus Schwarz (0,4 s)
    video = arbeit / 'zwischen' / f'{name}_video.mp4'
    atomar(video, lambda t: run([FF, '-nostdin', '-v', 'error', '-y', *sum([['-i', c] for c in clips], []),
         '-filter_complex', '[0:v][1:v][2:v][3:v]concat=n=4:v=1:a=0,fade=t=in:st=0:d=0.4,format=yuv420p,setsar=1[v]', '-map', '[v]',
         '-r', 30, '-c:v', 'libx264', '-crf', 15, '-preset', 'medium', '-an', t]))
    # Ton: Sprecher, Musik mit Absenkung unter Sprache, Geraeusche (selbst erzeugt)
    stereo = 'aformat=sample_fmts=fltp:channel_layouts=stereo'
    sfx = [
        ("anoisesrc=d=15:c=pink:a=0.30:r=48000,highpass=f=450,lowpass=f=9000,afade=t=in:d=1.0,afade=t=out:st=7.5:d=3,pan=stereo|c0=c0|c1=c0", 0.0, 0.55),   # Regen
        ("aevalsrc='0.55*sin(2*PI*140*t)*exp(-24*mod(t,0.62))+0.25*sin(2*PI*85*t)*exp(-16*mod(t,0.62))':d=3.4:s=48000,lowpass=f=520,pan=stereo|c0=c0|c1=c0", 0.4, 0.55),  # Schritte
        ("aevalsrc='0.6*sin(2*PI*2100*t)*exp(-55*t)+0.35*sin(2*PI*880*t)*exp(-28*t)':d=0.5:s=48000,pan=stereo|c0=c0|c1=c0", 5.3, 0.45),  # Metallklick Mikrofon
        ("anoisesrc=d=6:c=brown:a=0.25:r=48000,lowpass=f=420,afade=t=in:d=1.5,afade=t=out:st=4:d=2,pan=stereo|c0=c0|c1=c0", 9.0, 0.35),  # Raum
        ("anoisesrc=d=4.2:c=white:a=0.5:r=48000,highpass=f=1300,lowpass=f=7500,tremolo=f=13:d=0.85,afade=t=in:d=0.9,afade=t=out:st=2.4:d=1.8,pan=stereo|c0=c0|c1=c0", 10.4, 0.28),  # Applaus
    ]
    eingaenge = ['-i', stimme, '-i', musik]
    for quelle, _, _ in sfx:
        eingaenge += ['-f', 'lavfi', '-t', 15, '-i', quelle]
    teile = [f'[0:a]aresample=48000,{stereo},atempo={tempo},adelay={int(SPRECHER_START * 1000)}|{int(SPRECHER_START * 1000)},volume=1.0,asplit=2[v1][v2]',
             f'[1:a]aresample=48000,{stereo},atrim=0:15,asetpts=PTS-STARTPTS,volume=0.6[m]',
             '[m][v2]sidechaincompress=threshold=0.03:ratio=9:attack=20:release=600:makeup=1[md]']
    marken = ['[v1]', '[md]']
    for i, (_, start, pegel) in enumerate(sfx):
        teile.append(f'[{i + 2}:a]{stereo},adelay={int(start * 1000)}|{int(start * 1000)},volume={pegel}[s{i}]')
        marken.append(f'[s{i}]')
    teile.append(''.join(marken) + f'amix=inputs={len(marken)}:normalize=0:duration=longest,loudnorm=I=-17:TP=-2:LRA=7,aresample=48000,apad=whole_len=720000,atrim=end_sample=720000[a]')
    ton = arbeit / 'zwischen' / f'{name}_ton.wav'
    atomar(ton, lambda t: run([FF, '-nostdin', '-v', 'error', '-y', *eingaenge, '-filter_complex', ';'.join(teile), '-map', '[a]', '-ar', 48000, '-ac', 2, '-c:a', 'pcm_s16le', t]))
    atomar(ziel, lambda t: run([FF, '-nostdin', '-v', 'error', '-y', '-i', video, '-i', ton, '-map', '0:v:0', '-map', '1:a:0',
         '-c:v', 'copy', '-c:a', 'aac', '-b:a', 192000, '-ar', 48000, '-ac', 2, '-t', 15, '-movflags', '+faststart', t]))
    srt(daten['sprechertext_' + sprache.lower()], SPRECHER_START, sende, arbeit / 'out' / f'{name}.srt')
    print(json.dumps(dict(schritt='schnitt', status='ok', datei=ziel.name, sprecher_s=round(sdauer, 2), tempo=tempo, sprecher_ende_s=round(sende, 2), laenge_s=round(laenge(ziel), 3))))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], sys.argv[2], sys.argv[3]))
