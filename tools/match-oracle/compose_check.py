#!/usr/bin/env python3
"""P6-N1: the original's side for new matches composed from real archives
(src/io/compose.js, tools/match-oracle/compose_new.js).

  roundtrip  The original MATCH::unpack (008e87c0) of a real archive in
             Unicorn, then the original MATCH::pack (008dabe0) of that MATCH
             into a FILE_STREAM in reference-by-id mode: the bytes written
             must be the archive's body, byte for byte. This is what lets a
             new match be written at the stream level (compose.js).
               compose_check.py roundtrip --save 222 [--ids 1050,1051] [--every K]
  fixed      The same for a composed archive: the original reads it to its
             last byte and packs it back unchanged.
               compose_check.py fixed --n 1 [--n 2 ...]
  run        The whole match of a composed archive in the original, as
             whole_js.py run does for a real one (snap.json.gz, orig.json.gz),
             and its Stage B world (pre.json.gz) for match-run.js --pkm, in
             copy/wholejs/new-<n>-<900000+n>-on/ (save 'new-<n>', archive id
             900000+n, as the new archive is named). +0x27 is restored ('on'): the game
             builds such a match itself (008e97c0, create_squad 00964720),
             no human club plays and nothing is replayed from a session. A
             match with a human side (--name new-<n>-human-<side>) is 'off':
             the game plays it in a MATCH_SESSION rebuilt from the archive.
               compose_check.py run --n 1 [--every 500]
             then: node src/io/match-run.js copy/wholejs/new-1-900001-on --pkm

--drop K (roundtrip, fixed): remove byte K of the archive's body before the
original reads it (a splice one byte off): a negative control, the check
must then fail. (A changed value byte is not one: unpack and pack carry any
value through, which is why the check is about structure.)
Output is derived from the original program and the saves: it stays under
copy/.
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import oracle_lib                                     # noqa: E402
import replay_pkm                                     # noqa: E402
from machine import ROOT                              # noqa: E402
from replay_pkm import Stream, read_pkm_file, FILE_STREAM_VT, PKM_HEADER   # noqa: E402

MATCH_PACK = 0x008dabe0          # 4.1.5 MATCH::pack (called at the exe's own address)
NEW = os.path.join(ROOT, 'copy', 'new-matches')


def pack_roundtrip(members, pkm, drop=None):
    """(ok, body, packed, first differing offset or None)."""
    rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=False)
    data, version = read_pkm_file(pkm)
    if drop is not None:
        os.makedirs(os.path.join(NEW, 'drop'), exist_ok=True)
        tmp = os.path.join(NEW, 'drop', 'match_0.pkm')
        raw = bytearray(open(pkm, 'rb').read())
        del raw[PKM_HEADER + drop]
        open(tmp, 'wb').write(raw)
        pkm = tmp
        data = bytes(raw[PKM_HEADER:])
    try:
        m = rp.build(pkm, start=False)
    except Exception as e:                   # an archive the original cannot read
        return False, data, b'', f'unpack: {e}'
    mc = rp.mc
    st = Stream(mc, b'', version, rp.A(FILE_STREAM_VT), by_id=True, write=True)
    rp.db.stream = None
    ok, _ = mc.call(MATCH_PACK, [st.obj], ecx=m, limit=500_000_000)
    out = bytes(st.out)
    first = next((i for i in range(min(len(out), len(data))) if out[i] != data[i]), None)
    if first is None and len(out) != len(data):
        first = min(len(out), len(data))
    if rp.db.placeholders:
        return False, data, out, f'placeholder uids asked: {rp.db.placeholders}'
    return bool(ok & 0xff) and first is None, data, out, first


def cmd_roundtrip(a):
    members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    ids = [int(x) for x in a.ids.split(',')] if a.ids else sorted(
        int(f[6:-4]) for f in os.listdir(members) if f.startswith('match_') and f.endswith('.pkm'))
    ids = ids[::a.every]
    bad = 0
    t0 = time.time()
    for aid in ids:
        ok, data, out, first = pack_roundtrip(members, os.path.join(members, f'match_{aid}.pkm'), a.drop)
        if not ok:
            bad += 1
            print(f'{a.save}/{aid}: DIFFERS at {first} ({len(out)} of {len(data)} bytes)')
    print(f'{a.save}: {len(ids) - bad}/{len(ids)} archives packed back byte for byte, {time.time() - t0:.0f} s')
    return 1 if bad else 0


def meta(n):
    key = n if isinstance(n, str) else f'new-{n}'
    return json.load(open(os.path.join(NEW, key, 'meta.json')))


def cmd_fixed(a):
    bad = 0
    for n in (a.name or a.n):
        mt = meta(n)
        members = os.path.join(ROOT, mt['members'])
        ok, data, out, first = pack_roundtrip(members, os.path.join(ROOT, mt['pkm']), a.drop)
        print(f"{mt.get('key', n)} ({mt['home']['name']} v {mt['away']['name']}): "
              + ('read to its end and packed back byte for byte' if ok else f'DIFFERS at {first}')
              + f' ({len(data)} bytes)')
        bad += not ok
    return 1 if bad else 0


def cmd_run(a):
    import whole_js
    import groups_p3sim2 as S2
    from unicorn import UC_HOOK_CODE
    n = (a.name or a.n)[0]
    mt = meta(n)
    key = mt.get('key') or f'new-{n}'
    members = os.path.join(ROOT, mt['members'])
    pkm = os.path.join(ROOT, mt['pkm'])

    class Args:
        pass
    ar = Args()
    # A match with a human side is played by a MATCH_SESSION rebuilt from
    # the archive (replay_pkm.played_in_session): +0x27 stays unset ('off').
    restore = not mt.get('human')
    ar.save, ar.id, ar.restore = key, mt['id'], 'on' if restore else 'off'
    ar.every, ar.dump_at, ar.dump_end = a.every, '', a.dump_end
    whole_js.wait_shadow()
    # Stage B world: the replay machine before the MATCH exists (whole_js.pre)
    oracle_lib.set_target('4.1.5')
    rp0 = replay_pkm.Replay(members, '4.1.5', restore_is_away=restore)
    rec0 = whole_js.Recorder.__new__(whole_js.Recorder)
    rec0.a, rec0.rp, rec0.mc = ar, rp0, rp0.mc
    rec0.pristine = S2.pristine_image()
    doc = rec0.state_doc(rp0.mc, 0, 'pre')
    doc['format'] = 'wholejs-pre-1'
    doc['tactic_library'] = rec0.tactic_library()
    doc['restore_is_away'] = restore
    kits = {}
    for table in (rp0.teams or {}).values():
        for r in table.values():
            u = str(r['uid'])
            if u in kits and kits[u] != r['kits']:
                kits[u] = None
            else:
                kits.setdefault(u, r['kits'])
    doc['club_kits'] = {u: k for u, k in kits.items() if k is not None}
    doc['pkm'] = os.path.relpath(pkm, ROOT)
    doc['new_match'] = {'n': n, 'save': mt['save'], 'members': mt['members']}
    out = os.path.join(whole_js.OUT, f'{ar.save}-{ar.id}-{ar.restore}')
    os.makedirs(out, exist_ok=True)
    whole_js.dump_json(os.path.join(out, 'pre.json.gz'), doc)
    del rp0, rec0
    # the whole match in the original (whole_js.Recorder.run with this archive)
    rec = whole_js.Recorder(ar)
    rec.pristine = S2.pristine_image()
    rec.t_start = time.time()
    rec.rp = rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=restore)
    rec.mc = mc = rp.mc
    rec.m = m = rp.build(pkm)
    mc.uc.hook_add(UC_HOOK_CODE, rec.head, begin=whole_js.LOOP, end=whole_js.LOOP)
    eax = rp.run(m)
    t_play = time.time() - rec.t_start
    res = rp.result(m)
    end = {'row': [mc.i32(m + 0xb0), mc.i32(m + 0xac), mc.u32(m + 0x6c8),
                   mc.u8(mc.u32(m + 0x88) + 0x4ac), mc.u8(mc.u32(m + 0x8c) + 0x4ac), mc.brk,
                   whole_js.objects_crc(mc, m)],
           'full': rec.full_fp(mc, m), 'eax': eax}
    if a.dump_end:
        whole_js.dump_json(os.path.join(rec.out, 'state-end.json.gz'), rec.state_doc(mc, m, 'end'))
    pack_ft = rp.stats_record(m)
    rp.after_match(m, mt['id'])
    pack_post = rp.stats_record(m)
    odoc = {'format': 'wholejs-orig-1', 'save': ar.save, 'id': ar.id, 'restore': ar.restore, 'match': m,
            'every': a.every, 'result': res, 'end': end,
            'fields': ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'],
            'ticks': rec.rows, 'full': rec.full,
            'pack_full_time': pack_ft.hex(), 'pack_after_post_match': pack_post.hex(),
            'saved': None, 'new_match': doc['new_match'],
            'seconds': {'total': round(time.time() - rec.t_start, 1), 'to_snapshot': rec.snap_seconds,
                        'build_and_play': round(t_play, 1), 'fingerprints': round(rec.t_fp, 1)}}
    whole_js.dump_json(os.path.join(rec.out, 'orig.json.gz'), odoc)
    print(f"{key} ({mt['home']['name']} v {mt['away']['name']}): original {res['score'][0]}-{res['score'][1]} "
          f"(half time {res['half_time'][0]}-{res['half_time'][1]}), tick {res['tick']}, "
          f"{len(rec.rows)} loop heads, {odoc['seconds']}")
    return 0


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd')
    r = sub.add_parser('roundtrip')
    r.add_argument('--save', default='222')
    r.add_argument('--ids', default='')
    r.add_argument('--every', type=int, default=1)
    r.add_argument('--drop', type=int, default=None)
    f = sub.add_parser('fixed')
    f.add_argument('--n', type=int, action='append')
    f.add_argument('--name', action='append', help='new-<n>-human-<side>')
    f.add_argument('--drop', type=int, default=None)
    w = sub.add_parser('run')
    w.add_argument('--n', type=int, action='append')
    w.add_argument('--name', action='append', help='new-<n>-human-<side>')
    w.add_argument('--every', type=int, default=500)
    w.add_argument('--dump-end', action='store_true')
    a = ap.parse_args(argv)
    oracle_lib.set_target('4.1.5')
    if a.cmd == 'roundtrip':
        return cmd_roundtrip(a)
    if a.cmd == 'fixed':
        return cmd_fixed(a)
    if a.cmd == 'run':
        return cmd_run(a)
    ap.print_help()
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
