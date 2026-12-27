// Render the share image with the same WebGL code, sprites and light as the viewer.
// usage: node tools/preview.mjs dist
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './browser.mjs';

// Runs in the viewer. Copy the canvas in the same frame as draw(), before WebGL
// discards its buffer. The controls and search markers are separate DOM elements.
async function cover(logo) {
  const badge = new Image();
  badge.src = logo;
  await badge.decode();
  const card = document.createElement('canvas');
  card.width = 1200; card.height = 630;
  const c = card.getContext('2d', { alpha: false });
  c.fillStyle = '#080f1c'; c.fillRect(0, 0, 1200, 630);
  draw();
  if (!canvas.dataset.idle || gl.isContextLost() || gl.getError()) throw new Error('Incomplete map render');

  c.save();
  c.translate(1000, 280);
  c.rotate(-Math.PI / 7);
  c.imageSmoothingQuality = 'high';
  c.filter = 'brightness(130%) saturate(125%)';
  c.drawImage(canvas, -620, -465, 1240, 930);
  c.restore();
  const shade = c.createLinearGradient(0, 0, 660, 0);
  shade.addColorStop(0, '#080f1c'); shade.addColorStop(.64, '#080f1cf2'); shade.addColorStop(1, '#080f1c00');
  c.fillStyle = shade; c.fillRect(0, 0, 1200, 630);

  const white = '#f7faff', gold = '#ffcb57';
  function text(label, x, y, font, color, spacing = 0) {
    c.font = font; c.fillStyle = color; c.letterSpacing = spacing + 'px'; c.fillText(label, x, y);
  }
  function icon(path, x, y) {
    c.save(); c.translate(x, y); c.strokeStyle = gold; c.lineWidth = 2.8;
    c.lineJoin = c.lineCap = 'round'; c.stroke(new Path2D(path)); c.restore();
  }
  c.drawImage(badge, 60, 53, 100, 100);
  text('SierraBay12', 178, 116, 'bold 38px Arial', white, -1);
  text('INTERACTIVE MAP', 69, 266, 'bold 25px Arial', gold, 4);
  text(info().name, 62, 364, 'bold 94px Arial', white, -4);
  const away = index.filter(m => m.group === 'away').length;
  icon('M17 2A15 15 0 1 0 17 32A15 15 0 1 0 17 2 M2 15C-10 28 4 29 22 17S39 3 28 7', 68, 487);
  text(away + ' away sites', 121, 515, 'bold 30px Arial', white);
  for (const [x, color] of [[0, gold], [700, '#ed7351'], [930, '#518ce4'], [1110, '#b7ebfc']]) {
    c.fillStyle = color; c.fillRect(x, 618, 1200 - x, 12);
  }
  return card.toDataURL();
}

const site = process.argv[2] || 'dist';
const logo = readFileSync(new URL('./sierralogo.png', import.meta.url)).toString('base64');
const browser = await launch(site);
try {
  const page = await browser.open('#sierra', { width: 2400, height: 1800 });
  if (!await page.waitFor('map && atlas && glx.skyTex && level')) throw new Error('Missing map data: ' + page.errors.join(', '));
  await page.js(`
    state.anim = false;
    state.x = level.w * TILE / 2; state.y = level.h * TILE / 2;
    state.zoom = innerWidth * .84 / (level.w * TILE);
    redraw();
  `);
  if (!await page.waitFor('canvas.dataset.idle', 120000)) throw new Error('Map never finished drawing: ' + page.errors.join(', '));
  const data = await page.js(`return (${cover})('data:image/png;base64,${logo}')`);
  if (page.errors.length) throw new Error(page.errors.join(', '));
  writeFileSync(join(site, 'preview.png'), Buffer.from(data.split(',')[1], 'base64'));
} finally {
  await browser.close();
}
