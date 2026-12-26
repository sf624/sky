// A contact sheet: a grid of labelled views, one or more pictures side by side in each, as one RGB
// picture (for writePng). The labels use a 5 x 7 pixel font: each glyph is its character, then its 7 rows,
// top first, each 5 bits written as one base-32 digit (the leftmost pixel is the highest bit).
const FONT = 'a00e1fhf bggmphhu c00egghe d11djhhf e00ehvge f698s888 g0fhhf1e hggmphhh i40c444e j20622ic kggikoki '
  + 'lc44444e m00qllhh n00mphhh o00ehhhe p00uhugg q00djf11 r00mpggg s00ege1u t88s8896 u00hhhjd v00hhha4 w00hhlla '
  + 'x00ha4ah y00hhf1e z00v248v 0ehjlphe 14c4444e 2eh1248v 3v2421he 426aiv22 5vgu11he 668guhhe 7v124888 8ehhehhe '
  + '9ehhf12c .00000cc -000v000 _000000v |4444444 (2488842 )8422248 /122488g ,0000c48 +044v440 :0cc0cc0';
const GLYPHS = Object.fromEntries(FONT.split(' ').map((g) => [g[0], [...g.slice(1)].map((d) => parseInt(d, 32))]));
GLYPHS[' '] = [0, 0, 0, 0, 0, 0, 0];

// Nearest-neighbour shrink (or grow) of an { w, h, rgb } picture to fit a box. Average the pixels in each bin.
export function scale(img, width, height = Infinity) {
  const factor = Math.min(width / img.w, height / img.h);
  const w = Math.max(1, Math.round(img.w * factor)), h = Math.max(1, Math.round(img.h * factor));
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * img.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * img.h / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * img.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * img.w / w));
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) s += img.rgb[(j * img.w + i) * 3 + c];
        rgb[(y * w + x) * 3 + c] = s / ((x1 - x0) * (y1 - y0));
      }
    }
  }
  return { w, h, rgb };
}

function text(out, s, x0, y0, px = 2) {
  let x = x0;
  for (const ch of s.toLowerCase()) {
    const g = GLYPHS[ch] ?? GLYPHS['.'];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        if (!((g[r] >> (4 - c)) & 1)) continue;
        for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
          const X = x + c * px + i, Y = y0 + r * px + j;
          if (X < out.w && Y < out.h) out.rgb.set([235, 235, 235], (Y * out.w + X) * 3);
        }
      }
    }
    x += 6 * px;
  }
}

// A view holds a label and its images in order, either pictures or (with read) filenames and their size
// { w, h }. Keep the area of the thumbnails near 48 million pixels or less even with hundreds of views.
// A single sweep used to spread a whole sheet to 34 columns: over 5 GB of blank space and another copy
// in the PNG writer. Lay views across and down, keeping a comparison together and measuring the text
// before loading a picture. Only one source and one thumbnail need to be live beside the output.
export function sheet(views, { cell, gap = 6, head = 22, read = x => x, sides = [] } = {}) {
  const count = Math.max(...views.map(v => v.images.length));
  cell ??= Math.min(640, Math.floor(Math.sqrt(48e6 / (views.length * count))));
  const span = count * (cell + gap) - gap, across = Math.max(1, Math.round(Math.sqrt(0.7 * views.length / count)));
  const w = across * (span + 2 * gap);
  const wrap = (s, w) => {
    const lines = [], n = Math.max(1, Math.floor(w / 12));
    for (let i = 0; i < s.length; i += n) lines.push(s.slice(i, i + n));
    return lines;
  };
  const tags = sides.map(s => wrap(s, cell));
  const tagH = 18 * Math.max(0, ...tags.map(t => t.length));
  const lines = [];
  let h = gap;
  for (let i = 0; i < views.length; i += across) {
    const row = views.slice(i, i + across), labels = row.map(v => wrap(v.label, span));
    const title = Math.max(head, ...labels.map(l => 18 * l.length));
    const ratios = row.flatMap(v => v.w ? [v.h / v.w] : v.images.map(p => p.h / p.w));
    const height = Math.max(1, Math.round(cell * Math.min(1, Math.max(...ratios))));
    lines.push({ row, labels, y: h, title, height });
    h += title + tagH + height + gap;
  }
  const out = { w, h, rgb: new Uint8Array(w * h * 3).fill(34) };
  for (const { row, labels, y, title, height } of lines) {
    row.forEach((v, col) => {
      const left = gap + col * (span + 2 * gap);
      labels[col].forEach((s, i) => text(out, s, left, y + 2 + i * 18));
      v.images.forEach((image, j) => {
        const x = left + j * (cell + gap);
        tags[j]?.forEach((s, i) => text(out, s, x, y + title + 2 + i * 18));
        const im = scale(read(image), cell, height);
        const x0 = x + Math.floor((cell - im.w) / 2), y0 = y + title + tagH + Math.floor((height - im.h) / 2);
        for (let k = 0; k < im.h; k++) out.rgb.set(im.rgb.subarray(k * im.w * 3, (k + 1) * im.w * 3), ((y0 + k) * w + x0) * 3);
      });
    });
  }
  return out;
}
