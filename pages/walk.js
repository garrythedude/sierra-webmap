'use strict';
// Walking over the map: the 15x15 view of a player, solid things, line of sight, stairs, ladders and falls.
const SIGHT = 8, STEP = 200;
const W_BLOCKED = 1, W_OPAQUE = 2, W_DOOR = 4, W_OPEN = 8, W_STAIRS = 16, W_LADDER = 32;      // bits of walk_bits() in build.py
const DIRS = { 1: [0, 1], 2: [0, -1], 4: [1, 0], 8: [-1, 0] }, BACK = { 1: 2, 2: 1, 4: 8, 8: 4 };
const KEYS = { ArrowUp: 1, ArrowDown: 2, ArrowRight: 4, ArrowLeft: 8, KeyW: 1, KeyS: 2, KeyD: 4, KeyA: 8 };
let walking = null, walker = null, sightTexture = null;

const walkAt = (l, x, y) => x < l.box[0] || y < l.box[1] || x > l.box[2] || y > l.box[3] ? 0 : l.walk[(y - l.box[1]) * l.w + x - l.box[0]];
const inside = (l, x, y) => x >= l.box[0] && y >= l.box[1] && x <= l.box[2] && y <= l.box[3];
const above = i => i > 0 && map.levels[i].up ? i - 1 : -1;
const below = i => i + 1 < map.levels.length && map.levels[i + 1].up ? i + 1 : -1;
const canStand = (l, x, y) => l.area.has(y * 1000 + x) && !(walkAt(l, x, y) & (W_BLOCKED | W_OPEN));

/** The crew member, drawn like a map with four looks: south, north, east, west. */
function setWalker(data) {
  if (data) { prepareLook(data); walker = data; }
  if (!walker || !atlas || walker.sprites) return;
  const l = { box: [0, 0], atoms: walker.looks.flatMap((_, i) => [0, 0, i, 0, 0, 0]) };
  walker.sprites = walker.looks.map((_, i) => { const b = { list: [i * 6], anims: [] }; gather(b, walker, l, { light: true, dim: false, modes: [] }); return b; });
}

const inSpace = (l, x, y) => map.text[l.area.get(y * 1000 + x)]?.trim() === 'Space';
/** The tile nearest to (cx, cy) where the walker can stand. */
function standNear(l, cx, cy, indoors) {
  let best = null, far = Infinity;
  for (const key of l.area.keys()) {
    const x = key % 1000, y = (key - x) / 1000, d = Math.hypot(x - cx, y - cy);
    if (d < far && canStand(l, x, y) && !(indoors && inSpace(l, x, y))) { far = d; best = [x, y]; }
  }
  return best;
}
function startWalk() {
  if (!level || !atlas) return;
  const cx = Math.round((state.x + panelWidth() / 2 / state.zoom) / TILE + level.box[0] - .5), cy = Math.round(state.y / TILE + level.box[1] - .5);
  const best = standNear(level, cx, cy);
  if (!best) return message('There is nowhere to stand here.');
  walking = { x: best[0], y: best[1], from: best, t0: -1e9, dir: 2, held: [], sight: null };
  document.body.classList.add('walking'); $('walk').textContent = 'Stop walking'; $('walk').setAttribute('aria-pressed', true);
  if (innerWidth < 700 && !document.body.classList.contains('closed')) $('toggle').click();
  state.walk = true; version++; canvas.focus(); arrived(); redraw();
}
function stopWalk() {
  if (!walking) return;
  state.x = (walking.x - level.box[0] + .5) * TILE; state.y = (walking.y - level.box[1] + .5) * TILE; state.zoom = Math.max(1, state.zoom);
  if (walking.chunk) dropChunk(walking.chunk);
  walking = null; state.walk = false; state.eye = null; version++; document.body.classList.remove('walking'); $('walk').textContent = 'Walk around'; $('walk').setAttribute('aria-pressed', false);
  hover = null; showPlace(); redraw();
}
/** One step. Doors let everybody through, stairs lead up, open space drops down. */
function stepTo(dir) {
  const w = walking, [dx, dy] = DIRS[dir], here = walkAt(level, w.x, w.y); let i = state.level, l = level, x = w.x + dx, y = w.y + dy;
  w.dir = dir;
  if (here >> 8 & dir) return false;
  if (here & W_STAIRS && here >> 12 === dir) {
    if (above(i) < 0) return false;
    i = above(i); l = map.levels[i];
  }
  const there = walkAt(l, x, y);
  if (!inside(l, x, y) || there & W_BLOCKED || there >> 8 & BACK[dir]) return false;
  while (walkAt(l, x, y) & W_OPEN && below(i) >= 0 && !(walkAt(map.levels[below(i)], x, y) & W_BLOCKED)) { i = below(i); l = map.levels[i]; }
  moveTo(i, x, y, i === state.level); return true;
}
function moveTo(i, x, y, glide) {
  const w = walking;
  w.from = glide && !calm.matches ? [w.x, w.y] : [x, y]; w.t0 = performance.now(); w.x = x; w.y = y;
  if (i !== state.level) { state.level = i; level = map.levels[i]; fillLevels(); showAddress(); }
  arrived();
}
function climb(up) {
  const i = up ? above(state.level) : below(state.level);
  if (i >= 0 && walkAt(map.levels[i], walking.x, walking.y) & W_LADDER) { moveTo(i, walking.x, walking.y, false); redraw(); }
}
function arrived() {
  const w = walking, ladder = walkAt(level, w.x, w.y) & W_LADDER, way = i => ladder && i >= 0 && walkAt(map.levels[i], w.x, w.y) & W_LADDER;
  w.sight = lineOfSight((x, y) => walkAt(level, x, y) & W_OPAQUE, w.x, w.y); if (w.chunk) w.chunk.version = -1;
  $('climbup').hidden = !way(above(state.level)); $('climbdown').hidden = !way(below(state.level));
  hover = [w.x, w.y]; showPlace();
}
/** The view() of the game around a tile: a set of (dy + SIGHT) * side + dx + SIGHT. Checked with client_compare/view.py. */
function lineOfSight(opaque, cx, cy) {
  const R = SIGHT, n = 2 * R + 1, at = (x, y) => (y + R) * n + x + R, solid = new Uint8Array(n * n), one = new Uint8Array(n * n), two = new Uint8Array(n * n);
  const each = f => { for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) f(x, y); };
  each((x, y) => { solid[at(x, y)] = opaque(cx + x, cy + y) ? 1 : 0; });
  solid[at(0, 0)] = 0; one[at(0, 0)] = two[at(0, 0)] = 1;
  const reach = (seen, x, y, d, size, steps) => steps.some(([i, j]) => { const a = x + i, b = y + j; return Math.abs(a) <= R && Math.abs(b) <= R && size(a, b) === d - 1 && seen[at(a, b)] && !solid[at(a, b)]; });
  const square = (x, y) => Math.max(Math.abs(x), Math.abs(y)), cross = (x, y) => Math.abs(x) + Math.abs(y), four = [[1, 0], [-1, 0], [0, 1], [0, -1]], eight = [...four, [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let d = 1; d <= R; d++) each((x, y) => { if (square(x, y) === d && reach(one, x, y, d, square, eight)) one[at(x, y)] = 1; });
  for (let d = 1; d <= 2 * R; d++) each((x, y) => { if (cross(x, y) === d && (one[at(x, y)] || solid[at(x, y)]) && reach(two, x, y, d, cross, four)) two[at(x, y)] = 1; });
  // a wall also shows when it closes a corner of two seen walls around a seen clear tile
  let seen = two;
  for (let round = 0; round < 2; round++) {
    const next = seen.slice(), wall = (x, y) => seen[at(x, y)] && solid[at(x, y)];
    each((x, y) => {
      if (seen[at(x, y)] || !solid[at(x, y)]) return;
      for (const i of [-1, 1]) for (const j of [-1, 1]) {
        if (Math.abs(x + i) > R || Math.abs(y + j) > R) continue;
        if (wall(x + i, y) && wall(x, y + j) && seen[at(x + i, y + j)] && !solid[at(x + i, y + j)]) next[at(x, y)] = 1;
      }
    });
    seen = next;
  }
  return seen;
}

// ---------------------------------------------------------------- Drawing
/** The part of the map that the walker sees. The game does not draw things from hidden tiles, even when their picture
 *  sticks out to a seen wall, and does not hide the parts of seen things over hidden tiles. */
function lookAround(w) {
  const b = w.chunk ||= { anims: [], tex: null }, n = 2 * SIGHT + 1, list = [];
  Object.assign(b, { ox: w.x - level.box[0] - SIGHT, oy: w.y - level.box[1] - SIGHT, n });
  for (let dy = -SIGHT; dy <= SIGHT; dy++) for (let dx = -SIGHT; dx <= SIGHT; dx++) {
    if (w.sight[(dy + SIGHT) * n + dx + SIGHT]) list.push(...level.tiles.get((w.y + dy) * 1000 + w.x + dx) || []);
  }
  b.list = list.sort((p, q) => p - q);        // the order of the atoms is the order of drawing
  gather(b, map, level, state); drawChunk(b, map, level, state); b.version = version;
}
function drawWalk(W, H) {
  const w = walking, now = performance.now(), dpr = window.devicePixelRatio || 1, side = panelWidth() * dpr, free = W - side;
  if (now - w.t0 >= STEP && w.held.length) for (const d of [...w.held].reverse()) if (stepTo(d)) break;
  const k = Math.min(1, Math.max(0, (now - w.t0) / STEP)), fx = w.from[0] + (w.x - w.from[0]) * k, fy = w.from[1] + (w.y - w.from[1]) * k;
  const box = Math.min(free, H), scale = box / (VIEW * TILE), left = Math.floor(side + (free - box) / 2), bottom = Math.floor((H - box) / 2);
  const x = (fx - level.box[0] + .5) * TILE, y = (fy - level.box[1] + .5) * TILE;
  state.eye = darksight(fx, fy); setFrames(clock());
  let b = w.chunk;
  if (!b || b.version !== version) { lookAround(w); b = w.chunk; }
  else if (b.frames !== framesOf(b) || b.eye !== eyeOf(b, state.eye)) drawChunk(b, map, level, state);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.viewport(left, bottom, box, box);
  drawSky(level, left + box / 2, bottom + box / 2, scale, ...skyShift(level, x / TILE, y / TILE), state.dim ? 0.3 : 1, scale * TILE, x / TILE, y / TILE, state.light, true);
  drawSight(w, fx, fy);
  const x0 = Math.round(box / 2 + (b.ox * TILE - x) * scale), y0 = Math.round(box / 2 + (b.oy * TILE - y) * scale), size = b.n * TILE * scale;
  showChunks([{ b, x0, y0, x1: x0 + size, y1: y0 + size }], box, box, scale);
  if (state.light) drawGlare(b, x, y, { left, bottom, box });
  drawWalker(x, y, w.dir);
  gl.viewport(0, 0, W, H); placeMarks();
  walking.box = { left, bottom, box, W, H };
  if (k < 1 || w.held.length) redraw(); else {
    canvas.dataset.idle = version; clearTimeout(animTimer);
    if (state.anim && b.anims.length) animTimer = setTimeout(redraw, 50);
  }
}
/** How a human sees in the dark, see handle_darksight() and icons/mob/darksight.dmi: a faint spot, the darker the place the stronger. */
function darksight(fx, fy) {
  const light = lightAt(level, walking.x, walking.y), b = (light[0] + light[1] + light[2]) / 3, darkness = 1 - Math.min(1, b + b * b);
  return state.light && darkness > 0.01 ? [fx - level.box[0] + .5, fy - level.box[1] + .5, 1.35 * darkness, Math.min(darkness, 2 / 7) * 0.34] : null;
}
/** Light in the middle of the tile, the way the light layer interpolates it. */
function lightAt(l, x, y) {
  if (!state.light || !inside(l, x, y)) return [1, 1, 1];
  const i = x - l.box[0], j = y - l.box[1], n = l.w + 1;
  if (l.full[j * l.w + i]) return [1, 1, 1];
  return [0, 1, 2].map(c => [0, 1, n, n + 1].reduce((s, o) => s + l.light[(j * n + i + o) * 3 + c], 0) / 4 / 255);
}
/** Lamp glare is blurred away from the player, so it is drawn over the finished view. */
function drawGlare(b, x, y, at) {
  if (!b.runs.glare.length) return;
  const t = glx.glareTex, half = t.size / 2;
  gl.clearColor(0, 0, 0, 0); clearInto(t); gl.enable(gl.BLEND);
  drawRuns(b, 'glare', map, x - half, y - half, t.size);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(at.left, at.bottom, at.box, at.box);
  use(glx.glare, { tex: t.tex }); gl.uniform2f(glx.glare.u.part, MARGIN * TILE / t.size, VIEW * TILE / t.size); gl.uniform1f(glx.glare.u.size, t.size);
  BLEND[0](); quad();
}
function drawWalker(x, y, dir) {
  if (!walker) return;
  const b = walker.sprites[{ 2: 0, 1: 1, 4: 2, 8: 3 }[dir]], half = VIEW * TILE / 2;
  gl.enable(gl.BLEND);
  drawRuns(b, 'base', walker, TILE / 2 - half, TILE / 2 - half, VIEW * TILE, lightAt(level, walking.x, walking.y).map(v => Math.min(1, v + (state.eye ? state.eye[3] : 0))));
}
function drawSight(w, fx, fy) {
  const n = 2 * SIGHT + 1;
  sightTexture ||= texture(gl.NEAREST);
  gl.bindTexture(gl.TEXTURE_2D, sightTexture); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, w.sight);
  use(glx.sight, { sight: sightTexture });
  gl.uniform2f(glx.sight.u.corner, fx - w.x + SIGHT - (VIEW - 1) / 2, fy - w.y + SIGHT - (VIEW - 1) / 2); gl.uniform1f(glx.sight.u.view, VIEW);
  gl.enable(gl.BLEND); BLEND[0](); quad();
}

// ---------------------------------------------------------------- Input
function hold(dir) { const h = walking.held; if (!h.includes(dir)) h.push(dir); redraw(); }
function release(dir) { if (walking) walking.held = walking.held.filter(d => d !== dir); }
/** A finger or a mouse button held on one side of the walker leads there. */
function walkClick(e) {
  canvas.setPointerCapture(e.pointerId);
  const lead = ev => {
    if (!walking) return;
    const b = walking.box, dpr = window.devicePixelRatio || 1, dx = ev.clientX * dpr - (b.left + b.box / 2), dy = (b.H - ev.clientY * dpr) - (b.bottom + b.box / 2);
    walking.held = Math.hypot(dx, dy) < b.box / VIEW / 2 ? [] : [Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 4 : 8) : (dy > 0 ? 1 : 2)]; redraw();
  };
  const end = () => { canvas.removeEventListener('pointermove', lead); if (walking) walking.held = []; };
  lead(e); canvas.addEventListener('pointermove', lead); canvas.addEventListener('pointerup', end, { once: true }); canvas.addEventListener('pointercancel', end, { once: true });
}
addEventListener('keydown', e => {
  if (!walking || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && /search|range/.test(e.target.type)) return;
  if (e.key === 'Escape') { stopWalk(); $('walk').focus(); } else if (KEYS[e.code]) hold(KEYS[e.code]); else if (e.key === 'PageUp') climb(true); else if (e.key === 'PageDown') climb(false); else return;
  e.preventDefault();
});
addEventListener('keyup', e => { if (KEYS[e.code]) release(KEYS[e.code]); });
addEventListener('blur', () => { if (walking) walking.held = []; });
