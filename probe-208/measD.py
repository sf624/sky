# measD.py DIR VARIANTS: M1, M2 before the camera (m10) and as shown (m0, decoded by 2.2), per view, as d1's metrics:
# sea = pixels of the c0.9 frame within 0.2 stop of the c0 frame (m10), Y p5-85; clouds = over 0.5 stop, tops Y p90-99.5;
# M1 = log2(frame mean Y over luma >= 20 / sea). Without 300 sea pixels the sea of the c0 frame (p5-85) stands in (pre only).
import json, sys, os, numpy as np
from PIL import Image
d, var = sys.argv[1], sys.argv[2].split(',')
WY = np.array([0.2126, 0.7152, 0.0722])
def img(f): return np.asarray(Image.open(f).convert('RGB')).astype(float).reshape(-1, 3)
def band(y, sel, lo, hi):
    a, b = np.percentile(y[sel], [lo, hi]); return y[sel & (y >= a) & (y <= b)].mean()
rows = []; res = {}
for v in var:
  for f in sorted(os.listdir(d)):
    if not (f.startswith(v + '-') and f.endswith('-c0.9-m0.png')): continue
    k = f[len(v) + 1:-len('-c0.9-m0.png')]
    S = 2 ** (16 * img(f'{d}/{v}-{k}-c0-m10.png') / 255 - 12) @ WY
    D = 2 ** (16 * img(f'{d}/{v}-{k}-c0.9-m10.png') / 255 - 12) @ WY
    sh = img(f'{d}/{f}'); luma = sh @ WY; Ysh = (sh / 255) ** 2.2 @ WY
    st = np.log2(D / S); sea = np.abs(st) < 0.2; cl = st > 0.5; vis = luma >= 20
    r = {'sea_px': int(sea.sum()), 'cloud_share': float(cl.mean())}
    for nm, Y in (('pre', D), ('shown', Ysh)):
      if sea.sum() >= 300: s = band(Y, sea, 5, 85)
      elif nm == 'pre': s = band(S, np.ones_like(sea), 5, 85)
      else: r[nm] = None; continue
      t = band(Y, cl, 90, 99.5)
      r[nm] = (float(np.log2(Y[vis].mean() / s)), float(np.log2(t / s)))
    r['sea_luma'] = float(np.median(luma[sea])) if sea.sum() >= 300 else None
    r['tops_luma'] = float(np.percentile(luma[cl], 95))
    res[f'{v}-{k}'] = r
    fm = lambda x: '%.2f / %.2f' % x if x else '-'
    rows.append(f"| {v} | {k} | {fm(r['pre'])} | {fm(r['shown'])} | {r['sea_px']} | {r['sea_luma'] if r['sea_luma'] is None else round(r['sea_luma'])} | {r['tops_luma']:.0f} |")
json.dump(res, open(f'{d}/D.json', 'w'), indent=1)
print('| variant | view | M1 / M2 pre | M1 / M2 shown | sea px | sea luma p50 | tops luma p95 |\n|---|---|---|---|---|---|---|')
print('\n'.join(rows))
