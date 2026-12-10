"""P3-M13 fixture groups: the four packers of the after-match statistics
record (match_stats_dt), on cm0304.exe 4.1.5.

  008c20e0 MATCH_STATS pack          008c27b0 MATCH_TEAM_STATS pack
  008c3f30 MATCH_PLAYER_STATS pack   008c3290 MATCH_INCIDENT pack

They run when the game files a played match (MATCH_STATS_MANAGER), after
full time; no traced or shadowed match calls them (the replay stops at the
driver's return). replay_pkm.stats_record calls the top one after the
replay's post-match step.

Stream. The packers write through the DATA_STREAM write slot (+0x20,
thiscall (ptr, n), ret 8); the integer helpers 00974410 / 00974440 swap the
bytes when the stream's dword +4 is not 1, and the person packer asks the
byte +8 (reference-by-id mode). Fixture worlds give them a memory-buffer
stream whose write slot is a few bytes of x86 written into the world
(MEMSTREAM_WRITE below):
  +0x0c buffer, +0x10 position, +0x14 capacity, +0x18 countdown, +0x1c
  writes made (every call); a non-zero countdown is decremented and the
  write that brings it to 0 fails; a write that would pass the capacity
  fails (nothing written).
src/io/stats-world.js mirrors it (memoryStream) for the port.

World code the packers call: the RESULT pack (MATCH_STATS +4, vtable
00beeff8 slot 1 = 007b3160, with the FIXTURE pack 007b2ee0 and its
reference writers), the person reference writer 0072c4d0 and the database
people lists' get (slot 9). The port's boundary (src/io/stats-world.js)
covers the reference-by-id RESULT pack (what the saves hold) and the parts
of 0072c4d0 a person packer reaches with the database flag +0xac clear (or a
null person). Fixtures stay inside that: the RESULT pack only by id, a
non-by-id person packer only with DB +0xac clear or a null person.

Worlds:
  * synthetic (MATCH_STATS built by the original constructor 008c4360 on a
    fresh heap, random contents, stand-in database records);
  * end-of-match snapshots (snap below): a whole archived match replayed to
    full time with replay_pkm, then the game's post-match step; the heap and
    globals are stored under copy/p3/m13/; a world keeps the heap up to what
    the packers follow and copies the stand-in records the FIXTURE refers to
    into the heap, then checks that the original still packs the replay's
    record from it (world_check). The real-* groups are the game's own call
    (by id, little-endian, room for the record) on those end states.

  groups_p3m13.py snap <save> <id>       replay to full time, store the end
                                         state, compare the original's pack
                                         with the save's record
  groups_p3m13.py cover <fn415> [n] [prefix]
"""
import base64
import gzip
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
from oracle_lib import OracleError                     # noqa: E402
from machine import ROOT, HEAP                         # noqa: E402

SNAP_DIR = os.path.join(ROOT, 'copy', 'p3', 'm13')
REPLAY = os.path.join(ROOT, 'copy', 'replay')

# 4.1.5 -> 4.1.0 (closure-4.1.5.tsv a410), size, return kind
FNS = {
    0x008c20e0: (0x008b83b0, 549, 'u8'),
    0x008c27b0: (0x008b8a80, 927, 'u8'),
    0x008c3f30: (0x008ba220, 957, 'u8'),
    0x008c3290: (0x008b9560, 134, 'u8'),
}
RETURNS = {a: k for a, _, k in FNS.values()}


def F(fn415):
    return FNS[fn415][0]


# -- end-of-match snapshots ------------------------------------------------------

def snap_path(save, aid):
    return os.path.join(SNAP_DIR, f'snap-{save}-{aid}.json.gz')


def startup_image():
    """The globals a fixture world starts from (oracle_lib.World)."""
    oracle_lib.set_target('4.1.5')
    mc = oracle_lib.TargetMachine()
    mc.reset_data()
    oracle_lib.install_target_tables(mc)
    return mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)


def snap(save, aid):
    """Replay match `aid` of `save` to full time, run the post-match step,
    store the end state, then let the original pack MATCH_STATS (by id)
    and compare with the save's own record."""
    import replay_pkm
    members = os.path.join(REPLAY, save, 'members')
    pkm = os.path.join(members, f'match_{aid}.pkm')
    t0 = time.time()
    base = startup_image()
    rp, m = replay_pkm.build_match(None, pkm, '4.1.5')
    driver = rp.run(m)
    res = rp.result(m)
    rp.after_match(m, aid)
    mc = rp.mc
    image = mc.read(oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI - oracle_lib.IMAGE_LO)
    db = rp.db
    doc = {
        'save': save, 'id': aid, 'match': m, 'stats': mc.u32(m + 0x90),
        'driver': driver, 'result': res,
        'heap': base64.b64encode(gzip.compress(mc.read(HEAP, mc.brk - HEAP))).decode(),
        'brk': mc.brk,
        'sizes': sorted([a, n] for a, n in mc.sizes.items()),
        'image_changes': oracle_lib.diff(base, image, oracle_lib.IMAGE_LO),
        'standin': [db.OBJECTS, base64.b64encode(gzip.compress(mc.read(db.OBJECTS, db.brk - db.OBJECTS))).decode()],
    }
    rec = rp.stats_record(m)
    saved = replay_pkm.stats_records(members).get(aid)
    doc['packed'] = rec.hex()
    doc['saved'] = saved.hex() if saved else None
    doc['diff_runs'] = replay_pkm.compare_stats(rec, saved) if saved else None
    doc['seconds'] = round(time.time() - t0, 1)
    os.makedirs(SNAP_DIR, exist_ok=True)
    with gzip.open(snap_path(save, aid), 'wt') as f:
        json.dump(doc, f)
    return doc


def load_snap(save, aid, _cache={}):
    key = (save, aid)
    if key not in _cache:
        with gzip.open(snap_path(save, aid), 'rt') as f:
            _cache[key] = json.load(f)
    return _cache[key]


# -- the stream and the database stand-ins ------------------------------------------

# DATA_STREAM write (thiscall (ptr, n), ret 8) over a memory buffer:
#   inc [ecx+0x1c]; countdown [ecx+0x18]: if non-zero, decrement, fail at 0;
#   end = [ecx+0x10] + n; fail if end > [ecx+0x14] (unsigned); else copy n
#   bytes to [ecx+0xc] + position, position = end, return 1. Fail: return 0.
MEMSTREAM_WRITE = bytes.fromhex(
    'ff411c' '8b4118' '85c0' '7406' '48' '894118' '742d'
    '56' '57' '8b4110' '8b542410' '8d3c10' '3b7914' '771a' '897910' '8b790c' '01c7'
    '8b74240c' '89d1' 'f3a4' '5f' '5e' 'b801000000' 'c20800'
    '5f' '5e' '31c0' 'c20800')
# A people list's get (slot 9, thiscall (index), ret 4): [[ecx+4] + 4 * index]
PEOPLE_GET = bytes.fromhex('8b442404' '8b5104' '8b0482' 'c20400')
RET_AL0, RET_AL1 = bytes.fromhex('31c0c3'), bytes.fromhex('b001c3')
TRAP = bytes.fromhex('0f0b')                            # ud2: a slot nobody should call

DATABASE = 0x00d54ec8
PEOPLE = DATABASE + 0x34
DB_FULL_REFS = DATABASE + 0xac
STATS_SIZE = 0x12bc
BUF_SIZE = 0x1400
PAD = 64                                                # list entries before index 0
STANDIN_LO, STANDIN_HI = 0x0d000000, 0x0d800000

VT_STATS, VT_RESULT, VT_INCIDENT = 0x00c42614, 0x00beeff8, 0x00bf5168
VT_TEAM, VT_PLAYER = 0x00c425d8, 0x00bf5178
VT_SI_DATE, VT_SI_SHORT_DATE = 0x00add61c, 0x00ab53bc
FIXTURE_REFS = (4, 8, 0x3c, 0x40, 0x44)                 # RESULT-relative: records by index
FIXTURE_CLUBS = (0x10, 0x18)
FIXTURE_PERSON = 0x20

# Write calls per pack (all succeeding): RESULT 13 + FIXTURE 34 by id with the
# usual dates; a player record 43 (+2 for the person reference not by id); a
# team 77 + its 23 players; an incident 7.
N_RESULT = 47
N_PLAYER = 43
N_TEAM_OWN = 77
N_INCIDENT = 7


def n_team(by_id=True):
    return N_TEAM_OWN + 23 * (N_PLAYER + (0 if by_id else 2))


def stats_marks():
    """Write indexes (1-based) of a by-id MATCH_STATS pack at which a failure
    is seen by MATCH_STATS itself or ends one of its records: its own
    writes, the RESULT's last, each incident's and team's first and last."""
    out, k = [1], 1
    k += N_RESULT
    out.append(k)
    for _ in range(20 + 6 + 1 + 3 + 1 + 1):
        k += 1
        out.append(k)
    for _ in range(50):
        out += [k + 1, k + N_INCIDENT]
        k += N_INCIDENT
    for _ in range(2):
        out += [k + 1, k + N_TEAM_OWN, k + N_TEAM_OWN + 1, k + n_team()]
        k += n_team()
    for _ in range(4 + 2 + 1):
        k += 1
        out.append(k)
    return out, k


STATS_MARKS, N_STATS = stats_marks()


class StatsBase(oracle_lib.World):
    """What every M13 world adds: the memory stream, the people table of the
    database (two lists of fake PERSONs), a pool of database records for
    the FIXTURE's references."""

    def add_tools(self):
        mc = self.mc
        code = mc.alloc(0x100)
        mc.write(code, MEMSTREAM_WRITE)
        get = code + 0x60
        mc.write(get, PEOPLE_GET)
        ret0, ret1, trap = code + 0x80, code + 0x88, code + 0x90
        mc.write(ret0, RET_AL0)
        mc.write(ret1, RET_AL1)
        mc.write(trap, TRAP)
        svt = mc.alloc(0x40)
        for k in range(16):
            mc.w32(svt + 4 * k, code if k == 8 else trap)
        self.stream = st = mc.alloc(0x40)
        mc.w32(st, svt)
        mc.w32(st + 4, 1)
        mc.w32(st + 8, 1)
        self.buf = mc.alloc(BUF_SIZE)
        mc.w32(st + 0xc, self.buf)
        mc.w32(st + 0x14, BUF_SIZE)
        # fake PERSONs: vtable slot 0x50 (+0x140) answers al 0 or 1
        pvts = []
        for ret in (ret0, ret1):
            vt = mc.alloc(0x200)
            for k in range(0x80):
                mc.w32(vt + 4 * k, ret if k == 0x50 else trap)
            pvts.append(vt)
        self.persons = []
        for i in range(12):
            p = mc.alloc(0x20)
            mc.w32(p, pvts[i & 1])
            mc.w32(p + 8, self.rng.choice([i, 0x10000 + i, 0xfffe, 0x7fffffff, self.rng.getrandbits(32)]))
            self.persons.append(p)
        lvt = mc.alloc(0x40)
        for k in range(16):
            mc.w32(lvt + 4 * k, get if k == 9 else trap)
        self.table = tbl = mc.alloc(0x20)
        self.list_b = lb = mc.alloc(0x10)
        mc.w32(tbl, lb)
        mc.w32(tbl + 0xc, lvt)
        mc.w32(lb, lvt)
        self.arrays = []
        for list_obj in (tbl + 0xc, lb):
            arr = mc.alloc(4 * (2 * PAD + 64))
            mc.w32(list_obj + 4, arr + 4 * PAD)
            self.arrays.append(arr + 4 * PAD)
        mc.w32(tbl + 0x14, 8)
        mc.w32(lb + 8, 8)
        mc.w32(PEOPLE, tbl)
        mc.w8(DB_FULL_REFS, 0)
        self.fill_lists(self.rng)
        # database records the FIXTURE may refer to (index at +8)
        self.records = []
        for i in range(8):
            a = mc.alloc(0x20)
            mc.w32(a + 8, self.rng.choice([i, 0xffff, 0x10000, 0x12345, self.rng.getrandbits(32)]))
            self.records.append(a)

    def fill_lists(self, r, rec=None):
        """Entries of both people lists (and the padding before them): fake
        persons or 0."""
        put = (lambda a, v: rec.i32(a, v)) if rec else self.mc.w32
        for arr in self.arrays:
            for i in range(-PAD, 64 + PAD):
                put(arr + 4 * i, r.choice(self.persons) if r.random() < 0.8 else 0)

    def stats_objects(self, s):
        """(incidents, teams, players) of the MATCH_STATS at s."""
        incs = [s + 0xec + 0x18 * i for i in range(50)]
        teams = [s + 0x5a0 + 0x688 * t for t in range(2)]
        players = [t + 0xc8 + 0x40 * i for t in teams for i in range(23)]
        return incs, teams, players


class SynthWorld(StatsBase):
    """A MATCH_STATS made by the original constructor (008c4360), every
    field random, the FIXTURE's references to the record pool."""

    def build(self):
        import replay_pkm
        mc, r = self.mc, self.rng
        replay_pkm.run_static_ctors(mc)          # the empty STRING 0072c4d0 copies
        self.add_tools()
        self.stats = s = mc.alloc(STATS_SIZE)
        mc.call(0x008ba650, [], ecx=s)           # MATCH_STATS::MATCH_STATS
        keep = {s, s + 4, s + 4 + 0x24, s + 4 + 0x30}
        incs, teams, players = self.stats_objects(s)
        keep |= set(incs) | set(teams) | set(players)
        data = bytearray(r.getrandbits(8) for _ in range(STATS_SIZE))
        for a in keep:
            o = a - s
            data[o:o + 4] = mc.read(a, 4)
        mc.write(s, bytes(data))
        f = s + 4
        for o in FIXTURE_REFS:
            mc.w32(f + o, r.choice(self.records) if r.random() < 0.7 else 0)
        for o in FIXTURE_CLUBS:
            mc.w32(f + o, r.choice(self.records) if r.random() < 0.8 else 0)
        mc.w32(f + FIXTURE_PERSON, r.choice(self.persons) if r.random() < 0.8 else 0)
        for p in players:                        # person indexes the people lists can answer
            mc.w32(p + 4, r.choice([-1, -1, r.randint(-PAD, 63), r.randint(64, 0x7fffffff)]))
        self.incs, self.teams, self.players = incs, teams, players


class SnapWorld(StatsBase):
    """An end-of-match snapshot (snap): the replay's heap and globals; the
    stand-in records the FIXTURE names copied into the heap."""

    def build(self):
        mc = self.mc
        doc = load_snap(self.SAVE, self.ID)
        heap = gzip.decompress(base64.b64decode(doc['heap']))
        self.stats = s = doc['stats']
        f = s + 4
        # The heap up to what the packers follow (a replay's heap can pass
        # the fixture machine's 64 MB); world_check below confirms that the
        # cut world packs the replay's record.
        u32 = (lambda a: struct.unpack_from('<I', heap, a - HEAP)[0])
        need = [s + STATS_SIZE] + [u32(f + o) + 0x1000 for o in FIXTURE_CLUBS + (FIXTURE_PERSON,)
                                   if HEAP <= u32(f + o) < HEAP + len(heap)]
        top = min(HEAP + len(heap), (max(need) + 0xffff) & ~0xffff)
        mc.write(HEAP, heap[:top - HEAP])
        mc.brk = top
        mc.sizes = {a: n for a, n in doc['sizes'] if a < top}
        for a, hx in doc['image_changes']:
            mc.write(a, bytes.fromhex(hx))
        base, raw = doc['standin']
        sb = gzip.decompress(base64.b64decode(raw))
        for o in FIXTURE_REFS + FIXTURE_CLUBS + (FIXTURE_PERSON,):
            p = mc.u32(f + o)
            if STANDIN_LO <= p < STANDIN_HI:
                if o == FIXTURE_PERSON or o in FIXTURE_CLUBS:
                    raise OracleError(f'stand-in at FIXTURE +{o:#x}: not handled')
                a = mc.alloc(0x40)
                mc.write(a, sb[p - base:p - base + 0x40])
                mc.w32(f + o, a)
        self.packed = bytes.fromhex(doc['packed'])
        self.add_tools()
        self.incs, self.teams, self.players = self.stats_objects(s)
        self.world_check()

    def world_check(self):
        """The original packs this world's MATCH_STATS (by id) into the
        replay's own record; the stream is then reset."""
        mc, st = self.mc, self.stream
        ok, _ = mc.call(F(0x008c20e0), [st], ecx=self.stats)
        got = mc.read(self.buf, mc.u32(st + 0x10))
        if not ok & 0xff or got != self.packed:
            raise OracleError(f'{self.SAVE} {self.ID}: the cut world does not pack the replay record')
        mc.write(self.buf, bytes(BUF_SIZE))
        mc.w32(st + 0x10, 0)
        mc.w32(st + 0x1c, 0)


def synth_world(k):
    return type(f'SynthWorld_{k}', (SynthWorld,), {'K': k})


def snap_world(save, aid):
    return type(f'SnapWorld_{save}_{aid}', (SnapWorld,), {'SAVE': save, 'ID': aid})


# -- case parts ----------------------------------------------------------------------

def P_(r, q):
    return r.random() < q


SWAP_FLAGS = [1, 1, 1, 0, 2, 0x101, 0xffffffff, 0x80000001, 0x00010001]
BYID_BYTES = [1, 1, 2, 0x80, 0xff]


def set_stream(rec, r, by_id=True, writes=None, marks=(), endian=None):
    """Stream for one call: byte order flag, mode byte (by id or not; the
    upper bytes of the dword are noise), position 0, capacity (full, or
    a cut somewhere in the record), countdown (none, at a mark, or
    anywhere within `writes`), write count."""
    w = rec.w
    st = w.stream
    rec.i32(st + 4, endian if endian is not None else r.choice(SWAP_FLAGS))
    mode = r.choice(BYID_BYTES) if by_id else 0
    rec.i32(st + 8, mode | (r.getrandbits(24) << 8 if P_(r, 0.3) else 0))
    k = r.random()
    if k < 0.15 and writes:
        cap = r.randint(0, 2 * writes)
    else:
        cap = BUF_SIZE
    rec.i32(st + 0x14, cap)
    rec.i32(st + 0x10, 0)
    count = 0
    if writes and P_(r, 0.7):
        if marks and P_(r, 0.75):
            count = r.choice(marks)
        else:
            count = r.randint(1, writes + 2)
    rec.i32(st + 0x18, count)
    rec.i32(st + 0x1c, r.choice([0, 0, r.getrandbits(32)]))
    if P_(r, 0.2):
        rec.put(w.buf, bytes(r.getrandbits(8) for _ in range(64)))
    return st


def shake(rec, r, base, size, n):
    """n random bytes rewritten in [base, base + size) (not vtables)."""
    w = rec.w
    vts = {VT_STATS, VT_RESULT, VT_INCIDENT, VT_TEAM, VT_PLAYER, VT_SI_DATE, VT_SI_SHORT_DATE}
    for _ in range(n):
        o = r.randrange(size)
        a = base + o
        if any(rec.mc.u32(a - d) in vts for d in range(4) if a - d >= base):
            continue
        rec.i8(a, r.getrandbits(8))


def set_people(rec, r, ps):
    """The person index of a player record (+4) around the two lists'
    counts, the counts themselves, the entries, the database flag +0xac
    (non-zero only when no person is found: that path is world code)."""
    w = rec.w
    na = r.choice([0, 1, 5, 8, 20, 63, -1, -5])
    nb = r.choice([0, 1, 5, 8, 20, 63, -1, -5])
    rec.i32(w.table + 0x14, na)
    rec.i32(w.list_b + 8, nb)
    cands = [-1, -1, 0, na - 1, na, na + 1, nb - 1, nb, nb + 1, -2, -PAD, 63,
             r.randint(-PAD, 63), r.randint(0, 63), 0x7fffffff, -0x80000000]
    idx = r.choice(cands)
    rec.i32(ps + 4, idx)
    if P_(r, 0.3):
        w.fill_lists(r, rec)
    person = 0
    if idx != -1:
        arr = w.arrays[0] if idx < na else w.arrays[1] if idx < nb else None
        if arr is not None:
            a = (arr + 4 * idx) & 0xffffffff
            person = rec.mc.u32(a) if arr - 4 * PAD <= a < arr + 4 * (64 + PAD) else None
    if person is None:                       # an entry outside the stand-in arrays
        rec.i32(ps + 4, -1)
        person = 0
    flag = r.choice([1, 0x80, 0xff]) if person == 0 and P_(r, 0.5) else 0
    rec.i8(DB_FULL_REFS, flag)


# -- generators ----------------------------------------------------------------------

def gen_stats(rec, r):
    """MATCH_STATS pack by id (the RESULT is world code, ported by id only)."""
    w = rec.w
    if P_(r, 0.5):
        shake(rec, r, w.stats + 0x68, STATS_SIZE - 0x68, r.choice([1, 8, 40]))
    st = set_stream(rec, r, True, N_STATS, STATS_MARKS)
    return [(F(0x008c20e0), w.stats, [st])]


def gen_team(rec, r):
    """MATCH_TEAM_STATS pack, by id or not; its players' indexes and the
    people lists then matter."""
    w = rec.w
    ts = r.choice(w.teams)
    by_id = P_(r, 0.5)
    if not by_id:
        for _ in range(r.choice([1, 3, 23])):
            set_people(rec, r, ts + 0xc8 + 0x40 * r.randrange(23))
        # no person may need the world's full reference (+0xac): keep it clear
        rec.i8(DB_FULL_REFS, 0)
    if P_(r, 0.5):
        shake(rec, r, ts + 4, 0xc4, r.choice([1, 8, 30]))
    n = n_team(by_id)
    marks = list(range(1, N_TEAM_OWN + 2)) + [N_TEAM_OWN + (N_PLAYER + (0 if by_id else 2)) * i for i in range(24)]
    st = set_stream(rec, r, by_id, n, marks)
    return [(F(0x008c27b0), ts, [st])]


def gen_player(rec, r):
    """MATCH_PLAYER_STATS pack; not by id the person lookup through the
    database's two people lists."""
    w = rec.w
    ps = r.choice(w.players)
    by_id = P_(r, 0.35)
    if not by_id:
        set_people(rec, r, ps)
    elif P_(r, 0.3):
        rec.i32(ps + 4, r.choice([-1, 0, r.getrandbits(32)]))
    if P_(r, 0.5):
        shake(rec, r, ps + 8, 0x34, r.choice([1, 8]))
    st = set_stream(rec, r, by_id, N_PLAYER + (0 if by_id else 2))
    return [(F(0x008c3f30), ps, [st])]


def gen_incident(rec, r):
    w = rec.w
    inc = r.choice(w.incs)
    if P_(r, 0.5):
        shake(rec, r, inc + 4, 0x14, r.choice([1, 4]))
    st = set_stream(rec, r, P_(r, 0.5), N_INCIDENT)
    return [(F(0x008c3290), inc, [st])]


def gen_real(rec, r):
    """The call the game makes when it files the match: MATCH_STATS pack by
    id, little-endian, room for the whole record."""
    w = rec.w
    st = set_stream(rec, r, True, None, endian=1)
    rec.i32(st + 8, 1)
    rec.i32(st + 0x18, 0)
    return [(F(0x008c20e0), w.stats, [st])]


GROUPS = {}
SNAPS = [('222', 1051), ('Brescia-20230101', 203)]


def _add(name, world, gen, weight):
    GROUPS[f'm4-p3m13-{name}'] = (world, gen, weight)


for _k in range(3):
    _add(f'stats-s{_k}', synth_world(_k), gen_stats, 0.25)
    _add(f'team-s{_k}', synth_world(_k), gen_team, 0.3)
    _add(f'player-s{_k}', synth_world(_k), gen_player, 0.4)
    _add(f'incident-s{_k}', synth_world(_k), gen_incident, 0.2)
for _save, _aid in SNAPS:
    if os.path.exists(snap_path(_save, _aid)):
        _w = snap_world(_save, _aid)
        _add(f'real-{_save}-{_aid}', _w, gen_real, 0.001)
        _add(f'snapstats-{_save}-{_aid}', _w, gen_stats, 0.1)
        _add(f'snapteam-{_save}-{_aid}', _w, gen_team, 0.1)
        _add(f'snapplayer-{_save}-{_aid}', _w, gen_player, 0.1)
        _add(f'snapincident-{_save}-{_aid}', _w, gen_incident, 0.05)


def cover(fn415, n, prefix):
    """Branch directions of fn415 over the groups starting with prefix."""
    import groups_p3m1 as M1
    M1.GROUPS.clear()
    M1.GROUPS.update(GROUPS)
    M1.FNS.update(FNS)
    M1.RETURNS.update(RETURNS)
    M1.cover(fn415, n, prefix)


def main(argv):
    oracle_lib.set_target('4.1.5')
    if argv[:1] == ['snap']:
        doc = snap(argv[1], int(argv[2]))
        runs = doc['diff_runs']
        print(f"{doc['save']} {doc['id']}: score {doc['result']['score']}, driver {doc['driver']}, "
              f"packed {len(doc['packed']) // 2} bytes, save record "
              f"{len(doc['saved']) // 2 if doc['saved'] else None} bytes, differing runs {runs}, "
              f"{doc['seconds']} s")
    elif argv[:1] == ['cover']:
        cover(int(argv[1], 16), int(argv[2]) if len(argv) > 2 else 200, argv[3] if len(argv) > 3 else 'm4-p3m13-')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
