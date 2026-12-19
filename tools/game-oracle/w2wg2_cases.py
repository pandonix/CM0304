"""W2-WG2: the calls of the getters between create_squad (00964720) and the
AI squad selection (0096f380), and of small leaves inside the latter,
inside save 222's four MATCH set-ups
(008e97c0), for the per-call checks of src/game/game-day-wg2.js
(docs/game-day.md, W2-WG2).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py: the original
runs again from each set-up step's pre record, and every call of the
functions in TARGETS is recorded, nested ones too, at most MAX_PER per
function and step); only the targets, the output directory and the cap
differ. 00760410 is a target rather than its thunk 0076d7f0: the thunk
jumps to it with the same return address, and the recorder takes one
entry per return. Each case is two CMGS records in copy/game-oracle/w2wg2/:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

src/test/game-day-wg2.test.js runs our port from each pre and compares
with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2wg2_cases.py [STEP...]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2mb_cases as M  # noqa: E402

M.OUTD = os.path.join(gamevm.OUT, 'w2wg2')
M.TARGETS = {
    0x00760410: 'standing',         # a person's standing at a club (via 0076d7f0)
    0x00785670: 'contract',         # the contract list's entry (bsearch)
    0x0053e400: 'group-entry0',     # a club group's entry 0
    0x00771220: 'anp-a',            # ACTUAL_NON_PLAYER vf 3
    0x00771230: 'anp-8',            # ACTUAL_NON_PLAYER vf 4
    0x00771240: 'anp-30',           # ACTUAL_NON_PLAYER vf 7
    0x00771430: 'anp-12',           # ACTUAL_NON_PLAYER vf 39
    0x00612b90: 'row-8',            # a table row's short +8 by club id
    0x00612bd0: 'row-18',           # a table row's short +0x18 by club id
    0x00535bd0: 'rel-count',        # a club record's relationship count
    0x007530c0: 'rel-elem',         # a club record's relationship i
    # small leaves of the AI squad selection 0096f380 (calls made inside it)
    0x005df5a0: 'alloc',            # malloc / calloc with a retry
    0x008c6910: 'rand-range',       # MATCH::rand_range_logged
    0x00428140: 'fixture-find4',    # 007d71c0 with three more arguments
    0x00428170: 'entry-byte6',      # an object's entry's byte +6, else -1
    0x00401200: 'date-eq',          # two dates' equality
    0x00967fc0: 'pick',             # the fit players of a list, with a rating
    0x009670c0: 'best3',            # the three best players by two ratings
    0x009671c0: 'best1',            # the best player by vf +0x1a4 (and a draw)
    0x00968200: 'drop',             # entries removed from a list
}
M.MAX_PER = 2                       # calls recorded per function and set-up (memory: under 2 GB)

if __name__ == '__main__':
    M.main()
