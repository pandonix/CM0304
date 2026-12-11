"""Standalone pages (P6-H1): one HTML file that opens by double-click.

    python3 -I src/build_pages.py --new-matches [--out dist/cm0304-new-matches.html]

--new-matches: the ten new matches composed from the original saves (P6-N1,
copy/engine-worlds/new-index.js and new-1.js .. new-10.js), listed by the
match picker and played live by the JS engine on the match screen.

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


def standalone(page, out, inline=(), data_dir=build.DEFAULT_DATA, skin='ter', version=None, title=None):
    """Write `page` (a file of src/, e.g. 'index.html') to `out` as one file.

    inline: (src, text) pairs, src as the page's loader names the script
    (e.g. '../copy/engine-worlds/index.js'), text the script itself. They are
    run on request (CMInline.run), never fetched. The page's loader must call
    CMInline.run first (index.html loadScripts). Returns the output's size."""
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
    worlds = []
    for m in index['matches']:
        nm = m.get('newMatch') or {}
        comp, _, note = (nm.get('description') or '').partition(', ')
        nm['competitionName'] = COMPETITION_ZH.get(comp, comp)
        nm['title'] = NOTE_ZH.get(note, note)
        world = os.path.join(WORLDS, m['name'] + '.js')
        if not re.match(r'^[\w.-]+$', m['name']) or not os.path.exists(world):
            build.fail('missing world %s' % world)
        worlds.append((m['name'], read_assigned(world, 'CM_ENGINE_WORLD')))
    head = ('// The new matches composed from the original saves (P6-N1), from copy/engine-worlds/new-index.js\n'
            '// with the Chinese notes of src/build_pages.py. Do not commit or publish.\n')
    shared, scripts = share_images(worlds)
    # the page's picker loads the index under this name (index.html pickAsked)
    inline = [('../copy/engine-worlds/index.js', head + 'window.CM_ENGINE_INDEX = %s;\n' % json.dumps(index, ensure_ascii=False))]
    if shared:
        inline.append((SHARED_IMAGE, shared))
    inline += [('../copy/engine-worlds/%s.js' % n, text) for n, text in scripts]
    size = standalone('index.html', out, inline, data_dir, skin, version, title='CM0304 新比赛')
    print('wrote %s (%.1f MB): %d new matches, %d inlined scripts' % (
        os.path.relpath(out, ROOT), size / 1048576, len(index['matches']), len(inline)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--new-matches', action='store_true', help='dist/cm0304-new-matches.html (P6-N1 worlds)')
    ap.add_argument('--data', default=os.environ.get('CM0304_DATA', build.DEFAULT_DATA))
    ap.add_argument('--skin', default='ter')
    ap.add_argument('--version', default=None)
    ap.add_argument('--out', default=None)
    args = ap.parse_args()
    if not args.new_matches:
        ap.error('name a page: --new-matches')
    new_matches(args.out or os.path.join(ROOT, 'dist', 'cm0304-new-matches.html'), args.data, args.skin, args.version)


if __name__ == '__main__':
    main()
