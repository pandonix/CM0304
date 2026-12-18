"""W1-M2: call-level traces of the remaining small manager loads (leg M2),
sampled, with read checks.

tools/game-oracle/w1g_trace.py configured for leg M2: the rows of
tools/game-oracle/w1m2-claims.tsv (leg M2 and '+' rows). The steps (pre
record numbers of save 222, copy/game-oracle/steps/222/index.json; all
called once by the load-game function 0043bb30):

  hnp        257  0043c3de -> 006071b0 HUMAN_NON_PLAYER_MANAGER::load
  shortlist  263  0043c48b -> 006963a0 (shortlist manager)
  contract   265  0043c4c3 -> 005da650 CONTRACT_MANAGER::load
  m6126      267  0043c4fb -> 006126b0
  hof        269  0043c52b -> 00606530 (hall of fame)
  edit       275  0043c5a9 -> 005e1d40 EDIT_SESSION_MANAGER::load
  weather    279  0043c616 -> 006df250 WEATHER_MANAGER::load
  fog        281  0043c64b -> 005ecfa0 FOG_OF_WAR_MANAGER::load
  injury     283  0043c683 -> 00610d40 (injury manager load)
  awol       289  0043c738 -> 005d7d50 AWOL_MANAGER::load
  notes      293  0043c7a5 -> 006508f0 NOTES_MANAGER::load
  m5eb6      295  0043c7dd -> 005eb600
  simstats   299  0043c834 -> 006a5920 SIMULATED_STATS_MANAGER::create
  officials  301  0043c85e -> 00653810 (official manager)
  m5e00      303  0043c884 -> 005e00e0
  finance    305  0043c8aa -> 005e9270 FINANCE_MANAGER::load
  media      307  0043c8d4 -> 0061d240 MEDIA_COMMENT_MANAGER::load

The step's own function is called once, so its in/out records are the
whole step (src/test/game-dbm2.test.js).

Output (copy/, gitignored): copy/game-oracle/w1m2/<name>.trace / .json
(and <name>.reads.json with --reads; map.json with --map).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1m2_trace.py --map
  copy/venv-oracle/bin/python -I tools/game-oracle/w1m2_trace.py --table notes
  copy/venv-oracle/bin/python -I tools/game-oracle/w1m2_trace.py --reads --table notes
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row)
# 005ea270: the pointer-array append of the hnp list (a vftable method)
# 005c9e00: the pointer-array append of the finance lists (a vftable method)
# 0049bbc0: the pointer-array append of the hall-of-fame list (a vftable method)
# 005edb90: the hall-of-fame sort comparator (called by qsort)
# 007cf920: the slot lookup (vf +0x1c) of the shortlist source list
# 00611ac0: the element constructor of the 006126b0 array (via 00a400ac)
# 00651af0, 00651a80, 006519c0: the official manager's qsort comparators
EXTRA = {0x005ea270, 0x005c9e00, 0x0049bbc0, 0x005edb90, 0x007cf920, 0x00611ac0, 0x00651af0, 0x00651a80, 0x006519c0}
STEPS = {'hnp': 257, 'shortlist': 263, 'contract': 265, 'm6126': 267, 'hof': 269, 'edit': 275,
         'weather': 279, 'fog': 281, 'injury': 283, 'awol': 289, 'notes': 293, 'm5eb6': 295,
         'simstats': 299, 'officials': 301, 'm5e00': 303, 'finance': 305, 'media': 307}
gt.configure(os.path.join(HERE, 'w1m2-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1m2'), 'M2',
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
    return {int(r[0], 16) for r in rows if r[2] == 'M2' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.pre_of = pre_of
gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
