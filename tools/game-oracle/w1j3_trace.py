"""W1-J3: call-level traces of the leg-J3 step of load_rule_groups
(007b0730): COMP_MANAGER::load (007d0dd0), sampled, with read checks.

tools/game-oracle/w1g_trace.py configured for leg J3: the rows of
tools/game-oracle/w1j3-claims.tsv (leg J3 and '+' rows). The step (pre
record number of save 222, copy/game-oracle/steps/222/index.json):

  comp    143  007b082f -> 007d0dd0

Each of the ten part loads 007d0dd0 calls (007d0b80, 00820430, ...) is
called once, so it is always kept: its in/out records are the sub-steps
the tests compare (src/test/game-dbj3.test.js).

Sampling, the re-run check and the read check are w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1j3/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j3_trace.py --table comp
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j3_trace.py --reads --table comp
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j3_trace.py --map
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
EXTRA = set()
STEPS = {'comp': 143}
gt.configure(os.path.join(HERE, 'w1j3-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1j3'), 'J3',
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
    return {int(r[0], 16) for r in rows if r[2] == 'J3' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
