"""Turn server dumps into the data of the static web map: atlas.js, sky.js, maps.js and maps/<id>.js.

usage: python build.py <work dir> <site dir> <dump name>...

The work dir holds game/ (icons) and dump/, see update.py. The drawing rules of BYOND used here were
checked in client_tests/. The order of the atoms in a map file is the order of drawing inside one plane and layer.
"""
import base64
import collections
import copy
import hashlib
import io
import json
import math
import os
import re
import sys

import numpy as np
from PIL import Image

WORLD, ATLAS, SKY = 200, 4096, 736
RESET_COLOR, RESET_ALPHA, RESET_TRANSFORM, KEEP_TOGETHER, KEEP_APART = 2, 4, 8, 32, 64      # appearance flags
VIS_INHERIT_ICON, VIS_INHERIT_STATE, VIS_INHERIT_DIR, VIS_INHERIT_LAYER, VIS_INHERIT_PLANE, VIS_UNDERLAY, VIS_HIDE = 1, 2, 4, 8, 16, 64, 128
FLOAT_PLANE = -32767
HIDDEN, MIMIC, SHADE, DENSE, OPAQUE, BORDER, NOFALL, COVERED = 1, 2, 4, 8, 16, 32, 64, 128  # flags of an atom in the dump
FRAME = {2: 0, 1: 1, 4: 2, 8: 3, 6: 4, 10: 5, 5: 6, 9: 7}
FRAME4 = {2: 0, 1: 1, 4: 2, 8: 3, 6: 2, 10: 3, 5: 2, 9: 3}                                  # 4-dir states use east/west for diagonals
IDENT = np.vstack([np.eye(4), np.zeros(4)])
NO_TRANSFORM = (1, 0, 0, 0, 1, 0)


# ---------------------------------------------------------------- icons
def load_dmi(path):
    """(image, width, height, {state: (first cell, dirs, frames, delays, loop, rewind)})"""
    im = Image.open(path)
    im.load()
    text, w, h, states, cur, i = im.info.get('Description') or '', 32, 32, {}, None, 0
    found = []
    for line in text.splitlines():
        k, _, v = line.partition('=')
        k, v = k.strip(), v.strip()
        if k == 'width':
            w = int(v)
        elif k == 'height':
            h = int(v)
        elif k == 'state':
            cur = dict(name=re.sub(r'\\(.)', r'\1', v[1:-1]), dirs=1, frames=1, delay='', loop=0, rewind=0, movement=0)
            found.append(cur)
        elif cur and k == 'delay':
            cur['delay'] = v
        elif cur and k in cur:
            cur[k] = int(float(v))
    if not text:
        w, h = im.size
        found = [dict(name='', dirs=1, frames=1, delay='', loop=0, rewind=0, movement=0)]
    for s in found:
        n = s['frames']
        delays = [float(d) for d in s['delay'].split(',') if d] or [1.0]
        delays = (delays + [delays[-1]] * n)[:n]
        if s['name'] not in states and not s['movement']:       # a movement state shows only on a moving mob
            states[s['name']] = (i, s['dirs'], n, delays, s['loop'], s['rewind'])
        i += s['dirs'] * n
    return im.convert('RGBA'), w, h, states


class Atlas:
    """Sprites of all maps in one image. Animations are lists of sprites with one size and one place."""

    def __init__(self, root):
        self.root, self.by_key, self.by_hash, self.items, self.icons, self.short, self.missing = root, {}, {}, [], {}, None, collections.Counter()
        self.anims, self.anim_ids = [], {}

    def icon(self, run, ic):
        generated = ic.startswith('gen:')
        key = (run, ic) if generated else ic
        if key not in self.icons:
            p = f'{self.root}dump/{run}/gen/{ic[4:]}.dmi' if generated else f'{self.root}game/{ic}'
            if '/' not in ic and not generated:     # found by the compiler through FILE_DIR
                if self.short is None:
                    self.short = {f: os.path.join(r, f) for r, _, fs in os.walk(self.root + 'game') for f in fs if f.endswith('.dmi')}
                p = self.short.get(ic, p)
            try:
                self.icons[key] = load_dmi(p)
            except Exception as e:
                self.icons[key] = None
                self.missing[f'{ic}: {type(e).__name__}'] += 1
        return self.icons[key]

    def state(self, run, ic, state):
        """Name of the state the client draws: a missing one falls back to the unnamed state."""
        d = self.icon(run, ic)
        if not d:
            return None
        return state if state in d[3] else ('' if '' in d[3] else None)

    def cells(self, run, ic, state, dr):
        im, w, h, states = self.icon(run, ic)
        start, dirs, frames, delays, loop, rewind = states[state]
        d, n = 0 if dirs == 1 else (FRAME4 if dirs == 4 else FRAME).get(dr, 0), im.width // w
        out = []
        for f in range(frames):
            i = start + f * dirs + d
            x, y = (i % n) * w, (i // n) * h
            out.append(im.crop((x, y, x + w, y + h)))
        return out, w, h, delays, loop, rewind

    def add(self, image):
        key = hashlib.md5(image.tobytes() + str(image.size).encode()).digest()
        if key not in self.by_hash:
            self.by_hash[key] = len(self.items)
            self.items.append(image)
        return self.by_hash[key]

    def sprite(self, run, ic, state, dr):
        """(id, x offset, y offset of the bottom left corner, width, height) or None when there is nothing to draw.
        A negative id is an animation: -1 - its number. The offsets keep the place of the trimmed part."""
        key = (run if ic.startswith('gen:') else '', ic, state, dr)
        if key in self.by_key:
            return self.by_key[key]
        cells, w, h, delays, loop, rewind = self.cells(run, ic, state, dr)
        order = list(range(len(cells)))
        if rewind:
            order += order[-2:0:-1] if not loop else order[-2::-1]
        if loop:                    # finite animations are over long before anybody looks: their last frame stays
            order = order[-1:]
        boxes = [b for b in (cells[i].getchannel('A').getbbox() for i in set(order)) if b]
        if not boxes:
            self.by_key[key] = None
            return None
        box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
        ids = {i: self.add(cells[i].crop(box)) for i in set(order)}
        if len(set(ids.values())) == 1:
            i = ids[order[0]]
        else:
            anim = (tuple(ids[i] for i in order), tuple(round(max(delays[i], .1), 2) for i in order))
            if anim not in self.anim_ids:
                self.anim_ids[anim] = len(self.anims)
                self.anims.append(anim)
            i = -1 - self.anim_ids[anim]
        self.by_key[key] = r = (i, box[0], h - box[3], w, h)
        return r

    def first(self, i):
        return self.items[i if i >= 0 else self.anims[-1 - i][0][0]]

    def pack(self):
        order = sorted(range(len(self.items)), key=lambda i: (-self.items[i].height, -self.items[i].width))
        out, rects, x, y, row = Image.new('RGBA', (ATLAS, ATLAS)), [None] * len(self.items), 0, 0, 0
        for i in order:
            c = self.items[i]
            if x + c.width + 1 > ATLAS:
                x, y, row = 0, y + row + 1, 0
            if y + c.height > ATLAS:
                sys.exit('the atlas is full')
            out.paste(c, (x, y))
            rects[i] = (x, y, c.width, c.height)
            x, row = x + c.width + 1, max(row, c.height)
        return out.crop((0, 0, ATLAS, min(ATLAS, y + row))), rects


# ---------------------------------------------------------------- colours and transforms
def color_matrix(col, alpha):
    m = IDENT.copy()
    if col:
        c = json.loads(col)
        if isinstance(c, str):
            h = c.lstrip('#')
            h = ''.join(a * 2 for a in h) if len(h) in (3, 4) else h
            try:
                v = [int(h[i:i + 2], 16) / 255 for i in range(0, len(h), 2)]
                m[:4, :4] = np.diag((v + [1])[:4])
            except ValueError:
                pass
        elif not any(isinstance(x, str) for x in c):
            c = [x or 0 for x in c]
            if len(c) in (16, 20):
                m[:len(c) // 4] = np.array(c, float).reshape(-1, 4)
                return m            # the alpha of the atom reads as a part of the matrix, it is already there
            elif len(c) in (9, 12):
                a = np.array(c, float).reshape(-1, 3)
                m[:3, :3] = a[:3]
                m[4, :3] = a[3] if len(a) == 4 else 0
    m[:, 3] *= alpha / 255
    return m


def chain(first, then):
    """color matrix that applies `first`, then `then`"""
    r = first @ then[:4]
    r[4] += then[4]
    return r


def affine(a, b):
    """a, then b. BYOND layout (a,b,c / d,e,f): x'=ax+by+c, y'=dx+ey+f"""
    return tuple(round(v, 4) for v in (a[0] * b[0] + a[3] * b[1], a[1] * b[0] + a[4] * b[1], a[2] * b[0] + a[5] * b[1] + b[2],
                                       a[0] * b[3] + a[3] * b[4], a[1] * b[3] + a[4] * b[4], a[2] * b[3] + a[5] * b[4] + b[5]))


# ---------------------------------------------------------------- dumps
CABLE, AIR, PIPE, DISPOSAL, MACHINE = 1, 2, 4, 8, 8      # bits of what the site shows and hides apart, see NETS in app.js; MACHINE is a flag of an atom
BLACK, OUTLINE = .3, np.array([[0, 0, 0, 0]] * 3 + [[0, 0, 0, 1], [.8, .82, .86, 0]])       # the brightest colour of a black pipe, the colour of the line around it


def net_of(t, joined=()):
    """Rows of the site that show an atom of the type `t`. A machine on pipes belongs to the pipes it is joined to."""
    if t.startswith('/obj/structure/cable') or t.startswith('/obj/machinery/power/terminal'):
        return CABLE
    if t.startswith('/obj/structure/disposalpipe'):
        return DISPOSAL
    if t.startswith('/obj/machinery/atmospherics/pipe/'):
        return AIR if re.search(r'/(supply|scrubbers)\b', t) else PIPE
    if is_machine(t):
        nets = 0
        for pipe in joined:
            nets |= net_of(pipe)
        return nets or (AIR if re.search(r'/vent_(pump|scrubber)\b|/shutoff/(supply|scrubbers)\b', t) else PIPE)
    return 0


def is_machine(t):
    return t.startswith(('/obj/machinery/atmospherics/', '/obj/machinery/meter')) and not t.startswith('/obj/machinery/atmospherics/pipe/')


class Look:
    """One row A of the dump: the look of an atom or of an overlay"""
    __slots__ = 'id icon state dir fixed px py matrix alpha layer plane blend transform flags overlays underlays shift target source filters'.split()

    def __init__(self, p):
        self.id, self.icon, self.state, self.dir, self.fixed = p[1], p[2], p[3], int(p[4]), p[5] == '1'
        self.px, self.py, self.alpha = float(p[6]), float(p[7]), float(p[9])
        self.matrix = color_matrix(p[8], self.alpha)
        self.layer, self.plane, self.blend = float(p[10]), int(float(p[11])), int(p[12])
        self.transform = tuple(map(float, p[13].split(','))) if p[13] else NO_TRANSFORM
        self.flags = int(p[14])
        self.overlays, self.underlays = (list(filter(None, p[i].split(','))) for i in (15, 16))
        self.shift = math.floor(float(p[17]) / 32), math.floor(float(p[18]) / 32)
        self.target, self.source, self.filters = p[19], p[20], list(filter(None, p[21].split(',')))


class Dump:
    """One server run: looks, texts and tiles by z-level"""

    def __init__(self, root, run):
        folder = f'{root}dump/{run}/'
        self.run, self.looks, self.text, self.tiles, self.space = run, {}, {}, collections.defaultdict(list), {}
        self.walker, self.lit, self.swap = None, {}, {}         # the second part, all lamps on: {(x, y, z): light}, {(x, y, z, number on the tile): (look, vis)}
        self.bare, self.joined = {}, {}                         # and without the floor: {the same: (look, vis)}, {(x, y, z, type of a machine): its nets}
        self.log = open(folder + 'log.txt', encoding='utf-8', errors='replace').read()
        joined = []
        for line in open(folder + 'dump.tsv', encoding='utf-8', errors='replace', newline='\n'):
            p = line.rstrip('\n').split('\t')
            if p[0] == 'A' and len(p) == 22:
                self.looks[p[1]] = Look(p)
            elif p[0] == 'S':
                self.text[int(p[1])] = p[2]
            elif p[0] == 'T' and len(p) == 7:
                self.tiles[int(p[3])].append(p)
            elif p[0] == 'K' and len(p) == 4:
                self.space[int(p[1])] = (p[2], p[3] == '1')
            elif p[0] == 'P' and len(p) == 2:
                self.walker = p[1]
            elif p[0] == 'L' and len(p) == 5:
                self.lit[p[1], p[2], p[3]] = p[4]
            elif p[0] == 'N' and len(p) == 7:
                self.swap[p[1], p[2], p[3], int(p[4])] = p[5], p[6]
            elif p[0] == 'W' and len(p) == 8:
                self.bare[p[1], p[2], p[3], int(p[4])] = p[5], p[6]
                if p[7]:
                    joined.append((*p[1:4], int(p[4]), [self.text[int(i)] for i in p[7].split(',')]))
            elif p[0]:
                raise SystemExit(f'bad row in {run}: {line[:200]!r}')
        rows = {tuple(p[1:4]): p[6] for t in self.tiles.values() for p in t} if joined else {}
        for x, y, z, n, types in joined:
            t = self.text[int(rows[x, y, z].split(';')[n].split(',')[1])]
            self.joined[int(x), int(y), int(z), t] = net_of(t, types)

    def nets(self, t, x, y, z, mimic):
        """Like net_of(), with the pipes that the machine is joined to. A copy on a deck above has those of its machine."""
        if is_machine(t):
            for k in range(z, 0, -1) if mimic else (z,):
                if (x, y, k, t) in self.joined:
                    return self.joined[x, y, k, t]
        return net_of(t)


class Table:
    """List of unique values"""

    def __init__(self):
        self.ids, self.list = {}, []

    def __call__(self, k):
        if k not in self.ids:
            self.ids[k] = len(self.list)
            self.list.append(k)
        return self.ids[k]


Parent = collections.namedtuple('Parent', 'dir state px py matrix layer plane transform')
Prim = collections.namedtuple('Prim', 'sprite x y w h matrix layer plane blend transform')


class MapBuilder:
    def __init__(self, dump, atlas):
        self.dump, self.atlas, self.cache, self.notes = dump, atlas, {}, collections.Counter()
        self.colors, self.xf, self.order, self.prims, self.looks, self.text, self.types = (Table() for _ in range(7))

    # -------------------------------- looks
    def look(self, aid, vis='', solid=False):
        """Number of the flat list of sprites of an atom. `vis` is what the atom shows through vis_contents.
        `solid` is the look of a pipe that is shown over the floor: whole, joined and with a line around a black one."""
        key = (aid, vis, solid)
        if key not in self.cache:
            out, a = [], self.dump.looks.get(aid)
            if a:
                self.emit(a, None, out, [v.split(':') for v in vis.split(',') if v], solid)
            if solid:
                out = [q for p in out if p.sprite >= 0 and p.matrix[:3, :3].max() <= BLACK and not p.matrix[4].any() for q in self.outline(p)] + out
            self.cache[key] = self.looks(tuple(self.prim(p) for p in out))
        return self.cache[key]

    def emit(self, a, parent, out, vis=(), solid=False, float_layer=False, float_plane=False, own_dir=False):
        """Adds the sprites of `a` and of everything on it to `out`, bottom first."""
        dr, state, px, py, layer, plane, t = a.dir, a.state, a.px, a.py, a.layer, a.plane, a.transform
        m = a.matrix
        if solid:                   # things under the floor are drawn whole
            m = m.copy()
            m[:, 3] = m[:, 3] * 255 / a.alpha if a.alpha else m[:, 3]
        if parent:
            if not a.fixed and not own_dir:
                dr = parent.dir
            state = state or parent.state
            px, py = px + parent.px, py + parent.py
            if layer < 0 or float_layer:
                layer = parent.layer
            if float_plane:
                plane = parent.plane
            elif plane < -10000:
                plane = parent.plane + plane - FLOAT_PLANE
            m = chain(m, self.inherited(a.flags, parent.matrix))
            if not a.flags & RESET_TRANSFORM:
                t = affine(t, parent.transform)
        together = a.flags & KEEP_TOGETHER and (a.overlays or a.underlays or vis)
        me = Parent(dr, state, px, py, IDENT if together else m, layer, plane, t)

        looks = self.dump.looks
        ends = [looks[i] for i in a.underlays if i in looks]
        kids = [(k, 0, True) for k in (self.joined(ends) if solid else ends)] + [(looks[i], 0, False) for i in a.overlays if i in looks]
        kids += [(looks[i], int(f) | 1 << 16, bool(int(f) & VIS_UNDERLAY)) for i, f in vis if i in looks and not int(f) & VIS_HIDE]
        kids.sort(key=lambda k: min(k[0].layer, 0))         # float layers sort inside the parent
        mine, apart = [], []
        for under in (True, False):
            for k, vf, below in kids:
                if below != under:
                    continue
                if k.source:                                # a copy of a finished picture, used by emissive blockers
                    apart.append(('copy', k))
                    continue
                args = dict(float_layer=bool(vf & VIS_INHERIT_LAYER), float_plane=bool(vf & VIS_INHERIT_PLANE), own_dir=bool(vf) and not vf & VIS_INHERIT_DIR)
                if together and (k.flags & KEEP_APART or (k.plane > -10000 and k.plane != plane)):
                    apart.append(('own', k, args))
                else:
                    self.emit(k, me, mine, **args)
            if under and a.icon:
                p = self.own_sprite(a, me)
                if p:
                    mine.append(p)
        if together:                # overlays on other planes stay on them, the rest becomes one picture on the layer of the parent
            group = sorted((p for p in mine if p.plane == plane), key=lambda p: p.layer)
            others = [p._replace(matrix=chain(p.matrix, m)) for p in mine if p.plane != plane]      # deeper ones
            mine = self.flatten(group, m, layer) + others
        out += mine
        whole = [p for p in mine if p.plane == plane]
        me = me._replace(matrix=m)
        for kind, k, *args in apart:
            if kind == 'own':
                self.emit(k, me, out, **args[0])
            else:
                own = chain(k.matrix, self.inherited(k.flags, m))
                target = plane if k.plane < -10000 else k.plane
                out += [p._replace(matrix=chain(p.matrix, own), plane=target, layer=layer if k.layer < 0 else k.layer, blend=k.blend) for p in whole]
        if a.filters and not parent:
            self.notes['filter ' + '+'.join(sorted(set(a.filters)))] += 1

    @staticmethod
    def joined(ends):
        """The ends of a pipe without gaps. Under a floor the game draws them as going down. It also draws a broken end over every
        connected one of a manifold, because add_underlay() returns nothing."""
        linked, out = {k.dir for k in ends if k.state.startswith(('intact', 'down'))}, []
        for k in ends:
            if k.icon.endswith('/pipe_underlays.dmi'):
                if k.state.startswith('exposed') and k.dir in linked:
                    continue
                if k.state.startswith('down'):
                    k = copy.copy(k)
                    k.state = 'intact' + k.state[4:]
            out.append(k)
        return out

    def outline(self, p):
        """A light line around a black pipe, right under all pipes of its layer. Without it the pipe is lost on a dark floor.
        The line is half a pixel wide: the shape of the pipe moved to four sides. gather() in render.js looks for the halves."""
        return [p._replace(x=p.x + x, y=p.y + y, matrix=OUTLINE, layer=p.layer - .0005) for x in (-.5, .5) for y in (-.5, .5)]

    @staticmethod
    def inherited(flags, matrix):
        if flags & RESET_COLOR and flags & RESET_ALPHA:
            return IDENT
        if flags & RESET_COLOR:
            x = IDENT.copy()
            x[3, 3] = matrix[3, 3]
            return x
        if flags & RESET_ALPHA:
            x = matrix.copy()
            x[3, 3] = 1
            return x
        return matrix

    def own_sprite(self, a, me):
        name = self.atlas.state(self.dump.run, a.icon, me.state)
        s = name is not None and self.atlas.sprite(self.dump.run, a.icon, name, me.dir)
        if not s:
            return None
        i, ox, oy, w, h = s
        return Prim(i, me.px + ox + me.transform[2], me.py + oy + me.transform[5], w / 2 - ox, h / 2 - oy, me.matrix, me.layer, me.plane, a.blend, me.transform[:2] + me.transform[3:5])

    def flatten(self, group, m, layer):
        """A KEEP_TOGETHER group: colour and alpha apply to the finished picture. It matters where sprites overlap and alpha is below 1."""
        out = [p._replace(matrix=chain(p.matrix, m), layer=layer) for p in group]
        if len(group) < 2 or m[3, 3] >= .999:
            return out
        if any(p.transform != (1, 0, 0, 1) or p.sprite < 0 or p.blend not in (0, 1) for p in group):
            self.notes['group with alpha drawn sprite by sprite'] += 1
            return out
        x0, y0 = min(math.floor(p.x) for p in group), min(math.floor(p.y) for p in group)
        x1, y1 = (max(math.floor(v) + s for v, s in ((getattr(p, c), self.atlas.first(p.sprite).size[k]) for p in group)) for c, k in (('x', 0), ('y', 1)))
        picture = Image.new('RGBA', (x1 - x0, y1 - y0))
        for p in group:
            c = self.atlas.first(p.sprite)
            v = np.asarray(c).astype(float) / 255
            v = np.where(v[..., 3:] > 0, np.clip(v @ p.matrix[:4] + p.matrix[4], 0, 1), 0)
            layer_im = Image.new('RGBA', picture.size)
            layer_im.paste(Image.fromarray((v * 255 + .5).astype(np.uint8), 'RGBA'), (math.floor(p.x) - x0, y1 - math.floor(p.y) - c.height))
            picture = Image.alpha_composite(picture, layer_im)
        self.notes['groups with alpha'] += 1
        return [group[0]._replace(sprite=self.atlas.add(picture), x=x0, y=y0, w=0, h=0, matrix=m, layer=layer)]

    def prim(self, p):
        flat = p.transform == (1, 0, 0, 1)
        return self.prims((p.sprite, round(p.x, 2), round(p.y, 2), self.xf((1, 0, 0, 1, 0, 0) if flat else (*p.transform, round(p.w, 1), round(p.h, 1))),
                           self.colors(tuple(round(float(v), 3) for v in p.matrix.reshape(-1))), self.order((p.plane, round(p.layer, 4))), p.blend))

    # -------------------------------- levels
    def level(self, z, ox, oy, w=WORLD, h=WORLD):
        """Atoms, light and walking data of one z-level. Coordinates become those of the dmm file."""
        found, W, area = [], WORLD + 2, []
        full, walk = np.ones((WORLD + 1, WORLD + 1), np.uint8), np.zeros((WORLD + 1, WORLD + 1), np.uint16)
        lum, lit = np.zeros((W, W, 3), np.uint8), np.zeros((W, W, 3), np.uint8)       # as the crew left the lamps and with all lamps on
        for p in self.dump.tiles[z]:
            x, y = int(p[1]), int(p[2])
            if not (1 <= x - ox <= w and 1 <= y - oy <= h):     # the server keeps its own things outside of the map file
                continue
            for to, light in ((lum, p[5]), (lit, self.dump.lit.get((p[1], p[2], p[3]), p[5]))):
                state, _, c = light.partition(':')
                if state == 'none':
                    continue
                full[y, x] = 0
                if c:
                    v = np.clip(np.array(json.loads(c), float).reshape(5, 4)[:4, :3], 0, 1) * 255
                else:
                    v = np.tile({'black': (0, 0, 0), 'tubedefault': (244, 254, 254)}.get(state, (255, 255, 255)), (4, 1))
                to[y, x], to[y, x + 1], to[y + 1, x], to[y + 1, x + 1] = v      # SW, SE, NW, NE
            area.append((x - ox, y - oy, self.text(self.dump.text[int(p[4])])))
            atoms = []
            for n, it in enumerate(filter(None, p[6].split(';'))):
                aid, t, name, f, *vis = it.split(',')
                f, t = int(f), self.dump.text[int(t)]
                atoms.append((t, f))
                if f & COVERED:         # belongs to another tile, matters here only for walking
                    continue
                if t == '/atom/movable/openspace/multiplier':
                    f |= SHADE
                look = self.dump.looks.get(aid)
                dx, dy = look.shift if look and n else (0, 0)
                # turfs are under things of the same layer; then the lower row is on top, then the left column, then the order of tiles and of contents
                key = (n > 0, -(y + dy), -(x + dx), y, x, n)
                net, look, place = self.dump.nets(t, x, y, z, f & MIMIC), (aid, ','.join(vis)), (p[1], p[2], p[3], n)
                whole = self.look(*self.dump.bare.get(place, look), True) if net else None
                own, new = whole if net and f & HIDDEN else self.look(*look), self.dump.swap.get(place)
                flags = f & 7 | (MACHINE if is_machine(t) else 0) | net << 4
                found.append((key, (x - ox, y - oy, own, self.types(t), self.text(self.dump.text[int(name)]), flags), self.look(*new) if new else own, whole if net else own))
            walk[y, x] = walk_bits(atoms)
        if not area or not any(self.types.list[a[3]] != '/turf/space' for _, a, _, _ in found):
            return None
        found.sort(key=lambda f: f[0])
        xs, ys = [a[0] for a in area], [a[1] for a in area]
        b = [min(xs), min(ys), max(xs), max(ys)]
        x0, y0, x1, y1 = b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy
        packed = lambda a: base64.b64encode(a.tobytes()).decode()
        lamps = dict(lit=packed(lit[y0:y1 + 2, x0:x1 + 2]), swap=[v for i, (_, a, new, _) in enumerate(found) if new != a[2] for v in (i, new)]) if self.dump.swap else {}
        whole = [v for i, (_, a, _, look) in enumerate(found) if look != a[2] for v in (i, look)]       # pipes shown over the floor
        return dict(z=z, ox=ox, oy=oy, box=b, atoms=[v for _, a, _, _ in found for v in a], whole=whole, areas=[v for a in area for v in a], up=int(self.dump.space.get(z, ('', False))[1]),
                    light=packed(lum[y0:y1 + 2, x0:x1 + 2]), full=packed(full[y0:y1 + 1, x0:x1 + 1]), walk=packed(walk[y0:y1 + 1, x0:x1 + 1]), **lamps)

    def data(self, levels):
        return dict(levels=levels, types=self.types.list, text=self.text.list, colors=self.colors.list, xf=self.xf.list, order=self.order.list,
                    prims=[v for p in self.prims.list for v in p], looks=self.looks.list)


def walk_bits(atoms):
    """What a walking player needs to know about a tile:
    1 blocked, 2 opaque, 4 door, 8 open space, 16 stairs, 32 ladder; bits 8-11 closed sides, bits 12-15 dir of the stairs."""
    bits, nofall = 0, False
    for t, f in atoms:
        if t.startswith('/mob') or f & MIMIC:
            continue
        door, d = t.startswith('/obj/machinery/door/'), f >> 8 & 15
        if door:
            bits |= 4
        if f & DENSE and not door:
            bits |= d << 8 if f & BORDER and not d & d - 1 else 1       # a window with a diagonal dir fills the tile
        if f & OPAQUE:
            bits |= 2
        if t.startswith('/obj/structure/stairs') and not f & COVERED:
            bits |= 16 | d << 12
        if t.startswith('/obj/structure/ladder'):
            bits |= 32
        if t.startswith('/turf/simulated/open'):
            bits |= 8
        nofall |= bool(f & NOFALL)
    return bits & ~8 if nofall else bits


# ---------------------------------------------------------------- output
def slug(t):
    return re.sub(r'[^a-z0-9]+', '_', t.lower()).strip('_')


def png(im):
    b = io.BytesIO()
    im.save(b, 'PNG', optimize=True)
    return base64.b64encode(b.getvalue()).decode()


def sky_picture(dump, atlas, z):
    """The space picture of the game: white space turfs multiplied by the skybox"""
    aid = dump.space.get(z, ('', 0))[0]
    if not aid:
        return None
    b = MapBuilder(dump, atlas)
    out = []
    b.emit(dump.looks[aid], None, out)
    im = Image.new('RGBA', (SKY, SKY), (0, 0, 0, 255))
    for p in out:
        c = atlas.first(p.sprite)
        v = np.asarray(c).astype(float) / 255
        v = np.where(v[..., 3:] > 0, np.clip(v @ p.matrix[:4] + p.matrix[4], 0, 1), 0)
        t = Image.new('RGBA', im.size)
        t.paste(Image.fromarray((v * 255 + .5).astype(np.uint8), 'RGBA'), (round(p.x), SKY - round(p.y) - c.height))
        im = Image.alpha_composite(im, t)
    return im.convert('RGB')


def write_walker(dump, atlas, site):
    """The crew member of the walking view, seen from four sides: south, north, east, west"""
    b, looks = MapBuilder(dump, atlas), []
    for d in (2, 1, 4, 8):
        a, out = dump.looks[dump.walker], []
        a.dir = d
        b.emit(a, None, out)
        looks.append([b.prim(p) for p in out if p.plane == a.plane])
    data = {k: v for k, v in b.data([]).items() if k in ('colors', 'xf', 'order', 'prims')}
    with open(os.path.join(site, 'walker.js'), 'w', newline='\n') as f:
        f.write('WEBMAP.walker(' + json.dumps(dict(data, looks=looks), separators=(',', ':')) + ');\n')


SIERRA_DECKS = ((5, 'First Deck'), (4, 'Second Deck'), (3, 'Third Deck'), (2, 'Fourth Deck'))
LOADED = re.compile(r"AWAYCHECK BEGIN AWAY '(.*?)' \((\S+?)\) tallness=(\d+) size=(\d+)x(\d+) files: (.*?)\r?\n(?:.*\n)*?.*?AWAYCHECK END AWAY '.*?' z=(\d+)-(\d+)")


def rotation(root, runs):
    """{type: chances} of the away sites that a round can pick, as the newest server run tells it (see wd_pool.dm).
    The chances are percents for 0, 10, 20... players."""
    log = max((f'{root}dump/{run}/log.txt' for run in runs), key=os.path.getmtime)
    with open(log, encoding='utf-8', errors='replace') as f:
        text = f.read()
    rounds = re.search(r'AWAYCHECK POOL DONE .* in (\d+) rounds', text)
    found = re.findall(r"AWAYCHECK POOL AWAY POOL '.*?' \((\S+)\) rounds=(\S+)", text)
    if not found or not rounds:
        sys.exit(f'no away site came up in the rounds that the game played, see AWAYCHECK in {log}')
    return {typ: [round(int(n) / int(rounds[1]) * 100, 1) for n in counts.split(',')] for typ, counts in found}


def main(root, site, runs):
    root = root.replace('\\', '/').rstrip('/') + '/'
    os.makedirs(os.path.join(site, 'maps'), exist_ok=True)
    atlas, index, where, notes, sky = Atlas(root), [], {}, collections.Counter(), None

    def save(mid, name, group, levels, builder, **extra):
        where[mid] = [dict(z=l.pop('z'), ox=l['ox'], oy=l['oy']) for l in levels]
        text = 'WEBMAP.map(' + json.dumps(mid) + ',' + json.dumps(builder.data(levels), separators=(',', ':'), ensure_ascii=False) + ');\n'
        with open(os.path.join(site, 'maps', mid + '.js'), 'w', encoding='utf-8', newline='\n') as f:
            f.write(text)
        start = 1 if mid == 'sierra' else max(range(len(levels)), key=lambda i: len(levels[i]['atoms']))
        index.append(dict(id=mid, name=name, group=group, levels=[l['name'] for l in levels], start=start, **extra))
        notes.update(builder.notes)
        print(f'{mid:34} levels {len(levels)} atoms {sum(len(l["atoms"]) // 6 for l in levels):6} looks {len(builder.looks.list):5} prims {len(builder.prims.list):5} {len(text) / 1e6:.2f} MB')

    pool = rotation(root, runs)
    for run in runs:
        d = Dump(root, run)
        if run in ('sierra', 'sierra_walk'):        # the second one comes from client_compare
            b, levels = MapBuilder(d, atlas), []
            for z, name in SIERRA_DECKS:
                levels.append(b.level(z, 0, 0))
                levels[-1]['name'] = name
            save('sierra', 'NSV Sierra', 'ship', levels, b, file='maps/sierra/z1-z4_sierra.dmm')
        if sky is None:
            sky = sky_picture(d, Atlas(root), min(d.space)) if d.space else None
        if d.walker in d.looks:
            write_walker(d, atlas, site)
        for m in LOADED.finditer(d.log):
            name, typ, tall, w, h, files, z0, z1 = m.groups()
            if typ not in pool:
                continue
            tall, w, h, z0, z1 = map(int, (tall, w, h, z0, z1))
            x0, y0 = max(1, (WORLD - w) // 2), max(1, (WORLD - h) // 2)
            b, levels = MapBuilder(d, atlas), []
            for z in range(min(z1, z0 + tall - 1), z0 - 1, -1):        # a site that did not load has no z-levels
                l = b.level(z, x0 - 1, y0 - 1, w, h)
                if l:
                    levels.append(l)
            for i, l in enumerate(levels):
                l['name'] = 'Level %d' % (len(levels) - i)
            if levels:
                save(slug(typ.split('/')[-1]), name, 'away', levels, b, file=files, type=typ, chance=pool[typ])
    with open(os.path.join(root, 'where.json'), 'w') as f:      # server coordinates of every level, for client_compare
        json.dump(where, f)
    im, rects = atlas.pack()
    meta = dict(w=im.width, h=im.height, rects=[v for r in rects for v in r], anims=[[v for pair in zip(*a) for v in pair] for a in atlas.anims])
    data = png(im)
    with open(os.path.join(site, 'atlas.js'), 'w', newline='\n') as f:
        f.write('WEBMAP.atlas(' + json.dumps(meta, separators=(',', ':')) + ',"data:image/png;base64,' + data + '");\n')
    if sky:
        with open(os.path.join(site, 'sky.js'), 'w', newline='\n') as f:
            f.write('WEBMAP.sky("data:image/png;base64,' + png(sky) + '");\n')
    with open(os.path.join(site, 'maps.js'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('WEBMAP.index(' + json.dumps(index, ensure_ascii=False, indent=1) + ');\n')
    if os.path.exists(os.path.join(root, 'commit.json')):
        with open(os.path.join(root, 'commit.json')) as f, open(os.path.join(site, 'about.js'), 'w', newline='\n') as g:
            g.write('WEBMAP.about(' + json.dumps(json.load(f)) + ');\n')
    known = {i['id'] + '.js' for i in index}
    for f in os.listdir(os.path.join(site, 'maps')):
        if f not in known:
            os.remove(os.path.join(site, 'maps', f))
    print('maps', len(index), 'atlas', im.size, 'sprites', len(rects), 'animations', len(atlas.anims), 'PNG MB', round(len(data) * .75 / 1e6, 2))
    print('missing icons', atlas.missing.most_common(10))
    print('notes', dict(notes))
    print('duplicate ids', [k for k, v in collections.Counter(i['id'] for i in index).items() if v > 1])
    lost = sorted(set(pool) - {i.get('type') for i in index})
    if lost:
        print(('::warning::' if os.environ.get('GITHUB_ACTIONS') else '') + 'in the rotation but not on the site: ' + ', '.join(lost))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
