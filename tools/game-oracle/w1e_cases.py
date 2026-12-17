"""W1-E: targeted calls of the original, for the branches the real load
does not take (version gates, the a6 flag, read failures, odd counts).

Each case starts from the state at the entry to one recorded call of a
function in a W1-E trace (w1e_trace.py), changes the input, and runs the
original from there in Unicorn:

  ver    the database version (u16 0x00d54f76, DATABASE +0xae; the read
         methods' database argument is that DATABASE) set to K-1, K, K+1
         for each version gate K of the function;
  sver   the stream's version (FILE_STREAM +0x42a, what DATA_STREAM vf4
         answers) likewise;
  a6     the sixth argument (the template's a3: 1 in the load) set to 0;
  fail   reads fail after k more bytes, for every k below what the call
         reads: the stream's buffer is cut at POS + k and its file put at
         its end, so the next refill gets nothing;
  buf    bytes of the stream's buffer at POS + offset replaced (counts,
         type bytes, values that pick a branch).

A case file (copy/game-oracle/w1e/cases/<function>.cases) is a sequence of
u32 length + CMGS blob, one per case: header meta {f, base, rec, mods, esp,
ecx, eax}; the record is the change the original made, relative to the
base state with the mods applied. The JS test (src/test/game-db.test.js)
rebuilds the base from the trace, applies the same mods, runs the port and
compares with base + change (game-trace.js diffState). Each case's run
also notes the branch directions it took (<function>.json: union over the
cases, per function).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1e_cases.py [function ...]
"""
import collections
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1e_trace as et                       # noqa: E402
import w1d_trace as wt                       # noqa: E402
import gstate                                # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX  # noqa: E402

VERSION = 0x00d54f76
DATABASE = 0x00d54ec8
BUF, POS, LEN, SVER = 0x12, 0x414, 0x418, 0x42a
OUT = os.path.join(et.OUTD, 'cases')

# function -> (trace, {kind: params}); argument 1 is the stream throughout
CASES = {
    0x0074c280: ('award', {'ver': [0x3c, 0x50, 0x5a, 0x83], 'sver': [0x2d], 'a6': 1, 'fail': 1, 'fail_ver': [0x59]}),
    0x0079cb90: ('award', {'ver': [0x5a], 'fail': 1, 'fail_ver': [0x59]}),
    0x009ad9f0: ('award', {'fail': 1}),
    0x00775b20: ('continent', {'ver': [0x4e, 0x5c], 'a6': 1, 'fail': 1, 'buf5c': 1}),
    0x00772b50: ('injury', {'ver': [0x2f], 'a6': 1}),
    0x00793890: ('media_source', {'ver': [0x56], 'a6': 1, 'fail': 1, 'sweep': (0x30, (0, 0x80))}),
    0x00721a20: ('language', {'ver': [0x3c], 'a6': 1}),
    0x0078bfa0: ('region', {'a6': 1}),
    0x0079d5b0: ('sponsor', {'ver': [0x4e], 'a6': 1, 'fail': 1}),
    0x007a1ad0: ('stadium_change', {'a6': 1}),
    0x007762a0: ('stage_name', {'a6': 1}),
    0x0079c1e0: ('weather', {'a6': 1, 'fail': 1, 'weather': 1}),
    0x00772dd0: ('player_type', {'a6': 1, 'fail': 1}),
    0x00798c20: ('person_data', {'sver': [0x3c], 'a6': 1}),
    0x0071ec90: ('playing_data', {'ver': [0x3c, 0x66, 0x7e], 'a6': 1, 'fail': 1}),
    0x00788a70: ('non_playing_data', {'ver': [0x3c], 'a6': 1}),
    0x0079d040: ('comp_history', {'a6': 1}),
    0x007a16a0: ('starting_injury', {'a6': 1, 'fail': 1}),
    0x0079d6e0: ('starting_confidence', {'a6': 1, 'fail': 1}),
    0x009741b0: ('award', {'order': 1}),
    0x009741e0: ('award', {'order': 1}),
    0x009742a0: ('continent', {'order': 1}),
}


def in_records(name):
    """[(record index, meta)] of the 'in' records of a trace."""
    out = []
    with open(os.path.join(et.OUTD, f'{name}.trace'), 'rb') as f:
        k = 0
        while True:
            hd = f.read(4)
            if not hd:
                break
            blob = f.read(struct.unpack('<I', hd)[0])
            h, _ = gstate.decode(blob)
            if h['meta'].get('ev') == 'in':
                out.append((k, h['meta']))
            k += 1
    return out


def u32(mc, a):
    return struct.unpack('<I', mc.read(a, 4))[0]


THISCALL_STREAM = {0x009741b0, 0x009741e0, 0x009742a0}   # the stream in ecx


def stream_of(f, meta):
    return meta['ecx'] if f in THISCALL_STREAM else meta['w'][1]


def file_of(mc, stream):
    return u32(mc, stream + 0xc)


# W1-E2: the C runtime functions run as msvcr71's own code (outside the
# exe, so the Sampler does not see them): their branch directions are
# noted over the DLL code the ports follow (the SEH filter and the throw
# paths left out), under the import thunk's address.
CRT_RANGES = {
    0x00a400a6: [(0x7c36679d, 0x7c366829)],                          # bsearch
    0x00a40114: [(0x7c35a28f, 0x7c35a33c), (0x7c359f7b, 0x7c35a005),   # __RTDynamicCast, complete object, SI, PMD
                 (0x7c35a061, 0x7c35a28f)],                          # MI, VI
}


def dll_jumps(mc, thunk):
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    jcc = {}
    for lo, hi in CRT_RANGES[thunk]:
        for i in cs.disasm(bytes(mc.read(lo, hi - lo)), lo):
            if i.mnemonic.startswith('j') and i.mnemonic != 'jmp':
                jcc[i.address + i.size] = (i.address, int(i.op_str, 16))
    return jcc


class DllCover:
    def __init__(self, mc, thunk):
        from unicorn import UC_HOOK_BLOCK
        self.jcc, self.cover, self.prev = dll_jumps(mc, thunk), {}, None

        def block(uc_, addr, size, _):
            pe, self.prev = self.prev, addr + size
            j = self.jcc.get(pe)
            if j is None:
                return
            key = (j[0], 1) if addr == j[1] else (j[0], 0) if addr == pe else None
            if key:
                self.cover.setdefault(key, (thunk, 0))
        for lo, hi in CRT_RANGES[thunk]:
            mc.uc.hook_add(UC_HOOK_BLOCK, block, begin=lo, end=hi - 1)
        mc.uc.ctl_flush_tb()


class Case:
    def __init__(self, base_name, rec, meta, target=None):
        self.base, self.rec = base_name, rec
        # target: run another function from this entry state (W1-E2: the
        # state at a recorded call of a function with the same shape)
        self.meta = dict(meta, f=f'{target:08x}') if target else meta
        self.st = wt.trace_state(base_name, rec)

    def vm(self):
        return wt.to_vm(self.st)

    def run(self, mods, out, cover):
        """Apply mods, run the call, write the case record to `out`; the
        result (eax, changed?)."""
        mc = self.vm()
        e = self.meta
        stream = stream_of(int(e['f'], 16), e)
        for kind, *a in mods:
            if kind == 'mem':
                mc.uc.mem_write(a[0], bytes.fromhex(a[1]))
            elif kind == 'eof':          # the stream's file at its end
                fo = mc.files[file_of(mc, stream)]
                fo.pos = len(fo.data)
            elif kind == 'fcut':         # W1-E2: the stream's file ends a[0] bytes after its position
                fo = mc.files[file_of(mc, stream)]
                fo.data = fo.data[:fo.pos + a[0]]
        tr = wt.Tracer(mc, os.devnull, e['esp'])
        tr.f.close()
        tr.f = out
        tr.prev = tr.snap()
        tr.prev_sizes = dict(mc.sizes)
        tr.prev_ov = dict(mc.vfs.overlay)
        tr.files_prev = {fa: (o, (id(o.data), len(o.data))) for fa, o in mc.files.items()}
        sel = et.Sampler(mc, set(et.e_functions()), select=True)
        dll = DllCover(mc, int(e['f'], 16)) if int(e['f'], 16) in CRT_RANGES else None
        eax = wt.invoke(mc, int(e['f'], 16), e['ecx'], e['esp'], e.get('edx', 0))
        for key, v in sel.cover.items():
            cover.setdefault(key, v)
        if dll:
            for key, v in dll.cover.items():
                cover.setdefault(key, v)
        tr.record({'ev': 'case', 'f': e['f'], 'base': self.base, 'rec': self.rec, 'mods': mods, 'esp': e['esp'],
                   'ecx': e['ecx'], 'w': e['w'], 'eax': uc_eax(mc)})
        return eax, mc


def uc_eax(mc):
    return mc.uc.reg_read(UC_X86_REG_EAX)


def order_swapped(case):
    """The stream's +4 is its byte order (1: as stored, else swapped)."""
    st = stream_of(int(case.meta['f'], 16), case.meta)
    return u32(case.vm(), st + 4) != 1


def stream_room(st, stream):
    """Bytes left in the stream's buffer, and its POS (the stream is a
    local of the DATABASE load, on the stack)."""
    mc = wt.to_vm(st)
    pos, ln = struct.unpack('<ii', mc.read(stream + POS, 8))
    return ln - pos, pos


def build(f, out_path, spec=None):
    name, kinds = spec or CASES[f]
    base_fn = kinds.get('base_fn', f)
    target = f if base_fn != f else None
    ins = [(k, m) for k, m in in_records(name) if int(m['f'], 16) == base_fn]
    if not ins:
        raise SystemExit(f'{base_fn:08x}: no recorded call in {name}')
    if kinds.get('pick'):
        ins = kinds['pick'](ins)
    cover = {}
    n = 0
    log = []
    # W1-E3: written under a temporary name and renamed at the end, so a
    # set that fails to build leaves the old file as it was
    with open(out_path + '.tmp', 'wb') as out:
        base = Case(name, *ins[0], target=target)
        stream = stream_of(f, base.meta) if kinds.get('stream', True) else None

        def go(mods, why, case=None):
            nonlocal n
            eax, mc = (case or base).run(mods, out, cover)
            n += 1
            log.append([why, eax & 0xff])
            return mc
        if not kinds.get('no_plain'):
            # W1-E3: not for a set that runs another function on the base
            # call's arguments (__RTDynamicCast on the pool take's stack
            # reads through its garbage pointers); its cases set them all
            go([], 'as recorded')
        for K in kinds.get('ver', []):
            for v in (K - 1, K, K + 1):
                go([['mem', VERSION, struct.pack('<H', v).hex()]], f'version {v:#x}')
        for K in kinds.get('sver', []):
            for v in (K - 1, K, K + 1):
                go([['mem', stream + SVER, struct.pack('<H', v).hex()]], f'stream version {v:#x}')
        if kinds.get('a6'):
            go([['mem', base.meta['esp'] + 0x18, '00000000']], 'a6 = 0')
        if kinds.get('order'):
            cur = u32(base.vm(), stream + 4)
            go([['mem', stream + 4, struct.pack('<I', 0 if cur == 1 else 1).hex()]], 'byte order the other way')
        def fail_cases(extra, tag):
            # the recorded call with the most bytes left in its stream's
            # buffer; the bytes it reads there (POS before and after, no
            # refill); then each cut-off point below that
            best = None
            for k, m in ins:
                c = Case(name, k, m, target=target)
                room, pos = stream_room(c.st, stream_of(f, m))
                if best is None or room > best[0]:
                    best = (room, pos, c)
            room, pos, pick = best
            s2 = stream_of(f, pick.meta)
            _, mc1 = pick.run(extra, open(os.devnull, 'wb'), {})
            used = u32(mc1, s2 + POS) - pos
            if not 0 < used <= room:
                log.append([f'fail{tag}: no call reads inside its buffer', used, room])
                return
            for k in range(used):
                go(extra + [['mem', s2 + LEN, struct.pack('<i', pos + k).hex()], ['eof']], f'fail after {k} bytes{tag}', pick)
        if kinds.get('fail'):
            fail_cases([], '')
        for v in kinds.get('fail_ver', []):
            fail_cases([['mem', VERSION, struct.pack('<H', v).hex()]], f', version {v:#x}')
        if kinds.get('sweep'):
            # each of the record's first n bytes set to each value
            n, values = kinds['sweep']
            room, pos = stream_room(base.st, stream)
            for off in range(min(n, room)):
                for v in values:
                    go([['mem', stream + BUF + pos + off, f'{v:02x}']], f'buffer +{off} = {v:#x}')
        if kinds.get('weather2'):
            # W1-E2: the fix-up's other side, aimed: the record is name, 3
            # bytes, four blocks of a u16 and 17 bytes (19 bytes), then the
            # two u32 ids, so block k's word is at used - 84 + 19 k (used:
            # the bytes the recorded call reads). Words (w1, w2, w3, w4) set
            # so that ((w1 == w2) - w3 == 0) == w4 and around it.
            # W1-E3: from a recorded call whose record lies whole in the
            # stream's buffer (the first call refills, so POS after it is
            # below POS before it and the offsets came out negative)
            wb = None
            for k, m in ins:
                cw = Case(name, k, m, target=target)
                sw = stream_of(f, m)
                room, pos = stream_room(cw.st, sw)
                _, mc1 = cw.run([], open(os.devnull, 'wb'), {})
                used = u32(mc1, sw + POS) - pos
                if 84 <= used <= room:
                    wb = (cw, sw, pos, used)
                    break
            if wb is None:
                raise SystemExit('weather2: no recorded call reads its record inside the buffer')
            cw, sw, pos, used = wb
            at = [pos + used - 84 + 19 * k for k in range(4)]
            for w1, w2, w3, w4 in ((1, 2, 0, 1), (1, 1, 1, 1), (1, 1, 0, 0), (1, 2, 1, 0), (1, 2, 0, 0), (1, 1, 1, 0),
                                   (1, 2, 0, 0x100), (5, 5, 1, 1), (1, 2, 0xffff, 0)):
                mods = [['mem', sw + BUF + a, struct.pack('>H' if order_swapped(cw) else '<H', v).hex()]
                        for a, v in zip(at, (w1, w2, w3, w4))]
                go(mods, f'block words {w1}, {w2}, {w3}, {w4}', cw)
        if kinds.get('buf5c'):
            # the byte read into +0x5c is the fourth u8 after... found by
            # trying values at each of the first offsets of the record
            room, pos = stream_room(base.st, stream)
            for off in range(0, 8):
                for v in (0, 1, 2):
                    for ver in (0x5b, 0x5c):
                        go([['mem', stream + BUF + pos + off, f'{v:02x}'], ['mem', VERSION, struct.pack('<H', ver).hex()]],
                           f'buffer +{off} = {v}, version {ver:#x}')
        if kinds.get('fcut'):
            # the stream's buffer empty and its file cut k bytes on: reads
            # fail after the k-th byte (the call refills from the file)
            for k in range(kinds['fcut']):
                go([['mem', stream + LEN, struct.pack('<i', stream_room(base.st, stream)[1]).hex()], ['fcut', k]], f'buffer empty, file cut after {k} bytes')
        for idx, val in kinds.get('stack', []):
            go([['mem', base.meta['esp'] + 4 * idx, struct.pack('<I', val).hex()]], f'argument {idx} = {val:#x}')
        if kinds.get('gen'):
            # W1-E2: changes computed from the base state (gen(case, vm))
            for mods, why in kinds['gen'](base, base.vm()):
                go(mods, why)
        if kinds.get('weather'):
            # the fix-up of the four first words: try equal / different values
            room, pos = stream_room(base.st, stream)
            for off in range(0, 0x60, 2):
                go([['mem', stream + BUF + pos + off, '0000']], f'buffer +{off} = 0000')
    res = {'function': f'{f:08x}', 'trace': name, 'cases': n, 'log': log,
           'directions_taken': {f'{j:08x}:{d}': [f'{g:08x}', k] for (j, d), (g, k) in cover.items()}}
    if f in CRT_RANGES:
        res['directions_all'] = {f'{f:08x}': [[f'{j:08x}', d] for j, _ in sorted(dll_jumps(base.vm(), f).values()) for d in (0, 1)]}
    os.replace(out_path + '.tmp', out_path)
    json.dump(res, open(out_path.replace('.cases', '.json'), 'w'), indent=1)
    return res


# W1-E2: case sets for the directions the load does not take, each in its
# own file (copy/game-oracle/w1e/cases/<key>.cases) so the older files and
# the mutant kills made with them stay as they were. A key is
# <function>-<tag>; 'base_fn' runs the function from the entry state of a
# recorded call of another function (same calling shape); 'gen' computes
# the changes from the base state.
def m32(a, v):
    return ['mem', a, struct.pack('<I', v & 0xffffffff).hex()]


def m8(a, v):
    return ['mem', a, f'{v & 0xff:02x}']


POOLS, POOL_COUNT = 0x00d54da4, 0x00d54da8


def live_blocks(mc, n=2, least=0x40):
    """n live heap blocks of at least `least` bytes, from the top of the
    heap (a case frees them or links them; the base state is not used
    after the call)."""
    return [a for a, sz in sorted(mc.sizes.items(), reverse=True) if sz >= least][:n]


def ff(a, n):
    return ['mem', a, 'ff' * n]


def gen_page_init(c, mc):
    pool, page = c.meta['ecx'], c.meta['w'][1]
    size = u32(mc, pool + 0x14)
    return [([ff(page - 4, 4 + 4 * size)], 'page and the 4 bytes before it 0xff (4 slots)'),([m32(pool + 0x18, 0x00123456)], 'free list not empty (head 0x123456)'),
            ([m32(pool + 0x10, 0)], 'no slots per page'),
            ([m32(pool + 0x10, 1)], 'one slot per page'),
            ([m32(pool + 0x18, 0x00654321), m32(pool + 0x1c, 7)], 'free list not empty, 7 free')]


def gen_take(c, mc):
    esp, size = c.meta['esp'], c.meta['w'][1]
    n = u32(mc, POOL_COUNT)
    pool = u32(mc, u32(mc, POOLS) + 4 * size)
    out = [([m32(esp + 4, 0x4001)], 'size 0x4001: no slot fits a page'),
           ([m32(POOL_COUNT, size)], f'pool count {size} (= size): the table grows by one'),
           ([m32(esp + 4, n + 3)], f'size {n + 3}: count + 3')]
    if pool:
        # where the new pool object and its page will go (the scratch VM's
        # allocator, as the run's will): their neighbours 0xff, so stores
        # outside them show
        p = mc.alloc(0x28)
        pg = mc.alloc(size * (0x4000 // size))
        out += [([m32(u32(mc, POOLS) + 4 * size, 0), ff(p - 0x24, 0x24), ff(p + 0x28, 4), ff(pg - 4, 4)],
                 f'no pool for the size; 0xff around the new pool {p:#x} and page {pg:#x}'),
                ([m32(POOL_COUNT, size + 1)], f'pool count {size + 1}: no growth'),
                ([m32(pool + 0x18, 0)], 'pool free list empty: a new page')]
    if size > 2:
        out.append(([m32(POOL_COUNT, 2)], 'pool count 2 below the size: in-place realloc, entries 2..size cleared'))
    return out


def gen_list_add(c, mc):
    # W1-E3: the recorded list is empty (block 0), so a count below the
    # capacity needs a real block: a live heap block of 0x80 bytes or more
    # stands in for the list's block (its owner is not used after the call)
    lst = c.meta['ecx']
    b, = live_blocks(mc, 1, 0x80)
    return [([m32(lst + 8, 0x20), m32(lst + 0xc, 0x20)], 'count = capacity = 0x20, no block: grow by 0x20'),
            ([m32(lst + 4, b), m32(lst + 8, 0x20), m32(lst + 0xc, 0x20)], f'block {b:#x}, count = capacity = 0x20: grow by 0x20'),
            ([m32(lst + 4, b), m32(lst + 8, 5), m32(lst + 0xc, 0x20)], f'block {b:#x}, count 5, capacity 0x20'),
            ([m32(lst + 4, b), m32(lst + 8, 0x1f), m32(lst + 0xc, 0x20)], f'block {b:#x}, count 0x1f, capacity 0x20')]


def gen_put(c, mc):
    arr, i = c.meta['ecx'], c.meta['w'][2]
    out = [([m32(arr + 8, i)], f'count {i} (= i): set inside the capacity'),
           ([m32(arr + 8, i), m32(arr + 0xc, i)], f'count = capacity = {i}: grow once'),
           ([m32(arr + 8, i), m32(arr + 0xc, i + 1)], f'count {i}, capacity {i + 1}'),
           ([m32(arr + 8, 0), m32(arr + 0xc, 0)], 'count 0, capacity 0: grow in steps of 0x32')]
    if i >= 2:
        out.append(([m32(arr + 8, i - 2), m32(arr + 0xc, i - 2)], f'count = capacity = {i - 2}: grow, clear from count'))
    return out


def gen_set(c, mc):
    arr, esp, i = c.meta['ecx'], c.meta['esp'], c.meta['w'][2]
    out = [([m32(arr + 8, i)], f'count {i} (= i): grow by one'),
           ([m32(esp + 0xc, 0)], 'drop 0'),
           ([m32(esp + 0xc, 0x100)], 'drop 0x100 (low byte 0)'),
           ([m32(esp + 0xc, 0x101)], 'drop 0x101')]
    if i >= 3:
        out.append(([m32(arr + 8, i - 3)], f'count {i - 3}: grow by four, three cleared'))
    return out


def gen_holder_base(c, mc):
    """00791550 with its argument 0 (built as the base part of a derived
    object): the derived constructor has set the virtual base pointers
    (+4, +0x54) first, as the argument-1 path does itself."""
    o, esp = c.meta['ecx'], c.meta['esp']
    return [([m32(esp + 4, 0), m32(o + 4, 0x00c1bb94), m32(o + 0x54, 0x00c1bb8c)], 'argument 0, virtual base pointers set')]


def gen_holder_put(c, mc):
    esp = c.meta['esp']
    return [([m32(esp + 4, 0)], 'object 0')]


def gen_small_resize(c, mc):
    lst, esp, n = c.meta['ecx'], c.meta['esp'], c.meta['w'][1] & 0xff
    old = mc.read(lst + 8, 1)[0]
    return [([m32(esp + 8, 1)], 'clear 1'),
            ([m32(esp + 8, 0x100)], 'clear 0x100 (low byte 0)'),
            ([m32(esp + 8, 1), m32(esp + 4, old)], f'clear 1, size {old} (= count)'),
            ([m32(esp + 8, 1), m32(esp + 4, old + 3)], f'clear 1, size {old + 3}'),
            ([m32(esp + 4, 0)], 'size 0: realloc to 0 frees the block and gives 0 (00401050 does not retry for size 0)')] + [
        # W1-E3: the recorded list has no block, so realloc(0, 0) was a
        # malloc; with a live block, realloc(p, 0) frees it and gives 0
        # (00401069:0, then 00401072:1: no retry for size 0)
        ([m32(lst + 4, b), m32(lst + 8, 2), m32(esp + 4, 0), m32(esp + 8, 0)], f'block {b:#x}, count 2, size 0, no clear')
        for b in live_blocks(mc, 1, 8)]


def gen_array_clear(flags, counts=(2, 0)):
    """An array given a live block B (count words zeroed: empty slots) and
    a count; each (drop, release) in flags."""
    def gen(c, mc):
        arr, esp = c.meta['ecx'], c.meta['esp']
        b, = live_blocks(mc, 1)
        vt = u32(mc, arr)
        out = []
        for cnt in counts:
            for d, r in flags:
                mods = [m32(arr + 4, b), m32(arr + 8, cnt), m32(esp + 4, d), m32(esp + 8, r)]
                mods += [m32(b + 4 * k, 0) for k in range(cnt)]
                out.append((mods, f'block {b:#x} count {cnt} drop {d:#x} release {r:#x} (vf10 {u32(mc, vt + 0x28):08x})'))
        return out
    return gen


def gen_links_dtor(c, mc):
    arr = c.meta['ecx']
    b, obj = live_blocks(mc, 2)
    z = [m32(b + 4 * k, 0) for k in range(3)]
    return [([m32(arr + 4, b), m32(arr + 8, 3)] + z, f'block {b:#x}, 3 empty slots'),
            ([m32(arr + 4, b), m32(arr + 8, 2), m32(b, obj), m32(b + 4, 0)], f'block {b:#x}, slot 0 holds block {obj:#x}'),
            ([m32(arr + 4, b), m32(arr + 8, 0)], f'block {b:#x}, count 0')]


DATABASE = 0x00d54ec8


def gen_bsearch(c, mc):
    """bsearch (the import thunk 00a400a6, msvcr71's code) over the AWARD
    table's record array with the id comparator 0071d170: the key is a
    pointer (at esp + 0x40) to a fake record (esp + 0x60, id at +4)."""
    esp = c.meta['esp']
    arr = u32(mc, u32(mc, DATABASE + 0xc))
    blk, cnt = u32(mc, arr + 4), u32(mc, arr + 8)
    ids = [u32(mc, u32(mc, blk + 4 * k) + 4) for k in range(cnt)]
    key, rec = esp + 0x40, esp + 0x60
    out = []
    for num in sorted({0, 1, 2, 3, 4, 5, 8, 9, min(cnt, 16), cnt}):
        if num > cnt:
            continue
        sel = sorted(set(ids[:num]))
        keys = sel[::max(1, len(sel) // 12)] + [min(ids) - 1, max(ids) + 1] + [x + 1 for x in sel[:4]]
        for want in keys:
            out.append(([m32(esp + 4, key), m32(esp + 8, blk), m32(esp + 0xc, num), m32(esp + 0x10, 4),
                         m32(esp + 0x14, 0x0071d170), m32(key, rec), m32(rec + 4, want)], f'{num} elements, id {want}'))
    return out


def rtti(mc, p):
    """(complete type descriptor, [base class descriptors]) of the object at p."""
    col = u32(mc, u32(mc, p) - 4)
    chd = u32(mc, col + 0x10)
    arr = u32(mc, chd + 0xc)
    return u32(mc, col + 0xc), [u32(mc, arr + 4 * k) for k in range(u32(mc, chd + 8))]


def gen_cast(c, mc):
    """__RTDynamicCast (import thunk 00a40114, msvcr71's code) on objects of
    the loaded database: an AWARD record (single inheritance), the person
    holder at DATABASE +0xcc and its virtual base (virtual inheritance), the
    pool object and the link array; from the complete type and from each
    base, to each base, to the types the comp look-up 00404230 uses
    (00d0b604 / 00d0b6d4 / 00d0b73c) and to an unrelated type."""
    esp = c.meta['esp']
    award_arr = u32(mc, u32(mc, DATABASE + 0xc))
    holder = u32(mc, DATABASE + 0xcc)
    objs = [u32(mc, u32(mc, award_arr + 4)), holder, u32(mc, holder + 4 + 0) and (u32(mc, u32(mc, holder + 4) + 4) + holder + 4) & 0xffffffff,
            u32(mc, u32(mc, POOLS) + 4 * 0x60), u32(mc, DATABASE + 0xec)]
    award_td = rtti(mc, objs[0])[0]
    out = [([m32(esp + 4, 0), m32(esp + 8, 0), m32(esp + 0xc, award_td), m32(esp + 0x10, award_td), m32(esp + 0x14, 0)], 'null pointer')]
    for p in objs:
        if not p:
            continue
        try:
            td, bcds = rtti(mc, p)
            [mc.read(b, 0x18) for b in bcds]
        except Exception:                     # noqa: BLE001 - no RTTI behind this vftable: not a case
            continue
        types = [u32(mc, b) for b in bcds]
        others = [0x00d0b604, 0x00d0b6d4, 0x00d0b73c, award_td if td != award_td else rtti(mc, holder)[0]]
        for src in [td] + types[1:3]:
            for tgt in list(dict.fromkeys(types + others)):
                out.append(([m32(esp + 4, p), m32(esp + 8, 0), m32(esp + 0xc, src), m32(esp + 0x10, tgt), m32(esp + 0x14, 0)],
                            f'object {p:#x} ({td:#x}) from {src:#x} to {tgt:#x}'))
        out.append(([m32(esp + 4, p), m32(esp + 8, 4), m32(esp + 0xc, td), m32(esp + 0x10, types[-1]), m32(esp + 0x14, 0)],
                    f'object {p:#x} vfDelta 4'))
    return out


def gen_drop_slot(c, mc):
    """W1-E3: 0073d8b0 with a non-empty slot (the load only drops empty
    ones): the slot holds an object A whose vftable's first entry is a
    ported thiscall of one argument, 0071d320 (pointer-list append), so the
    original's `call [vftable]` with argument 1 appends 1 to the list at A
    (+4 block B, +8 count 0, +0xc capacity 0x20); the vftable is a word in
    A's block (A + 0x10). Then the slot is zeroed."""
    slot = u32(mc, c.meta['esp'] + 4)
    a, b = live_blocks(mc, 2, 0x80)
    return [([m32(slot, a), m32(a, a + 0x10), m32(a + 4, b), m32(a + 8, 0), m32(a + 0xc, 0x20), m32(a + 0x10, 0x0071d320)],
             f'slot holds {a:#x}: its vf0 (0071d320) appends 1 to its list')]


def gen_occupied(off):
    """W1-E3: a small-table read with its index i (argument 5) set to 0, a
    slot the table's array already holds: the put (array vf3 0073a6d0 ->
    0079e770) then drops the old object first (array vf10 on the slot,
    since the drop flag is 1). The old object is replaced by A, whose vf0
    is 0071d320 (as in gen_drop_slot), so the drop shows as a 1 appended to
    A's list. off: the DATABASE offset of the table's holder."""
    def gen(c, mc):
        db, esp = c.meta['w'][3], c.meta['esp']
        arr = u32(mc, u32(mc, db + off))
        blk, cnt = u32(mc, arr + 4), u32(mc, arr + 8)
        if not cnt:
            return []
        # two blocks that are none of the objects the call touches
        busy = {blk, arr, c.meta['ecx'], u32(mc, db + off), u32(mc, blk)}
        a, b = [x for x in live_blocks(mc, 8, 0x80) if not any(x <= y < x + mc.sizes[x] for y in busy)][:2]
        return [([m32(esp + 0x14, 0), m32(blk, a), m32(a, a + 0x10), m32(a + 4, b), m32(a + 8, 0), m32(a + 0xc, 0x20),
                  m32(a + 0x10, 0x0071d320)], f'i = 0 (count {cnt}); slot 0 holds {a:#x} (vf0 0071d320)')]
    return gen


def gen_person_dirty(c, mc):
    """W1-E3: 00726270 on a part that holds old bytes (0xff over its 0xc8
    bytes): with the flag (all of it dirty) and without (its virtual-base
    table pointer +4 kept, which the flag-0 path reads)."""
    o, esp = c.meta['ecx'], c.meta['esp']
    return [([ff(o, 0xc8), m32(esp + 4, 1)], 'flag 1, 0xc8 bytes 0xff'),
            ([ff(o, 4), ff(o + 8, 0xc0), m32(esp + 4, 0)], 'flag 0, 0xc8 bytes 0xff but +4')]


def gen_cast_fake(c, mc):
    """W1-E3: __RTDynamicCast on made-up RTTI, for the DLL paths the
    database's own classes do not take: no bases; a type equal by name but
    not by descriptor (the strcmp path); a matching base that is not
    public (attributes 1 or 3); a constructor-displacement object; multiple
    inheritance with the source found inside a target base; virtual
    inheritance with two target bases at different offsets (ambiguous: 0).
    All of it is written into one live block X (only read by the call):
    type descriptors (+8 name), base class descriptors (td, contained,
    mdisp, pdisp -1, vdisp, attributes), the hierarchy (attributes, count,
    array), the locator (offset, cd offset, td, hierarchy), the vftable
    word before the vftable, and the object."""
    esp = c.meta['esp']
    x = [b for b in live_blocks(mc, 8, 0x800)][-1]
    out = []

    def case(why, attr, bcds, src, tgt, cd=None, isref=0):
        mods, at = [], [x]

        def put(words=(), raw=b''):
            a = at[0]
            data = b''.join(struct.pack('<I', w & 0xffffffff) for w in words) + raw
            mods.append(['mem', a, data.hex()])
            at[0] += (len(data) + 3) & ~3
            return a
        tds = {n: put((0x00ab53ac, 0), f'.?AVw1e3{n}@@'.encode() + b'\0') for n in ('A', 'A2', 'B', 'B2', 'C')}
        tds['A2'], tds['B2'] = tds['A2'], tds['B2']
        names = {'A2': 'A', 'B2': 'B'}
        # A2 / B2: other descriptors with the names of A / B
        for k, n in names.items():
            mods[[m[1] for m in mods].index(tds[k])][2] = (struct.pack('<II', 0x00ab53ac, 0) + f'.?AVw1e3{n}@@'.encode() + b'\0').hex()
        bs = [put((tds[t], nc, md, 0xffffffff, 0, ba)) for t, nc, md, ba in bcds]
        arr = put(bs) if bs else at[0]
        chd = put((0, attr, len(bs), arr))
        col = put((0, 0, 0 if cd is None else 4, tds['C'], chd))
        vft = put((col, 0x0071d170)) + 4
        if cd is not None:
            put((0x10,))                                   # read at p - 4: the complete object is p + 0x10
        p = put((vft, 0, 0, 0, 0, 0, 0, 0))
        mods += [m32(esp + 4, p), m32(esp + 8, 0), m32(esp + 0xc, tds[src]), m32(esp + 0x10, tds[tgt]), m32(esp + 0x14, isref)]
        out.append((mods, why))
    case('SI, no bases', 0, [], 'A', 'B')
    case('SI, target equal by name only', 0, [('C', 1, 0, 0), ('B2', 0, 8, 0)], 'C', 'B')
    case('SI, the matching base not public', 0, [('C', 1, 0, 0), ('B', 0, 8, 1)], 'C', 'B')
    case('SI, cd offset 4', 0, [('C', 1, 0, 0), ('B', 0, 8, 0)], 'C', 'B', cd=1)
    case('MI, no bases', 1, [], 'A', 'B')
    case('MI, source inside a target base, both equal by name only', 1, [('C', 3, 0, 0), ('B2', 1, 0x10, 0), ('A2', 0, 0x10, 0), ('A', 0, 0, 0)], 'A', 'B')
    case('MI, source inside the target at another offset; then a public target', 1, [('C', 2, 0, 0), ('B2', 1, 0x10, 0), ('A', 0, 0x14, 0)], 'A', 'B')
    case('MI, target by name only and not public', 1, [('C', 1, 0, 0), ('B2', 0, 0x10, 2)], 'A', 'B')
    case('VI, no bases', 3, [], 'A', 'B')
    case('VI, source inside a target base, equal by name only', 3, [('C', 2, 0, 0), ('B2', 1, 0x10, 0), ('A2', 0, 0, 0)], 'A', 'B')
    case('VI, two target bases holding the source at different offsets', 3,
         [('C', 4, 0, 0), ('B', 1, 0x10, 0), ('A', 0, 0, 0), ('B', 1, 0x20, 0), ('A', 0, 0, 0)], 'A', 'B')
    case('VI, two target bases holding the source at the same offset', 3,
         [('C', 4, 0, 0), ('B', 1, 0x10, 0), ('A', 0, 0, 0), ('B2', 1, 0x10, 0), ('A2', 0, 0, 0)], 'A', 'B')
    case('VI, target by name only and not public', 3, [('C', 1, 0, 0), ('B2', 0, 0x10, 3)], 'A', 'B')
    case('VI, source not inside; a public target', 3, [('C', 1, 0, 0), ('B', 0, 0x18, 0)], 'A', 'B')
    return out


def gen_continent_dirty(c, mc):
    """W1-E3: 00775b20 with +0x70 (cleared only when a6's low byte is set)
    and the bytes around +0x5c (zeroed below version 0x4e, kept 0/1 from
    0x4e to 0x5b) holding other values."""
    o, esp = c.meta['ecx'], c.meta['esp']
    dirt = [m32(o + 0x70, 0x12345678)]
    out = [(dirt + [m32(esp + 0x18, a6)], f'+0x70 dirty, a6 {a6:#x}') for a6 in (1, 0, 0x100, 2)]
    for ver in (0x4d, 0x4e, 0x5b):
        out.append(([ff(o + 0x5d, 1), ff(o - 0x5c, 1), ['mem', VERSION, struct.pack('<H', ver).hex()]],
                    f'version {ver:#x}, +0x5d and -0x5c 0xff'))
    return out


def gen_resize_copy(c, mc):
    """W1-E3: 007e5dc0 with clear on a list whose block holds old values
    past its count: realloc copies them into the new block (the stand-in
    allocator's fresh memory is zero, so only copied bytes can show the
    clearing). Block b (live, 0x40 bytes or more), count 2, entries 2..5
    0xff; sizes 4 and 6."""
    lst, esp = c.meta['ecx'], c.meta['esp']
    b, = live_blocks(mc, 1, 0x40)
    out = []
    for n in (4, 6, 3):
        for cnt in (2, 1):
            out.append(([m32(lst + 4, b), m8(lst + 8, cnt), ff(lst + 9, 1), ff(b + 4 * cnt, 0x10), m32(esp + 4, n), m32(esp + 8, 1)],
                        f'block {b:#x}, count {cnt}, entries past it 0xff, size {n}, clear'))
    # a block that keeps its place (same capacity class as 12 bytes), and
    # the bytes after its capacity (the next block) 0xff: the clearing
    # must stop at entry n - 1
    cap = mc.capacity(12)
    for x in sorted(mc.sizes):
        if mc.capacity(mc.sizes[x]) == cap and x + cap + 0x20 <= mc.brk:
            out.append(([m32(lst + 4, x), m8(lst + 8, 2), ff(lst + 9, 1), ff(x + 8, cap - 8 + 0x20), m32(esp + 4, 3), m32(esp + 8, 1)],
                        f'block {x:#x} (capacity {cap:#x}, kept), count 2, size 3, clear; 0x20 bytes after it 0xff'))
            break
    return out


def gen_playing_dirty(c, mc):
    """W1-E3: 0071ec90 on a record whose fields (+0xc..+0x4f) and the 0x50
    bytes before it hold 0xff, at each side of its version gates: the
    fields it zeroes instead of reading show."""
    o = c.meta['ecx']
    return [([ff(o - 0x50, 0x50), ff(o + 0xc, 0x44), ['mem', VERSION, struct.pack('<H', v).hex()]], f'version {v:#x}, fields and the slot before 0xff')
            for v in (0x3b, 0x3c, 0x65, 0x66, 0x7d, 0x7e)]


def gen_nonplaying_dirty(c, mc):
    o = c.meta['ecx']
    return [([ff(o - 0x28, 0x28), ff(o + 0xc, 0x1c), ['mem', VERSION, struct.pack('<H', v).hex()]], f'version {v:#x}, fields and the slot before 0xff')
            for v in (0x3b, 0x3c)]


def gen_holder_dirty2(c, mc):
    """W1-E3: 00791550 with the 0x40 bytes before the object 0xff too, with
    its argument 1 and 0 (argument 0: the virtual base pointers set first,
    as gen_holder_base)."""
    o, esp = c.meta['ecx'], c.meta['esp']
    return [([ff(o - 0x40, 0x140)], 'argument 1, the object and the 0x40 bytes before it 0xff'),
            ([ff(o - 0x40, 0x140), m32(esp + 4, 0), m32(o + 4, 0x00c1bb94), m32(o + 0x54, 0x00c1bb8c)],
             'argument 0 (virtual base pointers set), the rest 0xff')]


def rtti_case(esp, x, why, attr, bcds, src, tgt, vfdelta=0):
    """W1-E3: one __RTDynamicCast case on made-up RTTI in block x (as
    gen_cast_fake): bcds are (type, contained, mdisp, attributes[, pdisp,
    vdisp]); types A, B, C, D and A2 / B2 (other descriptors, same names
    as A / B); the object's complete type is C; the vftable's first entry
    is 0071d170 (read through pdisp 0 / vdisp 0)."""
    mods, at = [], [x]

    def put(words=(), raw=b''):
        a = at[0]
        data = b''.join(struct.pack('<I', w & 0xffffffff) for w in words) + raw
        mods.append(['mem', a, data.hex()])
        at[0] += (len(data) + 3) & ~3
        return a
    tds = {k: put((0x00ab53ac, 0), f'.?AVw1e3{k[0]}@@'.encode() + b'\0') for k in ('A', 'A2', 'B', 'B2', 'C', 'D')}
    bs = [put((tds[b[0]], b[1], b[2], b[4] if len(b) > 4 else 0xffffffff, b[5] if len(b) > 5 else 0, b[3])) for b in bcds]
    arr = put(bs)
    chd = put((0, attr, len(bs), arr))
    col = put((0, 0, 0, tds['C'], chd))
    vft = put((col, 0x0071d170)) + 4
    p = put((vft, 0, 0, 0, 0, 0, 0, 0))
    mods += [m32(esp + 4, p), m32(esp + 8, vfdelta), m32(esp + 0xc, tds[src]), m32(esp + 0x10, tds[tgt]), m32(esp + 0x14, 0)]
    return mods, why


def gen_cast_fake2(c, mc):
    """W1-E3: more made-up RTTI (the mutants of game-db-crt.js the first
    set left alive): bases whose attributes are only 2 or only 1, the
    source found inside a non-public target base (so only the first loop
    can find it), at the second contained place, two target bases holding
    the source at different offsets under multiple inheritance (the first
    is taken; virtual inheritance would give 0), a non-zero vfDelta, pdisp
    0, the complete type as the target, a contained base other than the
    source at the right offset, and source = target."""
    esp = c.meta['esp']
    x = [b for b in live_blocks(mc, 8, 0x800)][-1]
    cases = [
        ('SI, base attributes 2', 0, [('C', 1, 0, 0), ('B', 0, 8, 2)], 'C', 'B'),
        ('SI, base pdisp 0', 0, [('C', 1, 0, 0), ('B', 0, 8, 0, 0, 0)], 'C', 'B'),
        ('MI, source first inside a non-public target', 1, [('C', 3, 0, 0), ('B2', 2, 0x10, 2), ('A2', 0, 0, 0), ('D', 0, 0, 0)], 'A', 'B'),
        ('MI, source second inside a non-public target', 1, [('C', 3, 0, 0), ('B2', 2, 0x10, 2), ('D', 0, 0, 0), ('A2', 0, 0, 0)], 'A', 'B'),
        ('MI, non-public target holding the source elsewhere; a public one', 1,
         [('C', 4, 0, 0), ('B', 1, 0x10, 2), ('A', 0, 4, 0), ('B', 0, 0x20, 0)], 'A', 'B'),
        ('MI, two targets holding the source at different offsets', 1,
         [('C', 4, 0, 0), ('B', 1, 0x10, 0), ('A', 0, 0, 0), ('B', 1, 0x20, 0), ('A', 0, 0, 0)], 'A', 'B'),
        ('MI, vfDelta 4, source at -4 inside a non-public target', 1, [('C', 2, 0, 0), ('B', 1, 0x10, 2), ('A', 0, -4, 0)], 'A', 'B', 4),
        ('MI, the complete type as target (non-public), holding the source', 1, [('C', 1, 0, 2), ('A', 0, 0, 0)], 'A', 'C'),
        ('MI, source = target, target non-public at offset 0', 1, [('C', 2, 0, 0), ('B', 1, 0, 2), ('A', 0, 0, 0)], 'B', 'B'),
        ('MI, target with attributes 1 only', 1, [('C', 1, 0, 0), ('B', 0, 0x10, 1)], 'A', 'B'),
        ('MI, pdisp 0 inside a target', 1, [('C', 2, 0, 0), ('B', 1, 0x10, 2), ('A', 0, 0, 0, 0, 0)], 'A', 'B'),
        ('VI, source first inside a non-public target', 3, [('C', 3, 0, 0), ('B2', 2, 0x10, 2), ('A2', 0, 0, 0), ('D', 0, 0, 0)], 'A', 'B'),
        ('VI, source second inside a non-public target', 3, [('C', 3, 0, 0), ('B2', 2, 0x10, 2), ('D', 0, 0, 0), ('A2', 0, 0, 0)], 'A', 'B'),
        ('VI, the complete type as target (non-public), holding the source', 3, [('C', 1, 0, 2), ('A', 0, 0, 0)], 'A', 'C'),
        ('VI, source = target, target non-public at offset 0', 3, [('C', 2, 0, 0), ('B', 1, 0, 2), ('A', 0, 0, 0)], 'B', 'B'),
        ('VI, another type at the source offset inside a non-public target', 3, [('C', 2, 0, 0), ('B', 1, 0x10, 2), ('D', 0, 0, 0)], 'A', 'B'),
        ('VI, target with attributes 1 only', 3, [('C', 1, 0, 0), ('B', 0, 0x10, 1)], 'A', 'B'),
        ('VI, vfDelta 4, source at -4 inside a non-public target', 3, [('C', 2, 0, 0), ('B', 1, 0x10, 2), ('A', 0, -4, 0)], 'A', 'B', 4),
        ('VI, two targets, the source at the same offset, targets at the same offset', 3,
         [('C', 4, 0, 0), ('B', 1, 0x10, 2), ('A', 0, 0, 0), ('B2', 1, 0x10, 2), ('A2', 0, 0, 0)], 'A', 'B'),
    ]
    return [rtti_case(esp, x, why, attr, b, src, tgt, *rest) for why, attr, b, src, tgt, *rest in cases]


def gen_bsearch_dup(c, mc):
    """W1-E3: bsearch (00a400a6, comparator 0071d170) over a made-up array
    with repeated ids, so which equal element is found shows the probe
    order (the AWARD ids are unique). Block x: records (id at +4, 8 bytes
    each), then the pointer array; the key record and its pointer after."""
    esp = c.meta['esp']
    x = [b for b in live_blocks(mc, 8, 0x400)][-1]
    out = []
    # the last two are not sorted: bsearch's answer then depends on every
    # probe it makes (still deterministic in the original)
    for ids in ([1, 2, 2, 2, 2, 3, 3, 5], [2, 2, 2, 2, 2, 2, 2], [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6], [7, 7],
                [5, 1, 9, 3, 7, 2, 8, 4, 6, 0], [3, 9, 1, 8, 2, 7, 4, 6, 5, 0, 11, 10]):
        n = len(ids)
        recs = x
        arr = x + 8 * n
        key, krec = arr + 4 * n, arr + 4 * n + 4
        mods = [['mem', recs, b''.join(struct.pack('<II', 0, v) for v in ids).hex()],
                ['mem', arr, b''.join(struct.pack('<I', recs + 8 * k) for k in range(n)).hex()]]
        for want in sorted(set(ids)) + [0, 4, 9]:
            for num in sorted({n, n - 1, 2, 1}):
                out.append((mods + [m32(krec + 4, want), m32(key, krec), m32(esp + 4, key), m32(esp + 8, arr), m32(esp + 0xc, num),
                                    m32(esp + 0x10, 4), m32(esp + 0x14, 0x0071d170)], f'ids {ids} first {num}, id {want}'))
    return out


def gen_header_nodates(c, mc):
    """W1-E3: 0072be60 without the dates (argument 2 = 0) and the stream's
    buffer empty, its file cut k bytes on (k < 4: the u32 +0xa4 fails)."""
    esp, s_ = c.meta['esp'], c.meta['w'][1]
    pos = stream_room(c.st, s_)[1]
    return [([m32(esp + 8, 0), m32(s_ + LEN, pos), ['fcut', k]], f'no dates, file cut after {k} bytes') for k in range(5)]


def gen_take_y(c, mc):
    """W1-E3: gen_take from a call whose pool exists (the last AWARD take),
    plus a pool whose free list is empty while its free count's low byte
    is not 0 (only +0x18 decides)."""
    esp, size = c.meta['esp'], c.meta['w'][1]
    pool = u32(mc, u32(mc, POOLS) + 4 * size)
    # the state holds the heap only up to its top (brk): changes above it
    # (gen_take's 0xff after the new pool and before its page) are dropped
    top = mc.brk                                      # before gen_take's own allocations
    out = [([x for x in mods if x[0] != 'mem' or x[1] + len(x[2]) // 2 <= top], why) for mods, why in gen_take(c, mc)]
    return out + [([m32(pool + 0x18, 0), m32(pool + 0x1c, 5)], 'free list empty, free count 5')]


def gen_set_y(c, mc):
    """W1-E3: 0079e770 with slot i holding A (vf0 0071d320, as
    gen_drop_slot), drop 0, 1, 0x100, 0x101: only a drop byte other than
    0 sends the slot to the array's vf10."""
    arr, esp, i = c.meta['ecx'], c.meta['esp'], c.meta['w'][2]
    slot = u32(mc, arr + 4) + 4 * i
    busy = {u32(mc, arr + 4), arr}
    a, b = [x for x in live_blocks(mc, 8, 0x80) if not any(x <= y < x + mc.sizes[x] for y in busy)][:2]
    A = [m32(slot, a), m32(a, a + 0x10), m32(a + 4, b), m32(a + 8, 0), m32(a + 0xc, 0x20), m32(a + 0x10, 0x0071d320)]
    return [(A + [m32(esp + 0xc, d)], f'slot {i} holds {a:#x}, drop {d:#x}') for d in (0, 1, 0x100, 0x101)]


def gen_put_y(c, mc):
    """W1-E3: 0073a6d0 where i - capacity is a whole number of 0x32 steps
    (the growth loop stops only once the capacity is above i)."""
    arr, i = c.meta['ecx'], c.meta['w'][2]
    return [([m32(arr + 8, i - k), m32(arr + 0xc, i - k)], f'count = capacity = i - {k:#x}') for k in (0x32, 0x64, 0x31, 0x33)]


def fake_dropper(a, b):
    """W1-E3: object A at block a whose vf0 is 0071d320 (as gen_drop_slot):
    each drop through 0073d8b0 appends 1 to A's list (block b), so the
    list count shows how many slots were dropped."""
    return [m32(a, a + 0x10), m32(a + 4, b), m32(a + 8, 0), m32(a + 0xc, 0x20), m32(a + 0x10, 0x0071d320)]


def gen_array_clear2(variants):
    """W1-E3: clears with slots that hold A (fake_dropper) and every
    word around the array object non-zero: the capacity 0x01020304, the
    words at -0xc..-4 and +0x10 of the array 0x55, and slot `count` (one
    past the end) and the word before the block holding A too. variants:
    (count, drop, release, inner) where inner puts the slots at block + 0x10
    (no release then: not a block start), with capacity c if given."""
    def gen(c, mc):
        arr, esp = c.meta['ecx'], c.meta['esp']
        x, a, b = live_blocks(mc, 3, 0x80)
        out = []
        for cnt, d, r, inner, *cap in variants:
            blk = x + 0x10 if inner else x
            w = cap[1] if len(cap) > 1 else 0x55
            mods = fake_dropper(a, b) + [m32(arr - 0xc, w), m32(arr - 8, w), m32(arr - 4, w), m32(arr + 0x10, w),
                                         m32(arr + 4, blk), m32(arr + 8, cnt), m32(arr + 0xc, cap[0] if cap else 0x01020304),
                                         m32(esp + 4, d), m32(esp + 8, r)]
            mods += [m32(blk + 4 * k, a) for k in range(-4 if inner else 0, cnt + 1)]
            out.append((mods, f'count {cnt} drop {d:#x} release {r:#x}' + (' block + 0x10' if inner else '')
                        + (f' capacity {cap[0]:#x}' if cap else '') + (f', around {cap[1]:#x}' if len(cap) > 1 else '') + ': slots hold A'))
        return out
    return gen


def gen_links2(c, mc):
    """W1-E3: the link-array destructor chain with slots holding blocks
    (vf10 0040ae00 deletes them) and non-zero words around the array."""
    arr = c.meta['ecx']
    x, o1, o2 = live_blocks(mc, 3, 0x40)
    around = [m32(arr - 0xc, 0x55), m32(arr - 8, 0x55), m32(arr - 4, 0x55), m32(arr + 0xc, 0x01020304), m32(arr + 0x10, 0x55)]
    full = [(around + [m32(arr + 4, x), m32(arr + 8, 2), m32(x, o1), m32(x + 4, o2), m32(x + 8, 0)], 'two slots hold blocks')]
    # entered below 0073f230 the vftable is a base class's, whose vf10 is
    # _purecall: only arrays with nothing to drop
    return (full if c.meta['f'] == '0073f230' else []) + [
            (around + [m32(arr + 4, 0), m32(arr + 8, 3)], 'no block, count 3'),
            (around + [m32(arr + 4, x), m32(arr + 8, 0)], 'block, count 0')]


def gen_clear_db(c, mc):
    db = c.meta['ecx']
    return [([m32(db + 0xc, 0)], 'first table pointer 0: nothing to clear'),
            ([m32(db + 0xec, 0)], 'no link array yet')]


def gen_clear_db2(c, mc):
    """W1-E3: 00740ef0 with the first and the last table (DATABASE +0xc,
    +0x88) holding something to clear: the record array a block whose two
    slots hold A (fake_dropper: each drop appends 1 to A's list) and a
    capacity, the index array a block and a capacity; then with no old
    link array and 0xff in the 0xc bytes below the heap top, where the new
    one lands (when no freed 0x10 block is waiting)."""
    db = c.meta['ecx']
    xs = live_blocks(mc, 6, 0x80)
    a, b = xs[0], xs[1]
    mods = fake_dropper(a, b)
    for k, off in enumerate((0xc, 0x88)):
        t = u32(mc, db + off)
        arr, idx, x, y = u32(mc, t), t + 0xc, xs[2 + 2 * k], xs[3 + 2 * k]
        mods += [m32(arr + 4, x), m32(arr + 8, 2), m32(arr + 0xc, 0x40), m32(x, a), m32(x + 4, a),
                 m32(idx + 4, y), m32(idx + 8, 3), m32(idx + 0xc, 0x40)]
    out = [(mods, 'first and last tables: two slots holding A, blocks and capacities')]
    n = mc.capacity(0x10)
    if not mc.free_lists.get(n):
        out.append((mods + [m32(db + 0xec, 0), ff(mc.brk - 0xc, 0xc)], 'as before, no link array; 0xff before the heap top, '
                    'where the new one lands'))
    return out


# the template instances with an inline type-0 constructor: their slot size
INLINE = {0x00745230: 0x20, 0x00746640: 0x28, 0x00746e40: 0x28, 0x00747230: 0x50, 0x00747630: 0x14, 0x00748e10: 0x14}


def gen_dirty_slots(inst):
    """The table load with the first free slots of its pool holding old
    bytes (0xff after the in-use mark and the link, as a slot freed by an
    earlier load would): the constructor's stores must be the original's."""
    def gen(c, mc):
        size = INLINE[inst]
        pool = u32(mc, u32(mc, POOLS) + 4 * size)
        mods, slot, k = [], u32(mc, pool + 0x18) if pool else 0, 0
        while slot and k < 6:
            mods.append(ff(slot + 8, size - 8))
            slot, k = u32(mc, slot + 4), k + 1
        return [(mods, f'{k} free slots of size {size:#x} dirty')] if mods else []
    return gen


def gen_dirty_object(size):
    """A constructor on a slot that holds old bytes (0xff): every field it
    must set shows."""
    def gen(c, mc):
        return [([ff(c.meta['ecx'], size)], f'slot 0xff ({size:#x} bytes)')]
    return gen


# the constructors of the template's type-0 case: (trace, slot size)
CTORS = {0x0074c1e0: ('award', 0x60), 0x00775d90: ('continent', 0x74), 0x0042e2a0: ('injury', 0x38),
         0x00552220: ('media_source', 0x40), 0x00401370: ('language', 0x2c), 0x004e08a0: ('region', 0x30),
         0x0072bd60: ('sponsor', 0x30), 0x007a1a40: ('stadium_change', 0x34), 0x00461440: ('stage_name', 0x40),
         0x0072bcf0: ('weather', 0x70), 0x0072cd60: ('starting_injury', 0x28)}


EXTRA = {
    '00791550-d': ('holder', {'gen': gen_dirty_object(0x100), 'stream': False}),
    '0072cd10-d': ('award', {'base_fn': 0x0074c1e0, 'gen': gen_dirty_object(0x24), 'stream': False}),
    '00740ef0-x': ('lang_link', {'gen': gen_clear_db, 'stream': False}),
    '00745230-d': ('player_type', {'gen': gen_dirty_slots(0x00745230), 'stream': False}),
    '00746640-d': ('comp_history', {'gen': gen_dirty_slots(0x00746640), 'stream': False}),
    '00746e40-d': ('non_playing_data', {'gen': gen_dirty_slots(0x00746e40), 'stream': False}),
    '00747230-d': ('playing_data', {'gen': gen_dirty_slots(0x00747230), 'stream': False}),
    '00747630-d': ('person_data', {'gen': gen_dirty_slots(0x00747630), 'stream': False}),
    '00748e10-d': ('starting_confidence', {'gen': gen_dirty_slots(0x00748e10), 'stream': False}),
    '00a40114-x': ('comp_history', {'base_fn': 0x0071d440, 'gen': gen_cast, 'stream': False, 'no_plain': 1,
                                    'pick': lambda ins: ins[-1:]}),
    '00a40114-f': ('comp_history', {'base_fn': 0x0071d440, 'gen': gen_cast_fake, 'stream': False, 'no_plain': 1,
                                    'pick': lambda ins: ins[-1:]}),
    '00a40114-g': ('comp_history', {'base_fn': 0x0071d440, 'gen': gen_cast_fake2, 'stream': False, 'no_plain': 1,
                                    'pick': lambda ins: ins[-1:]}),
    '00a400a6-d': ('comp_history', {'base_fn': 0x0071d440, 'gen': gen_bsearch_dup, 'stream': False, 'no_plain': 1,
                                    'pick': lambda ins: ins[-1:]}),
    '0072be60-w0': ('header', {'gen': gen_header_nodates}),
    '0071d440-y': ('award', {'gen': gen_take_y, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    '0079e770-y': ('award', {'gen': gen_set_y, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    '0073a6d0-y': ('award', {'gen': gen_put_y, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    '007c0020-y': ('lang_link', {'gen': gen_array_clear2([(3, 1, 0, 1), (3, 1, 1, 0), (1, 1, 0, 0, 0x80), (3, 0x100, 0x100, 0), (3, 0, 0, 0), (0, 1, 1, 0, 0x80000000), (3, 2, 2, 0), (2, 1, 1, 0, 0x01020304, 0)]), 'stream': False}),
    '0072f9d0-y': ('lang_link', {'gen': gen_array_clear2([(3, 1, 0, 1), (3, 1, 1, 0), (1, 1, 0, 0, 0x80), (3, 0x100, 0x100, 0), (3, 0, 0, 0), (0, 1, 1, 0, 0x80000000), (3, 2, 2, 0), (2, 1, 1, 0, 0x01020304, 0)]), 'stream': False}),
    '0078a050-y': ('lang_link', {'gen': gen_array_clear2([(3, 1, 0, 1), (3, 1, 1, 0), (1, 1, 0, 0, 0x80), (3, 0x100, 0x100, 0), (3, 0, 0, 0), (0, 1, 1, 0, 0x80000000), (3, 2, 2, 0), (2, 1, 1, 0, 0x01020304, 0)]), 'stream': False}),
    '0073f230-y': ('lang_link', {'gen': gen_links2, 'stream': False}),
    '0073d250-y': ('lang_link', {'base_fn': 0x0073f230, 'gen': gen_links2, 'stream': False}),
    '00739430-y': ('lang_link', {'base_fn': 0x0073f230, 'gen': gen_links2, 'stream': False}),
    '00740ef0-y': ('lang_link', {'gen': gen_clear_db2, 'stream': False}),
    '0074c280-v4f': ('award', {'fail_ver': [0x4f]}),
    '00775b20-v4d': ('continent', {'fail_ver': [0x4d]}),
    '00775b20-a': ('continent', {'gen': gen_continent_dirty}),
    '0079d5b0-b': ('sponsor', {'gen': lambda c, mc: [([ff(c.meta['ecx'] + 0x1b, 4), ff(c.meta['ecx'] + 0x2b, 5)], 'bytes +0x1b..+0x1e and +0x2b..+0x2f 0xff')]}),
    '0071ec90-d': ('playing_data', {'gen': gen_playing_dirty}),
    '00788a70-d': ('non_playing_data', {'gen': gen_nonplaying_dirty}),
    '007e5dc0-c': ('media_source', {'gen': gen_resize_copy, 'stream': False}),
    '00791550-d2': ('holder', {'gen': gen_holder_dirty2, 'stream': False}),
    '0079c1e0-w2': ('weather', {'weather2': 1}),
    '0071d050-x': ('pool', {'gen': gen_page_init, 'stream': False}),
    '0073d8b0-x': ('award', {'gen': gen_drop_slot, 'stream': False}),
    '0071d440-x': ('award', {'gen': gen_take, 'stream': False}),
    '0071d320-x': ('pool', {'gen': gen_list_add, 'stream': False}),
    '0073a6d0-x': ('award', {'gen': gen_put, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    '0079e770-x': ('award', {'gen': gen_set, 'stream': False, 'pick': lambda ins: ins[-1:]}),
    '00775af0-x': ('award', {'gen': gen_holder_put, 'stream': False}),
    '007e5dc0-x': ('media_source', {'gen': gen_small_resize, 'stream': False}),
    '00791550-x': ('holder', {'gen': gen_holder_base, 'stream': False}),
    '00726270-x': ('holder', {'stack': [(1, 1)], 'stream': False}),
    '00726270-d': ('holder', {'gen': gen_person_dirty, 'stream': False}),
    '007c0020-x': ('lang_link', {'gen': gen_array_clear([(1, 1), (1, 0), (0, 1), (0, 0), (0x100, 0x100)]), 'stream': False}),
    '0072f9d0-x': ('lang_link', {'gen': gen_array_clear([(1, 1), (1, 0), (0, 0x100)], (1,)), 'stream': False}),
    '0078a050-x': ('lang_link', {'gen': gen_array_clear([(1, 1), (0, 1), (1, 0), (0, 0), (0x100, 0x100)], (2,)), 'stream': False}),
    '0073f230-x': ('lang_link', {'gen': gen_links_dtor, 'stream': False}),
    '00a400a6-x': ('comp_history', {'base_fn': 0x0071d440, 'gen': gen_bsearch, 'stream': False,
                                    'pick': lambda ins: ins[-1:]}),
    '0072be60-x': ('header', {'ver': [0x90], 'fcut': 26, 'stack': [(2, 0), (2, 0x100)]}),
}

# W1-E3: the reads with the slot already taken (gen_occupied): function -> (trace, holder offset)
READS_HOLDER = {0x0074c280: ('award', 0xc), 0x00775b20: ('continent', 0x1c), 0x00772b50: ('injury', 0x20),
                0x00793890: ('media_source', 0x24), 0x00721a20: ('language', 0x28), 0x0078bfa0: ('region', 0x50),
                0x0079d5b0: ('sponsor', 0x54), 0x007a1ad0: ('stadium_change', 0x5c), 0x007762a0: ('stage_name', 0x60),
                0x0079c1e0: ('weather', 0x68), 0x00772dd0: ('player_type', 0x48), 0x00798c20: ('person_data', 0x38),
                0x0071ec90: ('playing_data', 0x4c), 0x00788a70: ('non_playing_data', 0x30), 0x0079d040: ('comp_history', 0x6c),
                0x007a16a0: ('starting_injury', 0x7c), 0x0079d6e0: ('starting_confidence', 0x80)}
for _f, (_t, _o) in READS_HOLDER.items():
    EXTRA[f'{_f:08x}-o'] = (_t, {'gen': gen_occupied(_o), 'pick': lambda ins: ins[-1:]})

for _f, (_t, _n) in CTORS.items():
    EXTRA[f'{_f:08x}-d'] = (_t, {'gen': gen_dirty_object(_n), 'stream': False})


def main():
    os.makedirs(OUT, exist_ok=True)
    wt.OUTD = et.OUTD
    args = sys.argv[1:]
    if args == ['--extra']:
        args = sorted(EXTRA)
    want = args or [f'{f:08x}' for f in sorted(CASES)]
    for key in want:
        f = int(key.split('-')[0], 16)
        spec = EXTRA.get(key) if key in EXTRA else None
        if spec is None and (f not in CASES or key != f'{f:08x}'):     # W1-E3: an unknown key is not built as a CASES set
            print(key, 'no such case set')
            continue
        try:
            r = build(f, os.path.join(OUT, f'{key}.cases'), spec)
        except Exception as x:          # noqa: BLE001 - report and go on
            print(f'{key} FAILED {type(x).__name__}: {x}')
            sys.stdout.flush()
            continue
        print(key, r['cases'], 'cases', json.dumps(r['log'])[:300])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
