// Added to the page by compare.py: draws every place at the scale of the game and sends the pictures back.
(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const post = (name, body) => fetch('/' + name, { method: 'POST', body });
  window.onerror = (m, f, l) => { post('note', `${m} ${f}:${l}`); };
  document.body.classList.add('closed');
  Object.assign(canvas.style, { width: SIZE[0] + 'px', height: SIZE[1] + 'px', inset: '0 auto auto 0' });
  state.anim = false; skyMoves = false;
  while (!atlas || !level || !glx.skyTex) await wait(50);
  for (const s of SHOTS) {
    if (state.map !== s.map) { openMap(s.map); while (!level) await wait(20); }
    openLevel(s.level, false);
    if (WALK) { // the client of the comparison has no body and no night sight
      walker = null; darksight = () => null; if (!walking) startWalk(); moveTo(s.level, s.x, s.y, false); walking.t0 = -1e9;       // no glide
    } else Object.assign(state, { zoom: 1 / devicePixelRatio, x: (s.x - level.box[0] + .5) * TILE, y: (s.y - level.box[1] + .5) * TILE });
    for (let i = 0; i < 500; i++) { draw(); if (canvas.dataset.idle) break; }
    await post(s.name, canvas.toDataURL('image/png'));
  }
  const error = gl.getError(); if (error) await post('note', 'WebGL error ' + error);
  await post('end', '');
})();
