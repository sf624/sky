# genD.py OUT SITE VARIANTS: step D stills. Per view and variant: c0 m10, c0.9 m10, c0.9 m0 (shown; eval exposure).
# VARIANTS: name=extra query, comma-separated (e.g. main=,p1=&ptop=1).
import json, sys, os
out, site = os.path.abspath(sys.argv[1]), sys.argv[2]
var = dict(v.split('=', 1) for v in sys.argv[3].split(','))
suns = {'n': ('12', 180), 's30': ('16.586', 279)}
views = [('400', '89.5'), ('100', '60'), ('11', '89.5'), ('11', '30'), ('3', '8')]
os.makedirs(out, exist_ok=True); S = []
for vn, ex in var.items():
  for a, p in views:
    for sk, (t, yaw) in suns.items():
      for c, m in (('0', 10), ('0.9', 10), ('0.9', 0)):
        q = f'speed=0&cirrus=0&mid=0&date=172&lat=35&time={t}&alt={a}&pitch=-{p}&yaw={yaw}&cloud={c}' + (f'&probe={m}' if m else '') + ex
        name = f'{vn}-{a}-{p}-{sk}-c{c}-m{m}'
        S.append({'name': name, 'page': site, 'w': 1280, 'h': 720, 'hide': True, 'q': q,
                  'steps': [['step', 60, 50], ['eval', 'JSON.stringify({e: window.__exposure})'], ['shot', f'{out}/{name}.png']]})
json.dump(S, open(f'{out}/drive.json', 'w'), indent=0); print(len(S))
