"""W1-J4: call-level traces of the leg-J4 steps of load_rule_groups
(007b0730): the competition loads 007aa150 (called once per competition,
51 steps on save 222) and 007f9e00 (once), sampled, with read checks.

tools/game-oracle/w1g_trace.py configured for leg J4: the rows of
tools/game-oracle/w1j4-claims.tsv (leg J4 and '+' rows). The steps (pre
record numbers of save 222, copy/game-oracle/steps/222/index.json):

  c01 .. c51  147, 149, .., 247   007b0925 -> 007aa150 (one competition each)
  mgr         249                 007b0954 -> 007f9e00

Every step has its own snapshot pair, so the tests replay each whole step
(src/test/game-dbj4.test.js); the traces add the per-call comparisons and
read checks of the functions the steps run. --map counts the entries of
every ledger function in each step (which steps cover which functions).

Sampling, the re-run check and the read check are w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1j4/<name>.trace / .json
(and <name>.reads.json with --reads; map.json with --map).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j4_trace.py --map
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j4_trace.py --table c02
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j4_trace.py --reads --table c02
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
EXTRA = {0x00818ca0}
STEPS = {'c%02d' % (i + 1): 147 + 2 * i for i in range(51)}
STEPS['mgr'] = 249
gt.configure(os.path.join(HERE, 'w1j4-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1j4'), 'J4',
             {k: k for k in STEPS}, extra=EXTRA)


def pre_of(save, key):
    if save != '222':
        raise KeyError('step numbers are those of save 222')
    k = STEPS[key]
    idx = json.load(open(os.path.join(gt.wt.STEPS, save, 'index.json')))['records']
    assert idx[k]['kind'] == 'pre', idx[k]
    return k


def e_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(gt.CLAIMS) if x[:1] not in '#a']
    return {int(r[0], 16) for r in rows if r[2] == 'J4' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
