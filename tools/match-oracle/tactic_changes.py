"""List the archived matches whose .pkm carries touchline changes.

MATCH::unpack reads the tactic-change log at the end of an archive (008e2610)
onto the MATCH's change list (+0x4276c: storage +4, i16 count +8); each record
starts with a u8 kind (2 player tactics, 3 team tactics, 4 substitution,
5 roles, 6 injured player). The game plays these at their tick through
MATCH::process_tactical_change (008df600); a roles change (kind 5) looks its
captain up in the people table (008df9d3 -> 004047b0). This runs the original
unpack only (no match), reusing one Replay per batch of archives.

  copy/venv-oracle/bin/python -I tools/match-oracle/tactic_changes.py <save> [--human] [--limit N]
      prints 'id human kinds' and writes copy/replay/p2v/tactic-changes-<save>.tsv
"""
import argparse
import glob
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import machine                       # noqa: E402
import replay_pkm as rp              # noqa: E402

CHANGES = 0x4276c


def scan(members, ids, every=40):
    out, r = [], None
    for k, aid in enumerate(ids):
        if r is None or k % every == 0:
            r = rp.Replay(members, '4.1.5')
        try:
            m = r.build(os.path.join(members, f'match_{aid}.pkm'), start=False)
        except machine.OracleError as e:
            out.append((aid, None, str(e)[:80]))
            r = None
            continue
        mc = r.mc
        n = mc.i16(m + CHANGES + 8)
        store = mc.u32(m + CHANGES + 4)
        kinds = [mc.u8(mc.u32(store + 4 * i) + 4) for i in range(n)]
        out.append((aid, kinds, ''))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('save')
    ap.add_argument('--human', action='store_true', help='only matches of a human club')
    ap.add_argument('--limit', type=int, default=0)
    a = ap.parse_args()
    members = os.path.join(machine.ROOT, 'copy', 'replay', a.save, 'members')
    ids = sorted(int(os.path.basename(p)[6:-4]) for p in glob.glob(os.path.join(members, 'match_*.pkm')))
    if a.human:
        ids = [i for i in ids if rp.played_in_session(members, i)]
    if a.limit:
        ids = ids[:a.limit]
    rows = scan(members, ids)
    outp = os.path.join(machine.ROOT, 'copy', 'replay', 'p2v', f'tactic-changes-{a.save}.tsv')
    with open(outp, 'w') as f:
        f.write('id\thuman\tkinds\terror\n')
        for aid, kinds, err in rows:
            h = rp.played_in_session(members, aid)
            line = f"{aid}\t{int(bool(h))}\t{'' if kinds is None else ','.join(map(str, kinds))}\t{err}"
            f.write(line + '\n')
            if kinds or err:
                print(line)
    with_changes = sum(1 for _, k, _ in rows if k)
    print(f'{len(rows)} archives, {with_changes} with changes; {outp}')


if __name__ == '__main__':
    main()
