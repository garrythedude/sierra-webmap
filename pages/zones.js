'use strict';
// Zones (areas of the game) over the map: a colour and a border for each one, its name where the name fits.
const ZONE_COLORS = [[76, 141, 255], [255, 145, 56], [62, 207, 106], [229, 91, 208], [240, 210, 60], [55, 211, 224], [255, 90, 85], [154, 107, 255], [165, 224, 58]];
const NAME_LINE = 15, NAME_LINES = 4, NAME_PAD = 8;      // pixels, lines, pixels
const NAME_LATER = 1.6;      // a name may need so much more zoom than in the best place for it to stand in the middle
const ink = document.createElement('canvas').getContext('2d');

/** Zones of a level: { tex: number and colour of the zone of every tile, names: what to write and where }. Made when they are first shown.
 *  Null if there are none: "Space" is everything that belongs to no zone. */
function zonesOf(m, l) {
  if (l.zones !== undefined) return l.zones;
  const W = l.w, H = l.h, zone = new Uint16Array(W * H), numbers = new Map(), names = [''], size = [0];
  for (let i = 0; i < l.areas.length; i += 3) {
    const name = m.text[l.areas[i + 2]].trim(); if (name === 'Space') continue;
    let n = numbers.get(name); if (!n) { numbers.set(name, n = names.length); names.push(name); size.push(0); }
    zone[(l.areas[i + 1] - l.box[1]) * W + l.areas[i] - l.box[0]] = n; size[n]++;
  }
  if (names.length < 2) return l.zones = null;
  const colors = zoneColors(zone, W, H, size), data = new Uint8Array(W * H * 4);
  zone.forEach((n, i) => { if (n) data.set([n & 255, n >> 8, colors[n], 255], i * 4); });
  const short = shortNames(names);
  return l.zones = { tex: texture(gl.NEAREST, W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, data), names: zoneParts(zone, W, H).map(p => placeName(short[p.n], p)) };
}
/** A colour for every zone, big ones first. Zones that touch get different colours, and every colour is used about as often. */
function zoneColors(zone, W, H, size) {
  const near = size.map(() => new Set()), out = size.map(() => 0), used = ZONE_COLORS.map(() => 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [i, j] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
    if (x + i < 0 || x + i >= W || y + j >= H) continue;
    const a = zone[y * W + x], b = zone[(y + j) * W + x + i]; if (a && b && a !== b) { near[a].add(b); near[b].add(a); }
  }
  const done = new Set();
  for (const n of size.map((_, i) => i).slice(1).sort((a, b) => size[b] - size[a])) {
    const taken = new Set([...near[n]].filter(k => done.has(k)).map(k => out[k])), all = used.map((_, c) => c), free = all.filter(c => !taken.has(c));
    const c = (free.length ? free : all).reduce((a, b) => used[b] < used[a] ? b : a); out[n] = c; used[c]++; done.add(n);
  }
  return out;
}
/** "Second Deck - Bridge" is just "Bridge" when most zones of the level start with "Second Deck - ". */
function shortNames(names) {
  const starts = new Map(), start = s => s.toLowerCase().split(' - ')[0];
  for (const s of names) if (s.includes(' - ')) starts.set(start(s), (starts.get(start(s)) || 0) + 1);
  const [common] = [...starts].find(([, n]) => n > names.length / 2) || [];
  return names.map(s => common && s.includes(' - ') && start(s) === common ? s.slice(common.length + 3).replace(/^[- ]+/, '') || s : s);
}
/** Connected parts of the zones, each with its tiles as rows of a box. */
function zoneParts(zone, W, H) {
  const seen = new Uint8Array(W * H), parts = [];
  for (let from = 0; from < zone.length; from++) {
    if (!zone[from] || seen[from]) continue;
    const n = zone[from], list = [from]; seen[from] = 1; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], x = i % W, y = (i - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, y > 0], [i + W, y < H - 1]]) if (ok && !seen[j] && zone[j] === n) { seen[j] = 1; list.push(j); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, tiles = new Uint8Array(w * h);
    for (const i of list) tiles[(Math.floor(i / W) - y0) * w + i % W - x0] = 1;
    parts.push({ n, x0, y0, w, h, tiles });
  }
  return parts;
}
/** The name in 1, 2, 3... lines, split so that the widest line is as short as possible: [width, text]. */
function wraps(name) {
  ink.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  const words = name.replace(/ -(?= )/g, '\u00a0-').split(' '), wide = (i, j) => ink.measureText(words.slice(i, j).join(' ')).width;
  const best = (i, lines) => {
    let out = [wide(i), words.slice(i).join(' ')];
    if (lines > 1) for (let j = i + 1; j < words.length; j++) {
      const rest = best(j, lines - 1), w = Math.max(wide(i, j), rest[0]);
      if (w < out[0]) out = [w, words.slice(i, j).join(' ') + '\n' + rest[1]];
    }
    return out;
  };
  return Array.from({ length: Math.min(NAME_LINES, words.length) }, (_, k) => best(0, k + 1));
}
/** The middle of a part as the eye sees it: the column and the row around which it is the most symmetric, so a niche or a cut corner
 *  does not move it. [x, y], each is the sum of the numbers of two tiles at the same distance from the middle. */
function middleOf({ w, h, tiles }) {
  const axis = (n, m, at) => {
    const same = new Uint32Array(2 * n - 1), off = s => Math.abs(s - n + 1); let best = n - 1;
    for (let j = 0; j < m; j++) { const on = []; for (let i = 0; i < n; i++) if (tiles[at(i, j)]) on.push(i); for (const p of on) for (const q of on) same[p + q]++; }
    same.forEach((v, s) => { if (v > same[best] || v === same[best] && off(s) < off(best)) best = s; }); return best;
  };
  return [axis(w, h, (x, y) => y * w + x), axis(h, w, (y, x) => y * w + x)];
}
/** Where the name of a part stands: { text, from: the smallest zoom at which it fits there, x, y: its middle in tiles }.
 *  That is the middle of the part or, when the name does not fit there, of the biggest rectangle inside of it. */
function placeName(name, part) {
  const { x0, y0, w, h, tiles } = part, lines = wraps(name), [mx, my] = middleOf(part);
  const zoomFor = (k, wide, high) => Math.max((lines[k][0] + NAME_PAD) / wide, ((k + 1) * NAME_LINE + NAME_PAD) / high) / TILE;
  const fit = (wide, high) => { let best = 0; for (let k = 1; k < lines.length; k++) if (zoomFor(k, wide, high) < zoomFor(best, wide, high)) best = k; return best; };
  const place = (wide, high, x, y) => { const k = fit(wide, high); return { text: lines[k][1], from: zoomFor(k, wide, high), x: x0 + x, y: y0 + y }; };
  // rectangles around the middle, two rows more every time
  let middle = { from: Infinity };
  const around = y => { let n = 0; for (let a = mx >> 1, b = mx + 1 >> 1; a >= 0 && b < w && tiles[y * w + a] && tiles[y * w + b]; a--, b++) n = b - a + 1; return n; };
  for (let a = my >> 1, b = my + 1 >> 1, wide = w; a >= 0 && b < h && (wide = Math.min(wide, around(a), around(b))); a--, b++) {
    const p = place(wide, b - a + 1, (mx + 1) / 2, (my + 1) / 2); if (p.from < middle.from) middle = p;
  }
  // all rectangles: [zoom, tiles, left, right, top, height]
  const all = [], tall = new Uint16Array(w); let least = Infinity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) tall[x] = tiles[y * w + x] ? tall[x] + 1 : 0;
    for (let a = 0; a < w; a++) for (let b = a, low = Infinity; b < w && tall[b]; b++) {
      low = Math.min(low, tall[b]); if (b + 1 < w && tall[b + 1] >= low) continue;      // a wider one is as high
      const wide = b - a + 1, from = zoomFor(fit(wide, low), wide, low); least = Math.min(least, from);
      if (from <= least * NAME_LATER) all.push([from, wide * low, a, b, y, low]);
    }
  }
  if (middle.from <= least * NAME_LATER) return middle;
  const [, , a, b, y, low] = all.reduce((p, q) => q[0] <= least * NAME_LATER && (p[0] > least * NAME_LATER || q[1] > p[1]) ? q : p);
  return place(b - a + 1, low, (a + b + 1) / 2, y + 1 - low / 2);
}

/** Colours and borders. `zoom` is the size of a tile, `camera` is the tile in the middle, like in drawSky(). */
function drawZones(z, l, middleX, middleY, zoom, cameraX, cameraY, line) {
  const p = glx.zones; use(p, { zones: z.tex }); gl.enable(gl.BLEND); BLEND[0]();
  gl.uniform3fv(p.u['colors[0]'], ZONE_COLORS.flat().map(v => v / 255)); gl.uniform2f(p.u.middle, middleX, middleY); gl.uniform2f(p.u.camera, cameraX, cameraY);
  gl.uniform2f(p.u.box, l.w, l.h); gl.uniform1f(p.u.zoom, zoom); gl.uniform1f(p.u.line, line); quad();
}
let named = null;     // the zones whose names are in the page now
function placeNames(z) {
  const box = $('names'), W = canvas.clientWidth, H = canvas.clientHeight;
  if (named !== z) { named = z; box.replaceChildren(...(z ? z.names.map(n => el('span', { textContent: n.text })) : [])); }
  if (z) z.names.forEach((n, i) => {
    const e = box.children[i], x = W / 2 + (n.x * TILE - state.x) * state.zoom, y = H / 2 - (n.y * TILE - state.y) * state.zoom;
    e.hidden = state.zoom < n.from || x < -200 || x > W + 200 || y < -50 || y > H + 50; if (!e.hidden) e.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
  });
}
