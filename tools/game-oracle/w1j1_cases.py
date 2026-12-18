"""W1-J1 targeted cases: one call of a J1 function, run in Unicorn from a
changed state, traced as w1j1_trace.py --trace traces the step.

The step 007aff50 runs from its pre record (as w1j1_trace.py does) until
the n-th entry to the case's function; there the run stops, the case's
patch changes memory or the stack arguments, and that one call is run
to its return with the entry and exit records of w1j1_trace.py (its
first record is the full state at the entry). The registers are those of
the original at the entry (the callee-saved ones end up in the frame, and
some ports rely on them). A case without a function patches the step's
pre state and traces the whole step.

Output copy/game-oracle/w1j1/cases/<case>.trace (+ .json with the
result); src/test/game-rules-cases.test.js checks every port on them.
Cases change numbers only: no names or text from the game.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1j1_cases.py [case ...] [--list]
"""
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1j1_trace as wt  # noqa: E402
import machine  # noqa: E402
from unicorn import UC_HOOK_CODE  # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EBP, UC_X86_REG_EBX, UC_X86_REG_ECX,  # noqa: E402
                               UC_X86_REG_EDI, UC_X86_REG_EDX, UC_X86_REG_EIP, UC_X86_REG_ESI,
                               UC_X86_REG_ESP, UC_X86_REG_FPCW)

OUT = os.path.join(wt.OUTD, 'cases')
REGS = [UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_ESI, UC_X86_REG_EDI,
        UC_X86_REG_EBP]


def w32(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<I', v & 0xffffffff))


def w16(mc, a, v):
    mc.uc.mem_write(a, struct.pack('<H', v & 0xffff))


def r32(mc, a):
    return struct.unpack('<I', mc.read(a, 4))[0]


def r16(mc, a):
    return struct.unpack('<H', mc.read(a, 2))[0]


def seq(*fs):
    return lambda mc, ecx, esp: [f(mc, ecx, esp) for f in fs]


def bit0_clear(a):
    return lambda mc, ecx, esp: w32(mc, a, r32(mc, a) & ~1)


def at_ecx(off, v, size=2):
    return lambda mc, ecx, esp: (w16 if size == 2 else w32)(mc, ecx + off, v)


def at_arg(i, off, v, size=2):
    """field off of the object stack argument i points to"""
    return lambda mc, ecx, esp: (w16 if size == 2 else w32)(mc, r32(mc, esp + 4 + 4 * i) + off, v)


def mem(a, v, size=4):
    return lambda mc, ecx, esp: (w16 if size == 2 else w32 if size == 4 else
                                 (lambda m, x, y: m.uc.mem_write(x, bytes([y & 0xff]))))(mc, a, v)


def arg(i, v):
    """stack argument i (0 = first) set to v"""
    return lambda mc, ecx, esp: w32(mc, esp + 4 + 4 * i, v)


def tr_byte(off, v):
    """byte off of the object stack argument 0 points to"""
    return lambda mc, ecx, esp: mc.uc.mem_write(r32(mc, esp + 4) + off, bytes([v & 0xff]))


def tr_rules_of(k):
    """006cb590: the TRANSFER_RULES (argument 0) takes the rule set (+0x34)
    of the k-th date in this object's list (+0x4c, buffer +0x50), so the
    dates already there for that set are emptied and their places reused"""
    def f(mc, ecx, esp):
        e = r32(mc, r32(mc, ecx + 0x50) + 4 * k)
        w32(mc, r32(mc, esp + 4) + 0x34, r32(mc, e + 0xc))
    return f


def all_rules_of_tr(mc, ecx, esp):
    """006cb590: every date in this object's list (+0x4c: buffer +0x50,
    count +0x54) belongs to the rule set of the TRANSFER_RULES (argument 0)"""
    tr, buf, n = r32(mc, esp + 4), r32(mc, ecx + 0x50), r16(mc, ecx + 0x54)
    for i in range(n if n < 0x8000 else 0):
        w32(mc, r32(mc, buf + 4 * i) + 0xc, r32(mc, tr + 0x34))


def period_year(y):
    """006cb590: every period of the TRANSFER_RULES (argument 0; +4 array,
    buffer +8, count byte +0xc) gets year y in its two dates (+2, +8): the
    dates are then made by 009773e0 in that year (008069c0)"""
    def f(mc, ecx, esp):
        tr = r32(mc, esp + 4)
        buf, n = r32(mc, tr + 8), mc.read(tr + 0xc, 1)[0]
        for i in range(n if n < 0x80 else 0):
            e = r32(mc, buf + 4 * i)
            w16(mc, e + 2, y)
            w16(mc, e + 8, y)
    return f


def tr_x28(entries):
    """006cb590: entries in the TRANSFER_RULES's +0x28 array (buffer +0x2c,
    count byte +0x30), each with the two day numbers at +6 and +0xa; the
    entries and the buffer are put on the stack 0x4000 below the entry,
    which nothing in the call reaches"""
    def f(mc, ecx, esp):
        tr = r32(mc, esp + 4)
        buf = esp - 0x4000
        for i, (a, b) in enumerate(entries):
            e = buf + 0x40 + 0x10 * i
            mc.uc.mem_write(e, bytes(0x10))
            w16(mc, e + 6, a)
            w16(mc, e + 0xa, b)
            w32(mc, buf + 4 * i, e)
        w32(mc, tr + 0x2c, buf)
        mc.uc.mem_write(tr + 0x30, bytes([len(entries)]))
    return f


def no_kind5(mc, ecx, esp):
    """the periods of this TRANSFER_RULES (+4 array: buffer +8, count byte
    +0xc) of kind 5 (+0xc) made kind 4"""
    buf, n = r32(mc, ecx + 8), mc.read(ecx + 0xc, 1)[0]
    for i in range(n if n < 0x80 else 0):
        e = r32(mc, buf + 4 * i)
        if mc.read(e + 0xc, 1)[0] == 5:
            mc.uc.mem_write(e + 0xc, bytes([4]))


def kind5_wraps(mc, ecx, esp):
    """the first kind-5 period's start (+0) set to its end (+6), so the
    window does not run forward (00808a81 taken), and no year cached"""
    buf, n = r32(mc, ecx + 8), mc.read(ecx + 0xc, 1)[0]
    for i in range(n if n < 0x80 else 0):
        e = r32(mc, buf + 4 * i)
        if mc.read(e + 0xc, 1)[0] == 5:
            w16(mc, e, r16(mc, e + 6))
            break
    w16(mc, 0x00d55740, 0)


def dirty_new(mc):
    """every block the call allocates (not calloc) is 0xcc over its whole
    capacity, so stores past the requested size show too"""
    orig = mc.alloc

    def alloc(size, fill=0, zero=False):
        p = orig(size, fill, zero)
        if not fill and not zero:
            mc.uc.mem_write(p, b'\xcc' * mc.capacity(size))
        return p
    mc.alloc = alloc


def dirty(mc, ecx, esp):
    """0xcc where the call may find memory it did not write: the block at
    ecx (when it is one), the unused part of its array buffer at +4 (count
    at +8) up to the block's capacity, and every block the call allocates
    (the oracle's allocator clears reused memory and gives fresh memory as
    zeros, so a store of 0 the port leaves out shows only on such bytes;
    the allocations reach the ports through the traced effect of
    operator new)"""
    def fill(a, n):
        if n > 0:
            mc.uc.mem_write(a, b'\xcc' * n)
    if ecx in mc.sizes:
        fill(ecx, mc.sizes[ecx])
    dirty_new(mc)


def dirty_tail(size, wide):
    """0xcc in the buffer (+4) of this array of `size`-byte elements past
    its count (+8: i16 when wide, else i8) up to the block's capacity (not
    in a block realloc gives: the port's realloc is the inline stand-in,
    which knows nothing of the fill)"""
    def f(mc, ecx, esp):
        p = r32(mc, ecx + 4)
        cnt = r16(mc, ecx + 8) if wide else mc.read(ecx + 8, 1)[0]
        if p in mc.sizes:
            cap = mc.capacity(mc.sizes[p])
            if cap > cnt * size:
                mc.uc.mem_write(p + cnt * size, b'\xcc' * (cap - cnt * size))
    return f


def old_table(bufs):
    """007412c0: a division-size table already at +0xfc (0x1c bytes, two
    arrays: buffers at +4 and +0x10), made with the oracle's allocator; with
    bufs, each array has an 8-byte buffer"""
    def f(mc, ecx, esp):
        t = mc.alloc(0x1c)
        if bufs:
            w32(mc, t + 4, mc.alloc(8))
            w32(mc, t + 0x10, mc.alloc(8))
        w32(mc, ecx + 0xfc, t)
    return f


def text_node(mc, text):
    """a shared (count 0xffff) text node, the units of the C string at
    text (exe data, read in the emulator), one unit per byte"""
    b = bytes(mc.uc.mem_read(text, 256)).split(b'\0')[0]
    units = mc.alloc(2 * len(b) + 2)
    mc.uc.mem_write(units, b''.join(bytes([c, 0]) for c in b) + b'\0\0')
    node = mc.alloc(12)
    w16(mc, node, 0xffff)
    w16(mc, node + 4, len(b))
    w32(mc, node + 8, units)
    return node


# 007306d0's first call: the first entry's name STRING (heap address at that
# call, from the step trace); the two names it tests (0073073c, 00730769)
E7306_NAME, T7306_1, T7306_2 = 0x31411ee0, 0x00c0cc7c, 0x00c0cc64


def name_is(t):
    return lambda mc, ecx, esp: w32(mc, E7306_NAME + 4, text_node(mc, t))


def arg_text(t):
    """argument 0 (a STRING) given the text at t"""
    def f(mc, ecx, esp):
        o = mc.alloc(8)
        w32(mc, o, r32(mc, 0x00eecfe8))
        w32(mc, o + 4, text_node(mc, t))
        w32(mc, esp + 4, o)
    return f


def arg_own_text(t):
    """argument 0 (a STRING) given our own ASCII text t (not the game's)"""
    def f(mc, ecx, esp):
        a = mc.alloc(len(t) + 1)
        mc.uc.mem_write(a, t.encode('ascii') + b'\0')
        arg_text(a)(mc, ecx, esp)
    return f


def sized(mc, ecx, esp):
    """007a1dc0: its array (+4 buffer, +8 i16 count of 8-byte elements)
    already as long as the resize at its start asks (the group count read
    from [[00d54ee0]] + 8)"""
    n = r16(mc, r32(mc, r32(mc, 0x00d54ee0)) + 8)
    buf = mc.alloc(8 * n)
    w32(mc, ecx + 4, buf)
    w16(mc, ecx + 8, n)


# Functions the step never calls, so the step's map does not list them,
# reached here only through a vftable (no direct call in j1.dis): 006cb590's
# list slots 3 (00450d90, set a place) and 5 (006ac030, close up) and the
# empty-place functor (006179c0). Without entry and exit records the ports'
# calls to them find no record (relay 2's b6cb590-again cases).
EXTRA = {0x00450d90, 0x006ac030, 0x006179c0}
# 006cb590's helper 00806160 is a direct call target in j1.dis, but the
# step never runs it (no record there) and the port has it inline: no
# records in the cases either, so its 009761a0 call counts as 006cb590's.
INLINE = {0x00806160}

# name: (function, n-th entry, patch(mc, ecx, esp), what it covers)
CASES = {
    # year gates (K-1, K = 2003 in the step, K+1): 00855410 pushes 8 for
    # year <= 2003, 6 for 2004, else 5; 008910e0 adds a period for year < 2003
    'y855410-2002': (0x00855410, 1, arg(0, 0x7d2), 'year gate 2003 at 00855442: K-1'),
    'y855410-2004': (0x00855410, 1, arg(0, 0x7d4), 'year gates at 00855442 (K+1) and 00855451 (K)'),
    'y855410-2005': (0x00855410, 1, arg(0, 0x7d5), 'year gate 2004 at 00855451: K+1'),
    'y8910e0-2002': (0x008910e0, 1, arg(0, 0x7d2), 'year gate 2003 at 00891167: K-1'),
    'y8910e0-2004': (0x008910e0, 1, arg(0, 0x7d4), 'year gate 2003 at 00891167: K+1'),
    # branch coverage (docs/game-heap.md 17): directions the step does not take
    'b732240-m1': (0x00732240, 1, arg(0, 0xffffffff), 'index -1: 00732249 taken'),
    'b732240-m2': (0x00732240, 1, arg(0, 0xfffffffe), 'index -2: 00732247 taken'),
    'b732240-end': (0x00732240, 1, lambda mc, ecx, esp: w32(mc, esp + 4, r32(mc, r32(mc, r32(mc, ecx + 0x64)) + 8)),
                    'index = the second part\'s count: 00732264 taken at the bound'),
    'b732240-big': (0x00732240, 1, arg(0, 0x40000000), 'index past the second part: 00732264 taken'),
    'b420d80-less': (0x00420d80, 1, lambda mc, ecx, esp: w16(mc, ecx + 6, r16(mc, r32(mc, esp + 4) + 6) - 1),
                     'year below the other: 00420d98 not taken'),
    'b975ee0-guard': (0x00975ee0, 1, bit0_clear(0x00eecc84), 'static date made: 00975ef4 not taken, atexit'),
    'b975ee0-before': (0x00975ee0, 1, seq(at_ecx(6, 1899), at_arg(0, 6, 2002)),
                       'this years before the other, across 1900 and 2000: 00975f3b taken, the forward walk'),
    'b975ee0-sameday': (0x00975ee0, 1, lambda mc, ecx, esp: (
        w16(mc, ecx + 6, r16(mc, r32(mc, esp + 4) + 6)),
        w16(mc, ecx + 4, (r16(mc, r32(mc, esp + 4) + 4) - 1) & 0xffff)),
                        'same year, earlier day: 00975f4b sets, 00975f50 not taken'),
    'b975ee0-after': (0x00975ee0, 1, seq(at_ecx(6, 2002), at_arg(0, 6, 1898)),
                      'this years after the other, back across 2000 and 1900: the backward walk, leap tests'),
    'b9762d0-guard': (0x009762d0, 1, bit0_clear(0x00eecc9c), 'static date made: 009762da not taken, atexit'),
    'b9762d0-2000': (0x009762d0, 1, seq(at_ecx(6, 2001), arg(0, 30000)), 'back 30000 days from 2001: 2000 (/400)'),
    'b9762d0-1900': (0x009762d0, 1, seq(at_ecx(6, 1950), arg(0, 30000)), 'back 30000 days from 1950: 1900 (/100)'),
    # W1-J1-4: date edges the step and the cases above leave alone
    'b975ee0-afterday': (0x00975ee0, 1, seq(at_ecx(6, 2002), at_ecx(4, 10), at_arg(0, 6, 1898), at_arg(0, 4, 200)),
                         'this year after the other, this day before the other\'s: the backward walk, day difference != 0'),
    'b975ee0-before2': (0x00975ee0, 1, seq(at_ecx(6, 2003), at_arg(0, 6, 2005), at_arg(0, 4, 100)),
                        'two years forward across 2004: the leap test of the year before'),
    'b976090-1500': (0x00976090, 1, at_ecx(6, 1500), 'a year before 1600: negative year offset'),
    'b9762d0-zero': (0x009762d0, 1, arg(0, 0), 'back 0 days: 009762d0 at the sign test with n = 0'),
    'b97bf70-i0': (0x0097bf70, 1, arg(0, 0), 'one unit: 0097bf89 not taken, 0097bd00'),
    'b97bf70-ilen': (0x0097bf70, 1, lambda mc, ecx, esp: w32(mc, esp + 4, r16(mc, r32(mc, ecx + 4) + 4)),
                     'unit index = length: 0097bf8d taken'),
    'b97bf70-empty': (0x0097bf70, 1, lambda mc, ecx, esp: w16(mc, r32(mc, ecx + 4) + 4, 0),
                      'empty text, every unit: 0097bfc3 taken'),
    'b9dcdc0-loaded': (0x009dcdc0, 1, at_ecx(0, 0x00400000, 4), 'module loaded: 009dcdc6 not taken, GetProcAddress'),
    'b9dcdc0-loaded2': (0x009dcdc0, 2, at_ecx(0, 0x00400000, 4),
                        'module loaded, a name the table does not have (the 2nd call finds none in the step): GetProcAddress'),
    'b9dcdc0-otherh': (0x009dcdc0, 1, at_ecx(0, 0x12340000, 4), 'a handle that is not the exe\'s: GetProcAddress on it'),
    'b9dcdc0-notable': (0x009dcdc0, 1, mem(0x00f918e8, 0, 2), 'empty table: 009dcde9 taken'),
    'b9dcda0-loaded': (0x009dcda0, 1, at_ecx(0, 0x00400000, 4), 'module loaded: 009dcda7 not taken, FreeLibrary'),
    'b9dcf40-notable': (0x009dcf40, 1, mem(0x00f918f4, 0, 1), 'empty table: 009dcfd3 taken'),
    'b9dd060-notable': (0x009dd060, 1, mem(0x00f918f4, 0, 1), 'empty table: 009dd09d taken, the module load'),
    'b7a6520-zero': (0x007a6520, 1, arg(0, 0), 'no entries: 007a6526 taken'),
    'b7a7110-zero': (0x007a7110, 1, arg(0, 0), 'no entries: 007a712e taken'),
    'b7a7680-clear': (0x007a7680, 1, arg(1, 1), 'clear the new tail: 007a76d8 not taken'),
    'b7a7680-same': (0x007a7680, 1, lambda mc, ecx, esp: (w32(mc, esp + 8, 1), w32(mc, esp + 4, mc.read(ecx + 8, 1)[0])),
                     'clear, size unchanged: 007a76e0 taken'),
    'b7a7be0-clear': (0x007a7be0, 1, arg(1, 1), 'clear the new tail: 007a7c38 not taken'),
    'b7a7be0-same': (0x007a7be0, 1, lambda mc, ecx, esp: (w32(mc, esp + 8, 1), w32(mc, esp + 4, r16(mc, ecx + 8))),
                     'clear, size unchanged: 007a7c40 taken'),
    'b7a7680-zero': (0x007a7680, 1, arg(0, 0), 'size 0: realloc frees and returns 0, 007a76a7 not taken, 007a76b2 taken'),
    'b7a7be0-zero': (0x007a7be0, 1, arg(0, 0), 'size 0: realloc frees and returns 0, 007a7c08 not taken, 007a7c12 taken'),
    'b7a1ee0-hi0': (0x007a1ee0, 1, arg(3, 0), 'maximum 0: 007a1f62 not taken'),
    'b7a1ee0-hibig': (0x007a1ee0, 1, arg(3, 0x7fff), 'maximum 0x7fff: 007a1f62 not taken, under it'),
    'b7a1ee0-nocomp': (0x007a1ee0, 1, seq(arg(0, 0x7ffffff0)), 'no such comp: 007a1f19 taken'),
    'b7a1ee0-nonat': (0x007a1ee0, 1, seq(arg(0, 0x13dbb8), arg(1, 0x7ffffff0)),
                      'the nation form (id 13dbb8) with no such nation: 007a1f33 taken'),
    'b979980-c5': (0x00979980, 1, arg(0, 0xc5), 'a unit in c0-dd: 0097998f not taken, the table'),
    'b979980-d7': (0x00979980, 1, arg(0, 0xd7), 'unit d7 (left alone by the table)'),
    'b979980-dd': (0x00979980, 1, arg(0, 0xdd), 'unit dd, the last of the table'),
    'b979980-de': (0x00979980, 1, arg(0, 0xde), 'unit de, past the table'),
    'b7cee40-2000': (0x007cee40, 1, arg(1, 2000), 'window of 2000 (leap, /400)'),
    'b7cee40-2001': (0x007cee40, 1, arg(1, 2001), 'window of 2001'),
    'b7cee40-2004': (0x007cee40, 1, arg(1, 2004), 'window of 2004 (leap)'),
    'b7cee40-2021': (0x007cee40, 1, arg(1, 2021), 'window of 2021 (2020 leap, began on a Wednesday)'),
    'b7cee40-1993': (0x007cee40, 1, arg(1, 1993), 'window of 1993 (1992 leap, began on a Wednesday)'),
    'b7cee40-1900': (0x007cee40, 1, arg(1, 1900), 'window of 1900 (/100)'),
    'b8088a0-cached': (0x008088a0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, r32(mc, esp + 8)),
                       'the window of this year cached: 0080894e taken'),
    'b8089d0-cached': (0x008089d0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, r32(mc, esp + 8)),
                       'the window of this year cached: 00808a8a taken'),
    'b8088a0-noperiod': (0x008088a0, 1, lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0xc, b'\0'),
                         'no periods: 008088ea taken'),
    'b8089d0-noperiod': (0x008089d0, 1, lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0xc, b'\0'),
                         'no periods: 00808a1e taken'),
    'b7a67b0-nomodule': (0x007a67b0, 1, mem(0x00f918f4, 0, 1), 'no code table: 009dcf40 fails, 007a688d taken'),
    'b7a67b0-nofunc': (0x007a67b0, 1, mem(0x00f918e8, 0, 2), 'no function table: 007a6020 finds none, 007a68a6 taken'),
    'bstep-notable': (None, 0, mem(0x00f918f4, 0, 1), 'the whole step, no code table: 007b0245 taken'),
    'bstep-again': (None, 0, arg(0, 1), 'the whole step with its flag set: 007b0226 not taken'),
    'bstep-noflag': (None, 0, arg(0, 0), 'the whole step with its flag clear: 007b0226 taken'),
    # W1-J1-4: the step's own open directions
    'bstep-nofixed': (None, 0, lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0x14, b'\0'),
                      'no fixed groups to set up (+0x14 = 0): 007b01d5 taken'),
    'bstep-nofunc': (None, 0, mem(0x00f918e8, 0, 2),
                     'the whole step, no function table: 007a67b0 fails for each nation, 007b0287 / 007b028b not taken'),
    # 007a6960 looks for (code) + the suffix at 00c1ee5c; copying the
    # settings suffix (00c1ee34, 13 bytes and its 0; the other is 27 long)
    # over it in the emulator makes it find each nation's settings function
    'bstep-seeding': (None, 0, lambda mc, ecx, esp: mc.uc.mem_write(0x00c1ee5c, bytes(mc.read(0x00c1ee34, 14))),
                      'the whole step, 007a6960 finds a function: 007b02db not taken'),
    'g879750-9': (0x00879750, 1, mem(0x00d24740, 9, 2), 'gate on the word at 00d24740 (11 in the exe) = 9: 00879750 at 008797fb (> 10)'),
    'g879750-10': (0x00879750, 1, mem(0x00d24740, 10, 2), 'gate on the word at 00d24740 (11 in the exe) = 10: 00879750 at 008797fb (> 10)'),
    'g879750-12': (0x00879750, 1, mem(0x00d24740, 12, 2), 'gate on the word at 00d24740 (11 in the exe) = 12: 00879750 at 008797fb (> 10)'),
    'g87ba90-9': (0x0087ba90, 1, mem(0x00d24740, 9, 2), 'gate on the word at 00d24740 (11 in the exe) = 9: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g87ba90-10': (0x0087ba90, 1, mem(0x00d24740, 10, 2), 'gate on the word at 00d24740 (11 in the exe) = 10: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g87ba90-12': (0x0087ba90, 1, mem(0x00d24740, 12, 2), 'gate on the word at 00d24740 (11 in the exe) = 12: 0087ba90 at 0087bb1e / 0087bb53 / 0087bba2 (<= 10)'),
    'g8636c0-7': (0x008636c0, 1, mem(0x00d24744, 7, 2), 'gate on the word at 00d24744 (11 in the exe) = 7: 008636c0 at 0086372c (>= 8)'),
    'g8636c0-8': (0x008636c0, 1, mem(0x00d24744, 8, 2), 'gate on the word at 00d24744 (11 in the exe) = 8: 008636c0 at 0086372c (>= 8)'),
    'g8636c0-9': (0x008636c0, 1, mem(0x00d24744, 9, 2), 'gate on the word at 00d24744 (11 in the exe) = 9: 008636c0 at 0086372c (>= 8)'),
    'g867d30-5': (0x00867d30, 1, mem(0x00d24744, 5, 2), 'gate on the word at 00d24744 (11 in the exe) = 5: 00867d30 at 00867d97 (6)'),
    'g867d30-6': (0x00867d30, 1, mem(0x00d24744, 6, 2), 'gate on the word at 00d24744 (11 in the exe) = 6: 00867d30 at 00867d97 (6)'),
    'g867d30-7': (0x00867d30, 1, mem(0x00d24744, 7, 2), 'gate on the word at 00d24744 (11 in the exe) = 7: 00867d30 at 00867d97 (6)'),
    'b8409b0-leap': (0x008409b0, 1, mem(0x00d54f9e, 2004, 2), 'current year 2004 (leap): 00840a22 not taken'),
    'b7a6960-nofunc': (0x007a6960, 1, mem(0x00f918e8, 0, 2), 'no function table: 007a696c not taken'),
    'b7306d0-f1': (0x007306d0, 1, arg(1, 1), 'flags 1: 007307ad / 007307ca branches'),
    'b7306d0-f2': (0x007306d0, 1, arg(1, 2), 'flags 2: 007307ad / 007307ca branches'),
    'b7306d0-f3': (0x007306d0, 1, arg(1, 3), 'flags 3: 007307ad / 007307ca branches'),
    # 006cb590's paths the step does not take (docs/game-heap.md 22)
    'b6cb590-again9': (0x006cb590, 9, tr_rules_of(1),
                       'the dates of the second entry are this rule set\'s: emptied, then reused'),
    'b6cb590-x28': (0x006cb590, 1, tr_x28([(0x10, 0x2000), (0xff00, 0x150)]),
                    'two entries in the +0x28 array: the 00806160 dates'),
    'b6cb590-x28again': (0x006cb590, 9, seq(tr_rules_of(1), tr_x28([(0x10, 0x2000), (0x40, 0x150)])),
                         'the +0x28 dates reusing emptied places'),
    'b6cb590-jan': (0x006cb590, 1, mem(0x00d54f9c, 0, 2), 'today 1 January: dates in the last year of the range'),
    'b6cb590-jan28': (0x006cb590, 9, seq(mem(0x00d54f9c, 0, 2), tr_rules_of(1),
                                         tr_x28([(0x100, 0x1c0), (0x180, 0x200)])),
                      'today 1 January, +0x28 dates in the last year, reused places'),
    'b6cb590-noper': (0x006cb590, 1, tr_byte(0xc, 0), 'no periods: 006cb698 taken'),
    # call 10 is the first whose TRANSFER_RULES has periods of other kinds
    # than 5 while the list already holds dates (calls 7 and 8)
    'b6cb590-again10': (0x006cb590, 10, tr_rules_of(0), 'period dates reusing emptied places'),
    'b6cb590-jan10': (0x006cb590, 10, seq(mem(0x00d54f9c, 0, 2), tr_rules_of(0)),
                      'today 1 January: period dates in the last year of the range, reused places'),
    'b6cb590-far': (0x006cb590, 10, seq(tr_rules_of(0), period_year(0x7d6)),
                    'period dates in 2006, past the range: 006cb783 taken'),
    'b6cb590-allgone': (0x006cb590, 9, all_rules_of_tr, 'every date emptied, none added: 006cba47 not taken'),
    'b6cb590-one': (0x006cb590, 9, seq(tr_byte(0xc, 0), at_ecx(0x54, 1)),
                    'one date in the list, no periods: no sort (006cba14 taken)'),
    'b6cb590-y0': (0x006cb590, 1, mem(0x00d54f9e, 0, 2), 'current year 0: the year loop is skipped'),
    'b8b7ea0-none': (0x008b7ea0, 1, arg(0, 0xffffffff), 'id -1: no look-up, 008b7ee2 taken'),
    'b863b40-none': (0x00863b40, 1, lambda mc, ecx, esp: w32(mc, r32(mc, r32(mc, 0x00d54f2c)) + 8, 0),
                     'no records: 00863b94 taken'),
    'b863b40-past': (0x00863b40, 1, lambda mc, ecx, esp: w32(mc, r32(mc, r32(mc, 0x00d54f2c)) + 8,
                                                         r32(mc, r32(mc, r32(mc, 0x00d54f2c)) + 8) + 1),
                     'one index past the records: 00732240 gives 0, 00863baf taken'),
    # the comps (heap addresses at that call, from the step trace) of the first
    # three records 00863b40 looks at take the three ids it replaces
    'b863b40-ids': (0x00863b40, 1, seq(mem(0x313f7cb0 + 4, 0xe38c9), mem(0x313eecc0 + 4, 0xe38cb),
                                       mem(0x313eec58 + 4, 0xe38cc)),
                    'comps e38c9 / e38cb / e38cc: 00863bc2, 00863bd1 taken, 00863be0 not'),
    'b7306d0-empty': (0x007306d0, 1, lambda mc, ecx, esp: w32(mc, r32(mc, r32(mc, ecx + 0x28)) + 8, 0),
                      'no entries: 00730706 taken, 007307fe sets'),
    'b7306d0-absent': (0x007306d0, 1, arg(0, 0x00eecfe8),
                       'the empty name (the STRING at 00eecfe8): found further on (the 8th entry)'),
    'b7a1dc0-none': (0x007a1dc0, 1, lambda mc, ecx, esp: w32(mc, r32(mc, r32(mc, 0x00d54f2c)) + 8, 0),
                     'no records: 007a1e48 taken'),
    'b404230-nobase': (0x00404230, 1, lambda mc, ecx, esp: w32(mc, r32(mc, ecx) + 4, 0),
                       'comp index without its array: no bsearch, 004042eb taken'),
    'b9dcf40-absent': (0x009dcf40, 1, arg(0, 0x00eecfe8), 'the empty name, in no table entry: 009dd001 not taken'),
    'b9dcf40-loaded': (0x009dcf40, 1, at_ecx(0, 0x00400000, 4), 'a module handle already there: freed, 009dcfaa not taken'),
    'b9dd060-absent': (0x009dd060, 1, arg(0, 0x00eecfe8), 'the empty name, in no table entry: 009dd0cc not taken'),
    # the b*-zero cases above reach realloc(0, 0) (no buffer yet: a new
    # block); these calls already have a buffer, so realloc frees it and gives 0
    'b7a7680-zero5': (0x007a7680, 5, arg(0, 0), 'size 0 with a buffer: realloc gives 0, 007a76a7 not taken, 007a76b2 taken'),
    'b7a7be0-zero2': (0x007a7be0, 2, arg(0, 0), 'size 0 with a buffer: realloc gives 0, 007a7c08 not taken, 007a7c12 taken'),
    'b7a67b0-type3': (0x007a67b0, 1, seq(at_ecx(0xc, 0, 4), at_ecx(0x10, 0, 4),
                                         lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0x2d, bytes([3]))),
                      'no nation, no comp, group type 3: no code given, 007a6870 taken'),
    # dirty memory: stores of 0 into new blocks (docs/game-heap.md 22)
    # W1-J1-4: only the new blocks dirty (d8209a0 etc. with the parent
    # object filled too faulted in Unicorn: the parent is read first)
    'dn8209a0': (0x008209a0, 1, lambda mc, ecx, esp: dirty_new(mc), 'new blocks dirty'),
    'dn820a40': (0x00820a40, 1, lambda mc, ecx, esp: dirty_new(mc), 'new blocks dirty'),
    'dn820ae0': (0x00820ae0, 1, lambda mc, ecx, esp: dirty_new(mc), 'new blocks dirty'),
    'd7a8dc0': (0x007a8dc0, 1, dirty, 'the object and new blocks dirty'),
    'd7aa020': (0x007aa020, 1, dirty, 'the object and new blocks dirty'),
    'd7fe700': (0x007fe700, 1, dirty, 'new blocks dirty'),
    'd6cb590': (0x006cb590, 10, dirty, 'new dates dirty'),
    'd7a7680': (0x007a7680, 6, seq(arg(1, 1), dirty_tail(6, False)), 'clear, the buffer past the count dirty'),
    'd7a7be0': (0x007a7be0, 2, seq(arg(1, 1), dirty_tail(12, True)), 'clear, the buffer past the count dirty'),
    'b7412c0-old': (0x007412c0, 1, old_table(True), 'a table there already, both arrays with buffers: freed'),
    'b7412c0-oldempty': (0x007412c0, 1, old_table(False), 'a table there already, no buffers: 007412e4 / 007412fe taken'),
    # the comp of the records 007a1dc0 looks at (heap address at that call,
    # from the step trace) gets a group index (+8) past / below the table
    'b7a1dc0-big': (0x007a1dc0, 1, mem(0x313f7cb0 + 8, 0x7fff), 'index past the table: 004c70d0 gives 0, 007a1e9c taken'),
    'b7a1dc0-neg': (0x007a1dc0, 1, mem(0x313f7cb0 + 8, 0xffff), 'index -1: 004c70d8 taken'),
    'b7fce00-one': (0x007fce00, 1,
                    lambda mc, ecx, esp: w32(mc, r32(mc, esp + 4), mc.alloc(0x18)),
                    'an element in the slot: 007fce09 not taken (007fcd60, free)'),
    'b97bba0-empty': (0x0097bba0, 1,
                      lambda mc, ecx, esp: (w32(mc, ecx + 4, r32(mc, 0x00eecfe8 + 4)),
                                            w32(mc, esp + 8, 0x00eecfe8)),
                      'empty + empty (the shared empty node): 0097bc4e taken'),
    'b979980-c0': (0x00979980, 1, arg(0, 0xc0), 'unit 0xc0, the first capital: +0x20'),
    'b979980-bf': (0x00979980, 1, arg(0, 0xbf), 'unit 0xbf, just below: towlower'),
    'b7a6520-n7f': (0x007a6520, 1, arg(0, 0x7f), 'n = 0x7f: 127 entries'),
    'b7a7110-n1': (0x007a7110, 1, arg(0, 1), 'n = 1: one entry'),
    'b7a7110-n1e': (0x007a7110, 1, seq(arg(0, 1), lambda mc, ecx, esp: mc.uc.mem_write(ecx + 0x3c, b'\0')),
                    'n = 1 on an array that has none (count byte 0): one entry added'),
    'b7a7110-n7f': (0x007a7110, 1, arg(0, 0x7f), 'n = 0x7f: 127 entries'),
    'd7aa020-ones': (0x007aa020, 1,
                     lambda mc, ecx, esp: mc.uc.mem_write(ecx - 0x40, b'\x01' * (0x40 + mc.sizes.get(ecx, 0x54))),
                     'the object and the 0x40 bytes below it all 1'),
    'b7306d0-t1': (0x007306d0, 1, name_is(T7306_1), 'the first entry named as the first test: 00730767 not taken'),
    'b7306d0-t1t2': (0x007306d0, 1, seq(name_is(T7306_1), arg_text(T7306_2)),
                     'and the name asked for is the second: 0073079b not taken'),
    'b7306d0-none': (0x007306d0, 1, arg_own_text('w1j1 no such name'),
                     'a name no entry has: the loop runs out, 007307ef and 007307fe not taken / clear'),
    'b7a1dc0-sized': (0x007a1dc0, 1, sized, 'the array already long enough: 0072f52f not taken (no growth)'),
    'b8089d0-cached1': (0x008089d0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, r32(mc, esp + 8) + 1),
                        'year + 1 cached: 00808a8a taken'),
    'b8089d0-cached0': (0x008089d0, 1, lambda mc, ecx, esp: w16(mc, 0x00d55740, 0),
                        'no year cached: 00808aa5 not taken'),
    'b7a67b0-none': (0x007a67b0, 1, lambda mc, ecx, esp: (w32(mc, ecx + 0xc, 0), w32(mc, ecx + 0x10, 0)),
                     'neither comp (+0xc) nor nation (+0x10): 007a6932 taken'),
    'b8088a0-nokind5': (0x008088a0, 1, no_kind5, 'periods but none of kind 5: 00808910 not taken'),
    'b8089d0-wrap': (0x008089d0, 1, kind5_wraps, 'kind-5 period start = end, no year cached: 00808aa5 not taken'),
    'b8089d0-nokind5': (0x008089d0, 1, no_kind5, 'periods but none of kind 5: 00808a47 not taken'),
}


def j1_callees():
    """every direct call target in the J1 functions' code (copy/game-oracle/w1j1/j1.dis):
    a case can reach callees the step never runs (map.json lists only those it runs),
    and they need entry and exit records of their own"""
    import re
    out = set()
    for line in open(os.path.join(wt.OUTD, 'j1.dis')):
        m = re.search(r'\bcall\s+0x([0-9a-f]+)', line)
        if m:
            out.add(int(m.group(1), 16))
    return out


def run_to(fn, nth):
    """The machine stopped at the n-th entry to fn in the step, and the
    registers there."""
    k = wt.step_pre('222')
    pre = wt.load_pre('222', k)
    meta = pre['meta']
    mc = wt.to_vm(pre)
    uc = mc.uc
    callee, ecx, esp = int(meta['callee'], 16), meta['ecx'], meta['esp'] - 4
    if fn is None:
        return mc, None, (callee, ecx, esp)
    seen = [0]
    hit = []

    def on(uc_, addr, size, _):
        seen[0] += 1
        if seen[0] == nth and not hit:
            hit.append([uc.reg_read(r) for r in REGS] + [uc.reg_read(UC_X86_REG_ESP)])
            uc.emu_stop()

    h = uc.hook_add(UC_HOOK_CODE, on, begin=fn, end=fn)
    uc.ctl_flush_tb()
    uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
    for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_EDX):
        uc.reg_write(reg, 0)
    uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.reg_write(UC_X86_REG_FPCW, 0x027f)
    uc.reg_write(UC_X86_REG_ESP, esp)
    pc = callee
    while not hit:
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL and not hit:
            raise RuntimeError(f'{fn:08x} entered {seen[0]} times, not {nth}')
    uc.hook_del(h)
    uc.ctl_flush_tb()
    return mc, hit[0], (fn, hit[0][2], hit[0][7])


def run_case(name):
    fn, nth, patch, what = CASES[name]
    t0 = time.time()
    mc, regs, (callee, ecx, esp) = run_to(fn, nth)
    patch(mc, ecx, esp)
    mp = json.load(open(os.path.join(wt.OUTD, 'map.json')))
    funcs = ({int(a, 16) for a in mp['functions']} | wt.j1_functions() | j1_callees() | EXTRA) - INLINE
    j1 = wt.j1_functions()
    os.makedirs(OUT, exist_ok=True)
    tr = wt.Tracer(mc, os.path.join(OUT, f'{name}.trace'), esp)
    hk = wt.Hooks(mc, tr, funcs, j1)
    uc = mc.uc
    # the branch directions this call takes (w1j1_cov.py's points)
    import w1j1_cov
    pts, _ = w1j1_cov.branch_points(mc)
    taken = {}

    def on_branch(uc_, addr, size, _):
        fn_, m, cc, op = pts[addr]
        t = w1j1_cov.cond(cc, uc.reg_read(w1j1_cov.UC_X86_REG_EFLAGS), uc.reg_read(UC_X86_REG_ECX))
        taken.setdefault(addr, [0, 0])[0 if t else 1] += 1

    for a_ in sorted(pts):
        uc.hook_add(UC_HOOK_CODE, on_branch, begin=a_, end=a_)
    uc.ctl_flush_tb()
    # the original's registers at the entry; the return address becomes
    # the sentinel (the call is run alone)
    uc.mem_write(esp, struct.pack('<I', machine.SENTINEL))
    if regs:
        for r, v in zip(REGS, regs):
            uc.reg_write(r, v)
    else:
        for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_EDX):
            uc.reg_write(reg, 0)
        uc.reg_write(UC_X86_REG_ECX, ecx)
    uc.reg_write(UC_X86_REG_ESP, esp)
    pc = callee
    while True:
        mc.fault = None
        uc.emu_start(pc, machine.SENTINEL, count=1_000_000_000)
        if mc.fault:
            raise RuntimeError(mc.fault)
        pc = uc.reg_read(UC_X86_REG_EIP)
        if pc == machine.SENTINEL:
            break
    tr.close()
    res = hk.result({'case': name, 'what': what, 'function': f'{callee:08x}', 'nth': nth})
    res.update(eax=uc.reg_read(UC_X86_REG_EAX), seconds=round(time.time() - t0, 1),
               branches={f'{a_:08x}': v for a_, v in sorted(taken.items())})
    json.dump(res, open(os.path.join(OUT, f'{name}.json'), 'w'), indent=1)
    print(name, json.dumps({k: v for k, v in res.items() if k not in ('calls', 'calls_made', 'branches',
                                                                       'skipped_no_ret_hook')}))
    return res


def main():
    names = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--list' in sys.argv:
        for k, v in CASES.items():
            print(k, f'{v[0]:08x}' if v[0] else 'step', v[1], v[3])
        return
    bad = []
    for n in names or list(CASES):
        try:
            run_case(n)
        except Exception as e:      # noqa: BLE001 - one case's input may make the original fault
            bad.append(n)
            print(n, 'FAILED', repr(e)[:200])
    if bad:
        print('failed cases', bad)


if __name__ == '__main__':
    main()
