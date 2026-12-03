# measB.py DIR: the budget by term (runs/B). Masks from mode 10: sea = c0 Y p5-85 (and p5-40); deck = c0.9 tops p90-99.5, p40-60.
import json, sys, os, numpy as np
from PIL import Image
d = sys.argv[1]; WY = np.array([0.2126, 0.7152, 0.0722]); PI = np.pi
def lin(f):
    a = np.asarray(Image.open(f).convert('RGB')).astype(float) / 255.0
    return (2.0 ** (16 * a - 12)).reshape(-1, 3)
def mask(x, lo, hi):
    y = x @ WY; a, b = np.percentile(y, [lo, hi]); return (y >= a) & (y <= b)
SEA = {20: 'air', 21: 'glitter', 22: 'body sun', 23: 'foam sun', 24: 'mirror', 25: 'body+foam sky', 26: 'T'}
DECK = {30: 'air', 31: 'cloud seen', 32: 'C', 33: 'C sun', 34: 'E top', 35: 'to', 36: 'raw'}
out = {}
for a in ('11', '400'):
  for p in ('89.5', '45'):
    for s in ('n', 's30'):
      k = f'{a}-{p}-{s}'; r = {}
      S = lin(f'{d}/{k}-c0-m10.png'); D = lin(f'{d}/{k}-c0.9-m10.png')
      E = lin(f'{d}/{k}-c0.9-m34.png')
      for mn, msk in (('sea', mask(S, 5, 85)), ('seaD', mask(S, 5, 40))):
        e = {'tot': S[msk].mean(0).tolist()}
        for m, nm in SEA.items(): e[nm] = lin(f'{d}/{k}-c0-m{m}.png')[msk].mean(0).tolist()
        r[mn] = e
      for mn, msk in (('top', mask(D, 90, 99.5)), ('mid', mask(D, 40, 60))):
        e = {'tot': D[msk].mean(0).tolist()}
        for m, nm in DECK.items(): e[nm] = lin(f'{d}/{k}-c0.9-m{m}.png')[msk].mean(0).tolist()
        r[mn] = e
      r['Etop_frame'] = np.median(E[(E @ WY) > 0.01], 0).tolist()
      out[k] = r
json.dump(out, open(f'{d}/B.json', 'w'), indent=1)
Y = lambda v: float(np.dot(v, WY))
for k, r in out.items():
  Et = Y(r['Etop_frame'])
  print(f"## {k}  Etop Y {Et:.3f}")
  for mn in ('sea', 'seaD'):
    e = r[mn]; t = Y(e['tot'])
    print(f"  {mn}: tot {t:.4f} (pi L/Etop {PI*t/Et:.4f}) | " + ' '.join(f"{nm} {Y(e[nm]):.4f}" for nm in SEA.values()) +
          f" | sum {sum(Y(e[nm]) for nm in ('air','glitter','body sun','foam sun','mirror','body+foam sky')):.4f}")
  for mn in ('top', 'mid'):
    e = r[mn]; t = Y(e['tot'])
    alb = PI * np.array(e['C']) / np.maximum(np.array(e['E top']), 1e-9)
    print(f"  {mn}: tot {t:.4f} (pi L/Etop {PI*t/Et:.3f}) | air {Y(e['air']):.4f} seen {Y(e['cloud seen']):.4f} C {Y(e['C']):.4f} Csun {Y(e['C sun']):.4f} Etop {Y(e['E top']):.3f} to {Y(e['to']):.3f} | albedo RGB " + ' '.join('%.3f' % v for v in alb) + " | raw " + ' '.join('%.3g' % v for v in e['raw']))
