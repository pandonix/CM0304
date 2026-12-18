"""W1-H: targeted calls of the original for leg H, for the branches the
real load does not take (person types 0, 6 and 8, the contract and booking
types, the version gates, the a2 / a6 flags, read failures, the keyed
objects' keys, dirty blocks for the constructors).

The machinery is W1-E's (w1e_cases.py: a case starts from the state at the
entry to one recorded call in a trace, changes the input, runs the original
in Unicorn and records the change it made), pointed at the W1-H traces and
functions (w1h_trace.py) as w1f_cases.py does for leg F. W1-E's module is
imported and redirected, not edited.

Version gates: the stream's remaining buffer is set to zeros and its file
cut at the buffer's end, so whatever a version makes the call read, the
counts it meets are 0 and the call ends; the gate's two sides then differ in
how far the stream moved and what was written. Each gate K is run at K-1,
K and K+1 (all other conditions of the test as recorded: a2 / a6 1).

Output (copy/, gitignored): copy/game-oracle/w1h/cases/<key>.cases / .json
(src/test/game-dbh.test.js replays them, src/test/game-dbh-check.js).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1h_cases.py [key ...]
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1h_trace as ht                       # noqa: E402  (configures w1g_trace for leg H)
import w1d_trace as wt                       # noqa: E402
import w1e_cases as ec                       # noqa: E402

gt = ht.gt
OUT = os.path.join(gt.OUTD, 'cases')
ec.et = gt
ec.OUT = OUT
ec.THISCALL_STREAM |= {0x00974250, 0x009742f0, 0x00974330}

m32, m8 = ec.m32, ec.m8


def ver(v):
    return ['mem', ec.VERSION, struct.pack('<H', v).hex()]


def zeros(c):
    """The stream's remaining buffer zero and its file ending there."""
    st = ec.stream_of(int(c.meta['f'], 16), c.meta)
    room, pos = ec.stream_room(c.st, st)
    return [['mem', st + ec.BUF + pos, '00' * max(room, 0)], ['fcut', 0]]


def pick_room(name, n=8):
    """The recorded call (of the first n) with the most room left in its
    stream's buffer."""
    def pick(ins):
        best = None
        for k, m in ins[:n]:
            c = ec.Case(name, k, m)
            room, _ = ec.stream_room(c.st, ec.stream_of(int(m['f'], 16), m))
            if best is None or room > best[0]:
                best = (room, (k, m))
        return [best[1]]
    return pick


def gen_ver(ks):
    def gen(c, mc):
        z = zeros(c)
        out = [(z, 'zeros')]
        for K in ks:
            for v in (K - 1, K, K + 1):
                out.append((z + [ver(v)], f'zeros, version {v:#x}'))
        return out
    return gen


def gen_flags(c, mc):
    """a2 and a6 (stack words 2 and 6) each 0, and both; their upper bytes
    set with the low byte 0; with the buffer as recorded and zeroed."""
    esp = c.meta['esp']
    z = zeros(c)
    out = []
    for tag, mods in (('', []), ('zeros, ', z)):
        out += [(mods + [m32(esp + 8, 0)], f'{tag}a2 0'), (mods + [m32(esp + 0x18, 0)], f'{tag}a6 0'),
                (mods + [m32(esp + 8, 0), m32(esp + 0x18, 0)], f'{tag}a2 0, a6 0'),
                (mods + [m32(esp + 8, 0x100), m32(esp + 0x18, 0x100)], f'{tag}a2, a6 0x100 (low byte 0)')]
    return out


def gen_types(types):
    """The table instance on its first record only: count 1, the type
    byte t, the rest of the buffer zero (and, for some types, as it was),
    the file cut at the buffer's end; also counts 0 and -1."""
    def gen(c, mc):
        st = c.meta['w'][1]
        room, pos = ec.stream_room(c.st, st)
        if room < 5:
            raise SystemExit(f'table: only {room} bytes in the buffer')
        sw = ec.order_swapped(c)
        cnt = lambda n: ['mem', st + ec.BUF + pos, struct.pack('>i' if sw else '<i', n).hex()]
        typ = lambda t: ['mem', st + ec.BUF + pos + 4, f'{t:02x}']
        rest = ['mem', st + ec.BUF + pos + 5, '00' * (room - 5)]
        cut = ['fcut', 0]
        out = [([cnt(0), cut], 'count 0'), ([cnt(-1), cut], 'count -1')]
        for t in types:
            out.append(([cnt(1), typ(t), rest, cut], f'count 1, type {t:#x}, zeros after'))
        for t in (0, 6, 8):
            out.append(([cnt(1), typ(t), cut], f'count 1, type {t:#x}, the recorded bytes after'))
        return out
    return gen


def gen_stack1(values):
    def gen(c, mc):
        return [([m32(c.meta['esp'] + 4, v)], f'argument 1 = {v:#x}') for v in values]
    return gen


def gen_keys(c, mc):
    """0099be20: keys no entry has; no registry."""
    esp = c.meta['esp']
    return [([m32(esp + 4, 0), m32(esp + 8, 0)], 'keys 0, 0'),
            ([m32(esp + 8, 0x12345678)], 'second key unknown'),
            ([m32(esp + 4, 0x12345678)], 'first key unknown'),
            ([m32(0x00eef484, 0)], 'no registry')]


def gen_dirty(size):
    """A constructor run on a block that is not zero (w1f_cases.py)."""
    def gen(c, mc):
        o = c.meta['ecx']
        # the object and the 16 bytes before it (a block at the heap's top
        # has nothing mapped after it in the JS state)
        pat = bytes(((k * 29 + 0x5b) & 0xff) | 1 for k in range(size + 0x10)).hex()
        return [([['mem', o - 0x10, pat]], f'{size:#x} bytes and the 16 before non-zero')]
    return gen


def key(s):
    """A four-character key as the u32 the original compares."""
    return struct.unpack('>I', s.encode())[0]


P, T = 'people', 'team'
ALL_TYPES = list(range(0, 13)) + [13, 0x7f, 0x80, 0xff]
CASES = {
    # person types 0..12 and out of range, and the TEAM table's
    '00742a00-t': (P, {'gen': gen_types(ALL_TYPES), 'no_plain': 1}),
    '00746a40-t': (T, {'gen': gen_types(ALL_TYPES), 'no_plain': 1}),
    # makers: contract types, booking-count types
    '00767fc0-t': (P, {'gen': gen_stack1([0, 1, 2, 3, 4, 5, 6, 7, 0xff, 0x100, 0x105]), 'stream': False}),
    '007a5b40-t': (P, {'gen': gen_stack1([0, 1, 2, 3, 4, 5, 6, 0xff, 0x100, 0x104]), 'stream': False}),
    # keyed objects
    '0099be20-k': (P, {'gen': gen_keys, 'stream': False}),
}
# the filters' rule makers: every key, and keys around them
NEWS_KEYS = ['ncfr', 'nsfr', 'ncor', 'nclr']
SQUAD_KEYS = ['psfr', 'sqfr', 'vpfr']
KEYV = [key(k) for k in NEWS_KEYS + SQUAD_KEYS] + [0, key('ncor') - 1, key('ncor') + 1, 0xffffffff]
CASES['006e1160-k'] = (P, {'gen': gen_stack1(KEYV), 'stream': False})
CASES['006e1fb0-k'] = (P, {'gen': gen_stack1(KEYV), 'stream': False})

# version gates (the reads' K values, from the ports' tests)
GATES = {
    0x0076df50: [0x2a, 0x2c, 0x30, 0x3c, 0x52, 0x65, 0x7a],
    0x00771570: [0x24, 0x27, 0x3a, 0x3d, 0x3f, 0x48, 0x4b, 0x4c, 0x4f, 0x5e, 0x6a, 0x72, 0x77, 0x7f, 0x80, 0x84,
                 0x85, 0x8a],
    0x00799fc0: [0x8f],
    0x00799330: [0x30, 0x53, 0x61],
    0x00762480: [0x2e, 0x32, 0x46, 0x5f, 0x82, 0x87],
    0x0078fca0: [0x35],
    0x00797ab0: [0x63],
    0x007501d0: [0x27, 0x29, 0x35, 0x38, 0x3e, 0x41, 0x44, 0x88, 0x89, 0x8b, 0x8d],
    0x00799250: [0x51, 0x53],
    0x00772070: [0x7b],
    0x00785320: [0x45],
    0x00764790: [0x67],
    0x0078c380: [0x1f, 0x5d, 0x69, 0x7c],
    0x0074d760: [0x20, 0x40],
    0x00761770: [0x1d, 0x3a, 0x4a, 0x4d, 0x6e, 0x74, 0x78],
    0x0078cdf0: [0x75, 0x79],
    0x007a5490: [0x86],
}
TEAM_FNS = {0x007501d0, 0x0078c380, 0x0074d760, 0x007a5490}
for f, ks in GATES.items():
    name = T if f in TEAM_FNS else P
    CASES[f'{f:08x}-v'] = (name, {'gen': gen_ver(ks), 'pick': pick_room(name), 'no_plain': 1})

# a2 / a6 on the 7-argument reads
for f in (0x00723340, 0x00799af0, 0x0072a010, 0x00796e30, 0x0078ff00, 0x0076df50, 0x00799fc0, 0x00797ab0,
          0x00771570, 0x00761770, 0x0074d760, 0x007501d0, 0x0078c380):
    name = T if f in TEAM_FNS else P
    CASES[f'{f:08x}-a'] = (name, {'gen': gen_flags, 'no_plain': 1})

# read failures at each byte (the recorded call with the most room); the
# big reads (00771570, 00761770, 0076df50, 0078ff00, 00799fc0, 007501d0,
# 0078c380) are left for a later relay: a cut at every byte of a whole
# person is hundreds of cases each. The references (0073bbe0, 0073bf10,
# 00741360, 00734f80, 00468500) take the stream as their second stack
# argument, which w1e_cases.py and game-dbg-check.js do not handle for
# 'eof' (nor 00974330, the stream in ecx, which game-dbg-check.js does not
# know): their failures are reached through their callers' cut sets
for f in (0x00764790, 0x0079bc60, 0x0078fca0, 0x00772070, 0x007834b0, 0x00775650, 0x00782a90, 0x00782930,
          0x00783750, 0x00775020, 0x00785320, 0x00782620, 0x00782470, 0x00782360, 0x00782090, 0x007a5c20,
          0x007a5a20, 0x0076e920, 0x0076e9e0, 0x0076e960, 0x0079c600, 0x0079a660, 0x0078ca00, 0x0078cdf0,
          0x00762480, 0x00797150, 0x00799330, 0x00799250, 0x007a5490, 0x009b0b60, 0x004f4e00, 0x0044ada0, 0x009b0a70, 0x006e01c0, 0x006e0bc0,
          0x006e14f0, 0x006e1a80, 0x006e24f0, 0x0072a010, 0x00796e30, 0x00797ab0, 0x0074d760, 0x00723340):
    name = T if f in TEAM_FNS else P
    CASES[f'{f:08x}-f'] = (name, {'fail': 1, 'no_plain': 1})

# constructors on dirty blocks
for f, size in ((0x0044aa40, 0x20), (0x0044ad30, 0x1c), (0x009b1130, 0x28), (0x006e10f0, 0x28), (0x006e1f80, 0x28),
                (0x006e0b10, 0xc), (0x006e1450, 0xc), (0x006e18f0, 0x18), (0x006e2400, 0x14), (0x006e00f0, 0xc),
                (0x00401680, 0x30), (0x00721ef0, 0x38), (0x00798010, 0xe0), (0x0076e5f0, 0x16c), (0x0079a2f0, 0x1a4),
                (0x00771c90, 0x2a4), (0x00764e20, 0x38), (0x00522ca0, 0x68), (0x006bfab0, 0x40), (0x0078fc50, 0x20),
                (0x00785460, 0x2c), (0x00782a40, 0x28), (0x004c4640, 0x3c), (0x00797860, 0x1c), (0x007999d0, 0x3c),
                (0x0044bab0, 0x28), (0x00752240, 0xd0), (0x0078c840, 0xe8)):
    name = T if f in (0x0044bab0, 0x00752240, 0x0078c840) else P
    CASES[f'{f:08x}-d'] = (name, {'gen': gen_dirty(size), 'stream': False, 'no_plain': 1})


def main():
    os.makedirs(OUT, exist_ok=True)
    wt.OUTD = gt.OUTD
    want = sys.argv[1:] or sorted(CASES)
    for k in want:
        if k not in CASES:
            print(k, 'no such case set')
            continue
        f = int(k.split('-')[0], 16)
        name, kinds = CASES[k]
        try:
            r = ec.build(f, os.path.join(OUT, f'{k}.cases'), (name, kinds))
        except BaseException as x:      # noqa: BLE001 - report and go on (SystemExit included)
            print(f'{k} FAILED {type(x).__name__}: {x}')
            sys.stdout.flush()
            continue
        print(k, r['cases'], 'cases', json.dumps(r['log'])[:300])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
