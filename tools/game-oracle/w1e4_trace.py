"""W1-E4: call-level traces of the leg-E steps of 00749ae0 that W1-E4 ported, sampled.

tools/game-oracle/w1g_trace.py configured for the W1-E4 rows of
tools/game-oracle/w1e-claims.tsv (the rows with a tier: the database load
00749ae0 itself, the link pass, the human manager's defaults, RANDOM). The
steps are 0074a1fb (007350f0, the link pass) and 0074a292 (0072fec0, the
fixed-id pass). Sampling, the re-run check and the read check are
w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1e4/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1e4_trace.py --reads --table link
  copy/venv-oracle/bin/python -I tools/game-oracle/w1e4_trace.py --reads --table fixed
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# targets of the adjustor thunks (no export entry of their own): the link
# methods of VIRTUAL_PLAYER, OFFICIAL, ACTUAL_PLAYER_AND_NON_PLAYER and
# HUMAN_NON_PLAYER
EXTRA = {0x0072a090, 0x00797c30, 0x0079a0c0, 0x0076ec50}
gt.configure(os.path.join(HERE, 'w1e-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1e4'), 'E',
             {'link': '0074a1fb', 'fixed': '0074a292'}, extra=EXTRA)


def e_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(gt.CLAIMS) if x[:1] not in '#a']
    return {int(r[0], 16) for r in rows if len(r) > 5 and r[5] in ('A', 'B')} | gt.EXTRA | set(extra)


gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
