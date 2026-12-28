"""Compare the turf of every tile of the site with the dmm file it came from. usage: python verify.py [--repo DIR] [--site DIR]"""
import argparse
import json
import os
import re
import sys

import update

SKIP = '/turf/unsimulated/mask', '/turf/simulated/floor/fixed/alium/ruin'         # random caves; a floor that falls out by chance


def read_dmm(path):
    """List of levels, {(x, y): turf type} with coordinates from the bottom left corner"""
    s, keys = open(path, encoding='utf-8', errors='replace').read().replace('\r\n', '\n'), {}
    for m in re.finditer(r'^"([a-zA-Z]+)" = \((.*?)\)\n(?=["(\n])', s, re.S | re.M):
        t = re.findall(r'(?:^|[,\n(}])\s*(/turf[\w/]*)', m[2])
        keys[m[1]] = t[-1] if t else ''
    size, levels = len(next(iter(keys))), {}
    for m in re.finditer(r'\((\d+),(\d+),(\d+)\) = \{"\n?(.*?)\n?"\}', s, re.S):
        x, y, z = map(int, m.groups()[:3])
        for j, row in enumerate(m[4].split('\n')):
            for i in range(0, len(row), size):
                levels.setdefault(z, {})[(x + i // size, j + y)] = keys.get(row[i:i + size], '?')
    out = []
    for z in sorted(levels):
        top = max(y for _, y in levels[z])
        out.append({(x, top - y + 1): t for (x, y), t in levels[z].items()})
    return out


def compare(level, types, sources):
    """The best match among the levels of the files: (share of equal tiles, how many were compared)"""
    turf, a, res = {}, level['atoms'], []
    for i in range(0, len(a), 6):
        t = types[a[i + 3]]
        if t.startswith('/turf'):
            turf.setdefault((a[i], a[i + 1]), t)
    for q in sources:
        k = [c for c in turf if q.get(c) and 'noop' not in q[c] and q[c] not in SKIP]      # noop leaves the ground of the planet
        res.append((sum(q[c] == turf[c] for c in k) / len(k) if k else 0, len(k)))
    return max(res)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', default=update.REPO, help='checkout of the game')
    ap.add_argument('--site', default=update.SITE)
    o = ap.parse_args()
    text = open(os.path.join(o.site, 'maps.js'), encoding='utf-8').read()
    (index, _), bad = json.loads('[' + text[text.index('(') + 1:text.rindex(')')] + ']'), 0        # the list and the build
    for m in index:
        s = open(os.path.join(o.site, 'maps', m['id'] + '.js'), encoding='utf-8').read()
        d = json.loads(s[s.index(',{') + 1:s.rindex(')')])
        sources = [l for f in m['file'].split(', ') for l in read_dmm(os.path.join(o.repo, f))]
        best = [compare(l, d['types'], sources) for l in d['levels']]
        wrong = any(b <= .85 and n for b, n in best)
        bad += wrong
        print(f"{m['id']:30}", ' '.join(f'{b:.1%} of {n}' for b, n in best), '   <-- check' if wrong else '')
    print('maps', len(index), 'to check', bad)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
