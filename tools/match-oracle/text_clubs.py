#!/usr/bin/env python3
"""P7-T3: the database club and nation records the text builder names.

008ecb60 writes a team as <%team#k-short-notype> bound to the match team's
club object (MATCH_TEAM +0x4a8, the archive's TEAM_BASE). Its formatter
(the name holder at +0xc, vtable slot 0 0074de80) binds the database record
the club points at (+0x1c: a CLUB of the database's club table, DB+0x14, or
a NATION of DB+0x2c for a national team) through that record's own name
holder (+0xc) and lets it write the name (0074e52a..0074e5fd -> 00979650).
replay_pkm gives the match logged stand-ins for those records (no name
holder: the formatter faults at 00979525), which is enough for play.

For the text runs the record itself is wanted, as the game has it: the
game's database reads it from the save's game_db.dat. Here the original
table reader (comp_values.TABLES: 00742e10 clubs, 00744a20 nations) is run
in the replay machine over that one record's bytes of the save's
game_db.dat (count 1, then the record as the file holds it), and the match
club's +0x1c is pointed at the record built. Only after play (the text
step), so the match itself is untouched; replay_pkm is not changed.

The byte span of each record in game_db.dat comes from a run of the same
reader over the whole table (spans(): the stream position at each record's
registration, 0079a7a0 put, which follows the record's id and uid), cached
in copy/replay/<save>/text_clubs.json. The table's start is comp_values.json's
"tables" entry. Read alone (count 1, the record), the reader stops after
the record: the table's tail is not asked for.

  copy/venv-oracle/bin/python -I tools/match-oracle/text_clubs.py <save dir>   (writes the spans)
"""
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import machine                                       # noqa: E402
from machine import OracleError                      # noqa: E402
import comp_values                                   # noqa: E402

READERS = dict(comp_values.TABLES)
TEAM_TABLES = comp_values.TEAM_TABLES              # (0x14 clubs, 0x2c nations)
SPAN_TABLES = TEAM_TABLES + (0x18,)                # and the competitions
# replay_pkm's names of the stand-in lists of those tables
STANDIN_NAMES = {'nations': 0x14, 'list2c': 0x2c}


def _db_file(save_dir):
    return os.path.join(save_dir, 'members', 'game_db.dat')


def _game_db(save_dir):
    d = open(_db_file(save_dir), 'rb').read()
    if d[0]:
        raise OracleError(f'{save_dir}: game_db.dat compressed')
    version, = struct.unpack_from('<H', d, 9)
    return d[comp_values.HEADER:], version


def _table(mc, db, dba, off, name):
    """A table as comp_values builds it: +0 main list, +8 itself, +0xc the
    added list; returns (table, the name of its main list in db.stored)."""
    t = mc.alloc(0x20)
    mc.w32(t, db.list_obj(name))
    db.list_obj(name + '.added', at=t + 0xc)
    mc.w32(t + 8, t)
    return t


def spans(save_dir):
    """{table offset: {index: [start, end]}} of the club, nation and competition records in
    game_db.dat's body (cached in <save>/text_clubs.json)."""
    p = os.path.join(save_dir, 'text_clubs.json')
    if os.path.exists(p):
        j = json.load(open(p))
        if all(f'{t:#x}' in j['spans'] for t in SPAN_TABLES):
            return {int(t, 16): {(k if k == 'tail' else int(k)): v for k, v in r.items()} for t, r in j['spans'].items()}
    import replay_pkm as R
    import machine_415
    body, version = _game_db(save_dir)
    tables = json.load(open(comp_values.comp_values_path(save_dir)))['tables']
    machine.HEAP_SIZE = max(machine.HEAP_SIZE, comp_values.HEAP)
    mc = machine_415.Machine415()
    A = machine_415.ADDR
    mc.reset_data()
    machine_415.install_tables(mc)
    st_box = {}
    marks = {}

    class Db(R.Database):
        def handle(self, vt, slot, pops, fn):
            if slot == 3 and pops == 12:          # list put(rec, i, flag): a record is complete
                inner = fn

                def fn(mc_, this, rec, i, flag, _inner=inner):
                    marks.setdefault(this, []).append((i, st_box['st'].pos))
                    return _inner(mc_, this, rec, i, flag)
            return super().handle(vt, slot, pops, fn)
    db = Db(mc)
    dba = A(R.DB)
    mc.w16(dba + 0xae, version)
    held = {}
    for off in READERS:                  # every table holder, as comp_values has them
        held[off] = _table(mc, db, dba, off, f'db+{off:#x}')
        mc.w32(dba + off, held[off])
    out = {}
    for off in SPAN_TABLES:
        p0, p1, n = tables[f'{off:#x}']
        t = held[off]
        st = R.Stream(mc, body, version, A(R.FILE_STREAM_VT), by_id=False)
        st.pos = p0
        st_box['st'] = st
        db.stream = st
        marks.clear()
        ok, _ = mc.call(READERS[off], [st.obj, dba, 1, 0], ecx=t, limit=4_000_000_000)
        if not ok & 0xff or st.pos != p1:
            raise OracleError(f'{save_dir}: table +{off:#x} read to {st.pos}, expected {p1}')
        seq = [x for lst in marks.values() for x in lst]
        seq.sort(key=lambda x: x[1])
        if len(seq) != n:
            raise OracleError(f'table +{off:#x}: {len(seq)} records registered of {n}')
        prev = p0 + 4
        recs = {}
        for i, pos in seq:
            recs[i] = [prev, pos]
            prev = pos
        # what the reader reads after the last record (the table's tail;
        # read_record's single record does not reach it)
        recs['tail'] = [prev, p1]
        out[off] = recs
    j = {'game_db': os.path.relpath(_db_file(save_dir), machine.ROOT), 'version': version,
         'source': 'original table readers in Unicorn (tools/match-oracle/text_clubs.py)',
         'spans': {f'{t:#x}': {str(k): v for k, v in r.items()} for t, r in out.items()}}
    json.dump(j, open(p + '.tmp', 'w'))
    os.replace(p + '.tmp', p)
    return out


def read_record(rp, save_dir, off, i, uid=None):
    """Database record i of table `off` read in the replay machine by the
    original table reader from the save's game_db.dat (count 1, then the
    record's bytes). Returns its address."""
    import replay_pkm as R
    mc, db, A = rp.mc, rp.db, rp.A
    body, version = _game_db(save_dir)
    sp = spans(save_dir)
    if off not in sp or i not in sp[off]:
        raise OracleError(f'record {i} of table +{off:#x} not in game_db.dat')
    s, e = sp[off][i]
    dba = A(R.DB)
    keep = mc.u16(dba + 0xae)
    mc.w16(dba + 0xae, version)                  # DATABASE +0xae: the version the readers test
    name = f'text db+{off:#x} {i} {len(db.stored)}'
    t = _table(mc, db, dba, off, name)
    st = R.Stream(mc, struct.pack('<i', 1) + body[s:e], version, A(R.FILE_STREAM_VT), by_id=False)
    keep_stream = db.stream
    db.stream = st
    # the reader registers the record through the database's own holder
    # (DB + off -> the table, +8): ours for the read, the replay's after
    keep_holder = mc.u32(dba + off)
    mc.w32(dba + off, t)
    try:
        ok, _ = mc.call(READERS[off], [st.obj, dba, 1, 0], ecx=t, limit=400_000_000)
    finally:
        db.stream = keep_stream
        mc.w16(dba + 0xae, keep)
        mc.w32(dba + off, keep_holder)
    got = dict(db.stored.get(name, {}), **db.stored.get(name + '.added', {}))
    if st.pos != len(st.data) or len(got) != 1:
        raise OracleError(f'record {i} of table +{off:#x}: read failed ({st.pos} of {len(st.data)}, '
                          f'returned {ok & 0xff}, registered {sorted(got)})')
    # registered as the reader's first record: its index +8 is the running
    # index (0); the game's record has its place in the table there
    (_, obj), = got.items()
    mc.w32(obj + 8, i)
    # the uid the save's database gives that index (comp_values.json)
    cv = json.load(open(comp_values.comp_values_path(save_dir)))
    want = (cv.get('teams', {}).get(f'{off:#x}', {}).get(str(i)) or {}).get('uid')
    if want is None and f'{off:#x}' in cv.get('refs', {}):
        want = cv['refs'][f'{off:#x}'][i]
    if want is None and off == 0x18:
        want = cv['competitions'][str(i)]['uid']
    if want is not None and mc.i32(obj + 4) != want:
        raise OracleError(f'record {i} of table +{off:#x}: uid {mc.i32(obj + 4)}, save database {want}')
    # the database's link pass (0072ca20: vtable +0x10 with (1, the
    # database, flag)): with the flag 0 a CLUB links only its nation (+0x9c,
    # 00731980 on the database), a COMP its +0x48 / +0x4c / +0x50, through
    # the replay's database lists (stand-ins, given the uids the save's
    # database has: comp_values refs)
    # (a COMP's +0x48 is an index into DB+0x1c; a NATION links +0x88, +0x8c,
    # +0xa0, its list at +0x94 and +0xc0 through DB+0x1c, +0x50, +0x10, +0x28
    # and +0x58 (0075c850: 00731830, 007319f0, 007316e0, 00731910,
    # 00731ad0). Tables replay_pkm does not stand in for get a stand-in
    # table, after play; the names the builder writes are the record's own)
    for hold in (0x1c, 0x10, 0x28, 0x50, 0x58):
        if not mc.u32(dba + hold):
            db.table_at(dba + hold, f'db+{hold:#x}')
    mc.call(mc.u32(mc.u32(obj) + 0x10), [1, dba, 0], ecx=obj, limit=50_000_000)
    standin_uids(rp, cv)
    if uid is not None and mc.i32(obj + 4) != uid:
        raise OracleError(f'record {i} of table +{off:#x}: uid {mc.i32(obj + 4)}, archive {uid}')
    return obj


# replay_pkm's stand-in list names -> the table whose uids comp_values keeps
REF_NAMES = {'nations': 0x14, 'list2c': 0x2c, 'db+0x1c': 0x1c, 'db+0x2c': 0x2c, 'db+0x14': 0x14}


def standin_uids(rp, cv):
    """Stand-ins of the club, nation and 0x1c tables whose uid was never
    read get the uid the save's database gives their index (their slot 2
    answers it; otherwise a placeholder would be made up)."""
    mc, db = rp.mc, rp.db
    for kind, a in list(db.objects.items()):
        t = REF_NAMES.get(str(kind[0]).split('.')[0])
        uids = cv.get('refs', {}).get(f'{t:#x}') if t is not None else None
        if uids is None or a in db.uids or not isinstance(kind[1], int) or not 0 <= kind[1] < len(uids):
            continue
        db.uids[a] = uids[kind[1]]
        mc.w32(a + 4, uids[kind[1]])


def _standin(db, a, names):
    """(table offset, index) of a stand-in of one of `names` (a table's main
    list or its added list: the same database index either way), else None."""
    kind = db.kinds.get(a)
    base = kind[0].split('.')[0] if kind else None
    return (names[base], kind[1]) if base in names else None


def attach(rp, m, save_dir):
    """Point both match clubs' +0x1c (MATCH +0x88/+0x8c -> +0x4a8 -> +0x1c)
    at their database record read by the original table reader from the
    save's game_db.dat. Call after play only. Returns [(side, table, index,
    record address) or (side, reason)]."""
    mc, db = rp.mc, rp.db
    out = []
    for side in (0, 1):
        club = mc.u32(mc.u32(m + 0x88 + 4 * side) + 0x4a8)
        rec = mc.u32(club + 0x1c) if club else 0
        si = _standin(db, rec, STANDIN_NAMES)
        if si is None:
            out.append((side, f'+0x1c {rec:#x} is not a club or nation stand-in ({db.kinds.get(rec)})'))
            continue
        obj = read_record(rp, save_dir, si[0], si[1], db.uids.get(rec))
        mc.w32(club + 0x1c, obj)
        out.append((side, si[0], si[1], obj))
    return out


def attach_competition(rp, m, save_dir):
    """MATCH +0x18 (the competition, a stand-in COMP of DB+0x18 with the
    save's scalar fields) pointed at the record read from game_db.dat, for
    the <c> tag. After play only. [table, index, address] or a reason."""
    mc, db = rp.mc, rp.db
    rec = mc.u32(m + 0x18)
    si = _standin(db, rec, {'competitions': 0x18})
    if si is None:
        return f'+0x18 {rec:#x} is not a competition stand-in ({db.kinds.get(rec)})'
    if not os.path.exists(os.path.join(save_dir, 'members', 'game_db.dat')):
        return 'no game_db.dat'
    obj = read_record(rp, save_dir, si[0], si[1], db.uids.get(rec))
    mc.w32(m + 0x18, obj)
    return [si[0], si[1], obj]


if __name__ == '__main__':
    for d in sys.argv[1:]:
        s = spans(d)
        print(d, {f'{t:#x}': len(r) for t, r in s.items()})
