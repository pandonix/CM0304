"""The names the match screen's box shows, recorded: a competition's, a
ground's (00793500), a city's (00781830) and a person's (docs/game-w2c.md,
section 31; src/game/game-client.js recordName).

From a state, one step per call: a string is made, the original's name
function writes into it, the string is freed. Every ground whose name the code
replaces is among the cases, the others are drawn with a fixed seed. The steps
are `outside` calls as in w2c_watch.py; w2b_chain.js replays them.

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_names.py --from STATE --out DIR [--cases N] [--seed N]
"""
import argparse
import json
import os
import pickle
import random
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                                    # noqa: E402
import w0                                        # noqa: E402
import w2a_steps as W                            # noqa: E402
from w2c_watch import outside                    # noqa: E402

NEW, STRING, GONE = 0x009740c0, 0x0097ac30, 0x0097acb0
FORMS = [0x00ab6844, 0x00ab6849, 0x00d1f858]
GROUND, CITY, PERSON = 0x00c1bbd0, 0x00781830, 0x00c1cefc         # a class's table; the city's name function; a class's table
REPLACED = 0x23e56                               # the ground 00793500 has another name for


def objects(mc, vt, limit=200000):
    """Every heap object that begins with this table."""
    out = []
    want = struct.pack('<I', vt)
    lo, hi = gamevm.machine.HEAP, mc.brk
    data = bytes(mc.uc.mem_read(lo, hi - lo))
    at = data.find(want)
    while at >= 0 and len(out) < limit:
        if at % 4 == 0:
            out.append(lo + at)
        at = data.find(want, at + 1)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--cases', type=int, default=40)
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args()
    t0 = time.time()
    rnd = random.Random(a.seed)
    st = pickle.loads(zlib.decompress(open(a.src, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    grounds, people = objects(mc, GROUND), objects(mc, PERSON)
    ids = {g: mc.u32(g + 4) for g in grounds}
    special = [g for g in grounds if ids[g] == REPLACED]
    some = special + rnd.sample(grounds, min(a.cases, len(grounds)))
    cities = [c for c in (mc.u32(g + 0x20) for g in some) if c]
    cases = [g + 0xc for g in some] + [c + 0xc for c in cities] + [p + 0xc for p in rnd.sample(people, min(a.cases, len(people)))]
    rec = W.Recorder(a.out, 64, lean=True)
    rec.mc = mc
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game})
    before = {x for x in mc.snapshot()['sizes']}
    outside(rec, mc, NEW, 0, [0x40])
    room = max(x for x in mc.snapshot()['sizes'] if x not in before)
    for k, name in enumerate(cases):
        f = mc.u32(mc.u32(name))
        outside(rec, mc, STRING, room, [])
        outside(rec, mc, f, name, [room, FORMS[k % 3] if k >= len(special) else FORMS[0]])
        outside(rec, mc, GONE, room, [])
    rec.write(rec.snap(), {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res = {'from': a.src, 'cases': len(cases), 'replaced': len(special), 'grounds': len(grounds), 'cities': len(cities), 'seed': a.seed,
           'run': {'passes': rec.passno, 'stop': 'cases', 'to': list(w0.date(mc))}, 'records': len(rec.index),
           'quiet': getattr(rec, 'quiet', []), 'replay_mismatch': rec.mismatch, 'seconds': round(time.time() - t0, 1)}
    with open(os.path.join(a.out, 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1, default=str)
    print(json.dumps(res, default=str))


if __name__ == '__main__':
    main()
