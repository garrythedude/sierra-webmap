// Drives the site in a headless Edge like a user does: mouse, keyboard and a phone. No packages needed.
// usage: node site_check.mjs <site folder> <folder for pictures> [name of one check, or a part of them]
// Parts like 1/5, 2/5… can run side by side. They leave out the first check: it takes as long as a part.
// BROWSER_BIN is the path of another browser, BROWSER_ARGS its extra arguments (--use-angle=swiftshader: no video card).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [site, out, only] = process.argv.slice(2);
const edge = [process.env.BROWSER_BIN, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
const wait = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css' };
const server = createServer((q, s) => {
  const f = join(site, normalize(decodeURIComponent(q.url.split(/[?#]/)[0])).replace(/^[/\\]+$/, 'index.html'));
  if (!existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f));
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const home = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'webmap_check_'));
// without the feature Edge tells Windows about every page, and it stays in Alt+Tab as an empty window after the browser is gone
const browser = spawn(edge, ['--headless=new', '--disable-features=msWindowTabManagerPublic', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--enable-unsafe-swiftshader', ...(process.env.BROWSER_ARGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const gone = new Promise(r => browser.once('exit', r));
const address = await new Promise((ok, no) => { let t = ''; browser.stderr.on('data', d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(new Error('no browser: ' + t)), 20000); });
for (const s of ['SIGINT', 'SIGTERM', 'exit']) process.on(s, () => { browser.kill(); if (s !== 'exit') process.exit(1); });
const socket = new WebSocket(address); await new Promise(r => socket.addEventListener('open', r));
let next = 0; const calls = new Map(), listeners = [];
socket.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id) { const c = calls.get(m.id); calls.delete(m.id); m.error ? c[1](new Error(JSON.stringify(m.error))) : c[0](m.result); } else for (const l of listeners) l(m);
});
const call = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++next; calls.set(id, [ok, no]); socket.send(JSON.stringify({ id, method, params, sessionId })); });

const problems = []; let passed = 0;
function check(what, good, more = '') { if (good) passed++; else { problems.push(what); console.log('  FAILED:', what, more); } }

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
    async until(code, what, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { if (await page.js(`try { return !!(${code}) } catch { return false }`).catch(() => false)) return true; await wait(50); } check('wait for ' + (what || code), false, JSON.stringify(errors)); return false; },
    idle: () => page.until("canvas.dataset.idle && !document.getElementById('message').textContent", 'the map to be drawn'),
    async at(selector) { return page.js(`const e=document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]`); },
    async mouse(type, x, y, more = {}) { await go('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more }); },
    async click(target) { const [x, y] = typeof target === 'string' ? await page.at(target) : target; if (phone) { await go('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await go('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await go('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); } await wait(60); },
    async key(key, code = key, { hold = 0, text } = {}) { const p = { key, code, windowsVirtualKeyCode: { Enter: 13, Tab: 9, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34 }[key] || key.toUpperCase().charCodeAt(0) }; await go('Input.dispatchKeyEvent', { type: text || key === 'Enter' || key === ' ' ? 'keyDown' : 'rawKeyDown', text: text || (key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined), ...p }); if (hold) await (hold.call ? hold() : wait(hold)); await go('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await wait(30); },
    async type(text) { await go('Input.insertText', { text }); await wait(60); },
    async shot(name) { const { data } = await go('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64')); },
    async close() { check('no errors on the page', !errors.length, errors.slice(0, 3).join(' | ')); const e = await page.js('return gl.getError()'); check('no WebGL errors', e === 0, e); await call('Target.closeTarget', { targetId }); },
  };
  return page;
}

const checks = await import(new URL('./site_checks.mjs', import.meta.url));
const part = only?.match(/^(\d+)\/(\d+)$/)?.slice(1).map(Number);
const chosen = Object.entries(checks.default).filter(([name], i) => part ? i && i % part[1] === part[0] % part[1] : !only || name.includes(only));
if (!chosen.length) check(`there is no check "${only}"`, false);
const started = Date.now();
try {
  for (const [name, run] of chosen) {
    const t = Date.now(); console.log(name);
    try { await run({ open, check, wait, site }); } catch (e) { check(name, false, e.stack); }
    console.log(`  ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
} finally {
  call('Browser.close').catch(() => {}); await Promise.race([gone, wait(5000)]); browser.kill(); server.close();     // a killed browser leaves its profile behind
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* the browser still holds its files */ }
}
console.log(problems.length ? `FAILED ${problems.length}, passed ${passed}` : `all ${passed} checks passed`, `in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(problems.length ? 1 : 0);
