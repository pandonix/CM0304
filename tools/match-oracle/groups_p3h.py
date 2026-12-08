"""P3-H fixture groups: the STRING allocation side on cm0304.exe 4.1.5
(the constructor 0097cd70, text nodes, the text pools behind them).

World: a real match snapshot (groups_p3e.Snap4d before a 0096cb00 sample)
with the game's real pools, plus a scratch block: STRING objects, fake
nodes, a long run of non-zero bytes to construct from, and unit buffers.

  * m4-p3h-ctor / -ctor-b: construct and destroy sequences (end to end),
    lengths 0, 1, the small-pool edge (0x7ff / 0x800 / 0x801), exe strings,
    "-", forced node-pool refills, a new node pool, small pools filling up
    so texts move to the block pools.
  * m4-p3h-big: long texts (0xfff0 .. 0x10010 units, past the u16 size).
  * the others call one function directly on generated inputs.

  groups_p3h.py cover all|<fn415>[,...] [all|<group>[,...]] [n]   branch coverage

Functions are named by their 4.1.0 partner when the address map pairs it
with the 4.1.5 function, else by the 4.1.5 address mapped to itself.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine                                        # noqa: E402
import oracle_lib                                     # noqa: E402
import groups_p2l as L                                # noqa: E402
import groups_p3e as E                                # noqa: E402

SMALL, LARGE, POOLS, NODES = 0x00d4bd14, 0x00d4bd18, 0x00d4bd1c, 0x00d4bd20
POOL_COUNT, EMPTY, DASH = 0x00f8e6ac, 0x00eedc64, 0x00eedc54
VT_STRING, VT_BLOCK, VT_MANAGER = 0x00c45cd4, 0x00c4ca14, 0x00c4c9e8

# 4.1.5 -> 4.1.0 partner (the same place in the 4.1.0 STRING, 8-bit text);
# None: no 4.1.0 function (or the map pairs the partner elsewhere).
P3H = {
    0x0097cd70: 0x0096f310, 0x0097abc0: 0x0096d8a0, 0x0097cbb0: 0x0096f1d0, 0x0097ab00: 0x0096d800,
    0x0097b4b0: 0x0096df40, 0x004b1710: 0x004b1230, 0x00480da0: 0x00480bc0, 0x009be490: 0x009afbe0,
    0x009be450: 0x009afba0, 0x0071d320: 0x00717cb0, 0x00480ac0: 0x004808e0, 0x009be430: None,
    0x00401050: 0x00401060, 0x0047aff0: 0x0047abf0, 0x0047b040: 0x0047ac40, 0x009797b0: None,
    0x0047a710: 0x0047ab00, 0x009c5710: 0x009b6d50, 0x009c6220: 0x009b7130, 0x009c6560: 0x009b74b0,
    0x009c5f40: 0x009b6de0, 0x009c6410: 0x009b7340, 0x009c63a0: 0x009b72b0, 0x009c5440: 0x009b6bc0,
    0x009c6530: 0x009b7480, 0x00874dc0: 0x005ab410, 0x009c58d0: 0x009b6ef0, 0x009c68d0: 0x009b7630,
    0x009c60e0: 0x009b6ff0, 0x009c6690: 0x009b75c0, 0x009c62b0: 0x009b71b0, 0x009c6340: 0x009b7240,
    0x009c62c0: 0x009b71c0, 0x009c68a0: 0x009b7600, 0x009c5630: 0x009b6cf0, 0x0097a6f0: 0x0096d400,
    0x00979f90: 0x0096cd30,
}
_KIND = {
    0x0097cd70: 'u32', 0x0097abc0: 'u32', 0x0097cbb0: None, 0x0097ab00: 'u32', 0x0097b4b0: 'u32',
    0x004b1710: 'u32', 0x00480da0: 'u32', 0x009be490: 'u32', 0x009be450: None, 0x0071d320: 'u32',
    0x00480ac0: 'u32', 0x009be430: None, 0x00401050: 'u32', 0x0047aff0: 'u32', 0x0047b040: None,
    0x009797b0: None, 0x0047a710: None, 0x009c5710: 'u32', 0x009c6220: 'u32', 0x009c6560: 'u32',
    0x009c5f40: 'u32', 0x009c6410: 'u32', 0x009c63a0: 'u32', 0x009c5440: None, 0x009c6530: None,
    0x00874dc0: None, 0x009c58d0: None, 0x009c68d0: None, 0x009c60e0: None, 0x009c6690: None,
    0x009c62b0: 'u8', 0x009c6340: None, 0x009c62c0: None, 0x009c68a0: 'u32', 0x009c5630: None,
    0x0097a6f0: 'u32', 0x00979f90: 'u32',
}
DTOR = 0x0097acb0                                     # P3-E's port (string-pool.js)


# The 4.1.0 partners the address map pairs with these 4.1.5 functions; the
# others are named by their own 4.1.5 address (no 4.1.0 function at it is
# called by any group; 4.1.0 0x009c6220 is mapped elsewhere and is
# overridden while this stream's groups run).
PAIRED = {0x0097cd70, 0x0097abc0, 0x0097cbb0, 0x0097ab00, 0x0097b4b0, 0x004b1710, 0x00480da0,
          0x009be490, 0x009be450, 0x0071d320, 0x00401050, 0x0047aff0, 0x00874dc0, 0x009c58d0,
          0x00480ac0, 0x0097a6f0, 0x00979f90}


def _key(a5):
    """The name a 4.1.5 function is called by (see above)."""
    if a5 in PAIRED:
        return P3H[a5]
    m = oracle_lib._MAP
    if a5 == 0x009c6220:
        m[a5] = a5
    m.setdefault(a5, a5)
    return a5


def F(a5):
    if a5 == DTOR:
        return E.F(DTOR)
    return _key(a5)


RETURNS = {(P3H[a] if a in PAIRED else a): k for a, k in _KIND.items() if a != 0x009c6220}
RETURNS[E.P3E[DTOR]] = None


class _Returns(dict):
    # 0x009c6220 stays out of the listed keys (trace_match.returns maps every
    # key through the address map, where it names another function)
    def __missing__(self, k):
        if k == 0x009c6220:
            return 'u32'
        raise KeyError(k)


RETURNS = _Returns(RETURNS)


# The CRT realloc stand-in copies the old block from Python, which the
# Recorder's write hook does not see: in this stream's cases the pages it
# writes are marked dirty by hand (the Recorder of the running case is on
# the machine as p3h_rec; other groups' machines do not have one).
_REALLOC = machine.CRT['realloc']


def _realloc_seen(mc, p, n, *rest):
    q = _REALLOC(mc, p, n, *rest)
    rec = getattr(mc, 'p3h_rec', None)
    k = min(mc.sizes.get(p, 0), n) if p else 0
    if rec is not None and k:
        for page in range(q >> 12, ((q + k - 1) >> 12) + 1):
            rec.dirty.add(page)
    return q


machine.CRT['realloc'] = _realloc_seen


# -- the world ---------------------------------------------------------------------

STR, NODE, TEXT, UNITS = 0x0, 0x800, 0x2000, 0x16000          # scratch offsets
TEXT_LEN, UNITS_LEN, SCRATCH = 0x12000, 0x20000, 0x36000


class SnapH(E.snap(0x0096cb00, 0)):
    def build(self):
        super().build()
        mc, r = self.mc, self.rng
        self.s = s = mc.alloc(SCRATCH)
        mc.write(s + TEXT, bytes(b % 255 + 1 for b in r.randbytes(TEXT_LEN)))
        mc.write(s + UNITS, r.randbytes(UNITS_LEN))
        # exe strings the engine constructs from (0096cb00, 009712b0)
        self.exe_texts = [0xc45208, 0xc451f0, 0xc451d0, 0xc451b8, 0xc451a0, 0xc45188, 0xc45170,
                          0xc45164, 0xc4514c, 0xc45138]


class SnapHb(SnapH):
    """The same on the world before a 0096af40 sample."""
    FN, K = 0x0096af40, 3


def pool(mc, i):
    return mc.u32(mc.u32(POOLS) + 4 * i)


class Scratch:
    """Hands out scratch addresses within one case."""
    def __init__(self, rec):
        self.rec, self.mc, self.s = rec, rec.mc, rec.w.s
        rec.mc.p3h_rec = rec
        self.str = self.s + STR
        self.node = self.s + NODE
        self.text = self.s + TEXT
        self.units = self.s + UNITS

    def string(self):
        a = self.str
        self.str += 0xc
        return a

    def fresh_node(self):
        a = self.node
        self.node += 0x14
        return a

    def chars(self, r, n):
        """n non-zero bytes then a 0 (n < TEXT_LEN)."""
        if self.text + n + 1 > self.s + TEXT + TEXT_LEN:
            self.text = self.s + TEXT
        a = self.text
        self.rec.i8(a + n, 0)
        self.text += n + 1 + r.randint(0, 3)
        return a

    def unit_buf(self, n):
        if self.units + n > self.s + UNITS + UNITS_LEN:
            self.units = self.s + UNITS
        a = self.units
        self.units += n
        return a


def edge(r, *vals):
    return r.choice(vals) + r.choice([-1, 0, 0, 1])


def text_len(r):
    k = r.random()
    if k < 0.12:
        return 0
    if k < 0.24:
        return r.choice([1, 2])
    if k < 0.4:
        return edge(r, 0x7ff, 0x800)
    if k < 0.5:
        return r.randint(0x700, 0x900)
    if k < 0.9:
        return r.randint(3, 40)
    return r.randint(41, 0x7fe)


# -- end to end: construct, then destroy ---------------------------------------------------

def tune_blocks(rec, r):
    """Small blocks in the overflow managers (pool 3, then pool 2), so a few
    moved texts fill them."""
    mc = rec.mc
    p3, p2 = pool(mc, 3), pool(mc, 2)
    rec.i32(p3 + 0x20, r.choice([0x900, 0xa00, 0xc00, 0x1000, r.randint(0x880, 0x2000)]))
    rec.i32(p3 + 0x18, r.choice([0, 1, 2, 2]))
    rec.i32(p3 + 0x1c, r.choice([1, 2, 2, 3]))
    rec.i32(p2 + 0x20, r.choice([0x900, 0x1000, r.randint(0x880, 0x3000)]))
    rec.i32(p2 + 0x18, r.choice([0, 1, 1]))
    if r.random() < 0.3:
        rec.i32(p2 + 0x1c, r.choice([1, 2]))
        rec.i32(p2 + 0x24, 0)


def pool_list(mc, p):
    out, n = [], mc.u32(p + 4)
    while n and len(out) < 64:
        out.append(n)
        n = mc.u32(n + 0xc)
    return out


def gen_ctor(rec, r, big=False):
    mc, w = rec.mc, rec.w
    sc = Scratch(rec)
    calls = []
    p4 = pool(mc, 4)
    fp = mc.u32(NODES)
    new_pool = False
    if r.random() < 0.12:
        rec.i32(fp + 0x18, 0)                         # free list empty: a block of nodes is added
        if r.random() < 0.5:
            rec.i32(fp + 0xc, mc.u32(fp + 8))         # ... and the block array is full
    elif r.random() < 0.04:
        rec.i32(NODES, 0)                             # no node pool yet
        new_pool = True
    e = mc.u32(EMPTY)
    if r.random() < 0.1:
        rec.i16(e, r.choice([0xfffe, 0xffff, 0x7fff]))
    dash = False
    if r.random() < 0.3:
        dash = True
        rec.i32(DASH, VT_STRING)
        rec.i32(DASH + 4, e)
        rec.i32(DASH + 8, 0)
    if r.random() < 0.6:
        tune_blocks(rec, r)
    free = mc.i32(p4 + 0x501c)
    if r.random() < 0.3 and free > 1:
        # fewer free slots: occupy some with nodes of their own
        for _ in range(r.randint(1, free - 1)):
            slot = next(p4 + 0x10 + 0x1002 * k for k in range(5) if mc.u8(p4 + 0x10 + 0x1002 * k) == 0)
            rec.i8(slot, 1)
            n = sc.fresh_node()
            rec.put(n, bytes(0x14))
            rec.i16(n, 1)
            rec.i16(n + 6, 0x800)
            rec.i32(n + 8, slot + 2)
            link_node(rec, p4, n)
            rec.i32(p4 + 0x501c, mc.i32(p4 + 0x501c) - 1)
        free = mc.i32(p4 + 0x501c)
    # pool 4's list as the case goes (None: a node that is not a case STRING's)
    lst = [None] * len(pool_list(mc, p4))
    alive, moved = [], set()
    ops = r.randint(1, 4) if big else r.randint(1, 12)
    for _ in range(ops):
        if alive and not new_pool and r.random() < 0.35:
            s = r.choice(alive)
            if s in moved:
                continue
            alive.remove(s)
            calls.append((F(DTOR), s, []))
            if s in lst:
                lst.remove(s)
                free += 1
            continue
        s = sc.string()
        rec.put(s, bytes(r.getrandbits(8) for _ in range(12)))
        k = r.random()
        if big:
            n = r.choice([edge(r, 0xffff, 0x10000), r.randint(0xfff0, 0x10010), r.randint(0x900, 0x4000)])
            text = sc.chars(r, n)
        elif k < 0.12:
            text = r.choice(w.exe_texts)
            n = len(mc.read(text, 64).split(b'\0')[0])
        elif k < 0.2 and dash:
            text = sc.chars(r, 1)
            rec.i8(text, 0x2d)
            n = 0                                     # shares the "-" STRING's node
            if r.random() < 0.2:
                s = DASH                              # the "-" STRING itself: an ordinary text
                n = 1
        elif k < 0.25:
            text = sc.chars(r, r.choice([1, 2, 3]))
            rec.i8(text, 0x2d)
            n = len(mc.read(text, 8).split(b'\0')[0])
            if n == 1 and dash:
                n = 0
            elif n == 1:
                rec.i8(text, 0x2e)
        else:
            n = text_len(r)
            text = sc.chars(r, n)
        calls.append((F(0x0097cd70), s, [text]))
        if s != DASH:
            alive.append(s)
        if n and n + 1 <= 0x800:
            free -= 1
            lst.append(s)
            if free == 0:                             # the oldest node moves out of pool 4
                moved.add(lst.pop(0))
                free += 1
    if r.random() < 0.5 and not big:                 # a heap text last: shows the heap end
        s = sc.string()
        calls.append((F(0x0097cd70), s, [sc.chars(r, r.randint(0x801, 0x880))]))
    return calls


def link_node(rec, p, n):
    """Link node n at the end of pool p's list, as the pools' vf24 does."""
    mc = rec.mc
    tail = mc.u32(p + 8)
    rec.i32(tail, n)
    rec.i32(n + 0x10, tail)
    rec.i32(p + 8, n + 0xc)
    rec.i32(n + 0xc, 0)
    rec.i16(n + 2, mc.u16(p + 0xe))



# -- fake objects -------------------------------------------------------------------

def cell(sc):
    a = sc.fresh_node()
    return a


def fake_node(rec, r, sc, idx=None, rc=None, length=None, size=None, text=None):
    """A text node linked into pool idx of the table (pool 4: in a free
    slot; else text in the unit buffers, a header 0x10 before it)."""
    mc = rec.mc
    p4 = pool(mc, 4)
    if idx is None:
        idx = r.choice([0, 0, 2, 3, 4, 4, 4, 1, 5])
    if idx == 4:
        slots = [k for k in range(5) if mc.u8(p4 + 0x10 + 0x1002 * k) == 0]
        if not slots:
            idx = 0
    n = sc.fresh_node()
    rec.put(n, bytes(0x14))
    if rc is None:
        rc = r.choice([1, 1, 1, 2, 3, 0xffff, 0xfffe, 0])
    if idx == 4:
        slot = p4 + 0x10 + 0x1002 * r.choice(slots)
        rec.i8(slot, 1)
        rec.i32(p4 + 0x501c, mc.i32(p4 + 0x501c) - 1)
        size = 0x800 if size is None else size
        text = slot + 2
    else:
        size = r.choice([0x20, 0x100, 0x800, 0x801, r.randint(1, 0x900)]) if size is None else size
        if text is None:
            text = sc.unit_buf(2 * (size & 0xffff) + 0x20) + 0x10
    if length is None:
        length = r.choice([0, 1, size - 1, size, r.randint(0, max(0, size - 1))]) & 0xffff
    rec.i16(n, rc)
    rec.i16(n + 6, size)
    rec.i16(n + 4, length)
    rec.i32(n + 8, text)
    if idx in (1, 5) and r.random() < 0.5:
        rec.i32(text - 0x10 + 8, n)
    link_node(rec, pool(mc, idx), n)
    return n


def fake_block(rec, r, sc, units=None, slot=None, nodes=0, full=None, nxt=None):
    """A text block (vt 0xc4ca14) of `units` units in the unit buffers,
    registered in the pool table at `slot` (1 or 5, replacing that pool) so
    its nodes can be moved; with `nodes` nodes at spread-out places."""
    mc = rec.mc
    if units is None:
        units = r.choice([0x800, 0x900, 0xc00, r.randint(0x800, 0x2000)])
    b = sc.fresh_node()
    sc.fresh_node(); sc.fresh_node()                  # 0x3c bytes
    buf = sc.unit_buf(2 * units + 0x10)
    rec.put(b, bytes(0x38))
    rec.i32(b, VT_BLOCK)
    rec.i32(b + 8, b + 4)
    idx = r.randint(6, 40) if slot is None else slot
    if slot is not None:
        rec.i32(mc.u32(POOLS) + 4 * slot, b)
    rec.i16(b + 0xe, idx)
    rec.i32(b + 0x1c, buf)
    end = buf + 2 * units
    rec.i32(b + 0x20, end)
    rec.i32(b + 0x24, end - 0x1000)
    rec.i32(b + 0x2c, units)
    rec.i32(b + 0x30, b if nxt is None else nxt)
    rec.i32(b + 0x34, pool(mc, r.choice([0, 2, 3, 4])))
    pos = buf
    for _ in range(nodes):
        size = r.choice([1, 2, 8, 0x20, r.randint(1, 0x100)])
        pos += 2 * r.choice([0, 0, 1, 3, r.randint(0, 0x40)])
        if pos + 2 * size > end:
            break
        n = sc.fresh_node()
        rec.put(n, bytes(0x14))
        rec.i16(n, r.choice([1, 1, 2]))
        rec.i16(n + 6, size)
        rec.i16(n + 4, r.choice([0, size - 1, r.randint(0, size - 1)]))
        rec.i32(n + 8, pos)
        link_node(rec, b, n)
        pos += 2 * size
    cur = pos
    if full is True:
        cur = end - 0x1000 + 2 * r.choice([1, 1, 2, 0x10, 0x7ff])
    elif full is False:
        cur = min(pos, end - 0x1000)
    rec.i32(b + 0x28, cur)
    used = (cur - buf) // 2
    rec.i32(b + 0x10, r.choice([used, used, r.randint(0, units), units]))
    rec.i32(b + 0x14, r.choice([0, 0, r.randint(0, units), units // 4, units // 4 + 1]))
    rec.i32(b + 0x18, r.randint(0, units))
    return b


def fake_manager(rec, r, sc, blocks):
    """A block manager (vt 0xc4c9e8) over a ring of the given blocks."""
    mc = rec.mc
    gap = sc.fresh_node()                             # random bytes just before the manager
    rec.put(gap, bytes(r.getrandbits(8) for _ in range(0x14)))
    p = sc.fresh_node()
    sc.fresh_node()
    rec.put(p, bytes(0x28))
    rec.i32(p, VT_MANAGER)
    rec.i32(p + 8, p + 4)
    rec.i16(p + 0xe, r.randint(6, 40))
    for i, b in enumerate(blocks):
        rec.i32(b + 0x30, blocks[(i + 1) % len(blocks)])
    rec.i32(p + 0x10, blocks[0] if blocks else 0)
    k = len(blocks)
    rec.i32(p + 0x14, r.choice([k, k, k + 1, 0]) if blocks else 0)
    rec.i32(p + 0x18, r.choice([0, 1, k - 1, k, 2]))
    rec.i32(p + 0x1c, r.choice([1, k, k + 1, 0xf423f, 2]))
    rec.i32(p + 0x20, r.choice([0x800, 0x900, 0xc00, 0x1000, r.randint(0x800, 0x2000), 0x4000,
                                r.randint(0x2000, 0x10000)]))
    rec.i32(p + 0x24, r.choice([0, pool(mc, 2), pool(mc, 0)]))
    after = sc.fresh_node()                           # random bytes just after it
    rec.put(after, bytes(r.getrandbits(8) for _ in range(0x14)))
    if r.random() < 0.05:
        rec.i32(p + 0x20, r.choice([0, 1, 2, 3, 4, 5]))     # a quarter of 0
    if len(blocks) > 8 and r.random() < 0.4:
        # wastes right at the thresholds: the largest 0x800 +- 1, their sum
        # 2 * units +- 1
        units = r.randint(0x2000, 0x2200)
        rec.i32(p + 0x20, units)
        best = r.choice([0x7ff, 0x800, 0x801, 0x802])
        total = 2 * units + r.choice([-1, 0, 1, 2])
        rest = total - best
        ws = [best]
        for i in range(1, len(blocks)):
            left = len(blocks) - i
            w = min(best, rest - (left - 1) * 0) if left == 1 else min(best, rest // left + r.randint(-4, 4))
            ws.append(w)
            rest -= w
        r.shuffle(ws)
        for b, target in zip(blocks, ws):
            rec.i32(b + 0x14, target - mc.i32(b + 0x2c) + mc.i32(b + 0x10))
    elif r.random() < 0.4:
        # waste (+0x2c - +0x10 + +0x14) around the manager's thresholds
        units = mc.i32(p + 0x20)
        mid = r.random() < 0.4 and units >= 0x2004
        for i, b in enumerate(blocks):
            if mid and len(blocks) > 8:               # many blocks near a quarter each: a large sum
                target = r.randint(units // 4 - 0x10, units // 4)
            elif mid:                                 # one block past 0x800 but under a quarter, the rest small
                target = r.randint(0x801, units // 4) if i == len(blocks) - 1 else r.randint(0, 0x100)
            else:
                target = r.choice([0x800, 0x801, units // 4, units // 4 + 1, r.randint(0, units),
                                   r.randint(0x801, 0x8000)])
            rec.i32(b + 0x14, target - mc.i32(b + 0x2c) + mc.i32(b + 0x10))
    return p


# -- unit groups --------------------------------------------------------------------

def gen_copy(rec, r):
    sc = Scratch(rec)
    base = sc.unit_buf(0x400) + 0x100
    n = r.choice([-2, -1, 0, 1, 2, 3, r.randint(4, 0x40), r.randint(0, 0x100)])
    d = base + r.choice([0, 1, 2, -1, -2, 3, r.randint(-0x80, 0x80)])
    s_ = base + r.choice([0, 1, 2, -1, -2, 3, r.randint(-0x80, 0x80)])
    n &= 0xffffffff
    fn = r.choice([0x0047a710, 0x009797b0])
    return [(F(fn), 0, [d, s_, n])]


def gen_set_chars(rec, r):
    """0097b4b0 and 004b1710 on nodes in the real pools."""
    mc = rec.mc
    sc = Scratch(rec)
    if r.random() < 0.3:
        rec.i8(pool(mc, r.choice([0, 4, 2, 3])) + 0xc, r.choice([1, 0x80]))    # a locked pool
    if r.random() < 0.15:
        n0 = mc.u32(EMPTY)
        if r.random() < 0.3:
            rec.i16(n0, r.choice([1, 2, 0xffff]))
    else:
        n0 = fake_node(rec, r, sc)
    size, length, text = mc.u16(n0 + 6), mc.u16(n0 + 4), mc.u32(n0 + 8)
    if r.random() < 0.5:
        if r.random() < 0.05:                         # no node to be had: 00480da0 gives 0
            fp = mc.u32(NODES)
            rec.i32(fp + 0x18, 0)
            rec.i32(fp + 0x10, r.choice([0, -1]))
        n = r.choice([0, 1, edge(r, length, size), edge(r, 0x7ff, 0x800), r.randint(2, 0x900), -1, 0x12000])
        return [(F(0x004b1710), n0, [n & 0xffffffff])]
    k = r.random()
    if k < 0.25 and size:
        d = r.choice([0, 1, r.randint(0, size - 1), size - 1])
        src = text + 2 * d + r.choice([0, 0, 1, -1])
        n = r.choice([1, 2, length, r.randint(1, max(1, size - d))])
    else:
        n = r.choice([0, 0, 1, 2, edge(r, 0x7ff), r.randint(3, 0x40), r.randint(0x41, 0x900), edge(r, size)])
        n = max(n, 0)
        src = sc.chars(r, n) if r.random() < 0.85 else text - 2 * r.randint(1, 0x40)
        if k > 0.95:
            src = text + 2 * size + r.choice([0, 2, 1])    # just past the node's text
    return [(F(0x0097b4b0), n0, [src, n & 0xffffffff])]


def gen_node_init(rec, r):
    """0047aff0 on a fresh node, 0047b040 moving a node between pools."""
    mc = rec.mc
    sc = Scratch(rec)
    if r.random() < 0.5:
        n = sc.fresh_node()
        rec.put(n, bytes(r.getrandbits(8) for _ in range(0x14)))
        src = sc.unit_buf(0x2000)
        size = r.choice([1, 2, edge(r, 0x800), r.randint(1, 0x7ff), r.randint(0x802, 0x1000), 0])
        count = r.choice([0, 1, size - 1, r.randint(0, max(0, size - 1)), size])
        if r.random() < 0.1:
            free = [k for k in range(5) if mc.u8(pool(mc, 4) + 0x10 + 0x1002 * k) == 0]
            for k in free[:-1]:
                rec.i8(pool(mc, 4) + 0x10 + 0x1002 * k, 1)
        return [(F(0x0047aff0), n, [src, count & 0xffffffff, size & 0xffffffff])]
    if r.random() < 0.3:
        tune_blocks(rec, r)
    n = fake_node(rec, r, sc, idx=r.choice([0, 2, 3, 4, 4, 1, 5]))
    if r.random() < 0.3:
        rec.put(pool(mc, 0) + 0x10, bytes(r.getrandbits(8) for _ in range(0xc)))   # the heap pool's counts
    to = pool(mc, r.choice([0, 4, 4, 3, 2, 1, 5, 1]))
    size = r.choice([1, (mc.u16(n + 4) + 1), edge(r, 0x800), r.randint(1, 0x900)])
    size = max(size, mc.u16(n + 4) + 1) if r.random() < 0.8 else size
    return [(F(0x0047b040), n, [to, size])]


def gen_alloc(rec, r):
    """The pools' vf10 called directly."""
    mc = rec.mc
    sc = Scratch(rec)
    pt, ps = cell(sc), cell(sc) + 8
    src = sc.unit_buf(0x2000)
    size = r.choice([1, 2, 0x20, edge(r, 0x800), r.randint(1, 0x900), 0, 0xffff, 0x10000])
    count = min(r.choice([0, 1, r.randint(0, 0x40), max(0, size - 1)]), 0x900)
    k = r.random()
    if k < 0.25:
        p4 = pool(mc, 4)
        for j in range(5):
            if r.random() < 0.5:
                rec.i8(p4 + 0x10 + 0x1002 * j, r.choice([0, 1, 1, 0xff]))
        if r.random() < 0.3:
            rec.i32(p4 + 0x501c, r.randint(-2, 5))
        count = min(count, 0x7ff)
        return [(F(0x009c6560), p4, [size, src, count, pt, ps])]
    if k < 0.45:
        return [(F(0x009c5f40), pool(mc, 0), [size, src, count, pt, ps])]
    if k < 0.75:
        b = fake_block(rec, r, sc, nodes=r.randint(0, 3))
        return [(F(0x009c63a0), b, [size, src, count, pt, ps])]
    if r.random() < 0.4:
        tune_blocks(rec, r)
        p = pool(mc, r.choice([2, 3]))
    else:
        bl = [fake_block(rec, r, sc, nodes=r.randint(0, 2)) for _ in range(r.randint(0, 2))]
        p = fake_manager(rec, r, sc, bl)
    return [(F(0x009c6410), p, [size, src, count, pt, ps])]


def gen_link(rec, r):
    mc = rec.mc
    sc = Scratch(rec)
    k = r.random()
    if k < 1 / 6:
        p = pool(mc, r.choice([0, 2, 3, 4, 1, 5]))
        n = sc.fresh_node()
        rec.put(n, bytes(r.getrandbits(8) for _ in range(0x14)))
        if r.random() < 0.5:
            fake_node(rec, r, sc, idx=r.choice([0, 4]))
        return [(F(0x009c5440), p, [n])]
    if k < 2 / 6:
        p4 = pool(mc, 4)
        ns = [fake_node(rec, r, sc, idx=4) for _ in range(r.randint(1, 3))]
        lst = pool_list(mc, p4)
        n = r.choice(lst)
        return [(F(0x009c6530), p4, [n])]
    if k < 3 / 6:
        return [(F(0x00874dc0), pool(mc, 0), [fake_node(rec, r, sc, idx=0)])]
    if k < 4 / 6:
        return [(F(0x009c58d0), pool(mc, 0), [])]
    b = fake_block(rec, r, sc, nodes=r.randint(0, 2), full=r.choice([True, False, None]))
    if r.random() < 0.5:
        return [(F(0x009c62b0), b, [])]
    return [(F(0x009c62c0), b, [mc.u32(b + 0x1c), r.choice([0, 1, 0x20, 0x800, r.getrandbits(32)])])]


def gen_tidy(rec, r):
    """The tidy methods (vf8) and block compaction, directly."""
    mc = rec.mc
    sc = Scratch(rec)
    k = r.random()
    if k < 0.25:
        # the small pool: no slot left (moves its oldest node) or some left
        p4 = pool(mc, 4)
        for _ in range(r.randint(0, 3)):
            fake_node(rec, r, sc, idx=4, rc=r.choice([1, 2]))
        rec.i32(p4 + 0x501c, r.choice([0, 0, 0, 1, mc.i32(p4 + 0x501c)]))
        if r.random() < 0.3:
            rec.i8(p4 + 0x501b, r.randint(1, 255))      # the byte before the free count
        if r.random() < 0.6:
            tune_blocks(rec, r)
        if r.random() < 0.3:
            rec.i32(p4 + 0x5028, pool(mc, r.choice([0, 2])))
        elif r.random() < 0.3:
            bl = [fake_block(rec, r, sc, nodes=0, full=r.choice([False, True])) for _ in range(r.randint(1, 2))]
            rec.i32(p4 + 0x5028, fake_manager(rec, r, sc, bl))
        return [(F(0x009c68d0), p4, [])]
    if k < 0.5:
        b = fake_block(rec, r, sc, slot=5, nodes=r.randint(0, 5))
        return [(F(0x009c6340), b, [])]
    if k < 0.75:
        b = fake_block(rec, r, sc, slot=5, nodes=r.randint(0, 4), full=r.choice([True, True, False]))
        if r.random() < 0.4:
            tune_blocks(rec, r)
        return [(F(0x009c6690), b, [])]
    # a manager over 1..3 blocks (the second one registered, with nodes)
    nb = r.choice([1, 2, 3, 3, 9, 10])
    bl = []
    for i in range(nb):
        slot = [1, 5][i] if i < 2 else None
        bl.append(fake_block(rec, r, sc, slot=slot, nodes=r.randint(0, 3) if slot else 0,
                             full=r.choice([True, True, False, None])))
    if r.random() < 0.4:
        tune_blocks(rec, r)
    return [(F(0x009c60e0), fake_manager(rec, r, sc, bl), [])]


def gen_pool_ctor(rec, r):
    """009c5710 (a pool's base part) and 009c6220 (a block) on fresh memory;
    often a second pool after it, whose table copy and address show the
    first call's sizes."""
    mc = rec.mc
    sc = Scratch(rec)

    def obj():
        o = sc.fresh_node()
        sc.fresh_node(); sc.fresh_node()
        rec.put(o, bytes(r.getrandbits(8) for _ in range(0x3c)))
        return o
    o = obj()
    if r.random() < 0.2:
        rec.i16(POOL_COUNT, r.choice([0, 1, 7, 0x20]))
    if r.random() < 0.5:
        calls = [(F(0x009c5710), o, [])]
    else:
        units = r.choice([0, 1, 0x800, 0x801, r.randint(0x10, 0x4000)])
        calls = [(F(0x009c6220), o, [pool(mc, r.choice([0, 1, 2])), units])]
    if r.random() < 0.5:
        calls.append((F(0x009c5710), obj(), []))
    return calls


def gen_node_pool(rec, r):
    mc = rec.mc
    sc = Scratch(rec)
    fp0 = mc.u32(NODES)
    k = r.random()

    def fake_fp():
        fp = sc.fresh_node()
        sc.fresh_node()
        rec.put(fp, bytes(0x24))
        rec.i32(fp, 0x00aebda4)
        rec.i32(fp + 0x10, r.choice([1, 2, 3, 8, 0, -1]))
        rec.i32(fp + 0x14, r.choice([4, 8, 0x14, 0]))
        cnt = r.choice([0, 1, 0x1f, 0x20])
        rec.i32(fp + 8, cnt)
        rec.i32(fp + 0xc, r.choice([cnt, cnt, 0x20, 0x40]))
        rec.i32(fp + 4, r.choice([0, sc.unit_buf(0x100), mc.u32(fp0 + 4)]))
        rec.i32(fp + 0x18, r.choice([0, 0, sc.unit_buf(0x10)]))
        rec.i32(fp + 0x1c, r.randint(-1, 5))
        rec.i32(fp + 0x20, r.randint(-1, 5))
        return fp
    if k < 1 / 7:
        if r.random() < 0.3:
            rec.i32(NODES, 0)
        elif r.random() < 0.4:
            rec.i32(fp0 + 0x18, 0)
            if r.random() < 0.5:
                rec.i32(fp0 + 0xc, mc.u32(fp0 + 8))
        return [(F(0x00480da0), 0, [])]
    if k < 2 / 7:
        fp = fake_fp() if r.random() < 0.8 else fp0
        if fp == fp0 and r.random() < 0.3:
            rec.i32(fp0 + 0x18, 0)
        return [(F(0x009be490), fp, [])]
    if k < 3 / 7:
        return [(F(0x009be450), fake_fp(), [sc.unit_buf(0x200)])]
    if k < 4 / 7:
        fp = fake_fp() if r.random() < 0.7 else fp0
        return [(F(0x0071d320), fp, [sc.unit_buf(0x10)])]
    if k < 6 / 7:
        o = sc.fresh_node()
        sc.fresh_node()
        rec.put(o, bytes(r.getrandbits(8) for _ in range(0x24)))
        if k < 5 / 7:
            return [(F(0x00480ac0), o, [])]
        return [(F(0x009be430), o, [r.getrandbits(32), r.choice([0x14, r.getrandbits(32)])])]
    p = r.choice([0, mc.u32(POOLS), mc.u32(fp0 + 4), sc.unit_buf(0x40)])
    return [(F(0x00401050), 0x00eecc70, [p, r.choice([0, 1, 4, 0x18, 0x1c, 0x100, r.randint(0, 0x400)])])]


def gen_str(rec, r):
    """0097abc0, 0097ab00 and 0097cbb0 directly."""
    mc = rec.mc
    sc = Scratch(rec)
    e = mc.u32(EMPTY)
    if r.random() < 0.15:
        rec.i16(e, r.choice([0xfffe, 0xffff, 0, 1]))

    def string(node=None):
        s = sc.string()
        rec.i32(s, VT_STRING)
        rec.i32(s + 4, node if node is not None else (e if r.random() < 0.3 else fake_node(rec, r, sc)))
        rec.i32(s + 8, 0)
        return s
    k = r.random()
    if k < 1 / 3:
        return [(F(0x0097abc0), sc.string() + 4, [])]
    if k < 2 / 3:
        if r.random() < 0.03:
            return [(F(0x0097ab00), 0xfffffffc, [0])]        # src 0 is read only when s + 4 is not 0
        s = string()
        src = r.choice([string(), string(), s, DASH])
        if src == DASH:
            rec.i32(DASH + 4, r.choice([e, fake_node(rec, r, sc)]))
        return [(F(0x0097ab00), s, [src])]
    s = string() if r.random() < 0.9 else DASH
    if s == DASH:
        rec.i32(DASH, VT_STRING)
        rec.i32(DASH + 4, e)
        rec.i32(DASH + 8, 0)
    elif r.random() < 0.5:
        rec.i32(DASH, VT_STRING)
        rec.i32(DASH + 4, r.choice([e, fake_node(rec, r, sc)]))
        rec.i32(DASH + 8, 0)
    n = r.choice([0, 1, 1, 2, 3, r.randint(4, 40), edge(r, 0x7ff), r.randint(0x801, 0x880)])
    text = sc.chars(r, n)
    if n and r.random() < 0.5:
        rec.i8(text, 0x2d)
    if mc.u32(DASH + 4) == 0 and n == 1 and mc.u8(text) == 0x2d and s != DASH:
        rec.i8(text, 0x2e)
    return [(F(0x0097cbb0), s, [text])]


def entries(mc, p, k=64):
    """Some entries of shared-text pool p: (entry, length in units)."""
    out = []
    tbl = mc.u32(p + 0x10)
    raw = mc.read(tbl, 0x8000)
    for i in range(0x2000):
        e = int.from_bytes(raw[4 * i:4 * i + 4], 'little')
        while e and len(out) < k:
            t = mc.read(e + 0x10, 0x400)
            n = next((j for j in range(0, len(t) - 1, 2) if t[j] == 0 and t[j + 1] == 0), 0) // 2
            out.append((e, n))
            e = mc.u32(e + 4)
        if len(out) >= k:
            break
    return out


def gen_shared(rec, r):
    """The shared-text pools 1 and 5: 0097a6f0, 00979f90, 009c68a0, 009c5630."""
    mc = rec.mc
    sc = Scratch(rec)
    p = pool(mc, r.choice([1, 1, 5]))
    if mc.u32(p + 0x10) == 0:
        p = pool(mc, 1)
    ents = rec.w.__dict__.setdefault(f'ents{p:x}', entries(mc, p))
    k = r.random()
    if r.random() < 0.15:                             # the arena nearly full
        rec.i32(p + 0x20, mc.u32(p + 0x1c) - r.choice([0, 4, 8, 0x10, 0x24, 0x28, 0x100]))
    elif r.random() < 0.3:                            # the arena's free part over random bytes
        a = sc.unit_buf(0x800) + 0x400
        rec.i32(p + 0x20, a)
        rec.i32(p + 0x1c, a + 0x400)
    if k < 0.25:
        return [(F(0x00979f90), p, [r.choice([0, 1, 3, 4, 5, 0x12, 0x14, 0x22, r.randint(0, 0x200)])])]
    if ents and r.random() < 0.5:                     # a text the pool has (or nearly)
        e, n = r.choice(ents)
        src = sc.unit_buf(2 * n + 0x10) + 2
        rec.put(src, mc.read(e + 0x10, 2 * n + 2))
        if r.random() < 0.5:
            rec.i16(src - 2, r.randint(1, 0xffff))    # the unit before the text
        if r.random() < 0.3 and n:
            rec.i16(src + 2 * r.randrange(n + 1), r.getrandbits(16))
        if r.random() < 0.2:
            n = max(0, n + r.choice([-1, 1]))
    else:
        n = r.choice([0, 1, 2, r.randint(3, 40), r.randint(40, 0x200)])
        src = sc.unit_buf(2 * n + 0x10)
        if r.random() < 0.5:
            rec.put(src, bytes(r.getrandbits(8) if j % 2 == 0 else 0 for j in range(2 * n + 2)))
    if k < 0.55:
        if r.random() < 0.1:                          # twice: the second finds the first (-1: nothing compared)
            n = r.choice([-1, 0, n]) & 0xffffffff
            return [(F(0x0097a6f0), p, [src, n]), (F(0x0097a6f0), p, [src, n])]
        return [(F(0x0097a6f0), p, [src, n])]
    if k < 0.8:
        pt, ps = cell(sc), cell(sc) + 8
        return [(F(0x009c68a0), p, [r.randint(0, 0x900), src, n, pt, ps])]
    # 009c5630: a node whose text is an entry's (owner set or not)
    e, _ = r.choice(ents) if ents else (sc.unit_buf(0x40), 0)
    if r.random() < 0.5:
        rec.i32(e + 8, r.choice([0, 0, sc.fresh_node()]))
    nd = sc.fresh_node()
    rec.put(nd, bytes(r.getrandbits(8) for _ in range(0x14)))
    rec.i32(nd + 8, e + 0x10)
    return [(F(0x009c5630), p, [nd])]


def gen_big(rec, r):
    return gen_ctor(rec, r, big=True)


GROUPS = {
    'm4-p3h-ctor': (SnapH, gen_ctor, 1.2),
    'm4-p3h-ctor-b': (SnapHb, gen_ctor, 0.4),
    'm4-p3h-big': (SnapH, gen_big, 0.02),
    'm4-p3h-copy': (SnapH, gen_copy, 2.4),
    'm4-p3h-chars': (SnapH, gen_set_chars, 2.4),
    'm4-p3h-node': (SnapH, gen_node_init, 2.4),
    'm4-p3h-alloc': (SnapH, gen_alloc, 5.6),
    'm4-p3h-link': (SnapH, gen_link, 7.2),
    'm4-p3h-tidy': (SnapH, gen_tidy, 5.0),
    'm4-p3h-poolctor': (SnapH, gen_pool_ctor, 2.4),
    'm4-p3h-nodepool': (SnapH, gen_node_pool, 8.4),
    'm4-p3h-str': (SnapH, gen_str, 3.6),
    'm4-p3h-shared': (SnapH, gen_shared, 5.4),
}


# 4.1.5 entry and size of each function (for coverage)
SIZES = {
    0x0097cd70: 0x5a, 0x0097abc0: 0x6c, 0x0097cbb0: 0x5d, 0x0097ab00: 0x54, 0x0097b4b0: 0xc1,
    0x004b1710: 0x128, 0x00480da0: 0x66, 0x009be490: 0x4e, 0x009be450: 0x3d, 0x0071d320: 0x43,
    0x00401050: 0x3f, 0x0047aff0: 0x4d, 0x0047b040: 0x60, 0x009797b0: 0x50, 0x0047a710: 0x4f,
    0x009c6560: 0x83, 0x009c5f40: 0x5a, 0x009c6410: 0xa9, 0x009c6220: 0x82, 0x009c5710: 0x5e,
    0x009c63a0: 0x64, 0x009c5440: 0x26, 0x009c6530: 0x27, 0x009c68d0: 0x30, 0x009c60e0: 0x13f,
    0x009c62b0: 0xb, 0x009c6340: 0x52, 0x009c6690: 0x3b, 0x009c62c0: 0xd, 0x00480ac0: 0x50,
    0x009be430: 0x1c, 0x009c68a0: 0x2b, 0x009c5630: 0x36, 0x0097a6f0: 0xef, 0x00979f90: 0x4f,
}


def cover(fns, groups, n):
    """Conditional-branch coverage of the functions over the groups (n
    cases each, the generators' own seeds), as a union; one pass."""
    import random
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder, TargetMachine
    jumps = {}
    for f in fns:
        jumps.update(L.branches(f, SIZES[f]))
    seen = set()
    for group in groups:
        world_cls, gen, _ = GROUPS[group]
        mc = TargetMachine()
        r = random.Random(f'1:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in jumps:
                seen.add((p, addr))
            state['prev'] = addr
        for f in fns:
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=f, end=f + SIZES[f] - 1)
        for _ in range(n):
            rec.run(gen(rec, r))
    for f in fns:
        js = {a: v for a, v in jumps.items() if f <= a < f + SIZES[f]}
        hit = sum(1 for a, (t, ft) in js.items() for d in (t, ft) if (a, d) in seen)
        missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(js.items())
                   for d in (t, ft) if (a, d) not in seen]
        print(f'{f:08x}: branch directions {hit}/{2 * len(js)}' + (f'; not taken: {" ".join(missing)}' if missing else ''))


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['cover']:
        fns = [int(a, 16) for a in argv[1].split(',')] if argv[1] != 'all' else sorted(SIZES)
        groups = [g for g in argv[2].split(',') if g] if len(argv) > 2 and argv[2] != 'all' else list(GROUPS)
        n = int(argv[3]) if len(argv) > 3 else 500
        cover(fns, groups, n)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
