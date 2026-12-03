# measA.py DIR MODE [ALTS]: per alt/pitch/sun, the deck's tops (c0.9, Y p90-99.5 and p40-60) and the sea (c0, Y p5-85 and
# p5-40) in linear light from probe MODE (log2 over [-12,4]); ratio in stops, luminance and per channel. Writes DIR/A.json.
import json, sys, os, numpy as np
from PIL import Image
d, mode = sys.argv[1], sys.argv[2]
alts = sys.argv[3].split(',') if len(sys.argv) > 3 else ['11','20','40','70','100','200','400']
WY = np.array([0.2126, 0.7152, 0.0722])
def lin(f):
    a = np.asarray(Image.open(f).convert('RGB')).astype(float) / 255.0
    return (2.0 ** (16 * a - 12)).reshape(-1, 3)
def band(x, lo, hi):
    y = x @ WY; a, b = np.percentile(y, [lo, hi]); return x[(y >= a) & (y <= b)].mean(0)
res = {}; rows = []
for p in ('89.5', '45'):
  for s in ('n', 's30'):
    for a in alts:
      fd, fs = f'{d}/{a}-{p}-{s}-c0.9-m{mode}.png', f'{d}/{a}-{p}-{s}-c0-m{mode}.png'
      if not (os.path.exists(fd) and os.path.exists(fs)): continue
      D, S = lin(fd), lin(fs)
      top, mid, sea, seaD = band(D, 90, 99.5), band(D, 40, 60), band(S, 5, 85), band(S, 5, 40)
      r = {'top': top.tolist(), 'mid': mid.tolist(), 'sea': sea.tolist(), 'seaD': seaD.tolist(),
           'stopsY': float(np.log2((top @ WY) / (sea @ WY))), 'stopsRGB': np.log2(top / sea).tolist(),
           'stopsY_mid_seaD': float(np.log2((mid @ WY) / (seaD @ WY)))}
      res[f'{a}-{p}-{s}'] = r
      rows.append(f"| {a} | {p} | {s} | {top@WY:.4f} | {sea@WY:.4f} | {r['stopsY']:.2f} | " + ' '.join('%.2f' % v for v in r['stopsRGB']) + f" | {mid@WY:.4f} | {seaD@WY:.4f} | {r['stopsY_mid_seaD']:.2f} |")
json.dump(res, open(f'{d}/A.json', 'w'), indent=1)
print('| alt | pitch | sun | tops Y | sea Y | stops Y | stops R G B | deck p50 Y | sea p5-40 Y | stops p50/dark |')
print('|---|---|---|---|---|---|---|---|---|---|')
print('\n'.join(rows))
