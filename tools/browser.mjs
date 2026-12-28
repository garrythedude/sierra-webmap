// Headless browser shared by the link preview and the site checks.
// BROWSER_BIN is the path of another browser, BROWSER_ARGS its extra arguments (--use-angle=swiftshader: no video card).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const wait = ms => new Promise(r => setTimeout(r, ms));

/** `replaced` of the result: contents that the server gives instead of a file, by its path. */
export async function launch(site) {
  const edge = [process.env.BROWSER_BIN, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
  if (!edge) throw new Error('Set BROWSER_BIN to the path of Chrome, Chromium or Edge');

  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css' };
  const replaced = new Map();
  const server = createServer((q, s) => {
    const path = decodeURIComponent(q.url.split(/[?#]/)[0]).slice(1) || 'index.html', f = join(site, normalize('/' + path));
    if (!existsSync(f)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); s.end(replaced.get(path) ?? readFileSync(f));      // GitHub Pages lets keep everything for as long
  }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const home = `http://127.0.0.1:${server.address().port}/`;

  const profile = mkdtempSync(join(tmpdir(), 'webmap_check_'));
  // without the feature Edge tells Windows about every page, and it stays in Alt+Tab as an empty window after the browser is gone
  const browser = spawn(edge, ['--headless=new', '--disable-features=msWindowTabManagerPublic', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--enable-unsafe-swiftshader', ...(process.env.BROWSER_ARGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const gone = new Promise(r => browser.once('exit', r));
  const address = await new Promise((ok, no) => { let t = ''; browser.stderr.on('data', d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(new Error('no browser: ' + t)), 20000).unref(); });
  for (const s of ['SIGINT', 'SIGTERM', 'exit']) process.on(s, () => { browser.kill(); if (s !== 'exit') process.exit(1); });
  const socket = new WebSocket(address); await new Promise(r => socket.addEventListener('open', r));
  let next = 0; const calls = new Map(), listeners = [];
  socket.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.id) { const c = calls.get(m.id); calls.delete(m.id); m.error ? c[1](new Error(JSON.stringify(m.error))) : c[0](m.result); } else for (const l of listeners) l(m);
  });
  const call = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++next; calls.set(id, [ok, no]); socket.send(JSON.stringify({ id, method, params, sessionId })); });

  async function open(hash = '', { width = 1280, height = 800, phone = false, file = false } = {}) {
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' }), { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    const go = (m, p) => call(m, p, sessionId), errors = [];
    listeners.push(m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value).join(' '));
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/favicon/.test(m.params.entry.url || '')) errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
    });
    await go('Runtime.enable'); await go('Page.enable'); await go('Log.enable');
    await go('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
    if (phone) await go('Emulation.setTouchEmulationEnabled', { enabled: true });
    await go('Page.navigate', { url: (file ? pathToFileURL(resolve(site, 'index.html')).href : home) + hash });
    const page = {
      errors, go,
      async js(code) { const r = await go('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
      async waitFor(condition, ms = 60000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          if (await page.js(`return !!(${condition})`).catch(() => false)) return true;
          await wait(50);
        }
        return false;
      },
      close: () => call('Target.closeTarget', { targetId }),
    };
    return page;
  }

  async function close() {
    call('Browser.close').catch(() => {}); await Promise.race([gone, new Promise(r => setTimeout(r, 5000).unref())]); browser.kill(); server.close();     // a killed browser leaves its profile behind
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the browser still holds its files */ }
  }
  return { open, close, replaced };
}
