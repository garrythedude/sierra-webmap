'use strict';
// Data, panel and input of the viewer. Drawing is in render.js, walking in walk.js, zones in zones.js.
// The numbers come from net_of() in build.py
const NETS = [
  [1, 'Cables', '#3fb950'], [2, 'Supply and scrubbers', 'linear-gradient(90deg,#3f62d8 50%,#d04545 50%)'], [3, 'Other pipes', '#b8c0ca'], [4, 'Disposal pipes', '#6a6b6d'],
];
const GROUPS = [['ship', 'Ship'], ['away', 'Away sites in rotation']];
const ZOOM_MIN = 0.04, ZOOM_MAX = 8, ANIM_ZOOM = 0.3, SEARCH_MAX = 60;
const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const state = { map: null, level: 0, x: 0, y: 0, zoom: 1, light: true, lamps: true, dim: false, zones: false, anim: !calm.matches, modes: [0, 1, 1, 1, 1] };
const maps = new Map(), waiting = new Map(), live = new Set();
let index = [], build = '', map = null, level = null, hover = null, version = 0, frameAsked = false, found = null, skyMoves = true;

// ---------------------------------------------------------------- Data
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function picture(url, done, failed) { const img = new Image(); img.onload = () => done(img); img.onerror = failed; img.src = url; }
window.WEBMAP = {
  index(list, id) { index = list; build = id; start(); },
  atlas(meta, url) { if (fits(meta)) picture(url, img => { setAtlas(meta, img); ready(); }, () => message('Could not read the pictures of the map (atlas.js).')); },
  sky(url) { picture(url, img => { setSky(img); redraw(); }); },
  about(a) {
    const commit = (repo, hash) => [', commit ', el('a', { href: `https://github.com/${repo}/commit/${hash}`, textContent: hash.slice(0, 10) })];
    $('about').replaceChildren(...commit('SierraBay/SierraBay12', a.commit), ` of ${a.date}`);
    $('version').replaceChildren(a.run ? `Site build ${a.run}` : 'Local site build', ` of ${a.built}`, ...(a.site ? commit('garrythedude/sierra-webmap', a.site) : []), '.');
  },
  walker(data) { if (fits(data)) setWalker(data); },
  map(id, data) {
    const done = waiting.get(id); waiting.delete(id); if (!fits(data)) return;
    prepare(data); maps.set(id, data); if (done) done();
  },
};
/** Maps have only the numbers of sprites in the atlas, so with files of two builds everything gets a wrong picture. They meet when the site is updated while it is open or partly in the cache. */
function fits(data) {
  if (data.build === build) return true;
  let again = true;
  try { again = sessionStorage.getItem('reloaded') === build; sessionStorage.setItem('reloaded', build); } catch { /* without it the page could reload forever */ }
  if (again) message('The site has just been updated. Reload the page in a few minutes.'); else { showAddress(); location.reload(); }
  return false;
}
function prepareLook(m) {
  // the palette gets one more row: the flat shade of the deck below for the view without light
  const n = m.colors.length, pal = new Float32Array((n + 1) * 20);
  m.colors.forEach((c, i) => pal.set(c, i * 20));
  pal[n * 20 + 19] = 0.2; m.shade = n;
  m.palette = texture(gl.NEAREST, 5, n + 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, pal);
  const ranks = m.order.map((o, i) => i).sort((a, b) => m.order[a][0] - m.order[b][0] || m.order[a][1] - m.order[b][1]);
  m.rank = new Int32Array(ranks.length); ranks.forEach((o, r) => { m.rank[o] = r; });
}
function prepare(m) {
  // the shade of a deck two or more floors below has no flag of a shade
  const copy = m.types.map(t => t.startsWith('/atom/movable/openspace/')), black = m.looks.map(l => { const c = l.length && m.colors[m.prims[l[0] * 7 + 4]]; return !!c && c[15] + c[19] < 1 && c.every((v, i) => i % 4 === 3 || !v); });
  m.isShade = (type, look) => copy[type] && black[look];
  for (const l of m.levels) {
    const [x0, y0, x1, y1] = l.box, w = x1 - x0 + 1, h = y1 - y0 + 1;
    l.w = w; l.h = h; l.chunks = new Map(); l.tiles = new Map(); l.area = new Map();
    const full = l.full = bytes(l.full);
    l.walk = new Uint16Array(bytes(l.walk).buffer);
    for (let i = 0; i < l.areas.length; i += 3) l.area.set(l.areas[i + 1] * 1000 + l.areas[i], l.areas[i + 2]);
    const a = l.atoms, swap = l.swap || [];
    const whole = l.whole; l.whole = new Map(); for (let i = 0; i < whole.length; i += 2) l.whole.set(whole[i] * 6, whole[i + 1]);
    l.swap = []; for (let i = 0; i < swap.length; i += 2) l.swap.push([swap[i] * 6 + 2, a[swap[i] * 6 + 2], swap[i + 1]]);
    l.lamps = [l.light, l.lit || l.light].map(text => {
      const light = bytes(text), dark = light.reduce((s, v) => s + (v > 40), 0) < light.length * 0.02 && full.reduce((s, v) => s + v, 0) < w * h * 0.1;
      return { light, dark };
    });
    for (let i = 0; i < a.length; i += 6) {
      const x = a[i] - x0, y = a[i + 1] - y0, key = a[i + 1] * 1000 + a[i], t = l.tiles.get(key);
      if (t) t.push(i); else l.tiles.set(key, [i]);
      // a sprite can stick out of its tile, so chunks also take atoms from the tiles around them
      for (let cy = Math.floor((y - MARGIN) / CHUNK); cy <= Math.floor((y + MARGIN) / CHUNK); cy++)
        for (let cx = Math.floor((x - MARGIN) / CHUNK); cx <= Math.floor((x + MARGIN) / CHUNK); cx++) {
          const k = cy * 100 + cx; let b = l.chunks.get(k);
          if (!b) l.chunks.set(k, b = { cx, cy, ox: cx * CHUNK, oy: cy * CHUNK, n: CHUNK, list: [], anims: [], tex: null, version: -1 });
          b.list.push(i);
        }
    }
  }
  upload(m);
}
/** Everything of a map that is in the video memory. Called again when the browser has taken that memory away. */
function upload(m) {
  prepareLook(m);
  for (const l of m.levels) {
    l.fullTex = texture(gl.NEAREST, l.w, l.h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, l.full);
    l.lamps.forEach((lamp, on) => { setLamps(l, on); lamp.lightTex = texture(gl.LINEAR, l.w + 1, l.h + 1, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, lamp.light); lamp.skyTex = skyLight(m, l); });
    setLamps(l, state.lamps);
    l.zones = undefined; for (const b of l.chunks.values()) { b.tex = b.buffer = null; b.version = -1; }
  }
}

function setLamps(l, on) { for (const [i, ...looks] of l.swap) l.atoms[i] = looks[+on]; Object.assign(l, l.lamps[+on]); }

/** What dims the space on every tile: its light and the shade of the decks below. Four corners per tile. Alpha marks the tiles outside of the ship. */
function skyLight(m, l) {
  const W = l.w * 2, out = new Uint8Array(W * l.h * 2 * 4).fill(255);
  const corner = (x, y, k) => ((y * 2 + (k >> 1)) * W + x * 2 + (k & 1)) * 4;      // k: SW, SE, NW, NE
  for (const [key, name] of l.area) if (m.text[name].trim() !== 'Space') for (let k = 0; k < 4; k++) out[corner(key % 1000 - l.box[0], Math.floor(key / 1000) - l.box[1], k) + 3] = 0;
  for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (!l.full[y * l.w + x]) for (let k = 0; k < 4; k++) for (let c = 0; c < 3; c++) out[corner(x, y, k) + c] = l.light[((y + (k >> 1)) * (l.w + 1) + x + (k & 1)) * 3 + c];
  for (let i = 0; i < l.atoms.length; i += 6) for (const p of m.looks[l.atoms[i + 2]]) {
    if (m.order[m.prims[p * 7 + 5]][0] !== PLANE_SPACE - 2) continue;
    const f = m.colors[m.prims[p * 7 + 4]], x = l.atoms[i] - l.box[0], y = l.atoms[i + 1] - l.box[1], corners = m.prims[p * 7 + 6] === 4 && f[19] === 1, flat = 1 - f[15];
    if (!corners && (f[0] || flat === 0)) continue;     // the white tile itself
    for (let k = 0; k < 4; k++) for (let c = 0; c < 3; c++) out[corner(x, y, k) + c] *= Math.min(1, corners ? f[k * 4 + c] : flat);
  }
  return texture(gl.NEAREST, W, l.h * 2, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, out);
}

// ---------------------------------------------------------------- Frame
const clock = () => state.anim ? performance.now() / 100 : 0;
function drawLevel(l, x, y, scale, W, H) {
  const left = W / 2 - x * scale, bottom = H / 2 - y * scale, visible = [];
  for (const b of l.chunks.values()) {
    const x0 = Math.round(left + b.cx * SIZE * scale), x1 = Math.round(left + (b.cx + 1) * SIZE * scale), y0 = Math.round(bottom + b.cy * SIZE * scale), y1 = Math.round(bottom + (b.cy + 1) * SIZE * scale);
    if (x1 > 0 && x0 < W && y1 > 0 && y0 < H) visible.push({ b, x0, x1, y0, y1, d: Math.hypot((x0 + x1 - W) / 2, (y0 + y1 - H) / 2) });
  }
  const todo = visible.filter(v => v.b.version !== version).sort((p, q) => p.d - q.d), t0 = performance.now(); let missing = todo.length;
  for (const v of todo) {
    gather(v.b, map, l, state); drawChunk(v.b, map, l, state); v.b.version = version; live.delete(v.b); live.add(v.b); missing--;
    if (performance.now() - t0 > 12) break;
  }
  const moving = visible.filter(v => v.b.version === version && v.b.anims.length);
  for (const v of moving) if (v.b.frames !== framesOf(v.b)) drawChunk(v.b, map, l, state);
  for (const b of live) { if (live.size <= CACHE) break; if (visible.some(v => v.b === b)) continue; dropChunk(b); live.delete(b); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  return { visible, missing, moving: moving.length };
}
let animTimer = 0;
function draw() {
  frameAsked = false;
  if (!level || !atlas || gl.isContextLost()) return;
  const dpr = window.devicePixelRatio || 1, W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  if (walking) return drawWalk(W, H);
  const s = state.zoom * dpr, animate = state.anim && state.zoom >= ANIM_ZOOM;
  setFrames(animate ? clock() : 0);
  const r = drawLevel(level, state.x, state.y, s, W, H);
  drawSky(level, W / 2, H / 2, dpr, ...(skyMoves ? skyShift(level, state.x / TILE, state.y / TILE) : [0, 0]), state.dim ? 0.3 : 1, s * TILE, state.x / TILE, state.y / TILE, state.light, !skyMoves);
  showChunks(r.visible, W, H, s);
  const z = state.zones && zonesOf(map, level); if (z) drawZones(z, level, W / 2, H / 2, s * TILE, state.x / TILE, state.y / TILE, 1.5 * dpr);
  placeMarks();
  if (r.missing) redraw(); else {
    canvas.dataset.idle = version;
    clearTimeout(animTimer);
    if (animate && r.moving) animTimer = setTimeout(redraw, 50);
  }
}
function redraw() { if (!frameAsked) { frameAsked = true; delete canvas.dataset.idle; requestAnimationFrame(draw); } }
function rebake() { version++; redraw(); }

function placeMarks() {
  const px = TILE * state.zoom, side = Math.max(6, px), put = (el, x, y) => {
    el.style.width = el.style.height = side + 'px';
    el.style.transform = `translate(${canvas.clientWidth / 2 + ((x - level.box[0]) * TILE - state.x) * state.zoom + (px - side) / 2}px,${canvas.clientHeight / 2 - ((y - level.box[1] + 1) * TILE - state.y) * state.zoom + (px - side) / 2}px)`;
  };
  placeNames(state.zones && !walking ? zonesOf(map, level) : null);
  const stop = found && !walking ? found.stops[found.at] : null, here = stop && stop[0] === state.level;
  $('mark').hidden = !here; if (here) put($('mark'), stop[1], stop[2]);
  const box = $('finds'), spots = found && !walking ? found.spots.filter(s => s[0] === state.level).slice(0, 400) : [];
  while (box.childElementCount > spots.length) box.lastChild.remove();
  while (box.childElementCount < spots.length) box.append(document.createElement('i'));
  spots.forEach((s, i) => put(box.children[i], s[1], s[2]));
}

// ---------------------------------------------------------------- Map choice and address
const info = id => index.find(m => m.id === (id || state.map));
function message(text) { $('message').textContent = text; }
function openMap(id, i = info(id).start) {
  stopWalk(); state.map = id; state.level = i; map = level = null; hover = found = null; redraw(); message('Loading the map…'); fillMaps(); fillLevels(); fillSearch(); showPlace();
  const show = () => {
    if (state.map !== id) return;
    map = maps.get(id); openLevel(i, true); fillSearch(); ready();
  };
  if (maps.has(id)) return show();
  const asked = waiting.has(id); waiting.set(id, show); if (asked) return;
  const s = document.createElement('script');
  s.src = `maps/${id}.js?v=${build}`; s.onerror = () => { s.remove(); waiting.delete(id); if (state.map === id) message(`Could not load the map: maps/${id}.js`); };
  document.head.append(s);
}
const panelWidth = () => document.body.classList.contains('closed') || innerWidth < 700 ? 0 : 340;
function openLevel(i, fit) {
  state.level = i; level = map.levels[i]; hover = null;
  if (fit) {
    const side = panelWidth(), w = level.w * TILE, h = level.h * TILE;
    state.zoom = Math.max(0.05, Math.min(2, (innerWidth - side) / w * 0.95, innerHeight / h * 0.95));
    state.x = w / 2 - side / 2 / state.zoom; state.y = h / 2;
  }
  fillLevels(); showPlace(); showAddress(); redraw();
}
/** Decks have different borders and shapes: the view keeps its place, the walker goes to the nearest free tile, from a room to a room. */
function switchLevel(i) {
  if (walking) {
    const l = map.levels[i], { x, y } = walking, spot = standNear(l, x, y, !inSpace(level, x, y)) || standNear(l, x, y);
    if (spot) { moveTo(i, ...spot, false); return redraw(); }
    stopWalk();
  }
  const old = level.box; openLevel(i, false);
  state.x += (old[0] - level.box[0]) * TILE; state.y += (old[1] - level.box[1]) * TILE; redraw();
}
function goTo(i, x, y) {
  if (i !== state.level) openLevel(i, false);
  state.zoom = Math.max(state.zoom, 1);
  state.x = (x - level.box[0] + .5) * TILE - panelWidth() / 2 / state.zoom; state.y = (y - level.box[1] + .5) * TILE; redraw();
}
function ready() { if (atlas && level && !gl.isContextLost()) { message(''); setWalker(); redraw(); } }
/** The address has only the map and the deck, so a reload brings back the usual view and settings. */
function showAddress() {
  try { history.replaceState(null, '', `#${state.map}/${state.level + 1}`); } catch { /* a browser may refuse this for a page opened from a file */ }
}
function start() {
  if (!gl) return message('This browser does not support WebGL 2, so the map cannot be shown.');
  setupGl();
  buildPanel();
  openAddress(); addEventListener('hashchange', openAddress);
}
/** Opens the map and the deck of the address. One that leads nowhere opens the first map or leaves the open one as it is. */
function openAddress() {
  const [id, deck] = location.hash.slice(1).split('/'), m = index.find(m => m.id === id), i = m?.levels[deck - 1] ? deck - 1 : undefined;
  if (!state.map || m && (m.id !== state.map || !level)) return openMap((m || index[0]).id, i);
  if (m && i !== undefined && i !== state.level) switchLevel(i);
  if (level) showAddress();
}

// ---------------------------------------------------------------- Panel
function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
function buildPanel() {
  $('light').checked = state.light; $('lamps').checked = state.lamps; $('lamps').disabled = !state.light; $('dim').checked = state.dim; $('anim').checked = state.anim; $('zones').checked = state.zones;
  for (const [id, name, colour] of NETS) {
    const sw = el('span', { className: 'swatch' }); sw.style.background = colour;
    const row = el('tr', {}, el('th', { scope: 'row' }, sw, name));
    for (const mode of [HIDE, GAME, ALL]) {
      const r = el('input', { type: 'radio', name: 'net' + id, checked: state.modes[id] === mode });
      r.setAttribute('aria-label', `${name}: ${['hide', 'in game', 'all'][mode]}`);
      r.onchange = () => { state.modes[id] = mode; rebake(); };
      row.append(el('td', {}, el('label', {}, r)));
    }
    $('nets').tBodies[0].append(row);
  }
  for (const b of document.querySelectorAll('[data-all]')) b.onclick = () => {
    state.modes.fill(+b.dataset.all, 1);
    for (const row of $('nets').tBodies[0].rows) row.querySelectorAll('input')[+b.dataset.all].checked = true;
    rebake();
  };
  $('light').onchange = e => { state.light = e.target.checked; $('lamps').disabled = !state.light; showNotes(); rebake(); };
  $('lamps').onchange = e => { state.lamps = e.target.checked; for (const m of maps.values()) for (const l of m.levels) setLamps(l, state.lamps); showNotes(); rebake(); };
  $('dim').onchange = e => { state.dim = e.target.checked; rebake(); };
  $('anim').onchange = e => { state.anim = e.target.checked; redraw(); };
  $('zones').onchange = e => { state.zones = e.target.checked; showNotes(); showPlace(); redraw(); };
  $('toggle').onclick = () => { const c = document.body.classList.toggle('closed'); $('toggle').setAttribute('aria-expanded', !c); redraw(); };
  if (innerWidth >= 700) $('toggle').click();     // on a phone the menu would cover the map
  $('current').onclick = () => { const h = $('maps').hidden = !$('maps').hidden; $('current').setAttribute('aria-expanded', !h); if (!h) { $('filter').value = ''; fillMaps(); $('filter').focus(); } };
  $('filter').oninput = fillMaps;
  $('search').oninput = fillSearch;
  $('search').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('results').querySelector('button')?.click(); } };
  $('walk').onclick = () => walking ? stopWalk() : startWalk();
  $('climbup').onclick = () => climb(true); $('climbdown').onclick = () => climb(false);
}
function fillMaps() {
  const q = $('filter').value.trim().toLowerCase(), list = $('maplist'); list.replaceChildren();
  const here = info(); $('current').textContent = here ? here.name : '';
  for (const [g, title] of GROUPS) {
    const hits = index.filter(m => m.group === g && (m.name + ' ' + m.file).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    if (!hits.length) continue;
    list.append(el('h3', { textContent: title }));
    for (const m of hits) {
      const b = el('button', { type: 'button', textContent: m.name, title: m.file, onclick: () => { $('maps').hidden = true; $('current').setAttribute('aria-expanded', false); openMap(m.id); $('current').focus(); } });
      b.setAttribute('aria-current', m === here); list.append(b);
    }
  }
  if (!list.childNodes.length) list.append(el('p', { textContent: 'There is no such map.' }));
}
function showNotes() {
  $('dark').hidden = !(level && level.dark && state.light); $('nozones').hidden = !(level && state.zones && !zonesOf(map, level));
  if (level) $('dark').textContent = level.lamps[1].dark ? 'This level has almost no lamps. Turn off “Darkness” to see it.' : 'The lamps of this level are off. Turn on “Lights on” to see it.';
}
function fillLevels() {
  showNotes();
  const names = info() ? info().levels : []; $('levels').replaceChildren(); $('levels').hidden = names.length < 2;
  names.forEach((n, i) => { const b = el('button', { type: 'button', textContent: n, onclick: () => { if (level) { switchLevel(i); $('levels').children[i].focus(); } } }); b.setAttribute('aria-pressed', i === state.level); $('levels').append(b); });
}
function showPlace() {
  const area = hover && level && state.zones ? level.area.get(hover[1] * 1000 + hover[0]) : undefined;
  $('coords').textContent = hover ? `${hover[0]}, ${hover[1]}` + (area === undefined ? '' : ` · ${map.text[area].trim()}`) : '';
}

// ---------------------------------------------------------------- Search
function catalogue() {
  if (map.catalogue) return map.catalogue;
  const all = new Map(), add = (kind, name, type, spot) => {
    const key = kind + name + '|' + type; let c = all.get(key);
    if (!c) all.set(key, c = { kind, name, type, spots: [], low: (name + ' ' + type).toLowerCase() });
    c.spots.push(spot);
  };
  map.levels.forEach((l, i) => {
    for (let k = 0; k < l.areas.length; k += 3) add('area', map.text[l.areas[k + 2]], '', [i, l.areas[k], l.areas[k + 1]]);
    for (let k = 0; k < l.atoms.length; k += 6) if (!(l.atoms[k + 5] & 6)) add('thing', map.text[l.atoms[k + 4]], map.types[l.atoms[k + 3]], [i, l.atoms[k], l.atoms[k + 1]]);
  });
  for (const c of all.values()) if (c.kind === 'area') c.middle = c.spots.map((_, i) => i);
  return map.catalogue = [...all.values()];
}
function fillSearch() {
  const q = $('search').value.trim().toLowerCase(), box = $('results'), note = $('found'); box.replaceChildren(); note.textContent = '';
  if (found) { found = null; redraw(); }
  if (!map || q.length < 2) return;
  const words = q.split(/\s+/), hits = catalogue().filter(c => words.every(w => c.low.includes(w)));
  hits.sort((a, b) => (a.kind === 'area' ? 0 : 1) - (b.kind === 'area' ? 0 : 1) || !a.name.toLowerCase().includes(q) - !b.name.toLowerCase().includes(q) || a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
  note.textContent = hits.length > SEARCH_MAX ? `${hits.length} found, the first ${SEARCH_MAX} are shown` : hits.length ? '' : 'There is nothing like that on this map.';
  for (const c of hits.slice(0, SEARCH_MAX)) {
    const b = el('button', { type: 'button', onclick: () => pick(c, b) }, el('span', { textContent: c.name }), el('small', { textContent: c.kind === 'area' ? 'area' : c.spots.length > 1 ? `×${c.spots.length}` : '' }));
    if (c.type) b.append(el('code', { textContent: c.type }));
    box.append(b);
  }
}
function pick(c, button) {
  if (!found || found.item !== c) {
    const cx = state.x / TILE + level.box[0], cy = state.y / TILE + level.box[1];
    let spots = c.spots;
    if (c.kind === 'area') { // one stop per deck: the tile of the area nearest to its middle
      spots = [...new Set(c.spots.map(s => s[0]))].map(i => { const on = c.spots.filter(s => s[0] === i), mx = on.reduce((s, p) => s + p[1], 0) / on.length, my = on.reduce((s, p) => s + p[2], 0) / on.length; return on.reduce((b, p) => Math.hypot(p[1] - mx, p[2] - my) < Math.hypot(b[1] - mx, b[2] - my) ? p : b); });
    }
    const far = s => Math.abs(s[0] - state.level) * 1000 + Math.hypot(s[1] - cx, s[2] - cy);
    found = { item: c, spots: c.spots, stops: [...spots].sort((a, b) => far(a) - far(b)), at: -1 };
  }
  found.at = (found.at + 1) % found.stops.length;
  for (const b of $('results').children) b.setAttribute('aria-pressed', b === button);
  const [i, x, y] = found.stops[found.at]; if (walking) stopWalk();
  goTo(i, x, y);
  $('found').textContent = found.stops.length > 1 ? `${found.at + 1} of ${found.stops.length}. Click again for the next place.` : '';
  if (innerWidth < 700) $('toggle').click();
}

// ---------------------------------------------------------------- Input
const pointers = new Map(); let pinch = 0;
const worldAt = (px, py) => [state.x + (px - canvas.clientWidth / 2) / state.zoom, state.y - (py - canvas.clientHeight / 2) / state.zoom];
const tileAt = (px, py) => { const [x, y] = worldAt(px, py); return [Math.floor(x / TILE) + level.box[0], Math.floor(y / TILE) + level.box[1]]; };
function zoomAt(px, py, k) {
  const [x, y] = worldAt(px, py); state.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, state.zoom * k));
  state.x = x - (px - canvas.clientWidth / 2) / state.zoom; state.y = y + (py - canvas.clientHeight / 2) / state.zoom; redraw();
}
canvas.onpointerdown = e => { if (walking) return walkClick(e); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; canvas.classList.add('drag'); };
canvas.onpointermove = e => {
  if (!level || walking) return;
  const p = pointers.get(e.pointerId);
  if (p) {
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d; }
    state.x -= dx / state.zoom / pointers.size; state.y += dy / state.zoom / pointers.size; redraw();
  }
  const t = tileAt(e.clientX, e.clientY); if (!hover || t[0] !== hover[0] || t[1] !== hover[1]) { hover = t; showPlace(); }
};
canvas.onpointerup = canvas.onpointercancel = e => {
  pointers.delete(e.pointerId); pinch = 0; if (!pointers.size) canvas.classList.remove('drag');
};
canvas.onpointerleave = () => { if (!walking) { hover = null; showPlace(); } };
canvas.addEventListener('wheel', e => { e.preventDefault(); if (level && !walking) zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 33 : 1))) * 0.0018)); }, { passive: false });
canvas.addEventListener('keydown', e => {
  if (walking || !level || e.ctrlKey || e.metaKey || e.altKey) return;
  const step = 96 / state.zoom, k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (k) { state.x += k[0]; state.y += k[1]; } else if (e.key === '+' || e.key === '=') zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.25); else if (e.key === '-') zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 0.8); else return;
  e.preventDefault(); redraw();
});
// A browser takes the video memory back when it is short of it, on phones above all
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); message('The browser has stopped the drawing of the map. If the map does not come back, reload the page.'); });
canvas.addEventListener('webglcontextrestored', () => {
  setupGl(); live.clear(); sightTexture = null; if (walking) walking.chunk = null;
  if (atlas) setAtlas(atlas.meta, atlas.img); if (skyImage) setSky(skyImage);
  for (const m of maps.values()) upload(m);
  if (walker) { walker.sprites = null; prepareLook(walker); }
  message('Loading the map…'); ready();
});
calm.addEventListener('change', () => { state.anim = !calm.matches; $('anim').checked = state.anim; redraw(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) redraw(); });
addEventListener('resize', redraw);
