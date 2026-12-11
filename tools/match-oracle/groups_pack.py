"""P7-W fixture groups: the archive-write class (S1), cm0304.exe 4.1.5
(src/core/pack.js).

  008dabe0 MATCH::pack                 0095d060 MATCH_TEAM::pack
  009665d0 MATCH_MANAGER::pack         008f5080 MATCH_PLAYER::pack
  008c5b30 MATCH_PERSON::pack          009657c0 MATCH_STADIUM::pack
  0095cda0 MATCH_RELATIONSHIP::pack    008d3d50 the change list
  008c33a0 MARKER::pack                00965a40 MATCH_INJURY::pack
  009828f0 RANDOM::pack
(the last three are reached by no archive: called directly).

Worlds are whole matches at full time (groups_pm1.PmWorld: copy/wholejs/
<dir>/state-end.json.gz), so the MATCH they pack is the one the game
writes back after a match; a case may run the post-match step (008ddb30)
first. Every database stand-in the heap points at is copied into the heap
(slot 2, the uid, answers +4, as the replay's stand-in does; other slots
trap). The stream is a FILE_STREAM (its RTTI, so the casts in 008dabe0 and
009657c0 take the FILE_STREAM arm; both arms run the same code) whose
write slot (+0x20) is a stub that copies into a heap buffer:
    +4 byte order (1: no swap), +8 reference-by-id (1), +0x10 cursor,
    +0x14 limit: a write past the limit writes nothing and returns 0.
So the bytes written are memory the fixture compares, and a write can be
made to fail at any point (the `fail` cases put the limit inside a chosen
write of a chosen call site).

  groups_pack.py gen [n] [prefix]      fixtures copy/fixtures/match/m7-pack-*.json
  groups_pack.py cover [n] [prefix]    branch directions per function over the cases gen(n) makes
  groups_pack.py end [dir-prefix]      the original's pack of every full-time state, before
                                       and after its post-match step: copy/pack/end/<dir>.json
                                       (tools/match-oracle/pack_end_check.js compares the port)
"""
import array
import base64
import gzip
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_pm1 as PM                               # noqa: E402
from machine import ROOT, HEAP                        # noqa: E402

FNS = {
    0x008dabe0: (0x008d04d0, 848, 'u8'),
    0x0095d060: (0x00950d30, 885, 'u8'),
    0x009665d0: (0x0095a1f0, 509, 'u8'),
    0x008f5080: (0x008ea9c0, 1033, 'u8'),
    0x008c5b30: (0x008bbc70, 495, 'u8'),
    0x009657c0: (0x009595b0, 361, 'u8'),
    0x0095cda0: (0x00950a70, 136, 'u8'),
    0x008d3d50: (0x008c9690, 77, 'u8'),
    0x008c33a0: (0x008b9670, 157, 'u8'),
    0x00965a40: (0x00959830, 74, 'u8'),
    0x009828f0: (0x00974a20, 11, 'u8'),
}
RETURNS = {a: k for a, _, k in FNS.values()}
RETURNS[PM.AFTER] = None
(PACK, TEAM, MANAGER, PLAYER, PERSON, STADIUM, REL, CHANGES, MARKER, INJURY, RANDOM) = (v[0] for v in FNS.values())
FILE_STREAM_VT = 0x00aa5364                           # 4.1.0 (replay_pkm), mapped by A()
STANDIN, STANDIN_END, OBJECTS, STANDIN_OBJ = 0x0d000000, 0x0d800000, 0x0d010000, 0x2000
BUF_SIZE = 0x40000
# the DATA_STREAM writers (4.1.5): each is one write of the stream
WRITERS = {0x00974400: 1, 0x00974410: 2, 0x00974440: 4, 0x00974520: 8}

WRITE_STUB = bytes.fromhex(
    '8b4110'        # mov eax, [ecx+0x10]     cursor
    '8b542408'      # mov edx, [esp+8]        n
    '01c2'          # add edx, eax
    '3b5114'        # cmp edx, [ecx+0x14]     limit
    '7718'          # ja fail
    '895110'        # mov [ecx+0x10], edx
    '5657'          # push esi; push edi
    '89c7'          # mov edi, eax
    '8b74240c'      # mov esi, [esp+0xc]      buf
    '8b4c2410'      # mov ecx, [esp+0x10]     n
    'f3a4'          # rep movsb
    '5f5e'          # pop edi; pop esi
    'b001'          # mov al, 1
    'c20800'        # ret 8
    '31c0'          # fail: xor eax, eax
    'c20800')       # ret 8

WARN = 0x00981500
DATABASE = 0x00d54ec8
CH_VT = {2: (0x64, 0x00beb524), 3: (0x20, 0x00beb534), 4: (0x14, 0x00beb544), 5: (0x84, 0x00beb820),
         6: (0x14, 0x00beb554)}
STREAM_VTS = set()


def rtti_cast(mc, obj, vfdelta, src, dst, isref, *_):
    """__RTDynamicCast (msvcr71) for the casts a pack makes: DATA_STREAM
    to FILE_STREAM on a stream of these worlds (a FILE_STREAM: the same
    pointer). Any other cast stops the call, as an unserved import does."""
    if obj and (mc.u32(obj) in STREAM_VTS or mc.read(mc.u32(mc.u32(obj) + 0x20), len(WRITE_STUB)) == WRITE_STUB):
        return obj if mc.u32(mc.u32(obj) - 4) else 0
    mc.fault = f'__RTDynamicCast of {obj:#x} (not a pack stream)'
    mc.uc.emu_stop()
    return 0
END_DIR = os.path.join(ROOT, 'copy', 'pack', 'end')


def _serve_cast():
    """Serve __RTDynamicCast for pack streams only (any other cast still
    stops, as before): on import, so replays of these fixtures
    (readcheck.py run after importing this module) reproduce."""
    import machine
    machine.CRT.setdefault('__RTDynamicCast', lambda mc, *a: rtti_cast(mc, *a))


class PackWorld(PM.PmWorld):
    SYNTH_CHANGES = True
    def build(self):
        super().build()
        mc, m = self.mc, self.match
        self._copy_standins()
        # 00981500, the warning MATCH::pack gives a MATCH already set up
        # (+4: every full-time state) shows a message (USER32 imports): here
        # it returns at once (cdecl); the port reports it to db.warn.
        mc.write(WARN, b'\xc3')
        A = oracle_lib.A
        vt0 = A(FILE_STREAM_VT)
        stub = mc.alloc(0x40)
        mc.write(stub, WRITE_STUB)
        self.buf = mc.alloc(BUF_SIZE)

        def stream(locator):
            vt = mc.alloc(0x40)
            mc.write(vt, mc.read(vt0 - 4, 4 + 10 * 4))
            if not locator:
                mc.w32(vt, 0)          # no RTTI: a DATA_STREAM, the casts give 0
            vt += 4
            mc.w32(vt + 0x20, stub)
            STREAM_VTS.add(vt)
            st = mc.alloc(0x20)
            mc.w32(st, vt)
            mc.w32(st + 4, 1)
            mc.w8(st + 8, 1)
            mc.w32(st + 0x10, self.buf)
            mc.w32(st + 0x14, self.buf + BUF_SIZE)
            return st
        self.stream = self.cur = stream(True)
        self.dstream = stream(False)
        self.db_flag = mc.u8(DATABASE + 0xac)
        self._changes()
        self.injury = mc.alloc(0x10)
        mc.w32(self.injury, 0x00c45000)                # any vtable: 00965a40 does not read it
        self.objects()
        self.sites = self.probe()

    def _copy_standins(self):
        """Every heap dword naming a stand-in object: the object copied
        into the heap, the uid vtable (slot 2 answers +4) put on it."""
        mc = self.mc
        doc = PM.load_state(self.DIR)
        sb = gzip.decompress(base64.b64decode(doc['standin'][1]))
        sbase = doc['standin'][0]
        heap = array.array('I', mc.read(HEAP, (mc.brk - HEAP) & ~3))
        copies = {}
        for k, v in enumerate(heap):
            if OBJECTS <= v < STANDIN_END and (v - OBJECTS) % STANDIN_OBJ == 0 and v - sbase < len(sb):
                c = copies.get(v)
                if c is None:
                    o = v - sbase
                    c = copies[v] = mc.alloc(STANDIN_OBJ)
                    mc.write(c, bytes(sb[o:o + STANDIN_OBJ]).ljust(STANDIN_OBJ, b'\0'))
                    mc.w32(c, self.uid_vt)
                mc.w32(HEAP + 4 * k, c)
        self.standins = len(copies)

    def _changes(self):
        """No world has touchline changes: one record of each kind (008e2610's
        five) built on the MATCH's change list, payloads copied from the home
        manager's tactics and roles (a world-building input, like the
        archive's change log)."""
        mc, m = self.mc, self.match
        lst = m + 0x4276c
        if mc.i16(lst + 8) > 0 or not self.SYNTH_CHANGES:
            return
        g = mc.u32(mc.u32(m + 0x88) + 0x444)
        recs = []
        for kind, (size, vt) in CH_VT.items():
            c = mc.alloc(size)
            mc.w32(c, vt)
            mc.w8(c + 4, kind)
            mc.w32(c + 8, 1000 + kind)
            mc.w8(c + 0xc, kind & 1)
            if kind == 2:
                mc.w8(c + 0x10, 3)
                mc.write(c + 0x12, mc.read(g + 0x8f0 + 0x30 + 0x52 * 3, 0x52))
            elif kind == 3:
                mc.write(c + 0x10, mc.read(g + 0x8f0 + 0x3b6, 0x10))
            elif kind == 5:
                mc.write(c + 0x10, mc.read(g + 0xcb8, 0x74))
            elif kind == 4:
                mc.w8(c + 0x10, 4)
                mc.w8(c + 0x11, 14)
            else:
                mc.w8(c + 0x10, 7)
            recs.append(c)
        st = mc.alloc(4 * len(recs))
        for k, c in enumerate(recs):
            mc.w32(st + 4 * k, c)
        mc.w32(lst + 4, st)
        mc.w16(lst + 8, len(recs))
        mc.w16(lst + 0xc, len(recs))

    def objects(self):
        mc, m = self.mc, self.match
        self.officials = [mc.u32(m + o) for o in (0x70, 0x74, 0x78)]
        self.stadium = mc.u32(m + 0x7c)
        self.team_objs = [mc.u32(m + 0x88), mc.u32(m + 0x8c)]
        self.managers_ = [mc.u32(t + 0x444) for t in self.team_objs]
        self.physios = [mc.u32(t + 0x448) for t in self.team_objs]
        self.squads = [[mc.u32(t + 0x44c + 4 * i) for i in range(max(0, mc.i8(t + 0x564)))] for t in self.team_objs]
        self.people = self.officials + self.managers_ + self.physios + [p for sq in self.squads for p in sq]
        self.rels = [t + 0x30 + 0x14 * i for t in self.team_objs for i in range(max(0, mc.i8(t + 0x2d)))]
        self.rels += [p + 0x38c + 0x14 * i for p in self.people for i in range(max(0, mc.i8(p + 0x388)))]
        self.random = m + 0x427b8
        # value fields the packs write (no pointers): random bytes there
        # tell every field apart from its neighbours
        R = []
        for p in self.people:
            R += [(p + 0x354, 0x34), (p + 0xc, 4), (p + 8, 4)]
        for p in [p for sq in self.squads for p in sq]:
            R += [(p + 0x7bc, 0x42), (p + 0x800, 0x90), (p + 0xbfc, 4), (p + 0x9a4, 8), (p + 0x9b0, 8)]
        for g in self.managers_:
            t = g + 0x8f0
            R += [(g + 0x7bc, 0x1c), (g + 0x7d8, 0xb0), (g + 0xd2c, 4), (t + 0x2a, 5), (t + 0x3ba, 0xc),
                  (g + 0xcb8 + 0x64, 0x0f)]
            R += [(t + 0x30 + 0x52 * i + 4, 0x4d) for i in range(11)]
        for t in self.team_objs:
            R += [(t + 4, 8), (t + 0x24, 3), (t + 0x418, 0x28), (t + 0x4b4, 0x18), (t + 0x630, 1), (t + 0x634, 8)]
            R += [(t + 0x30 + 0x14 * i + 4, 0x10) for i in range(max(0, mc.i8(t + 0x2d)))]
        for p in self.people:
            R += [(p + 0x38c + 0x14 * i + 4, 0x10) for i in range(max(0, mc.i8(p + 0x388)))]
        res = mc.u32(m + 0x90) + 4
        R += [(self.stadium + 8, 0x2c), (m + 0x30, 0x18), (m + 0x58, 4), (m + 0x10, 5), (m + 0x1c, 8), (m + 8, 1),
              (m + 0x94, 1), (m + 0xa0f50, 4), (m + 0x427b0, 8), (m + 0x6c0, 8),
              (res + 0x64, 0x10), (res + 0xc, 1), (res + 0x14, 2), (res + 0x1c, 2), (res + 0x28, 6), (res + 0x34, 6),
              (res + 0x48, 0x1a)]
        self.regions = R
        # STRING objects (+4: the node; node +4 length, +8 characters) the packs write
        S = [t + 0x18 for t in self.team_objs]
        for g in self.managers_:
            S += [g + 0x8f0 + 6, g + 0x8f0 + 0x12, g + 0x8f0 + 0x1e]
        self.strings = [a for a in S if mc.u32(a + 4) and mc.u32(mc.u32(a + 4) + 8)]
        self.clubs = [mc.u32(t + 0x4a8) for t in self.team_objs]
        self.info.update({'db_flag': self.db_flag, 'standins': self.standins, 'changes': mc.i16(m + 0x42774),
                          'version': mc.u16(m + 6), 'set_up': mc.u8(m + 4)})

    def probe(self):
        """One pack of the world as it is, every DATA_STREAM write logged
        with its caller: {call site: [(offset in the stream, bytes)]}."""
        from unicorn import UC_HOOK_CODE
        from unicorn.x86_const import UC_X86_REG_ESP
        mc = self.mc
        keep = mc.read(HEAP, mc.brk - HEAP)
        log = {}

        def hook(uc, addr, size, _):
            import replay_pkm
            ret = tuple(replay_pkm.callers(mc, 3))
            log.setdefault(ret, []).append((mc.u32(self.stream + 0x10) - self.buf, WRITERS[addr]))
        hs = [mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a) for a in WRITERS]
        ok, _ = mc.call(PACK, [self.stream], ecx=self.match, limit=500_000_000)
        for h in hs:
            mc.uc.hook_del(h)
        self.packed = mc.u32(self.stream + 0x10) - self.buf
        mc.write(HEAP, keep)
        if not ok & 0xff:
            raise oracle_lib.OracleError(f'{self.DIR}: MATCH::pack failed in the probe')
        self.info.update({'packed': self.packed, 'sites': len(log)})
        return log


# -- case helpers ---------------------------------------------------------------------------
def P_(r, p):
    return r.random() < p


def limit(rec, r, k):
    rec.i32(rec.w.cur + 0x14, rec.w.buf + k)


def fuzz(rec, r, p=0.5):
    """Fields the pack branches on or masks, and the stream's mode."""
    w, mc, m = rec.w, rec.w.mc, rec.w.match
    if P_(r, 0.15):
        rec.i32(w.cur + 4, r.choice([0, 2, 0x01000000, -1]))          # byte-swapped stream
    if P_(r, 0.12):
        # not reference-by-id: the competitions (00732030) must be none
        rec.i8(w.cur + 8, 0)
        rec.i32(m + 0x18, 0)
        rec.i32(mc.u32(m + 0x90) + 8, 0)
    if not P_(r, p):
        return
    if P_(r, 0.3):
        rec.i8(m + 4, r.choice([0, 1, 2]))
    if P_(r, 0.3):
        rec.i16(m + 6, r.choice([0xd1, 0xd2, 0xd3, 0xc8, 0xe0, 0xffff]))
    for o in (0x18, 0x24, 0x28, 0x2c):
        if P_(r, 0.1):
            rec.i32(m + o, 0)
    if P_(r, 0.1):
        rec.i32(w.stadium + 4, 0)
    if P_(r, 0.2):
        rec.i16(m + 0x42774, r.choice([-1, 0, 1, 2, max(0, mc.i16(m + 0x42774) - 1)]))
    for a in (m + 0x6c0, m + 0x6c4):
        if P_(r, 0.2):
            rec.i32(a, r.getrandbits(32))
    stats = mc.u32(m + 0x90) + 4
    for o in (0x10, 0x18):
        if P_(r, 0.08):
            rec.i32(stats + o, 0)
    if P_(r, 0.1):
        rec.i32(stats + 0x20, 0)
    for t in w.team_objs:
        if P_(r, 0.2):
            rec.i8(t + 0x2d, r.choice([-2, -1, 0, 1, 2, mc.i8(t + 0x2d)]))
        if P_(r, 0.2):
            rec.i8(t + 0x564, r.choice([-1, 0, 1, 11, mc.i8(t + 0x564)]))
        if P_(r, 0.15):
            rec.i32(t + 0x4b4 + 4 * r.randrange(6), r.getrandbits(32))
    for c in w.clubs:
        if c and P_(r, 0.15):
            rec.i8(c + 0x24, r.choice([0, 1, 5, -1]))
        if c and P_(r, 0.1):
            rec.i32(c + 0x1c, 0)
    for t in w.team_objs:
        if P_(r, 0.05):
            rec.i32(t + 0x4a8, 0)
    for p in r.sample(w.people, min(4, len(w.people))):
        if P_(r, 0.25):
            rec.i8(p + 0x388, r.choice([-1, 0, 1, 2, mc.i8(p + 0x388)]))
        if P_(r, 0.08):
            rec.i32(p + 0x788, 0)
        if P_(r, 0.1):
            rec.i8(p + 0x388 - 0x388 + 0x7b0 + 0x4d, r.getrandbits(8))


def gen_whole(rec, r):
    w = rec.w
    fuzz(rec, r, p=0.6)
    calls = [(PACK, w.match, [w.cur])]
    if P_(r, 0.35):
        calls.insert(0, (PM.AFTER, w.match, []))
    return calls


def gen_fail(rec, r):
    """The limit inside one write of a chosen call site of the probe pack."""
    w = rec.w
    site = r.choice(sorted(w.sites))
    off, n = r.choice(w.sites[site])
    limit(rec, r, off + r.randrange(n))
    if P_(r, 0.15):
        rec.i32(w.cur + 4, r.choice([0, 2]))
    return [(PACK, w.match, [w.cur])]


def gen_parts(rec, r):
    """One object's pack, called directly; sometimes with a limit."""
    w, mc = rec.w, rec.w.mc
    fuzz(rec, r, p=0.4)
    k = r.random()
    if k < 0.15:
        call = (TEAM, r.choice(w.team_objs), [w.cur])
    elif k < 0.27:
        call = (MANAGER, r.choice(w.managers_), [w.cur])
    elif k < 0.42:
        call = (PLAYER, r.choice([p for sq in w.squads for p in sq]), [w.cur])
    elif k < 0.55:
        call = (PERSON, r.choice(w.officials + w.physios + w.managers_), [w.cur])
    elif k < 0.63:
        call = (STADIUM, w.stadium, [w.cur])
    elif k < 0.72:
        a = r.choice(w.rels) if w.rels else w.team_objs[0] + 0x30
        call = (REL, a, [w.cur])
    elif k < 0.8:
        call = (CHANGES, w.match, [w.cur])
    elif k < 0.87:
        p = r.choice([p for sq in w.squads for p in sq])
        a = p + r.choice([0x9a0, 0x9ac])
        if P_(r, 0.5):
            rec.put(a + 4, bytes(r.getrandbits(8) for _ in range(8)))
        call = (MARKER, a, [w.cur])
    elif k < 0.94:
        rec.put(w.injury + 4, bytes(r.getrandbits(8) for _ in range(6)))
        call = (INJURY, w.injury, [w.cur])
    else:
        call = (RANDOM, w.random, [w.cur])
    if P_(r, 0.35):
        limit(rec, r, r.choice([0, 1, 2, 3, 4, 5, 6, 7, 8, r.randrange(1, 64), r.randrange(1, 4000)]))
    return [call]


def gen_mix(rec, r):
    rec.w.cur = rec.w.dstream if P_(r, 0.15) else rec.w.stream
    k = r.random()
    if k < 0.3:
        return gen_whole(rec, r)
    if k < 0.65:
        return gen_fail(rec, r)
    return gen_parts(rec, r)


def gen_regions(rec, r):
    """Random bytes over a few value fields, then a whole pack (or a part)."""
    w = rec.w
    w.cur = w.stream
    mc = w.mc
    for a, n in r.sample(w.regions, r.randint(3, 12)):
        rec.put(a, bytes(r.getrandbits(8) for _ in range(n)))
    # a STRING's terminator slot and header bytes around its length; a
    # club's +0x24 byte at the signed edge
    for so in r.sample(w.strings, min(len(w.strings), r.randint(0, 3))):
        node = mc.u32(so + 4)
        k = r.random()
        if k < 0.5:
            rec.put(mc.u32(node + 8) + 2 * mc.u16(node + 4), bytes([r.getrandbits(8), r.getrandbits(8)]))
        elif k < 0.75:
            rec.put(node + 6, bytes([r.getrandbits(8), r.getrandbits(8)]))
        else:
            rec.put(node + 2, bytes([r.getrandbits(8), r.getrandbits(8)]))
    if P_(r, 0.3):
        c = mc.u32(r.choice(w.team_objs) + 0x4a8)
        if c:
            rec.i8(c + 0x24, r.choice([0x80, 0x7f, 1, 0xff, 0]))
    if P_(r, 0.1):
        rec.i32(w.cur + 4, 0)
    return gen_parts(rec, r) if P_(r, 0.3) else [(PACK, w.match, [w.cur])]


def gen_dbflag(rec, r):
    """The database byte +0xac (a person reference in mode 0 becomes mode 8
    outside by-id): set it and its neighbours, the FIXTURE's referee none
    (mode 8 of a real person is not ported), by-id or not."""
    w, mc = rec.w, rec.w.mc
    m = w.match
    w.cur = r.choice([w.stream, w.dstream])
    for a in (DATABASE + 0xab, DATABASE + 0xac, DATABASE + 0xad, DATABASE - 0xac):
        if P_(r, 0.6):
            rec.i8(a, r.choice([0, 1, 0x80, r.randrange(256)]))
    rec.i32(mc.u32(m + 0x90) + 0x24, 0)
    if P_(r, 0.7):
        rec.i8(w.cur + 8, 0)
        rec.i32(m + 0x18, 0)
        rec.i32(mc.u32(m + 0x90) + 8, 0)
    if P_(r, 0.2):
        limit(rec, r, r.randrange(1, 2000))
    return [(PACK, m, [w.cur])]


def gen_aimed(rec, r):
    """Two directions the mixes leave: MATCH::pack on a DATA_STREAM whose
    write of +0x24 fails (008dacc8), and a team whose club reference fails
    (no club, the limit inside it: 0095d09e)."""
    w = rec.w
    if P_(r, 0.5):
        w.cur = w.dstream
        limit(rec, r, r.choice([2, 3]))
        return [(PACK, w.match, [w.cur])]
    w.cur = r.choice([w.stream, w.dstream])
    t = r.choice(w.team_objs)
    rec.i32(t + 0x4a8, 0)
    if P_(r, 0.3):
        rec.i8(w.cur + 8, 0)
    limit(rec, r, r.choice([0, 1, 2, 3, 4]))
    return [(TEAM, t, [w.cur])]


WORLD_DIRS = ['222-1051-auto', 'Juventus-875-auto', 'Barcelona-455-auto', 'Roma-50-on', 'liverpool-689-auto']


def world(d):
    return type(f'PackWorld_{d.replace("-", "_").replace(" ", "_")}', (PackWorld,), {'DIR': d})


def group_name(d):
    parts = d.split('-')
    return f'm7-pack-{parts[0].lower().replace(" ", "")}-{parts[-2]}'


GROUPS = {group_name(d): (world(d), gen_mix, 0.25) for d in WORLD_DIRS}
GROUPS.update({'m7-pack-fz-' + group_name(d)[len('m7-pack-'):]: (world(d), gen_regions, 0.1) for d in WORLD_DIRS[:3]})
GROUPS['m7-pack-db-222-1051'] = (world('222-1051-auto'), gen_dbflag, 0.03)
GROUPS['m7-pack-aim-222-1051'] = (world('222-1051-auto'), gen_aimed, 0.01)


def end_states(only=None):
    """The original's MATCH::pack of each full-time state, then its
    post-match step (008ddb30) and the pack again."""
    import time
    os.makedirs(END_DIR, exist_ok=True)
    dirs = sorted(d for d in os.listdir(PM.WHOLEJS)
                  if os.path.exists(os.path.join(PM.WHOLEJS, d, 'state-end.json.gz')) and (not only or d.startswith(only)))
    for d in dirs:
        t0 = time.time()
        name = 'end-' + d
        doc = PM.load_state(d)
        big = doc['brk'] - HEAP > 0x03800000
        if big:
            PM.BIG_GROUPS[name] = None
        mc = PM.machine_for(name)
        PM.BIG_GROUPS.pop(name, None)
        try:
            cls = world(d)
            cls.SYNTH_CHANGES = False          # the state as the match left it
            w = cls(mc, random.Random(0))
        except oracle_lib.OracleError as e:
            print(f'{d}: {e}', flush=True)
            continue
        out = {'dir': d, 'match': w.match, 'set_up': mc.u8(w.match + 4)}
        mc.w32(w.stream + 0x10, w.buf)
        ok, _ = mc.call(PACK, [w.stream], ecx=w.match, limit=500_000_000)
        out['full_time'] = mc.read(w.buf, mc.u32(w.stream + 0x10) - w.buf).hex()
        out['ok_full_time'] = ok & 0xff
        mc.call(PM.AFTER, [], ecx=w.match, limit=500_000_000)
        mc.w32(w.stream + 0x10, w.buf)
        ok, _ = mc.call(PACK, [w.stream], ecx=w.match, limit=500_000_000)
        out['after_post_match'] = mc.read(w.buf, mc.u32(w.stream + 0x10) - w.buf).hex()
        out['ok_after_post_match'] = ok & 0xff
        with open(os.path.join(END_DIR, d + '.json'), 'w') as f:
            json.dump(out, f)
        print(f"{d}: {len(out['full_time']) // 2} / {len(out['after_post_match']) // 2} bytes, "
              f"{time.time() - t0:.1f}s", flush=True)


def gen(n, only=None, seed=1):
    import time
    from oracle_lib import Recorder, write_fixture, write_image
    write_image(PM.machine_for(''))
    for name, (world_cls, g, weight) in GROUPS.items():
        if only and not name.startswith(only):
            continue
        t0 = time.time()
        mc = PM.machine_for(name)
        r = random.Random(f'{seed}:{name}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        cases, faults, first = [], 0, None
        target = max(1, int(n * weight))
        while len(cases) < target:
            case, err = rec.run(g(rec, r))
            if case is None:
                faults += 1
                first = first or err
                if faults > 10 * target:
                    sys.exit(f'{name}: too many faults, first: {first}')
                continue
            cases.append(case)
        path = write_fixture(name, w, cases)
        print(f'{name}: {len(cases)} cases, {faults} faults' + (f', first: {first}' if first else '') +
              f', {time.time() - t0:.1f}s, {w.info} -> {os.path.relpath(path, ROOT)}', flush=True)


def cover(n, prefix='m7-pack-', seed=1):
    """Branch directions of each function over exactly the cases gen(n)
    files (groups_pm1.cover's method: same seeds, same retries)."""
    import groups_p2l as L
    from unicorn import UC_HOOK_CODE
    from oracle_lib import Recorder
    jumps = {f: L.branches(f, size) for f, (_, size, _) in FNS.items()}
    allj = set().union(*[set(j) for j in jumps.values()])
    seen = set()
    for group, (world_cls, g, weight) in GROUPS.items():
        if not group.startswith(prefix):
            continue
        mc = PM.machine_for(group)
        r = random.Random(f'{seed}:{group}')
        w = world_cls(mc, r)
        rec = Recorder(w, RETURNS)
        state = {'prev': None, 'case': set()}

        def hook(uc, addr, sz, _):
            p = state['prev']
            if p in allj:
                state['case'].add((p, addr))
            state['prev'] = addr
        for f, (_, size, _) in FNS.items():
            mc.uc.hook_add(UC_HOOK_CODE, hook, begin=f, end=f + size)
        done, target = 0, max(1, int(n * weight))
        while done < target:
            state['prev'], state['case'] = None, set()
            case, _err = rec.run(g(rec, r))
            if case is None:
                continue
            seen |= state['case']
            done += 1
    for f, js in jumps.items():
        total = 2 * len(js)
        hit = sum(1 for a, (t, ft) in js.items() for d in (t, ft) if (a, d) in seen)
        missing = [f'{a:08x}{"T" if d == t else "F"}' for a, (t, ft) in sorted(js.items())
                   for d in (t, ft) if (a, d) not in seen]
        print(f'{f:08x}: branch directions {hit}/{total}' + (f'; not taken: {" ".join(missing)}' if missing else ''),
              flush=True)


_serve_cast()


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['gen']:
        gen(int(argv[1]) if len(argv) > 1 else 2000, argv[2] if len(argv) > 2 else None)
    elif argv[:1] == ['cover']:
        cover(int(argv[1]) if len(argv) > 1 else 2000, argv[2] if len(argv) > 2 else 'm7-pack-')
    elif argv[:1] == ['end']:
        end_states(argv[1] if len(argv) > 1 else None)
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
