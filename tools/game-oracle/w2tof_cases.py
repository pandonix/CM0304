"""W2-TOF: the calls of the transfer offer's evaluation 006c63a0 and the
functions under it inside NEWS_MANAGER's slot-4 steps (0064b460) of
222-d226, for the per-call checks of src/game/game-day-tof.js
(docs/game-day.md, W2-TOF).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py), as in
w2item_cases.py. Each case is two CMGS records:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

in copy/game-oracle/w2tof/<save>/. src/test/game-day-tof.test.js runs our
port from each pre and compares with its post (the whole of eax).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2tof_cases.py [--save 222-d226] [STEP...]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2ma_cases as W  # noqa: E402
import w2mb_cases as M  # noqa: E402

NEWS = 0x0064b460
# a sample of the 34 NEWS steps of 222-d226 that reach 006c63a0 (as
# w2item_cases.py)
PRES = {'222-d226': [1344, 1470, 2046, 2414]}
TARGETS = {
    0x006c63a0: 'evaluate',         # the offer's evaluation
    0x006c4d60: 'from-date',        # the date the offer may go ahead
    0x00806b70: 'window-date',      # the earliest date by the windows
    0x00806460: 'window-applies',
    0x008066e0: 'in-window',
    0x00806350: 'days-to-end',
    0x00722f40: 'loan-end',
    0x0076b450: 'any-vf1c',
    0x0076dc10: 'thunk-7ed390',
    0x007bb840: 'b98',
    0x00535c60: 'b5c',              # the offer's state (not in functions.tsv)
    0x006c3780: 'needs',            # the club's needs allow the offer
    0x00759330: 'needs-entry',
    0x00755f60: 'club-entry',
    0x00472720: 'array-free',
    0x006c3ba0: 'person-check',
    0x00809670: 'squad-rules',
    0x008081e0: 'rules-3-4',
    0x00807a30: 'rule-3',
    0x00807ae0: 'rule-4',
    0x00808080: 'rule-6',
    0x00807970: 'rule-6-find',
}

if __name__ == '__main__':
    args = sys.argv[1:]
    save = '222-d226'
    if args[:1] == ['--save']:
        save, args = args[1], args[2:]
    W.STEPS = os.path.join(gamevm.OUT, 'w2steps', save)
    M.OUTD = os.path.join(gamevm.OUT, 'w2tof', save)
    M.SETUP = NEWS
    M.SETUP_PRES = PRES[save]
    M.TARGETS = TARGETS
    M.MAX_PER = 3                   # calls recorded per function and step
    sys.argv = sys.argv[:1] + args
    M.main()
