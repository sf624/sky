// Injected into the page by the recorder and the D3D screenshot tool.
// The credit is a link outside the WebGL canvas. Keep its source on
// the picture when taking the canvas alone, including on a scaled film.
export function captureCanvas(sky, frame) {
  const credit = sky.ownerDocument.querySelector('.aerial-credit:not([hidden])');
  if (!credit && (!frame || (sky.width === frame.width && sky.height === frame.height))) return sky;
  if (!frame) {
    frame = sky.ownerDocument.createElement('canvas');
    frame.width = sky.width;
    frame.height = sky.height;
  }
  const ctx = frame.getContext('2d');
  ctx.drawImage(sky, 0, 0, frame.width, frame.height);
  if (credit) {
    const text = 'Adapted from GSI Tiles · ' + credit.href;
    const size = Math.max(12, Math.round(frame.height / 64));
    ctx.font = size + 'px sans-serif';
    const width = Math.min(frame.width, Math.ceil(ctx.measureText(text).width) + 12);
    ctx.fillStyle = 'rgba(10, 27, 51, .84)';
    ctx.fillRect(frame.width - width, frame.height - size - 8, width, size + 8);
    ctx.fillStyle = 'white';
    ctx.fillText(text, frame.width - width + 6, frame.height - 5, width - 12);
  }
  return frame;
}
