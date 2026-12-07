"""Read the save's competition records with the original database reader.

A match archive (.pkm) names its competition by index only; the record itself
lives in the save's database (game_db.dat), and the engine reads one field of
it at kick-off: the u16 at +0x60 (00901bc0 at 00901f6c compares it with the
players' reputations and may take a 30-point roll). This tool runs the
original 4.1.5 table readers of DATABASE::load (00749ae0) in Unicorn over the
save's game_db.dat, as far as the competition table:

  header   u32 (+0xa4), four SI_DATEs and a u8 (0072be60; parsed here)
  DB+0xc   00742600   awards            (791 in save 222)
  DB+0x10  00743220   (11,351 records)
  DB+0x14  00742e10   (1,444 records)
  DB+0x18  00743620   competitions: COMP, read by COMP::vf3 0072af80
  DB+0x1c  00743a20, DB+0x20 00743e20, DB+0x24 00744220, DB+0x28 00744620,
  DB+0x2c  00744a20   nations (230 in save 222)

A COMP holds three record references as indexes in the file, which the
database's link pass (COMP::vf4 0072aa60) turns into pointers: +0x48 into
DB+0x1c (00731830), +0x4c into the nations DB+0x2c (00731980), +0x50 into the
clubs DB+0x14 (00731750); -1 becomes a null pointer. +0x10 goes to DB+0x6c
(00731de0, a later table not read here). The match code compares such a
record's uid (vtable slot 2) with people's and teams' nation uids (e.g. the
post-match manager step 009675a0 asks the competition's nation), so the uids
of the three tables are kept too ('refs': table offset -> uid by index).

The club (DB+0x14, CLUB) and nation (DB+0x2c, NATION) tables also give,
per record ('teams': table -> index -> {uid, x10, kits}), the byte +0x10
(0 for a club, 1 for a nation; TEAM_BASE's constructor 0074d1a0 copies it to
+0x24) and the kits: a list at +0x40 (count +0x48, 8-byte entries read
through the list's get, vtable +0x24). MATCH::start asks kit 0 of both
teams (0074d390 / 0074d370 -> 00752a60 / 00752a00 on the archive club's
+0x1c, a record of one of these tables) for the team colours it stores in
MATCH_STATS; replay_pkm gives its club and nation stand-ins these values.

Each table is the original's polymorphic reader (u32 count, then per record
a type byte, the record's own reader and DATABASE_RECORD's id and uid). The
lists are replay_pkm's stand-in lists, so a reader that reaches outside the
stream (a database call not served) stops with the slot it called. The record
readers ask the stream for its file version (FILE_STREAM slot 4); see
replay_pkm.version_offset.

Output per save: <save dir>/comp_values.json (index -> uid and the scalar
fields of the COMP record). All of it is derived from the save and stays
under copy/.

The value a match actually read is in its archive: the game's match build
(008e97c0) copies the competition's +0x60 to MATCH +0x3e, and MATCH::pack
stores it, so replay_pkm takes it from there. The save's record holds the
value at save time, which can have changed since an older match was played.
--archives compares the two for every .pkm of a save (MATCH::unpack only, no
match run) and writes <save dir>/comp_archive.tsv:
  id  competition  x60_archive  x60_save  error

  copy/venv-oracle/bin/python -I tools/match-oracle/comp_values.py copy/replay/222 [more save dirs]
  ... comp_values.py --all          every copy/replay/<save> with members/game_db.dat
  ... comp_values.py --all --archives
"""
import argparse
import glob
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine                                   # noqa: E402
from machine import OracleError                  # noqa: E402

HEADER = 12              # game-file header (compression, ".dat", u16 version, u8)
DB_HEADER = 25           # 0072be60: u32 +0xa4, SI_DATE +0xd0, +0xdc, u8 +0xe8, SI_DATE +0xb0, +0xbc
TABLES = ((0x0c, 0x00742600), (0x10, 0x00743220), (0x14, 0x00742e10), (0x18, 0x00743620),
          (0x1c, 0x00743a20), (0x20, 0x00743e20), (0x24, 0x00744220), (0x28, 0x00744620),
          (0x2c, 0x00744a20))
COMP_TABLE = 0x18
# COMP field -> the DB table its index refers to (COMP::vf4 0072aa60)
COMP_REFS = {0x48: 0x1c, 0x4c: 0x2c, 0x50: 0x14}
REF_TABLES = sorted(set(COMP_REFS.values()))
# Tables whose records an archive's TEAM_BASE points at (+0x1c): clubs and nations
TEAM_TABLES = (0x14, 0x2c)
# Scalar fields of a COMP record (COMP::vf3 0072af80, in read order).
COMP_FIELDS = (('x60', 0x60, 'h'), ('x63', 0x63, 'B'), ('x64', 0x64, 'B'), ('x48', 0x48, 'i'),
               ('x4c', 0x4c, 'i'), ('x50', 0x50, 'i'), ('x10', 0x10, 'i'), ('x14', 0x14, 'i'),
               ('x65', 0x65, 'B'))
ROOT = machine.ROOT
REPLAY_DIR = os.path.join(ROOT, 'copy', 'replay')
HEAP = 0x20000000        # the four tables allocate about 100 MB on the bump heap


def read_db_header(body):
    """0072be60's fields, version 147 (two SI_DATE pairs: u8 slot, u16 day, u16 year)."""
    def date(p):
        slot, day, year = struct.unpack_from('<BHH', body, p)
        return [slot, day, year]
    return {'xa4': struct.unpack_from('<I', body, 0)[0], 'xd0': date(4), 'xdc': date(9),
            'xe8': body[14], 'xb0': date(15), 'xbc': date(20)}


def read_competitions(game_db):
    """Run the original table readers up to the competition table. Returns
    (header, {index: {uid, id, fields...}}, per-table byte ranges)."""
    import replay_pkm as R
    import machine_415
    d = open(game_db, 'rb').read()
    if d[0]:
        raise OracleError(f'{game_db}: compressed')
    version, = struct.unpack_from('<H', d, 9)
    if version < 0x90:
        raise OracleError(f'{game_db}: database version {version}; the header layout here is for >= 0x90')
    body = d[HEADER:]
    machine.HEAP_SIZE = max(machine.HEAP_SIZE, HEAP)
    mc = machine_415.Machine415()
    A = machine_415.ADDR
    mc.reset_data()
    machine_415.install_tables(mc)
    db = R.Database(mc)
    dba = A(R.DB)
    tables = {}
    for off, _ in TABLES:
        # A table: +0 main list, +8 the table itself (record readers register
        # through it, 00775af0), +0xc list of added records.
        t = mc.alloc(0x20)
        mc.w32(t, db.list_obj(f'db+{off:#x}'))
        db.list_obj(f'db+{off:#x}.added', at=t + 0xc)
        mc.w32(t + 8, t)
        mc.w32(dba + off, t)
        tables[off] = t
    mc.w16(dba + 0xae, version)            # DATABASE +0xae: the version record readers test
    st = R.Stream(mc, body, version, A(R.FILE_STREAM_VT), by_id=False)
    db.stream = st
    header = read_db_header(body)
    st.pos = DB_HEADER
    spans = {}
    for off, fn in TABLES:
        if off == 0x24 and version < 0x25:      # DATABASE::load reads it from version 0x25
            continue
        p0 = st.pos
        n, = struct.unpack_from('<i', body, p0)
        mc.fault = None
        ok, _ = mc.call(fn, [st.obj, dba, 1, 0], ecx=tables[off], limit=4_000_000_000)
        stored = db.stored.get(f'db+{off:#x}', {})
        if not ok & 0xff or len(stored) != n:
            raise OracleError(f'{game_db}: table +{off:#x} ({fn:#x}) read {len(stored)} of {n} records '
                              f'(bytes {p0}..{st.pos})')
        spans[f'{off:#x}'] = [p0, st.pos, n]
    comps = {}
    for i, o in sorted(db.stored[f'db+{COMP_TABLE:#x}'].items()):
        rec = {'uid': mc.i32(o + 4), 'id': mc.i32(o + 8)}
        for name, off, fmt in COMP_FIELDS:
            rec[name] = struct.unpack('<' + fmt, mc.read(o + off, struct.calcsize(fmt)))[0]
        comps[i] = rec
    refs = {f'{off:#x}': [mc.i32(o + 4) for _, o in sorted(db.stored[f'db+{off:#x}'].items())]
            for off in REF_TABLES}
    for off in REF_TABLES:
        if sorted(db.stored[f'db+{off:#x}']) != list(range(len(refs[f'{off:#x}']))):
            raise OracleError(f'{game_db}: table +{off:#x} indexes are not 0..n-1')
    teams = {}
    out = mc.alloc(16)
    for off in TEAM_TABLES:
        recs = teams[f'{off:#x}'] = {}
        for i, o in sorted(db.stored[f'db+{off:#x}'].items()):
            n = mc.i8(o + 0x48)
            ks = []
            for k in range(max(0, n)):
                mc.call(mc.u32(mc.u32(o + 0x40) + 0x24), [out, k], ecx=o + 0x40)
                ks.append([mc.u32(out), mc.u32(out + 4)])
            recs[str(i)] = {'uid': mc.i32(o + 4), 'x10': mc.u8(o + 0x10), 'kits': ks}
    return header, comps, spans, refs, teams


def comp_values_path(save_dir):
    return os.path.join(save_dir, 'comp_values.json')


def load(save_dir):
    """{competition index: record} for a save (save dir or its members dir),
    or None if comp_values.json has not been written."""
    for d in (save_dir, os.path.dirname(os.path.abspath(save_dir))):
        p = comp_values_path(d)
        if os.path.exists(p) and os.path.isdir(os.path.join(d, 'members')):
            j = json.load(open(p))
            return {int(k): v for k, v in j['competitions'].items()}
    return None


def load_teams(save_dir):
    """{table offset: {index: {'uid', 'x10', 'kits'}}} of the club (DB+0x14)
    and nation (DB+0x2c) records, or None."""
    for d in (save_dir, os.path.dirname(os.path.abspath(save_dir))):
        p = comp_values_path(d)
        if os.path.exists(p) and os.path.isdir(os.path.join(d, 'members')):
            j = json.load(open(p))
            if 'teams' not in j:
                return None
            return {int(t, 16): {int(k): v for k, v in recs.items()} for t, recs in j['teams'].items()}
    return None


def load_refs(save_dir):
    """{table offset: [uid by index]} of the tables a COMP refers to, or None
    (comp_values.json written before the references were kept)."""
    for d in (save_dir, os.path.dirname(os.path.abspath(save_dir))):
        p = comp_values_path(d)
        if os.path.exists(p) and os.path.isdir(os.path.join(d, 'members')):
            j = json.load(open(p))
            return {int(k, 16): v for k, v in j['refs'].items()} if 'refs' in j else None
    return None


def run(save_dir):
    t0 = time.time()
    game_db = os.path.join(save_dir, 'members', 'game_db.dat')
    header, comps, spans, refs, teams = read_competitions(game_db)
    out = {'save': os.path.basename(os.path.abspath(save_dir)), 'game_db': os.path.relpath(game_db, ROOT),
           'source': 'original 4.1.5 table readers in Unicorn (tools/match-oracle/comp_values.py)',
           'header': header, 'tables': spans, 'competitions': {str(k): v for k, v in comps.items()},
           'refs': refs, 'teams': teams}
    p = comp_values_path(save_dir)
    json.dump(out, open(p + '.tmp', 'w'), indent=0)
    os.replace(p + '.tmp', p)
    return out, time.time() - t0


def archive_values(save_dir, every=40):
    """[(id, competition index, x60 archive, x60 save, error)]
    for every .pkm of a save. A Replay is reused for `every` archives (its
    database stand-ins only grow; the competition's +0x60 is rewritten from
    each archive by build)."""
    import replay_pkm as R
    members = os.path.join(save_dir, 'members')
    saved = load(save_dir) or {}
    ids = sorted(int(os.path.basename(p)[6:-4]) for p in glob.glob(os.path.join(members, 'match_*.pkm')))
    rows, rp = [], None
    for k, aid in enumerate(ids):
        if k % every == 0:
            rp = R.Replay(members, '4.1.5', save_competitions=False)
        try:
            m = rp.build(os.path.join(members, f'match_{aid}.pkm'), start=False)
        except OracleError as e:
            rows.append((aid, None, None, None, str(e)[:80]))
            rp = R.Replay(members, '4.1.5', save_competitions=False)
            continue
        comp = rp.mc.u32(m + 0x18)
        kind = rp.db.kinds.get(comp)
        i = kind[1] if kind and kind[0] == 'competitions' else None
        rec = saved.get(i) or {}
        rows.append((aid, i, rp.mc.i16(m + 0x3e), rec.get('x60'), ''))
    p = os.path.join(save_dir, 'comp_archive.tsv')
    with open(p + '.tmp', 'w') as f:
        f.write('id\tcompetition\tx60_archive\tx60_save\terror\n')
        for r in rows:
            f.write('\t'.join('' if v is None else str(v) for v in r) + '\n')
    os.replace(p + '.tmp', p)
    return rows


def run_archives(save_dir):
    t0 = time.time()
    rows = archive_values(save_dir)
    return os.path.basename(os.path.abspath(save_dir)), rows, time.time() - t0


def main():
    from concurrent.futures import ProcessPoolExecutor
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('saves', nargs='*', help='save dirs (copy/replay/<save>)')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--archives', action='store_true',
                    help="compare each archive's MATCH +0x3e with the save's record (comp_archive.tsv)")
    a = ap.parse_args()
    saves = list(a.saves)
    if a.all:
        saves += sorted(os.path.dirname(os.path.dirname(p))
                        for p in glob.glob(os.path.join(REPLAY_DIR, '*', 'members', 'game_db.dat')))
    if a.archives:
        with ProcessPoolExecutor(a.jobs) as ex:
            for name, rows, secs in ex.map(run_archives, saves):
                ok = [r for r in rows if r[1] is not None]
                same = sum(r[2] == r[3] for r in ok)
                print(f'{name}: {len(rows)} archives, {len(rows) - len(ok)} unreadable, x60 archive == save '
                      f'{same}/{len(ok)}, {secs:.0f}s', flush=True)
        return
    with ProcessPoolExecutor(a.jobs) as ex:
        for s, (out, secs) in zip(saves, ex.map(run, saves)):
            c = out['competitions']
            print(f"{out['save']}: {len(c)} competitions, tables {out['tables']}, {secs:.0f}s", flush=True)


if __name__ == '__main__':
    main()
