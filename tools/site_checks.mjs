// What must work on the site. Run by site_check.mjs: every check opens a page of its own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const place = 'return [walking.x, walking.y, state.level]', stop = 'return found && found.stops[found.at]';     // the place of the walker, the place where the search went: [level, x, y]
/** `at`: what to put in the middle of the view, [x, y, zoom]. */
const loaded = async (open, hash, { at, ...options } = {}) => drawn(await open(hash, options), at);
const drawn = async (p, at) => {
  await p.until("typeof map !== 'undefined' && map && atlas", 'the map');
  if (at) await p.js(`Object.assign(state, { x: (${at[0]} - level.box[0]) * TILE, y: (${at[1]} - level.box[1]) * TILE, zoom: ${at[2]} }); redraw()`); await p.idle(); return p;
};
const reload = async p => { await p.js('window.old = true'); await p.go('Page.reload'); await p.until("!window.old && typeof map !== 'undefined' && map && atlas", 'the map'); await p.idle(); };
/** GitHub has no video card and may draw less than a frame per second, so a walk is held until its first step and not for a fixed time. */
const stepped = (p, [x, y]) => p.until(`walking.x !== ${x} || walking.y !== ${y}`, 'a step');
/** Finds tiles for walking checks: `test` gets (level index, x, y, bits of walk_bits() in build.py). */
const tiles = (p, test) => p.js(`const out = []; map.levels.forEach((l, i) => { for (const key of l.area.keys()) { const x = key % 1000, y = (key - x) / 1000, w = walkAt(l, x, y); if ((${test})(i, x, y, w)) out.push([i, x, y]); } }); return out;`);
const putAt = (p, i, x, y) => p.js(`if (!walking) startWalk(); moveTo(${i}, ${x}, ${y}, false); redraw();`);

export default {
  async 'every map draws something'({ open, check }) {
    const p = await loaded(open, '');
    const empty = await p.js(`
      const bad = [], px = new Uint8Array(400 * 300 * 4);
      for (const m of index) {
        openMap(m.id); while (!level) await new Promise(r => setTimeout(r, 10));
        for (let i = 0; i < map.levels.length; i++) {
          openLevel(i, true); state.light = false; version++; for (let n = 0; n < 300; n++) { draw(); if (canvas.dataset.idle) break; }
          const w = Math.min(400, canvas.width), h = Math.min(300, canvas.height); gl.readPixels((canvas.width - w) >> 1, (canvas.height - h) >> 1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const seen = new Set(); for (let k = 0; k < w * h * 4; k += 4) seen.add(px[k] << 16 | px[k + 1] << 8 | px[k + 2]);
          if (seen.size < 20 || gl.getError()) bad.push(m.id + ' ' + (i + 1));
        }
        for (const l of map.levels) for (const b of l.chunks.values()) if (b.tex) { dropChunk(b); live.delete(b); }
      }
      return bad`);
    check('no empty levels', !empty.length, empty.join(', ')); await p.close();
  },
  async 'the list has only the ship and the rotation'({ open, check }) {
    const p = await loaded(open, ''); await p.click('#current');
    const titles = await p.js("return [...document.querySelectorAll('#maplist h3')].map(e => e.textContent).join()"); check('two groups', titles === 'Ship,Away sites in rotation', titles);
    check('every map is in the list', await p.js("return index.length > 1 && document.querySelectorAll('#maplist button').length === index.length"));
    const odd = await p.js("return index.filter(m => m.id !== 'sierra' && !m.type.startsWith('/datum/map_template/ruin/away_site/')).map(m => m.id).join()"); check('no ruins', !odd, odd); await p.shot('maps'); await p.close();
  },
  async 'opened as a file'({ open, check }) {
    const p = await loaded(open, '', { file: true }); check('it is a file', await p.js("return location.protocol === 'file:'")); check('space and the walker are there', await p.until('glx.skyTex && walker', 'space'));
    await p.click('#levels button:nth-child(1)'); await p.idle(); check('the address follows the deck', await p.js("return location.hash === '#sierra/1'")); await p.close();
  },
  async 'mouse: drag, wheel, change the deck'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [90, 108, 1] });
    const at = () => p.js('return [state.x, state.y, state.zoom]'), a = await at();
    await p.mouse('mousePressed', 800, 400); for (let i = 1; i < 6; i++) await p.mouse('mouseMoved', 800 - i * 20, 400); await p.mouse('mouseReleased', 700, 400);
    const b = await at(); check('dragging moves the map', Math.abs(b[0] - a[0] - 100) < 2, b);
    await p.go('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 800, y: 400, deltaX: 0, deltaY: -240 }); await p.idle(); check('the wheel zooms', (await at())[2] > 1);
    const before = await at(); await p.click([800, 400]); await p.idle(); check('a click does nothing', JSON.stringify(await at()) === JSON.stringify(before) && await p.js("return document.getElementById('mark').hidden"));
    check('the corner tells the tile', /^\d+, \d+$/.test(await p.js("return document.getElementById('coords').textContent")));
    const tile = await p.js('return [Math.round(state.x / TILE + level.box[0]), Math.round(state.y / TILE + level.box[1])]');
    await p.click('#levels button:nth-child(3)'); await p.idle();
    check('the deck changes and the place stays', await p.js(`return state.level === 2 && Math.abs(state.x / TILE + level.box[0] - ${tile[0]}) < 1.5`)); await p.close();
  },
  async 'menu'({ open, check }) {
    const p = await open('#sierra/2'); await p.until("typeof map !== 'undefined' && map && atlas", 'the map'); await p.idle();
    const shown = () => p.js("return (document.getElementById('panel').offsetWidth > 0) + ' ' + document.getElementById('toggle').getAttribute('aria-expanded')"), place = () => p.at('#toggle').then(String);
    check('the menu is open at first', await shown() === 'true true'); check('it tells the build of the site', await p.until("/^(Site build \\d+|Local site build) of \\d{4}-\\d\\d-\\d\\d(, commit [0-9a-f]{10})?\\.$/.test(document.getElementById('version').textContent)", 'the build')); const at = await place(); await p.shot('menu_open');
    check('and covers nothing of the map', await p.js("return innerWidth / 2 - state.x * state.zoom >= document.getElementById('panel').offsetWidth"));
    await p.js("document.getElementById('panel').scrollTop = 1e6"); check('the button covers nothing when the menu is scrolled', await p.js("const r = document.getElementById('toggle').getBoundingClientRect(), h = document.querySelector('h1').getBoundingClientRect(); return h.top <= r.top && h.bottom >= r.bottom"));
    await p.click('#toggle'); check('the button closes it', await shown() === 'false false'); check('and stays in its place', await place() === at); await p.shot('menu_closed'); await p.js("document.getElementById('toggle').focus()"); await p.key('Enter'); check('the keyboard opens it', await shown() === 'true true'); await p.close();
  },
  async 'speed'({ open, check }) {
    const p = await open('#sierra/2', { width: 1920, height: 1080 }); await p.until('gl', 'WebGL');
    const card = await p.js("return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL || gl.RENDERER)"); console.log('  ' + card);
    if (/swiftshader|llvmpipe/i.test(card)) return p.close();     // says nothing without a video card, and drawing this view takes half a minute
    await drawn(p, [90, 108, 0.4]);
    const [first, drag, anim] = await p.js(`
      const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px), raf = () => new Promise(r => requestAnimationFrame(r)), mid = a => a.sort((p, q) => p - q)[a.length >> 1];
      const animated = state.anim; state.anim = false; version++; let t = performance.now(); do { draw(); sync(); } while (!canvas.dataset.idle); const first = performance.now() - t;
      const drag = []; for (let i = 0; i < 60; i++) { state.x += 8; t = performance.now(); draw(); sync(); drag.push(performance.now() - t); await raf(); }
      state.anim = animated; const anim = []; if (typeof drawLevel === 'function') for (let i = 0; i < 60; i++) { t = performance.now(); draw(); sync(); anim.push(performance.now() - t); await raf(); }
      return [first, mid(drag), anim.length ? Math.max(...anim) : 0]`);
    console.log(`  first full view ${first.toFixed(0)} ms, a frame of dragging ${drag.toFixed(1)} ms, the slowest frame with animations ${anim.toFixed(1)} ms`); check('dragging keeps 60 frames per second', drag < 16, drag); await p.close();
  },
  async 'pipes and light'({ open, check }) {
    const p = await loaded(open, '#sierra/3', { at: [131, 124, 1] }), sum = () => p.js('draw(); while (!canvas.dataset.idle) draw(); const b = new Uint8Array(600 * 400 * 4); gl.readPixels(500, 200, 600, 400, gl.RGBA, gl.UNSIGNED_BYTE, b); let s = 0; for (let i = 0; i < b.length; i++) s = (s * 31 + b[i]) | 0; return s');
    await p.js('state.anim = false'); const game = await sum();
    await p.click('[data-all="2"]'); const all = await sum(); check('all pipes are shown', all !== game); await p.click('[data-all="0"]'); check('pipes are hidden', ![game, all].includes(await sum()));
    await p.click('[data-all="1"]'); check('back to the look of the game', await sum() === game);
    for (const id of [1, 2, 3, 4]) { await p.click(`[name=net${id}][aria-label$="hide"]`); check(`row ${id} hides its things`, await p.js(`return state.modes.join() === [0, 1, 1, 1, 1].with(${id}, 0).join()`)); await p.click(`[name=net${id}][aria-label$="in game"]`); }
    const wrong = await p.js(`const right = t => /^.obj.(structure.cable|machinery.power.terminal)/.test(t) ? 1 : /^.obj.structure.disposalpipe/.test(t) ? 8 : /\\/(supply|scrubbers)\\b/.test(t) ? 2 : 4, bad = new Set(), seen = new Set(); for (const l of map.levels) for (let i = 0; i < l.atoms.length; i += 6) { const net = l.atoms[i + 5] >> 4, t = map.types[l.atoms[i + 3]]; if (net && !(l.atoms[i + 5] & 8)) { seen.add(net); if (right(t) !== net) bad.add(net + t); } } return seen.size === 4 ? [...bad] : ['groups ' + [...seen]]`);
    check('every pipe is in its row', !wrong.length, wrong.join(' ')); check('and the look of the game is back', await sum() === game);
    await p.click('#dim'); check('the rest of the map gets dark', await p.js('return state.dim') && await sum() !== game); await p.click('#dim'); check('and light again', await sum() === game);
    await p.click('#light'); check('the light turns off', await sum() !== game); await p.click('#light'); check('and on again', await sum() === game); await p.close();
  },
  async 'a reload brings back the usual look'({ open, check }) {
    const look = p => p.js(`const { map, level, x, y, zoom, light, lamps, dim, zones, anim, modes } = state; return JSON.stringify({ map, level, x, y, zoom, light, lamps, dim, zones, anim, modes, inputs: [...document.querySelectorAll('#panel input')].map(e => /checkbox|radio/.test(e.type) ? e.checked : e.value) })`);
    const p = await open('#sierra/3'); await p.until("typeof map !== 'undefined' && map && atlas", 'the map'); await p.idle(); const usual = await look(p);
    for (const b of ['#lamps', '#light', '#anim', '#zones', '[data-all="2"]', '#dim']) await p.click(b); await p.click('#search'); await p.type('sleeper'); await p.click('#results button'); await p.idle();
    const now = JSON.parse(await look(p)), was = JSON.parse(usual), same = ['x', 'y', 'zoom', 'light', 'lamps', 'dim', 'zones', 'anim', 'modes', 'inputs'].filter(k => JSON.stringify(now[k]) === JSON.stringify(was[k])); check('everything is changed', !same.length, same.join());
    await p.click('#levels button:nth-child(3)'); await p.idle(); const hash = await p.js('return location.hash'); check('the address has only the map and the deck', hash === '#sierra/3', hash);
    await reload(p); const after = await look(p); check('the same deck with the usual look', after === usual, `${after} ${usual}`); await p.close();
    for (const [hash, want] of [['', '#sierra/2'], ['#sierra/9', '#sierra/2'], ['#nothing/1', '#sierra/2'], ['#verne/1', '#verne/1'], ['#sierra/3/131/124/1/00222200', '#sierra/3']]) {
      const p = await open(hash); await p.until("typeof map !== 'undefined' && map && atlas", 'the map'); await p.idle(); const got = await p.js('return location.hash'); check(`${hash || 'no address'} opens ${want}`, got === want && await p.js('return state.light && state.lamps && state.modes.join() === "0,1,1,1,1"'), got); await p.close();
    }
  },
  async 'joined pipes'({ open, check }) {
    // between the tiles 120, 121 and 122 the game draws the ends of this cyan pipe as going under the floor
    const p = await loaded(open, '#sierra/3', { at: [121.5, 132.5, 1] }); await p.click('#light'); await p.click('[data-all="2"]'); await p.js('state.anim = false');
    const gaps = await p.js(`draw(); while (!canvas.dataset.idle) draw(); const out = []; for (const x of [121, 122]) {
      const left = Math.round(canvas.width / 2 + (x - 121.5) * TILE), low = Math.round(canvas.height / 2 - TILE / 2), b = new Uint8Array(12 * TILE * 4); gl.readPixels(left - 6, low, 12, TILE, gl.RGBA, gl.UNSIGNED_BYTE, b);
      let best = 0; for (let y = 0; y < TILE; y++) { let n = 0; for (let k = 0; k < 12; k++) { const at = (y * 12 + k) * 4; n += b[at] < 60 && b[at + 1] > 110 && b[at + 2] > 110; } best = Math.max(best, n); } out.push(12 - best); } return out`);
    check('a pipe under the floor has no gaps', gaps.join() === '0,0', gaps); await p.shot('pipes'); await p.close();
  },
  async 'machines on the pipes'({ open, check }) {
    const p = await loaded(open, '#sierra/3', { at: [132, 128, 1] });
    const kinds = await p.js(`const out = {}; for (const l of map.levels) for (let i = 0; i < l.atoms.length; i += 6) { const t = map.types[l.atoms[i + 3]], f = l.atoms[i + 5]; if (f & 3 || !/^.obj.machinery.(atmospherics|meter)/.test(t) || /atmospherics.pipe/.test(t)) continue;
      const k = t.split('/').slice(3, 6).filter(s => s !== 'atmospherics').slice(0, 2).join(' '), o = out[k] ||= { n: 0, rows: {}, joined: 0 }, now = map.looks[l.atoms[i + 2]].length, whole = map.looks[l.whole.get(i) ?? l.atoms[i + 2]].length; o.n++; o.rows[f >> 4] = (o.rows[f >> 4] || 0) + 1; if (whole > now) o.joined++; } return out`);
    console.log('  ' + Object.entries(kinds).map(([k, o]) => `${k} ${JSON.stringify(o.rows)}`).join(', '));
    check('every machine is in a row', Object.values(kinds).every(o => !o.rows[0]) && ['binary pump', 'omni filter', 'omni mixer', 'portables_connector', 'valve', 'meter', 'unary vent_pump', 'unary vent_scrubber'].every(k => Object.keys(kinds).some(n => n.startsWith(k))), Object.keys(kinds).join(', '));
    // an airlock has its vents on other pipes, so only the usual ones are counted
    const vents = await p.js(`const out = {}; for (const l of map.levels) for (let i = 0; i < l.atoms.length; i += 6) { const k = map.types[l.atoms[i + 3]].match(/(vent_pump|vent_scrubber).on$/)?.[1], f = l.atoms[i + 5]; if (!k || f & 3) continue;
      const o = out[k] ||= { n: 0, air: 0, joined: 0 }; o.n++; if (f >> 4 === 2) o.air++; if (map.looks[l.whole.get(i) ?? l.atoms[i + 2]].length > map.looks[l.atoms[i + 2]].length) o.joined++; } return out`);
    for (const [k, o] of Object.entries(vents)) check(`${k}: in the row of supply and scrubbers, with a connection`, o.n > 100 && o.air > o.n * 0.9 && o.joined > o.n * 0.9, JSON.stringify(o));
    // the row shows and hides the vents with their pipes, the other rows leave them alone; only vents that nothing stands on
    const looks = await p.js(`state.anim = state.light = false; openLevel(1, false); state.zoom = 1; const l = level, spots = []; for (let i = 0; i < l.atoms.length; i += 6) if (/vent_pump.on$/.test(map.types[l.atoms[i + 3]]) && l.atoms[i + 5] >> 4 === 2 && !(l.atoms[i + 5] & 3) && l.tiles.get(l.atoms[i + 1] * 1000 + l.atoms[i]).every(k => k === i || /^.(turf|obj.(floor_)?decal)/.test(map.types[l.atoms[k + 3]]) || l.atoms[k + 5] & 1)) spots.push([l.atoms[i], l.atoms[i + 1]]);
      const look = (x, y, air, other) => { state.modes = [0, 1, air, other, 1]; state.x = (x - l.box[0] + .5) * TILE; state.y = (y - l.box[1] + .5) * TILE; version++; do draw(); while (!canvas.dataset.idle); const b = new Uint8Array(TILE * TILE * 4); gl.readPixels((canvas.width - TILE) >> 1, (canvas.height - TILE) >> 1, TILE, TILE, gl.RGBA, gl.UNSIGNED_BYTE, b); return b.join(); };
      const n = { all: 0, shown: 0, hidden: 0, touched: 0 }; for (const [x, y] of spots.slice(0, 12)) { const game = look(x, y, 1, 1); n.all++; n.shown += look(x, y, 2, 1) !== game; n.hidden += look(x, y, 0, 1) !== game; n.touched += look(x, y, 1, 0) !== game; } return n`);
    check('the row shows and hides its vents, other pipes do not touch them', looks.all === 12 && looks.shown === 12 && looks.hidden === 12 && !looks.touched, JSON.stringify(looks)); await p.close();
  },
  async 'lamps'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [75, 112, 1] });
    const sum = () => p.js('state.anim = false; draw(); while (!canvas.dataset.idle) draw(); const b = new Uint8Array(600 * 600 * 4); gl.readPixels(500, 100, 600, 600, gl.RGBA, gl.UNSIGNED_BYTE, b); let s = 0; for (let i = 0; i < b.length; i++) if (i % 4 < 3) s += b[i]; return s / b.length');
    check('all lamps are on at first', await p.js("return state.lamps && document.getElementById('lamps').checked")); const on = await sum(); await p.shot('lamps_on');
    await p.click('#lamps'); const off = await sum(); await p.shot('lamps_off'); check('the light goes down with the lamps', off < on * 0.8, `${on} ${off}`); check('lamps look different', await p.js('return level.swap.length > 50'));
    await p.click('#lamps'); check('back on', Math.abs(await sum() - on) < 0.01); await p.click('#light'); check('without the light the switch does nothing and is off', await p.js("return document.getElementById('lamps').disabled")); await p.click('#light');
    const dark = await p.js(`let n = 0; for (const l of map.levels) for (let i = 0; i < l.atoms.length; i += 6) if (/^\\/obj\\/machinery\\/light(\\/|$)/.test(map.types[l.atoms[i + 3]]) && !map.looks[l.atoms[i + 2]].some(k => map.order[map.prims[k * 7 + 5]][0] === PLANE_LAMPS)) n++; return n`);
    check('every lamp of the Sierra is on', dark === 0, dark); await p.close();
  },
  async 'space around the ship'({ open, check }) {
    const p = await loaded(open, '#sierra/1', { width: 1600, height: 1000 }); await p.js("state.anim = false; document.body.classList.add('closed')");
    // dim: how the game shows the space over the decks below
    const r = await p.js(`const px = () => { const b = new Uint8Array(canvas.width * canvas.height * 4); gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; }, other = (a, b) => a.reduce((n, v, i) => n + (v !== b[i]), 0);
      const sky = (lit, whole) => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); drawSky(level, 800, 500, 1, 0, 0, 1, state.zoom * TILE, state.x / TILE, state.y / TILE, lit, whole); return px(); };
      const decks = []; for (const i of [0, 1, 2]) { openLevel(i, true); do draw(); while (!canvas.dataset.idle);
        const rooms = [...level.area].filter(([, n]) => map.text[n].trim() !== 'Space').length, flat = sky(false, false), even = sky(true, false), dim = other(sky(false, true), sky(true, true));
        const out = new Set(); even.forEach((v, k) => { if (v !== flat[k]) { const n = k >> 2, x = Math.floor((n % 1600 + .5 - 800) / state.zoom / TILE + state.x / TILE) + level.box[0], y = Math.floor((Math.floor(n / 1600) + .5 - 500) / state.zoom / TILE + state.y / TILE) + level.box[1]; if (map.text[level.area.get(y * 1000 + x)]?.trim() === 'Space') out.add(x + ',' + y); } });
        const real = drawSky, b = [...level.chunks.values()], look = () => { drawSky = () => {}; version++; do draw(); while (!canvas.dataset.idle); drawSky = real; return px(); }, ship = look(), lists = b.map(c => c.list);
        b.forEach(c => { c.list = c.list.filter(k => !(level.atoms[k + 5] & 4)); }); const light = look(); b.forEach((c, k) => { c.list = lists[k]; }); version++;
        // bare: nothing but open space, a copy with colours is a thing of the decks below
        let traces = 0; const bare = new Set([...level.area].filter(([key, n]) => map.text[n].trim() === 'Space' && (level.tiles.get(key) || [0]).every(k => /open.space$|openspace.(multiplier|mimic)$/.test(map.types[level.atoms[k + 3]]) && !(/mimic$/.test(map.types[level.atoms[k + 3]]) && map.looks[level.atoms[k + 2]].some(q => map.colors[map.prims[q * 7 + 4]][0])))).map(([key]) => key)); do draw(); while (!canvas.dataset.idle);
        for (const c of b) { if (!c.tex) continue; const n = c.n * TILE, k = TILE, d = new Uint8Array(n * n * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, glx.chunkFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c.tex, 0); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = (y * n + x) * 4; if (d[q + 3] && d[q + 3] < 255 && !(d[q] | d[q + 1] | d[q + 2]) && bare.has((c.oy + Math.floor(y / k) + level.box[1]) * 1000 + c.ox + Math.floor(x / k) + level.box[0])) traces++; } }
        decks.push({ deck: i + 1, bare: bare.size, traces, rooms, dim, out: [...out].slice(0, 4), shade: other(ship, light) }); } return decks`);
    check('the space around the ship is even', r.every(d => !d.out.length && d.bare > 100 && !d.traces), JSON.stringify(r)); check('in the walk it is as in the game', r.every(d => d.dim > 1000), JSON.stringify(r)); check('the decks below stay dimmed', r.every(d => d.shade > 1000), JSON.stringify(r)); await p.shot('space'); await p.close();
  },
  async 'zones'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [78, 96, 0.6] }), names = () => p.js("return [...document.querySelectorAll('#names span:not([hidden])')].map(e => e.textContent.replace(/[\\n\u00a0]/g, ' '))");
    const pixel = "draw(); const b = new Uint8Array(4); gl.readPixels(900, 400, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); return b.join()"; await p.js('state.anim = false'); const plain = await p.js(pixel);
    check('zones are off at first', !(await names()).length); await p.click('#zones'); await p.idle(); const seen = await names(); check('names of the zones are on the map', seen.includes('Living - Dormitory') && seen.length > 10, seen.join('; ')); check('zones have a colour', await p.js(pixel) !== plain); await p.shot('zones');
    await p.go('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 800, y: 400 }); check('the corner tells the zone', /^\d+, \d+ · \S/.test(await p.js("return document.getElementById('coords').textContent")));
    check('zones that touch have different colours', await p.js(`return index.length && map.levels.every(l => { const z = zonesOf(map, l), W = l.w, d = new Uint8Array(W * l.h * 4), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, z.tex, 0); gl.readPixels(0, 0, W, l.h, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
      let bad = 0; for (let i = 0; i < W * l.h; i++) for (const j of [(i + 1) % W ? i + 1 : i, i + W]) if (j < W * l.h && d[i * 4 + 3] && d[j * 4 + 3] && (d[i * 4] !== d[j * 4] || d[i * 4 + 1] !== d[j * 4 + 1]) && d[i * 4 + 2] === d[j * 4 + 2]) bad++; return !bad; })`));
    check('names stay inside of their zones', await p.js(`return map.levels.every(l => zonesOf(map, l).names.every(n => { const at = l.area.get((Math.floor(n.y) + l.box[1]) * 1000 + Math.floor(n.x) + l.box[0]); return at !== undefined && map.text[at].replace(/ /g, '').includes(n.text.replace(/[\\s\u00a0]/g, '')); }))`));
    // off: not in the middle of a rectangle, wide: sticks out of its zone at the zoom it appears at
    const [boxes, off, wide] = await p.js(`let n = 0; const off = [], wide = []; for (const l of map.levels) {
      const W = l.w, zone = new Uint16Array(W * l.h), numbers = new Map(); for (let i = 0; i < l.areas.length; i += 3) { const name = map.text[l.areas[i + 2]].trim(); if (name === 'Space') continue; if (!numbers.has(name)) numbers.set(name, numbers.size + 1); zone[(l.areas[i + 1] - l.box[1]) * W + l.areas[i] - l.box[0]] = numbers.get(name); }
      zoneParts(zone, W, l.h).forEach((q, i) => {
        const at = zonesOf(map, l).names[i], rows = at.text.split('\\n'), w = Math.max(...rows.map(r => ink.measureText(r).width)) / 2 / TILE / at.from, h = rows.length * NAME_LINE / 2 / TILE / at.from;
        if (q.tiles.every(t => t)) { n++; if (Math.abs(at.x - q.x0 - q.w / 2) + Math.abs(at.y - q.y0 - q.h / 2) > 0.01) off.push(at.text); }
        for (let y = Math.floor(at.y - h); y < at.y + h; y++) for (let x = Math.floor(at.x - w); x < at.x + w; x++) if (zone[y * W + x] !== q.n) return wide.push(at.text);
      }); } return [n, off, wide]`);
    check('names are in the middle', boxes > 100 && !off.length, off.slice(0, 5).join('; ')); check('and fit into their zones', !wide.length, wide.slice(0, 5).join('; '));
    await p.click('#levels button:nth-child(4)'); await p.idle(); check('other decks have zones too', (await names()).length > 5);
    await p.click('#walk'); await p.until('walking', 'walking'); await p.idle(); check('names are hidden in the walk, the corner tells the zone', !(await names()).length && / · /.test(await p.js("return document.getElementById('coords').textContent"))); await p.key('Escape'); await p.idle();
    await p.click('#zones'); await p.idle(); check('zones turn off', !(await names()).length); await p.js("openMap(index.find(m => m.group === 'away').id)"); await p.until('level', 'an away site'); await p.close();
  },
  async 'animations move and stop'({ open, check, wait }) {
    const p = await loaded(open, '#sierra/2', { at: [90, 108, 1] });
    await p.js('window.again = 0; const f = drawChunk; drawChunk = (...a) => { again++; f(...a); }'); check('animated chunks are drawn again', await p.until('again > 5', 'animated chunks'));
    await p.js("document.getElementById('anim').scrollIntoView()"); await p.click('#anim'); await wait(200); await p.idle();
    const still = await p.js('let n = 0; const f = drawChunk; drawChunk = (...a) => { n++; f(...a); }; await new Promise(r => setTimeout(r, 800)); return n'); check('nothing moves with animation off', still === 0, still); await p.close();
    const calm = await open(''); await calm.go('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await reload(calm);
    check('less motion in the system turns animation off', await calm.js("return !state.anim && !document.getElementById('anim').checked")); await calm.close();
  },
  async 'search with the mouse and the keyboard'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [90, 108, 1] });
    await p.click('#search'); await p.type('sleeper'); check('there are results', await p.js("return document.querySelectorAll('#results button').length > 0"));
    await p.click('#results button'); await p.idle(); const first = await p.js(stop);
    check('the view goes to the thing', await p.js(`const [i, x, y] = found.stops[found.at]; return i === state.level && level.tiles.get(y * 1000 + x).some(i => /sleeper/i.test(map.text[level.atoms[i + 4]] + map.types[level.atoms[i + 3]]))`)); check('found things are framed', await p.js("return document.querySelectorAll('#finds i').length > 0"));
    await p.shot('search'); await p.click('#results button'); await p.idle(); check('the second click goes on', JSON.stringify(await p.js(stop)) !== JSON.stringify(first)); check('the place is marked', await p.js("return !document.getElementById('mark').hidden"));
    await p.js("document.getElementById('search').value = ''; document.getElementById('search').focus()"); await p.type('Bridge - Entrance'); await p.key('Enter'); await p.idle();
    check('Enter opens the first result, an area', await p.js("const [, x, y] = found.stops[found.at]; return /Bridge - Entrance/.test(map.text[level.area.get(y * 1000 + x)])"));
    await p.key('Tab'); check('Tab reaches the results', await p.js("return !!document.activeElement.closest('#results')")); await p.js("document.getElementById('search').value = 'qqqq'; fillSearch()"); check('no results are explained', await p.js("return document.getElementById('found').textContent.length > 0")); await p.idle(); check('and the mark goes away', await p.js("return document.getElementById('mark').hidden")); await p.close();
  },
  async 'scaling and the size of the walking view'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [75, 112, 1] });
    // nearest neighbour makes no new colours
    const read = "const colours = (x, y, w, h) => { const b = new Uint32Array(w * h); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(b.buffer)); return new Set(b.map(v => v & 0xffffff)); }, extra = (a, b) => [...a].filter(v => !b.has(v)).length;";
    const map = await p.js(read + "state.anim = false; drawSky = () => {}; const at = z => { state.zoom = z; redraw(); do draw(); while (!canvas.dataset.idle); return z === 1 ? colours(0, 0, canvas.width, canvas.height) : colours((canvas.width >> 1) - 200, (canvas.height >> 1) - 200, 400, 400); }, one = at(1); return [one.size, extra(at(1.6), one), extra(at(2.7), one)]");
    check('the map is scaled by the nearest neighbour', map[0] > 500 && !map[1] && !map[2], map); await p.close();
    const w = await loaded(open, '#sierra/2', { at: [90, 108, 1] }); await w.click('#walk'); await w.until('walking', 'walking'); await w.idle();
    const [size, wide, high, more] = await w.js(read + "state.anim = false; draw(); const b = walking.box, W = Math.floor(b.tile * 19), H = Math.floor(b.tile * 15), shown = colours(Math.round(b.x - W / 2) + 2, Math.round(b.y - H / 2) + 2, W - 4, H - 4); gl.bindFramebuffer(gl.FRAMEBUFFER, glx.view.fbo); const own = colours(0, 0, 608, 480); gl.bindFramebuffer(gl.FRAMEBUFFER, null); const n = 2 * SIGHT + 1, seen = [...walking.sight.keys()].filter(i => walking.sight[i]); return [own.size, Math.max(...seen.map(i => Math.abs(i % n - SIGHT))), Math.max(...seen.map(i => Math.abs(Math.floor(i / n) - SIGHT))), extra(shown, own)]");
    check('and so is the walk', size > 300 && !more, [size, more]); check('the walk shows more to the sides than up and down', wide === 10 && high <= 8, [wide, high]); await w.shot('walk_wide'); await w.close();
  },
  async 'walk with keys'({ open, check, wait }) {
    const p = await loaded(open, '#sierra/2', { at: [88, 104, 1] });
    await p.click('#walk'); await p.until('walking', 'walking'); await p.idle();
    const a = await p.js(place); await p.key('d', 'KeyD', { hold: () => stepped(p, a) }); await p.idle(); const b = await p.js(place);
    check('the lit corridor is visible', await p.js('draw(); const b = new Uint8Array(200 * 200 * 4); gl.readPixels(700, 300, 200, 200, gl.RGBA, gl.UNSIGNED_BYTE, b); let n = 0; for (let i = 0; i < b.length; i += 4) n += b[i] + b[i + 1] + b[i + 2] > 60; return n > 4000'));
    check('steps to the right', b[0] > a[0] && b[1] === a[1], JSON.stringify([a, b])); await p.idle(); await p.shot('walk');
    const [w] = await tiles(p, '(i, x, y, w) => i === 1 && canStand(map.levels[i], x, y) && walkAt(map.levels[i], x, y + 1) & W_BLOCKED && !(w >> 8)'); await putAt(p, ...w); await p.key('ArrowUp', 'ArrowUp', { hold: 300 }); await wait(250);
    check('a wall stops the walker', JSON.stringify(await p.js(place)) === JSON.stringify([w[1], w[2], w[0]]), await p.js(place));
    const [d] = await tiles(p, '(i, x, y, w) => i === 1 && w & W_DOOR && !(w >> 8) && !(w & W_BLOCKED) && canStand(map.levels[i], x - 1, y) && canStand(map.levels[i], x + 1, y) && !(walkAt(map.levels[i], x - 1, y) >> 8) && !(walkAt(map.levels[i], x + 1, y) >> 8)');
    await putAt(p, d[0], d[1] - 1, d[2]); await p.js('stepTo(4); stepTo(4)'); check('a door lets through', (await p.js(place))[0] === d[1] + 1, await p.js(place));
    check('a closed door hides what is behind it', await p.js(`moveTo(${d[0]}, ${d[1] - 1}, ${d[2]}, false); const n = 2 * SIGHT + 1; return !(walkAt(level, ${d[1]}, ${d[2]}) & W_OPAQUE) || !walking.sight[SIGHT * n + SIGHT + 2]`));
    await p.js('moveTo(2, walking.x, walking.y, false)'); check('the address follows the walker', await p.js("return location.hash === '#sierra/3'"));
    await p.key('Escape'); check('Esc ends the walk', await p.js('return !walking')); await p.close();
  },
  async 'change the deck and the map in the walk'({ open, check }) {
    const p = await loaded(open, '#sierra/4', { at: [80, 98, 1] }), press = async n => { await p.click(`#levels button:nth-child(${n})`); await p.idle(); };
    const same = () => p.js(`const look = () => { draw(); const b = new Uint8Array(600 * 600 * 4); gl.readPixels(500, 100, 600, 600, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; }, a = look(); version++; const b = look(); return a.every((v, i) => v === b[i]) && new Set(a).size > 20`);
    await p.js('state.anim = false'); await p.click('#walk'); await p.until('walking', 'walking'); await putAt(p, 3, 80, 98); await p.idle();
    await press(2); check('the walker goes to the deck and not into the locker there', (await p.js(place)).join() === '79,98,1', await p.js(place)); check('and sees it at once', await same()); await p.shot('walk_deck');
    for (const n of [1, 3, 4, 2]) { await press(n); check(`deck ${n}: the walker stands and sees it at once`, await p.js(`return state.level === ${n - 1} && canStand(level, walking.x, walking.y)`) && await same(), await p.js(place)); }
    const out = await p.js(`const out = []; map.levels.forEach((o, i) => map.levels.forEach((l, j) => { for (const k of o.area.keys()) { const x = k % 1000, y = (k - x) / 1000; if (i === j || (x + y) % 29 || !canStand(o, x, y) || inSpace(o, x, y)) continue; moveTo(i, x, y, false); switchLevel(j); if (inSpace(level, walking.x, walking.y)) out.push([x, y, i, j]); } })); return out`); check('from a room to a room', !out.length, out.slice(0, 5).join(' '));
    await p.js("openMap('verne')"); await p.until("level && state.map === 'verne'", 'another map'); await p.idle(); check('another map ends the walk', await p.js("return !walking && !document.body.classList.contains('walking')")); await p.close();
  },
  async 'walk between decks'({ open, check, site }) {
    const [index] = JSON.parse('[' + readFileSync(join(site, 'maps.js'), 'utf8').slice(13, -3) + ']');
    for (const m of index.filter(m => m.id === 'sierra' || (m.levels.length > 1 && ['farfleet', 'hand', 'verne'].includes(m.id)))) {
      const p = await loaded(open, '#' + m.id), stairs = await tiles(p, '(i, x, y, w) => w & W_STAIRS && above(i) >= 0'), ladders = await tiles(p, '(i, x, y, w) => w & W_LADDER && above(i) >= 0 && walkAt(map.levels[above(i)], x, y) & W_LADDER');
      let up = 0, down = 0;
      for (const [i, x, y] of stairs) {
        await putAt(p, i, x, y); const dir = await p.js(`return walkAt(level, ${x}, ${y}) >> 12`); if (await p.js(`return stepTo(${dir})`) && (await p.js(place))[2] === i - 1) up++;
        if (await p.js(`return stepTo(BACK[${dir}])`) && (await p.js(place))[2] === i) down++;
      }
      check(`${m.id}: stairs lead up`, up === stairs.length, `${up} of ${stairs.length}`); check(`${m.id}: and down again`, down === stairs.length, `${down} of ${stairs.length}`);
      let climbs = 0; for (const [i, x, y] of ladders) { await putAt(p, i, x, y); await p.js('climb(true)'); if ((await p.js(place))[2] === i - 1) climbs++; await p.js('climb(false)'); }
      check(`${m.id}: ladders`, climbs === ladders.length, `${climbs} of ${ladders.length}`); console.log(`  ${m.id}: stairs ${stairs.length}, ladders ${ladders.length}`);
      if (ladders.length) {
        const [i, x, y] = ladders[0]; await putAt(p, i, x, y); await p.click('#climbup'); const up = (await p.js(place))[2]; await p.key('PageDown'); const down = (await p.js(place))[2];
        check(`${m.id}: the ladder button and PageDown`, up === i - 1 && down === i, `${i} ${up} ${down}`);
      }
      if (stairs.length + ladders.length) { const [i, x, y] = stairs[0] || ladders[0]; await putAt(p, i, x, y); await p.idle(); await p.shot('walk_' + m.id); } await p.close();
    }
  },
  async 'phone'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [88, 104, 1], width: 390, height: 844, phone: true });
    check('the menu is closed at first', await p.js("return document.body.classList.contains('closed')")); await p.click('#toggle'); await p.click('#search'); await p.type('chapel'); await p.shot('phone_search');
    await p.click('#results button'); await p.idle(); check('a found place opens and the panel closes', await p.js("return !!found && document.body.classList.contains('closed')")); await p.shot('phone_found');
    await p.click('#toggle'); await p.click('#walk'); await p.until('walking', 'walking'); await putAt(p, 1, 88, 104); await p.idle(); const a = await p.js(place);
    await p.go('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 330, y: 422 }] }); await stepped(p, a); await p.go('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.idle();
    const b = await p.js(place); check('a finger leads the walker', b[0] !== a[0] || b[1] !== a[1], JSON.stringify([a, b])); await p.idle(); await p.shot('phone_walk');
    check('nothing is wider than the screen', await p.js('return document.documentElement.scrollWidth <= innerWidth')); await p.close();
  },
  async 'a new address in an open page'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [90, 108, 1] }), go = async hash => { await p.js(`location.hash = '${hash}'`); await p.until(`location.hash !== '${hash}' || state.map + '/' + (state.level + 1) === '${hash.slice(1)}'`, hash); await p.until('level', 'the map'); await p.idle(); return p.js("return state.map + '/' + (state.level + 1) + location.hash"); };
    const x = await p.js('return state.x / TILE + level.box[0]');
    check('another deck', await go('#sierra/3') === 'sierra/3#sierra/3'); check('at the same place', Math.abs(await p.js('return state.x / TILE + level.box[0]') - x) < 0.01);
    check('another map', await go('#verne/1') === 'verne/1#verne/1'); check('a wrong address changes nothing', await go('#nothing/1') === 'verne/1#verne/1');
    await p.js('history.go(-2)'); await p.until("state.map === 'sierra' && level", 'the map before'); await p.idle(); check('the button Back works', await p.js('return state.level') === 2); await p.close();
  },
  async 'maps changed faster than they load'({ open, check }) {
    const p = await loaded(open, '#sierra/2'); await p.js("openMap('verne'); openMap('hand'); openMap('verne')"); await p.until("level && maps.has('hand')", 'both maps'); await p.idle();
    check('a map is asked for once', await p.js("return document.querySelectorAll('script[src*=verne]').length") === 1); check('the shown map is the kept one', await p.js("return state.map === 'verne' && map === maps.get('verne')"));
    await p.js('window.shown = level.lightTex'); await p.click('#lamps'); check('the switch of the lamps works on it', await p.js('return level.lightTex !== shown')); await p.close();
  },
  async 'the site is updated while it is open'({ open, check, site, replaced, wait }) {
    const read = f => readFileSync(join(site, f), 'utf8'), [, old] = JSON.parse('[' + read('maps.js').slice(13, -3) + ']');
    const update = (...files) => { for (const f of files) replaced.set(f, f === 'index.html' ? read(f).replace(/\?v=\w+/g, '?v=new') : read(f).replaceAll(`"${old}"`, '"new"')); };
    const address = p => p.js('return location.hash'), text = p => p.js("return document.getElementById('message').textContent"), shown = p => p.js('return [build, atlas.meta.build, map.build].join()');
    try {
      const p = await loaded(open, '#sierra/2'); check('every file has a version', await p.js("return [...document.querySelectorAll('script[src], link[rel=stylesheet]')].every(e => /\\?v=\\w+$/.test(e.src || e.href))"));
      // a map comes before the rest of its build: one reload, then a message
      await p.go('Network.clearBrowserCache'); update('maps/verne.js'); await p.js("window.old = true; openMap('verne')"); await p.until("!window.old && /updated/.test(document.getElementById('message')?.textContent)", 'the message');
      await p.js('window.old = true'); await wait(1500); check('the page does not reload forever', await p.js('return !!window.old') && /updated/.test(await text(p))); check('wrong pictures are not shown', await p.js('return !level')); check('the address has the new map', /^#verne\//.test(await address(p)), await address(p));
      update('index.html', 'maps.js', 'atlas.js', 'walker.js'); await reload(p); check('a reload brings the new build', await shown(p) === 'new,new,new', await shown(p)); await p.close();
      // the whole build is there: the open page takes it by itself
      replaced.clear(); const q = await open('#sierra/2'); await q.go('Network.clearBrowserCache'); await reload(q); check('the old build again', await shown(q) === [old, old, old].join(), await shown(q));
      update('index.html', 'maps.js', 'atlas.js', 'walker.js', 'maps/hand.js', 'maps/sierra.js'); await q.js("window.old = true; openMap('hand')"); await q.until("!window.old && typeof map !== 'undefined' && map && atlas", 'the new build'); await q.idle();
      check('the page goes over to the new build', await shown(q) === 'new,new,new', await shown(q)); check('and to the chosen map', await q.js("return state.map === 'hand'")); await q.go('Network.clearBrowserCache'); await q.close();
    } finally { replaced.clear(); }
  },
  async 'the browser takes the video memory away'({ open, check }) {
    const p = await loaded(open, '#sierra/2', { at: [90, 108, 1] }), look = () => p.js('do draw(); while (!canvas.dataset.idle); const b = new Uint8Array(600 * 600 * 4); gl.readPixels(500, 100, 600, 600, gl.RGBA, gl.UNSIGNED_BYTE, b); let s = 0; for (let i = 0; i < b.length; i++) s = (s * 31 + b[i]) | 0; return s');
    const lose = async () => { await p.js("window.lost = gl.getExtension('WEBGL_lose_context'); lost.loseContext()"); await p.until("document.getElementById('message').textContent", 'the message'); check('it is explained', await p.js("return gl.isContextLost() && /reload the page/.test(document.getElementById('message').textContent)")); await p.js('redraw(); lost.restoreContext()'); await p.until('!gl.isContextLost()', 'the context'); await p.idle(); };
    await p.until('glx.skyTex && walker', 'space'); await p.js('state.anim = false'); await p.click('#zones'); await p.idle(); const map = await look(); await lose(); check('the map comes back the same', await look() === map);
    await p.click('#zones'); await p.click('#lamps'); await p.idle(); const off = await look(); await lose(); check('with the lamps off too', off !== map && await look() === off);
    await p.click('#walk'); await p.until('walking', 'walking'); await p.idle(); const walk = await look(); await lose(); check('and in the walk', await look() === walk && await p.js('return !!walking')); await p.close();
  },
  async 'a phone keeps less in the video memory'({ open, check }) {
    const kept = async options => { const p = await loaded(open, '#sierra/2', options), r = await p.js(`state.light = false; for (const i of [0, 2, 1]) { openLevel(i, true); do draw(); while (!canvas.dataset.idle); } return [live.size, level.chunks.size, [...level.chunks.values()].filter(b => b.version === version).length]`); await p.close(); return r; };
    const phone = await kept({ width: 390, height: 844, phone: true }), wide = await kept(); check('about one deck on a phone', phone[0] <= Math.max(80, phone[1]), phone); check('more on a computer', wide[0] > 150 && wide[0] <= 220, wide);
    check('the shown deck stays whole', phone[1] > 50 && phone[2] === phone[1] && wide[2] === wide[1], [phone, wide]);
  },
};
