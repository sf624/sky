# genA.py OUT SITE MODES [ALTS] [EXTRA] [PITCHES] [CLOUDS] [append]: part A stills. views: alt x pitch(89.5,45) x sun(noon,30) x cloud(0.9,0).
# yaw = away from the sun (noon: 180, sun 30: 279). mode 0 = shown; mode N = ?probe=N (10: linear before exposure).
import json, sys, os
out, site, modes = os.path.abspath(sys.argv[1]), sys.argv[2], [int(m) for m in sys.argv[3].split(',')]
alts = sys.argv[4].split(',') if len(sys.argv) > 4 and sys.argv[4] else ['11','20','40','70','100','200','400']
extra = sys.argv[5] if len(sys.argv) > 5 else ''
pitches = sys.argv[6].split(',') if len(sys.argv) > 6 and sys.argv[6] else ['89.5','45']
clouds = sys.argv[7].split(',') if len(sys.argv) > 7 and sys.argv[7] else ['0.9', '0']
append = len(sys.argv) > 8
suns = {'n': ('12', 180), 's30': ('16.586', 279)}
os.makedirs(out, exist_ok=True)
S = []
for a in alts:
  for p in pitches:
    for sk, (t, yaw) in suns.items():
      for c in clouds:
        for m in modes:
          q = f'speed=0&cirrus=0&mid=0&date=172&lat=35&time={t}&alt={a}&pitch=-{p}&yaw={yaw}&cloud={c}'
          if m: q += f'&probe={m}'
          q += extra
          name = f'{a}-{p}-{sk}-c{c}-m{m}'
          S.append({'name': name, 'page': site, 'w': 1280, 'h': 720, 'hide': True, 'q': q,
                    'steps': [['step', 60, 50], ['eval', 'JSON.stringify({e: window.__exposure, t: window.__expT})'],
                              ['shot', f'{out}/{name}.png']]})
if append and os.path.exists(f'{out}/drive.json'): S = json.load(open(f'{out}/drive.json')) + S
json.dump(S, open(f'{out}/drive.json', 'w'), indent=0)
print(len(S))
