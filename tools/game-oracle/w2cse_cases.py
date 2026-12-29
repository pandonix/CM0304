"""W2C: the original's calls of the functions the first season's second half
(days 66 to 179 of 2004) added or changed, for
src/test/game-day-se5calls.test.js (docs/game-w2c.md, section 27). A whole
pass compared at its end does not show what a function works out for a
message nobody reads: the calls do. The recorder is w2trn_cases.py's; the
steps are the recorded passes of the season (STEPS/new-pNNNNN); the calls go
to copy/game-oracle/w2cse/new-pNNNNN.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2cse_cases.py STEPS PASS [PASS ...]

One run's passes share what they cover: a call is kept when it takes a branch
edge, or comes from a place, that no call before it did (seen.json, kept
between runs).
"""
import gc
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w2trn_cases as T  # noqa: E402

# function -> its size in bytes
SIZES = {
    0x004019e0: 83, 0x00402b20: 96, 0x004052a0: 32, 0x0041c5c0: 630, 0x005676f0: 257, 0x005d9b20: 207, 0x005dbcc0: 537,
    0x005dd530: 46, 0x005dd580: 39, 0x00613a30: 79, 0x0061e360: 5, 0x00624390: 316, 0x006244d0: 738, 0x00626e90: 1107,
    0x00628c60: 933, 0x0062a520: 552, 0x00665e10: 5978, 0x006a28a0: 2504, 0x006aff90: 781, 0x006b4040: 317,
    0x006b54e0: 1104, 0x0071c7a0: 240, 0x0071ec50: 63, 0x0074f5b0: 271, 0x0074fa80: 97, 0x007b4ae0: 256,
    0x007c3cc0: 389, 0x007c3e50: 132, 0x007e34a0: 207, 0x007e3a20: 481, 0x007e5a00: 79, 0x007ff080: 111,
    0x00801f10: 496, 0x00810620: 294, 0x008149e0: 2229, 0x00815340: 30, 0x00815360: 14, 0x008b25f0: 54,
    0x008b2830: 733, 0x008b38d0: 102, 0x008b3940: 633}
T.SIZES = SIZES
T.TARGETS = {a: a + n - 1 for a, n in SIZES.items()}
T.FRONTIER = {}
T.LIGHT = set()
T.MORE = []


def main():
    steps, passes = sys.argv[1], sys.argv[2:]
    root = os.path.join(gamevm.OUT, 'w2cse')
    os.makedirs(root, exist_ok=True)
    keep = os.path.join(root, 'seen.json')
    seen, froms = {}, set()
    if os.path.exists(keep):
        with open(keep) as f:
            j = json.load(f)
        seen = {int(k): {tuple(e) for e in v} for k, v in j['seen'].items()}
        froms = {tuple(x) for x in j['froms']}
    for p in passes:
        stepd, outd = os.path.join(steps, p), os.path.join(root, p)
        if os.path.exists(os.path.join(outd, 'index.json')):
            continue
        os.makedirs(outd, exist_ok=True)
        out = {'cases': {}, 'counts': {}}
        st = gstate.empty()
        for k, name in enumerate(sorted(x for x in os.listdir(stepd) if x.endswith('.cmgs'))):
            h, pay = gstate.read(os.path.join(stepd, name))
            gstate.apply(st, h, pay)
            if st['meta'].get('kind') != 'pre' or st['meta'].get('level', 0) != 0:
                continue
            calls = T.survey(st)
            want = T.choose(calls, seen, froms)
            out['counts'][k] = {f'{a:08x}': len(v) for a, v in calls.items() if v}
            del calls
            gc.collect()              # the machines sit in cycles with their hooks
            if any(want.values()):
                T.record(st, k, want, outd, out)
                gc.collect()
        with open(os.path.join(outd, 'index.json'), 'w') as f:
            json.dump(out, f, indent=1)
        with open(keep, 'w') as f:
            json.dump({'seen': {str(k): sorted(v) for k, v in seen.items()}, 'froms': sorted(froms)}, f)
        n = {}
        for c in out['cases'].values():
            n[c['fn']] = n.get(c['fn'], 0) + 1
        print(p, 'calls kept', n, flush=True)


if __name__ == '__main__':
    main()
