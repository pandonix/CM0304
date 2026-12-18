"""W1-L: call-level traces of the big manager loads (leg L), sampled, with
read checks.

tools/game-oracle/w1g_trace.py configured for leg L: the rows of
tools/game-oracle/w1l-claims.tsv (leg L and '+' rows). The steps (pre
record numbers of save 222, copy/game-oracle/steps/222/index.json; all
called by the load-game function 0043bb30):

  transfer  261  0043c449 -> 006d5600
  tcr       271  0043c53c -> 006b4980 TEAM_CONTAINER_RECORD_MANAGER::load
  tactics   273  0043c571 -> 006a88d0
  award     291  0043c76d -> 005d5550 AWARD_MANAGER::load
  prm       297  0043c80a -> 006578a0 PERSON_RECORD_MANAGER::load

The step's own function is called once, so its in/out records are the
whole step; callees called once are sub-steps (src/test/game-dbl.test.js).

Sampling, the re-run check and the read check are w1g_trace.py's. The
select and record passes run in one process; --reads is a separate run.

Output (copy/, gitignored): copy/game-oracle/w1l/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1l_trace.py --table prm
  copy/venv-oracle/bin/python -I tools/game-oracle/w1l_trace.py --reads --table prm
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
# 004f00a0: vf +4 of the 0xc-byte value array (vftable 00afcc20); 0071a270:
# offer kind 7's read (vftable 00afcabc); 00402b00: the year-award history
# entry constructor (reached only through 00a400ac); W1-L3: 0061cf90 (the
# roles list constructor, through 00a400ac), 0076d980 / 0076d9d0 (this-adjusting
# thunks), 0065d500 (a pointer array's append)
EXTRA = {0x004f00a0, 0x0071a270, 0x00402b00, 0x0061cf90, 0x0076d980, 0x0076d9d0, 0x0065d500}
STEPS = {'transfer': 261, 'tcr': 271, 'tactics': 273, 'award': 291, 'prm': 297}
gt.configure(os.path.join(HERE, 'w1l-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1l'), 'L',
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
    return {int(r[0], 16) for r in rows if r[2] == 'L' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
