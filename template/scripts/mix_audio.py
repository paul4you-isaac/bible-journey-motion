# usage: python3 scripts/mix_audio.py
# Without audio/music/music.mp3 the mix is the narration alone.
# Mixes audio/music/music.mp3 and the narration lines (audio/narration/lines.json + nNN.mp3) into audio/mix.m4a (180 s, -15 LUFS).
# Music ducks under the voice. If data/timeline.json has night blocks (journey.js nights), the music dips 7 dB at night,
# and audio/sfx/night.mp3 (crickets, wind; optional) fades in.
import json, os, subprocess, sys
TL = json.load(open('data/timeline.json')); LINES = json.load(open('audio/narration/lines.json'))
DUR = round(TL[-1]['t1'])
walks = [x for x in TL if x['kind'] == 'walk']
has_night = any(x['kind'] == 'night' for x in TL)
nights = ([(w['t1'], walks[i + 1]['t0']) for i, w in enumerate(walks[:-1])] + [(walks[-1]['t1'], DUR + 1.0)]) if has_night else []
if not os.path.exists('audio/music/music.mp3'):      # narration only
    ins = sum([['-i', f'audio/narration/n{i:02d}.mp3'] for i in range(len(LINES))], [])
    fc = (''.join(f"[{i}:a]adelay={int(t * 1000)}:all=1,aformat=sample_rates=48000:channel_layouts=stereo[n{i}];" for i, (t, _) in enumerate(LINES))
          + ''.join(f"[n{i}]" for i in range(len(LINES)))
          + f"amix=inputs={len(LINES)}:normalize=0,apad=whole_dur={DUR},atrim=0:{DUR},loudnorm=I=-15:TP=-1.5:LRA=11[out]")
    subprocess.run(['ffmpeg', '-y', '-v', 'error'] + ins + ['-filter_complex', fc, '-map', '[out]', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'audio/mix.m4a'], check=True)
    print('mixed', len(LINES), 'lines,', DUR, 's, 음악 없음 (audio/music/music.mp3 not found: narration only)')
    sys.exit(0)
r = 0.9
# a reading scene after the opening is voice only: the music comes in as it ends, so a 180 s track still closes with the journey
rd = [x for x in TL if x['kind'] == 'reading']
m0 = max(0.0, rd[0]['t1'] - 3.0) if rd else 0.0
cl = [x for x in TL if x['kind'] == 'closing']        # an end reading is voice only too: the music is gone as it starts
mend = cl[0]['t0'] if cl else DUR
mdelay = f"adelay={int(m0 * 1000)}:all=1,afade=t=in:st={m0}:d=3," if rd else ''
# a reading later on (at a stop) is voice only as well: the music steps out for it and comes back as it ends
q = '+'.join(f"clip((t-{x['t0'] - 1.5:.2f})/1.5,0,1)*clip(({x['t1']:.2f}-t)/2.5,0,1)" for x in rd[1:]) or '0'   # 0 music .. 1 silent
d = '+'.join(f"clip((t-{a:.2f})/{r},0,1)*clip(({b:.2f}-t)/{r},0,1)" for a, b in nights) or '0'   # 0 day .. 1 night
amb = has_night and os.path.exists('audio/sfx/night.mp3')
ins = ['-i', 'audio/music/music.mp3'] + (['-i', 'audio/sfx/night.mp3'] if amb else [])
off = len(ins) // 2
ins += sum([['-i', f'audio/narration/n{i:02d}.mp3'] for i in range(len(LINES))], [])
narr = ''.join(f"[{i + off}:a]adelay={int(t * 1000)}:all=1,aformat=sample_rates=48000:channel_layouts=stereo[n{i}];" for i, (t, _) in enumerate(LINES))
fc = (narr + ''.join(f"[n{i}]" for i in range(len(LINES))) + f"amix=inputs={len(LINES)}:normalize=0,apad=whole_dur={DUR},loudnorm=I=-16:TP=-2[nar];"
  "[nar]asplit[nar1][key];"
  f"[0:a]aformat=sample_rates=48000:channel_layouts=stereo,{mdelay}volume=0.42,volume='pow(10,(-7*({d}))/20)':eval=frame,volume='1-min(1,{q})':eval=frame,afade=t=out:st={mend - 5}:d=5[mus];"
  "[mus][key]sidechaincompress=threshold=0.03:ratio=5:attack=30:release=500[duck];")
if amb:
    fc += (f"[1:a]aformat=sample_rates=48000:channel_layouts=stereo,aloop=loop=-1:size=2147483647,atrim=0:{DUR},volume=3.2,volume='{d}':eval=frame[amb];"
           f"[nar1][duck][amb]amix=inputs=3:normalize=0,atrim=0:{DUR},loudnorm=I=-15:TP=-1.5:LRA=11[out]")
else:
    fc += f"[nar1][duck]amix=inputs=2:normalize=0,atrim=0:{DUR},loudnorm=I=-15:TP=-1.5:LRA=11[out]"
cmd = ['ffmpeg', '-y', '-v', 'error'] + ins + ['-filter_complex', fc, '-map', '[out]', '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'audio/mix.m4a']
subprocess.run(cmd, check=True)
print('mixed', len(LINES), 'lines,', DUR, 's, nights', [(round(a, 1), round(b, 1)) for a, b in nights], ', ambience', amb)
