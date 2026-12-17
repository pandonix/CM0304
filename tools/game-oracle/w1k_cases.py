"""W1-K: targeted calls of the original for leg K (the match-event config),
for the branches the real load does not take.

The machinery is W1-E's (w1e_cases.py), pointed at the W1-K trace
(w1k_trace.py) through w1g_cases.py's main. Three more kinds of change
(the JS side: src/test/game-dbg-check.js):
  ['fput', k, hex]   bytes written into the stream's file k bytes after its position;
  ['vfile', p, hex]  the file at normalized path p given these contents;
  ['vdel', p, '']    the file at p deleted.
load_config (008ef950) cases run on small made-up config files ('vfile';
the real one takes minutes): their keywords and language names are read
from the original's memory when the case is built, not written here.

Output (copy/, gitignored): copy/game-oracle/w1k/cases/<key>.cases / .json

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1k_cases.py [key ...]
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1k_trace as kt                       # noqa: E402  (configures w1g_trace for leg K)
import w1g_cases as gc                       # noqa: E402
import w1e_cases as ec                       # noqa: E402
import w1f_cases as fc                       # noqa: E402

gt = kt.gt
OUT = os.path.join(gt.OUTD, 'cases')
ec.THISCALL_STREAM |= {0x009747d0, 0x009754e0}
m32, m8 = ec.m32, ec.m8
u32 = ec.u32
m16 = fc.m16
LANGUAGE, LOADED = 0x00d54f6c, 0x00d2ac98

# the extra kinds of change, applied to the case's machine when it is made
_run, _vm = ec.Case.run, ec.Case.vm


def _case_run(self, mods, out, cover):
    self._extra = [x for x in mods if x[0] in ('fput', 'vfile', 'vdel')]
    try:
        return _run(self, mods, out, cover)
    finally:
        self._extra = []


def _case_vm(self):
    mc = _vm(self)
    for kind, a, h in getattr(self, '_extra', []):
        if kind == 'fput':
            fo = mc.files[ec.file_of(mc, ec.stream_of(int(self.meta['f'], 16), self.meta))]
            b, at = bytes.fromhex(h), fo.pos + a
            if len(fo.data) < at + len(b):
                fo.data.extend(b'\0' * (at + len(b) - len(fo.data)))
            fo.data[at:at + len(b)] = b
        elif kind == 'vfile':
            mc.vfs.overlay[a] = bytes.fromhex(h)
            mc.vfs.deleted.discard(a)
        elif kind == 'vdel':
            mc.vfs.overlay.pop(a, None)
            mc.vfs.deleted.add(a)
    self._extra = []
    return mc


ec.Case.run, ec.Case.vm = _case_run, _case_vm


def narrow(mc, a):
    b = bytes(mc.read(a, 64))
    return b[:b.index(0)].decode('ascii')


def string_units(mc, s):
    d = u32(mc, s + 4)
    return struct.unpack('<H', mc.read(d + 4, 2))[0], u32(mc, d + 8)


# -- small functions ------------------------------------------------------------------
def gen_number(c, mc):
    """0097a0f0 on made-up texts (a live heap block as the node's buffer)."""
    s = c.meta['ecx']
    d = u32(mc, s + 4)
    blk, = ec.live_blocks(mc, 1, 0x40)
    out = []
    for t in ['0x1f', '0X1F', '0x', '0', '', '-5', '--5', '12-', ' 7', '\t8\r\n', 'A', 'AB', 'ABC', 'ABCD', 'ABCDE',
              '5x', 'x', 'ŁB', '-', '2147483648', '-2147483649', '0xg', '9 9']:
        units = t.encode('utf-16le') + b'\0\0'
        out.append(([['mem', blk, units.hex()], m32(d + 8, blk), m16(d + 4, len(t))], f'text {t!r}'))
    return out


def gen_unit(c, mc):
    """0050b1d0 (ecx: the node pointer's address; the index) at the length,
    past it, and with upper bits set."""
    pp, esp = c.meta['ecx'], c.meta['esp']
    d = u32(mc, pp)
    n = struct.unpack('<H', mc.read(d + 4, 2))[0]
    return [([m32(esp + 4, v)], f'index {v:#x} (length {n})') for v in (n, n + 1, 0xffff, 0x10000, 0xffffffff)]


def gen_widen(c, mc):
    """009797b0 forwards (dst at or below src) and with n 0."""
    esp = c.meta['esp']
    blk, = ec.live_blocks(mc, 1, 0x80)
    return [([m32(esp + 4, blk), m32(esp + 8, blk + 0x40), m32(esp + 0xc, 5), ['mem', blk + 0x40, '6162636465']], 'dst below src'),
            ([m32(esp + 4, blk), m32(esp + 8, blk), m32(esp + 0xc, 3)], 'dst = src'),
            ([m32(esp + 0xc, 0)], 'n 0'),
            ([m32(esp + 4, blk), m32(esp + 8, blk + 0x40), m32(esp + 0xc, 0)], 'forwards, n 0'),
            ([m32(esp + 0xc, 0xffffffff)], 'n -1')]


def gen_remove(c, mc):
    """00458d10 (array, i, del, keep) on an array of 3 empty slots (a delete
    of an empty slot does nothing) and of 2 made-up pointers (no delete)."""
    a, esp = c.meta['ecx'], c.meta['esp']
    blk, = ec.live_blocks(mc, 1, 0x40)
    base = [m32(blk, 0), m32(blk + 4, 0), m32(blk + 8, 0), m32(a + 4, blk), m16(a + 8, 3)]
    out = []
    for i, dl, keep in ((0, 1, 1), (0, 1, 0), (0, 0, 0), (2, 0, 1), (2, 1, 0), (1, 0x100, 0x100), (0, 0, 1)):
        out.append((base + [m32(esp + 4, i), m32(esp + 8, dl), m32(esp + 0xc, keep)], f'3 elements: i {i}, del {dl:#x}, keep {keep:#x}'))
    out.append(([m32(blk, 0x5a5a5a5a), m32(blk + 4, 0x6b6b6b6b), m32(a + 4, blk), m16(a + 8, 2),
                 m32(esp + 4, 0), m32(esp + 8, 0), m32(esp + 0xc, 1)], '2 made-up pointers, no delete, order kept'))
    out.append(([m32(blk, 0x5a5a5a5a), m32(blk + 4, 0x6b6b6b6b), m32(a + 4, blk), m16(a + 8, 2),
                 m32(esp + 4, 0), m32(esp + 8, 0), m32(esp + 0xc, 0)], '2 made-up pointers, no delete, last moved'))
    return out


def gen_clear(c, mc):
    """007ffc20 (array, del, free): each flag, count 0, no buffer."""
    a, esp = c.meta['ecx'], c.meta['esp']
    out = [([m32(esp + 4, d), m32(esp + 8, f)], f'del {d:#x}, free {f:#x}') for d, f in ((0, 1), (1, 0), (0, 0), (0x100, 0x100))]
    out += [([m16(a + 8, 0)], 'count 0'), ([m32(a + 4, 0), m16(a + 8, 0)], 'no buffer')]
    return out


def gen_delete(c, mc):
    q = c.meta['w'][1]
    return [([m32(q, 0)], 'empty slot')]


def gen_char(c, mc):
    """009747d0: stop flag, pushed-back unit, byte mode, other byte order, end of file."""
    s = c.meta['ecx']
    return [([m32(s + 0x434, 1)], 'stopped (+0x434)'), ([m32(s + 0x41c, 0x41)], 'a unit pushed back'),
            ([m32(s + 0x41c, 0xffff)], '0xffff pushed back'),
            ([m32(s + 4, 0xffffffff)], 'byte mode'), ([m32(s + 4, 0)], 'byte order swapped'),
            ([m32(s + 4, 2)], 'byte order 2'), ([['eof']], 'at the end'),
            ([m32(s + 4, 0xffffffff), ['eof']], 'byte mode at the end'),
            ([['fput', 0, 'ffff']], 'unit 0xffff in the file')]


def gen_line(c, mc):
    """009754e0: the line reader's paths."""
    s = c.meta['ecx']
    u = lambda t: t.encode('utf-16le').hex()
    long_ = u('y' * 0x450 + '\n')
    return [([m32(s + 0x434, 1)], 'stopped'), ([['eof']], 'at the end'),
            ([['fput', 0, u('ab\rcd\n')]], 'CR then text: pushed back'),
            ([['fput', 0, u('ab\r\n')]], 'CRLF'), ([['fput', 0, u('ab\r')], ['fcut', 6]], 'CR at the end of the file'),
            ([['fput', 0, u('\n')]], 'empty line'), ([['fput', 0, long_]], 'a line of 0x450 units'),
            ([['fput', 0, u('z' * 0x3ff + '\n')]], 'a line of 0x3ff units'),
            ([['fput', 0, u('z' * 0x400 + '\n')]], 'a line of 0x400 units'),
            ([m32(s + 0x41c, 0x41)], 'a unit pushed back'), ([m32(s + 0x41c, 0xd)], 'CR pushed back'),
            ([m32(s + 4, 0xffffffff), ['fput', 0, b'ab\r\ncd'.hex()]], 'byte mode'),
            ([m32(s + 4, 0), ['fput', 0, '00610062000a']], 'byte order swapped'),
            ([['fput', 0, u('ab')], ['fcut', 4]], 'text then the end')]


def gen_resize16(c, mc):
    return fc.gen_resize(2)(c, mc)


# -- load_config on made-up files -----------------------------------------------------
def cfg_path(mc):
    for p in list(mc.vfs.overlay) + [mc.vfs.norm(gt.wt.gamevm.WIN_ROOT + 'data\\match events\\events.cfg')]:
        if p.endswith('match events\\events.cfg') and mc.vfs.read(p) is not None:
            return p
    raise SystemExit('events.cfg not found')


def gen_config(c, mc):
    p = cfg_path(mc)
    lang = u32(mc, LANGUAGE)
    ALL, ING, REP = narrow(mc, 0xc4336c), narrow(mc, 0xc433e4), narrow(mc, 0xc433dc)
    EN, ZH = narrow(mc, 0xc43554), narrow(mc, 0xc4355c)
    eng = [m32(lang + 4, 0xf4243)]        # the language whose folder name is EN

    def f(lines, bom=b'\xff\xfe', enc='utf-16le', nl='\r\n'):
        return ['vfile', p, (bom + nl.join(lines).encode(enc)).hex()]
    # every text gets an INGAME string, and no event ends with no text
    # (both would go to the error log 00981390, which has no port)
    good = ['# a comment', '', f'=5, 1, 2, 3, 4, 5, 6, 7, 8, SND_A, a.wav', '> 3, 1',
            f'{ING} {ALL}: one <p two', f'{REP} {EN}: three', f'REPLAY {EN}: four', '> 2,2',
            f'r {ZH}: other language', f'i {ALL}:five', f'{REP} {ALL}: six <t', f'{ING} {ALL}: five-b', '>\t4 ,\t 3',
            f'=\t7,0,0,0,0,0,0,0,0', '> 1, 0', f'I {EN}: seven', f'{ING} {ALL}: seven-b', '>-2, 1', f'I {ALL}: eight',
            f'{ING} {ALL}: eight-b', '=0x10, 9, 8, 7, 6, 5, 4, 3, 2,,', '> 6, 6', f'{ING} {ALL}: nine', '>  5',
            '=11,1,1,1,1,1,1,1,1, S, s', '> 1, 1', '#' * 0x420, '> 1, 2', f'{ING} {ALL}: ten', '=12,1', '> 3, 3',
            f'I {ALL}: last']
    out = [([f(good)] + eng, 'made-up file, language EN'),
           ([f(good, nl='\n')] + eng, 'LF line ends'),
           ([f(good, nl='\r')] + eng, 'CR line ends'),
           ([f(good, bom=b'\xfe\xff', enc='utf-16be')] + eng, 'big-endian'),
           ([f(good, bom=b'', enc='ascii')] + eng, 'no byte order mark (bytes)'),
           ([f(good)] + [m32(lang + 4, 0xf4242)], 'language ZH (0xf4242)'),
           ([f([])] + eng, 'empty file (mark only)'),
           ([['vfile', p, '']] + eng, 'empty file'),
           ([f(good), m32(LANGUAGE, 0)], 'no language object, -1 not loaded yet'),
           ([f(good), m32(LANGUAGE, 0), m32(LOADED, 0xffffffff)], 'no language object, -1 loaded'),
           ([f(good), m32(LOADED, 0xf4243)] + eng, 'already loaded for this language')]
    for lid in (5, 6, 7, 9, 0xc, 0x14, 0x1a, 0x20, 0x21, 0xf4241, 0x80000000):
        out.append(([f(good), m32(lang + 4, lid)], f'language {lid:#x}'))
    return out


def gen_nofile(c, mc):
    return [([['vdel', cfg_path(mc), ''], m32(u32(mc, LANGUAGE) + 4, 0xf4243)], 'no file')]


CASES = {
    '0097a0f0': ('events', {'gen': gen_number, 'stream': False}),
    '00979ab0': ('events', {'stack': [(1, v) for v in (0, 9, 0xa, 0xd, 0x20, 0x41, 0x8, 0xb, 0xc, 0x10009, 0xffff0020, 0x3000)], 'stream': False}),
    '0050b1d0': ('events', {'gen': gen_unit, 'stream': False}),
    '009797b0': ('events', {'gen': gen_widen, 'stream': False}),
    '00458d10': ('events', {'gen': gen_remove, 'stream': False}),
    '007ffc20': ('events', {'gen': gen_clear, 'stream': False}),
    '008ef400': ('events', {'gen': gen_delete, 'stream': False}),
    '004f94a0': ('events', {'gen': gen_resize16, 'stream': False}),
    '009747d0': ('events', {'gen': gen_char, 'stream': False}),
    '009754e0': ('events', {'gen': gen_line, 'stream': False}),
    '008ef950-nofile': ('events', {'gen': gen_nofile, 'stream': False, 'no_plain': 1}),
}

# load_config: one set per made-up file / language (a set stops at its
# first failure, e.g. an error-log path, which has no port)
def _one(k):
    return lambda c, mc: gen_config(c, mc)[k:k + 1]


for _k in range(22):
    CASES[f'008ef950-{_k:02d}'] = ('events', {'gen': _one(_k), 'stream': False, 'no_plain': 1})


if __name__ == '__main__':
    gc.main(CASES, OUT)
