"""Prints everything the dump knows about a tile. usage: python show_tile.py <work dir> <dump name> <x> <y> <z>"""
import sys
import build
root, run, x, y, z = sys.argv[1].replace('\\', '/').rstrip('/') + '/', sys.argv[2], *sys.argv[3:6]
d = build.Dump(root, run)
def show(i, depth):
    a = d.looks.get(i)
    if not a:
        return print('  ' * depth, i, 'nothing')
    m = [round(float(v), 2) for v in a.matrix.reshape(-1)]
    simple = a.matrix[4].any() or any(m[r * 4 + c] for r in range(4) for c in range(4) if r != c)
    print('  ' * depth, a.icon.split('/')[-1], repr(a.state), f'dir {a.dir}{"!" if a.fixed else ""} at {a.px:g},{a.py:g} shift {a.shift} plane {a.plane} layer {a.layer:g} blend {a.blend} flags {a.flags} colour', m if simple else [m[0], m[5], m[10], m[15]], a.filters or '', a.source or '', '' if a.transform == build.NO_TRANSFORM else a.transform)
    for k in a.underlays:
        show(k, depth + 2)
    for k in a.overlays:
        show(k, depth + 1)
for p in d.tiles[int(z)]:
    if p[1] == x and p[2] == y:
        print(d.text[int(p[4])], 'light', p[5][:200])
        for it in p[6].split(';'):
            aid, t, n, f, *vis = it.split(',')
            print('*', d.text[int(t)], repr(d.text[int(n)]), 'flags', f, vis or '')
            show(aid, 1)
