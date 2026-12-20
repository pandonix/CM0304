"""W2-AI1: the calls of the candidate rating 00729ab0 and its small helpers
inside save 222's four MATCH set-ups (008e97c0), made by the AI squad
selection 0096f380, for the per-call checks of src/game/game-day-ai1.js
(docs/game-day.md, W2-AI1).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py), as in
w2wg2_cases.py; only the targets, the output directory and the cap differ.
The thunks that tail-jump (0076db20, 0076ddb0 .. 0076dde0, 0076de50 and
VIRTUAL_PLAYER's 0072a7c0 / 0072a9a0 / 0072a9f0) share their return
address with their targets, and the recorder takes one entry per return:
their targets are recorded (or they run nested in 00729ab0's cases). Each
case is two CMGS records in copy/game-oracle/w2ai1/:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

src/test/game-day-ai1.test.js runs our port from each pre and compares
with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2ai1_cases.py [STEP...]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2mb_cases as M  # noqa: E402

M.OUTD = os.path.join(gamevm.OUT, 'w2ai1')
M.TARGETS = {
    0x00729ab0: 'rating',           # a candidate's rating for a match
    0x00752dd0: 'rel-kind2',        # a club record's relationship of kind 2 with a club
    0x00752d70: 'rel-kind1',        # the same, kind 1
    0x0075f280: 'attr3',            # a person's attribute list entry 3 (via 0076dde0)
    0x0075f2a0: 'attr4',            # entry 4 (via 0076ddd0)
    0x0075f2c0: 'attr1',            # entry 1 (via 0076ddc0)
    0x0075f2e0: 'attr2',            # entry 2 (via 0076ddb0)
    0x0079aad0: 'attr-find',        # the attribute list's entry of a kind and key
    0x0075ecf0: 'tagged',           # one of two global lists by a flag (via 0076de50)
    0x0075f7f0: 'club-link',        # a person's link to a club (via 0076db20)
}
M.MAX_PER = 4                       # calls recorded per function and set-up
# a second pass records more calls of the functions with more branches
# (index.json is merged; the first calls are recorded again unchanged)
MORE = {0x00729ab0: 'rating'}
MORE_PER = 12

if __name__ == '__main__':
    M.main()
    M.TARGETS = MORE
    M.MAX_PER = MORE_PER
    M.main()
