"""The oracle machine for the 4.1.5 Chinese exe (copy/CM0304-MC/cm0304.exe).

Plan M10, stream B. The oracle was written against the 4.1.0 exe and names
4.1.0 addresses throughout. This module maps them to 4.1.5:

  * functions are paired by their normalized instructions (image addresses
    masked, jumps inside the function made relative); a pair must be unique
    on both sides;
  * then every image address the two functions of a pair use at the same
    instruction (call targets, globals, vtables, tables) is paired too, and
    called functions found this way are paired and harvested in turn.

An address used with two different partners is dropped as ambiguous. The map
is cached under copy/replay/ (derived exe data, not for the repository).

  ADDR(a)        4.1.0 address -> 4.1.5 address (OracleError when unmapped)
  Machine415()   a ProbeMachine on the 4.1.5 exe with the 4.1.0 hooks moved

  copy/venv-oracle/bin/python -I tools/match-oracle/machine_415.py [0x008dde10 ...]
"""
import collections
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine                                   # noqa: E402
from machine import OracleError                  # noqa: E402
from pe import PE                                # noqa: E402

EXE_410 = machine.EXE
EXE_415 = os.path.join(machine.ROOT, 'copy', 'CM0304-MC', 'cm0304.exe')
FUNCS_410 = os.path.join(machine.ROOT, 'copy', 're', 'cm0304-4.1.0', 'export', 'functions.tsv')
FUNCS_415 = os.path.join(machine.ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
VTABLES_410 = os.path.join(machine.ROOT, 'copy', 're', 'cm0304-4.1.0', 'rtti', 'rtti_vtables.tsv')
VTABLES_415 = os.path.join(machine.ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'rtti', 'rtti_vtables.tsv')
CACHE = os.path.join(machine.ROOT, 'copy', 'replay', 'addrmap-4.1.0-4.1.5.json')

IMG_LO, IMG_HI = 0x00400000, 0x01000000
HEX = re.compile(r'0x[0-9a-f]+')


def functions(path):
    out = []
    for line in open(path, encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if f[0] == 'entry':
            continue
        out.append((int(f[0], 16), int(f[2])))
    return out


def normalize(cs, img, base, start, size):
    """(signature, [image addresses in instruction order]) of one function."""
    code = bytes(img[start - base:start - base + size])
    sig, refs = [], []
    for ins in cs.disasm(code, start):
        ops = ins.op_str

        def mask(mt):
            v = int(mt.group(0), 16)
            if start <= v < start + size and ins.mnemonic[0] in 'jlc':
                return f'L{v - start:x}'
            if IMG_LO <= v < IMG_HI:
                refs.append(v)
                return 'A'
            return mt.group(0)
        sig.append(ins.mnemonic + ' ' + HEX.sub(mask, ops))
    return '\n'.join(sig), refs


def build_map():
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    sides = []
    for exe, funcs in ((EXE_410, FUNCS_410), (EXE_415, FUNCS_415)):
        pe = PE(exe)
        img, base = pe.image(), pe.image_base
        table = {}
        for start, size in functions(funcs):
            if size <= 0:
                continue
            table[start] = normalize(cs, img, base, start, size)
        sides.append(table)
    old, new = sides
    by_sig = [collections.defaultdict(list), collections.defaultdict(list)]
    for k, side in enumerate(sides):
        for a, (sig, _) in side.items():
            by_sig[k][sig].append(a)
    fpairs = {}
    for sig, olds in by_sig[0].items():
        news = by_sig[1].get(sig, [])
        if len(olds) == 1 and len(news) == 1:
            fpairs[olds[0]] = news[0]
    # RTTI: a class's vftable, and each slot's target, pair by class name,
    # subobject offset and slot number (classes whose layout changed keep
    # the pairs both sides agree on: same slot count).
    rtti = []
    for path in (VTABLES_410, VTABLES_415):
        t = collections.defaultdict(dict)
        for line in open(path, encoding='utf-8'):
            f = line.rstrip('\n').split('\t')
            if f[0] == 'class':
                continue
            t[(f[0], f[1])][int(f[3])] = (int(f[2], 16), int(f[4], 16))
        rtti.append(t)
    vt_pairs = {}
    for key, slots in rtti[0].items():
        other = rtti[1].get(key)
        if not other or len(other) != len(slots):
            continue
        vt_pairs[slots[0][0]] = other[0][0]
        for k, (_, target) in slots.items():
            t2 = other[k][1]
            if target in old and t2 in new and target not in fpairs:
                fpairs[target] = t2
    # Harvest operand pairs; extend function pairs through call targets.
    votes = collections.defaultdict(collections.Counter)
    queue = list(fpairs.items())
    seen = set()
    while queue:
        a, b = queue.pop()
        if (a, b) in seen:
            continue
        seen.add((a, b))
        ra, rb = old[a][1], new[b][1]
        if len(ra) != len(rb):
            continue
        for x, y in zip(ra, rb):
            votes[x][y] += 1
            if x in old and y in new and x not in fpairs and len(old[x][1]) == len(new[y][1]):
                # Same shape required: a callee is paired only if its masked
                # instructions agree too.
                if old[x][0] == new[y][0]:
                    fpairs[x] = y
                    queue.append((x, y))
    amap, ambiguous = {}, {}
    for x, c in votes.items():
        if len(c) == 1:
            amap[x] = next(iter(c))
        else:
            ambiguous[x] = dict(c)
    for a, b in fpairs.items():
        amap.setdefault(a, b)
    for a, b in vt_pairs.items():
        if amap.setdefault(a, b) != b:
            ambiguous[a] = {amap.pop(a): 0, b: 0}
    return {'map': {f'{k:08x}': f'{v:08x}' for k, v in sorted(amap.items())},
            'ambiguous': {f'{k:08x}': {f'{y:08x}': n for y, n in v.items()} for k, v in ambiguous.items()},
            'functions_paired': len(fpairs)}


def align_refs(targets):
    """Second pass for addresses only changed functions use: for each 4.1.0
    function that references one of `targets` and has a 4.1.5 partner, align
    the two instruction streams (difflib on the masked instructions) and pair
    the operands at aligned positions. Returns {old: Counter(new)}."""
    import difflib
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    amap, _ = address_map()
    pe0, pe1 = PE(EXE_410), PE(EXE_415)
    i0, i1 = pe0.image(), pe1.image()
    f0, f1 = dict(functions(FUNCS_410)), dict(functions(FUNCS_415))
    targets = set(targets)

    def stream(img, a, n):
        out = []
        for ins in cs.disasm(bytes(img[a - 0x400000:a - 0x400000 + n]), a):
            refs = [int(h, 16) for h in HEX.findall(ins.op_str) if IMG_LO <= int(h, 16) < IMG_HI]
            out.append((ins.mnemonic + ' ' + HEX.sub('A', ins.op_str), refs))
        return out
    votes = collections.defaultdict(collections.Counter)
    for a, n in f0.items():
        b = amap.get(a)
        if b is None or b not in f1:
            continue
        x = stream(i0, a, n)
        if not any(r in targets for _, rs in x for r in rs):
            continue
        y = stream(i1, b, f1[b])
        sm = difflib.SequenceMatcher(None, [k for k, _ in x], [k for k, _ in y], autojunk=False)
        for tag, a0, a1, b0, b1 in sm.get_opcodes():
            if tag != 'equal':
                continue
            for k in range(a1 - a0):
                for r, q in zip(x[a0 + k][1], y[b0 + k][1]):
                    if r in targets:
                        votes[r][q] += 1
    return votes


# Pairs the automatic passes miss, each checked by hand (2026-12-05):
EXTRA = {
    0x008de850: 0x008e9170,   # MATCH::MATCH: the constructor rebuild_match calls (005ab360 / 005ac750)
    0x00d16a63: 0x00d2ab1e,   # tables-loaded flag: align_refs (2 votes), both bytes 1 in the image
    0x00d16867: 0x00d2a98f,   # engine-on flag: align_refs (1 vote), both bytes 1 in the image
    0x00e5ef60: 0x00e74208,   # speed_direction_table: align_refs (3 votes), neighbours +0x152a8
    0x00daf2e0: 0x00dc4588,   # angle_lookup_table: +0x152a8; referenced twice in both exes
    0x00de9c60: 0x00dfef08,   # distance_lookup_table: +0x152a8; referenced once in both exes
}
MATCH_SIZE = 0xa0f90          # 4.1.0: 0xa0f88; fields from +0xa0f30 on moved, all below kept

_MAP = None


def address_map():
    global _MAP
    if _MAP is None:
        if not os.path.exists(CACHE):
            os.makedirs(os.path.dirname(CACHE), exist_ok=True)
            json.dump(build_map(), open(CACHE, 'w'))
        d = json.load(open(CACHE))
        _MAP = ({**{int(k, 16): int(v, 16) for k, v in d['map'].items()}, **EXTRA},
                {int(k, 16): {int(y, 16): n for y, n in v.items()} for k, v in d['ambiguous'].items()})
    return _MAP


def ADDR(a):
    m, amb = address_map()
    if a in m:
        return m[a]
    if a in amb:
        raise OracleError(f'{a:#010x} maps ambiguously to 4.1.5: {amb[a]}')
    raise OracleError(f'{a:#010x} has no 4.1.5 partner')


def install_tables(mc):
    """oracle_lib.install_tables at the 4.1.5 addresses."""
    import oracle_lib
    saved = dict(oracle_lib.PLACEMENT)
    try:
        for k, (addr, *rest) in saved.items():
            oracle_lib.PLACEMENT[k] = (ADDR(addr), *rest)
        oracle_lib.install_tables(mc)
    finally:
        oracle_lib.PLACEMENT.clear()
        oracle_lib.PLACEMENT.update(saved)


def _probe():
    import wholematch_probe
    return wholematch_probe


class Machine415(_probe().ProbeMachine):
    """ProbeMachine on the 4.1.5 exe. ProbeMachine hooks its SKIP list at
    4.1.0 addresses; here those hooks do nothing and the mapped ones skip."""

    def __init__(self):
        super().__init__(EXE_415)
        from unicorn import UC_HOOK_CODE
        wp = _probe()
        self.skip415 = {ADDR(a): v for a, v in wp.SKIP.items()}
        for a in self.skip415:
            self.uc.hook_add(UC_HOOK_CODE, self._skip415, begin=a, end=a)

    def _skip(self, uc, addr, size, _):
        return                                   # a 4.1.0 address: not this exe's code

    def _skip415(self, uc, addr, size, _):
        from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EAX, UC_X86_REG_EIP
        eax, pops, _why = self.skip415[addr]
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        uc.reg_write(UC_X86_REG_EAX, eax)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)
        uc.reg_write(UC_X86_REG_EIP, ret)


# Globals range of the 4.1.5 image (.rdata start to .rsrc start), the
# counterpart of oracle_lib.IMAGE_LO / IMAGE_HI (4.1.0: 0xaa5000-0xf80000).
IMAGE_LO, IMAGE_HI = 0x00ab5000, 0x00f95000


def select(exe='4.1.5'):
    """The oracle machine for an exe, for generators and groups:

        mc, A, install = machine_415.select('4.1.5')
        install(mc)                  # .mdt tables at the exe's addresses
        mc.call(A(0x008d7b40), ...)  # 4.1.0 addresses, mapped (identity on 4.1.0)

    To make it the default for gen_fixtures (a core change, not made here):
    construct the machine through select() instead of Machine(), take
    IMAGE_LO / IMAGE_HI and the exe name for write_image / write_fixture from
    the selected exe, and pass every original address a group names through
    A(). The JS side then needs the same map for the globals its ports read."""
    import wholematch_probe as wp
    import oracle_lib
    if exe == '4.1.5':
        return Machine415(), ADDR, install_tables
    if exe == '4.1.0':
        return wp.ProbeMachine(), (lambda a: a), oracle_lib.install_tables
    raise ValueError(exe)


def main():
    m, amb = address_map()
    print(f'{len(m)} addresses mapped, {len(amb)} ambiguous')
    for s in sys.argv[1:]:
        a = int(s, 16)
        try:
            print(f'{a:08x} -> {ADDR(a):08x}')
        except OracleError as e:
            print(e)


if __name__ == '__main__':
    main()
