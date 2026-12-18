"""W1-H: call-level traces of the people and TEAM table steps (leg H), sampled.

tools/game-oracle/w1g_trace.py configured for leg H: the rows of
tools/game-oracle/w1h-claims.tsv (leg H and the '+' rows: other legs'
callees ported in src/game/game-db-people.js / game-db-team.js). The steps
are 00749f85 (TEAM table 00746a40) and 0074a004 (people table 00742a00) in
00749ae0. Sampling, the re-run check and the read check are w1g_trace.py's.

Output (copy/, gitignored): copy/game-oracle/w1h/<name>.trace / .json
(and <name>.reads.json with --reads).

  copy/venv-oracle/bin/python -I tools/game-oracle/w1h_trace.py --table team
  copy/venv-oracle/bin/python -I tools/game-oracle/w1h_trace.py --reads --table people
  copy/venv-oracle/bin/python -I tools/game-oracle/w1h_trace.py --map
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# ported callees the export has no function entry for (no ledger row):
# the reads behind the thunk rows, and 00523810; person types 6 and 8
# (constructors, thunks, reads: not run in save 222, targeted cases only)
EXTRA = {0x00771570, 0x00797ab0, 0x00799fc0, 0x00523810,
         0x00723220, 0x007232c0, 0x0079c470, 0x00726de0, 0x00726f30, 0x0079c8a0,
         0x006e0cc0, 0x006e0f60,   # the 'nclr' and 'ncor' news rules (not in save 222)
         0x0049be40, 0x00401860}   # old-version list constructor, the shared `xor al, al` slot
# targets of the H functions' tail jumps (other legs' code, hooked only so
# that their ret closes the jumping function's call; not checked):
# 00404730 -> the holder's vf9 (0079e100 here), 0078fec0 -> 0075eba0,
# 0073bbe0 -> 007383a0 (stream without the flag), 007a5b40 -> 007a5b00
TAIL = {0x0079e100, 0x0075eba0, 0x007383a0, 0x007a5b00}
EXTRA |= TAIL
gt.configure(os.path.join(HERE, 'w1h-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1h'), 'H',
             {'team': '00749f85', 'people': '0074a004'}, extra=EXTRA)
# e_functions() takes legs 'H' and '+': '+E', '+J3' rows count too


def e_functions(extra=()):
    rows = [x.rstrip('\n').split('\t') for x in open(gt.CLAIMS) if x[:1] not in '#a']
    return {int(r[0], 16) for r in rows if r[2] == 'H' or r[2].startswith('+')} | gt.EXTRA | set(extra)


gt.e_functions = e_functions

if __name__ == '__main__':
    gt.main()
