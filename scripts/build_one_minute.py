#!/usr/bin/env python3
"""One-minute editorial cut from the project's 2.5D moving plates, not T2V.
Run build_cinematic_film.py first to create the shot cache and score.
"""
import subprocess
from pathlib import Path
from build_cinematic_film import FFMPEG, fa, ts_ass, ts_srt

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'output'
TMP = OUT / 'tmp' / 'one_minute'
TMP.mkdir(parents=True, exist_ok=True)

def run(args):
    subprocess.run([FFMPEG, '-y', '-hide_banner', '-loglevel', 'error', *map(str, args)], check=True)

# 22 quick editorial cuts, including revisits to the existing plates.
shots = ['S06_01','S06_02','S07_01','S01_01','S02_01','S02_02',
         'S03_01','S03_02','S04_01','S04_02','S04_01','S05_01',
         'S06_01','S06_02','S06_03','S06_01','S07_01','S07_02',
         'S07_01','S08_01','S08_02','S08_02']
subs = [
 (0.36,2.17,'پسرِ نخستین شاه،'), (2.54,4.30,'به جنگ تاریکی رفت...'),
 (4.83,6.84,'اما دیگر بازنگشت.'), (7.50,11.78,'در آغاز جهان، کیومرث بر کوه‌ها فرمان می‌راند'),
 (12.16,16.90,'و سیامک، فرزند دلیرش، نگهبان مردمان بود.'),
 (17.44,21.30,'تا آنکه دیو سیاه از دل تاریکی برخاست'), (21.30,24.25,'و آرامش جهان را تهدید کرد.'),
 (24.83,28.00,'سیامک به نبرد رفت؛ شمشیرها در غبار درخشیدند،'),
 (28.00,32.28,'اما پهلوان به خاک افتاد.'), (32.96,35.76,'کیومرث در سوگ پسر شکست...'),
 (36.17,38.96,'ولی این پایان داستان نبود.'), (39.40,45.32,'هوشنگ، نوهٔ شاه، شمشیر پدر را برداشت'),
 (45.70,47.00,'و سوگند خورد:'), (47.33,49.18,'خون سیامک بی‌پاسخ نمی‌ماند.'),
 (49.95,51.00,'ادامه دارد.')]

header = '''[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
WrapStyle: 2
YCbCr Matrix: TV.709
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Vazirmatn Medium,32,&H00F5F5F5,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,0.4,0,1,2,1,2,80,80,25,1
Style: End,Vazirmatn SemiBold,30,&H00D6EDF7,&H000000FF,&H00101010,&H96000000,0,0,0,0,100,100,0.4,0,1,2,1,2,80,80,60,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''
ass = OUT/'VANGAR_E01_60s.ass'; srt = OUT/'VANGAR_E01_60s.srt'
events = [f'Dialogue: 0,{ts_ass(a)},{ts_ass(b)},Sub,,0,0,0,,{fa(t)}' for a,b,t in subs]
events.append(f'Dialogue: 0,{ts_ass(55.4)},{ts_ass(59.7)},End,,0,0,0,,{{\\fad(600,500)}}{fa("شاهنامه | ادامه دارد")}' )
ass.write_text(header+'\n'.join(events)+'\n', encoding='utf-8')
srt.write_text('\n'.join(f'{i}\n{ts_srt(a)} --> {ts_srt(b)}\n\u202b{t}\u202c\n' for i,(a,b,t) in enumerate(subs,1)), encoding='utf-8')
for i, shot in enumerate(shots):
    src = OUT/'tmp'/'shots'/f'{shot}.mp4'
    if not src.exists():
        raise SystemExit(f'Missing {src}; run scripts/build_cinematic_film.py first')
    clip = TMP/f'{i:02}.mp4'
    # All segments are exactly 60 frames. Offset and crop add shot variation.
    seek = 0.6 if i % 2 else 2.0
    run(['-ss',seek,'-i',src,'-frames:v',60,'-vf','scale=1280:544:flags=lanczos,setsar=1',
         '-an','-r',24,'-c:v','libx264','-preset','veryfast','-crf',20,'-pix_fmt','yuv420p',clip])
    print(f'cut {i+1}/22',flush=True)
# Logo plate is the exact supplied image, without inventing a brand mark.
logo=ROOT/'assets'/'vangar_profile_logo.png'
run(['-loop',1,'-framerate',24,'-i',logo,'-frames:v',120,'-vf',
     'scale=544:544:flags=lanczos,pad=1280:544:(ow-iw)/2:0:0x0b0c16,setsar=1',
     '-an','-c:v','libx264','-preset','veryfast','-crf',20,'-pix_fmt','yuv420p',TMP/'22.mp4'])
concat=TMP/'concat.txt'
concat.write_text(''.join(f"file '{(TMP / (str(i).zfill(2)+'.mp4')).as_posix()}'\n" for i in range(23)))
run(['-f','concat','-safe','0','-i',concat,'-c','copy',TMP/'master.mp4'])
score=OUT/'audio'/'cinematic_score.wav'
if not score.exists():
    subprocess.run(['python',str(ROOT/'scripts'/'build_cinematic_score.py'),'--plan',str(ROOT/'state'/'cinematic_render_plan.json'),'--out',str(score)],check=True)
voice=OUT/'audio'/'voice'/'short_60s.mp3'
final=OUT/'VANGAR_Shahnameh_E01_60s_720p.mp4'
graph = ('[1:a]aresample=48000,volume=0.23,atrim=0:60,afade=t=out:st=56:d=4[m];'
         '[2:a]aresample=48000,highpass=f=88,acompressor=threshold=-19dB:ratio=3:attack=6:release=200,volume=1.3,apad[v];'
         '[m][v]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000[a]')
vf=f"pad=1280:720:0:88:black,subtitles={ass.as_posix()}:fontsdir={(ROOT/'assets/fonts').as_posix()},fade=t=out:st=59.3:d=0.7"
run(['-i',TMP/'master.mp4','-i',score,'-i',voice,'-filter_complex',graph,'-map','0:v','-map','[a]',
     '-vf',vf,'-c:v','libx264','-preset','veryfast','-crf',20,'-pix_fmt','yuv420p','-c:a','aac','-b:a','192k',
     '-ar',48000,'-t',60,'-movflags','+faststart',final])
print(f'Complete: {final}')
