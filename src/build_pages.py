"""Standalone pages (P6-H1): one HTML file that opens by double-click.

    python3 -I src/build_pages.py --new-matches [--out dist/cm0304-new-matches.html]
    python3 -I src/build_pages.py --play [--out dist/cm0304-play.html]

--new-matches: the ten new matches composed from the original saves (P6-N1,
copy/engine-worlds/new-index.js and new-1.js .. new-10.js), listed by the
match picker and played live by the JS engine on the match screen.

--play (P6-H2): the play page (src/play.html) with P6-I1's new matches built
in the page: pick two clubs and a side, set the tactics, play, change at a
stop, full time.

How a page becomes standalone (standalone() below, for any page of src/
written like index.html):

  * build.py's inline_page: stylesheets, CM_MATCH_DATA with every image and
    the font as data URIs, the ui/ scripts, the renderer and the engine
    bundle. The engine's Web Worker is made from the bundle's own source text
    through a Blob URL (src/ui/engine-driver.js spawnWorker), so it needs no
    file; the world is passed to it by postMessage. Without a worker the page
    plays on its own thread (index.html's fallback).
  * the scripts the page would load at run time by a relative path (the match
    index, the worlds) are stored in the page as text tags
    <script type="text/x-cm-inline" data-src="<path as the page names it>">
    and run only when asked for (src/ui/inline.js CMInline.run; the page's
    loader calls it first). So a world is parsed only when played. The
    new matches' worlds share one exe image (share_images).

The data come from copy/ at build time; the output goes to dist/ (gitignored)
because it carries the original files and data derived from the saves.
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)        # -I leaves the script's folder off sys.path
import build  # noqa: E402

ROOT = build.ROOT
WORLDS = os.path.join(ROOT, 'copy', 'engine-worlds')


def stored_script(src, text):
    """A script kept as text in the page (see inline.js). '</script' and
    '<!--' are escaped as JS allows inside strings and regexps."""
    body = text.replace('</script', '<\\/script').replace('<!--', '<\\!--')
    return '<script type="text/x-cm-inline" data-src="%s">\n%s\n</script>\n' % (src.replace('"', '&quot;'), body)


def page_script(text):
    """A script run where it stands (escaped as stored_script)."""
    return '<script>\n%s\n</script>' % text.replace('</script', '<\\/script').replace('<!--', '<\\!--')


def standalone(page, out, inline=(), data_dir=build.DEFAULT_DATA, skin='ter', version=None, title=None, tags=()):
    """Write `page` (a file of src/, e.g. 'index.html') to `out` as one file.

    inline: (src, text) pairs, src as the page's loader names the script
    (e.g. '../copy/engine-worlds/index.js'), text the script itself. They are
    run on request (CMInline.run), never fetched. The page's loader must call
    CMInline.run first (index.html loadScripts).
    tags: (name, text) pairs for the page's other data tags,
    <script src="..." data-build="<name>"></script>, which the page needs
    when it starts (play.html: play, pool): each is replaced by its script,
    run where it stands. Returns the output's size."""
    data, assets, renders = build.load_page_data(data_dir, skin, version)
    full = build.full_page_data(data, assets, data_dir)
    html = open(os.path.join(HERE, page), encoding='utf-8').read()
    if '<!-- build:render' not in html:
        build.fail('%s has no <!-- build:render marker' % page)
    if title:
        html = re.sub(r'<title>[^<]*</title>', lambda m: '<title>%s</title>' % title, html, count=1)
    # the helper first among the page's scripts, the stored scripts at the end of <head>
    html = html.replace('<!-- build:render', '<script src="ui/inline.js"></script>\n<!-- build:render', 1)
    html = build.inline_page(html, full, renders, build.engine_bundle())
    for name, text in tags:
        tag = re.compile(r'<script src="[^"]*" data-build="%s"></script>' % re.escape(name))
        html, n = tag.subn(lambda m: page_script(text), html, count=1)
        if n != 1:
            build.fail('%s has no data-build="%s" tag' % (page, name))
    left = re.findall(r'<script src="[^"]*" data-build="[^"]*"></script>', html)
    if left:
        build.fail('%s: data still loaded by path in the standalone page: %s' % (page, ', '.join(left)))
    stored = ''.join(stored_script(src, text) for src, text in inline)
    i = html.index('</head>')
    html = html[:i] + stored + html[i:]
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)
    return os.path.getsize(out)


# The new matches' notes in Chinese (our own words for the English
# descriptions compose_worlds.js writes): the competition before the first
# comma, then the note.
COMPETITION_ZH = {'Champions League group stage': '欧洲冠军联赛 小组赛', 'FA Cup': '英格兰足总杯',
                  'Serie A': '意大利甲级联赛', 'La Liga': '西班牙甲级联赛'}
NOTE_ZH = {'cross-league, big v big': '跨联赛强强对话', 'cross-league': '跨联赛对决',
           'a freezing night in Kyiv': '基辅的严寒之夜', 'rain in Glasgow': '格拉斯哥雨战',
           'small v big': '以小博大', 'Merseyside derby': '默西塞德德比',
           'Milan derby at the shared San Siro': '米兰德比，同在圣西罗', 'Rome derby at the shared Olimpico': '罗马德比，同在奥林匹克球场',
           'Barcelona derby': '巴塞罗那德比'}


def read_assigned(path, name):
    """The JSON value of `window.<name> = {...};` in a generated script."""
    text = open(path, encoding='utf-8').read()
    m = re.search(r'window\.%s\s*=\s*' % re.escape(name), text)
    if not m:
        build.fail('%s does not set window.%s' % (path, name))
    value, _ = json.JSONDecoder().raw_decode(text, m.end())
    return value


SHARED_IMAGE = '../copy/engine-worlds/new-image.js'


def share_images(worlds):
    """[(name, world dict)] -> (shared script text, [(name, world script text)]).

    The worlds' 'image' segment (the exe image, 5 MB) differs by a few bytes
    between new matches: the first world's is stored once (SHARED_IMAGE, as
    window.CM_NEW_IMAGE) and each world takes it with its own differences as
    patch [offset, byte, ...] (engine-driver.js decode applies them). A world
    whose image has another size keeps its own."""
    import base64
    import gzip
    def image(w):
        segs = [s for s in w['segments'] if s.get('name') == 'image']
        return segs[0] if len(segs) == 1 else None
    first = next((image(w) for _, w in worlds if image(w)), None)
    if not first:
        return None, [(n, 'window.CM_ENGINE_WORLD = %s;\n' % json.dumps(w, ensure_ascii=False)) for n, w in worlds]
    base = gzip.decompress(base64.b64decode(first['data']))
    shared = 'window.CM_NEW_IMAGE = %s;\n' % json.dumps(first['data'])
    out = []
    for name, w in worlds:
        seg = image(w)
        raw = gzip.decompress(base64.b64decode(seg['data'])) if seg else None
        if raw is None or len(raw) != len(base):
            out.append((name, 'window.CM_ENGINE_WORLD = %s;\n' % json.dumps(w, ensure_ascii=False)))
            continue
        patch = []
        for i, (x, y) in enumerate(zip(base, raw)):
            if x != y:
                patch += [i, y]
        k = w['segments'].index(seg)
        seg = dict(seg, data='', patch=patch)
        w = dict(w, segments=w['segments'][:k] + [seg] + w['segments'][k + 1:])
        out.append((name, 'if (!window.CM_NEW_IMAGE) CMInline.run(%s);\n'
                          'window.CM_ENGINE_WORLD = %s;\n'
                          'window.CM_ENGINE_WORLD.segments[%d].data = window.CM_NEW_IMAGE;\n'
                          % (json.dumps(SHARED_IMAGE), json.dumps(w, ensure_ascii=False), k)))
    return shared, out


def new_matches(out, data_dir, skin, version):
    index_path = os.path.join(WORLDS, 'new-index.js')
    if not os.path.exists(index_path):
        build.fail('missing %s (P6-N1: node tools/match-oracle/compose_worlds.js)' % index_path)
    index = read_assigned(index_path, 'CM_ENGINE_INDEX')
    worlds, names = [], {}
    for m in index['matches']:
        nm = m.get('newMatch') or {}
        comp, _, note = (nm.get('description') or '').partition(', ')
        nm['competitionName'] = COMPETITION_ZH.get(comp, comp)
        nm['title'] = NOTE_ZH.get(note, note)
        world = os.path.join(WORLDS, m['name'] + '.js')
        if not re.match(r'^[\w.-]+$', m['name']) or not os.path.exists(world):
            build.fail('missing world %s' % world)
        worlds.append((m['name'], read_assigned(world, 'CM_ENGINE_WORLD')))
        # P7-L: the fixture box's competition, beside the world (which stays
        # byte for byte copy/engine-worlds/<name>.js); index.html passes it
        # to the frame driver as opts.fixtureNames
        if nm['competitionName']:
            names[m['name']] = {'competition': nm['competitionName']}
    head = ('// The new matches composed from the original saves (P6-N1), from copy/engine-worlds/new-index.js\n'
            '// with the Chinese notes of src/build_pages.py. Do not commit or publish.\n')
    shared, scripts = share_images(worlds)
    # the page's picker loads the index under this name (index.html pickAsked)
    inline = [('../copy/engine-worlds/index.js', head + 'window.CM_ENGINE_INDEX = %s;\n' % json.dumps(index, ensure_ascii=False))]
    if shared:
        inline.append((SHARED_IMAGE, shared))
    inline += [('../copy/engine-worlds/%s.js' % n, text + ('window.CM_FIXTURE_NAMES = %s;\n' % json.dumps(names[n], ensure_ascii=False)
                                                           if n in names else '')) for n, text in scripts]
    size = standalone('index.html', out, inline, data_dir, skin, version, title='CM0304 新比赛')
    print('wrote %s (%.1f MB): %d new matches, %d inlined scripts' % (
        os.path.relpath(out, ROOT), size / 1048576, len(index['matches']), len(inline)))


PLAY_DATA = os.path.join(build.BUILD_DIR, 'play-data.js')
PLAY_POOL = os.path.join(build.BUILD_DIR, 'play-pool.js')


def play(out, data_dir, skin, version):
    """dist/cm0304-play.html: the play page (play.html) with P6-I1's pool of
    new matches. Everything it starts with is in the page (tags): the play
    screens' data (play-gen.js) and the pool (play_pool.js: clubs, pairs,
    archives, the pre-match world). The engine bundle (with io/new-match.js,
    compose.js, kickoff-build.js) builds the chosen match in a worker made
    from a Blob, or on the page's thread. Nothing is loaded later, so the
    page needs no stored scripts."""
    if not os.path.exists(PLAY_DATA):
        build.fail('missing %s (node src/ui/play-gen.js)' % PLAY_DATA)
    if not os.path.exists(PLAY_POOL):
        import subprocess
        print('no %s: running tools/match-oracle/play_pool.js' % os.path.relpath(PLAY_POOL, ROOT))
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'match-oracle', 'play_pool.js')], check=True, cwd=ROOT)
        if not os.path.exists(PLAY_POOL):
            build.fail('play_pool.js did not write %s' % PLAY_POOL)
    tags = [(name, open(p, encoding='utf-8').read()) for name, p in (('play', PLAY_DATA), ('pool', PLAY_POOL))]
    size = standalone('play.html', out, (), data_dir, skin, version, tags=tags)
    print('wrote %s (%.1f MB): play page, %s' % (os.path.relpath(out, ROOT), size / 1048576,
          ', '.join('%s %.1f MB' % (n, len(t.encode('utf-8')) / 1048576) for n, t in tags)))


# W2C: the game played on (src/game.html). A recorded match day of the first
# season is where it starts (copy/game-oracle/w2c/watch/m240, record 0: a few
# hours before his match; the line-up is read when the match is set up).
GAME_STATE = os.path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'watch', 'm240')
GAME_FILES = ['data/db/pl_hist_id.dat', 'data/db/pl_hist_dt.dat']      # the files the clock reads (seen in runs)


def game_code():
    """The worker's script: every module of src/core, src/io's and src/game
    wrapped as build.py wraps the engine's, then ui/game-worker.js."""
    files = ['core/' + n for n in sorted(os.listdir(os.path.join(HERE, 'core'))) if n.endswith('.js')] + build.ENGINE_IO
    files += ['game/' + n for n in sorted(os.listdir(os.path.join(HERE, 'game'))) if n.endswith('.js')]
    text = {f: open(os.path.join(HERE, f), encoding='utf-8').read() for f in files}
    parts = [build.ENGINE_HEAD]
    parts += ['CMEngineModules.define(%s, function (require, module, exports) {\n%s\n});\n' % (json.dumps(f), s) for f, s in text.items()]
    parts += [build.ENGINE_TAIL, open(os.path.join(HERE, 'ui', 'game-worker.js'), encoding='utf-8').read(),
              '\nself.CMGameWorker.gameWorker(self, self.CMEngineModules.require);\n']
    return ''.join(parts)


def chinese(data_dir, exe):
    """{sentence: its Chinese}, for the sentences the exe holds, from the
    user's own language file (a KEY line, then a STR line for each way to say
    it: the first is taken)."""
    text = open(os.path.join(data_dir, 'languages', 'Chinese (Simplified).ltf'), 'rb').read().decode('utf-16')
    code, out, key = open(exe, 'rb').read(), {}, None
    for line in text.splitlines():
        if line.startswith('KEY: '):
            key = line[5:].replace('\\n', '\n')
            continue
        m = re.match(r'^STR-\d+: ?(.*)$', line)
        if m and key is not None:
            try:
                here = m.group(1) != '' and key.encode('latin-1') + b'\0' in code
            except UnicodeEncodeError:
                here = False
            if here:
                out[key] = m.group(1).replace('\\n', '\n')
            key = None
    return out


def game(out, data_dir, skin, version):
    import base64
    import gzip
    index = json.load(open(os.path.join(GAME_STATE, 'index.json'), encoding='utf-8'))
    records = index['records']
    first = next(r for r in records if r['kind'] == 'pre' and not r.get('outside'))
    result = index.get('result') or {}
    meta = {'top': first['esp'] - 4, 'game': result.get('game') or records[0]['game'], 'files': [f.replace('/', '\\') for f in GAME_FILES]}
    folder = os.path.dirname(os.path.abspath(data_dir))
    state = next(n for n in sorted(os.listdir(GAME_STATE)) if re.match(r'^0+\.cmgs$', n))

    def tag(name, path, pack):
        b = path if isinstance(path, bytes) else open(path, 'rb').read()
        if pack:
            b = gzip.compress(b, 9)
        return '<script type="text/x-cm-bytes" id="%s"%s>%s</script>\n' % (name, ' data-pack="gzip"' if pack else '', base64.b64encode(b).decode('ascii'))
    code = game_code()
    if '<!--' in code or '</script' in code:
        build.fail('the game\'s modules hold a closing script tag or a comment mark')
    more = '<script type="application/json" id="game-meta">%s</script>\n' % json.dumps(meta)
    more += tag('game-exe', os.path.join(folder, 'cm0304.exe'), True) + tag('game-state', os.path.join(GAME_STATE, state), False)
    for i, f in enumerate(GAME_FILES):
        more += tag('game-file-%d' % i, os.path.join(folder, *f.split('/')), True)
    more += tag('game-words', json.dumps(chinese(data_dir, os.path.join(folder, 'cm0304.exe')), ensure_ascii=False).encode('utf-8'), True)
    more += '<script type="text/x-cm-code" id="game-code">%s</script>\n' % code
    standalone('game.html', out, (), data_dir, skin, version, tags=[('play', open(PLAY_DATA, encoding='utf-8').read())])
    html = open(out, encoding='utf-8').read()
    if html.count('<!-- build:game -->') != 1:
        build.fail('game.html has no <!-- build:game --> mark')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html.replace('<!-- build:game -->', more, 1))
    print('wrote %s (%.1f MB): the game, its code %.1f MB' % (os.path.relpath(out, ROOT), os.path.getsize(out) / 1048576, len(code) / 1048576))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--new-matches', action='store_true', help='dist/cm0304-new-matches.html (P6-N1 worlds)')
    ap.add_argument('--play', action='store_true', help='dist/cm0304-play.html (the play page, P6-I1 new matches)')
    ap.add_argument('--game', action='store_true', help='dist/cm0304-game.html (the game played on from a match day, W2C)')
    ap.add_argument('--data', default=os.environ.get('CM0304_DATA', build.DEFAULT_DATA))
    ap.add_argument('--skin', default='ter')
    ap.add_argument('--version', default=None)
    ap.add_argument('--out', default=None)
    args = ap.parse_args()
    if args.new_matches + args.play + args.game != 1:
        ap.error('name one page: --new-matches, --play or --game')
    if args.game:
        game(args.out or os.path.join(ROOT, 'dist', 'cm0304-game.html'), args.data, args.skin, args.version)
    elif args.play:
        play(args.out or os.path.join(ROOT, 'dist', 'cm0304-play.html'), args.data, args.skin, args.version)
    else:
        new_matches(args.out or os.path.join(ROOT, 'dist', 'cm0304-new-matches.html'), args.data, args.skin, args.version)


if __name__ == '__main__':
    main()
