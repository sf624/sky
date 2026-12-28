// The driver: one Chrome and one local server per session; each page in a fresh tab on the fake clock
// (see inpage.mjs), loaded with a query string, stepped frame by frame.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sleep, launchChrome, startServer, withQuality } from './browser.mjs';
import { pageScript } from './inpage.mjs';

// Hides the text and the controls over the hero (.fs: the full-screen button; .stick: the stick), and the scroll bar, from the first frame on.
export const HIDE_CSS = '.title,.panel,.hint,.fs,.stick{display:none !important}body{overflow:hidden}';
// The instant the fake Date starts from (2026-11-15 00:00 UTC; the time zone is UTC too).
export const EPOCH = Date.UTC(2026, 10, 15);
const READY_MS = +(process.env.SKY_READY_MS || 180000);

// Ready: the load event; where an element has data-sky, its value "ready" ("failed" stops the run); and the
// network quiet (no request in flight for QUIET_MS, counted by the DevTools Network domain), so that files a
// page fetches after the load, one after another, are in. A page that loads in parts should still mark itself
// data-sky="loading" in its markup. While it is "loading" after the load event, the animation frames and the
// timers it asks for run without moving the fake clock (__loading in inpage.mjs): a page that loads over
// animation frames gets them, and all of it is frame 0 of the trace.
const READY = `(() => {
  const el = document.querySelector('[data-sky]'), v = el && el.dataset.sky;
  if (v === 'failed') return 'failed';
  if (document.readyState === 'complete' && v === 'loading') return 'loading:' + window.__loading();
  return document.readyState === 'complete' && (!el || v === 'ready') ? 'ready' : '';
})()`;
const QUIET_MS = 300;

// The land's tiles (?land=1): the page marks the hero data-land, "loading" until the tiles its view wants are on
// and drawn at their full fade, then "ready" ("failed" when one failed); without it, nothing to wait for. They come
// over the network after the first picture and are put on in the page's timers, so the wait steps frames (of ms
// each, on the fake clock) until the page says "ready", within limit ms of real time. Returns the frames stepped.
const LAND_MS = +(process.env.SKY_LAND_MS || 60000);
const LAND = `(() => { const el = document.querySelector('[data-land]'); return el ? el.dataset.land : ''; })()`;
export async function waitLand(page, { ms = 50, limit = LAND_MS, pause = 20, clock = Date.now, rest = sleep } = {}) {
  const t0 = clock();
  for (let frames = 0;; frames++) {
    const v = await page.eval(LAND);
    if (!v || v === 'ready') return frames;
    const why = async () => `${page.url || 'the page'}: ${await page.eval('JSON.stringify(window.__land ? window.__land() : null)')}`
      + (page.errors?.length ? '\n' + page.errors.join('\n') : '');
    if (v === 'failed') throw new Error(`the land's tiles failed (data-land="failed"): ${await why()}`);
    if (clock() - t0 > limit) throw new Error(`the land's tiles not drawn after ${limit} ms (SKY_LAND_MS), ${frames} frames: ${await why()}`);
    await page.step(1, ms);
    await rest(pause);
  }
}
const RENDERER = `(() => { const g = document.createElement('canvas').getContext('webgl2');
  const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()`;

export class Session {
  static async start() {
    const s = new Session();
    s.server = await startServer();
    s.chrome = await launchChrome();
    await s.chrome.send('Target.setDiscoverTargets', { discover: true });   // for Target.targetCrashed
    s.warm = s.chrome.renderer === 'swiftshader';
    return s;
  }

  // Opens ROOT/index.html + query in a new tab and waits until it is ready.
  // opt: { w, h, dpr, hide (default true), seed, epoch (null: the real Date), trace: frames or 0, script: a script
  // to run before the page's own, after the driver's (glsl.mjs records the shaders' texts with one) }
  async open(root, query = '', opt = {}) {
    query = '?' + withQuality(query);
    const { targetId } = await this.chrome.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.chrome.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, targetId, sessionId, opt);
    try {
      await this.load(page, root, query, opt);
    } catch (err) {
      await page.close();
      throw err;
    }
    return page;
  }

  // Opens ROOT/index.html as a file (file://), as one who double-clicks it would: no server, no fake clock. Returns
  // the page once its document has loaded (a module does not load from a file, so the page's own script may not run).
  async openFile(root, opt = {}) {
    const { targetId } = await this.chrome.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.chrome.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, targetId, sessionId, opt);
    try {
      for (const domain of ['Runtime', 'Page', 'Log', 'Inspector']) await page.send(`${domain}.enable`);
      await page.size(opt.w || 1280, opt.h || 720, false);
      page.url = pathToFileURL(path.join(path.resolve(root), 'index.html')).href;
      await page.send('Page.navigate', { url: page.url });
      for (const t0 = Date.now(); !(await page.eval("location.protocol === 'file:' && document.readyState === 'complete'").catch(() => false));) {
        if (Date.now() - t0 > READY_MS) throw new Error(`${page.url}: not loaded after ${READY_MS} ms`);
        await sleep(50);
      }
    } catch (err) {
      await page.close();
      throw err;
    }
    return page;
  }

  async load(page, root, query, opt) {
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Log.enable');
    await page.send('Inspector.enable');
    await page.send('Network.enable');
    await page.size(opt.w || 1280, opt.h || 720, false);
    await page.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await page.send('Emulation.setLocaleOverride', { locale: 'en-US' });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: pageScript({
      seed: opt.seed ?? 1, epoch: opt.epoch === undefined ? EPOCH : opt.epoch,
      hideCss: opt.hide === false ? '' : HIDE_CSS, trace: opt.trace ? { frames: opt.trace } : null }) });
    if (opt.script) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: opt.script });
    page.url = this.server.url(root) + query;
    await page.send('Page.navigate', { url: page.url });
    const t0 = Date.now();
    for (let r = '';;) {
      await sleep(r.startsWith('loading') ? 10 : 100);
      r = '';
      try {
        r = await page.eval(READY);
      } catch (err) {
        // While the page navigates, its context may be gone for a moment; a crash is final.
        if (page.crashed) throw err;
      }
      if (r === 'ready' && page.requests.size === 0 && Date.now() - page.lastRequest >= QUIET_MS) break;
      if (r === 'failed') throw new Error(`${page.url}: the page says data-sky="failed"\n${page.errors.join('\n')}`);
      if (Date.now() - t0 > READY_MS) throw new Error(`${page.url}: not ready after ${READY_MS} ms\n${page.errors.join('\n')}`);
    }
    // Let real frames of the browser pass, so that resize and intersection observers have run before the
    // first fake frame.
    await page.eval('document.fonts.ready.then(() => window.__realFrame()).then(() => window.__realFrame()).then(() => 0)');
    page.readyMs = Date.now() - t0;
  }

  // The WebGL renderer string, from a blank tab (a context in the page itself would show in its trace).
  async renderer() {
    if (!this._renderer) {
      const { targetId } = await this.chrome.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await this.chrome.send('Target.attachToTarget', { targetId, flatten: true });
      const r = await this.chrome.send('Runtime.evaluate', { expression: RENDERER, returnByValue: true }, sessionId);
      this._renderer = r.result.value;
      await this.chrome.send('Target.closeTarget', { targetId });
    }
    return this._renderer;
  }

  // Whether the machine has a font for the language (ja): two different characters drawn in a canvas of a blank
  // tab; without a font both come out as the same empty box.
  async hasFont(lang) {
    this.fonts = this.fonts || {};
    if (!(lang in this.fonts)) {
      const pair = { ja: ['日', '本'] }[lang];
      const { targetId } = await this.chrome.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await this.chrome.send('Target.attachToTarget', { targetId, flatten: true });
      const r = await this.chrome.send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
        const draw = (ch) => { const c = new OffscreenCanvas(40, 40).getContext('2d'); c.font = '32px sans-serif';
          c.fillText(ch, 4, 34); return Array.from(c.getImageData(0, 0, 40, 40).data).join(); };
        return draw(${JSON.stringify(pair[0])}) !== draw(${JSON.stringify(pair[1])}); })()` }, sessionId);
      this.fonts[lang] = r.result.value === true;
      await this.chrome.send('Target.closeTarget', { targetId });
    }
    return this.fonts[lang];
  }

  close() {
    this.server?.close();
    this.chrome?.close();
  }
}

class Page {
  constructor(session, targetId, sessionId, opt) {
    Object.assign(this, { session, targetId, sessionId, opt, errors: [], warnings: [], crashed: null, requests: new Set(), lastRequest: 0 });
    // When the renderer crashes or Chrome goes away, fail just the calls still waiting on this page.
    this.waiting = new Set();
    this.handler = (m) => {
      const crash = (m.sessionId === sessionId && m.method === 'Inspector.targetCrashed')
        || (m.method === 'Target.targetCrashed' && m.params.targetId === targetId);
      if (m.method === 'sky.chromeDied' || crash) {
        this.crashed = m.method === 'sky.chromeDied' ? session.chrome.dead() : new Error(`the page crashed: ${this.url || ''}`);
        for (const fail of this.waiting) fail(this.crashed);
        return;
      }
      if (m.sessionId !== sessionId) return;
      const p = m.params;
      // (A Blob's or a data: URL's request, as of a worker made from a script's text, is never seen to
      // finish: it is not counted.)
      if (m.method === 'Network.requestWillBeSent') {
        if (!/^(blob|data):/.test(p.request?.url || '')) { this.requests.add(p.requestId); this.lastRequest = Date.now(); }
        return;
      }
      if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') {
        this.requests.delete(p.requestId);
        this.lastRequest = Date.now();
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') this.errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'assert' || p.type === 'warning')) {
        (p.type === 'warning' ? this.warnings : this.errors).push(p.args.map((a) => a.value ?? a.description).join(' '));
      } else if (m.method === 'Log.entryAdded' && !/favicon\.ico$/.test(p.entry.url || '')) {
        if (p.entry.level === 'error') this.errors.push(`${p.entry.text} ${p.entry.url || ''}`.trim());
        else if (p.entry.level === 'warning') this.warnings.push(p.entry.text);
      }
    };
    session.chrome.on(this.handler);
  }

  async send(method, params) {
    if (this.crashed) throw this.crashed;
    // Racing every call against one long-lived promise kept all the settled races
    // and their results (including whole frames) alive until the page closed.
    const { promise, reject } = Promise.withResolvers();
    this.waiting.add(reject);
    try {
      return await Promise.race([this.session.chrome.send(method, params, this.sessionId), promise]);
    } finally {
      this.waiting.delete(reject);
    }
  }

  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }

  // n frames of ms each, in chunks, so that one evaluate does not run for minutes on the CPU renderer.
  async step(n, ms = 50) {
    while (n > 0) {
      const k = Math.min(n, 5);
      await this.eval(`window.__step(${k}, ${ms})`);
      n -= k;
    }
  }

  async size(w, h, wait = true) {
    this.w = w;
    this.h = h;
    const mobile = !!this.opt.mobile;
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: this.opt.dpr || 1, mobile });
    if (mobile) await this.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    if (wait) await this.eval('window.__realFrame().then(() => window.__realFrame()).then(() => 0)');
  }

  // A CDP Input.dispatchMouseEvent object: { type, x, y, button, buttons, clickCount }.
  mouse(event) { return this.send('Input.dispatchMouseEvent', event); }

  // A PNG of the viewport, or of clip { x, y, width, height }; written to file if given.
  async shot(file, clip) {
    if (!this.session.warm) {
      // The first picture of a fresh GPU Chrome has come back white (seen in a window, 2026-11): throw it away.
      await this.send('Page.captureScreenshot', { format: 'png' });
      this.session.warm = true;
    }
    const r = await this.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
    const png = Buffer.from(r.data, 'base64');
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, png);
    }
    return png;
  }

  draws() { return this.eval('JSON.stringify(window.__draws)').then(JSON.parse); }
  trace() { return this.eval('window.__trace()').then(JSON.parse); }

  async close() {
    this.session.chrome.off(this.handler);
    await this.session.chrome.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {});
  }
}
