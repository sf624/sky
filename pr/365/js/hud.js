import { RAD } from './constants.js';
import { state } from './state.js';
import { LAND_ON, params } from './flags.js';
import { landBearing } from './world.js';
import { airframe, cameraOf, fieldOfView, view } from './camera.js';
import { altText, speedText } from './labels.js';
  // The compass bearing of a heading (0 north, 90 east): the heading is a
  // yaw, 0 towards the south and 90 degrees towards the west.
  const bearing = h => (((180 + h / RAD) % 360) + 360) % 360;

  // ---------- HUD ----------
  // A head-up display, on a 2D canvas of its own over the picture: the
  // flight as numbers and lines, off by default (the page's aim is a
  // picture as a photograph). The panel's switch, H and ?hud=1 / ?hud=0
  // turn it on and off; the choice is kept, as the language is. Off, its
  // canvas is hidden and holds no pixels, and nothing is drawn. On, it is
  // drawn again in a frame only when something it shows has changed (the
  // camera, the size, the flight).
  //
  // It is in two parts, as the display of a helmet: one fixed to the
  // screen (to the eye), one fixed to the airframe.
  //
  // The helmet's part is always in view, wherever the eye looks: the speed
  // (km/h) on the left, the altitude (in the panel's unit) and the vertical
  // speed (m/s) on the right, the aircraft's heading (compass bearing, 0
  // north) in a box at the top. They stand upright on the screen, so they
  // bank with a view from the aircraft, as the head does.
  //
  // The airframe's part is a glass fixed to the airframe, as a real HUD: a
  // plane square to the nose, at a distance of 1, with the airframe's right
  // and up as its axes (airframe), each point projected with the picture's
  // own camera (cameraOf). It is seen only where the view takes in the
  // direction of flight: looking ahead it fills the middle of the view,
  // looking 20 degrees aside it is seen 20 degrees aside, a little askew,
  // and looking out of the side window it is out of view. On it: the
  // flight path marker at the nose (the model flies where the nose points:
  // no angle of attack, no sideslip); the horizon line and the pitch ladder
  // (every 5 degrees, solid above the horizon, dashed below, numbered),
  // true to the world: the horizon line lies on the plane of zero pitch
  // through the eye (the sea's horizon lies a little below it, by the dip of
  // the altitude: 0.56 degrees at 0.3 km, 3.4 at 11 km), the rungs along
  // the vertical through the nose; the bank scale round the nose (10, 20,
  // 30, 45, 60 degrees), its pointer square to the horizon.
  //
  // Both are laid out in degrees (HUD_DEG): the helmet's part from the
  // middle of the screen, the glass from the nose, at the same size. So
  // looking ahead, where the nose is in the middle of the screen, the two
  // are one HUD: the readouts beside and above the ladder and the bank
  // scale. Looking aside, the glass moves under the readouts; it is wiped
  // out where they are, with a soft edge, so that they stay readable. Both
  // keep their size in degrees, whatever the screen, but never smaller
  // than HUD_MIN_PX a degree (a phone on its side), and the readouts come
  // in from the sides of a narrow screen. Green with a thin dark edge,
  // readable on cloud, blue sky and night; at the screen's pixels; only
  // numbers and units, so no language.
  const hudCanvas = document.querySelector('.hud'), hudSwitch = document.getElementById('hud');
  let hudOn = false, hudDrawn = '', hudLines = null;
  // (At the start it only takes the choice: the first frame draws it. A
  // canvas never drawn holds no pixels; one drawn gives them back when off.)
  function setHud(on, keep, draw = true) {
    hudOn = on;
    hudSwitch.checked = on;
    hudCanvas.hidden = !on;
    hudDrawn = '';
    if (!on && hudLines) {
      hudCanvas.width = hudCanvas.height = 0;
      hudLines = null;
    } else if (on && draw) drawHud();
    if (keep) try { localStorage.setItem('sky.hud', on ? '1' : '0'); } catch (err) {}
  }
  hudSwitch.addEventListener('change', () => setHud(hudSwitch.checked, true));
  // The direction at azimuth a (the yaw convention) and elevation e.
  const toward3 = (a, e) => [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function drawHud() {
    if (!hudOn) return;
    const box = hudCanvas.getBoundingClientRect(), w = box.width, h = box.height, dpr = window.devicePixelRatio || 1;
    if (!w || !h) return;
    const v = view(), cam = cameraOf(v);
    const key = [w, h, dpr, ...cam, state.heading, state.bank, state.climb, state.speed, state.alt].join();
    if (key === hudDrawn) return;
    hudDrawn = key;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (hudCanvas.width !== W || hudCanvas.height !== H) {
      hudCanvas.width = W;
      hudCanvas.height = H;
    }
    const g = hudCanvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    paintHud(g, w, h, W / w, cam, airframe(v));
  }
  // The layout, in degrees (x right, y up): the size of the numbers; on the
  // glass, from the nose, the ladder's area (its half width, which is also
  // the radius of its round top, and its bottom), its rungs, and the bank
  // scale's radius (round the ladder's top); on the screen, from its
  // middle, the heading box's bottom edge and the speed and altitude
  // boxes' inner edges. About 28 degrees across, from 12 below the nose to
  // 12.6 above.
  const HUD_DEG = { font: 1, ladder: [8.6, -12], rung: 4.2, gap: 1.4, reach: 16, bank: 9.3, heading: 11.3, boxes: 9.2 };
  const HUD_MIN_PX = 10, HUD_SIDE_PX = 16;
  const HUD_GREEN = '#52ff8c', HUD_EDGE = 'rgba(0, 24, 8, .62)';
  function paintHud(g, w, h, dpr, cam, [R, U, N]) {
    const s0 = h / 2 / Math.tan(fieldOfView() / 2);                           // px per unit of the glass, looking ahead
    // One degree of the layout: px on the screen, units of the glass.
    const u = Math.max(HUD_MIN_PX, s0 * RAD), k = u / s0;
    const D = HUD_DEG, F = D.font * k, px = 1 / dpr;
    const lw = Math.max(1, Math.round(1.25 * dpr)) * px, edge = lw + 2 * Math.max(1, Math.round(dpr)) * px;
    const font = `${u.toFixed(2)}px ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`;
    const deg = (x, y) => [x * k, y * k];
    const NEAR = 0.05;
    const screen = c => [w / 2 + s0 * c[0] / c[2], h / 2 - s0 * c[1] / c[2]];
    // A plane in front of the eye, as the camera sees it: a point (x, y) of
    // it is O + x X + y Y, in camera coordinates (linear in x and y). The
    // glass is one (O, X, Y: the nose, the airframe's right and up); the
    // helmet's plane is the screen's own (the camera's forward, right, up).
    function plane(O, X, Y) {
      const camOf = ([x, y]) => [0, 1, 2].map(i => O[i] + x * X[i] + y * Y[i]);
      const on = p => { const c = camOf(p); return c[2] > NEAR ? screen(c) : null; };
      // Lines on the plane (polylines of its points), cut where they pass
      // behind the eye (the depth is linear along a line of the plane).
      const lineTo = (path, pts, closed) => {
        const all = closed ? [...pts, pts[0]] : pts;
        let open = false;
        for (let i = 0; i + 1 < all.length; i++) {
          let a = all[i], b = all[i + 1];
          const za = camOf(a)[2], zb = camOf(b)[2];
          if (za <= NEAR && zb <= NEAR) { open = false; continue; }
          const cut = (p, q, zp, zq) => { const t = (NEAR - zp) / (zq - zp); return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; };
          let restart = !open;
          if (za <= NEAR) { a = cut(a, b, za, zb); restart = true; }
          if (zb <= NEAR) b = cut(b, a, zb, za);
          const A = on(a) || screen(camOf(a)), B = on(b) || screen(camOf(b));
          if (restart) path.moveTo(A[0], A[1]);
          path.lineTo(B[0], B[1]);
          open = zb > NEAR;
        }
      };
      // A region of the plane as a clip on the screen (cut at the eye's plane).
      const clipTo = pts => {
        const kept = [];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length], za = camOf(a)[2], zb = camOf(b)[2];
          if (za > NEAR) kept.push(a);
          if ((za > NEAR) !== (zb > NEAR)) { const t = (NEAR - za) / (zb - za); kept.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
        }
        g.beginPath();
        if (kept.length < 3) { g.rect(0, 0, 0, 0); g.clip(); return; }
        kept.forEach((p, i) => { const q = screen(camOf(p)); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
        g.closePath();
        g.clip();
      };
      // What is drawn on the plane, in layers: lines solid and dashed, and
      // text at p along the plane's angle a, with the plane's own transform
      // there (looking ahead, the screen's), sized for s0.
      const layer = () => {
        const L = { solid: new Path2D(), dashed: new Path2D(), texts: [] };
        L.text = (p, t, align = 'center', a = 0) => L.texts.push({ p, t, align, a });
        return L;
      };
      const paint = (L) => {
        for (const pass of [0, 1]) {
          g.setTransform(dpr, 0, 0, dpr, 0, 0);
          g.lineJoin = g.lineCap = 'round';
          g.strokeStyle = pass ? HUD_GREEN : HUD_EDGE;
          g.lineWidth = pass ? lw : edge;
          g.setLineDash([]);
          g.stroke(L.solid);
          g.setLineDash([0.6 * u, 0.4 * u]);
          g.stroke(L.dashed);
          g.setLineDash([]);
          for (const t of L.texts) {
            const c = camOf(t.p);
            if (c[2] <= NEAR) continue;
            const P = screen(c), e = 1e-4, X = screen(camOf([t.p[0] + e, t.p[1]])), Y = screen(camOf([t.p[0], t.p[1] + e]));
            const jx = [(X[0] - P[0]) / e / s0, (X[1] - P[1]) / e / s0], jy = [(Y[0] - P[0]) / e / s0, (Y[1] - P[1]) / e / s0];
            const ca = Math.cos(t.a), sa = Math.sin(t.a);
            const ax = [jx[0] * ca + jy[0] * sa, jx[1] * ca + jy[1] * sa], down = [jx[0] * sa - jy[0] * ca, jx[1] * sa - jy[1] * ca];
            g.setTransform(dpr * ax[0], dpr * ax[1], dpr * down[0], dpr * down[1], dpr * P[0], dpr * P[1]);
            g.font = font;
            g.textAlign = t.align;
            g.textBaseline = 'middle';
            if (pass) {
              g.fillStyle = HUD_GREEN;
              g.fillText(t.t, 0, 0);
            } else {
              g.lineWidth = edge / Math.hypot(...ax);
              g.strokeText(t.t, 0, 0);
            }
          }
        }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      return { camOf, on, lineTo, clipTo, layer, paint };
    }
    const cc = d => [cam[0] * d[0] + cam[1] * d[1] + cam[2] * d[2], cam[3] * d[0] + cam[4] * d[1] + cam[5] * d[2],
      cam[6] * d[0] + cam[7] * d[1] + cam[8] * d[2]];
    const glass = plane(cc(N), cc(R), cc(U)), helmet = plane([0, 0, 1], [1, 0, 0], [0, 1, 0]);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // The helmet's layout: the readouts' boxes (in degrees from the middle
    // of the screen), each with the zone it keeps clear of the glass (CSS
    // px: x, y, width, height). The speed and altitude boxes come in from
    // the sides of a narrow screen.
    const pad = 0.3, bh = 0.75, speedW = 4.6, altW = 5.4;
    const bx = Math.max(1, Math.min(D.boxes, (w / 2 - HUD_SIDE_PX) / u - altW));
    const hy = D.heading, hw = 1.6, hh = 1.25;
    const zone = (x0, y0, x1, y1) => [w / 2 + (x0 - pad) * u, h / 2 - (y1 + pad) * u, (x1 - x0 + 2 * pad) * u, (y1 - y0 + 2 * pad) * u];
    // (The vertical speed, under the altitude's box: its zone reaches as far
    // as the text does, at 0.6 of the font's size a character, past the box
    // from nine characters on, "+2157 m/s" at 30 000 km/h; up to 3000 km/h
    // the text is at most "+216 m/s", within the box.)
    const vs = Math.round(state.speed / 3.6 * Math.sin(state.climb)), vsText = (vs > 0 ? '+' : '') + vs + ' m/s';
    const zones = { speed: zone(-bx - speedW, -1.4 - 0.5, -bx, bh), altitude: zone(bx, -2.8 - 0.5, bx + Math.max(altW, 0.6 + 0.6 * vsText.length), bh),
      heading: zone(-hw, hy, hw, hy + hh) };
    hudLines = { w, h, scale: s0, unit: u, anchor: glass.on([0, 0]), horizon: null, airframe: false, helmet: zones };

    // The glass, unless none of it is in front of the eye.
    const corners = [deg(-15, -13), deg(15, -13), deg(15, 15), deg(-15, 15)];
    if (!corners.every(p => glass.camOf(p)[2] <= NEAR)) {
      // In view where a point of its area lands on the screen.
      for (let i = 0; i <= 8 && !hudLines.airframe; i++) {
        for (let j = 0; j <= 8; j++) {
          const P = glass.on(deg(-10.5 + 21 * i / 8, -12 + 22.5 * j / 8));
          if (P && P[0] >= 0 && P[0] <= w && P[1] >= 0 && P[1] <= h) { hudLines.airframe = true; break; }
        }
      }
      // The ladder and the horizon, true to the world, in the ladder's area.
      const ladder = glass.layer(), lad = ladder.solid;
      const [lr, lb] = D.ladder;
      const rungL = D.rung * k, gap = D.gap * k, tip = 0.3 * F;
      const inArea = ([x, y]) => y >= lb * k && (y <= 0 ? Math.abs(x) <= lr * k : Math.hypot(x, y) <= lr * k);
      // A world direction on the glass (its glass coordinates), or null.
      const toGlass = d => { const n = dot3(d, N); return n > NEAR ? [dot3(d, R) / n, dot3(d, U) / n] : null; };
      for (let e = -85; e <= 85; e += 5) {
        const p = toGlass(toward3(state.heading, e * RAD)), q = toGlass(toward3(state.heading + 1e-4, e * RAD));
        if (!p || !q || Math.hypot(p[0], p[1]) > D.reach * k && e) continue;
        const n = Math.hypot(q[0] - p[0], q[1] - p[1]), t = [(q[0] - p[0]) / n, (q[1] - p[1]) / n], up = [-t[1], t[0]];
        const at = (s, v = 0) => [p[0] + s * t[0] + v * up[0], p[1] + s * t[1] + v * up[1]];
        if (e === 0) {
          const P = glass.on(p), Q = glass.on(at(1e-3));
          if (P && Q) hudLines.horizon = { x: P[0], y: P[1], angle: -Math.atan2(Q[1] - P[1], Q[0] - P[0]) / RAD };
          for (const s of [-1, 1]) glass.lineTo(lad, [at(s * gap), at(s * 0.6)]);
          continue;
        }
        const toH = e > 0 ? -1 : 1, angle = Math.atan2(t[1], t[0]), flip = Math.abs(angle) > Math.PI / 2;
        for (const s of [-1, 1]) {
          glass.lineTo(e > 0 ? lad : ladder.dashed, [at(s * gap), at(s * rungL)]);
          glass.lineTo(lad, [at(s * rungL), at(s * rungL, toH * tip)]);
          // A number only where it fits in the area whole (the rung's line
          // may be cut at the area's edge; a number is not).
          const t0 = rungL + 0.4 * F, t1 = t0 + 0.62 * F * String(e).length;
          if ([at(s * t0, -0.5 * F), at(s * t0, 0.5 * F), at(s * t1, -0.5 * F), at(s * t1, 0.5 * F)].every(inArea)) {
            ladder.text(at(s * t0), String(e), (s > 0) !== flip ? 'left' : 'right', flip ? angle - Math.PI : angle);
          }
        }
      }
      g.save();
      const area = [deg(-lr, lb), deg(lr, lb)];
      for (let a = 0; a <= 180; a += 6) area.push(deg(lr * Math.cos(a * RAD), lr * Math.sin(a * RAD)));
      glass.clipTo(area);
      glass.paint(ladder);
      g.restore();
      const ins = glass.layer(), L = ins.solid;
      // The flight path marker: the nose.
      {
        const r = 0.45 * F, ring = [];
        for (let i = 0; i < 24; i++) ring.push([r * Math.cos(i * Math.PI / 12), r * Math.sin(i * Math.PI / 12)]);
        glass.lineTo(L, ring, true);
        glass.lineTo(L, [[-r, 0], [-r - F, 0]]);
        glass.lineTo(L, [[r, 0], [r + F, 0]]);
        glass.lineTo(L, [[0, r], [0, r + 0.6 * F]]);
      }
      // The bank scale round the nose, its pointer at minus the bank.
      {
        const bR = D.bank * k, polar = (a, r) => [r * Math.sin(a), r * Math.cos(a)], arc = [];
        for (let a = -60; a <= 60; a += 3) arc.push(polar(a * RAD, bR));
        glass.lineTo(L, arc);
        for (const b of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) glass.lineTo(L, [polar(b * RAD, bR), polar(b * RAD, bR + (b % 30 === 0 ? 0.8 : 0.45) * F)]);
        glass.lineTo(L, [[0, bR], [-0.4 * F, bR + 0.6 * F], [0.4 * F, bR + 0.6 * F]], true);
        const t = -state.bank, r1 = bR - 0.95 * F, side = [0.28 * F * Math.cos(t), -0.28 * F * Math.sin(t)], c1 = polar(t, r1);
        glass.lineTo(L, [polar(t, bR - 0.15 * F), [c1[0] + side[0], c1[1] + side[1]], [c1[0] - side[0], c1[1] - side[1]]], true);
      }
      glass.paint(ins);
      // Wiped out under the readouts: at full in their zones, fading over
      // 0.8 of a degree round them (nested rectangles, each taking a share
      // of what is left, so that the fade is even).
      g.save();
      g.globalCompositeOperation = 'destination-out';
      const steps = 4, soft = 0.8 * u;
      for (const [x, y, zw, zh] of Object.values(zones)) {
        for (let i = 0; i <= steps; i++) {
          const grow = soft * (steps - i) / steps, left = 1 - i / (steps + 1), next = 1 - (i + 1) / (steps + 1);
          g.globalAlpha = 1 - next / left;
          g.fillRect(x - grow, y - grow, zw + 2 * grow, zh + 2 * grow);
        }
      }
      g.restore();
    }

    // The readouts, upright on the screen.
    const ro = helmet.layer(), L = ro.solid;
    const box = (x0, y0, x1, y1) => helmet.lineTo(L, [deg(x0, y0), deg(x1, y0), deg(x1, y1), deg(x0, y1)], true);
    // The heading, in a box at the top (with ?land=1, at the place under the eye: landBearing).
    box(-hw, hy, hw, hy + hh);
    ro.text(deg(0, hy + hh / 2), String(Math.round(LAND_ON ? landBearing(state.heading) : bearing(state.heading)) % 360).padStart(3, '0'));
    // The speed on the left, the altitude and the vertical speed on the right.
    box(-bx - speedW, -bh, -bx, bh);
    const [speedNum, speedUnit] = speedText(state.speed);
    ro.text(deg(-bx - 0.4, 0), speedNum, 'right');
    ro.text(deg(-bx - 0.4, -1.4), speedUnit, 'right');
    const [altNum, altUnit] = altText(state.alt).split(' ');
    box(bx, -bh, bx + altW, bh);
    ro.text(deg(bx + 0.4, 0), altNum, 'left');
    ro.text(deg(bx + 0.4, -1.4), altUnit, 'left');
    ro.text(deg(bx + 0.4, -2.8), vsText, 'left');
    helmet.paint(ro);
  }
  {
    const asked = params.get('hud');
    let stored = null;
    try { stored = localStorage.getItem('sky.hud'); } catch (err) {}
    setHud(asked === '1' || asked === '0' ? asked === '1' : stored === '1', false, false);
  }
  // For the tools, false when off, else: the glass's anchor (the nose on
  // the screen, CSS px, or null behind the eye), its horizon line as drawn
  // (its point on the vertical through the nose and its angle, degrees
  // counter-clockwise, or null), whether any of its area is on the screen
  // (airframe), the px of a unit of the glass looking ahead (scale) and of
  // a degree of the layout (unit), and the zones the helmet's readouts
  // keep clear (helmet: speed, altitude, heading, as x, y, width, height in
  // CSS px).
  window.__hud = () => hudOn && hudLines;
  // For the tools: the flight as it is now (degrees, km), and the camera.
  window.__flight = () => ({ heading: state.heading / RAD, yaw: state.yaw / RAD, pitch: state.pitch / RAD,
    bank: state.bank / RAD, climb: state.climb / RAD, alt: state.alt, at: [...state.drift], place: [...state.place], sun: [...state.sun],
    cam: [...cameraOf(view())] });
export { hudOn, setHud, drawHud };
