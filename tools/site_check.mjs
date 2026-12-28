// Drives the site in a headless Edge like a user does: mouse, keyboard and a phone. No packages needed.
// usage: node site_check.mjs <site folder> <folder for pictures> [name of one check, or a part of them]
// Parts like 1/5, 2/5… can run side by side. They leave out the first check: it takes as long as a part.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, wait } from './browser.mjs';

const [site, out, only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const problems = []; let passed = 0;
function check(what, good, more = '') { if (good) passed++; else { problems.push(what); console.log('  FAILED:', what, more); } }

const browser = await launch(site);
async function open(hash, options = {}) {
  const { phone } = options;
  const { errors, go, js, waitFor, close } = await browser.open(hash, options);
  const page = {
    errors, go, js,
    async until(code, what, ms) {
      if (await waitFor(code, ms)) return true;
      check('wait for ' + (what || code), false, JSON.stringify(errors)); return false;
    },
    idle: () => page.until("canvas.dataset.idle && !document.getElementById('message').textContent", 'the map to be drawn'),
    async at(selector) { return page.js(`const e=document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]`); },
    async mouse(type, x, y, more = {}) { await go('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more }); },
    async click(target) { const [x, y] = typeof target === 'string' ? await page.at(target) : target; if (phone) { await go('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await go('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else { await go('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await page.mouse('mousePressed', x, y); await page.mouse('mouseReleased', x, y); } await wait(60); },
    async key(key, code = key, { hold = 0, text } = {}) { const p = { key, code, windowsVirtualKeyCode: { Enter: 13, Tab: 9, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, PageUp: 33, PageDown: 34 }[key] || key.toUpperCase().charCodeAt(0) }; await go('Input.dispatchKeyEvent', { type: text || key === 'Enter' || key === ' ' ? 'keyDown' : 'rawKeyDown', text: text || (key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined), ...p }); if (hold) await (hold.call ? hold() : wait(hold)); await go('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await wait(30); },
    async type(text) { await go('Input.insertText', { text }); await wait(60); },
    async shot(name) { const { data } = await go('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64')); },
    async close() { check('no errors on the page', !errors.length, errors.slice(0, 3).join(' | ')); const e = await page.js('return gl.getError()'); check('no WebGL errors', e === 0, e); await close(); },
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
    try { await run({ open, check, wait, site, replaced: browser.replaced }); } catch (e) { check(name, false, e.stack); }
    console.log(`  ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
} finally {
  await browser.close();
}
console.log(problems.length ? `FAILED ${problems.length}, passed ${passed}` : `all ${passed} checks passed`, `in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(problems.length ? 1 : 0);
