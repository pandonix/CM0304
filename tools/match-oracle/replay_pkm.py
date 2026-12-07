"""Replay archived real matches (match_<id>.pkm from a save game) in Unicorn.

Plan M10, stream B. A .pkm is the kick-off input of a match the game played
(seed, both squads with attributes, tactics, officials, stadium, fixture),
packed by MATCH::pack in reference-by-id mode. This module reads it with the
original MATCH::unpack, run in the emulator over a Python-backed FILE_STREAM,
then runs the original match start and driver to full time, and compares
with the save's own record of the match (match_stats_dt.cmt).

What it rebuilds the way the game does (rebuild_match 005ab360, then
MATCH_SESSION::calculate_incidents): zeroed MATCH, MATCH::MATCH(0),
MATCH::unpack, match start (0, 1), driver (5, -1, -1, -1, -1).

Game state an archive or a match reads, and what stands in for it:
  * database lists the archive names by index (competition, fixture
    fields, nations of embedded clubs): logged stand-in records (Database);
    embedded people and clubs are built by the original from the archive;
  * the match-event table (events.cfg): one commentary variant per event
    (install_events explains why this cannot change play);
  * the tactic library the AI managers switch to: read from the save's own
    tactics_man.dat with the original TACTICS reader.

API (for M10-C's tracer and others):

  rp, m = build_match(None, 'copy/replay/222/members/match_1050.pkm', exe='4.1.5')
      Returns a Replay (rp.mc is its machine, rp.A maps 4.1.0 addresses to
      the exe in use) and the MATCH address after kick-off. The .pkm's
      directory must also hold tactics_man.dat (tools/cm0304_pkm.py extract).
  rp.run(m)            original driver to full time (instruction limit 1e11:
                       a match that loops forever fails instead of hanging)
  rp.result(m)         score, half-time score, tick, clock, flags, seeds
  rp.stats_record(m)   MATCH_STATS packed by the original; compare with
                       stats_records(save_dir)[id] via compare_stats()

  exe='4.1.5' (copy/CM0304-MC/cm0304.exe) is what the saves were played on;
  addresses are mapped by machine_415.py. exe='4.1.0' runs the same archive
  on the 4.1.0 engine.

  copy/venv-oracle/bin/python -I tools/match-oracle/replay_pkm.py <save members dir> [ids] \
      [--exe 4.1.0|4.1.5] [--jobs N] [--stop-on-mismatch]
  Results: <save>/replay-<exe>.json and one file per match in <save>/runs/<exe>/.
"""
import argparse
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine                                   # noqa: E402
from machine import OracleError                  # noqa: E402
from oracle_lib import install_tables            # noqa: E402
import wholematch_probe as wp                    # noqa: E402

PKM_HEADER = 12          # u8 compressed, ".pkm" UTF-16, u16 file version, u8 sub version


class Stream:
    """A FILE_STREAM over bytes: the exe's own FILE_STREAM vtable (so RTTI casts
    work) with the raw read, eof, seek and tell slots served from Python."""

    def __init__(self, mc, data, version, vtable, by_id=True, write=False):
        self.mc, self.data, self.pos = mc, data, 0
        self.out = bytearray()                   # what the original writes (write=True)
        self.log = []                            # (pos, n) of every raw read
        vt = mc.alloc(0x40)
        # vtable[-1] is the RTTI complete-object locator.
        mc.write(vt, mc.read(vtable - 4, 4 + 9 * 4))
        vt += 4
        mc.w32(vt + 1 * 4, mc.pyfunc(self._eof, 0))
        mc.w32(vt + 2 * 4, mc.pyfunc(self._seek, 4))
        mc.w32(vt + 3 * 4, mc.pyfunc(self._tell, 0))
        mc.w32(vt + 5 * 4, mc.pyfunc(self._read, 12))
        mc.w32(vt + 7 * 4, mc.pyfunc(self._write if write else self._fail, 12))
        self.obj = obj = mc.alloc(0x440)
        mc.w32(obj, vt)
        mc.w8(obj + 4, 1)                        # little-endian, no byte swap
        mc.w8(obj + 8, 1 if by_id else 0)        # reference-by-id mode
        mc.w16(obj + 0x426, version)             # file version (FILE_STREAM slot 4)

    def _read(self, mc, this, buf, n, got):
        chunk = self.data[self.pos:self.pos + n]
        self.log.append((self.pos, n))
        self.pos += len(chunk)
        if chunk:
            mc.write(buf, chunk)
        if got:
            mc.w32(got, len(chunk))
        return 1 if len(chunk) == n else 0

    def _eof(self, mc, this):
        return 1 if self.pos >= len(self.data) else 0

    def _seek(self, mc, this, pos):
        self.pos = pos
        return 0

    def _tell(self, mc, this):
        return self.pos

    def _write(self, mc, this, buf, n, done):
        self.out += mc.read(buf, n)
        if done:
            mc.w32(done, n)
        return 1

    def _fail(self, mc, this, *a):
        raise OracleError('stream write called while reading')


def read_pkm_file(path):
    d = open(path, 'rb').read()
    if d[1:9].decode('utf-16le', 'ignore') != '.pkm':
        raise OracleError(f'{path}: not a .pkm file')
    if d[0]:
        raise OracleError(f'{path}: compressed archives are not handled')
    version, = struct.unpack_from('<H', d, 9)
    return d[PKM_HEADER:], version


# -- the game database, as far as an archive needs it ------------------------
STANDIN = 0x0d000000      # stand-in database objects live here (reads are logged)
STANDIN_SIZE = 0x00800000
STANDIN_OBJ = 0x2000      # bytes per stand-in object
# Count a stand-in list reports. The original rejects a reference whose index
# is not below the list's count, and later saves hold people created in game
# with indexes past 32,767 (e.g. referee 67364 in save 111), so the count must
# not cap them.
LIST_COUNT = 0x7fffffff
# Oracle heap for a replay: free() is a no-op in the oracle, and a long match
# (extra time, many incidents) outgrows the default 64 MB.
REPLAY_HEAP = 0x10000000
PLACEHOLDER_UID = 0x5eedf00d


class Database:
    """Stand-ins for the database lists an archive references by index.

    A list object answers count (+8) and get(index) (vtable +0x24); get
    returns a stand-in object in its own memory region. Every other vtable
    slot of a list or a stand-in object traps with its slot number, and every
    read of a stand-in's fields is logged, so nothing the original takes from
    the database goes unseen."""

    TRAPS = STANDIN               # 16 bytes of int3 per trap address
    OBJECTS = STANDIN + 0x10000

    def __init__(self, mc):
        from unicorn import UC_HOOK_MEM_READ, UC_HOOK_CODE
        self.mc = mc
        mc.uc.mem_map(STANDIN, STANDIN_SIZE)
        mc.uc.mem_write(self.TRAPS, b'\xcc' * 0x10000)
        self.traps = []                   # index -> (what, slot)
        self.brk = self.OBJECTS
        self.objects = {}                 # (list, index) -> address
        self.kinds = {}                   # address -> (list, index)
        self.reads = {}                   # (kind, offset) -> set of eips
        self.handlers = {}                # trap address -> python handler
        self.obj_vt = self._vtable('object', 0x100)
        self.stream = None                # set by the caller; uid answers use it
        self.uids = {}                    # stand-in -> uid it was given
        self.placeholders = set()         # stand-ins whose uid was never read
        # Slot 2 of a database record returns its uid (+4). A stand-in is a
        # record the archive names and the game's database holds; its uid is
        # the one the archive gives, read just before the check.
        self.handle(self.obj_vt, 2, 0, self._uid)
        mc.uc.hook_add(UC_HOOK_CODE, self._on_trap, begin=self.TRAPS, end=self.TRAPS + 0xffff)
        mc.uc.hook_add(UC_HOOK_MEM_READ, self._on_read, begin=self.OBJECTS, end=STANDIN + STANDIN_SIZE)

    def _vtable(self, what, n):
        vt = self.mc.alloc(4 * n)
        for slot in range(n):
            a = self.TRAPS + 16 * len(self.traps)
            self.traps.append((what, slot))
            self.mc.w32(vt + 4 * slot, a)
        return vt

    def _on_trap(self, uc, addr, size, _):
        from unicorn.x86_const import UC_X86_REG_ECX
        if addr in self.handlers:
            return self.handlers[addr](uc)
        what, slot = self.traps[(addr - self.TRAPS) // 16]
        this = uc.reg_read(UC_X86_REG_ECX)
        kind = self.kinds.get(this, this) if what == 'object' else what
        self.mc.fault = f'database stand-in {kind} called, vtable slot {slot} (+{slot * 4:#x})'
        uc.emu_stop()

    def _uid(self, mc, this):
        if this not in self.uids:
            if self.stream is None or not self.stream.log or self.stream.log[-1][1] != 4:
                # Asked outside a read (e.g. while packing): a marked value.
                self.uids[this] = PLACEHOLDER_UID
                self.placeholders.add(self.kinds.get(this))
                mc.w32(this + 4, PLACEHOLDER_UID)
                return PLACEHOLDER_UID
            pos = self.stream.log[-1][0]
            self.uids[this] = struct.unpack_from('<i', self.stream.data, pos)[0]
            mc.w32(this + 4, self.uids[this])
        return self.uids[this]

    def _on_read(self, uc, access, addr, size, value, _):
        base = addr - (addr - self.OBJECTS) % STANDIN_OBJ
        kind = self.kinds.get(base)
        if kind is None:
            return
        from unicorn.x86_const import UC_X86_REG_EIP
        self.reads.setdefault((kind, addr - base), set()).add(uc.reg_read(UC_X86_REG_EIP))

    def obj(self, kind):
        a = self.objects.get(kind)
        if a is None:
            a = self.objects[kind] = self.brk
            self.brk += STANDIN_OBJ
            self.kinds[a] = kind
            self.mc.w32(a, self.obj_vt)
            if isinstance(kind[1], int):
                self.mc.w32(a + 8, kind[1])      # a database record keeps its index at +8
        return a

    def handle(self, vt, slot, pops, fn):
        """Serve vtable slot `slot` of vt with fn(mc, ecx, *args) (thiscall)."""
        a = self.TRAPS + 16 * len(self.traps)
        self.traps.append(('handler', slot))
        self.mc.w32(vt + 4 * slot, a)
        mc = self.mc

        def run(uc):
            from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX, UC_X86_REG_EAX, UC_X86_REG_EIP
            esp = uc.reg_read(UC_X86_REG_ESP)
            ret, = struct.unpack('<I', mc.read(esp, 4))
            args = struct.unpack(f'<{pops // 4}I', mc.read(esp + 4, pops)) if pops else ()
            eax = fn(mc, uc.reg_read(UC_X86_REG_ECX), *args)
            if eax is not None:
                uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
            uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)
            uc.reg_write(UC_X86_REG_EIP, ret)
        self.handlers[a] = run

    def list_obj(self, name, missing=False, at=None, count=LIST_COUNT, fill=None):
        """A list object: vtable, count at +8, get(i) at +0x24, put(rec, i, flag)
        at +0xc. Lookups of indexes put earlier return those records; others
        return a logged stand-in object, or 0 with missing=True ("not in the
        database": the original then builds its own record from the archive).
        at: build the list inside existing memory instead of allocating.
        fill(obj, i): called once on each new stand-in."""
        mc = self.mc
        self.lookups = getattr(self, 'lookups', {})
        self.stored = getattr(self, 'stored', {})
        stored = self.stored.setdefault(name, {})
        vt = self._vtable(f'list {name}', 0x20)

        made = set()
        if fill:
            inner = fill

            def fill(o, i):
                if o not in made:
                    made.add(o)
                    inner(o, i)

        def get(mc, this, i):
            self.lookups.setdefault(name, set()).add(i)
            if i in stored:
                return stored[i]
            if missing:
                return 0
            o = self.obj((name, i))
            if fill:
                fill(o, i)
            return o

        def put(mc, this, rec, i, flag):         # 0079a7a0 registers new records
            stored[i] = rec
        def append(mc, this, rec):             # 00727480: index of a new record
            i = 0x100000 + len(stored)
            stored[i] = rec
            return i
        self.handle(vt, 9, 4, get)
        self.handle(vt, 3, 12, put)
        self.handle(vt, 1, 4, append)
        lst = at if at is not None else mc.alloc(0x20)
        mc.w32(lst, vt)
        mc.w32(lst + 8, count)
        return lst

    def list_at(self, holder, name, **kw):
        """*holder -> pointer -> list (the shape of the database's lists)."""
        lst = self.list_obj(name, **kw)
        ref = self.mc.alloc(4)
        self.mc.w32(ref, lst)
        self.mc.w32(holder, ref)
        return lst

    def table_at(self, holder, name, **kw):
        """*holder -> table: +0 pointer to the main list, +0xc a second list
        embedded in the table (count at +0x14) where records read from an
        archive are put (the club table, database +0x64)."""
        t = self.mc.alloc(0x20)
        self.mc.w32(t, self.list_obj(name, **kw))
        self.list_obj(name + '.added', at=t + 0xc, **kw)
        self.mc.w32(holder, t)
        return t


def callers(mc, n=8):
    """Return addresses on the stack that point into .text (a rough backtrace)."""
    from unicorn.x86_const import UC_X86_REG_ESP
    esp = mc.uc.reg_read(UC_X86_REG_ESP)
    out = []
    top = machine.STACK + machine.STACK_SIZE
    for i in range(0, 0x400, 4):
        if esp + i + 4 > top:
            break
        v = mc.u32(esp + i)
        if 0x401000 <= v < 0xab5000:               # .text of either exe
            out.append(f'{v:08x}')
            if len(out) >= n:
                break
    return out


# -- game-wide state a match reads -------------------------------------------
PROCESSES = 0x00ed8ccc      # the process registry; 00974600(id) asks it, slot +0x24
TACTIC_SERVER_ID = 0x00cf9317   # byte: the tactic server's process id (20)
EVENTS = 0x00ed78f4         # match-event table (loaded from data/match events/events.cfg)


def install_events(mc, db, A=lambda a: a):
    """A stand-in match-event table. The engine asks it, per incident, for the
    number of commentary variants (+0x10; with one variant no draw is made)
    and for follow-up lists (+0x1c, +0x28; empty). The variant draw uses the
    incident list's own RANDOM (MATCH+0x413d4), never the match RNG, and the
    follow-ups feed a per-tick UI queue (MATCH+0x41dac) that play never reads,
    so neither changes the match; reads of the stand-ins stay logged."""
    empty = mc.alloc(0x40)

    def fill(o, i):
        mc.w16(o + 0x10, 1)
        mc.w32(o + 0x14, 10)
        for f in (0x8, 0x14, 0x1c, 0x20, 0x28):
            mc.w32(o + f, empty)
    db.list_obj('events', at=A(EVENTS), fill=fill)


def install_tactic_library(mc, db, path, A=lambda a: a):
    """The tactic server (process id 20) with the save's tactic library, read
    from the save's tactics_man.dat by the original TACTICS reader. The AI
    manager switches to library tactics during a match
    (MATCH_MANAGER::load_tactics -> 006a2210 -> library index)."""
    d = open(path, 'rb').read()
    version, = struct.unpack_from('<H', d, 9)
    body = d[PKM_HEADER:]
    st = Stream(mc, body, version, A(FILE_STREAM_VT), by_id=False)
    count, = struct.unpack_from('<H', body, 0)
    st.pos = 2
    server = mc.alloc(0x100)
    lib = db.list_obj('tactic library', missing=True, at=server + 8, count=count)
    names = []
    for i in range(count):
        n, = struct.unpack_from('<i', body, st.pos)   # the record starts with its name
        names.append(body[st.pos + 4:st.pos + 4 + 2 * n].decode('utf-16le'))
        t = mc.alloc(0x3c8)
        mc.call(A(0x008b4f30), [], ecx=t)              # TACTICS::TACTICS
        ok, _ = mc.call(mc.u32(mc.u32(t) + 8), [st.obj], ecx=t)
        if not ok & 0xff:
            raise OracleError(f'tactic {i} of {path} did not read (byte {st.pos})')
        db.stored['tactic library'][i] = t
    reg = db.list_obj('processes', missing=True)
    db.stored['processes'][mc.u8(A(TACTIC_SERVER_ID))] = server
    mc.w32(A(PROCESSES), reg)
    return names, lib



# -- the 4.1.0 line ----------------------------------------------------------
DB = 0x00d3fcb0             # the game database object (list holders below)
DB_LISTS = {                # holder offset -> (name, kind, missing)
    0x14: ('nations', 'table', False),      # club records name their nation (kit colours)
    0x18: ('competitions', 'list', False),  # FIXTURE competition, MATCH +0x18
    0x2c: ('list2c', 'list', False),
    0x34: ('people', 'list', True),         # embedded people: the archive's copy is used
    0x58: ('list58', 'list', False),        # FIXTURE +8
    0x60: ('list60', 'list', False),        # 00467fd0 references (MATCH +0x24..+0x2c)
    0x64: ('clubs', 'table', True),         # embedded clubs: the archive's copy is used
}
FILE_STREAM_VT = 0x00aa5364
MATCH_CTOR, MATCH_UNPACK = 0x008de850, 0x008dde10
MATCH_START, MATCH_DRIVER = 0x008d7b40, 0x008d88f0
POOL_VT = 0x00c31e0c        # T_DEL_STEP_ARRAY_PAVPERSON_POS_CONTAINER_F_0CI::vftable (008de690)
RANDOM_INDEX = 0x4317c      # MATCH: index of the match RNG after the run (the game checks it)


class Replay:
    """One machine set up to replay archives of one save: database stand-ins,
    event table and the save's tactic library. Build a new one per match."""

    def __init__(self, save_dir, exe='4.1.0'):
        self.exe = exe
        machine.HEAP_SIZE = max(machine.HEAP_SIZE, REPLAY_HEAP)
        if exe == '4.1.5':
            import machine_415
            self.mc = mc = machine_415.Machine415()
            self.A = A = machine_415.ADDR
            self.match_size = machine_415.MATCH_SIZE
            mc.reset_data()
            machine_415.install_tables(mc)
            # 008de690 (no 4.1.5 partner found) only does this:
            mc.write(A(wp.POOL), struct.pack('<IIHxxHxx', A(POOL_VT), 0, 0, 0))
        else:
            self.mc = mc = wp.ProbeMachine()
            self.A = A = (lambda a: a)
            self.match_size = wp.MATCH_SIZE
            mc.reset_data()
            install_tables(mc)
            mc.call(0x008de690, [], ecx=wp.POOL)    # position-history pool
        mc.sizes = {}
        mc.w8(A(wp.TABLES_LOADED), 0)
        self.db = db = Database(mc)
        for off, (name, kind, missing) in DB_LISTS.items():
            (db.table_at if kind == 'table' else db.list_at)(A(DB) + off, name, missing=missing)
        install_events(mc, db, A)
        self.library, _ = install_tactic_library(mc, db, os.path.join(save_dir, 'tactics_man.dat'), A)

    def set_competition_values(self, values):
        """Give competition stand-ins the u16 at +0x60 the real database
        record holds (COMP record reader 0072af80 reads it after the names and
        nation; 00901bc0 compares it with player reputations at kick-off).
        values: {competition index: value}. Call after unpack, before start."""
        for kind, a in self.db.objects.items():
            if kind[0] == 'competitions' and kind[1] in values:
                self.mc.w16(a + 0x60, values[kind[1]])

    def build(self, pkm_path, start=True, competition_values=None):
        """MATCH::unpack the archive (as rebuild_match 005ab360 does), then the
        match start the game uses for a replay (008d7b40(0, 1), see
        MATCH_SESSION::calculate_incidents). Returns the MATCH address."""
        mc, db = self.mc, self.db
        data, version = read_pkm_file(pkm_path)
        A = self.A
        st = Stream(mc, data, version, A(FILE_STREAM_VT))
        db.stream = st
        m = mc.alloc(self.match_size)
        mc.call(A(MATCH_CTOR), [0], ecx=m)
        ok, _ = mc.call(A(MATCH_UNPACK), [st.obj], ecx=m)
        if not ok & 0xff or st.pos != len(data):
            raise OracleError(f'{pkm_path}: MATCH::unpack failed at byte {st.pos} of {len(data)}')
        self.stream = st
        if competition_values:
            self.set_competition_values(competition_values)
        if start:
            mc.call(A(MATCH_START), [0, 1], ecx=m)
        return m

    def run(self, m, ticks=-1):
        """The original driver to full time (or tick `ticks`)."""
        eax, _ = self.mc.call(self.A(MATCH_DRIVER), [5, -1, -1, -1, ticks], ecx=m, limit=100_000_000_000)
        return eax

    def stats_record(self, m, by_id=True):
        """MATCH_STATS (MATCH +0x90) packed by the original (vtable slot 1),
        the form match_stats_dt.cmt stores per match."""
        mc = self.mc
        st = Stream(mc, b'', 0, self.A(FILE_STREAM_VT), by_id=by_id, write=True)
        stats = mc.u32(m + 0x90)
        ok, _ = mc.call(mc.u32(mc.u32(stats) + 4), [st.obj], ecx=stats)
        if not ok & 0xff:
            raise OracleError('MATCH_STATS pack failed')
        return bytes(st.out)

    def result(self, m):
        mc = self.mc
        res = mc.u32(m + 0x90)
        return {
            'score': [mc.i8(res + 0x6c), mc.i8(res + 0x72)],
            'half_time': [mc.i8(res + 0x6d), mc.i8(res + 0x73)],
            'tick': mc.i32(m + 0xb0), 'clock': mc.i32(m + 0xac),
            'state': mc.u32(m + 0x6c8), 'random_index': mc.i32(m + RANDOM_INDEX),
            'seed': [mc.i32(m + 0x427b0), mc.i32(m + 0x427b4)],
        }


def build_match(mc_or_none, pkm_path, exe='4.1.0', save_dir=None, competition_values=None):
    """Public API for other streams (M10-C). Returns (replay, MATCH address)
    after kick-off. mc_or_none is ignored (kept for the agreed signature):
    a replay needs its own machine with the save's database stand-ins."""
    save_dir = save_dir or os.path.dirname(pkm_path)
    rp = Replay(save_dir, exe)
    return rp, rp.build(pkm_path, competition_values=competition_values)


# -- ground truth --------------------------------------------------------------
STATS_RECORD = 3810         # match_stats_dt record size
STATS_ID_FROM_END = 16      # archive id: i32 this many bytes before a record's end


def stats_records(save_dir):
    """archive id -> the raw match_stats_dt record."""
    d = open(os.path.join(save_dir, 'match_stats_dt.cmt'), 'rb').read()[PKM_HEADER:]
    out = {}
    for k in range(len(d) // STATS_RECORD):
        r = d[k * STATS_RECORD:(k + 1) * STATS_RECORD]
        out[struct.unpack_from('<i', r, STATS_RECORD - STATS_ID_FROM_END)[0]] = r
    return out


def compare_stats(got, saved):
    """Byte runs [start, end] where the packed MATCH_STATS of a replay differs
    from the saved record. The saved record is the packed form with the
    archive id filled in (bytes 1-4) and 4 more bytes at the end."""
    runs = []
    for i in range(min(len(got), len(saved))):
        if got[i] != saved[i] and not 1 <= i <= 4:
            if runs and i - runs[-1][1] <= 4:
                runs[-1][1] = i
            else:
                runs.append([i, i])
    return runs


def ground_truth(save_dir):
    """archive id -> {'score', 'half_time'} from the save's match_stats_dt.cmt.
    A record begins with u8, u32 archive id, then the RESULT bytes that
    MATCH_STATS +0x68 holds in memory: full time at record bytes 5 / 11,
    half time at 6 / 12 (home / away)."""
    p = os.path.join(save_dir, 'match_stats_dt.cmt')
    d = open(p, 'rb').read()[PKM_HEADER:]
    out = {}
    for k in range(len(d) // STATS_RECORD):
        r = d[k * STATS_RECORD:(k + 1) * STATS_RECORD]
        aid, = struct.unpack_from('<i', r, STATS_RECORD - STATS_ID_FROM_END)
        out[aid] = {'score': [r[5], r[11]], 'half_time': [r[6], r[12]]}
    return out


# -- batch ---------------------------------------------------------------------
def replay_one(job):
    pkm, exe, out_dir = job[:3]
    comp_values = job[3] if len(job) > 3 else None
    aid = int(os.path.basename(pkm)[6:-4])
    t0 = time.time()
    out = {'id': aid, 'exe': exe}
    try:
        rp, m = build_match(None, pkm, exe, competition_values=comp_values)
        out['built'] = True
        try:
            out['driver'] = rp.run(m)
        except OracleError as e:
            out['error'] = str(e)
            out['stack'] = callers(rp.mc)
        out.update(rp.result(m))
        if 'error' not in out:
            saved = stats_records(os.path.dirname(pkm)).get(aid)
            if saved:
                runs = compare_stats(rp.stats_record(m), saved)
                out['stats_diff_runs'] = runs
                out['stats_diff_bytes'] = sum(b - a + 1 for a, b in runs)
        out['db_reads'] = sorted({f'{k[0][0]}+{k[1]:#x}' for k in rp.db.reads
                                  if k[0][0] not in ('events', 'nations.added')})
    except OracleError as e:
        out['built'] = False
        out['error'] = str(e)
    out['seconds'] = round(time.time() - t0, 1)
    if out_dir:
        import json
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, f'{aid}.json')
        tmp = f'{path}.{os.getpid()}.tmp'
        json.dump(out, open(tmp, 'w'), indent=1)
        os.replace(tmp, path)                  # atomic: one file per match
    return out


def main():
    import glob
    import json
    from concurrent.futures import ProcessPoolExecutor
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('save_dir', help='a save extracted by tools/cm0304_pkm.py extract')
    ap.add_argument('ids', nargs='*', type=int, help='archive ids (default: all)')
    ap.add_argument('--exe', default='4.1.0', choices=['4.1.0', '4.1.5'])
    ap.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) - 2))
    ap.add_argument('--out', help='JSON results file (default: <save_dir>/../replay-<exe>.json)')
    ap.add_argument('--stop-on-mismatch', action='store_true',
                    help='cancel the matches not yet started at the first one not reproduced')
    ap.add_argument('--competition-value', action='append', default=[], metavar='INDEX=VALUE',
                    help='u16 at +0x60 of competition INDEX (default 0: the stand-in value)')
    a = ap.parse_args()
    comp_values = {int(k): int(v) for k, v in (x.split('=') for x in a.competition_value)}
    paths = sorted(glob.glob(os.path.join(a.save_dir, 'match_*.pkm')))
    if a.ids:
        paths = [p for p in paths if int(os.path.basename(p)[6:-4]) in a.ids]
    truth = ground_truth(a.save_dir)
    out_path = a.out or os.path.join(os.path.dirname(os.path.abspath(a.save_dir)), f'replay-{a.exe}.json')
    results = {}
    if os.path.exists(out_path):
        results = {r['id']: r for r in json.load(open(out_path))}
    from concurrent.futures import as_completed
    with ProcessPoolExecutor(a.jobs) as ex:
        per_match = os.path.join(os.path.dirname(out_path), 'runs', a.exe)
        futs = [ex.submit(replay_one, (p, a.exe, per_match, comp_values)) for p in paths]
        for fut in as_completed(futs):
            if fut.cancelled():
                continue
            r = fut.result()
            t = truth.get(r['id'])
            r['truth'] = t
            r['reproduced'] = bool(t and 'error' not in r and r.get('score') == t['score']
                                   and r.get('half_time') == t['half_time'])
            results[r['id']] = r
            print(f"{r['id']:5d} {'OK ' if r['reproduced'] else 'NO '} replay {r.get('score')} ht {r.get('half_time')}"
                  f"  save {t and t['score']} ht {t and t['half_time']}  {r['seconds']}s"
                  + (f"  ERROR {r['error']}" if 'error' in r else ''), flush=True)
            tmp = out_path + '.tmp'
            json.dump(sorted(results.values(), key=lambda x: x['id']), open(tmp, 'w'), indent=1)
            os.replace(tmp, out_path)
            if a.stop_on_mismatch and not r['reproduced']:
                n = sum(f.cancel() for f in futs)
                print(f'stopping at the first mismatch ({r["id"]}); {n} matches not started', flush=True)
    done = [r for r in results.values() if r['id'] in {int(os.path.basename(p)[6:-4]) for p in paths}]
    print(f'{sum(r["reproduced"] for r in done)} of {len(done)} reproduced; results in {out_path}')


if __name__ == '__main__':
    main()
