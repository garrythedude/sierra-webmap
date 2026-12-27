"""One picture with the largest differences: client on the left, site on the right. usage: python look.py <work dir> <picture.png> <place>..."""
import sys
import numpy as np
from PIL import Image
work, out, *names = sys.argv[1:]
K, S, W = 4, 96, 736        # windows per place, their size, size of a picture


def windows(name):
    im = Image.open(f'{work}/result/{name}.png')
    a, b = (np.asarray(im.crop((x, 0, x + W, W))).astype(int) for x in (0, W + 10))
    d = np.abs(a - b).max(2)
    d[d < 13] = 0
    t = Image.new('RGB', (S * 4 + 6, (S * 2 + 6) * K), (90, 90, 90))
    for i in range(K):
        c = np.pad(d.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        w = c[S:, S:] - c[:-S, S:] - c[S:, :-S] + c[:-S, :-S]
        y, x = np.unravel_index(w.argmax(), w.shape)
        print(name, 'pixel', int(x), int(y), 'sum', int(w.max()))
        d[y:y + S, x:x + S] = 0
        for j, off in enumerate((0, W + 10)):
            t.paste(im.crop((off + x, y, off + x + S, y + S)).resize((S * 2, S * 2), 0), (j * (S * 2 + 6), i * (S * 2 + 6)))
    return t


tiles = [windows(n) for n in names]
w, h = tiles[0].size
sheet = Image.new('RGB', ((w + 20) * min(4, len(tiles)), (h + 20) * ((len(tiles) + 3) // 4)), (30, 120, 60))
for i, t in enumerate(tiles):
    sheet.paste(t, ((i % 4) * (w + 20), (i // 4) * (h + 20)))
sheet.save(out)
