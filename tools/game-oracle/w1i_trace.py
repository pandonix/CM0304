"""W1-I1/I2: call-level traces of the leg-I steps of 00749ae0, sampled.

tools/game-oracle/w1g_trace.py configured for leg I: the rows of
tools/game-oracle/w1i-claims.tsv (leg I and the '+E' row 004043e0). The
steps are 0074a240 (0072fce0, the languages' file indices) and 0074a2b9
(0072e070, the language's names) in 00749ae0; W1-I2 adds 0074a18a
(007303c0, pl_hist_index) and 0074a1ab (007856d0, the person-language
links). Sampling, the re-run check
and the read check are w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1i/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1i_trace.py --table index
  copy/venv-oracle/bin/python -I tools/game-oracle/w1i_trace.py --reads --table names
  copy/venv-oracle/bin/python -I tools/game-oracle/w1i_trace.py --reads --table plhist
  copy/venv-oracle/bin/python -I tools/game-oracle/w1i_trace.py --reads --table plang
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row): the
# comp comparator 0071d190 (called by 0072af20) and the string-array reset
# 004f9570 (vf18 of 00adc720)
# W1-I2: the comparator 0071d120 (called by bsearch for 004d48e0)
EXTRA = {0x0071d190, 0x004f9570, 0x0071d120}
# the target of a tail jump in an I function (0079d9b0 -> 0097acb0), hooked
# only so that its ret closes the jumping function's call; not checked
# (007a1480 -> 00431850 is an I function itself)
TAIL = {0x0097acb0}
EXTRA |= TAIL
gt.configure(os.path.join(HERE, 'w1i-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1i'), 'I',
             {'index': '0074a240', 'names': '0074a2b9', 'plhist': '0074a18a', 'plang': '0074a1ab'}, extra=EXTRA)


def e_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(gt.CLAIMS) if x[:1] not in '#a']
    return {int(r[0], 16) for r in rows if r[2] == 'I' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
