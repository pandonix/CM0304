"""W1-J2: call-level traces of the leg-J2 steps of load_rule_groups
(007b0730), sampled, with read checks.

tools/game-oracle/w1g_trace.py configured for leg J2: the rows of
tools/game-oracle/w1j2-claims.tsv (leg J2 and '+' rows). The steps (pre
record numbers of save 222, copy/game-oracle/steps/222/index.json):

  ctor    129  007b07b3 -> 007d5000 (the competition manager's constructor)
  setup1  131  007b07f2 -> 007a6990 (first of five rule-group comp setups)
  setup2  133, setup3 135, setup4 137, setup5 139 (the same call site)
  cfg     141  007b081f -> 00730ae0

Sampling, the re-run check and the read check are w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1j2/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1j2_trace.py --table ctor
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j2_trace.py --reads --table ctor
  copy/venv-oracle/bin/python -I tools/game-oracle/w1j2_trace.py --map
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
EXTRA = set()
STEPS = {'ctor': 129, 'setup1': 131, 'setup2': 133, 'setup3': 135, 'setup4': 137, 'setup5': 139, 'cfg': 141}
gt.configure(os.path.join(HERE, 'w1j2-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1j2'), 'J2',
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
    return {int(r[0], 16) for r in rows if r[2] == 'J2' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
