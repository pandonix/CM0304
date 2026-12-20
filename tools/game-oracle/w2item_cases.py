"""W2-ITEM: the calls of the news items' vf 0x48 (00586b10, 00583ca0) and
the functions under them inside NEWS_MANAGER's slot-4 steps (0064b460) of
save 222's day and of 222-d226, for the per-call checks of
src/game/game-day-item.js (docs/game-day.md, W2-ITEM).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py), as in
w2ai1_cases.py, run from the NEWS steps' pre records instead of the match
set-ups. Each case is two CMGS records:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

in copy/game-oracle/w2item/<save>/. src/test/game-day-item.test.js runs
our port from each pre and compares with its post (the whole of eax).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2item_cases.py [--save 222|222-d226] [STEP...]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2ma_cases as W  # noqa: E402
import w2mb_cases as M  # noqa: E402

NEWS = 0x0064b460
# the NEWS steps that reach the items' vf 0x48 (the other two of save 222,
# 500 and 698, do not); for 222-d226 a sample of its 34 (1470 reaches the
# most functions)
PRES = {'222': [844, 1132, 1792, 2268], '222-d226': [1344, 1470, 2046, 2414]}
TARGETS = {
    0x00586b10: 'item-a',           # vf 0x48 of one item class
    0x00583ca0: 'item-b',           # vf 0x48 of another (vtable 00bfb2bc)
    0x00581b30: 'follow-up',        # the offer item's follow-up
    0x006c3330: 'offer',            # the registry value's offer i
    0x005e0440: 'lookup',           # 0076f0a0 with the arguments moved
    0x0076f0a0: 'find',             # the +0x60 list's matching entry
    0x00719ff0: 'cached',           # the offer's cached value
    0x00776b20: 'not-one',          # vf 0x1c is not 1
    0x00755590: 'b69',              # byte +0x69
    0x007e4a50: 'two',              # al = 2
}

if __name__ == '__main__':
    args = sys.argv[1:]
    save = '222'
    if args[:1] == ['--save']:
        save, args = args[1], args[2:]
    W.STEPS = os.path.join(gamevm.OUT, 'w2steps', save)
    M.OUTD = os.path.join(gamevm.OUT, 'w2item', save)
    M.SETUP = NEWS
    M.SETUP_PRES = PRES[save]
    M.TARGETS = TARGETS
    M.MAX_PER = 3                   # calls recorded per function and step
    sys.argv = sys.argv[:1] + args
    M.main()
