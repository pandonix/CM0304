"""W1-F: targeted calls of the original for leg F, for the branches the
real load does not take (version gates, the a6 flag, read failures, odd
counts, byte order, array growth).

The machinery is W1-E's (w1e_cases.py: a case starts from the state at the
entry to one recorded call in a trace, changes the input, runs the original
in Unicorn and records the change it made); this file points it at the W1-F
traces and functions (w1f_trace.py) and lists leg F's case sets. W1-E's
module is imported and redirected, not edited.

Output (copy/, gitignored): copy/game-oracle/w1f/cases/<key>.cases / .json
(src/test/game-dbf.test.js replays them, src/test/game-dbf-check.js).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1f_cases.py [key ...]
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1f_trace as ft                       # noqa: E402
import w1d_trace as wt                       # noqa: E402
import w1e_cases as ec                       # noqa: E402

OUT = os.path.join(ft.OUTD, 'cases')
# redirect W1-E's case builder to the W1-F traces and functions
ec.et = ft
ec.OUT = OUT
ec.THISCALL_STREAM |= {0x00974250, 0x009742f0}

m32, m8 = ec.m32, ec.m8

# W1-F3, D5 (x87 as on a real PC): an x87 load (fld) of a signalling NaN,
# with the invalid-operation exception masked (FPCW 027f), loads it made
# quiet; Unicorn's x87 keeps it signalling. Leg F's fld / fstp copies of
# stream values are made real-PC here: right after each store the stored
# value, if a signalling NaN, gets its quiet bit. Nothing else changes.
#   0075d952: after 0075d94f fstp dword [edx + ecx*4] (the float append)
#   00974311: after 0097430e fstp qword [esp]   (009742f0, the double
#             before the byte reversal 009740f0)
#   00974318: after 00974316 fstp qword [edi]   (009742f0, the result)
D5_QUIET = {0x0075d952: 4, 0x00974311: 8, 0x00974318: 8}


def d5_quiet_hooks(mc):
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_EDX, UC_X86_REG_ECX, UC_X86_REG_ESP, UC_X86_REG_EDI

    def hit(uc, addr, size, _):
        if addr == 0x0075d952:
            a = (uc.reg_read(UC_X86_REG_EDX) + 4 * uc.reg_read(UC_X86_REG_ECX)) & 0xffffffff
            v = u32(mc, a)
            if v & 0x7f800000 == 0x7f800000 and v & 0x007fffff and not v & 0x00400000:
                uc.mem_write(a, struct.pack('<I', v | 0x00400000))
        else:
            a = uc.reg_read(UC_X86_REG_ESP if addr == 0x00974311 else UC_X86_REG_EDI)
            hi = u32(mc, a + 4)
            if hi & 0x7ff00000 == 0x7ff00000 and (hi & 0xfffff or u32(mc, a)) and not hi & 0x00080000:
                uc.mem_write(a + 4, struct.pack('<I', hi | 0x00080000))
    for a in D5_QUIET:
        mc.uc.hook_add(UC_HOOK_CODE, hit, begin=a, end=a)
    mc.uc.ctl_flush_tb()


_invoke = wt.invoke


def _invoke_d5(mc, *a, **k):
    d5_quiet_hooks(mc)
    return _invoke(mc, *a, **k)


wt.invoke = _invoke_d5
u32 = ec.u32


def m16(a, v):
    return ['mem', a, struct.pack('<H', v & 0xffff).hex()]


def gen_resize(count_bytes=1):
    """resize(n, clear): clear with n above, at and (low byte 0) the count."""
    def gen(c, mc):
        arr, esp = c.meta['ecx'], c.meta['esp']
        old = int.from_bytes(bytes(mc.read(arr + 8, count_bytes)), 'little')
        return [([m32(esp + 8, 1)], 'clear 1'),
                ([m32(esp + 8, 0x100)], 'clear 0x100 (low byte 0)'),
                ([m32(esp + 8, 1), m32(esp + 4, old)], f'clear 1, n {old} (= count)'),
                ([m32(esp + 8, 1), m32(esp + 4, old + 3)], f'clear 1, n {old + 3}'),
                ([m32(esp + 8, 1), m32(esp + 4, old + 0x101)], f'clear 1, n {old + 0x101} (upper bytes set)')]
    return gen


def gen_cap10(c, mc):
    arr = c.meta['ecx']
    n = mc.read(arr + 8, 1)[0]
    out = [([m8(arr + 0xc, n)], f'capacity {n} = count: grows by 10')]
    if n > 0:
        out.append(([m8(arr + 8, n - 1)], f'count {n - 1}, capacity {mc.read(arr + 0xc, 1)[0]}: no growth'))
    return out


def gen_wcap(c, mc):
    arr = c.meta['ecx']
    n = u32(mc, arr + 8) & 0xffff
    out = [([m16(arr + 0xc, n)], f'capacity {n} = count: grows by 1')]
    if n > 0:
        out.append(([m16(arr + 8, n - 1)], f'count {n - 1}: no growth'))
    return out


def gen_ring(c, mc):
    arr = c.meta['ecx']
    return [([m8(arr + 8, 8), m8(arr + 0xc, 7)], 'full, start 7: start wraps to 0'),
            ([m8(arr + 8, 8), m8(arr + 0xc, 2)], 'full, start 2'),
            ([m8(arr + 8, 3), m8(arr + 0xc, 6)], 'count 3, start 6: index past the end'),
            ([m8(arr + 8, 0), m8(arr + 0xc, 0), m32(arr + 4, 0)], 'no data yet')]


def gen_list(c, mc):
    lst, esp = c.meta['ecx'], c.meta['esp']
    return [([m16(lst, 0)], 'count 0: the new node is the head'),
            ([m32(esp + 8, 0)], 'own 0: the node holds the pointer'),
            ([m32(esp + 8, 0x100)], 'own 0x100 (low byte 0)')]


def gen_finance_base(c, mc):
    o, esp = c.meta['ecx'], c.meta['esp']
    return [([m32(esp + 0xc, 0)], 'club 0'),
            ([m32(o + 8, 0x1234)], 'owner already set')]


def gen_find(c, mc):
    """00752b10 on the club being read (its +0x58 ids made up here): the
    club's ids array given 3 elements pointing at made-up entries."""
    o, esp = c.meta['ecx'], c.meta['esp']
    blk, = ec.live_blocks(mc, 1, 0x200)     # a live heap block overwritten with the made-up data
    ents = [blk + 0x40 + 0x60 * k for k in range(3)]
    base = [m32(o + 0x5c, blk), m8(o + 0x60, 3)] + [m32(blk + 4 * k, e) for k, e in enumerate(ents)]
    base += [m32(e + 0x20, k) for k, e in enumerate(ents)]
    out = []
    for want in (0, 1, 2, 5):
        out.append((base + [m32(esp + 4, want)], f'3 entries, id {want}'))
    out.append(([m8(o + 0x60, 0), m32(esp + 4, 0)], 'no entries'))
    return out


def gen_count(c, mc):
    """The table's record count (the first u32 in the stream) 0 or -1."""
    st = c.meta['w'][1]
    room, pos = ec.stream_room(c.st, st)
    return [([['mem', st + ec.BUF + pos, '00000000']], 'count 0'),
            ([['mem', st + ec.BUF + pos, 'ffffffff']], 'count -1')]


TYPES = [-1, 0, 1, 2, 5, 6, 7, 8, 9, 10, 0x105, 0x7f]


# -- W1-F2: second-relay case sets (new keys, so the older files and the
# mutant kills made with them stay as they were) --

def gen_resize_zero(c, mc):
    """resize to 0 elements while the array has a block: realloc(p, 0)
    frees it and returns 0, the retry loop is skipped (size 0); clear set
    and not."""
    arr, esp = c.meta['ecx'], c.meta['esp']
    out = []
    if not u32(mc, arr + 4):
        blk, = ec.live_blocks(mc, 1, 0x40)
        give = [m32(arr + 4, blk)]
        why = f' (block borrowed: {blk:#x})'
    else:
        give, why = [], ''
    for clr in (1, 0):
        out.append((give + [m32(esp + 4, 0), m32(esp + 8, clr)], f'n 0, clear {clr}: realloc to 0{why}'))
    out.append(([m32(arr + 4, 0), m32(esp + 4, 2), m32(esp + 8, 1)], 'no block yet, n 2: realloc(0, n) allocates'))
    return out


def gen_resize_grow(wide):
    """grow above the count with clear set: the new tail (count..n) is
    zeroed (rep stos); count 0 and 1 (a byte count, or a 16-bit one for
    009cddf0), n = count + 3; clear 0 for contrast."""
    def gen(c, mc):
        arr, esp = c.meta['ecx'], c.meta['esp']
        give = [] if u32(mc, arr + 4) else [m32(arr + 4, ec.live_blocks(mc, 1, 0x40)[0])]
        out = []
        for cnt in (0, 1):
            for clr in (1, 0):
                out.append((give + [(m16 if wide else m8)(arr + 8, cnt), m32(esp + 4, cnt + 3), m32(esp + 8, clr)],
                            f'count {cnt}, n {cnt + 3}, clear {clr}'))
        return out
    return gen


def gen_cap_more(step):
    """the append-with-capacity arrays: capacity above the count (no
    growth) whatever the recorded count; growth from no block."""
    def gen(c, mc):
        arr = c.meta['ecx']
        give = [] if u32(mc, arr + 4) else [m32(arr + 4, ec.live_blocks(mc, 1, 0x400)[0])]   # no block yet: borrow one
        if step == 10:
            n = mc.read(arr + 8, 1)[0]
            return [(give + [m8(arr + 0xc, n + 1)], f'count {n}, capacity {n + 1}: no growth'),
                    (give + [m8(arr + 0xc, n + 5)], f'count {n}, capacity {n + 5}: no growth'),
                    ([m8(arr + 8, 0), m8(arr + 0xc, 0), m32(arr + 4, 0)], 'empty, no block: grows by 10 from 0')]
        n = u32(mc, arr + 8) & 0xffff
        return [(give + [m16(arr + 0xc, n + 1)], f'count {n}, capacity {n + 1}: no growth'),
                (give + [m16(arr + 0xc, n + 0x100)], f'count {n}, capacity {n + 0x100}: no growth'),
                ([m16(arr + 8, 0), m16(arr + 0xc, 0), m32(arr + 4, 0)], 'empty, no block: grows by 1 from 0')]
    return gen


def gen_find2(c, mc):
    """00752b10 with the +0x58 ids in a heap block that is not the club
    itself (gen_find's borrowed block could be the club: its own count was
    overwritten and every case took the empty path)."""
    o, esp = c.meta['ecx'], c.meta['esp']
    blk = next(a for a, sz in sorted(mc.sizes.items(), reverse=True)
               if sz >= 0x200 and not (a <= o + 0x140 and o < a + sz) and not (a <= esp < a + sz))
    ents = [blk + 0x40 + 0x60 * k for k in range(3)]
    base = [m32(o + 0x5c, blk)] + [m32(blk + 4 * k, e) for k, e in enumerate(ents)]
    base += [m32(e + 0x20, k) for k, e in enumerate(ents)]
    out = []
    for cnt in (3, 1):
        for want in (0, 1, 2, 5):
            out.append((base + [m8(o + 0x60, cnt), m32(esp + 4, want)], f'{cnt} entries, id {want}'))
    out.append((base + [m8(o + 0x60, 0x80), m32(esp + 4, 0)], 'count byte 0x80 (negative): none'))
    return out


def gen_table(c, mc, t12=False):
    """The table instances on short streams: one record of a chosen type,
    the check flag with the table's array emptied first, and a stream
    count at or below the array's count. Left out, because the original
    then runs functions no leg has ported yet (the cases would stop at
    them): type 1 (its read calls 00790a80); a type-0 record with the
    check flag (it registers itself in its slot, and the keep path then
    drops it through the record class's deleting destructor); type 12
    except on CITY (the LEAGUE_BODY_CLUB read of these streams reaches
    0075b680). Type 13 (no object) takes the check flag's keep path with
    an empty slot instead."""
    st, esp, tab = c.meta['w'][1], c.meta['esp'], c.meta['ecx']
    arr = u32(mc, tab)
    room, pos = ec.stream_room(c.st, st)
    at = st + ec.BUF + pos
    if room < 6:
        raise SystemExit('gen_table: the recorded call has no record in its buffer')
    bo = '>i' if ec.order_swapped(c) else '<i'
    cnt = lambda n: ['mem', at, struct.pack(bo, n).hex()]
    typ = lambda k, t: ['mem', at + 4 + k, f'{t & 0xff:02x}']
    chk = lambda v: m32(esp + 0x10, v)
    out = []
    for t in ((12,) if t12 else ()) + (13, 0x7f, 0x80, 0xff):
        out.append(([cnt(1), typ(0, t)], f'one record, type {t:#x}'))
    if t12:
        # the bytes after the type byte zeroed (else the read takes the
        # table's own record bytes as counts and runs for minutes)
        z = ['mem', at + 5, '00' * min(room - 5, 0x400)]
        out.append(([cnt(1), typ(0, 12), z], 'one record, type 12, the bytes after it 0'))
        out.append(([cnt(1), typ(0, 12), z, chk(1), m32(arr + 8, 0)], 'one record, type 12, bytes 0, check 1, array count 0'))
        out.append(([cnt(1), typ(0, 12), chk(1), m32(arr + 8, 0)], 'one record, type 12, check 1, array count 0'))
    out.append(([cnt(1), typ(0, 13), chk(1), m32(arr + 8, 0)], 'one record, type 13, check 1, array count 0: kept, slot empty'))
    out.append(([cnt(2), typ(0, 13), typ(1, 0x80), chk(1), m32(arr + 8, 0)], 'two records, types 13 and 0x80, check 1, array count 0'))
    out.append(([cnt(1), chk(0x100), m32(arr + 8, 0)], 'one record, check 0x100 (low byte 0), array count 0'))
    # the array given a slot (a borrowed heap block that is none of the
    # objects in play): count 1 >= the stream's 1, so no growth
    avoid = [tab, arr, st, esp]
    blk = next(a for a, sz in sorted(mc.sizes.items(), reverse=True)
               if sz >= 0x40 and not any(a <= x < a + sz for x in avoid))
    slot = [m32(arr + 4, blk), m32(arr + 8, 1), m32(arr + 0xc, 0x32)]
    out.append(([cnt(1)] + slot + [m32(blk, 0)], 'one record, array count 1, slot 0 empty (no growth)'))
    out.append(([cnt(1)] + slot + [m32(blk, 0xffffffff), chk(1)], 'one record, check 1, slot 0 = -1: cleared, not kept'))
    out.append(([cnt(1), typ(0, 13)] + slot + [m32(blk, 0), chk(1)], 'one record, type 13, check 1, slot 0 empty: kept'))
    if t12:
        out.append(([cnt(1), typ(0, 12)] + slot + [m32(blk, 0xffffffff), chk(1)], 'one record, type 12, check 1, slot 0 = -1'))
    return out


def gen_club_loops(c, mc):
    """CLUB read (007581e0) on the recorded call of record 507 (version
    0x93, its record whole in the buffer). Where the original reads it
    (stream POS at 00758560 / 007585f2 / 00758696 / 007586f1, relative to
    the call's start): the +0xdc count (u16) at 517, the +0xe8 count (u8)
    at 519 (both 0 here), the +0x100 count (u16, 4) at 532 and its four u32
    at 534..549, the +0x124 count (u8, 0) at 550. Cases: a loop given one
    element and the stream ended inside it (read failures in the loops);
    the club's +0x58 ids given entries 0 or 2 and its +0xb0 (u32 at 25)
    set to 0 (the reference value found)."""
    st = c.meta['w'][1]
    o, esp = c.meta['ecx'], c.meta['esp']
    room, pos = ec.stream_room(c.st, st)
    if room < 706 or ec.u32(mc, ec.VERSION) & 0xffff != 0x93:
        raise SystemExit('gen_club_loops: not the expected recorded call')
    b = lambda off, v: ['mem', st + ec.BUF + pos + off, f'{v:02x}']
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    sw = ec.order_swapped(c)
    w16 = lambda off, v: ['mem', st + ec.BUF + pos + off, struct.pack('>H' if sw else '<H', v).hex()]
    out = []
    # +0xdc: one element; the type byte at 519 missing, or type 1 / 8 (vf1 reads one byte) with that byte missing
    out.append(([w16(517, 1)] + cut(519), '+0xdc count 1, stream ends before the type'))
    for t in (1, 8, 2):
        out.append(([w16(517, 1), b(519, t)] + cut(520), f'+0xdc count 1, type {t}, stream ends after the type'))
    out.append(([w16(517, 1), b(519, 1), b(520, 1)] + cut(521), '+0xdc count 1, type 1 read whole, then the end'))
    # +0xe8 (count at 519 while +0xdc is 0): u32 at 520, u8 at 524, u8 at 525
    for k in (520, 522, 524, 525, 526):
        out.append(([b(519, 1)] + cut(k), f'+0xe8 count 1, stream ends at {k}'))
    # +0x100: four u32 at 534..549
    for k in (534, 536, 546):
        out.append((cut(k), f'+0x100 loop, stream ends at {k}'))
    # +0x124 (count at 550): a date (always succeeds) then a byte
    for k in (551, 553, 555, 556):
        out.append(([b(550, 1)] + cut(k), f'+0x124 count 1, stream ends at {k}'))
    # the reference value: +0x58 entries (ids at +0x20, the value at +0x48)
    blk = next(a for a, sz in sorted(mc.sizes.items(), reverse=True)
               if sz >= 0x200 and not (a <= o + 0x140 and o < a + sz) and not (a <= esp < a + sz)
               and not (a <= st < a + sz))
    for ids in ((0,), (2,), (1, 2), (0, 2)):
        ents = [blk + 0x40 + 0x60 * k for k in range(len(ids))]
        mods = [m32(o + 0x5c, blk), m8(o + 0x60, len(ids))]
        mods += [m32(blk + 4 * k, e) for k, e in enumerate(ents)]
        mods += [m32(e + 0x20, i) for e, i in zip(ents, ids)] + [m16(e + 0x48, 0x7f00 + i) for e, i in zip(ents, ids)]
        # the +0xb0 u32 (at 25..28) below 1, or the lookups are skipped (007582da)
        b0 = ['mem', st + ec.BUF + pos + 25, struct.pack('>i' if sw else '<i', 0).hex()]
        out.append((mods + [b0], f'+0x58 entries with ids {ids}, +0xb0 = 0'))
    return out


def gen_nation_loops(c, mc):
    """NATION read (0075c250) on its second recorded call (version 0x93,
    record whole in the buffer). Where the original reads it (POS at
    0075c2a1 / 0075c606, relative to the call's start): the +0xcc u32 ends
    at 10, the factory loop's u16 count at 128 and its elements from 130.
    Cases: the +0xcc cap (version below 0x92, value above 100000); the
    factory loop's type byte missing, an unknown type (factory 0), type 1
    with its byte missing, and a second element cut off."""
    st = c.meta['w'][1]
    room, pos = ec.stream_room(c.st, st)
    if room < 300 or ec.u32(mc, ec.VERSION) & 0xffff != 0x93:
        raise SystemExit('gen_nation_loops: not the expected recorded call')
    sw = ec.order_swapped(c)
    at = lambda off, fmt, v: ['mem', st + ec.BUF + pos + off, struct.pack(('>' if sw else '<') + fmt, v).hex()]
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    ver = lambda v: ['mem', ec.VERSION, struct.pack('<H', v).hex()]
    out = []
    for v in (100000, 100001, 0x7fffffff, 0x80000000):
        for vv in (0x91, 0x92):
            out.append(([ver(vv), at(6, 'I', v)], f'version {vv:#x}, +0xcc = {v:#x}'))
    # version 0x21: the +0xd4 loop's count byte is at 47 (here <= 0: no
    # loop); the stream ends after it (read whole, the record faults later
    # in the original: its bytes are a 0x93 record)
    for k in (48, 49):
        out.append(([ver(0x21)] + cut(k), f'version 0x21, the stream ends at {k}'))
    out.append(([ver(0x21), at(47, 'B', 0)] + cut(48), 'version 0x21, +0xd4 count 0, then the end'))
    out.append((cut(130), 'factory loop: stream ends before the first type'))
    for t in (2, 0x0a, 0xff):
        out.append(([at(130, 'B', t)], f'factory loop: first type {t:#x} (no object)'))
    out.append(([at(130, 'B', 1)] + cut(131), 'factory loop: type 1, its byte missing'))
    out.append(([at(128, 'H', 2), at(130, 'B', 1), at(131, 'B', 1)] + cut(132), 'factory loop: count 2, the first element type 1, then the end'))
    out.append(([at(128, 'H', 2)] + cut(room), 'factory loop: count 2 (the second element read from what follows)'))
    return out


def gen_comp_kind4(c, mc):
    """COMP read (0072af80) on its first recorded call: the byte read into
    +0x63 is at 11 (POS 12 after its read at 0072aff3; +0x64 follows at
    12); kind 4 makes the +0x28 and +0x18
    objects read next (vf2): the stream ended at each byte after it."""
    st = c.meta['w'][1]
    room, pos = ec.stream_room(c.st, st)
    if room < 60:
        raise SystemExit('gen_comp_kind4: not the expected recorded call')
    k4 = ['mem', st + ec.BUF + pos + 11, '04']
    # (not with the stream whole: the +0x28 read then takes this record's
    # bytes as long counts and runs for minutes)
    out = []
    for k in range(12, 21):
        out.append(([k4, ['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']], f'kind 4, the stream ends at {k}'))
    # the bytes after it zeroed (short reads: counts 0), so the +0x28 read
    # can succeed before the stream ends inside the +0x18 read
    z = ['mem', st + ec.BUF + pos + 12, '00' * 48]
    for k in range(13, 41, 2):
        out.append(([k4, z, ['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']], f'kind 4, zeros after it, the stream ends at {k}'))
    return out


RESIZERS = ['006f83f0', '00757a60', '00757ea0', '0075d660', '007a78a0', '009cddf0', '00402380']

CASES = {
    # read methods
    '007819d0': ('city', {'ver': [0x3c], 'a6': 1, 'fail': 1}),
    '0072af80': ('comp', {'ver': [0x21, 0x3c, 0x55, 0x5a], 'a6': 1, 'fail': 1, 'fail_ver': [0x59], 'sweep': (12, (0, 4))}),
    '00793620': ('stadium', {'ver': [0x3c, 0x83], 'a6': 1, 'fail': 1, 'fail_ver': [0x3b], 'sweep': (8, (0, 0x80, 0xff))}),
    '0075c250': ('nation', {'ver': [0x22, 0x33, 0x39, 0x41, 0x6c, 0x6d, 0x8c, 0x91, 0x92, 0x93], 'a6': 1, 'fail': 1,
                            'fail_ver': [0x21], 'sweep': (24, (0, 0xff))}),
    '007581e0': ('club', {'ver': [0x1d, 0x1e, 0x37, 0x3c, 0x57, 0x59, 0x64], 'a6': 1, 'stack': [(2, 0)], 'fail': 1,
                          'fail_ver': [0x1d], 'sweep': (48, (0, 0x80, 0xff))}),
    '00752470': ('club', {'a6': 1, 'fail': 1}),
    '007a1c10': ('club', {'a6': 1, 'fail': 1}),
    '0077cfb0': ('club', {'ver': [0x47, 0x50, 0x73], 'fail': 1, 'order': 1}),
    '0077a930': ('club', {'ver': [0x70], 'fail': 1}),
    '00776640': ('club', {'ver': [0x23, 0x26], 'fail': 1, 'gen': gen_finance_base}),
    '00799140': ('club', {'ver': [0x61], 'fail': 1, 'fail_ver': [0x60]}),
    '007965c0': ('nation', {'ver': [0x8e], 'fail': 1}),
    '007962c0': ('club', {'fail': 1, 'sweep': (10, (0,))}),
    '007a5500': ('club', {'fail': 1}),
    '00787900': ('club', {'fail': 1}),
    '0075b780': ('nation', {'fail': 1}),
    '00795e90': ('club', {'fail': 1}),
    # stream reads in the other byte order
    '009742a0': ('city', {'order': 1}),
    '00974250': ('club', {'order': 1}),
    '009742f0': ('club', {'order': 1}),
    # the factory, arrays, lists
    '00796830': ('club', {'stack': [(1, t & 0xffffffff) for t in TYPES], 'stream': False}),
    '006f83f0': ('club', {'gen': gen_resize(), 'stream': False}),
    '00757a60': ('club', {'gen': gen_resize(), 'stream': False}),
    '00757ea0': ('club', {'gen': gen_resize(), 'stream': False}),
    '0075d660': ('nation', {'gen': gen_resize(), 'stream': False}),
    '007a78a0': ('club', {'gen': gen_resize(), 'stream': False}),
    '009cddf0': ('club', {'gen': gen_resize(2), 'stream': False}),
    '00402380': ('nation', {'gen': gen_resize(), 'stream': False}),
    '0075e0e0': ('nation', {'gen': gen_cap10, 'stream': False}),
    '0099bf90': ('club', {'gen': gen_wcap, 'stream': False}),
    '0075e290': ('nation', {'gen': gen_ring, 'stream': False}),
    '006c5840': ('club', {'gen': gen_list, 'stream': False}),
    '007ced80': ('club', {'stack': [(2, 0), (2, 0x100)], 'stream': False}),
    '00752b10-x': ('club', {'base_fn': 0x007581e0, 'gen': gen_find, 'stream': False}),
    # the table instances: count 0, and the check flag
    '00743220': ('city', {'stack': [(4, 1)], 'gen': gen_count}),
    '00743620': ('comp', {'stack': [(4, 1)], 'gen': gen_count}),
    '00745e40': ('stadium', {'stack': [(4, 1)], 'gen': gen_count}),
    '00744a20': ('nation', {'stack': [(4, 1)], 'gen': gen_count}),
    # W1-F2
    # FINANCE_BASE read failures inside the version window 0x23..0x25
    '00776640-f': ('club', {'fail_ver': [0x23, 0x25], 'no_plain': 1}),
    # the string pool's node count per block 0, negative, 1 (no node / one node threaded)
    '009be450-z': ('club', {'gen': lambda c, mc: [([m32(c.meta['ecx'] + 0x10, v)], f'nodes per block {v:#x}') for v in (0, 0xffffffff, 1)],
                            'stream': False, 'no_plain': 1}),
    '007581e0-l': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_club_loops, 'no_plain': 1}),
    '0075c250-l': ('nation', {'pick': lambda ins: ins[1:2], 'gen': gen_nation_loops, 'no_plain': 1}),
    '0072af80-k': ('comp', {'pick': lambda ins: ins[:1], 'gen': gen_comp_kind4, 'no_plain': 1}),
    '00796830-t': ('club', {'stack': [(1, 3), (1, 4), (1, 0xffffff03), (1, 4 | 0x100)], 'stream': False, 'no_plain': 1}),
    '0075e0e0-z': ('nation', {'gen': gen_cap_more(10), 'stream': False, 'no_plain': 1}),
    '0099bf90-z': ('club', {'gen': gen_cap_more(1), 'stream': False, 'no_plain': 1}),
    '00752b10-y': ('club', {'base_fn': 0x007581e0, 'gen': gen_find2, 'stream': False, 'no_plain': 1}),
    '00742e10-c': ('club', {'gen': gen_count, 'no_plain': 1}),
    '00743220-t2': ('city', {'gen': lambda c, mc: gen_table(c, mc, True), 'no_plain': 1}),
    '00742e10-t2': ('club', {'gen': gen_table, 'no_plain': 1}),
    '00743620-t2': ('comp', {'gen': gen_table, 'no_plain': 1}),
    '00745e40-t2': ('stadium', {'gen': gen_table, 'no_plain': 1}),
    '00744a20-t2': ('nation', {'gen': gen_table, 'no_plain': 1}),
}
for _k in RESIZERS:
    CASES[_k + '-z'] = (CASES[_k][0], {'gen': gen_resize_zero, 'stream': False, 'no_plain': 1})
    CASES[_k + '-g'] = (CASES[_k][0], {'gen': gen_resize_grow(_k == '009cddf0'), 'stream': False, 'no_plain': 1})


# -- W1-F3: third-relay case sets (new keys; older files unchanged) --

# the stream readers leg F's reads call (all with the stream in ecx and
# the destination the first stack argument)
READERS = (0x009741a0, 0x009741b0, 0x009741e0, 0x00974210, 0x00974250, 0x009742a0, 0x009742f0)


def probe(c, mods, extra=()):
    """Run the original on case c with mods (no record written) and note
    every stream read it makes: (reader, destination, offset of the
    stream's POS from the call's start). `extra`: more entry addresses
    noted as (address, None, offset). Offsets here are what the original
    reads, found by hooking the readers' entries, not guessed."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX
    mc = c.vm()
    e = c.meta
    st = ec.stream_of(int(e['f'], 16), e)
    _, pos0 = ec.stream_room(c.st, st)
    for kind, *a in mods:
        if kind == 'mem':
            mc.uc.mem_write(a[0], bytes.fromhex(a[1]))
        elif kind == 'eof':
            fo = mc.files[ec.file_of(mc, st)]
            fo.pos = len(fo.data)
    seen = []

    def hit(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        if addr in READERS:
            s, p = uc.reg_read(UC_X86_REG_ECX), u32(mc, esp + 4)
            if s == st:
                seen.append((addr, p, u32(mc, st + ec.POS) - pos0))
        else:
            seen.append((addr, None, u32(mc, st + ec.POS) - pos0))
    for a in list(READERS) + list(extra):
        mc.uc.hook_add(UC_HOOK_CODE, hit, begin=a, end=a)
    mc.uc.ctl_flush_tb()
    wt.invoke(mc, int(e['f'], 16), e['ecx'], e['esp'], e.get('edx', 0))
    seen.append(('end', None, u32(mc, st + ec.POS) - pos0))      # where the call left the stream
    return seen


def off_of(seen, dest):
    hits = [k for _, p, k in seen if p == dest]
    if len(hits) != 1:
        raise SystemExit(f'probe: {len(hits)} reads into {dest:#x}')
    return hits[0]


def gen_club_clamps(c, mc):
    """CLUB read (007581e0) on record 507 (version 0x93): the bytes read
    into +0xa0 / +0xa1 (each clamped to 1 unless 1..0x14) at and around
    both ends; the u32 read into +0xa8 large enough that +0xa8 * 1.25 is
    outside 32 bits (_ftol keeps the low dword), with +0xb0 read as 0 or
    0x80000000 (below 1: the product is used). Offsets from probe()."""
    st = c.meta['w'][1]
    o = c.meta['ecx']
    room, pos = ec.stream_room(c.st, st)
    seen = probe(c, [])
    a0, a1, a8, b0 = (off_of(seen, o + k) for k in (0xa0, 0xa1, 0xa8, 0xb0))
    sw = ec.order_swapped(c)
    b = lambda off, v: ['mem', st + ec.BUF + pos + off, f'{v:02x}']
    w = lambda off, v: ['mem', st + ec.BUF + pos + off, struct.pack('>I' if sw else '<I', v).hex()]
    out = []
    for x, y in ((0x14, 0x15), (0x15, 0x14), (0x13, 0x16), (0, 1), (1, 0), (0x80, 0x7f), (0xff, 0x81)):
        out.append(([b(a0, x), b(a1, y)], f'+0xa0 byte {x:#x}, +0xa1 byte {y:#x} (at {a0}, {a1})'))
    for v in (0x80000000, 0x99999999, 0x9999999a, 0xa0000000, 0xc0000000, 0x7fffffff, 0x1f40, 0x1f41, 0x1f3f):
        for old in (0, 0x80000000):
            out.append(([w(a8, v), w(b0, old)], f'+0xa8 = {v:#x}, +0xb0 = {old:#x} (at {a8}, {b0})'))
    return out


def gen_club_factory(c, mc):
    """CLUB read (007581e0) on record 507: the +0xdc loop given one element
    of factory type 0 (read 00796540: a byte, from version 0x6f a u32) at
    versions 0x6e / 0x6f / 0x70 / 0x93, and of type 6 (00796420: three u32
    and three bytes) at 0x93, the stream ended at each of its reads; types
    2 / 0x0a / 0x80 (no object: the read ends). The loop's place moves
    with the version (the finance reads before it are version-gated): the
    u32 read into +0xd4 is found by probe(); it and the list count after
    it are set to 0, so the loop's u16 count follows at +6 and the type at
    +8."""
    st = c.meta['w'][1]
    o = c.meta['ecx']
    room, pos = ec.stream_room(c.st, st)
    sw = ec.order_swapped(c)
    ver = lambda v: ['mem', ec.VERSION, struct.pack('<H', v).hex()]
    at = lambda off, fmt, v: ['mem', st + ec.BUF + pos + off, struct.pack(('>' if sw else '<') + fmt, v).hex()]
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    out = []
    for v in (0x6e, 0x6f, 0x70, 0x93):
        d = off_of(probe(c, [ver(v)]), o + 0xd4)
        head = [ver(v), at(d, 'I', 0), at(d + 4, 'H', 0), at(d + 6, 'H', 1)]
        t = d + 8
        for k in (t + 1, t + 2, t + 3, t + 5, t + 6):
            out.append((head + [at(t, 'B', 0)] + cut(k), f'version {v:#x}: type 0 element, the stream ends at {k - t} after the type'))
        if v == 0x93:
            for k in (t + 1, t + 3, t + 5, t + 9, t + 13, t + 14, t + 15, t + 16):
                out.append((head + [at(t, 'B', 6)] + cut(k), f'type 6 element, the stream ends at {k - t} after the type'))
            for ty in (2, 0x0a, 0x80):
                out.append((head + [at(t, 'B', ty)], f'type {ty:#x} (no object)'))
    return out


def gen_nation_floats(c, mc):
    """NATION read (0075c250), second recorded call, version 0x21: the
    float read into a local and stored to +0xd2 through _ftol (the first
    009742a0 read, at 8), and the +0xd4 ring's floats (count byte at 47,
    floats from 48; the stream cut after the float: read whole at 0x21, this
    0x93 record's later bytes make runaway counts). Values: NaN
    (signalling, quiet), infinities, 2^31, 2^32 + 512, 2^63, plain."""
    st = c.meta['w'][1]
    room, pos = ec.stream_room(c.st, st)
    sw = ec.order_swapped(c)
    ver = ['mem', ec.VERSION, struct.pack('<H', 0x21).hex()]
    at = lambda off, fmt, v: ['mem', st + ec.BUF + pos + off, struct.pack(('>' if sw else '<') + fmt, v).hex()]
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    fl = [k for a, _, k in probe(c, [ver] + cut(21)) if a == 0x009742a0]
    if fl[:2] != [8, 17]:
        raise SystemExit(f'gen_nation_floats: float reads at {fl[:3]}')
    out = []
    for v in FLOATS:
        out.append(([ver, at(8, 'I', v)] + cut(12), f'version 0x21, the +0xd2 float {v:#010x}, then the end'))
    for v in FLOATS:
        out.append(([ver, at(47, 'B', 1), at(48, 'I', v)] + cut(52), f'version 0x21, ring count 1, float {v:#010x}, then the end'))
    return out


FLOATS = [0x7fa00000, 0x7f800001, 0xffbfffff, 0x7fc00000, 0x7f800000, 0xff800000, 0x4f000000, 0xcf000000,
          0x4f800001, 0xcf800001, 0x5f000000, 0x5effffff, 0x47c35000, 0x406ccccd, 0xc06ccccd, 0x4effffff]


def gen_f64(c, mc):
    """009742f0 (read a double): eight bytes that are NaN (signalling in
    the high or only the low dword, quiet, negative), an infinity, or that
    become one after the byte reversal; the stream in either order."""
    st = c.meta['ecx']
    room, pos = ec.stream_room(c.st, st)
    bs = lambda v: struct.unpack('<I', struct.pack('>I', v))[0]
    pats = [(0, 0x7ff00001), (1, 0x7ff00000), (0, 0x7ff80001), (0, 0x7ff00000), (0, 0xfff40000), (5, 0x7ff7ffff),
            (bs(0x7ff40000), 0), (bs(0x7ff00000), bs(1)), (bs(0x7ff00001), 0x7ff00001), (bs(0x7ff00000), 0)]
    out = []
    for order in (0, 1):
        for lo, hi in pats:
            out.append(([m32(st + 4, order), ['mem', st + ec.BUF + pos, struct.pack('<II', lo, hi).hex()]],
                        f'order {order}, stored dwords {lo:#010x} {hi:#010x}'))
    return out


CASES.update({
    '007581e0-h': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_club_clamps, 'no_plain': 1}),
    '007581e0-t': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_club_factory, 'no_plain': 1}),
    '0075c250-f': ('nation', {'pick': lambda ins: ins[1:2], 'gen': gen_nation_floats, 'no_plain': 1}),
    '009742f0-n': ('club', {'gen': gen_f64, 'stream': False, 'no_plain': 1}),
    '0075d930-n': ('nation', {'stack': [(1, v) for v in FLOATS], 'stream': False, 'no_plain': 1}),
    # the ring's write index start + count = 8 (wraps to slot 0)
    '0075e290-r': ('nation', {'gen': lambda c, mc: [([m8(c.meta['ecx'] + 8, n), m8(c.meta['ecx'] + 0xc, s)], f'count {n}, start {s}')
                                                    for n, s in ((3, 5), (7, 1), (8, 0), (1, 7), (2, 7))], 'stream': False, 'no_plain': 1}),
})


def pattern(n):
    """n distinct-looking non-zero bytes (odd), as hex"""
    return bytes(((k * 29 + 0x5b) & 0xff) | 1 for k in range(n)).hex()


def gen_dirty(size):
    """A constructor run on a block that is not zero: the object's bytes
    and 16 on each side set to a non-zero pattern (the stand-in heap hands
    out zero memory, so a store of 0 to the wrong place or a store left
    out shows only here)."""
    def gen(c, mc):
        o = c.meta['ecx']
        return [([['mem', o - 16, pattern(size + 32)]], f'the block and 16 bytes around it non-zero ({size:#x} bytes)')]
    return gen


def gen_stream_pattern(c, mc):
    """The record's bytes in the stream (up to 0x200, inside the buffer)
    set to a non-zero pattern: every field read gets a value whose bytes
    are all non-zero, so a read to a shifted place shows."""
    st = ec.stream_of(int(c.meta['f'], 16), c.meta)
    room, pos = ec.stream_room(c.st, st)
    n = min(room, 0x200)
    return [([['mem', st + ec.BUF + pos, pattern(n)]], f'{n} record bytes non-zero'),
            ([['mem', st + ec.BUF + pos, pattern(n)], m32(st + 4, 1)], f'{n} record bytes non-zero, stored order'),
            ([['mem', st + ec.BUF + pos, pattern(n)], m32(st + 4, 0)], f'{n} record bytes non-zero, swapped order')]


def gen_club_elem_pattern(c, mc):
    """CLUB read on record 507 (version 0x93 / 0x6e): one +0xdc element of
    type 6 or 0 whose bytes are a non-zero pattern, the stream ended after
    it (see gen_club_factory for the offsets)."""
    st = c.meta['w'][1]
    o = c.meta['ecx']
    room, pos = ec.stream_room(c.st, st)
    sw = ec.order_swapped(c)
    ver = lambda v: ['mem', ec.VERSION, struct.pack('<H', v).hex()]
    at = lambda off, fmt, v: ['mem', st + ec.BUF + pos + off, struct.pack(('>' if sw else '<') + fmt, v).hex()]
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    out = []
    for v, ty, n in ((0x93, 6, 15), (0x93, 0, 5), (0x6e, 0, 1)):
        d = off_of(probe(c, [ver(v)]), o + 0xd4)
        t = d + 8
        mods = [ver(v), at(d, 'I', 0), at(d + 4, 'H', 0), at(d + 6, 'H', 1), at(t, 'B', ty),
                ['mem', st + ec.BUF + pos + t + 1, pattern(n)]] + cut(t + 1 + n)
        out.append((mods, f'version {v:#x}: one type {ty} element, its {n} bytes non-zero, then the end'))
    return out


CASES.update({
    '0077cfb0-p': ('club', {'gen': gen_stream_pattern, 'no_plain': 1}),
    '0077a930-p': ('club', {'gen': gen_stream_pattern, 'no_plain': 1}),
    '00776640-p': ('club', {'gen': gen_stream_pattern, 'no_plain': 1}),
    '007581e0-u': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_club_elem_pattern, 'no_plain': 1}),
    '00752470-v': ('club', {'ver': [0x5a], 'no_plain': 1}),
    '00755360-d': ('club', {'gen': gen_dirty(0x1e8), 'stream': False, 'no_plain': 1}),
    '00759a40-d': ('club', {'gen': gen_dirty(0x70), 'stream': False, 'no_plain': 1}),
    '0075b320-d': ('club', {'gen': gen_dirty(0x138), 'stream': False, 'no_plain': 1}),
    '007995a0-d': ('club', {'gen': gen_dirty(0xc), 'stream': False, 'no_plain': 1}),
    '007a1b80-d': ('club', {'gen': gen_dirty(0x144), 'stream': False, 'no_plain': 1}),
    '00795ef0-d': ('nation', {'gen': gen_dirty(0x44), 'stream': False, 'no_plain': 1}),
    '0075e720-d': ('nation', {'gen': gen_dirty(0x1ec), 'stream': False, 'no_plain': 1}),
    '0075e630-d': ('nation', {'gen': gen_dirty(0x14), 'stream': False, 'no_plain': 1}),
    '004b32c0-d': ('city', {'gen': gen_dirty(0x44), 'stream': False, 'no_plain': 1}),
    '00401760-d': ('comp', {'gen': gen_dirty(0x68), 'stream': False, 'no_plain': 1}),
    '00793310-d': ('stadium', {'gen': gen_dirty(0x4c), 'stream': False, 'no_plain': 1}),
})


def gen_club_more(c, mc):
    """CLUB read on record 507: the +0xac / +0xb0 clamps at and around
    their bounds; +0xb0 = 1 / 2 (the "below 1" test) with +0xa8 = 20000;
    the reference value 0x7f00 from a +0x58 entry with +0xa8 = 0 (its
    2.5 x decides); the version gates 0x59 (+0xa5 kept / cleared, the
    byte made non-zero), 0x1e (the +0xdc count as a byte: one element of
    type 1) and 0x37 (the +0x124 count byte made 1, at the place the
    version reads it or would). Offsets from probe()."""
    st = c.meta['w'][1]
    o, esp = c.meta['ecx'], c.meta['esp']
    room, pos = ec.stream_room(c.st, st)
    sw = ec.order_swapped(c)
    ver = lambda v: ['mem', ec.VERSION, struct.pack('<H', v).hex()]
    at = lambda off, fmt, v: ['mem', st + ec.BUF + pos + off, struct.pack(('>' if sw else '<') + fmt, v).hex()]
    cut = lambda k: [['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']]
    seen = probe(c, [])
    a8, ac, b0, a5 = (off_of(seen, o + k) for k in (0xa8, 0xac, 0xb0, 0xa5))
    out = []
    for v in (1499, 1500, 1501):
        out.append(([at(ac, 'I', v)], f'+0xac = {v}'))
    for v in (1, 2):
        out.append(([at(a8, 'I', 20000), at(b0, 'I', v)], f'+0xa8 = 20000, +0xb0 = {v}'))
    for v in (9999, 10000, 10001):
        out.append(([at(b0, 'I', v)], f'+0xb0 = {v}'))
    blk = next(a for a, sz in sorted(mc.sizes.items(), reverse=True)
               if sz >= 0x200 and not (a <= o + 0x140 and o < a + sz) and not (a <= esp < a + sz) and not (a <= st < a + sz))
    ent = blk + 0x40
    refm = [m32(o + 0x5c, blk), m8(o + 0x60, 1), m32(blk, ent), m32(ent + 0x20, 0), m16(ent + 0x48, 0x7f00)]
    out.append((refm + [at(a8, 'I', 0), at(b0, 'I', 0)], '+0x58 entry id 0 value 0x7f00, +0xa8 = 0, +0xb0 = 0'))
    for v in (0x58, 0x59, 0x5a):
        out.append(([ver(v), at(a5, 'B', 7)] + cut(a5 + 1), f'version {v:#x}, +0xa5 byte 7, then the end'))
    for v in (0x1d, 0x1e):
        d = off_of(probe(c, [ver(v)]), o + 0xd4)
        out.append(([ver(v), at(d, 'I', 0), at(d + 4, 'H', 0), at(d + 6, 'B', 1), at(d + 7, 'B', 1), at(d + 8, 'B', 9)] + cut(d + 9),
                    f'version {v:#x}: +0xdc count byte 1 (a u16 from 0x1e), one type 1 element, then the end'))
    for v in (0x36, 0x37, 0x38):
        # record 507 has a2 0 and its +0x124 count 0: below 0x57 the count
        # is the last byte read
        end = probe(c, [ver(v)])[-1][2]
        k = end - 1 if v >= 0x37 else end
        out.append(([ver(v), at(k, 'B', 1)] + cut(k + 1), f'version {v:#x}: byte {k} (the +0x124 count from 0x37) = 1, then the end'))
    return out


def gen_dirty_fail(c, mc):
    """The recorded call with the stack below its esp (the frames it and
    its callees make) set to a non-zero pattern, and the stream ended at
    the start of each read into a stack local: locals a failed read leaves unset are
    read from that dead stack, as in the original."""
    st = ec.stream_of(int(c.meta['f'], 16), c.meta)
    room, pos = ec.stream_room(c.st, st)
    esp = c.meta['esp']
    dirty = ['mem', esp - 0x100, pattern(0x100)]
    # only the reads into stack locals (a failed one leaves the local as
    # the dead stack had it)
    ks = sorted({k for a, p, k in probe(c, [dirty]) if a != 'end' and 0 <= k < room and esp - 0x100 <= p < esp})
    out = [([dirty], 'stack below esp non-zero')]
    for k in ks:
        out.append(([dirty, ['mem', st + ec.LEN, struct.pack('<i', pos + k).hex()], ['eof']], f'stack non-zero, the stream ends at {k}'))
    return out


CASES.update({
    '007581e0-w': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_club_more, 'no_plain': 1}),
    '007581e0-s': ('club', {'pick': lambda ins: [x for x in ins if x[0] == 507], 'gen': gen_dirty_fail, 'no_plain': 1}),
    # '007a1c10-s' (the same for LEAGUE_BODY_CLUB) is held back: cases 1-5
    # differ (docs/game-heap.md 23): before the CLUB read the original's
    # three reads of 007a1c10 leave their frames where the CLUB read's
    # frame then lies; a later failed read there sees those bytes, the
    # port (its callees keep their locals in JS) sees the older dead stack
    '00752470-s': ('club', {'gen': gen_dirty_fail, 'no_plain': 1}),
    '0075c250-s': ('nation', {'pick': lambda ins: ins[1:2], 'gen': gen_dirty_fail, 'no_plain': 1}),
})


def main():
    os.makedirs(OUT, exist_ok=True)
    wt.OUTD = ft.OUTD
    want = sys.argv[1:] or sorted(CASES)
    for key in want:
        if key not in CASES:
            print(key, 'no such case set')
            continue
        f = int(key.split('-')[0], 16)
        name, kinds = CASES[key]
        try:
            r = ec.build(f, os.path.join(OUT, f'{key}.cases'), (name, kinds))
        except Exception as x:          # noqa: BLE001 - report and go on
            print(f'{key} FAILED {type(x).__name__}: {x}')
            sys.stdout.flush()
            continue
        print(key, r['cases'], 'cases', json.dumps(r['log'])[:300])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
