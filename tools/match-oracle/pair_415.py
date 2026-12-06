#!/usr/bin/env python3
"""Function pairing 4.1.0 -> 4.1.5 for the match engine (plan M11 item 1).

machine_415.address_map() pairs functions whose instructions are identical
once image addresses are masked (unique on both sides), plus the addresses
those pairs use. Functions that changed between the builds stay unpaired
there. This module extends the function pairs for the match port:

  hand      PAIRS_415 below, each checked by hand
  layout    between two consecutive pairs (in the 4.1.0 order, and in the
            same order in 4.1.5) the functions left unpaired on both sides,
            when both sides hold the same number of functions; the sizes
            must agree within a factor of 1.6
  calls     the instruction streams of a pair aligned (difflib over the
            masked instructions); a call target used at aligned positions
            with one partner only is paired
The two passes repeat until nothing is added. A partner claimed twice is
dropped on both sides.

The result is cached in copy/replay/funcmap-4.1.0-4.1.5.json (derived exe
data, gitignored); delete it to rebuild.

  copy/venv-oracle/bin/python -I tools/match-oracle/pair_415.py [--check]

--check prints, for the pairs not made by identical instructions, how many
of the 4.1.0 function's callees map onto the 4.1.5 function's callees and
whether their strings agree: the evidence for each changed pair.
"""
import bisect
import collections
import difflib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine_415 as M                          # noqa: E402
from pe import PE                                # noqa: E402

CACHE = os.path.join(M.machine.ROOT, 'copy', 'replay', 'funcmap-4.1.0-4.1.5.json')

# Pairs the automatic passes miss or need as anchors (checked 2026-12-05):
PAIRS_415 = {
    0x0058b640: 0x0058c670,  # STRING ctor: 25 bytes both, one caller each, caller pairs agree
    0x006a2210: 0x006a6660,  # load tactics from the game: caller position (5 votes); 291 -> 342 bytes
    0x008cb750: 0x008d5e10,  # .mdt loaders: the six share one instruction shape, so none is
    0x008cb8b0: 0x008d5f70,  #   unique; same order, same sizes (008cba00: 957 -> 960 bytes),
    0x008cba00: 0x008d60c0,  #   same file-name strings
    0x008cbdd0: 0x008d6490,
    0x008cbf40: 0x008d6600,
    0x008cc0b0: 0x008d6770,
    0x008de690: 0x008e8fb0,  # MATCH setup block 008de460 .. 008df790: same layout function for
    0x008de850: 0x008e9170,  #   function (MATCH::MATCH; machine_415 EXTRA has it too)
    0x008deb20: 0x008e9440,  #   writes the packed match file (same strings)
    0x008dee90: 0x008e97c0,  #   MATCH setup from a fixture
    0x0095d540: 0x00969b70,  # formation names (4.1.5 lists one more: 4-4-1-1)
}
# Entries in the 4.1.5 export that are not function starts. The Ghidra run
# for 4.1.5 applied tools/ghidra/names/cm0304.exe.tsv, whose addresses are
# 4.1.0 ones; where such an address falls inside 4.1.5 code, Ghidra made a
# function there (with the 4.1.0 name), cutting the real function in two.
# They are recognised as: an address of the names file that is an entry of
# the 4.1.5 export, has no callers there, and does not sit after int3/ret/nop
# padding on a 16-byte boundary. (008e9df0, inside 008e97c0, is one.)
NAMES_410 = os.path.join(M.machine.ROOT, 'tools', 'ghidra', 'names', 'cm0304.exe.tsv')


def _spurious():
    img, base = PE(M.EXE_415).image(), PE(M.EXE_415).image_base
    callers = {}
    for line in open(M.FUNCS_415, encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] != 'entry':
            callers[int(f[0], 16)] = int(f[3] or 0)
    out = set()
    for line in open(NAMES_410, encoding='utf-8'):
        if line.startswith(('#', 'address')) or not line.strip():
            continue
        a = int(line.split('\t')[0], 16)
        if callers.get(a) == 0 and not (a % 16 == 0 and img[a - base - 1] in (0xcc, 0xc3, 0x90)):
            out.add(a)
    return out


SPURIOUS_415 = _spurious()
CRT_410, CRT_415 = 0x00a2fe00, 0x00a3fed0   # start of the import thunks / CRT
# Only the code between the session module and the CRT is extended.
EXTEND_RANGE = (0x005a0000, 0x00a2fe00)


_SIZES = None


def sizes():
    """({4.1.0 entry: bytes}, {4.1.5 entry: bytes}) from the exports."""
    global _SIZES
    if _SIZES is None:
        _SIZES = _sizes()
    return _SIZES


def _sizes():
    f0 = dict(M.functions(M.FUNCS_410))
    f1 = {a: n for a, n in M.functions(M.FUNCS_415) if a not in SPURIOUS_415}
    pe = PE(M.EXE_415)
    img, base = pe.image(), pe.image_base
    e1 = sorted(f1)
    for s in SPURIOUS_415:           # the function a spurious entry cut keeps its body
        a = e1[bisect.bisect_left(e1, s) - 1]
        end = e1[bisect.bisect_right(e1, s)]
        while end > s and img[end - 1 - base] == 0xcc:
            end -= 1
        if a + f1[a] >= s - 16:      # only when the export's function ran up to the cut
            CUT_415[a] = f1[a] = end - a
    # functions the export sized to one byte (MATCH::unpack in both builds):
    # up to the next entry, less the padding
    for f, exe in ((f0, M.EXE_410), (f1, M.EXE_415)):
        pe = PE(exe)
        img, base = pe.image(), pe.image_base
        e = sorted(f)
        for i, a in enumerate(e[:-1]):
            if f[a] <= 1:
                end = e[i + 1]
                while end > a + 1 and img[end - 1 - base] == 0xcc:
                    end -= 1
                f[a] = end - a
    return f0, f1


CUT_415 = {}   # 4.1.5 functions a spurious entry cut: {entry: whole size}


def _stream(cs, img, base, a, n):
    out = []
    for ins in cs.disasm(bytes(img[a - base:a - base + n]), a):
        refs = [int(x, 16) for x in M.HEX.findall(ins.op_str) if M.IMG_LO <= int(x, 16) < M.IMG_HI]
        out.append((ins.mnemonic + ' ' + M.HEX.sub('A', ins.op_str), refs))
    return out


def build():
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    amap, _ = M.address_map()
    f0, f1 = sizes()
    p0, p1 = PE(M.EXE_410), PE(M.EXE_415)
    i0, i1 = p0.image(), p1.image()
    b0, b1 = p0.image_base, p1.image_base
    fp = {a: b for a, b in {**amap, **PAIRS_415}.items() if a in f0 and b in f1}
    how = {a: 'auto' for a in fp}
    how.update({a: 'hand' for a in PAIRS_415})
    cnt = collections.Counter(fp.values())
    fp = {a: b for a, b in fp.items() if cnt[b] == 1 or a in PAIRS_415}
    lo, hi = EXTEND_RANGE
    e0 = sorted(a for a in f0 if lo <= a < hi)
    e1 = sorted(f1)
    streams = {}

    def layout():
        added = 0
        rev = set(fp.values())
        anchors = [a for a in e0 if a in fp]
        for x, y in zip(anchors, anchors[1:]):
            bx, by = fp[x], fp[y]
            if not bx < by:
                continue
            all0 = e0[bisect.bisect_right(e0, x):bisect.bisect_left(e0, y)]
            all1 = e1[bisect.bisect_right(e1, bx):bisect.bisect_left(e1, by)]
            u0 = [a for a in all0 if a not in fp]
            u1 = [b for b in all1 if b not in rev]
            if u0 and len(u0) == len(u1) and len(all0) == len(all1):
                for a, b in zip(u0, u1):
                    if 1 / 1.6 <= f1[b] / max(f0[a], 1) <= 1.6:
                        fp[a], how[a] = b, 'layout'
                        added += 1
        return added

    def calls():
        votes = collections.defaultdict(collections.Counter)
        rev = set(fp.values())
        for a, b in list(fp.items()):
            if not lo <= a < hi:
                continue
            if a not in streams:
                streams[a] = (_stream(cs, i0, b0, a, f0[a]), _stream(cs, i1, b1, b, f1[b]))
            x, y = streams[a]
            if not any(t in f0 and t not in fp for _, r in x for t in r):
                continue
            sm = difflib.SequenceMatcher(None, [k for k, _ in x], [k for k, _ in y], autojunk=False)
            for tag, a0, a1, c0, _ in sm.get_opcodes():
                if tag != 'equal':
                    continue
                for k in range(a1 - a0):
                    for r, q in zip(x[a0 + k][1], y[c0 + k][1]):
                        if r in f0 and r not in fp and q in f1 and q not in rev:
                            votes[r][q] += 1
        added = 0
        for r, c in votes.items():
            if len(c) == 1:
                fp[r], how[r] = next(iter(c)), 'calls'
                added += 1
        cnt = collections.Counter(fp.values())
        for a in [a for a, b in fp.items() if cnt[b] > 1 and how[a] in ('layout', 'calls')]:
            del fp[a]
        return added

    while layout() + calls():
        pass

    # code entries the 4.1.5 export lacks (qsort comparators handed over as
    # immediates; call targets in functions Ghidra sized to one byte):
    # paired where the operands sit at aligned positions
    def loose(r, f, crt, img, base, called=False):
        # an address in the code that the export lacks and that looks like
        # an entry: 16-aligned, after int3 / ret / nop padding (a call
        # target needs the alignment only)
        return (0x00401000 <= r < crt and r not in f and r % 16 == 0
                and (called or img[r - base - 1] in (0xcc, 0xc3, 0x90)))
    def code_votes(pairs, sized):
        votes = collections.defaultdict(collections.Counter)
        for a, b in pairs:
            if not lo <= a < hi:
                continue
            n0, n1 = sized(a, b)
            y = streams[a][1] if a in streams else _stream(cs, i1, b1, b, n1)
            if not any(loose(q, f1, CRT_415, i1, b1, k.startswith('call ')) for k, r in y for q in r):
                continue
            if a not in streams:
                streams[a] = (_stream(cs, i0, b0, a, n0), y)
            x = streams[a][0]
            sm = difflib.SequenceMatcher(None, [k for k, _ in x], [k for k, _ in y], autojunk=False)
            for tag, a0, a1, c0, _ in sm.get_opcodes():
                if tag != 'equal':
                    continue
                for k in range(a1 - a0):
                    if x[a0 + k][0].startswith(('push ', 'call ')):
                        called = x[a0 + k][0].startswith('call ')
                        for r, q in zip(x[a0 + k][1], y[c0 + k][1]):
                            if (r not in fp and (r in f0 or loose(r, f0, CRT_410, i0, b0, called))
                                    and loose(q, f1, CRT_415, i1, b1, called)):
                                votes[r][q] += 1
        return {r: next(iter(c)) for r, c in votes.items() if len(c) == 1}
    code = code_votes(fp.items(), lambda a, b: (f0[a], f1[b]))
    # one more round inside the code entries just paired that the 4.1.0
    # export knows (same size assumed on both sides)
    more = code_votes([(a, b) for a, b in code.items() if a in f0], lambda a, b: (f0[a], f0[a]))
    code.update({r: q for r, q in more.items() if r not in code})
    return {'pairs': {f'{a:08x}': [f'{b:08x}', how[a]] for a, b in sorted(fp.items())},
            'code': {f'{a:08x}': f'{b:08x}' for a, b in sorted(code.items())}}


_FP = None
_CODE_PAIRS = None


def function_pairs():
    """{4.1.0 entry: (4.1.5 entry, how)} with how in auto | hand | layout | calls."""
    global _FP, _CODE_PAIRS
    if _FP is None:
        if not os.path.exists(CACHE):
            os.makedirs(os.path.dirname(CACHE), exist_ok=True)
            json.dump(build(), open(CACHE, 'w'))
        d = json.load(open(CACHE))
        _FP = {int(k, 16): (int(v[0], 16), v[1]) for k, v in d['pairs'].items()}
        _CODE_PAIRS = {int(k, 16): int(v, 16) for k, v in d.get('code', {}).items()}
    return _FP


_CODE = None


def same_code(a, b, n=None):
    """True when 4.1.0 a and 4.1.5 b have identical instructions, image
    addresses masked. Tried on the export's sizes, then on the bytes up to
    the next entry less the int3 padding (the export sometimes stops a byte
    or a few instructions short of the last ret). n: the size to use on both
    sides for code the export lacks."""
    global _CODE
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    if _CODE is None:
        f0, f1 = sizes()
        p0, p1 = PE(M.EXE_410), PE(M.EXE_415)
        _CODE = (Cs(CS_ARCH_X86, CS_MODE_32), (p0.image(), p0.image_base, f0, sorted(f0)),
                 (p1.image(), p1.image_base, f1, sorted(f1)))
    cs, side0, side1 = _CODE
    if n is not None:
        return (M.normalize(cs, side0[0], side0[1], a, n)[0]
                == M.normalize(cs, side1[0], side1[1], b, n)[0])

    def sig(side, x, padded):
        img, base, f, e = side
        n = f[x]
        if padded:
            i = bisect.bisect_right(e, x)
            end = e[i] if i < len(e) else x + n
            while end > x + n and img[end - 1 - base] == 0xcc:
                end -= 1
            n = max(n, end - x)
        return M.normalize(cs, img, base, x, n)[0]
    return sig(side0, a, False) == sig(side1, b, False) or sig(side0, a, True) == sig(side1, b, True)


def address_map():
    """machine_415.address_map() with the extended function pairs on top."""
    amap, _ = M.address_map()
    fp = function_pairs()
    return {**amap, **_CODE_PAIRS, **{a: b for a, (b, _) in fp.items()}}


def check(only=None):
    import closure as C
    fp = function_pairs()
    amap = address_map()
    calls0, calls1 = collections.defaultdict(set), collections.defaultdict(set)
    for path, d in ((os.path.join(C.ROOT, 'copy', 're', 'cm0304-4.1.0', 'export', 'calls.tsv'), calls0),
                    (os.path.join(C.EXPORT_415, 'calls.tsv'), calls1)):
        for r in C.read_tsv(path):
            if 'EXTERNAL' not in r['callee']:
                d[int(r['caller'], 16)].add(int(r['callee'], 16))
    strs = [collections.defaultdict(set), collections.defaultdict(set)]
    for k, path in enumerate((os.path.join(C.ROOT, 'copy', 're', 'cm0304-4.1.0', 'export', 'strings.tsv'),
                              os.path.join(C.EXPORT_415, 'strings.tsv'))):
        for r in C.read_tsv(path):
            for fn in (r.get('functions') or '').split(','):
                if fn:
                    strs[k][int(fn, 16)].add(r['text'])
    for a, (b, how) in sorted(fp.items()):
        if how == 'auto' or (only and a not in only):
            continue
        c0 = calls0.get(a, set())
        hit = sum(1 for t in c0 if amap.get(t) in calls1.get(b, ()))
        s0, s1 = strs[0].get(a, set()), strs[1].get(b, set())
        print(f'{a:08x}\t{b:08x}\t{how}\tcallees {hit}/{len(c0)} of {len(calls1.get(b, ()))}\t'
              f'strings {len(s0 & s1)}/{len(s0)} of {len(s1)}')


if __name__ == '__main__':
    fp = function_pairs()
    c = collections.Counter(h for _, h in fp.values())
    print(f'function pairs: {len(fp)} (' + ', '.join(f'{k} {v}' for k, v in sorted(c.items())) + ')')
    if '--check' in sys.argv:
        check()
