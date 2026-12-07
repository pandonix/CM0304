"""Name the fields where a replay's packed MATCH_STATS differs from the save.

The record layout is MATCH_STATS::pack (4.1.5 008c20e0), decoded by
tools/cm0304_matchstats.py (read only here). This walks the same layout and
labels every byte offset of the 3,806-byte pack, so a byte run from
replay_pkm.compare_stats becomes field names (team / player slot / field).

  copy/venv-oracle/bin/python -I tools/match-oracle/stats_fields.py <replay json> [--save-dir D]
      per field: matches where it differs, bytes, sample (replay, save) values
"""
import argparse
import collections
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def layout():
    """[(offset, size, name)] of the packed record (3,806 bytes + i32 link)."""
    out = []
    p = 0

    def f(n, name):
        nonlocal p
        out.append((p, n, name))
        p += n
    f(1, 'xe9')
    f(4, 'result.id')
    for side in 'ab':
        for i in range(6):
            f(1, f'result.score_{side}[{i}]')
    for n, name in [(2, 'fx.competition'), (2, 'fx.x08'), (1, 'fx.x0c'), (1, 'fx.club_mode'),
                    (4, 'fx.home'), (1, 'fx.first_leg_home'), (1, 'fx.x15'), (1, 'fx.mode2'),
                    (4, 'fx.away'), (1, 'fx.first_leg_away'), (1, 'fx.x1d'),
                    (1, 'fx.date.slot'), (2, 'fx.date.day'), (2, 'fx.date.year'),
                    (2, 'fx.date2.day'), (2, 'fx.date2.year'), (2, 'fx.x38'), (4, 'fx.referee'),
                    (1, 'fx.ref_mode'), (2, 'fx.x3c[0]'), (2, 'fx.x3c[1]'), (2, 'fx.x3c[2]'),
                    (1, 'fx.x48[0]'), (1, 'fx.x48[1]'), (1, 'fx.x48[2]'), (2, 'fx.x4c'),
                    (4, 'fx.x4e'), (2, 'fx.x60'), (4, 'fx.attendance'), (4, 'fx.home_fans'),
                    (4, 'fx.away_fans')]:
        f(n, name)
    for i in range(5):
        for k, t in enumerate(('x78', 'x8c', 'xa0', 'xb4')):
            f(4, f'periods.{t}[{i}]')
    f(4, 'xc8')
    f(4, 'xcc')
    f(4, 'player_of_match(xd0)')
    for i in range(3):
        f(4, f'xd4[{i}]')
    f(1, 'xe0')
    f(2, 'length(xe2)')
    f(2, 'xe4')
    f(2, 'xe6')
    f(1, 'xe8')
    f(1, 'incident_count')
    for i in range(50):
        for n, name in [(1, 'team'), (1, 'slot'), (1, 'type'), (4, 'clock'), (1, 'minute'),
                        (4, 'x'), (4, 'y')]:
            f(n, f'inc[{i}].{name}')
    for t in range(2):
        f(4, f'T{t}.x04')
        for off in range(0x08, 0x1a):
            f(1, f'T{t}.b{off:02x}')
        for off in range(0x1e, 0x2c, 2):
            f(2, f'T{t}.w{off:02x}')
        for i in range(5):
            for tab in ('a', 'b', 'c', 'd'):
                f(4, f'T{t}.periods.{tab}[{i}]')
        f(2, f'T{t}.colour0')
        f(2, f'T{t}.colour1')
        f(1, f'T{t}.x88')
        for i in range(11):
            f(2, f'T{t}.pair[{i}].a')
            f(2, f'T{t}.pair[{i}].b')
        f(4, f'T{t}.xb8')
        f(4, f'T{t}.xbc')
        for i in range(4):
            f(2, f'T{t}.xc0[{i}]')
        for s in range(23):
            P = f'T{t}.P{s}.'
            f(4, P + 'person')
            f(1, P + 'x08')
            f(1, P + 'x09')
            f(2, P + 'x0a')
            for off in range(0x0c, 0x23):
                f(1, P + f'b{off:02x}')
            f(4, P + 'x2c')
            for off in (0x24, 0x26, 0x28):
                f(2, P + f'w{off:02x}')
            for off in (0x32, 0x33, 0x34, 0x30, 0x31, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b):
                f(1, P + f'b{off:02x}')
    f(4, 'archive_id(x12b8)')
    f(4, 'x12b0(005ca220)')
    f(2, 'x12b4')
    f(2, 'x12b6')
    assert p == 3806, p
    return out


LAYOUT = layout()
BY_BYTE = {}
for off, n, name in LAYOUT:
    for i in range(n):
        BY_BYTE[off + i] = (off, n, name)


def value(rec, off, n):
    return int.from_bytes(rec[off:off + n], 'little', signed=False)


def field_diffs(got, saved):
    """[(name, replay value, save value)] of every field that differs (bytes 1..4,
    the record's archive id, excluded as in compare_stats)."""
    out = []
    for off, n, name in LAYOUT:
        if name == 'result.id':
            continue
        if got[off:off + n] != saved[off:off + n]:
            out.append((name, value(got, off, n), value(saved, off, n)))
    return out


def generic(name):
    """Field name with team / slot / incident index folded."""
    import re
    name = re.sub(r'T\d\.', 'T.', name)
    name = re.sub(r'P\d+\.', 'P.', name)
    name = re.sub(r'inc\[\d+\]', 'inc[]', name)
    name = re.sub(r'\[\d+\]', '[]', name)
    return name


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('replay_json')
    ap.add_argument('--save-dir', help='members dir (default: <json dir>/members)')
    ap.add_argument('--per-match', action='store_true')
    a = ap.parse_args()
    import replay_pkm
    rs = json.load(open(a.replay_json))
    sd = a.save_dir or os.path.join(os.path.dirname(os.path.abspath(a.replay_json)), 'members')
    saved = replay_pkm.stats_records(sd)
    agg = collections.defaultdict(lambda: [0, 0, []])
    for r in rs:
        if 'stats_record' not in r:
            continue
        got = bytes.fromhex(r['stats_record'])
        d = field_diffs(got, saved[r['id']])
        if a.per_match:
            print(r['id'], len(d), d[:60])
        seen = set()
        for name, gv, sv in d:
            g = generic(name)
            if g not in seen:
                agg[g][0] += 1
                seen.add(g)
            agg[g][1] += 1
            if len(agg[g][2]) < 6:
                agg[g][2].append((r['id'], name, gv, sv))
    for g, (nm, nf, smp) in sorted(agg.items(), key=lambda x: -x[1][0]):
        print(f'{g:28s} matches {nm:3d} fields {nf:4d}  {smp}')


if __name__ == '__main__':
    main()
