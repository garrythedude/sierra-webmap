"""Build the site in dist/ from the current commit of SierraBay12.

usage: python update.py [--repo DIR] [--work DIR] [--site DIR] [--jobs N] [--only sierra|aways] [--pages]

The site has the ship and the away sites of the rotation, the game itself tells which ones: see wd_pool.dm.

The game is taken from --repo, from SIERRA_REPO or from the folder SierraBay12 next to this repository. The script works
in a copy of it, so the checkout and its dmb stay as they are. Every server gets its own folder with
its own dmb, rsc and data: servers that share them spoil each other. A server needs up to 1.4 GB of memory. Servers run
side by side only while the free memory allows it. Runs on Windows and on Linux.
"""
import argparse
import ctypes
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
REPO = os.environ.get('SIERRA_REPO') or os.path.join(os.path.dirname(ROOT), 'SierraBay12')
WINDOWS = os.name == 'nt'
BYOND = os.environ.get('BYOND_BIN', 'C:/Program Files (x86)/BYOND/bin/' if WINDOWS else '')     # empty: look in PATH
PAGES, SITE = os.path.join(ROOT, 'pages'), os.path.join(ROOT, 'dist')
STATION = 'maps/sierra/z1-z4_sierra.dmm'
MARK = 'webmap work dir'
AWAY_BATCH = 12                     # away sites per server: one BYOND process cannot use more than about 4 GB
SERVER_MB = 1500                    # what one server may take at its peak
ALONE_MB = 1800                     # free memory needed to start the only server
EXTRA_MB = 4000                     # free memory needed to start one more server next to a running one
SERVER_TIMEOUT = 900
MEMORY_WAIT = 900                   # how long to wait for memory before giving up


def free_memory():
    if not WINDOWS:
        with open('/proc/meminfo') as f:
            return int(re.search(r'MemAvailable:\s+(\d+)', f.read())[1]) // 1024

    class Status(ctypes.Structure):
        _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in ('total', 'free', 'page_total', 'page_free', 'virtual', 'virtual_free', 'extended')]
    s = Status(length=ctypes.sizeof(Status))
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s))
    return s.free // 2**20


def link_folder(source, target):
    if WINDOWS:
        import _winapi
        _winapi.CreateJunction(source, target)
    else:
        os.symlink(source, target)


def remove_tree(path):
    """Removes a server folder. Links go first and alone, so that nothing inside the game copy is touched."""
    if not os.path.lexists(path):
        return
    for name in os.listdir(path):
        p = os.path.join(path, name)
        if os.path.islink(p):
            os.unlink(p)
        elif os.path.isjunction(p):
            os.rmdir(p)
    for attempt in range(10):       # Windows keeps files of a finished server locked for a moment
        shutil.rmtree(path, ignore_errors=True)
        if not os.path.exists(path):
            return
        time.sleep(1)
    sys.exit(f'cannot remove {path}')


class Game:
    """A copy of the repository with the dump code added."""

    def __init__(self, work, extra=(), repo=REPO):
        self.repo, self.work, self.path = os.path.abspath(repo), work, os.path.join(work, 'game')
        self.extra = ('wd_pool.dm', 'webdump.dm', *extra)

    def copy(self):
        remove_tree(self.path)
        os.makedirs(self.path)
        tar = os.path.join(self.work, 'repo.tar')
        subprocess.run(['git', 'archive', '-o', os.path.abspath(tar), 'HEAD'], cwd=self.repo, check=True)
        shutil.unpack_archive(tar, self.path, 'tar', filter='data')
        os.remove(tar)
        commit, date = subprocess.run(['git', 'log', '-1', '--format=%H %cs'], cwd=self.repo, check=True, capture_output=True, text=True).stdout.split()
        with open(os.path.join(self.work, 'commit.json'), 'w') as f:
            json.dump(dict(commit=commit, date=date), f)
        example, config = os.path.join(self.path, 'config', 'example'), os.path.join(self.path, 'config')
        for f in os.listdir(example):
            if not os.path.exists(os.path.join(config, f)):
                shutil.copy(os.path.join(example, f), os.path.join(config, f))
        os.makedirs(os.path.join(self.path, 'data'), exist_ok=True)
        self.dme = open(os.path.join(self.path, 'baystation12.dme'), 'rb').read()
        self.open_selection()
        self.add_code()

    def open_selection(self):
        """A unit test build has no choice of away sites: the code is cut out by the preprocessor. wd_pool.dm needs it."""
        path = os.path.join(self.path, 'maps', 'mapsystem', 'maps.dm')
        code = open(path, 'rb').read()
        cut, kept = b'#if defined(UNIT_TEST) || defined(DEV_MODE_NO_AWAYS)', b'#if defined(DEV_MODE_NO_AWAYS)'
        if code.count(cut) != 1 or code.find(cut) < code.find(b'/datum/map/proc/build_away_sites()'):
            sys.exit('build_away_sites() in maps/mapsystem/maps.dm of the game has changed, see open_selection() in update.py')
        with open(path, 'wb') as f:
            f.write(code.replace(cut, kept))

    def add_code(self):
        for f in self.extra:
            shutil.copy(os.path.join(HERE, f), os.path.join(self.path, 'data', os.path.basename(f)))
        lines = ''.join('\r\n#include "data\\%s"' % os.path.basename(f) for f in self.extra) + '\r\n'
        with open(os.path.join(self.path, 'baystation12.dme'), 'wb') as f:
            f.write(b'#define UNIT_TEST\r\n' + self.dme + lines.encode())

    def compile(self, name, empty_station=False):
        """Builds the game and puts the result in build/<name>. An empty station leaves more memory for the away sites."""
        started = time.time()
        station = os.path.join(self.path, STATION)
        full = open(station, 'rb').read()
        try:
            if empty_station:
                row = 'a' * 200 + '\n'
                with open(station, 'w', newline='\n') as f:
                    f.write('"a" = (/turf/space,/area/space)\n' + ''.join('\n(1,1,%d) = {"\n%s"}\n' % (z, row * 200) for z in (1, 2, 3, 4)))
            r = subprocess.run([BYOND + ('dm.exe' if WINDOWS else 'DreamMaker'), 'baystation12.dme'], cwd=self.path, capture_output=True, text=True, errors='replace')
        finally:
            with open(station, 'wb') as f:
                f.write(full)
        if ' 0 errors' not in r.stdout:
            sys.exit(f'{name}: the game does not compile\n' + '\n'.join(l for l in r.stdout.splitlines() if 'error' in l))
        out = os.path.join(self.work, 'build', name)
        os.makedirs(out, exist_ok=True)
        for f in ('baystation12.dmb', 'baystation12.rsc'):
            shutil.copy(os.path.join(self.path, f), os.path.join(out, f))
        print(f'{name}: compiled in {time.time() - started:.0f} s', flush=True)

    def server_folder(self, name, build):
        folder = os.path.join(self.work, 'servers', name)
        remove_tree(folder)
        os.makedirs(os.path.join(folder, 'data', 'webdump'))
        for entry in os.listdir(self.path):
            source, target = os.path.join(self.path, entry), os.path.join(folder, entry)
            if entry == 'data' or entry.startswith('baystation12.'):
                continue
            if entry == 'config':       # the server writes there
                shutil.copytree(source, target)
            elif os.path.isdir(source):
                link_folder(source, target)
            else:
                shutil.copy(source, target)
        for f in ('baystation12.dmb', 'baystation12.rsc'):
            shutil.copy(os.path.join(self.work, 'build', build, f), os.path.join(folder, f))
        return folder

    def command(self, params):
        if WINDOWS:
            return [BYOND + 'dd.exe', 'baystation12.dmb', '-invisible', '-trusted', '-close', '-params', params]
        return [BYOND + 'DreamDaemon', 'baystation12.dmb', '-invisible', '-trusted', '-core', '-params', params]


class Pool:
    """Runs servers side by side while there is memory for them. A task may add more tasks."""

    def __init__(self, game, jobs):
        self.game, self.jobs, self.queue, self.running, self.failed, self.changed = game, jobs, [], [], [], threading.Condition()

    def add(self, name, build, params, then=None):
        with self.changed:
            self.queue.append((name, build, params, then))
            self.changed.notify()

    def may_start(self):
        """Free memory minus what the servers that are still loading will take."""
        if not self.running:
            return free_memory() >= ALONE_MB
        young = sum(1 for started in self.running if time.time() - started < 60)
        return len(self.running) < self.jobs and free_memory() - young * SERVER_MB >= EXTRA_MB

    def work(self):
        waiting = None
        while True:
            with self.changed:
                if self.failed or not (self.queue or self.running):
                    break
                if self.queue and self.may_start():
                    waiting = None
                    started = time.time()
                    self.running.append(started)
                    threading.Thread(target=self.run, args=(started, *self.queue.pop(0)), daemon=True).start()
                    continue
                if self.queue and not self.running:
                    if waiting is None:
                        waiting = time.time()
                        print(f'waiting for memory: {free_memory()} MB is free, {ALONE_MB} MB needed', flush=True)
                    if time.time() - waiting > MEMORY_WAIT:
                        self.failed.append(f'not enough memory: {free_memory()} MB is free, {ALONE_MB} MB needed')
                self.changed.wait(5)
        while self.running:     # let the other servers finish, their dumps are good
            time.sleep(1)
        if self.failed:
            sys.exit('\n'.join(self.failed))

    def run(self, started, name, build, params, then):
        try:
            self.serve(name, build, params, then)
        except Exception as e:
            self.failed.append(f'{name}: {e}')
        finally:
            with self.changed:
                self.running.remove(started)
                self.changed.notify()

    def serve(self, name, build, params, then=None):
        """One server run. `then` gets the number of away sites of the rotation."""
        started, before = time.time(), free_memory()
        folder = self.game.server_folder(name, build)
        log = os.path.join(self.game.work, f'{name}.log')
        with open(log, 'wb') as f:
            server = subprocess.Popen(self.game.command(params), cwd=folder, stdout=f, stderr=f)
            try:
                while server.poll() is None:
                    if time.time() - started > SERVER_TIMEOUT:
                        raise RuntimeError(f'the server did not finish, see {log}')
                    if then and (total := self.total(log)):     # known before the first map is loaded, the other servers need not wait
                        then(total)
                        then = None
                    time.sleep(1)
            finally:
                if server.poll() is None:
                    server.kill()
                    server.wait()
        text = open(log, encoding='utf-8', errors='replace').read()
        m = re.search(r'WEBDUMP tiles=.*', text)        # a crash on exit is normal, a missing line is not
        if not m:
            raise RuntimeError(f'no dump, see {log}')
        out = os.path.join(self.game.work, 'dump', name)
        shutil.rmtree(out, ignore_errors=True)
        shutil.copytree(os.path.join(folder, 'data', 'webdump'), out)
        shutil.move(log, os.path.join(out, 'log.txt'))
        remove_tree(folder)
        print(f'{name}: {m[0].strip()} ({time.time() - started:.0f} s, {before} MB was free, {len(self.running)} at once)', flush=True)
        if then:
            then(self.total(os.path.join(out, 'log.txt')))

    @staticmethod
    def total(log):
        """How many away sites the rotation has, 0 while the server does not know it."""
        with open(log, encoding='utf-8', errors='replace') as f:
            found = re.search(r'WEBDUMP slice .* of (\d+)\n', f.read())
        return int(found[1]) if found else 0


def add_aways(pool):
    """The first server tells how many away sites there are before it loads them, then the rest of them are queued."""
    def rest(total):
        for n, first in enumerate(range(AWAY_BATCH + 1, total + 1, AWAY_BATCH), 2):
            pool.add(f'away{n}', 'empty', f'run=1&from={first}&to={first + AWAY_BATCH - 1}')
    pool.add('away1', 'empty', f'run=1&from=1&to={AWAY_BATCH}', rest)


def copy_pages(site):
    """The sources of the pages are in pages/, the site folder holds only what this script makes"""
    for f in os.listdir(PAGES):
        shutil.copy(os.path.join(PAGES, f), os.path.join(site, f))
    path, start, end = os.path.join(site, 'about.js'), 'WEBMAP.about(', ');\n'
    with open(path) as f:
        about = json.loads(f.read()[len(start):-len(end)])
    # not in build.py: with --pages the maps are from an older build than the pages. The workflow compares both commits.
    about.update(site=os.environ.get('GITHUB_SHA', ''), run=os.environ.get('GITHUB_RUN_NUMBER', ''), built=time.strftime('%Y-%m-%d', time.gmtime()))
    with open(path, 'w', newline='\n') as f:
        f.write(start + json.dumps(about) + end)
    add_versions(site)


def add_versions(site):
    """GitHub Pages lets a browser keep every file for 10 minutes. With the hash of a file in its address nothing old gets into a new page."""
    def version(m):
        with open(os.path.join(site, m[2]), 'rb') as f:
            return f'{m[1]}="{m[2]}?v={hashlib.sha256(f.read()).hexdigest()[:10]}"'
    path = os.path.join(site, 'index.html')
    with open(path, encoding='utf-8', newline='') as f:
        page = f.read()
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(re.sub(r'\b(src|href)="([\w.]+)"', version, page))


def open_work(work):
    if os.path.exists(work) and os.listdir(work) and not os.path.exists(os.path.join(work, MARK)):
        sys.exit(f'{work} is not empty and was not made by this script')
    os.makedirs(os.path.join(work, 'dump'), exist_ok=True)
    open(os.path.join(work, MARK), 'w').close()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--repo', default=REPO, help='git checkout of the game')
    ap.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'sierra_webmap'), help='folder for the game copy and the dumps')
    ap.add_argument('--site', default=SITE, help='folder of the site')
    ap.add_argument('--jobs', type=int, default=4, help='most servers at once')
    ap.add_argument('--only', nargs='+', choices=('sierra', 'aways'), default=['sierra', 'aways'])
    ap.add_argument('--pages', action='store_true', help='keep the maps of the site and only bring its pages up to date')
    o = ap.parse_args()
    if o.pages:
        if not os.path.exists(os.path.join(o.site, 'about.js')):
            sys.exit(f'{o.site} has no maps yet, run this without --pages')
        return copy_pages(o.site)
    started = time.time()
    if not os.path.exists(os.path.join(o.repo, 'baystation12.dme')):
        sys.exit(f'{o.repo} is not a checkout of SierraBay12, give it with --repo')
    open_work(o.work)
    game = Game(o.work, repo=o.repo)
    game.copy()
    if 'sierra' in o.only:
        game.compile('full')
    if 'aways' in o.only:
        game.compile('empty', empty_station=True)
    pool, dump = Pool(game, o.jobs), os.path.join(o.work, 'dump')
    # an old batch must not survive when the number of batches goes down
    for name in os.listdir(dump):
        if name == 'sierra' and 'sierra' in o.only or re.fullmatch(r'away\d+', name) and 'aways' in o.only:
            shutil.rmtree(os.path.join(dump, name))
    if 'sierra' in o.only:
        pool.add('sierra', 'full', 'run=0')
    if 'aways' in o.only:
        add_aways(pool)
    pool.work()
    shutil.rmtree(os.path.join(o.work, 'build'), ignore_errors=True)        # almost a gigabyte
    names = sorted((n for n in os.listdir(dump) if re.fullmatch(r'sierra|away\d+', n)), key=lambda n: (n != 'sierra', n))
    print(f'servers are done after {time.time() - started:.0f} s', flush=True)
    code = subprocess.run([sys.executable, os.path.join(HERE, 'build.py'), o.work, o.site, *names]).returncode
    if code == 0:
        copy_pages(o.site)
    print(f'finished in {time.time() - started:.0f} s', flush=True)
    sys.exit(code)


if __name__ == '__main__':
    main()
