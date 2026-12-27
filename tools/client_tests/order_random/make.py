"""Random pairs of overlapping sprites with one layer. Writes mini.dm and pairs.json; `python make.py read` tells which one was on top in shot.png."""
import json, os, random, sys
os.chdir(os.path.dirname(os.path.abspath(__file__)))
N, CELL, PX = 17, 4, 10     # 17x17 pairs, one pair per 4x4 tiles, 10 screen pixels per tile
if len(sys.argv) < 2:
    random.seed(5); pairs = []; code = []
    for i in range(N * N):
        kind = ['obj', 'big', 'scale', 'overlay', 'ownlayer', 'turf', 'pixelz'][i % 7]; tx, ty = (i % N) * CELL + 2, (i // N) * CELL + 2
        while True:
            a, b = ([tx + random.randint(0, 1), ty + random.randint(0, 1), random.randint(-20, 20), random.randint(-20, 20), 32, 1] for _ in range(2))
            if random.random() < .3: b[:2] = a[:2]
            if random.random() < .3: b[2:4] = a[2:4]
            if kind == 'big' and random.random() < .7: a[4] = 64
            if kind == 'scale': a[5] = random.choice((.5, 1.5, 2))
            box = []
            for x, y, px, py, size, sc in (a, b):
                x0, y0 = x * 32 + px + size / 2 - size * sc / 2, y * 32 + py + size / 2 - size * sc / 2; box.append((x0, y0, x0 + size * sc, y0 + size * sc))
            o = [max(box[0][0], box[1][0]), max(box[0][1], box[1][1]), min(box[0][2], box[1][2]), min(box[0][3], box[1][3])]
            if o[2] - o[0] > 9 and o[3] - o[1] > 9: break
        first = random.randint(0, 1); pairs.append(dict(kind=kind, a=a, b=b, first='AB'[first], at=[(o[0] + o[2]) / 2, (o[1] + o[3]) / 2]))
        def make(s, col, special):
            x, y, px, py, size, sc = s; ic = "'big.dmi'" if size == 64 else "'a.dmi'"
            if special and kind == 'overlay': return f'ovl({x},{y},{col},{px},{py},0)'
            if special and kind == 'ownlayer': return f'ovl({x},{y},{col},{px},{py},1)'
            if special and kind == 'turf': return f'tf({x},{y},{col},{px},{py})'
            if special and kind == 'pixelz': return f'pz({x},{y},{col},{px},{py})'
            return f'sq({x},{y},{col},{px},{py},{ic},{sc})'
        two = [make(a, 'R', True), make(b, 'G', False)]; code += two if first == 0 else two[::-1]
    json.dump(pairs, open('pairs.json', 'w'))
    s = open('../order_keys/mini.dm').read(); head = s[:s.index('/proc/sq(')].replace('maxx = 23', 'maxx = 69').replace('maxy = 23', 'maxy = 69').replace('"23x23"', '"69x69"').replace('x == 23 && y == 23', 'x == 69 && y == 69').replace('locate(12, 12, 1)', 'locate(35, 35, 1)\n\twinset(src, "map", "icon-size=10")')
    chunks = [code[i:i + 60] for i in range(0, len(code), 60)]
    open('mini.dm', 'w', newline='\n').write(head + '''#define R "#ff0000"
#define G "#00ff00"
/proc/sq(x, y, col, px, py, ic, sc)
	var/obj/t/O = new; O.icon = ic; O.icon_state = "white"; O.color = col; O.pixel_x = px; O.pixel_y = py; if(sc != 1) O.transform = matrix(sc, 0, 0, 0, sc, 0); O.loc = locate(x, y, 1)
/proc/ovl(x, y, col, px, py, own)
	var/obj/t/O = new; if(own) O.layer = 2; O.loc = locate(x, y, 1); var/image/I = ov("white", col); if(own) I.layer = 3; I.pixel_x = px; I.pixel_y = py; O.overlays += I
/proc/tf(x, y, col, px, py)
	var/turf/T = locate(x, y, 1); T.color = col; T.layer = 3; T.plane = 1; T.pixel_x = px; T.pixel_y = py
/proc/pz(x, y, col, px, py)
	var/obj/t/O = new; O.icon_state = "white"; O.color = col; O.pixel_w = px; O.pixel_z = py; O.loc = locate(x, y, 1)
''' + ''.join(f'/proc/part{i}()\n' + ''.join(f'\t{c}\n' for c in ch) for i, ch in enumerate(chunks)) + '/world/New()\n\t..()\n' + ''.join(f'\tpart{i}()\n' for i in range(len(chunks))))
else:
    from PIL import Image
    im = Image.open('shot.png').convert('RGB'); pairs = json.load(open('pairs.json')); out = []
    for p in pairs:
        x, y = (p['at'][0] - 32) / 32 * PX, 69 * PX - (p['at'][1] - 32) / 32 * PX; c = im.getpixel((int(x), int(y))); p['top'] = 'A' if c[0] > 200 and c[1] < 60 else 'B' if c[1] > 200 and c[0] < 60 else str(c); out.append(p)
    json.dump(out, open('result.json', 'w')); import collections; print(im.size, collections.Counter((p['kind'], p['top']) for p in out))
