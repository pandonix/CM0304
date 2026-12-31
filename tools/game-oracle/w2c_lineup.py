"""The line-up check 00530a70 recorded (src/game/game-day-lin.js;
docs/game-w2c.md, section 29).

From a state on the day of a player's match (with the fixtures grouped), one
step per case: another line-up is written into the manager's own tactic, then
the original's 00530a70 is called with a fixture and a report. Between two
cases a role is given to a player by 008be760. The line-ups are drawn from
the club's own lists and from other people, with a fixed seed. The steps are
`outside` calls as in w2c_watch.py; w2b_chain.js replays them.

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_lineup.py --from STATE --out DIR [--cases N] [--seed N]
"""
import argparse
import json
import os
import pickle
import random
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                                    # noqa: E402
import w0                                        # noqa: E402
import w2a_steps as W                            # noqa: E402
from w2c_watch import ACTIVE, TACTIC, items, outside  # noqa: E402

NEW, REPORT_NEW, CHECK, ROLE = 0x009740c0, 0x00500a50, 0x00530a70, 0x008be760
MOVE, CLEAR = 0x006a78b0, 0x006a6f10
PEOPLE = 0x00d54efc



def moves(rec, mc, rnd, manager, club, n, info, squad, others, count):
    """A player put in a place, taken out, changed over with another one; a
    place emptied: with the captain among them, people who do not play, places
    and people that are not there."""
    none = 0xffffffff
    for k in range(count):
        now = [mc.u32(info + 4 + 4 * i) for i in range(23)]
        there = [x for x in now if x != none] or squad[:1]
        who = lambda: rnd.choice(there + squad) if rnd.random() < 0.9 else rnd.choice(others + [0, 1])
        at = rnd.randrange(23) if rnd.random() < 0.9 else rnd.choice([23, 0xff, 0x80])
        which = n if rnd.random() < 0.7 else 0xffff
        pokes = [[info + 0xc4, rnd.choice(there)]] if k % 3 == 0 else []
        if k % 3 == 1 and at < 23 and now[at] != none:       # the man in the place is the captain
            pokes = [[info + 0xc4, now[at]]]
        kind = rnd.randrange(5)
        if kind == 4:
            outside(rec, mc, CLEAR, manager, [club, at, which], pokes=pokes)
        else:
            a, b = [(who(), none), (none, who()), (who(), who()), (who(), none)][kind]
            outside(rec, mc, MOVE, manager, [club, a, b, at, which], pokes=pokes)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--cases', type=int, default=60)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--moves', type=int, default=0, help='players moved by 006a78b0 and 006a6f10 instead of the checks')
    a = ap.parse_args()
    t0 = time.time()
    rnd = random.Random(a.seed)
    st = pickle.loads(zlib.decompress(open(a.src, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    procs = w0.processes(mc)

    def base(o):
        return mc.u32(mc.u32(o + 4) + 4) + 4 + o
    human = items(mc, procs[mc.u8(0x00d0d317)] + 0x18)[0]
    b = base(mc.u32(human + 0x14))
    club = mc.call(mc.u32(mc.u32(b) + 0x90), [], ecx=b)[0]
    n = mc.call(ACTIVE, [club], ecx=human)[0] & 0xffff
    info = mc.call(TACTIC, [n], ecx=human)[0]
    was = [mc.u32(info + 4 + 4 * i) for i in range(23)]
    day = procs[mc.u8(0x00d0d311)]
    fixtures = [mc.u32(g) for g in items(mc, day + 0x60)]
    own = [f for f in fixtures if club in (mc.u32(f + 0x10), mc.u32(f + 0x18), mc.u32(f + 0x14))]
    squad = [mc.u32(base(q) + 8) for q in items(mc, club + 0x5c)]
    L = mc.u32(PEOPLE)
    n0, n1 = mc.u32(L + 0x14), mc.u32(mc.u32(L) + 8)      # the players' numbers follow the others'
    others = [rnd.randrange(n0, n1) for _ in range(30)]
    rec = W.Recorder(a.out, 64, lean=True)
    rec.mc = mc
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game})
    before = {x for x in mc.snapshot()['sizes']}
    outside(rec, mc, NEW, 0, [0x200])
    room = max(x for x in mc.snapshot()['sizes'] if x not in before)
    data, report = room, room + 0x40
    outside(rec, mc, REPORT_NEW, report, [], pokes=[[room + 4 * i, 0] for i in range(0x80)])
    if a.moves:
        moves(rec, mc, rnd, procs[mc.u8(0x00d0d317)], club, n, info, squad, others, a.moves)
        a.cases = 0
    for k in range(a.cases):
        ids = list(was)
        if k:
            pool = squad + rnd.sample(others, 6 if k % 3 == 0 else 0)
            ids = rnd.sample(pool, min(23, len(pool)))
            ids += [0xffffffff] * (23 - len(ids))
            for _ in range(rnd.choice([0, 0, 2, 9])):
                ids[rnd.randrange(23)] = 0xffffffff
        size, who = rnd.choice([16, 16, 18, 20, 23]), n if k % 2 else 0xffff
        fx = rnd.choice(own) if own and k % 4 else rnd.choice(fixtures)
        pokes = [[data + 8, club], [data + 0x10, mc.u32(fx + 4)], [data + 0x14, (size << 8) | (who << 16)], [data + 0x20, k + 1]]
        pokes += [[info + 4 + 4 * i, x] for i, x in enumerate(ids)]
        if k:
            some = [x for x in ids if x != 0xffffffff] + squad[:3]
            outside(rec, mc, ROLE, info + 0x60, [rnd.randrange(8), rnd.choice([0xffffffff, 0, 1, 2]), rnd.choice(some), rnd.randrange(2)],
                    pokes=[[data + 0x24, k]])
        outside(rec, mc, CHECK, data, [fx, report], pokes=pokes)
    rec.write(rec.snap(), {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res = {'from': a.src, 'cases': a.cases, 'seed': a.seed, 'fixtures': len(fixtures), 'own': len(own), 'squad': len(squad),
           'run': {'passes': rec.passno, 'stop': 'cases', 'to': list(w0.date(mc))}, 'records': len(rec.index),
           'quiet': getattr(rec, 'quiet', []), 'replay_mismatch': rec.mismatch, 'seconds': round(time.time() - t0, 1)}
    with open(os.path.join(a.out, 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1, default=str)
    print(json.dumps(res, default=str))


if __name__ == '__main__':
    main()
