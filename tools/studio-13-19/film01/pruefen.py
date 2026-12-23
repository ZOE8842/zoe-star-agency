"""Offline diagnostic only. Python 3.9+, ffmpeg and ffprobe."""
import argparse,hashlib,json,re,subprocess,sys,time
from pathlib import Path
from fractions import Fraction
def run(args,timeout=100):
    p=subprocess.run([str(x) for x in args],capture_output=True,timeout=timeout,encoding='utf8',errors='replace')
    if p.returncode:raise RuntimeError(p.stderr[-600:])
    return p.stdout,p.stderr
def check(file,ff,probe,seconds):
    data=json.loads(run([probe,'-v','error','-count_frames','-show_streams','-of','json',file])[0])
    def first(t):
        return next((x for x in data['streams'] if x['codec_type']==t),{})
    v,a=first('video'),first('audio')
    flags=[]
    def expect(ok,key):
        if not ok:flags.append(key)
    expect(v.get('codec_name')=='h264','H264')
    expect([v.get('width'),v.get('height')]==[1080,1920],'1080x1920')
    expect(v.get('pix_fmt')=='yuv420p','YUV420P')
    expect(v.get('avg_frame_rate') not in [None,'0/0'] and Fraction(v['avg_frame_rate'])==30,'30fps')
    expect(v.get('nb_read_frames')==str(round(seconds*30)),'frame_count')
    expect(a.get('codec_name')=='aac' and a.get('sample_rate')=='48000' and a.get('channels')==2,'AAC_stereo_48k')
    def length(x):
        try:return float(x['duration'])
        except (KeyError,ValueError):return -1
    expect(abs(length(v)-seconds)<0.08 and abs(length(a)-seconds)<0.08 and abs(length(v)-length(a))<.08,'duration')
    if v and a:
        _,log=run([ff,'-nostdin','-hide_banner','-xerror','-i',file,'-vf','blackdetect=d=1:pix_th=0.07,freezedetect=n=-55dB:d=1.5','-af','silencedetect=n=-52dB:d=1,volumedetect','-f','null','-'])
        for key in ['black_start:','freeze_start:','silence_start:']:
            expect(key not in log,key[:-1])
        peaks=re.findall(r'max_volume: ([-.0-9]+) dB',log)
        expect(peaks and -48<float(peaks[-1])<0,'peak')
    return {'file':file.name,'seconds':length(v),'frames':v.get('nb_read_frames'),'audio_seconds':length(a),'review':flags,'ok':not flags}
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--ffmpeg',default='ffmpeg');p.add_argument('--ffprobe',default='ffprobe')
    p.add_argument('--file',type=Path);p.add_argument('--seconds',type=float,default=10)
    p.add_argument('--cpu-reference',action='store_true')
    a=p.parse_args()
    file=a.file
    if not file:
        src=Path(__file__).resolve().with_name('Messclip.mp4')
        if hashlib.sha256(src.read_bytes()).hexdigest()!='93d0eddf8e11177f45187be3399d096b48b143158dd71f92b4b41fbde1f5a922':raise ValueError('Messclip checksum')
        file=Path('CPU-Referenz.mp4' if a.cpu_reference else 'NVENC-Probe.mp4')
        enc=['libx264','-preset','veryfast','-crf','18'] if a.cpu_reference else ['h264_nvenc','-preset','p5','-rc','vbr','-cq','18','-b:v','0']
        start=time.monotonic()
        run([a.ffmpeg,'-nostdin','-v','error','-n','-i',src,'-map','0:v:0','-map','0:a:0','-c:v',*enc,'-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',file],60)
        print(enc[0],round(time.monotonic()-start,3),'s')
    report=check(file.resolve(),a.ffmpeg,a.ffprobe,a.seconds)
    print(json.dumps(report,ensure_ascii=True))
    sys.exit(0 if report['ok'] else 2)
