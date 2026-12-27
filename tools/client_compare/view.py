"""Checks a line of sight algorithm against the game. usage: python view.py <view.tsv> <walk.json>
walk.json: {"z": {"x,y": opaque}} is made from the dump by compare.py. The same algorithm is in walk.js."""
import collections
import json
import sys

RX, RY = 9, 7


def visible(opaque, cx, cy, corners=2):
    """BYOND view(). `opaque(x, y)` is True for tiles that stop the view.
    A tile is seen when it is reached in two passes that go away from the viewer through seen clear tiles: one counts
    distance with diagonals, the other without them. A wall needs only the second pass from a seen clear tile next to it.
    Then corners are added: a wall is seen when it closes a corner of two seen walls around a seen clear tile."""
    cells = [(x, y) for x in range(-RX, RX + 1) for y in range(-RY, RY + 1)]
    solid = {c: bool(opaque(cx + c[0], cy + c[1])) for c in cells}
    solid[0, 0] = False
    first, seen = {(0, 0)}, {(0, 0)}
    for d in range(1, max(RX, RY) + 1):
        for x, y in cells:
            if max(abs(x), abs(y)) == d and any(max(abs(x + i), abs(y + j)) == d - 1 and (x + i, y + j) in first and not solid[x + i, y + j] for i in (-1, 0, 1) for j in (-1, 0, 1)):
                first.add((x, y))
    for d in range(1, RX + RY + 1):
        for x, y in cells:
            if abs(x) + abs(y) == d and ((x, y) in first or solid[x, y]) and any(abs(x + i) + abs(y + j) == d - 1 and (x + i, y + j) in seen and not solid[x + i, y + j] for i, j in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                seen.add((x, y))
    for _ in range(corners):
        extra = [(x, y) for x, y in cells if solid[x, y] and (x, y) not in seen and any((x + i, y) in seen and solid[x + i, y] and (x, y + j) in seen and solid[x, y + j] and (x + i, y + j) in seen and not solid[x + i, y + j] for i in (-1, 1) for j in (-1, 1))]
        seen.update(extra)
    return seen


def main(samples, walk):
    walk, errors, exact, n = json.load(open(walk)), collections.Counter(), 0, 0
    for line in open(samples):
        v = list(map(int, line.split()))
        if len(v) < 5:
            continue
        x, y, z = v[:3]
        level = walk.get(str(z), {})
        real = {(v[i] - x, v[i + 1] - y) for i in range(3, len(v), 2)}
        mine = visible(lambda a, b: level.get(f'{a},{b}', False), x, y)
        n += 1
        exact += real == mine
        errors['shown but hidden in the game'] += len(mine - real)
        errors['hidden but shown in the game'] += len(real - mine)
        errors['tiles'] += len(real)
        if real != mine and errors['printed'] < 4:
            errors['printed'] += 1
            print(x, y, z)
            for b in range(RY, -RY - 1, -1):
                print(''.join('@' if (a, b) == (0, 0) else ('#' if level.get(f'{x + a},{y + b}') else '.') if (a, b) in real and (a, b) in mine else 'G' if (a, b) in real else 'M' if (a, b) in mine else ' ' for a in range(-RX, RX + 1)))
    print(f'{exact} of {n} views are the same', dict(errors))


if __name__ == '__main__':
    main(*sys.argv[1:])
