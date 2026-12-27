import json, itertools, math, os, collections
os.chdir(os.path.dirname(os.path.abspath(__file__))); P = json.load(open('result.json'))
def pos(s, corner):
    x, y, px, py, size, sc = s; x = x * 32 + px; y = y * 32 + py
    if corner == 'box': x += size / 2 - size * sc / 2; y += size / 2 - size * sc / 2
    if corner == 'centre': x += size / 2; y += size / 2
    if corner == 'tile': x = s[0] * 32; y = s[1] * 32
    return x, y
rounds = {'raw': lambda v: v, 'floor': lambda v: math.floor(v / 32), 'round': lambda v: math.floor(v / 32 + .5), 'f4': lambda v: math.floor(v / 4), 'f8': lambda v: math.floor(v / 8), 'f16': lambda v: math.floor(v / 16)}
def last(p): return 'B' if p['first'] == 'A' else 'A'
def bytile(p, sx, sy):      # map order of the tiles, then contents
    a, b = p['a'], p['b']
    if a[1] != b[1]: return 'A' if (a[1] - b[1]) * sy > 0 else 'B'
    if a[0] != b[0]: return 'A' if (a[0] - b[0]) * sx > 0 else 'B'
    return last(p)
ties = {'created': last, 'tile++': lambda p: bytile(p, 1, 1), 'tile--': lambda p: bytile(p, -1, -1), 'tile+-': lambda p: bytile(p, 1, -1), 'tile-+': lambda p: bytile(p, -1, 1)}
def test(kinds):
    res = []; S = [p for p in P if p['kind'] in kinds and p['top'] in 'AB']
    for corner in ('low', 'box', 'centre', 'tile'):
        for (rn, r), order, sx, sy, (tn, t) in itertools.product(rounds.items(), ('yx', 'xy', 'y'), (1, -1), (1, -1), ties.items()):
            ok = 0
            for p in S:
                a, b = pos(p['a'], corner), pos(p['b'], corner); ka = (r(a[1]) * sy, r(a[0]) * sx); kb = (r(b[1]) * sy, r(b[0]) * sx)
                if order == 'xy': ka, kb = ka[::-1], kb[::-1]
                if order == 'y': ka, kb = ka[:1], kb[:1]
                g = t(p) if ka == kb else 'A' if ka < kb else 'B'; ok += g == p['top']
            res.append((ok, corner, rn, order, 'small x on top' if sx > 0 else 'big x', 'low y on top' if sy > 0 else 'high y', tn))
    res.sort(key=lambda r: -r[0]); print(kinds, len(S)); [print('  ', *r) for r in res[:6]]
for k in (['obj'], ['obj', 'big'], ['scale'], ['pixelz'], ['turf'], ['overlay'], ['ownlayer']): test(k)
print('--- the rule: floor of the tile position with pixel_x and pixel_y, low y on top, then small x on top, then tile order, then contents; variants for A')
def key(s, off): return (math.floor((s[1] * 32 + s[3] * off) / 32), math.floor((s[0] * 32 + s[2] * off) / 32))
for kind in ('obj', 'big', 'scale', 'pixelz', 'turf', 'overlay', 'ownlayer'):
    S = [p for p in P if p['kind'] == kind]
    for name, off, force in (('own offset', 1, None), ('offset ignored', 0, None), ('A always under', 0, 'B')):
        ok = 0
        for p in S:
            a, b = key(p['a'], off), key(p['b'], 1); ok += (force or (bytile(p, 1, 1) if a == b else 'A' if a < b else 'B')) == p['top']
        print(kind, name, ok, 'of', len(S))
