"""W1-M1: call-level traces of the small manager loads (leg M1), sampled,
with read checks.

tools/game-oracle/w1g_trace.py configured for leg M1: the rows of
tools/game-oracle/w1m1-claims.tsv (leg M1 and '+' rows). The steps (pre
record numbers of save 222, copy/game-oracle/steps/222/index.json; all
called by the load-game function 0043bb30):

  news      259  0043c416 -> 0064f630 NEWS::load
  regen     277  0043c5de -> 0066d250 REGENERATION_MANAGER::load
  scout     285  0043c6b8 -> 00674d30 SCOUT_MANAGER::load
  training  287  0043c6f2 -> 006bf870 (training manager)

The step's own function is called once, so its in/out records are the
whole step (src/test/game-dbm1.test.js).

Output (copy/, gitignored): copy/game-oracle/w1m1/<name>.trace / .json
(and <name>.reads.json with --reads; map.json with --map).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1m1_trace.py --map
  copy/venv-oracle/bin/python -I tools/game-oracle/w1m1_trace.py --table regen
  copy/venv-oracle/bin/python -I tools/game-oracle/w1m1_trace.py --reads --table regen
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
# 0041e010: the element constructor of 0041e050's arrays (via 00a400ac)
EXTRA = {0x0041e010}
STEPS = {'news': 259, 'regen': 277, 'scout': 285, 'training': 287}
gt.configure(os.path.join(HERE, 'w1m1-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1m1'), 'M1',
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
    return {int(r[0], 16) for r in rows if r[2] == 'M1' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
