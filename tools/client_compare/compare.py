"""Puts pictures of the real client and of the site side by side. Windows only.

usage: python compare.py client [--away FROM TO] [--walk] [--lamps]     start a server, dump it, show the places to a real client
       python compare.py site [--away] [--walk]               draw the same places with the site and compare

The state of the game differs from round to round, so both pictures come from the same server run. `client` opens a
game window for a minute or two and closes it. With --walk both sides show the 19x15 view of a player with walls. With --lamps all lamps are on. `site` alone is enough after a change in app.js or build.py.
Places are in places.txt. Results are in <work>/result: <place>.png holds the client, the site and the difference.
"""
import argparse
import base64
import functools
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import update                                                                                  # noqa: E402
EDGE = next((p for p in (os.path.expandvars(r'%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe'), os.path.expandvars(r'%ProgramFiles%\Microsoft\Edge\Application\msedge.exe')) if os.path.exists(p)), None)
VIEW = 23, 23       # tiles, 736 pixels: the size of the space picture of the game
WALK_VIEW = 19, 15


def read_places(kind):
    out = []
    for line in open(os.path.join(HERE, 'places.txt'), encoding='utf-8'):
        line = line.split('#')[0].split()
        if line and (line[1] == 'sierra') == (kind == 'sierra'):
            out.append(dict(name=line[0], map=line[1], level=int(line[2]) - 1, x=int(line[3]), y=int(line[4])))
    return out


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def client(o, kind):
    import capture
    work, dump = o.work, os.path.join(o.work, 'dump', o.shots)     # client pictures belong to one dump only
    update.open_work(work)
    game = update.Game(work, extra=['client_compare/wd_client.dm'])
    if not o.keep_build:
        game.copy()
        shutil.copy(os.path.join(HERE, 'skin.dmf'), os.path.join(game.path, 'interface', 'skin.dmf'))
        game.compile('full' if kind == 'sierra' else 'empty', empty_station=kind != 'sierra')
    folder = game.server_folder('client', 'full' if kind == 'sierra' else 'empty')
    if update.free_memory() < 2300:
        sys.exit(f'{update.free_memory()} MB of memory is free, the server and the client need about 2300 MB')
    port, params = free_port(), 'run=0' if kind == 'sierra' else 'run=1&from=%d&to=%d' % tuple(o.away)
    log = os.path.join(work, 'client.log')
    seeker = None
    with open(log, 'wb') as f:
        server = subprocess.Popen([update.BYOND + 'dd.exe', 'baystation12.dmb', str(port), '-invisible', '-trusted', '-close', '-params', f'{params}&client=1&view={o.view[0]}x{o.view[1]}{"&walls=1" if o.walk else ""}{"" if o.lamps else "&lamps=0"}'], cwd=folder, stdout=f, stderr=f)
        try:
            text, until = '', time.time() + 600
            while 'WEBDUMP tiles=' not in text:
                if server.poll() is not None or time.time() > until:
                    sys.exit(f'no dump, see {log}')
                time.sleep(1)
                text = open(log, encoding='utf-8', errors='replace').read()
            shutil.rmtree(dump, ignore_errors=True)
            shutil.copytree(os.path.join(folder, 'data', 'webdump'), dump)
            shutil.copy(log, os.path.join(dump, 'log.txt'))
            build(o)
            where, places = json.load(open(os.path.join(work, 'where.json'))), read_places(kind)
            places = [p for p in places if p['map'] in where]
            with open(os.path.join(folder, 'data', 'wd_places.txt'), 'w', newline='\n') as f2:
                for p in places:
                    l = where[p['map']][p['level']]
                    f2.write('%s\t%d\t%d\t%d\n' % (p['name'], p['x'] + l['ox'], p['y'] + l['oy'], l['z']))
            shots = os.path.join(work, 'client', o.shots)
            shutil.rmtree(shots, ignore_errors=True)
            os.makedirs(shots)
            seeker = subprocess.Popen([update.BYOND + 'dreamseeker.exe', f'byond://127.0.0.1:{port}'])
            ready, box, left, until = os.path.join(folder, 'data', 'webdump', 'ready.txt'), None, {'marker'} | {p['name'] for p in places}, time.time() + 180
            while left:
                if server.poll() is not None or seeker.poll() is not None or time.time() > until:
                    sys.exit(f'the client stopped, left: {left}, see {log}')
                time.sleep(.2)
                try:
                    name = open(ready).read().strip()
                except OSError:
                    continue
                if name not in left:
                    continue
                im = capture.shot(seeker.pid)
                if name == 'marker':
                    im.save(os.path.join(shots, 'window.png'))
                    box = marker_box(im)
                    print('map in the window', box, flush=True)
                else:
                    im.crop(box).save(os.path.join(shots, name + '.png'))
                left.discard(name)
                until = time.time() + 60
                open(os.path.join(folder, 'data', 'webdump', f'done_{name}.txt'), 'w').close()
        finally:
            for p in (seeker, server):
                if p and p.poll() is None:
                    p.kill()
                    p.wait()
    shutil.copy(log, os.path.join(dump, 'client.log'))
    update.remove_tree(folder)
    print('client pictures are in', shots)


def marker_box(im):
    import numpy as np
    a = np.asarray(im).astype(int)
    hit = (a[..., 0] > 240) & (a[..., 1] < 16) & (a[..., 2] > 240)
    if not hit.any():
        sys.exit('the marker is not visible in the window')
    ys, xs = np.where(hit.any(1))[0], np.where(hit.any(0))[0]
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1


def build(o):
    site = os.path.join(o.work, 'site')
    os.makedirs(site, exist_ok=True)
    subprocess.run([sys.executable, os.path.join(os.path.dirname(HERE), 'build.py'), o.work, site, o.shots], check=True)


def site_shots(o, kind):
    site, shots, places = os.path.join(o.work, 'site'), os.path.join(o.work, 'site_shots', o.shots), read_places(kind)
    where = json.load(open(os.path.join(o.work, 'where.json')))
    places = [p for p in places if p['map'] in where]
    for f in ('render.js', 'walk.js', 'zones.js', 'app.js', 'style.css'):
        shutil.copy(os.path.join(o.source, f), site)
    page = open(os.path.join(o.source, 'index.html'), encoding='utf-8').read()
    page = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', page)       # it stops scripts in the page and sending pictures
    code = open(os.path.join(HERE, 'shots.js'), encoding='utf-8').read()
    open(os.path.join(site, 'shots.html'), 'w', encoding='utf-8').write(page.replace('</body>', f'<script>{{const SHOTS={json.dumps(places)},SIZE={[v * 32 for v in o.view]},WALK={json.dumps(o.walk)};{code}}}</script></body>'))
    shutil.rmtree(shots, ignore_errors=True)
    os.makedirs(shots)
    done, notes = threading.Event(), []

    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_POST(self):
            body, name = self.rfile.read(int(self.headers['Content-Length'])).decode(), self.path.strip('/')
            if name == 'end':
                done.set()
            elif name == 'note':
                notes.append(body)
            elif re.fullmatch(r'\w+', name):
                open(os.path.join(shots, name + '.png'), 'wb').write(base64.b64decode(body.split(',')[1]))
            self.send_response(204)
            self.end_headers()

        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=site))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix='webmap_edge_')
    edge = subprocess.Popen([EDGE, '--headless=new', '--disable-features=msWindowTabManagerPublic', f'--user-data-dir={profile}', '--no-first-run', '--window-size=1400,1000', f'http://127.0.0.1:{server.server_port}/shots.html'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not done.wait(180):
            sys.exit(f'the site did not draw the places: {notes}')
    finally:
        edge.kill()
        edge.wait()
        server.shutdown()
        time.sleep(1)
        shutil.rmtree(profile, ignore_errors=True)
    for n in notes:
        print(n)


def difference(o, kind):
    import numpy as np
    from PIL import Image
    out = os.path.join(o.work, 'result')
    os.makedirs(out, exist_ok=True)
    print(f'{"place":24} {"mean":>6} {">8":>6} {">32":>6}')
    for p in read_places(kind):
        a, b = (os.path.join(o.work, d, o.shots, p['name'] + '.png') for d in ('client', 'site_shots'))
        if not (os.path.exists(a) and os.path.exists(b)):
            continue
        a, b = Image.open(a).convert('RGB'), Image.open(b).convert('RGBA')
        b = Image.alpha_composite(Image.new('RGBA', b.size, (0, 0, 0, 255)), b).convert('RGB')
        if a.size != b.size:
            a = a.resize(b.size, Image.NEAREST)
        x, y = np.asarray(a).astype(int), np.asarray(b).astype(int)
        d = np.abs(x - y).max(2)
        print(f'{p["name"]:24} {d.mean():6.2f} {(d > 8).mean():6.1%} {(d > 32).mean():6.1%}')
        w, h = a.size
        im = Image.new('RGB', (w * 3 + 20, h), (90, 90, 90))
        im.paste(a, (0, 0))
        im.paste(b, (w + 10, 0))
        im.paste(Image.fromarray(np.clip(np.abs(x - y) * 3, 0, 255).astype('uint8')), (2 * w + 20, 0))
        im.save(os.path.join(out, p['name'] + ('_walk' if o.walk else '') + '.png'))
    print('pictures are in', out)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('what', choices=('client', 'site'))
    ap.add_argument('--away', nargs='*', type=int, help='compare away sites instead of the Sierra; for `client`: first and last number in the list of templates')
    ap.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'sierra_webmap_client'))
    ap.add_argument('--source', default=update.PAGES, help='folder with the pages and scripts of the site')
    ap.add_argument('--keep-build', action='store_true', help='use the game built by the last run')
    ap.add_argument('--walk', action='store_true', help='compare the walking view')
    ap.add_argument('--lamps', action='store_true', help='turn on all lamps first; without it the lamps are as at the start of a round')
    options = ap.parse_args()
    options.view = WALK_VIEW if options.walk else VIEW
    which = 'sierra' if options.away is None else 'away'
    options.shots = which + ('_walk' if options.walk else '')
    if options.what == 'client':
        client(options, which)
    else:
        build(options)
    site_shots(options, which)
    difference(options, which)
