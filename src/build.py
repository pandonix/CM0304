"""Build the match screen.

    python3 -I src/build.py [--data DIR] [--skin ter] [--out dist/cm0304-match.html]

The default data folder is the 4.1.5 Chinese edition's (copy/CM0304-MC/data),
the port target since plan milestone M11; --data or CM0304_DATA overrides it.

1. Runs src/ui/gen-data.js (Node) on the original game data to parse the
   screen, panel and skin XML and the commentary file (events.cfg).
2. Writes copy/ui-build/match-data.js for the dev page (src/index.html);
   asset URLs there point at the original files under copy/.
3. Writes a single offline HTML file with all scripts, styles, data and
   skin images inlined.

The original files are copyrighted and stay out of git: they are read from
copy/ at build time and the build fails with a clear message when they are
missing. Nothing is approximated in their place.
"""
import argparse
import base64
import json
import os
import re
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_DATA = os.path.join(ROOT, 'copy', 'CM0304-MC', 'data')
BUILD_DIR = os.path.join(ROOT, 'copy', 'ui-build')

# Skin image groups the screen uses (relative to skins/<skin>/graphics).
SKIN_GROUPS = ['panels', 'menubar', 'tabs', 'button', 'ticker', 'possession', 'boxes/plain', 'menu/box', 'menu/item',
               'table/heading', 'icons', 'league table']
UI_SCRIPTS = ['ui/layout.js', 'ui/skin.js', 'ui/commentary.js', 'ui/text-zh.js', 'ui/panels.js', 'ui/mock-driver.js', 'ui/frame-driver.js',
              'ui/replay.js', 'ui/match-screen.js']


def fail(msg):
    sys.stderr.write('build.py: ' + msg + '\n')
    sys.exit(1)


def png_size(path):
    with open(path, 'rb') as f:
        head = f.read(24)
    if head[:8] != b'\x89PNG\r\n\x1a\n':
        return None
    return struct.unpack('>II', head[16:24])


def jpeg_size(path):
    with open(path, 'rb') as f:
        data = f.read()
    i = 2
    while i < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        marker = data[i + 1]
        if marker in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack('>HH', data[i + 5:i + 9])
            return w, h
        seg = struct.unpack('>H', data[i + 2:i + 4])[0]
        i += 2 + seg
    return None


def skin_chain(data_dir, skin):
    """The skin and its parents (<flags id="prnt">), most specific first."""
    chain = []
    while skin and skin not in chain:
        chain.append(skin)
        xml = os.path.join(data_dir, 'skins', skin, skin + '.xml')
        if not os.path.exists(xml):
            fail('missing skin file ' + xml)
        m = re.search(r'id="prnt"\s+value="([^"]+)"', open(xml, encoding='latin-1').read())
        skin = m.group(1) if m else None
    return chain


# Font slots of the text renderer, as the 4.1.5 exe fills them at start-up
# (static initialiser 00aa2a40, names at 00c45c48..00c45c74): the file stem in
# data/fonts, tried as .ttf and then .t2k. Slot 0 (Chianti BT Bold) is the
# skin's text font. The Chinese edition adds data/language_fonts.cfg (read by
# 009778a0): "<language name>" then a tab and a slot number; when the current
# language is listed, every text request uses that slot instead of its own.
# For Chinese it is slot 9, the file russian.ttf, which in this edition is the
# "CM4 Chinese-PRC" font (Latin and Cyrillic plus about 7,000 hanzi).
FONT_SLOTS = ['TT1212M_'] * 5 + ['tt0756m_', 'TT1212M_', 'symbol', 'korean', 'russian', 'polish']


def find_ci(folder, name):
    """A file in folder matched case-insensitively (the game runs on Windows)."""
    if os.path.isdir(folder):
        for n in os.listdir(folder):
            if n.lower() == name.lower():
                return os.path.join(folder, n)
    return None


def text_font(data_dir):
    """(path, slot) of the font the game draws text with in Chinese."""
    slot = 0
    cfg = os.path.join(data_dir, 'language_fonts.cfg')
    if os.path.exists(cfg):
        lines = [l.strip() for l in open(cfg, encoding='latin-1').read().splitlines()]
        for name, value in zip(lines, lines[1:]):
            if re.search(r'chinese.*simpl', name, re.I) and value.isdigit():
                slot = int(value)
                break
    if not 0 <= slot < len(FONT_SLOTS):
        fail('language_fonts.cfg names font slot %d, outside the 11 slots' % slot)
    for ext in ('.ttf', '.t2k'):
        path = find_ci(os.path.join(data_dir, 'fonts'), FONT_SLOTS[slot] + ext)
        if path:
            return path, slot
    fail('missing font file %s.ttf for slot %d in %s' % (FONT_SLOTS[slot], slot, os.path.join(data_dir, 'fonts')))


def collect_assets(data_dir, skin):
    """key -> absolute path. Skin images fall back to the parent skins."""
    assets = {}
    for s in reversed(skin_chain(data_dir, skin)):  # parents first, child overrides
        gdir = os.path.join(data_dir, 'skins', s, 'graphics')
        for group in SKIN_GROUPS:
            if os.path.isdir(os.path.join(gdir, group)):     # a whole sub-folder, e.g. table/heading
                d, prefix = group, ''
            else:                                            # files of a folder by prefix, e.g. boxes/plain
                d, _, prefix = group.partition('/')
            folder = os.path.join(gdir, d)
            if not os.path.isdir(folder):
                continue
            for name in sorted(os.listdir(folder)):
                if name.lower().endswith('.png') and name.startswith(prefix):
                    assets[d + '/' + name[:-4]] = os.path.join(folder, name)
    bg = os.path.join(data_dir, 'graphics', 'backgrounds', 'default.jpg')
    font, _ = text_font(data_dir)
    for key, path in (('bg/default', bg), ('font/text', font)):
        if not os.path.exists(path):
            fail('missing original file ' + path)
        assets[key] = path
    for need in ('panels/titlebar_left', 'tabs/normal_left', 'menubar/option_left', 'button/button_left'):
        if need not in assets:
            fail('skin %s lacks %s.png' % (skin, need))
    return assets


def asset_entry(path, url):
    ext = path.lower().rsplit('.', 1)[-1]
    size = png_size(path) if ext == 'png' else jpeg_size(path) if ext == 'jpg' else None
    entry = {'url': url}
    if size:
        entry['w'], entry['h'] = size
    return entry


def data_uri(path):
    ext = path.lower().rsplit('.', 1)[-1]
    mime = {'png': 'image/png', 'jpg': 'image/jpeg', 'gif': 'image/gif', 'ttf': 'font/ttf'}[ext]
    with open(path, 'rb') as f:
        return 'data:%s;base64,%s' % (mime, base64.b64encode(f.read()).decode('ascii'))


def render_scripts():
    """The renderer's scripts in the order its embedding comment lists them
    (src/render/renderer.js, `<script src="render/...">` lines). Empty when
    stream D's renderer is not there yet: the screen then draws a placeholder."""
    d = os.path.join(HERE, 'render')
    main = os.path.join(d, 'renderer.js')
    if not os.path.exists(main):
        return []
    listed = re.findall(r'<script src="(render/[^"]+\.js)"', open(main, encoding='utf-8').read())
    return [p for p in listed if os.path.exists(os.path.join(HERE, p))] or ['render/renderer.js']


def render_sources(data_dir):
    """Original images the renderer loads (data/graphics/textures/grass/*.gif
    and pitch/icons/*.png), keyed as its `sources` option expects."""
    gdir = os.path.join(data_dir, 'graphics')
    out = {}
    for sub, kind, ext in (('textures/grass', 'grass', '.gif'), ('pitch/icons', 'icon', '.png')):
        folder = os.path.join(gdir, sub)
        if not os.path.isdir(folder):
            fail('missing original folder ' + folder)
        for n in sorted(os.listdir(folder)):
            if n.lower().endswith(ext):
                out[kind + '/' + n[:-len(ext)]] = os.path.join(folder, n)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default=os.environ.get('CM0304_DATA', DEFAULT_DATA))
    ap.add_argument('--skin', default='ter')
    ap.add_argument('--version', default=None,
                    help='version label on the screen (default: 4.1.5 when the data has language_fonts.cfg, '
                         'which only the Chinese edition ships, else 4.1.0)')
    ap.add_argument('--out', default=os.path.join(ROOT, 'dist', 'cm0304-match.html'))
    args = ap.parse_args()

    if not os.path.isdir(args.data):
        fail('original game data not found at %s\n  (copy the 4.1.5 Chinese edition into copy/CM0304-MC, see the cm0304-data skill, '
             'or pass --data / set CM0304_DATA)' % args.data)
    os.makedirs(BUILD_DIR, exist_ok=True)
    json_path = os.path.join(BUILD_DIR, 'match-data.json')
    try:
        subprocess.run(['node', os.path.join(HERE, 'ui', 'gen-data.js'), args.data, args.skin, json_path], check=True)
    except FileNotFoundError:
        fail('node is required for the build (it runs src/ui/gen-data.js)')
    except subprocess.CalledProcessError as e:
        fail('gen-data.js failed (exit %d)' % e.returncode)
    with open(json_path, encoding='utf-8') as f:
        data = json.load(f)
    data['version'] = args.version or (
        '4.1.5' if os.path.exists(os.path.join(args.data, 'language_fonts.cfg')) else '4.1.0')
    font_path, font_slot = text_font(args.data)
    # Slot 0 is Chianti BT *Bold*; the other faces are regular and the skin asks
    # for bold, so the browser emboldens them (see docs/ui-notes.md).
    data['textFont'] = {'file': os.path.basename(font_path), 'slot': font_slot,
                        'weight': 'bold' if font_slot == 0 else 'normal'}

    assets = collect_assets(args.data, args.skin)
    renders = render_scripts()

    # Dev data: URLs relative to src/index.html.
    dev = dict(data)
    dev['assets'] = {k: asset_entry(p, os.path.relpath(p, HERE).replace(os.sep, '/')) for k, p in assets.items()}
    dev['renderAssetBase'] = os.path.relpath(os.path.join(args.data, 'graphics'), HERE).replace(os.sep, '/')
    with open(os.path.join(BUILD_DIR, 'match-data.js'), 'w', encoding='utf-8') as f:
        f.write('// Generated by src/build.py from the original game files. Do not commit.\n')
        f.write('window.CM_MATCH_DATA = %s;\n' % json.dumps(dev, ensure_ascii=False))
        f.write('window.CM_RENDER_SCRIPTS = %s;\n' % json.dumps(renders))

    # Single file: everything inlined.
    full = dict(data)
    full['assets'] = {k: asset_entry(p, data_uri(p)) for k, p in assets.items()}
    full['renderSources'] = {k: data_uri(p) for k, p in render_sources(args.data).items()}
    html = open(os.path.join(HERE, 'index.html'), encoding='utf-8').read()

    def inline_script(path):
        src = open(os.path.join(HERE, path), encoding='utf-8').read()
        return '<script>/* %s */\n%s\n</script>' % (path, src.replace('</script', '<\\/script'))

    html = re.sub(r'<link rel="stylesheet" href="([^"]+)">',
                  lambda m: '<style>\n%s\n</style>' % open(os.path.join(HERE, m.group(1)), encoding='utf-8').read(), html)
    payload = json.dumps(full, ensure_ascii=False).replace('</', '<\\/')
    html = re.sub(r'<script src="[^"]*" data-build="data"></script>',
                  lambda m: '<script>window.CM_MATCH_DATA = %s;\nwindow.CM_RENDER_SCRIPTS = [];</script>' % payload, html)
    html = re.sub(r'<script src="(ui/[^"]+)"></script>', lambda m: inline_script(m.group(1)), html)
    html = html.replace('<!-- build:render', '\n'.join(inline_script(r) for r in renders) + '\n<!-- build:render', 1)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write(html)
    print('wrote %s (%d KB), dev data %s, render scripts: %s' % (
        os.path.relpath(args.out, ROOT), os.path.getsize(args.out) // 1024,
        os.path.relpath(os.path.join(BUILD_DIR, 'match-data.js'), ROOT), ', '.join(renders) or 'none (placeholder pitch)'))


if __name__ == '__main__':
    main()
