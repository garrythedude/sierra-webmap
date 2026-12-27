'use strict';
// Drawing of the map. The map is cut into chunks of 16x16 tiles (the walking view is one chunk of its own), every chunk
// { ox, oy, n: its corner and side in tiles, list: its atoms } is drawn into its own texture the way the
// client of the game does it: planes below the light, the light, light cones, lamps with bloom, lamp glare, things above.
// The rules and the numbers come from code/__defines/_renderer.dm, mods/~_ss220/bloom_light and tools/client_tests.
const TILE = 32, CHUNK = 16, SIZE = TILE * CHUNK, MARGIN = 4, CACHE = 220, SKY = 736;
const CONE_PAD = 64, CONE_SCALE = 4, CONE_SIGMA = 20, LAMP_PAD = 16, LAMP_SIGMA = 3, LAMP_ALPHA = 100 / 255;
const PLANE_SPACE = -97, PLANE_WARP = -3, PLANE_HEAT = -4, PLANE_LIGHT = 5, PLANE_CONES = 6, PLANE_LAMPS = 7, PLANE_GLARE = 8, PLANE_ABOVE = 9, PLANE_EMISSIVE = 700;
const HIDE = 0, GAME = 1, ALL = 2, VIEW = 15, GLARE = 0.03;
const PASSES = ['base', 'mask', 'cones', 'lamps', 'glare', 'above', 'over'];
const FLOATS = 14, LAYOUT = [[0, 2, 0], [1, 4, 8], [2, 4, 24], [3, 3, 40], [4, 1, 52]];

const canvas = document.getElementById('view');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
let glx = null;     // programs, textures and buffers
let atlas = null;   // { rects, anims, tex }

// ---------------------------------------------------------------- WebGL
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float; precision highp sampler2D;\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const n = gl.getActiveUniform(p, i).name;
    u[n] = gl.getUniformLocation(p, n);
  }
  return { p, u };
}
function texture(filter, w, h, internal, format, type, data) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (w) gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  return t;
}
/** A texture that can be drawn into. */
function target(size, filter) {
  const tex = texture(filter, size, size, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null), fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fbo, size };
}
const QUAD = 'out vec2 uv; void main(){ vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = c; gl_Position = vec4(c * 2.0 - 1.0, 0, 1); }';
function setupGl() {
  glx = {
    sprites: program(`
      layout(location=0) in vec2 pos; layout(location=1) in vec4 rect; layout(location=2) in vec4 mat; layout(location=3) in vec3 cen; layout(location=4) in float anim;
      uniform vec2 origin; uniform float size; uniform sampler2D frames; out vec2 uv; flat out int color;
      void main(){
        vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1), q = c * rect.zw - cen.xy;
        vec2 w = pos + cen.xy + vec2(mat.x*q.x + mat.y*q.y, mat.z*q.x + mat.w*q.y);
        vec2 at = anim < 0.0 ? rect.xy : texelFetch(frames, ivec2(int(anim) & 1023, int(anim) >> 10), 0).xy;
        uv = at + vec2(c.x, 1.0 - c.y) * rect.zw; color = int(cen.z);
        gl_Position = vec4((w - origin) / size * 2.0 - 1.0, 0, 1);
      }`, `
      in vec2 uv; flat in int color; uniform sampler2D atlas, colors; uniform bool multiply; uniform vec3 light; out vec4 o;
      void main(){
        vec4 t = texelFetch(atlas, ivec2(uv), 0);
        if (t.a == 0.0) discard;
        vec4 c = texelFetch(colors, ivec2(4, color), 0);
        for (int i = 0; i < 4; i++) c += t[i] * texelFetch(colors, ivec2(i, color), 0);
        c = clamp(c, 0.0, 1.0); c.rgb *= light;
        o = multiply ? vec4(1.0 - c.a + c.rgb * c.a, 1) : vec4(c.rgb * c.a, c.a);
      }`),
    // Light corners are interpolated between tiles. A glowing sprite cuts its shape out of the darkness: the client looks
    // at the colour of the mask and not at its alpha, so a half transparent glow over nothing counts as a full one.
    lighting: program(`
      uniform vec4 area; out vec2 tile, uv;
      void main(){ vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = c; tile = area.xy + c * area.zw; gl_Position = vec4(c * 2.0 - 1.0, 0, 1); }`, `
      in vec2 tile, uv; uniform sampler2D light, full, mask; uniform vec2 box; uniform vec4 eye; out vec4 o;
      void main(){
        if (any(lessThan(tile, vec2(0))) || any(greaterThanEqual(tile, box))) { o = vec4(1); return; }
        vec4 m = texture(mask, uv);
        float free = max(step(0.001, texelFetch(full, ivec2(tile), 0).r), m.a > 0.0 ? m.r / m.a : 0.0);
        vec3 l = texture(light, (tile + 0.5) / (box + 1.0)).rgb + vec3(eye.w * max(0.0, 1.0 - distance(tile, eye.xy) / max(eye.z, 0.001)));
        o = vec4(mix(min(l, 1.0), vec3(1), free), 1);
      }`),
    // filter(type = "blur"): a Gaussian, one direction at a time
    blur: program(QUAD, `
      in vec2 uv; uniform sampler2D tex; uniform vec2 dir; uniform float sigma; out vec4 o;
      void main(){
        vec4 s = vec4(0); float n = 0.0; int r = int(ceil(sigma * 3.0));
        for (int i = -r; i <= r; i++) { float w = exp(-0.5 * float(i * i) / (sigma * sigma)); s += w * texture(tex, uv + dir * float(i)); n += w; }
        o = s / n;
      }`),
    // filter(type = "bloom"): bright pixels grow by 2, then get blurred
    grow: program(QUAD, `
      in vec2 uv; uniform sampler2D tex; uniform vec2 dir; uniform bool pick; out vec4 o;
      vec4 bright(vec4 t){ if (!pick) return t; vec3 c = t.a > 0.0 ? t.rgb / t.a : vec3(0); return max(c.r, max(c.g, c.b)) > 0.669 ? vec4(c, 1) : vec4(0); }
      void main(){ o = vec4(0); for (int i = -2; i <= 2; i++) o = max(o, bright(texture(tex, uv + dir * float(i)))); }`),
    lamps: program(QUAD, `
      in vec2 uv; uniform sampler2D tex, glow; uniform vec2 part; uniform float alpha; out vec4 o;
      void main(){ vec2 p = part.x + uv * part.y; vec4 t = texture(tex, p); vec3 g = texture(glow, p).rgb * alpha; o = vec4(max(t.rgb + g * (1.0 - t.a), g), 0); }`),
    part: program(QUAD, `
      in vec2 uv; uniform sampler2D tex; uniform vec2 part; out vec4 o; void main(){ o = vec4(texture(tex, part.x + uv * part.y).rgb, 0); }`),
    screen: program(`
      uniform vec4 rect; out vec2 uv;
      void main(){ vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = c; gl_Position = vec4(mix(rect.xy, rect.zw, c), 0, 1); }`, `
      in vec2 uv; uniform sampler2D tex; uniform float size; out vec4 o;
      void main(){ // keeps pixels square and even at any zoom above 1
        vec2 p = uv * size, f = fwidth(p), k = fract(p);
        if (f.x < 1.0) p = floor(p) + clamp(k / f * 0.5, 0.0, 0.5) + clamp((k - 1.0) / f * 0.5 + 0.5, 0.0, 0.5);
        o = texture(tex, p / size);
      }`),
    sky: program(QUAD, `
      uniform sampler2D tex, light; uniform vec2 middle, shift, camera, box; uniform float scale, zoom, power, edge; uniform bool even; out vec4 o;
      void main(){
        vec2 p = (gl_FragCoord.xy - middle) / scale + shift, tile = (gl_FragCoord.xy - middle) / zoom + camera; vec3 l = vec3(1);
        if (all(greaterThanEqual(tile, vec2(0))) && all(lessThan(tile, box))) { // four texels per tile, smooth inside of the tile only
          ivec2 t = ivec2(tile) * 2; vec2 k = fract(tile);
          l = mix(mix(texelFetch(light, t, 0).rgb, texelFetch(light, t + ivec2(1, 0), 0).rgb, k.x), mix(texelFetch(light, t + ivec2(0, 1), 0).rgb, texelFetch(light, t + ivec2(1), 0).rgb, k.x), k.y);
          if (even && texelFetch(light, t, 0).a > 0.5) l = vec3(1);
        }
        p = mod(p + edge, 4.0 * edge); p = mix(p, 4.0 * edge - p, step(2.0 * edge, p)) - edge;       // mirrored past its edge
        o = vec4(texture(tex, vec2(p.x, -p.y) / ${SKY}.0 + 0.5).rgb * l * power, 1);
      }`),
    // filter(type = "radial_blur"): a Gaussian along the line to the middle of the view, its sigma grows with the distance
    glare: program(QUAD, `
      in vec2 uv; uniform sampler2D tex; uniform vec2 part; uniform float size; out vec4 o;
      void main(){
        vec2 p = part.x + uv * part.y - 0.5; vec4 s = vec4(0); float n = 0.0; int r = int(clamp(ceil(length(p) * size * 90.0), 4.0, 48.0));
        for (int i = -r; i <= r; i++) { float t = float(i) * 3.0 / float(r), w = exp(-0.5 * t * t); s += w * texture(tex, 0.5 + p * (1.0 + t * ${GLARE})); n += w; }
        o = s / n;
      }`),
    // zones.js: a texel is the number of a zone in r and g and its colour in b. Every zone has its own line inside of its border.
    zones: program(QUAD, `
      uniform sampler2D zones; uniform vec3 colors[9]; uniform vec2 middle, camera, box; uniform float zoom, line; out vec4 o;
      vec4 at(ivec2 t){ return any(lessThan(t, ivec2(0))) || any(greaterThanEqual(t, ivec2(box))) ? vec4(0) : texelFetch(zones, t, 0); }
      void main(){
        vec2 p = (gl_FragCoord.xy - middle) / zoom + camera, k = fract(p) * zoom; ivec2 t = ivec2(floor(p)); vec4 z = at(t);
        if (z.a == 0.0) discard;
        bool border = k.x < line && at(t - ivec2(1, 0)) != z || zoom - k.x < line && at(t + ivec2(1, 0)) != z || k.y < line && at(t - ivec2(0, 1)) != z || zoom - k.y < line && at(t + ivec2(0, 1)) != z;
        float a = border ? 0.9 : 0.28; o = vec4(colors[int(z.b * 255.0 + 0.5)] * a, a);
      }`),
    // black over the tiles that the walker does not see
    sight: program(QUAD, `
      in vec2 uv; uniform sampler2D sight; uniform vec2 corner; uniform float view; out vec4 o;
      void main(){ o = vec4(0, 0, 0, texelFetch(sight, ivec2(floor(corner + uv * view)), 0).r > 0.0 ? 0 : 1); }`),
    spriteVao: gl.createVertexArray(), emptyVao: gl.createVertexArray(), chunkFbo: gl.createFramebuffer(),
    helpers: new Map(),
    glareTex: target((VIEW + 2 * MARGIN) * TILE, gl.NEAREST), skyTex: null, frames: null,
  };
  gl.bindVertexArray(glx.spriteVao);
  for (const [i] of LAYOUT) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
}
/** Textures for the steps between, one set for every size of a chunk. */
function helpersFor(size) {
  let h = glx.helpers.get(size);
  if (!h) glx.helpers.set(size, h = {
    mask: target(size, gl.NEAREST),
    cones: [0, 1].map(() => target((size + 2 * CONE_PAD) / CONE_SCALE, gl.LINEAR)),
    lamp: [0, 1, 2].map(() => target(size + 2 * LAMP_PAD, gl.NEAREST)),
  });
  return h;
}
function use(p, textures, ints = {}) {
  gl.useProgram(p.p); gl.bindVertexArray(glx.emptyVao);
  Object.entries(textures).forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[name], i); });
  for (const [k, v] of Object.entries(ints)) gl.uniform1i(p.u[k], v);
}
const quad = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

// ---------------------------------------------------------------- Pictures
function setAtlas(meta, img) {
  atlas = { rects: meta.rects, anims: meta.anims || [], tex: texture(gl.NEAREST) };
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
  const n = Math.max(1, Math.ceil(atlas.anims.length / 1024));
  atlas.frames = new Float32Array(1024 * n * 4); atlas.now = new Uint16Array(atlas.anims.length); atlas.height = n;
  atlas.total = atlas.anims.map(a => a.reduce((s, v, i) => s + (i & 1 ? v : 0), 0));
  glx.frames = texture(gl.NEAREST, 1024, n, gl.RGBA32F, gl.RGBA, gl.FLOAT, atlas.frames);
  setFrames(0);
}
/** Chooses the frame of every animation. Time is in tenths of a second, like the delays of the game. */
function setFrames(time) {
  atlas.anims.forEach((a, i) => {
    let t = time % atlas.total[i], f = 0;
    while (t >= a[f * 2 + 1] && f * 2 + 2 < a.length) { t -= a[f * 2 + 1]; f++; }
    const r = a[f * 2] * 4; atlas.now[i] = f; atlas.frames[i * 4] = atlas.rects[r]; atlas.frames[i * 4 + 1] = atlas.rects[r + 1];
  });
  gl.bindTexture(gl.TEXTURE_2D, glx.frames);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, atlas.height, gl.RGBA, gl.FLOAT, atlas.frames);
}
function setSky(img) {
  glx.skyTex = texture(gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
}

// ---------------------------------------------------------------- Chunks
const BLEND = {
  0: () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA),
  2: () => gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE),
  3: () => { gl.blendEquationSeparate(gl.FUNC_REVERSE_SUBTRACT, gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); },
  4: () => gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE),
  5: () => gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE),
};
/** Collects the sprites of a chunk into one buffer, pass by pass. Needed once for every set of options. */
function gather(b, m, l, opts) {
  const a = l.atoms, lists = {}, anims = new Set();
  // a machine on pipes of two rows is shown as in the row that shows more
  const modes = Array.from({ length: 16 }, (_, net) => net ? Math.max(...[0, 1, 2, 3].filter(k => net >> k & 1).map(k => opts.modes[k + 1])) : GAME);
  for (const p of PASSES) lists[p] = [];
  const even = skyMoves && !opts.walk;     // the shade of the decks below darkens only things and not the space between them, see drawSky()
  for (const i of b.list) {
    const flags = a[i + 5], net = flags >> 4, hidden = flags & 1, mimic = flags & 2, machine = flags & 8, mode = modes[net], dusk = even && (flags & 4 || m.isShade?.(a[i + 3], a[i + 2]));
    if (mode === HIDE || (hidden && mode !== ALL)) continue;
    const onTop = net && !mimic && (mode === ALL || opts.dim), shade = (flags & 4) && !opts.light;
    const x = (a[i] - l.box[0]) * TILE, y = (a[i + 1] - l.box[1]) * TILE;
    const whole = onTop && (mode === ALL || !machine) ? l.whole.get(i) : undefined;     // a connection under the floor shows only with its pipe
    for (const prim of m.looks[whole ?? a[i + 2]]) {
      const order = m.prims[prim * 7 + 5], plane = m.order[order][0];
      if (plane <= PLANE_SPACE || plane === PLANE_WARP || plane === PLANE_HEAT) continue;
      let pass = null;
      if (plane === PLANE_EMISSIVE) { if (opts.light && !onTop) pass = 'mask'; }
      else if (onTop) pass = 'over';
      else if (plane < PLANE_LIGHT) pass = 'base';
      else if (plane === PLANE_ABOVE) pass = 'above';
      else if (opts.light) pass = plane === PLANE_CONES ? 'cones' : plane === PLANE_LAMPS ? 'lamps' : plane === PLANE_GLARE ? 'glare' : null;
      if (pass) lists[pass].push({ x, y, prim, rank: m.rank[order], shade, blend: dusk && m.prims[prim * 7 + 6] < 2 ? 5 : shade ? 0 : pass === 'cones' ? 2 : m.prims[prim * 7 + 6] });
    }
  }
  const total = PASSES.reduce((n, p) => n + lists[p].length, 0), data = new Float32Array(total * FLOATS);
  b.runs = {}; b.fine = 1; let n = 0;
  for (const pass of PASSES) {
    const items = lists[pass].sort((p, q) => p.rank - q.rank), runs = b.runs[pass] = [];
    for (const it of items) {
      const p = it.prim * 7, xf = m.xf[m.prims[p + 3]]; let sprite = m.prims[p], anim = -1;
      if (sprite < 0) { anim = -1 - sprite; anims.add(anim); sprite = atlas.anims[anim][0]; }
      if (pass === 'over' && m.prims[p + 1] % 1) b.fine = 2;     // the line around a black pipe is half a pixel wide
      const r = sprite * 4, run = runs[runs.length - 1];
      data.set([it.x + m.prims[p + 1], it.y + m.prims[p + 2], atlas.rects[r], atlas.rects[r + 1], atlas.rects[r + 2], atlas.rects[r + 3], xf[0], xf[1], xf[2], xf[3], xf[4], xf[5], it.shade ? m.shade : m.prims[p + 4], anim], n * FLOATS);
      if (run && run.blend === it.blend) run.count++; else runs.push({ blend: it.blend, first: n, count: 1 });
      n++;
    }
  }
  b.buffer ||= gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  b.anims = [...anims];
}
const WHITE = [1, 1, 1];
function drawRuns(b, pass, m, originX, originY, size, light = WHITE) {
  if (!b.runs[pass].length) return;
  gl.useProgram(glx.sprites.p); gl.bindVertexArray(glx.spriteVao); gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
  [atlas.tex, m.palette, glx.frames].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
  gl.uniform1i(glx.sprites.u.atlas, 0); gl.uniform1i(glx.sprites.u.colors, 1); gl.uniform1i(glx.sprites.u.frames, 2);
  gl.uniform2f(glx.sprites.u.origin, originX, originY); gl.uniform1f(glx.sprites.u.size, size);
  gl.uniform3fv(glx.sprites.u.light, light);
  for (const run of b.runs[pass]) {
    gl.blendEquation(gl.FUNC_ADD); (BLEND[run.blend] || BLEND[0])();
    gl.uniform1i(glx.sprites.u.multiply, run.blend === 4 ? 1 : 0);
    for (const [k, n, at] of LAYOUT) gl.vertexAttribPointer(k, n, gl.FLOAT, false, FLOATS * 4, run.first * FLOATS * 4 + at);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run.count);
  }
  gl.blendEquation(gl.FUNC_ADD);
}
function into(t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.size, t.size); }
function clearInto(t) { into(t); gl.clear(gl.COLOR_BUFFER_BIT); }
/** One filter step: draws `from` into `to`. */
function step(p, from, to, dx, dy, set) {
  into(to); use(p, { tex: from.tex }); gl.uniform2f(p.u.dir, dx / from.size, dy / from.size); if (set) set(p.u); quad();
}
function drawChunk(b, m, l, opts) {
  const X = b.ox * TILE, Y = b.oy * TILE, S = b.n * TILE, { mask, cones, lamp } = helpersFor(S), has = p => b.runs[p].length > 0;
  gl.enable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
  // helpers that need their own textures go first
  if (opts.light) {
    clearInto(mask); drawRuns(b, 'mask', m, X, Y, S);
    if (has('cones')) {
      clearInto(cones[0]); drawRuns(b, 'cones', m, X - CONE_PAD, Y - CONE_PAD, S + 2 * CONE_PAD);
      gl.disable(gl.BLEND);
      const sigma = u => gl.uniform1f(u.sigma, CONE_SIGMA / CONE_SCALE);
      step(glx.blur, cones[0], cones[1], 1, 0, sigma); step(glx.blur, cones[1], cones[0], 0, 1, sigma);
      gl.enable(gl.BLEND);
    }
    if (has('lamps')) {
      clearInto(lamp[0]); drawRuns(b, 'lamps', m, X - LAMP_PAD, Y - LAMP_PAD, S + 2 * LAMP_PAD);
      gl.disable(gl.BLEND);
      const sigma = u => gl.uniform1f(u.sigma, LAMP_SIGMA);
      step(glx.grow, lamp[0], lamp[1], 1, 0, u => gl.uniform1i(u.pick, 1)); step(glx.grow, lamp[1], lamp[2], 0, 1, u => gl.uniform1i(u.pick, 0));
      step(glx.blur, lamp[2], lamp[1], 1, 0, sigma); step(glx.blur, lamp[1], lamp[2], 0, 1, sigma);
      gl.enable(gl.BLEND);
    }
  }
  const side = S * b.fine; if (b.side !== side) { gl.deleteTexture(b.tex); b.tex = null; }
  if (!b.tex) { b.tex = texture(gl.LINEAR, side, side, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null); b.side = side; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, glx.chunkFbo); gl.viewport(0, 0, side, side);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.tex, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  drawRuns(b, 'base', m, X, Y, S);
  if (opts.light) {
    use(glx.lighting, { light: l.lightTex, full: l.fullTex, mask: mask.tex });
    gl.uniform4f(glx.lighting.u.area, b.ox, b.oy, b.n, b.n); gl.uniform2f(glx.lighting.u.box, l.w, l.h);
    gl.uniform4fv(glx.lighting.u.eye, opts.eye || [0, 0, 0, 0]);
    BLEND[4](); quad(); BLEND[2]();
    const part = (p, pad) => { const s = S + 2 * pad; gl.uniform2f(p.u.part, pad / s, S / s); quad(); };
    if (has('cones')) { use(glx.part, { tex: cones[0].tex }); part(glx.part, CONE_PAD); }
    if (has('lamps')) { use(glx.lamps, { tex: lamp[0].tex, glow: lamp[2].tex }); gl.uniform1f(glx.lamps.u.alpha, LAMP_ALPHA); part(glx.lamps, LAMP_PAD); }
    if (!opts.walk) drawRuns(b, 'glare', m, X, Y, S);     // without a player there is no middle of the view to blur it from
  }
  drawRuns(b, 'above', m, X, Y, S);
  if (opts.dim) { // multiply the colours by a constant, keep the alpha
    use(glx.lighting, { light: l.lightTex, full: l.fullTex, mask: mask.tex }); gl.uniform2f(glx.lighting.u.box, 0, 0);
    gl.blendColor(0.3, 0.3, 0.3, 1); gl.blendFuncSeparate(gl.ZERO, gl.CONSTANT_COLOR, gl.ZERO, gl.ONE); quad();
  }
  drawRuns(b, 'over', m, X, Y, S);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  b.mipmaps = false; b.frames = framesOf(b); b.eye = eyeOf(b, opts.eye);
}
/** Changes when any animation of the chunk shows another frame. */
const framesOf = b => { let k = 0; for (const a of b.anims) k = (k * 31 + atlas.now[a] + 1) | 0; return k; };
/** Eyes of the walker see a little in the dark: [x, y, radius, strength] in tiles. Changes when the chunk must be drawn again. */
const eyeOf = (b, eye) => eye && eye[3] > 0 && Math.abs(eye[0] - b.ox - b.n / 2) < b.n / 2 + eye[2] && Math.abs(eye[1] - b.oy - b.n / 2) < b.n / 2 + eye[2] ? eye.join() : '';
function dropChunk(b) { gl.deleteTexture(b.tex); gl.deleteBuffer(b.buffer); b.tex = b.buffer = null; b.version = -1; }

// ---------------------------------------------------------------- Screen
/** Where the picture of space is for a player on this tile, see update_skybox(): over the whole level it moves by the part that does not fit the view. */
const skyShift = (l, x, y) => [x + l.box[0] + l.ox, y + l.box[1] + l.oy].map(v => Math.round((v / 200 - .5) * (SKY - VIEW * TILE)));
/** Space behind the map. It moves slower than the map, like in the game. `zoom` is the size of a tile, `camera` is the tile in the middle.
 *  The game shows the picture once and dims it over the decks below. `whole` is for the view of a player: just like that. The view from afar
 *  repeats the picture without its black border and does not dim it around the ship, where the edges of the open space would show as boxes. */
function drawSky(l, middleX, middleY, scale, shiftX, shiftY, power, zoom, cameraX, cameraY, lit, whole) {
  if (!glx.skyTex) return;
  use(glx.sky, { tex: glx.skyTex, light: l.skyTex }); gl.disable(gl.BLEND);
  gl.uniform2f(glx.sky.u.camera, cameraX, cameraY); gl.uniform2f(glx.sky.u.box, lit ? l.w : 0, lit ? l.h : 0); gl.uniform1f(glx.sky.u.zoom, zoom);
  gl.uniform2f(glx.sky.u.middle, middleX, middleY); gl.uniform2f(glx.sky.u.shift, shiftX, shiftY); gl.uniform1f(glx.sky.u.scale, scale); gl.uniform1f(glx.sky.u.edge, whole ? SKY / 2 : SKY / 2 - 40); gl.uniform1f(glx.sky.u.power, power); gl.uniform1i(glx.sky.u.even, whole ? 0 : 1);
  quad(); gl.enable(gl.BLEND);
}
/** A chunk of double resolution shows its half pixels when they are at least a pixel of the screen, else its smaller copy looks like the chunks around it. */
function showChunks(visible, W, H, scale) {
  use(glx.screen, {}); gl.enable(gl.BLEND); BLEND[0](); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(glx.screen.u.tex, 0);
  for (const v of visible) if (v.b.tex) {
    const half = v.b.fine === 2 && scale < 2, small = half || scale < 1;
    gl.uniform1f(glx.screen.u.size, half ? v.b.side / 2 : v.b.side);
    gl.bindTexture(gl.TEXTURE_2D, v.b.tex);
    if (small && !v.b.mipmaps) { gl.generateMipmap(gl.TEXTURE_2D); v.b.mipmaps = true; }
    if (half) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.uniform4f(glx.screen.u.rect, v.x0 / W * 2 - 1, v.y0 / H * 2 - 1, v.x1 / W * 2 - 1, v.y1 / H * 2 - 1);
    quad(); if (half) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  }
}
