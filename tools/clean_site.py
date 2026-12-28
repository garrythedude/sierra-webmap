"""Take the site out of a build that ran the game. usage: python clean_site.py <built site> <new folder>

The game is code of other people and it runs with -trusted (see update.py), so it can change any file of the build.
That is why the workflow runs this script in a job of its own, where the game has not run: the pages come from pages/ of this
repository, and a file of the build gets through only when it has nothing but data in it.
"""
import json
import os
import re
import shutil
import sys

import update

PICTURE = re.compile(r'data:image/webp;base64,[A-Za-z0-9+/]+=*')


def take(built, new, name, call, count):
    """Copies a file that is one call, WEBMAP.<call>(JSON, JSON…); and nothing else. Returns the arguments."""
    with open(os.path.join(built, name), encoding='utf-8', newline='') as f:
        text = f.read()
    start, end = f'WEBMAP.{call}(', ');\n'
    if not text.startswith(start) or not text.endswith(end):
        sys.exit(f'{name} is not a call of WEBMAP.{call}()')
    try:
        found = json.loads('[' + text[len(start):-len(end)] + ']')
    except ValueError as e:
        sys.exit(f'{name} has something that is not data: {e}')
    if len(found) != count:
        sys.exit(f'{name} has {len(found)} arguments and not {count}')
    with open(os.path.join(new, name), 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    return found


def main(built, new):
    pages = os.listdir(update.PAGES)
    os.makedirs(os.path.join(new, 'maps'))
    for f in pages:
        shutil.copy(os.path.join(update.PAGES, f), os.path.join(new, f))
    about = take(built, new, 'about.js', 'about', 1)[0]
    for key, good in (('commit', '[0-9a-f]{40}'), ('site', '([0-9a-f]{40})?'), ('run', '[0-9]*')):      # the commits are parts of links
        if not re.fullmatch(good, about[key]):
            sys.exit(f'about.js has a wrong {key}: {about[key]!r}')
    index, build = take(built, new, 'maps.js', 'index', 2)
    if not re.fullmatch('[0-9a-f]+', build):       # it is a part of a path
        sys.exit(f'maps.js has a wrong build: {build!r}')
    parts = {'walker.js': take(built, new, 'walker.js', 'walker', 1)[0]}
    for name, call, count in (('atlas.js', 'atlas', 2), ('sky.js', 'sky', 1)):
        *meta, url = take(built, new, name, call, count)
        if meta:
            parts[name] = meta[0]
        if not isinstance(url, str) or not PICTURE.fullmatch(url):
            sys.exit(f'{name} has no WebP picture in it')
    for m in index:
        if not re.fullmatch('[a-z0-9_]+', m['id']):       # it is a part of a path
            sys.exit(f'maps.js has a map with a wrong id: {m["id"]!r}')
        name = f'maps/{m["id"]}.js'
        mid, parts[name] = take(built, new, name, 'map', 2)
        if mid != m['id']:
            sys.exit(f'{name} is another map')
    for name, data in parts.items():
        if data['build'] != build:
            sys.exit(f'{name} is of another build')
    update.add_versions(new)
    for f in pages:
        with open(os.path.join(new, f), 'rb') as ours, open(os.path.join(built, f), 'rb') as theirs:
            if ours.read() != theirs.read():
                sys.exit(f'{f} of the build is not the one from pages/')
    files = lambda site: {os.path.relpath(os.path.join(r, f), site) for r, _, fs in os.walk(site) for f in fs}
    extra = sorted(files(built) - files(new) - {'preview.png'})      # maps from the cache come with an old one, preview.mjs draws it again
    if extra:
        print(('::warning::' if os.environ.get('GITHUB_ACTIONS') else '') + f'left out, the site has no such files: {extra}')
    print(f'{len(pages)} pages and {len(index)} maps are good')


if __name__ == '__main__':
    main(*sys.argv[1:])
